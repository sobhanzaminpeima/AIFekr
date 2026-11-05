// AIFekr Live (turn mode) client logic, kept free of React Native imports so it can be unit tested.
// Server: GET /api/live (bootstrap), POST /api/live/turn (multipart), /api/live/conversations[/id].
// The server charges each turn once and refunds when speech synthesis fails;
// the client must never retry a turn POST automatically (there is no idempotency key).
import {z} from 'zod';
import type {Locale} from './i18n';

export const bootstrapSchema=z.object({
 enabled:z.boolean(),
 voices:z.array(z.object({id:z.string(),key:z.string(),name:z.string(),gender:z.string()})),
 costs:z.object({turn:z.number().nonnegative(),per100:z.number().nonnegative()}),
 credits:z.number(),
 typicalTurn:z.number().nonnegative(),
 realtime:z.object({enabled:z.boolean(),creditsPerMinute:z.number(),maxMinutes:z.number(),freeMinute:z.boolean()}).nullable().optional(),
});
export type LiveBootstrap=z.infer<typeof bootstrapSchema>;
export const turnSchema=z.object({conversationId:z.string(),transcript:z.string(),reply:z.string(),audio:z.array(z.string().max(4_000_000)).max(6),credits:z.number(),balance:z.number()});
export type LiveTurn=z.infer<typeof turnSchema>;
export const conversationsSchema=z.object({conversations:z.array(z.object({id:z.string(),title:z.string().nullable().optional(),updatedAt:z.string()}))});
export const linesSchema=z.object({id:z.string(),title:z.string().nullable().optional(),messages:z.array(z.object({role:z.string(),content:z.string()}))});
export const errorSchema=z.object({error:z.string(),required:z.number().optional(),available:z.number().optional(),transcript:z.string().optional(),reply:z.string().optional()});

export type Line={role:'user'|'assistant';content:string};
/** Same window the server keeps (12 lines), only used when the server has no saved copy. */
export function appendHistory(history:readonly Line[],transcript:string,reply:string,max=12):Line[]{
 return [...history,{role:'user' as const,content:transcript},{role:'assistant' as const,content:reply}].slice(-max);
}
/** Mirrors lib/live/service.ts turnCredits so the screen can show the price of the answer it just heard. */
export function turnCredits(chars:number,costs:{turn:number;per100:number}){return costs.turn+costs.per100*Math.ceil(Math.max(1,chars)/100);}

// ---- Conversation state machine ----
export type Phase='idle'|'listening'|'thinking'|'speaking';
export type LiveEvent={type:'listen'}|{type:'stopListening'}|{type:'answer'}|{type:'spoken'}|{type:'interrupt'}|{type:'fail'}|{type:'end'};
/**
 * idle → listening → thinking → speaking → (hands-free) listening …
 * Tapping the mic while the assistant speaks is an interruption: playback stops and listening starts at once.
 * Anything arriving in the wrong phase (a late answer after the user hung up) is ignored.
 */
export function nextPhase(phase:Phase,event:LiveEvent):Phase{
 switch(event.type){
  case 'end':return 'idle';
  case 'fail':return 'idle';
  case 'listen':return phase==='idle'?'listening':phase;
  case 'interrupt':return phase==='speaking'?'listening':phase;
  case 'stopListening':return phase==='listening'?'thinking':phase;
  case 'answer':return phase==='thinking'?'speaking':phase;
  case 'spoken':return phase==='speaking'?'listening':phase;
 }
}

// ---- End-of-speech detection from recorder metering (dBFS) ----
export type SilenceConfig={speechDb:number;silenceMs:number;minSpeechMs:number;noSpeechMs:number;maxMs:number};
export const defaultSilence:SilenceConfig={speechDb:-40,silenceMs:1300,minSpeechMs:300,noSpeechMs:9000,maxMs:60000};
export type SilenceVerdict='waiting'|'speaking'|'done'|'noSpeech';
/** Feed it every metering sample; it says when the user has finished talking (or never started). */
export class SilenceDetector{
 private start:number|null=null;private speechStart:number|null=null;private lastLoud:number|null=null;private heard=false;
 constructor(private config:SilenceConfig=defaultSilence){}
 feed(db:number|undefined,now:number):SilenceVerdict{
  if(this.start===null)this.start=now;
  const elapsed=now-this.start;
  if(elapsed>=this.config.maxMs)return this.heard?'done':'noSpeech';
  const loud=typeof db==='number'&&Number.isFinite(db)&&db>=this.config.speechDb;
  if(loud){if(this.speechStart===null)this.speechStart=now;this.lastLoud=now;if(now-this.speechStart>=this.config.minSpeechMs)this.heard=true;}
  else if(!this.heard)this.speechStart=null;
  if(!this.heard)return elapsed>=this.config.noSpeechMs?'noSpeech':'waiting';
  return this.lastLoud!==null&&now-this.lastLoud>=this.config.silenceMs?'done':'speaking';
 }
}

