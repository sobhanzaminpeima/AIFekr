import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {ActivityIndicator,Pressable,StyleSheet,TextInput,View} from 'react-native';
import {randomUUID} from 'expo-crypto';
import {z} from 'zod';
import {ApiError,authorizedFetch} from '../api';
import type {Locale} from '../i18n';
import {fonts,radius,space,type as typeScale} from '../design';
import {AppText,Banner,Button,Card,Chip,Icon,Row} from '../ui/kit';
import {GradientCard} from '../ui/brand';
import {Labeled,Options} from '../ui/forms';
import {numberFormat,useTheme} from '../ui/theme';
import {MediaPlayback} from './MediaPlayback';
import {estimatedSeconds,voiceCredits} from '../voice';

const voiceSchema=z.object({id:z.string(),name:z.string(),preview:z.string().nullable().optional(),labels:z.record(z.string(),z.string()).optional()});
const bootSchema=z.object({
 access:z.object({planAllowed:z.boolean(),trialRemaining:z.number().optional(),trialMaxSeconds:z.number().optional(),storageReady:z.boolean()}),
 policy:z.object({enabled:z.boolean(),maxCharacters:z.number(),maxDurationSeconds:z.number(),creditsPerInterval:z.number(),billingInterval:z.number(),allowedModels:z.array(z.string()),allowedVoices:z.array(z.string())}),
 catalog:z.object({models:z.array(z.object({id:z.string(),name:z.string(),languages:z.array(z.object({id:z.string(),name:z.string()}))})),voices:z.array(voiceSchema)}).nullable(),
 catalogError:z.string().nullable(),
 credits:z.number(),
});
const generationSchema=z.object({id:z.string(),status:z.string(),chargedCredits:z.number(),refundedCredits:z.number().nullable().optional(),durationMs:z.number().nullable().optional(),errorCode:z.string().nullable().optional(),createdAt:z.string()});
type Boot=z.infer<typeof bootSchema>;type Generation=z.infer<typeof generationSchema>;

