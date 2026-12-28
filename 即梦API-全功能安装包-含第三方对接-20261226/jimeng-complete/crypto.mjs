import fs from 'node:fs';import crypto from 'node:crypto';import {pipeline} from 'node:stream/promises';import {fileURLToPath} from 'node:url';import path from 'node:path';
const magic=Buffer.from('JIMENG-BACKUP-1\n');
function keyFor(password,header){if(!password||password.length<20)throw new Error('Backup password is missing or too short');return crypto.scryptSync(password,Buffer.from(header.salt,'base64'),32,{N:32768,r:8,p:1,maxmem:96*1024*1024});}
export async function encryptFile(input,output,password){
 const header=Buffer.from(JSON.stringify({cipher:'aes-256-gcm',kdf:'scrypt-32768-8-1',salt:crypto.randomBytes(32).toString('base64'),iv:crypto.randomBytes(12).toString('base64')})),size=Buffer.alloc(4);size.writeUInt32BE(header.length);const parsed=JSON.parse(header),key=keyFor(password,parsed),cipher=crypto.createCipheriv('aes-256-gcm',key,Buffer.from(parsed.iv,'base64'));cipher.setAAD(header);
 const fd=fs.openSync(output,'wx',0o600);try{fs.writeSync(fd,magic);fs.writeSync(fd,size);fs.writeSync(fd,header);}finally{fs.closeSync(fd);}
 try{await pipeline(fs.createReadStream(input),cipher,fs.createWriteStream(output,{flags:'a',mode:0o600}));fs.appendFileSync(output,cipher.getAuthTag());}catch(error){if(fs.existsSync(output))fs.unlinkSync(output);throw error;}finally{key.fill(0);}
}
export async function decryptFile(input,output,password){
 if(fs.existsSync(output))throw new Error('Refusing to overwrite an existing decrypted archive');const fd=fs.openSync(input,'r');let header,start,end,tag;
 try{const prefix=Buffer.alloc(magic.length+4);if(fs.readSync(fd,prefix,0,prefix.length,0)!==prefix.length||!prefix.subarray(0,magic.length).equals(magic))throw new Error('Unknown backup format');const count=prefix.readUInt32BE(magic.length);if(count<20||count>4096)throw new Error('Invalid backup header');header=Buffer.alloc(count);if(fs.readSync(fd,header,0,count,prefix.length)!==count)throw new Error('Incomplete backup');start=prefix.length+count;end=fs.fstatSync(fd).size-17;if(end<start)throw new Error('Incomplete encrypted payload');tag=Buffer.alloc(16);fs.readSync(fd,tag,0,16,end+1);}finally{fs.closeSync(fd);}
 const parsed=JSON.parse(header);if(parsed.cipher!=='aes-256-gcm'||parsed.kdf!=='scrypt-32768-8-1')throw new Error('Unsupported encryption format');const key=keyFor(password,parsed),decipher=crypto.createDecipheriv('aes-256-gcm',key,Buffer.from(parsed.iv,'base64'));decipher.setAAD(header);decipher.setAuthTag(tag);
 try{await pipeline(fs.createReadStream(input,{start,end}),decipher,fs.createWriteStream(output,{flags:'wx',mode:0o600}));}catch{if(fs.existsSync(output))fs.unlinkSync(output);throw new Error('Password incorrect or backup damaged; nothing restored');}finally{key.fill(0);}
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{let password='';for await(const chunk of process.stdin)password+=chunk;password=password.trim();const [action,input,output]=process.argv.slice(2);if(!['encrypt','decrypt'].includes(action)||!input||!output)throw new Error('Usage: node crypto.mjs encrypt|decrypt INPUT OUTPUT < PASSWORD_FILE');await(action==='encrypt'?encryptFile:decryptFile)(input,output,password);console.log(JSON.stringify({action,result:'passed',output_bytes:fs.statSync(output).size}));}catch(error){console.error(error.message);process.exitCode=1;}
}
