import fs from 'node:fs';import path from 'node:path';import https from 'node:https';import crypto from 'node:crypto';
const [root,port,host='127.0.0.1']=process.argv.slice(2),plan=JSON.parse(fs.readFileSync(path.join(root,'runtime.json'),'utf8')),publicDir=path.join(root,plan.code_relative,'public');
const sha=body=>crypto.createHash('sha256').update(body).digest('hex');
function get(url){return new Promise((resolve,reject)=>{const req=https.get({host,port:Number(port),path:url,headers:{Host:'www.baby521.com'},rejectUnauthorized:false},res=>{const chunks=[];res.on('data',chunk=>chunks.push(chunk));res.on('end',()=>resolve({status:res.statusCode,body:Buffer.concat(chunks)}));});req.setTimeout(10000,()=>req.destroy(new Error('Isolated proxy timed out')));req.on('error',reject);});}
let result,last;
for(let attempt=0;attempt<45;attempt++){
 try{const home=await get('/'),script=await get('/app.js');if(home.status!==200||!home.body.equals(fs.readFileSync(path.join(publicDir,'index.html')))||script.status!==200||!script.body.equals(fs.readFileSync(path.join(publicDir,'app.js'))))throw new Error('Unexpected proxy response '+home.status+'/'+script.status);result={result:'passed',website_https:200,script_https:200,website_sha256:sha(home.body),script_sha256:sha(script.body),paid_generations:0};break;}catch(error){last=error.message;await new Promise(resolve=>setTimeout(resolve,2000));}
}
if(!result)throw new Error('Restored proxy did not become ready: '+last);console.log(JSON.stringify(result));
