// Streams a server-sent-events answer from an existing AIFekr tool route
// (business doctor, meeting room, website designer). Same Bearer session and
// SSE framing as chat; credits are charged by the server exactly as on the web.
import {ApiError,authorizedFetch} from './api';
import type {Locale} from './i18n';
import {SseParser} from './sse';

export async function streamTool(path:string,body:unknown,locale:Locale,onText:(full:string)=>void,signal?:AbortSignal):Promise<string>{
 const response=await authorizedFetch(path,locale,{method:'POST',signal,body:JSON.stringify(body)});
 if(!response.ok){
  let message=`HTTP ${response.status}`;
  try{const data=await response.json() as {error?:unknown};if(typeof data.error==='string')message=data.error;}catch{/* not JSON */}
  throw new ApiError(response.status,message);
 }
 if(!response.body){const text=await response.text();const parser=new SseParser();let all='';for(const e of parser.push(text+'\n\n')){if(e.error)throw new Error(e.error);if(e.text)all+=e.text;}onText(all);return all;}
 const reader=response.body.getReader(),decoder=new TextDecoder(),parser=new SseParser();let answer='';
 while(true){const {done,value}=await reader.read();if(done)break;for(const event of parser.push(decoder.decode(value,{stream:true}))){if(event.error)throw new Error(event.error);if(event.text){answer+=event.text;if(answer.length>1000000)throw new Error('Response too large');onText(answer);}}}
 return answer;
}
