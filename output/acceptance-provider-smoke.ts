import {refreshSpeechCatalog,synthesize} from '../src/lib/voice-studio/provider';
import {workersAiCredentials,workersAiImage} from '../src/lib/cloudflare/workersAi';
import {writeFileSync,mkdirSync} from 'node:fs';
import {prisma} from '../src/lib/db/prisma';
async function main(){
 const dir='/tmp/aifekr-acceptance-20261101';mkdirSync(dir,{recursive:true,mode:0o700});
 const results:any[]=[];
 async function run(name:string,fn:()=>Promise<any>){if(process.env.SMOKE_ONLY && name!==process.env.SMOKE_ONLY)return;const start=Date.now();try{results.push({name,ok:true,ms:Date.now()-start,...await fn()});}catch(e:any){results.push({name,ok:false,code:/^[A-Z_0-9]+$/.test(e.code||e.message)?(e.code||e.message):'PROBE_FAILED'});}console.log(JSON.stringify(results.at(-1)));}
 await run('cloudflare-text',async()=>{const c=await workersAiCredentials();const r=await fetch(c.baseURL+'/chat/completions',{method:'POST',headers:{Authorization:'Bearer '+c.key,'Content-Type':'application/json'},body:JSON.stringify({model:'@cf/meta/llama-3.3-70b-instruct-fp8-fast',messages:[{role:'user',content:'Reply with OK.'}],max_tokens:16}),signal:AbortSignal.timeout(45000)});if(!r.ok)throw Error('HTTP_'+r.status);const j:any=await r.json();return {hasText:!!j.choices?.[0]?.message?.content,usage:j.usage};});
 await run('cloudflare-image',async()=>{const b=await workersAiImage('@cf/black-forest-labs/flux-1-schnell','A small orange geometric cube on a white background, clean product illustration.');writeFileSync(dir+'/image.png',b,{mode:0o600});return {bytes:b.length};});
 await run('elevenlabs-voice',async()=>{const c=await refreshSpeechCatalog({persist:false});const model=c.models.find(m=>m.id==='eleven_flash_v2_5');const voice=c.voices[0];if(!model||!voice)throw Error('CATALOG_MISSING');const b=await synthesize({text:'Hello from AIFekr.',voiceId:voice.id,modelId:model.id,language:'en',settings:{}},async()=>{});writeFileSync(dir+'/voice.mp3',b,{mode:0o600});return {model:model.id,bytes:b.length,characters:17};});
 writeFileSync(dir+'/results.json',JSON.stringify(results,null,2),{mode:0o600});await prisma.$disconnect();
}main().catch(()=>{console.error('SMOKE_ABORTED');process.exitCode=1;});
