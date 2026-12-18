// Pure paper-trading helpers (no React Native imports, so tests can load them).
/** Reward-to-risk and sanity check for a paper trade; mirrors what the web form refuses. */
export function tradePlanCheck(side:'buy'|'sell',entry:number,stop:number,target:number):{ok:boolean;rr:number|null}{
 if(![entry,stop,target].every(v=>Number.isFinite(v)&&v>0))return {ok:false,rr:null};
 const risk=side==='buy'?entry-stop:stop-entry,reward=side==='buy'?target-entry:entry-target;
 if(risk<=0||reward<=0)return {ok:false,rr:null};
 return {ok:true,rr:Math.round(reward/risk*100)/100};
}
