/** Mirrors the server's Voice Studio estimate (lib/voice-studio/domain.ts) so the button shows the reserved cost before tapping. */
export function estimatedSeconds(text:string,language:string){
 const words=text.trim().split(/\s+/u).filter(Boolean).length,chars=Array.from(text).length;
 return Math.max(1,words*60/(language==='fa'?95:110),chars/(language==='fa'?9:12));
}
export function voiceCredits(seconds:number,policy:{creditsPerInterval:number;billingInterval:number}){
 if(!Number.isFinite(seconds)||seconds<=0||policy.billingInterval<=0)return 0;
 return Math.ceil(seconds/policy.billingInterval)*policy.creditsPerInterval;
}