// ---- Errors the server returns, as words a person can act on ----
const messages={
 fa:{LIVE_UNAVAILABLE:'آی‌فکر لایو الان در دسترس نیست. کمی بعد دوباره امتحان کن.',UNSUPPORTED_VOICE:'این صدا دیگر در دسترس نیست؛ صدای دیگری انتخاب کن.',INSUFFICIENT_CREDITS:'اعتبارت برای این گفت‌وگو کافی نیست.',INVALID_AUDIO:'صدای ضبط‌شده قابل استفاده نبود. دوباره بگو.',NO_SPEECH:'صدایی نشنیدم. دوباره بگو.',EMPTY_TURN:'صدایی نشنیدم. دوباره بگو.',TRANSCRIPTION_FAILED:'صدایت به متن تبدیل نشد. دوباره بگو.',ANSWER_FAILED:'پاسخ آماده نشد و هزینه‌ای کم نشد. دوباره امتحان کن.',SPEECH_FAILED:'پاسخ خوانده نشد و اعتبار برگشت داده شد.',RATE_LIMITED:'کمی آهسته‌تر؛ چند ثانیه صبر کن.',network:'ارتباط قطع شد. اگر پاسخی نیامد، هزینه‌ای کم نشده یا برگشت داده می‌شود؛ تاریخچه را ببین.',denied:'برای گفت‌وگو، اجازهٔ میکروفون را بده.',fallback:'مشکلی پیش آمد. دوباره امتحان کن.'},
 en:{LIVE_UNAVAILABLE:'AIFekr Live is unavailable right now. Try again shortly.',UNSUPPORTED_VOICE:'That voice is no longer available; pick another.',INSUFFICIENT_CREDITS:'You do not have enough credits for this conversation.',INVALID_AUDIO:'The recording could not be used. Please say it again.',NO_SPEECH:"I didn't hear anything. Please say it again.",EMPTY_TURN:"I didn't hear anything. Please say it again.",TRANSCRIPTION_FAILED:'Your speech could not be transcribed. Please say it again.',ANSWER_FAILED:'No answer was produced and nothing was charged. Please try again.',SPEECH_FAILED:'The answer could not be spoken; the credits were refunded.',RATE_LIMITED:'Slow down a little; wait a few seconds.',network:'The connection dropped. Check history to see whether the turn went through.',denied:'Allow microphone access to talk.',fallback:'Something went wrong. Please try again.'},
 tr:{LIVE_UNAVAILABLE:'AIFekr Live şu anda kullanılamıyor. Biraz sonra tekrar dene.',UNSUPPORTED_VOICE:'Bu ses artık yok; başka bir ses seç.',INSUFFICIENT_CREDITS:'Bu sohbet için yeterli kredin yok.',INVALID_AUDIO:'Kayıt kullanılamadı. Lütfen tekrar söyle.',NO_SPEECH:'Bir şey duymadım. Lütfen tekrar söyle.',EMPTY_TURN:'Bir şey duymadım. Lütfen tekrar söyle.',TRANSCRIPTION_FAILED:'Konuşman metne çevrilemedi. Lütfen tekrar söyle.',ANSWER_FAILED:'Yanıt üretilemedi, ücret alınmadı. Tekrar dene.',SPEECH_FAILED:'Yanıt seslendirilemedi; kredi iade edildi.',RATE_LIMITED:'Biraz yavaşla; birkaç saniye bekle.',network:'Bağlantı koptu. Turun gidip gitmediğini geçmişten kontrol et.',denied:'Konuşmak için mikrofon izni ver.',fallback:'Bir sorun oluştu. Tekrar dene.'},
} as const;
export type LiveErrorCode=keyof typeof messages.en;
export function liveErrorMessage(code:string,locale:Locale):string{
 const table=messages[locale] as Record<string,string>;
 return table[code]??table.fallback;
}
/** Errors after which listening again is pointless until the user acts (top up, pick a voice, wait). */
export const stopsConversation=(code:string)=>['LIVE_UNAVAILABLE','UNSUPPORTED_VOICE','INSUFFICIENT_CREDITS','RATE_LIMITED','denied','network'].includes(code);