const copy={
 fa:{text:'متن گویندگی',placeholder:'متنی که باید خوانده شود را بنویس…',voice:'صدا',language:'زبان',generate:(n:string)=>`بساز · ${n} اعتبار`,files:'فایل‌های صوتی',empty:'بعد از اولین ساخت، فایل‌ها اینجا می‌آیند.',seconds:'ثانیه',play:'پخش',
  status:{QUEUED:'در صف',RUNNING:'در حال ساخت',READY:'آماده',FAILED:'ناموفق',CANCELLED:'لغو شد',REVIEW:'نیاز به بررسی'} as Record<string,string>,refunded:'برگشت',
  disabled:'تولید صدا هنوز توسط مدیر فعال نشده است.',plan:'برای استودیوی صدا به پلن مناسب نیاز داری. از بخش «شما» اعتبار یا اشتراک بخر.',trial:(n:string,s:string)=>`می‌توانی ${n} نمونهٔ کوتاه تا ${s} ثانیه بسازی؛ هزینه از اعتبارت کم می‌شود و اگر ناموفق باشد برمی‌گردد.`,
  storage:'فضای ذخیرهٔ فایل‌های صوتی روی سرور آماده نیست.',catalog:'فهرست صداها هنوز آماده نیست؛ بعداً دوباره سر بزن.',tooLong:(s:string)=>`این متن برای یک بار ساخت طولانی است (حداکثر حدود ${s} ثانیه). کوتاه‌ترش کن یا از نسخهٔ وب استفاده کن.`,
  credits:'اعتبار کافی نیست؛ از بخش «شما» شارژ کن.',failed:'عملیات انجام نشد',playFailed:'لینک پخش دریافت نشد.',loadFailed:'استودیوی صدا باز نشد.',retry:'تلاش دوباره',estimate:(s:string)=>`حدود ${s} ثانیه`},
 en:{text:'Narration text',placeholder:'Write what should be spoken…',voice:'Voice',language:'Language',generate:(n:string)=>`Create · ${n} credits`,files:'Audio files',empty:'Your files appear here after the first creation.',seconds:'s',play:'Play',
  status:{QUEUED:'Queued',RUNNING:'Creating',READY:'Ready',FAILED:'Failed',CANCELLED:'Cancelled',REVIEW:'Needs review'} as Record<string,string>,refunded:'refunded',
  disabled:'Voice generation is not enabled by the admin yet.',plan:'Voice Studio needs a suitable plan. Buy credits or a plan in the You tab.',trial:(n:string,s:string)=>`You can create ${n} short sample(s) of up to ${s} seconds. It uses your credits and is refunded if it fails.`,
  storage:'Audio storage is not ready on the server.',catalog:'The voice list is not ready yet; check back later.',tooLong:(s:string)=>`This text is too long for one creation (about ${s} seconds max). Shorten it or use the web version.`,
  credits:'Not enough credits. Top up in the You tab.',failed:'Action failed',playFailed:'Could not get the playback link.',loadFailed:'Voice Studio could not be opened.',retry:'Retry',estimate:(s:string)=>`About ${s} s`},
 tr:{text:'Seslendirme metni',placeholder:'Seslendirilecek metni yaz…',voice:'Ses',language:'Dil',generate:(n:string)=>`Oluştur · ${n} kredi`,files:'Ses dosyaları',empty:'İlk üretimden sonra dosyalar burada görünür.',seconds:'sn',play:'Oynat',
  status:{QUEUED:'Sırada',RUNNING:'Hazırlanıyor',READY:'Hazır',FAILED:'Başarısız',CANCELLED:'İptal edildi',REVIEW:'İnceleme gerekli'} as Record<string,string>,refunded:'iade',
  disabled:'Ses üretimi yönetici tarafından henüz açılmadı.',plan:'Ses Stüdyosu için uygun bir plan gerekir. Siz sekmesinden kredi veya plan al.',trial:(n:string,s:string)=>`${n} kısa örnek (en fazla ${s} sn) oluşturabilirsin. Kredin kullanılır, başarısız olursa iade edilir.`,
  storage:'Sunucuda ses depolama hazır değil.',catalog:'Ses listesi henüz hazır değil; daha sonra tekrar bak.',tooLong:(s:string)=>`Bu metin tek üretim için uzun (en fazla yaklaşık ${s} sn). Kısalt veya web sürümünü kullan.`,
  credits:'Yetersiz kredi. Siz sekmesinden yükle.',failed:'İşlem başarısız',playFailed:'Oynatma bağlantısı alınamadı.',loadFailed:'Ses Stüdyosu açılamadı.',retry:'Tekrar dene',estimate:(s:string)=>`Yaklaşık ${s} sn`},
} as const;

const languageNames:Record<Locale,Record<string,string>>={fa:{fa:'فارسی',en:'انگلیسی',tr:'ترکی',ar:'عربی',de:'آلمانی'},en:{fa:'Persian',en:'English',tr:'Turkish',ar:'Arabic',de:'German'},tr:{fa:'Farsça',en:'İngilizce',tr:'Türkçe',ar:'Arapça',de:'Almanca'}};

async function voiceApi(path:string,locale:Locale,init:RequestInit={}){
 const response=await authorizedFetch(path,locale,init),data:unknown=await response.json().catch(()=>null);
 if(!response.ok)throw new ApiError(response.status,z.object({code:z.string()}).safeParse(data).data?.code||`HTTP ${response.status}`);
 return data;
}

