from pathlib import Path
import json,time,hashlib
ROOT=Path(__file__).resolve().parent
exec((ROOT/'audit-trusted.py').read_text(encoding='utf-8').split('try:\n names=')[0])
summary=json.loads((ROOT/('capture-summary.json'if(ROOT/'capture-summary.json').exists()else'capture-progress.json')).read_text(encoding='utf-8'));op=summary['operation'];runtime=summary['runtime_image'];target=op+'/restore-proof-final';kit=op+'/final-kit'
c.get_transport().set_keepalive(15)
OUT=ROOT.parents[1]/'outputs/jimeng-full-backup-20261226';local_kit=OUT/'jimeng-complete';password=(OUT/'解密密码-请单独保管.txt').read_text(encoding='utf-8').strip()
def rb(path,role):
 data=path.read_bytes();emit({'type':'artifact_readback','role':role,'path':str(path),'bytes':len(data),'sha256':hashlib.sha256(data).hexdigest(),'first_line':data.decode('utf-8').splitlines()[0]})
def upload(local,remote):
 with c.open_sftp()as s:s.put(str(local),remote);s.chmod(remote,0o600)
def hashes():
 return run('sha256sum /opt/muse-protocol/gateway/nginx.conf /opt/muse-stack/config/nginx.conf')
def containers():
 rows=json.loads(run('docker inspect jimeng-admin jimeng-label-reader jimeng-browser-worker jimeng-api jimeng-api-extended muse-protocol-gateway',True));return {d['Name']:{'id':d['Id'],'image':d['Image'],'started':d['State']['StartedAt'],'restart':d['RestartCount']}for d in rows}
def node(script,args='',read_only=True,extra=None):
 command='docker run --rm --network none --read-only --user 0:0 --cap-drop ALL --cap-add CHOWN --cap-add FOWNER --cap-add DAC_OVERRIDE --security-opt no-new-privileges --tmpfs /tmp:rw,size=128m -v '+q(kit+':/kit:ro')+' -v '+q(target+':/restore'+(':ro'if read_only else''))
 for mount in extra or[]:command+=' -v '+q(mount)
 return run(command+' --entrypoint node '+q(runtime)+' '+script+' '+args)
