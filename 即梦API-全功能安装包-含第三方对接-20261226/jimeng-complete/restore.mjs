import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';import {spawnSync} from 'node:child_process';import {fileURLToPath} from 'node:url';import {decryptFile} from './crypto.mjs';
const sha=filename=>new Promise((resolve,reject)=>{const h=crypto.createHash('sha256');const stream=fs.createReadStream(filename);stream.on('data',chunk=>h.update(chunk));stream.on('error',reject);stream.on('end',()=>resolve(h.digest('hex')));});
export async function verifyTree(root){
 const manifest=JSON.parse(fs.readFileSync(path.join(root,'manifest.json'),'utf8'));let bytes=0;
 for(const item of manifest.files){const full=path.resolve(root,item.path);if(!full.startsWith(path.resolve(root)+path.sep))throw new Error('Unsafe manifest path');const st=fs.lstatSync(full);if(item.type==='file'){if(!st.isFile()||st.size!==item.bytes||await sha(full)!==item.sha256)throw new Error('Restored file differs: '+item.path);bytes+=st.size;}else if(!st.isSymbolicLink()||fs.readlinkSync(full)!==item.target)throw new Error('Restored link differs: '+item.path);}
 return {files:manifest.files.length,bytes};
}
export function makeCompose(plan,base){
 const services={},network={networks:{snapshot:{}}};
 for(const d of plan.containers){const name=d.Name.replace(/^\//,''),proxy=name==='muse-protocol-gateway',service=proxy?'jimeng-proxy':name,config=d.Config,host=d.HostConfig,def={image:plan.images.find(x=>x.id===d.Image).alias,pull_policy:'never',restart:host.RestartPolicy?.Name&&host.RestartPolicy.Name!=='no'?host.RestartPolicy.Name:'unless-stopped',...network};
  if(config.Entrypoint!==null)def.entrypoint=config.Entrypoint;if(config.Cmd)def.command=config.Cmd;if(config.User)def.user=config.User;if(config.WorkingDir)def.working_dir=config.WorkingDir;if(config.Env?.length)def.environment=config.Env;
  def.volumes=proxy?[{type:'bind',source:path.posix.join(base,'payload/proxy/site.conf'),target:'/etc/nginx/conf.d/default.conf',read_only:true},{type:'bind',source:path.posix.join(base,'payload/proxy/tls'),target:'/tls',read_only:true}]:d.Mounts.map(m=>({type:'bind',source:path.posix.join(base,'payload',plan.mounts.find(x=>x.source===m.Source).relative),target:m.Destination,read_only:!m.RW}));
  if(plan.extraLogs?.[name])def.volumes.push({type:'bind',source:path.posix.join(base,'payload',plan.extraLogs[name]),target:'/app/logs'});
  const ports=[];for(const [container,bindings]of Object.entries(host.PortBindings||{}))for(const binding of bindings||[]){const [target,protocol]=container.split('/');ports.push({target:Number(target),published:binding.HostPort,host_ip:binding.HostIp||'0.0.0.0',protocol});}if(ports.length)def.ports=ports;
  if(host.ReadonlyRootfs)def.read_only=true;if(host.Tmpfs&&Object.keys(host.Tmpfs).length)def.tmpfs=Object.entries(host.Tmpfs).map(([p,v])=>p+':'+v);if(host.CapDrop?.length)def.cap_drop=host.CapDrop;if(host.CapAdd?.length)def.cap_add=host.CapAdd;if(host.SecurityOpt?.length)def.security_opt=host.SecurityOpt;if(host.Init)def.init=true;if(host.PidsLimit>0)def.pids_limit=host.PidsLimit;if(host.Memory>0)def.mem_limit=String(host.Memory);if(host.NanoCpus>0)def.cpus=host.NanoCpus/1e9;if(host.ShmSize)def.shm_size=host.ShmSize;
  if(host.LogConfig?.Type)def.logging={driver:host.LogConfig.Type,options:host.LogConfig.Config||{}};
  const health=config.Healthcheck;if(health?.Test){def.healthcheck={test:health.Test};for(const [from,to]of [['Interval','interval'],['Timeout','timeout'],['StartPeriod','start_period']])if(health[from])def.healthcheck[to]=health[from]+'ns';if(health.Retries)def.healthcheck.retries=health.Retries;}
  services[service]=def;
 }
 const escape=value=>typeof value==='string'?value.replace(/\$/g,()=> '$$'):Array.isArray(value)?value.map(escape):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).map(([k,v])=>[k,escape(v)])):value;
 return escape({name:'jimeng-restored',services,networks:{snapshot:{driver:'bridge'}}});
}
async function main(){
 const [action,rootArg,baseArg]=process.argv.slice(2),root=path.resolve(rootArg||'/restore');
 if(action==='decrypt'){
  let password='';for await(const chunk of process.stdin)password+=chunk;const archive=path.join(root,'decrypted.tar.gz');await decryptFile('/kit/site-snapshot.jmb',archive,password.trim());
  const listed=spawnSync('tar',['-tzf',archive],{encoding:'utf8',maxBuffer:64*1024*1024});if(listed.status!==0)throw new Error('Cannot list archive');for(const name of listed.stdout.split('\n').filter(Boolean))if(name.startsWith('/')||name.split('/').includes('..'))throw new Error('Unsafe archive path');
  const extracted=spawnSync('tar',['-xzf',archive,'-C',root],{encoding:'utf8',maxBuffer:1024*1024});if(extracted.status!==0)throw new Error('Cannot extract archive: '+extracted.stderr);const check=await verifyTree(root);fs.unlinkSync(archive);console.log(JSON.stringify({result:'passed',...check}));
 }else if(action==='verify'){console.log(JSON.stringify({result:'passed',...await verifyTree(root)}));}
 else if(action==='compose'){
  if(!baseArg||!baseArg.startsWith('/'))throw new Error('An absolute installation directory is required');const plan=JSON.parse(fs.readFileSync(path.join(root,'runtime.json'),'utf8')),filename=path.join(root,'compose.snapshot.json');fs.writeFileSync(filename,JSON.stringify(makeCompose(plan,baseArg),null,2)+'\n',{mode:0o600});console.log('Compose prepared; secrets remain in the private installation directory');
 }else throw new Error('Usage: restore.mjs decrypt|verify|compose ROOT [HOST_INSTALL_ROOT]');
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(error=>{console.error(error.message);process.exitCode=1;});
