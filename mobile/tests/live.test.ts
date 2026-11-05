import {describe,expect,it} from 'vitest';
import {SilenceDetector,appendHistory,bootstrapSchema,liveErrorMessage,nextPhase,stopsConversation,turnCredits,turnSchema,type Phase} from '../src/live';

describe('nextPhase',()=>{
 it('runs one full hands-free turn',()=>{
  let p:Phase='idle';
  for(const type of ['listen','stopListening','answer','spoken'] as const)p=nextPhase(p,{type});
  expect(p).toBe('listening');
 });
 it('lets the user cut in only while the assistant speaks',()=>{
  expect(nextPhase('speaking',{type:'interrupt'})).toBe('listening');
  expect(nextPhase('thinking',{type:'interrupt'})).toBe('thinking');
  expect(nextPhase('idle',{type:'interrupt'})).toBe('idle');
 });
 it('ignores a late answer after hanging up',()=>{
  expect(nextPhase('idle',{type:'answer'})).toBe('idle');
  expect(nextPhase('listening',{type:'answer'})).toBe('listening');
 });
 it('always returns to idle on end or failure',()=>{
  for(const p of ['idle','listening','thinking','speaking'] as Phase[]){expect(nextPhase(p,{type:'end'})).toBe('idle');expect(nextPhase(p,{type:'fail'})).toBe('idle');}
 });
});

describe('SilenceDetector',()=>{
 const feed=(d:SilenceDetector,samples:[number|undefined,number][])=>samples.map(([db,t])=>d.feed(db,t));
 it('finishes after speech followed by a pause',()=>{
  const d=new SilenceDetector();
  const out=feed(d,[[-60,0],[-20,100],[-20,300],[-20,500],[-55,600],[-55,1500],[-55,1900]]);
  expect(out.at(-2)).toBe('speaking');
  expect(out.at(-1)).toBe('done');
 });
 it('does not treat a short click as speech',()=>{
  const d=new SilenceDetector();
  expect(feed(d,[[-60,0],[-10,100],[-60,200],[-60,3000]]).at(-1)).toBe('waiting');
 });
 it('gives up when nobody speaks',()=>{
  const d=new SilenceDetector();
  expect(feed(d,[[-60,0],[-60,9100]]).at(-1)).toBe('noSpeech');
 });
 it('stops at the 60 s recording cap',()=>{
  const d=new SilenceDetector();
  expect(feed(d,[[-20,0],[-20,400],[-20,60000]]).at(-1)).toBe('done');
 });
 it('treats missing metering as silence',()=>{
  const d=new SilenceDetector();
  expect(feed(d,[[undefined,0],[undefined,500]]).at(-1)).toBe('waiting');
 });
});

describe('history and price',()=>{
 it('keeps the last lines only',()=>{
  let h=appendHistory([],'a','b');
  for(let i=0;i<10;i++)h=appendHistory(h,`q${i}`,`r${i}`);
  expect(h).toHaveLength(12);
  expect(h.at(-1)).toEqual({role:'assistant',content:'r9'});
 });
 it('mirrors the server turn price',()=>{
  // live_turn=2, live_tts_100=7 (owner-approved prices).
  expect(turnCredits(200,{turn:2,per100:7})).toBe(16);
  expect(turnCredits(0,{turn:2,per100:7})).toBe(9);
  expect(turnCredits(201,{turn:2,per100:7})).toBe(23);
 });
});

describe('server contract',()=>{
 it('parses the bootstrap and a turn as the server returns them',()=>{
  expect(bootstrapSchema.parse({enabled:true,voices:[{id:'v',key:'fika',name:'Fika',gender:'female'}],costs:{turn:2,per100:7},credits:120,typicalTurn:16,realtime:null}).enabled).toBe(true);
  expect(turnSchema.parse({conversationId:'c',transcript:'سلام',reply:'سلام!',audio:['AAAA'],credits:9,balance:111}).audio).toHaveLength(1);
 });
 it('rejects a malformed turn',()=>{
  expect(turnSchema.safeParse({conversationId:'c',reply:'x'}).success).toBe(false);
 });
});

describe('errors',()=>{
 it('maps every known code to a message in every language and falls back otherwise',()=>{
  for(const lang of ['fa','en','tr'] as const){
   for(const code of ['LIVE_UNAVAILABLE','INSUFFICIENT_CREDITS','NO_SPEECH','SPEECH_FAILED','RATE_LIMITED','network','denied'])expect(liveErrorMessage(code,lang)).not.toBe(liveErrorMessage('???',lang));
  }
 });
 it('stops the hands-free loop when retrying cannot help',()=>{
  expect(stopsConversation('INSUFFICIENT_CREDITS')).toBe(true);
  expect(stopsConversation('network')).toBe(true);
  expect(stopsConversation('NO_SPEECH')).toBe(false);
 });
});