/** Text → voice → create, using the same server, credits and policy as the web Voice Studio. One part per creation. */
export function VoiceStudioPanel({locale,onError}:{locale:Locale;onError:(err:unknown)=>void}){
 const {c,rtl}=useTheme();const t=copy[locale];
 const [boot,setBoot]=useState<Boot|null>(null),[loadFailed,setLoadFailed]=useState(false),[revision,setRevision]=useState(0);
 const [text,setText]=useState(''),[language,setLanguage]=useState<string>(locale),[voiceId,setVoiceId]=useState(''),[projectId,setProjectId]=useState<string|null>(null);
 const [generations,setGenerations]=useState<Generation[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState(''),[urls,setUrls]=useState<Record<string,string>>({});
 useEffect(()=>{let active=true;
  // eslint-disable-next-line react-hooks/set-state-in-effect
  setLoadFailed(false);voiceApi('/api/voice-studio',locale).then(raw=>{if(!active)return;const data=bootSchema.parse(raw);setBoot(data);}).catch(err=>{if(active){setLoadFailed(true);onError(err);}});return()=>{active=false;};},[locale,revision,onError]);
 const models=useMemo(()=>boot?.catalog?.models.filter(m=>boot.policy.allowedModels.includes(m.id))??[],[boot]);
 const languages=useMemo(()=>[...new Set(models.flatMap(m=>m.languages.map(l=>l.id)))].filter(id=>['fa','en','tr','ar','de'].includes(id)),[models]);
 const lang=languages.includes(language)?language:languages[0]??language;
 const model=models.find(m=>m.languages.some(l=>l.id===lang));
 const voices=useMemo(()=>boot?.catalog?.voices.filter(v=>!boot.policy.allowedVoices.length||boot.policy.allowedVoices.includes(v.id))??[],[boot]);
 const voice=voices.find(v=>v.id===voiceId)??voices[0];
 const trial=!!boot&&!boot.access.planAllowed&&(boot.access.trialRemaining??0)>0;
 const maxSeconds=boot?(trial?Math.min(boot.policy.maxDurationSeconds,boot.access.trialMaxSeconds??30):boot.policy.maxDurationSeconds):60;
 const seconds=text.trim()?estimatedSeconds(text,lang):0;
 const cost=boot&&seconds?voiceCredits(Math.min(seconds,maxSeconds),boot.policy):0;
 // Same request → same idempotency key, so a retry after a dropped connection never charges twice.
 const pending=useRef<{hash:string;key:string}|null>(null);
 const refresh=useCallback(async(id:string)=>{const raw=await voiceApi(`/api/voice-studio?project=${encodeURIComponent(id)}`,locale);const list=z.object({generations:z.array(generationSchema)}).parse(raw).generations;setGenerations(list);return list;},[locale]);
 useEffect(()=>{if(!projectId||!generations.some(g=>['QUEUED','RUNNING'].includes(g.status)))return;const timer=setInterval(()=>{void refresh(projectId).catch(onError);},4000);return()=>clearInterval(timer);},[projectId,generations,refresh,onError]);
 const blocked=!boot?'':!boot.policy.enabled?t.disabled:!boot.access.planAllowed&&!trial?t.plan:!boot.access.storageReady?t.storage:!boot.catalog?t.catalog:seconds>maxSeconds?t.tooLong(numberFormat(locale,Math.round(maxSeconds))):cost>boot.credits?t.credits:'';
 const message=(code:string)=>({INSUFFICIENT_CREDITS:t.credits,VOICE_STUDIO_DISABLED:t.disabled,PLAN_REQUIRED:t.plan,PRIVATE_STORAGE_REQUIRED:t.storage} as Record<string,string>)[code]??`${t.failed}: ${code}`;
 async function create(){
  if(!boot||!voice||!model||!text.trim()||busy||blocked)return;setBusy(true);setError('');
  try{
   const saved=z.object({project:z.object({id:z.string()})}).parse(await voiceApi('/api/voice-studio',locale,{method:'POST',body:JSON.stringify({action:'save',...(projectId?{id:projectId}:{}),name:text.trim().slice(0,60),text,language:lang})}));
   setProjectId(saved.project.id);
   const hash=JSON.stringify([saved.project.id,text,lang,voice.id,model.id]);if(pending.current?.hash!==hash)pending.current={hash,key:randomUUID()};
   await voiceApi('/api/voice-studio',locale,{method:'POST',body:JSON.stringify({action:'generate',projectId:saved.project.id,segmentIndex:0,voiceId:voice.id,modelId:model.id,idempotencyKey:pending.current.key})});
   pending.current=null;
   await refresh(saved.project.id);setRevision(v=>v+1);
  }catch(err){setError(err instanceof ApiError?message(err.message):t.failed);onError(err);}finally{setBusy(false);}
 }
 async function play(id:string){try{const {url}=z.object({url:z.string().url()}).parse(await voiceApi(`/api/voice-studio?audio=${encodeURIComponent(id)}&format=json`,locale));setUrls(u=>({...u,[id]:url}));}catch(err){setError(t.playFailed);onError(err);}}
 if(!boot)return loadFailed?<Banner text={t.loadFailed} action={{label:t.retry,onPress:()=>setRevision(v=>v+1)}}/>:<ActivityIndicator color={c.accent}/>;
 return <View style={{gap:space.md}}>
  {trial?<Banner tone="info" text={t.trial(numberFormat(locale,boot.access.trialRemaining??0),numberFormat(locale,boot.access.trialMaxSeconds??30))}/>:null}
  <GradientCard>
   <Labeled label={t.text} hint={seconds?t.estimate(numberFormat(locale,Math.round(seconds))):undefined}>
    <View style={[s.prompt,{backgroundColor:c.bg}]}>
     <TextInput accessibilityLabel={t.text} placeholder={t.placeholder} placeholderTextColor={c.faint} value={text} onChangeText={setText} maxLength={boot.policy.maxCharacters} multiline editable={!busy}
      style={[typeScale.body,{fontFamily:fonts.regular,color:c.text,minHeight:110,textAlign:rtl?'right':'left',writingDirection:lang==='fa'||lang==='ar'?'rtl':'ltr',textAlignVertical:'top'}]}/>
    </View>
   </Labeled>
   {languages.length>1?<Labeled label={t.language}><Options value={lang} disabled={busy} onChange={setLanguage} options={languages.map(id=>({value:id,label:languageNames[locale][id]??id}))}/></Labeled>:null}
   {voices.length?<Labeled label={t.voice}>
    <View style={{gap:space.sm}}>{voices.slice(0,12).map(v=><Pressable key={v.id} accessibilityRole="radio" accessibilityState={{selected:v.id===voice?.id}} onPress={()=>setVoiceId(v.id)} style={[s.voice,{backgroundColor:c.surface,borderColor:v.id===voice?.id?c.accent:'transparent'}]}>
     <Row gap={space.sm} style={{flex:1}}><Icon name={v.id===voice?.id?'radio-button-on':'radio-button-off'} size={18} color={v.id===voice?.id?c.accent:c.faint}/><View style={{flex:1}}><AppText weight="bold">{v.name}</AppText>{v.labels?<AppText variant="tiny" tone="faint" numberOfLines={1}>{Object.values(v.labels).slice(0,3).join(' · ')}</AppText>:null}</View></Row>
     {v.preview?<MediaPlayback url={v.preview} type="music" locale={locale} color={c.accent}/>:null}
    </Pressable>)}</View>
   </Labeled>:null}
   {blocked?<Banner tone="info" text={blocked}/>:null}
   <Button label={cost?t.generate(numberFormat(locale,cost)):t.generate('…')} icon="mic-outline" busy={busy} disabled={!!blocked||!text.trim()||!voice||!model} onPress={()=>void create()}/>
  </GradientCard>
  {error?<Banner text={error}/>:null}
  <AppText variant="title" weight="bold">{t.files}</AppText>
  {!generations.length?<View style={[s.empty,{backgroundColor:c.surface}]}><Icon name="mic-outline" size={30} color={c.accent}/><AppText tone="muted" align="center">{t.empty}</AppText></View>:null}
  {generations.map(g=><Card key={g.id}>
   <Row justify="space-between"><Row gap={space.sm}>{['QUEUED','RUNNING'].includes(g.status)?<ActivityIndicator size="small" color={c.accent}/>:null}<AppText weight="bold">{t.status[g.status]??g.status}</AppText></Row><Chip tone="raised" icon="flash-outline" label={`${numberFormat(locale,g.chargedCredits)}${g.refundedCredits?` · ${numberFormat(locale,g.refundedCredits)} ${t.refunded}`:''}`}/></Row>
   {g.durationMs?<AppText variant="tiny" tone="faint">{numberFormat(locale,Math.round(g.durationMs/1000))} {t.seconds}</AppText>:null}
   {g.errorCode?<AppText variant="caption" tone="faint">{message(g.errorCode)}</AppText>:null}
   {g.status==='READY'?urls[g.id]?<MediaPlayback url={urls[g.id]} type="music" locale={locale} color={c.text}/>:<Button variant="secondary" icon="play" label={t.play} onPress={()=>void play(g.id)}/>:null}
  </Card>)}
 </View>;
}
const s=StyleSheet.create({
 prompt:{borderRadius:radius.md,padding:space.md},
 voice:{borderRadius:radius.md,padding:space.md,borderWidth:1.5,gap:space.xs},
 empty:{borderRadius:radius.lg,padding:space.xl,alignItems:'center',gap:space.sm},
});
