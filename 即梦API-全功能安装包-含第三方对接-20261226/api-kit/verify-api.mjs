// 只在本机使用临时账号、虚拟上游和临时数据目录，绝不读取生产数据。
import { strict as assert } from 'node:assert';
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as pause } from 'node:timers/promises';

const root = resolve(process.argv[2] || '/gateway');
const load = file => import(pathToFileURL(join(root, file)).href);
for (const name of Object.keys(process.env)) {
  if (/^(OFFICIAL_|BROWSER_|API_ORIGIN|ADMIN_ORIGIN|UPSTREAM_|EXTENDED_UPSTREAM_|DATA_DIR|BOOTSTRAP_PASSWORD)/.test(name)) delete process.env[name];
}
const { createGateway } = await load('server.mjs');
const { hash } = await load('store.mjs');
const { openApiSpec } = await load('openapi.mjs');
const expected = openApiSpec();
const read = name => readFileSync(join(root,'public', name), 'utf8');
const modules = [
  ['integration','第三方接入','integration','models'],
  ['keys','API 密钥','keys','keys'],
  ['accounts','即梦账号池','accounts','accounts'],
  ['models','模型与对接','models','data'],
  ['referenceAssets','素材绑定','reference-assets','assets'],
  ['tasks','任务中心','tasks','total'],
  ['overview','运行概览','overview','service'],
  ['logs','实时日志','logs','logs'],
  ['media','媒体资源','media','media'],
  ['settings','系统设置','settings','settings']
];
const listen = server => new Promise((ok, fail) => {
  server.once('error',fail);
  server.listen(0, '127.0.0.1', () => ok('http://127.0.0.1:' + server.address().port));
});
const dir = mkdtempSync(join(tmpdir(),'jimeng-fn-check-'));
const adminOrigin='http://127.0.0.1';
const apiKey = 'sk-' + randomBytes(24).toString('hex');
const password = randomBytes(18).toString('hex') + 'aQ!';
const media = Buffer.from('0123456789abcdef');
let calls=0, app;
const upstream = createServer(async (req,res) => {
  for await (const chunk of req) {}
  if (req.url === '/ping') { res.end('pong'); return; }
  if (req.url !== '/v1/videos/generations') {res.writeHead(404).end();return;}
  calls++;
  res.writeHead(200,{'Content-Type':'application/json'});
  res.end(JSON.stringify({data:[{url:'https://example.com/mock.mp4'}]}));
});
try {
  const url=await listen(upstream);
  app=createGateway({dataDir:dir,bootstrapPassword:password,adminOrigin,
    officialSync:false,upstream:url,extendedUpstream:url,
    mediaFetch:async()=>new Response(media,{headers:{'Content-Type':'video/mp4'}})});
  app.store.data.accounts=[{id:'demo', name:'Fixture', enabled:true, region:'sg', status:'ready',
    credential:app.store.encrypt('sg-test-only'),fingerprint:'demo',requests:0,success:0}];
  app.store.data.keys=[{id:'k',name:'Fixture',enabled:true,keyHash:hash(apiKey),encryptedKey:app.store.encrypt(apiKey),
    preview:'fixture',requests:0,success:0,dailyLimit:2,usageDay:'',usedToday:0}];
  app.store.save();
  const base=await listen(app.server);
  const request = async (route, opts={}, status=200) => {
    const res=await fetch(base+route,{...opts,signal:AbortSignal.timeout(12000)});
    assert.equal(res.status,status,route+' returned HTTP '+res.status);
    return res;
  };
  const html=await (await request('/')).text(),js=await (await request('/app.js')).text();
  assert.equal(html,read('index.html'));assert.equal(js,read('app.js'));
  const login=await request('/admin/api/login',{method:'POST',headers:{Origin:adminOrigin,'Content-Type':'application/json'},
    body:JSON.stringify({username:'admin',password})});
  const cookie=login.headers.get('set-cookie').split(';')[0];
  await login.json();
  const adminChecks=[];
  for(const [slug,label,route,field] of modules) {
    assert.ok(html.includes('data-tab="'+slug+'"') && html.includes('data-view="'+slug+'"') && html.includes(label),label);
    assert.ok(js.includes(slug+':load'),label+' loader');
    const endpoint='/admin/api/'+route;
    const data=await (await request(endpoint,{headers:{cookie}})).json();
    assert.ok(Object.hasOwn(data,field),endpoint+' missing '+field);
    adminChecks.push({module:label,endpoint,http:200});
  }
  const headers={Authorization:'Bearer '+apiKey};
  const spec=await (await request('/openapi.json')).json();
  assert.deepEqual(Object.keys(spec.paths).sort(),Object.keys(expected.paths).sort());
  await (await request('/v1/models',{},401)).text();
  for (const endpoint of ['/v1/models','/v1/projects','/v1/queue','/v1/videos']) await (await request(endpoint,{headers})).json();
  const model='jimeng-video-seedance-2.5';
  await (await request('/v1/models/'+model,{headers})).json();
  const params={method:'POST',headers:{...headers,'Content-Type':'application/json','Idempotency-Key':'fixture-shot-1'},
    body:JSON.stringify({model,prompt:'test video',seconds:5,size:'1280x720'})};
  const preview=await (await request('/v1/videos/validate',params)).json();
  assert.equal(preview.quota_consumed,false);assert.equal(preview.generation_submitted,false);assert.equal(calls,0);
  const [one,two]=await Promise.all([0,1].map(async()=> (await request('/v1/videos',params)).json()));
  assert.ok(one.id);assert.equal(one.id,two.id);
  const path='/v1/videos/'+one.id;
  let state;
  for(let i=0;i<100;i++) {
    state=await (await request(path,{headers})).json();
    if (state.status==='completed'||state.status==='failed') break;
    await pause(50);
  }
  assert.equal(state.status,'completed');assert.equal(calls,1);
  await request(path+'/content',{method:'HEAD',headers});
  const result=await request(path+'/content',{headers:{...headers,Range:'bytes=0-3'}},206);
  assert.equal(await result.text(),'0123');
  const report={result:'passed',mode:'isolated loopback; simulated upstream and media',paid_generations:0,
    adminChecks,api:{paths:Object.keys(spec.paths).length,unauthorized:401,model_detail:200,preflight:200,
    submissions:2,unique_mock_generations:calls,job:state.status,content_head:200,content_range:206}};
  console.log(JSON.stringify(process.argv[3]==='--export'?{report,spec:expected}:report,null,2));
} finally {
  if(app) await app.close();
  upstream.close();upstream.closeIdleConnections?.();
  rmSync(dir,{recursive:true,force:true});
}