try:
 rb(Path(__file__).resolve(),'runnable_final_restore_verification');before=containers();before_config=hashes();run('mkdir -p '+q(kit))
 for name in ['crypto.mjs','restore.mjs','start-generator.mjs','install.sh','rollback.sh','smoke-restored.mjs']:
  upload(ROOT/name,kit+'/'+name)
  if name!='smoke-restored.mjs':(local_kit/name).write_bytes((ROOT/name).read_bytes());rb(local_kit/name,'final_installer_component')
 run('ln '+q(op+'/site-snapshot.jmb')+' '+q(kit+'/site-snapshot.jmb'));run('ln '+q(op+'/runtime-images.tar.gz')+' '+q(kit+'/runtime-images.tar.gz'))
 aliases=''.join(image['id']+'\t'+image['alias']+'\n'for image in summary['offline_images'])
 for name,value in [('runtime-image.txt',runtime+'\n'),('image-aliases.tsv',aliases)]:
  with c.open_sftp()as s:
   with s.open(kit+'/'+name,'wb')as f:f.write(value.replace('\n','\r\n').encode())
 run('bash -n '+q(kit+'/install.sh'));run('bash -n '+q(kit+'/rollback.sh'))
 sums=run('bash -c '+q('cd '+q(kit)+' && sha256sum crypto.mjs restore.mjs start-generator.mjs install.sh rollback.sh runtime-image.txt image-aliases.tsv site-snapshot.jmb runtime-images.tar.gz'))
 with c.open_sftp()as s:
  with s.open(kit+'/SHA256SUMS','wb')as f:f.write(sums.encode())
 password_path=op+'/verification-password.txt'
 with c.open_sftp()as s:
  with s.open(password_path,'wb')as f:f.write((password+'\n').encode())
  s.chmod(password_path,0o600)
 print('VERIFY importing the saved images, decrypting a fresh copy, and checking every restored file',flush=True)
 output=run('bash '+q(kit+'/install.sh')+' --verify-only '+q(target)+' '+q(password_path))
 (ROOT/'final-restore-installer-output.txt').write_text(output,encoding='utf-8');rb(ROOT/'final-restore-installer-output.txt','actual_installer_stdout')
 proof=json.loads(node('/kit/restore.mjs','verify /restore'));assert proof['result']=='passed'
 plan=json.loads(run('cat '+q(target+'/runtime.json'),True));data=target+'/'+plan['data_relative'];run('cp -a '+q(data)+' '+q(op+'/smoke-data-final'))
 smoke=json.loads(node('/kit/smoke-restored.mjs',extra=[op+'/smoke-data-final:/data']));assert smoke['result']=='passed'and smoke['paid_generations']==0
 (ROOT/'final-isolated-website-restore.json').write_text(json.dumps(smoke,ensure_ascii=False,indent=2)+'\n',encoding='utf-8');rb(ROOT/'final-isolated-website-restore.json','restored_website_verification')
 permissions=op+'/permission-check';run('mkdir -p '+q(permissions));run('cp -p '+q(data+'/state.json')+' '+q(data+'/master.key')+' '+q(permissions+'/'));run('chown --reference='+q(data)+' '+q(permissions));run('chmod --reference='+q(data)+' '+q(permissions))
 code="const fs=require('fs');const m=fs.readFileSync('/data/master.key');JSON.parse(fs.readFileSync('/data/state.json'));fs.writeFileSync('/data/.backup-permission-check','fixture');fs.unlinkSync('/data/.backup-permission-check');console.log(JSON.stringify({uid:process.getuid(),master_bytes:m.length,read_and_write:true}));"
 permission=json.loads(run('docker run --rm --network none --read-only --cap-drop ALL --user '+q(plan['containers'][0]['Config']['User'])+' -v '+q(permissions+':/data')+' --entrypoint node '+q(runtime)+' -e '+q(code)));assert permission['read_and_write']and permission['master_bytes']==32
 source=plan['containers'][0];cli=next(m for m in source['Mounts']if m['Destination']=='/cli-bin/dreamina-canvas');cli_file=target+'/payload/'+next(m['relative']for m in plan['mounts']if m['source']==cli['Source']);version=run('docker run --rm --network none --read-only -v '+q(cli_file+':/cli-bin/dreamina-canvas:ro')+' --entrypoint /cli-bin/dreamina-canvas '+q(runtime)+' --version').strip()
 proxy=next(image['Image']for image in plan['containers']if image['Name']=='/muse-protocol-gateway');run('docker run --rm --network none --read-only --tmpfs /run --tmpfs /var/cache/nginx --tmpfs /tmp -v '+q(target+'/payload/proxy/site.conf:/etc/nginx/conf.d/default.conf:ro')+' -v '+q(target+'/payload/proxy/tls:/tls:ro')+' --entrypoint nginx '+q(proxy)+' -t')
 # Start an isolated, labelled fixture, then exercise the supplied rollback script.
 fixture=op+'/rollback-proof';run('mkdir -p '+q(fixture));fixture_id='jimeng-backup-rollback-'+str(int(time.time()));stop='#!/usr/bin/env bash\nset -euo pipefail\ntest "$(docker inspect --format \'{{index .Config.Labels "jimeng.backup.test"}}\' '+q(fixture_id)+')" = '+q(fixture_id)+'\ndocker rm -f '+q(fixture_id)+'\n'
 with c.open_sftp()as s:
  for name,value in [('stop.sh',stop),('manifest.json','{}\n'),('snapshot-id.txt',fixture_id+'\n')]:
   with s.open(fixture+'/'+name,'wb')as f:f.write(value.encode())
 run('docker run -d --name '+q(fixture_id)+' --label '+q('jimeng.backup.test='+fixture_id)+' --network none --read-only --entrypoint node '+q(runtime)+' -e '+q('setInterval(()=>{},1000)'))
 run('bash '+q(kit+'/rollback.sh')+' '+q(fixture));after_proof=json.loads(node('/kit/restore.mjs','verify /restore'));assert proof==after_proof
 assert before==containers()and before_config==hashes()
 report={'result':'passed','snapshot_id':summary['snapshot_id'],'snapshot_counts':summary['counts'],'restored_files':proof['files'],'restored_bytes':proof['bytes'],'all_restored_file_sha256_match_original':True,'offline_image_import_executed':True,'source_host_already_had_the_images':True,'fresh_server_with_dns_cutover_tested':False,'website':smoke,'official_cli_version':version,'https_proxy_config_test':'passed','rollback_script_executed':True,'restored_copy_sha256_unchanged_after_rollback':True,'source_services_and_configs_unchanged':True,'original_runtime_user_file_permissions':permission,'windows_crlf_metadata_verified':True,'paid_generations':0,'scope':'isolated restore directory and network-none containers','undecided_items':[]}
 path=ROOT/'final-restore-verification.json';path.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf-8');rb(path,'full_restore_acceptance');print('RESTORE_ACCEPTANCE '+json.dumps(report,ensure_ascii=False),flush=True)
 run('rm -f '+q(password_path))
finally:c.close()
