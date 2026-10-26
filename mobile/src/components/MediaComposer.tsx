import {useEffect,useState} from 'react';
import {ActivityIndicator,StyleSheet,TextInput,View} from 'react-native';
import {z} from 'zod';
import {request} from '../api';
import {PhotoReference} from './PhotoReference';
import type {Locale} from '../i18n';
import {fonts,radius,space,type as typeScale} from '../design';
import {AppText,Banner,Button,Chip,Row} from '../ui/kit';
import {GradientCard} from '../ui/brand';
import {Labeled,Options} from '../ui/forms';
import {numberFormat,useTheme} from '../ui/theme';

const quoteSchema=z.object({available:z.boolean(),credits:z.number().int().nonnegative(),provider:z.string().nullable()});
const jobSchema=z.object({requestKey:z.string(),status:z.string(),type:z.enum(['image','video','music']),creditsUsed:z.number(),output:z.array(z.string()).optional()});
const copy={
 fa:{prompt:{image:'تصویری که می‌خواهی را توصیف کن…',video:'صحنهٔ ویدیو را توصیف کن…',music:'حال‌وهوا و سبک موسیقی را بنویس…'},generate:(n:string)=>`بساز · ${n} اعتبار`,ratio:'نسبت تصویر',duration:'مدت',check:'بررسی وضعیت',jobs:'در حال ساخت',disabled:'این نوع تولید فعلاً روی سرور فعال نیست.',interrupted:'اتصال قطع شد؛ قبل از ساخت دوباره، کارهای اخیر را بررسی کن.',refund:'بازپرداخت شد',complete:'آماده',pending:'در حال ساخت',unknown:'نیاز به بررسی',seconds:'ثانیه',via:'با'},
 en:{prompt:{image:'Describe the image you want…',video:'Describe the video scene…',music:'Describe the mood and style…'},generate:(n:string)=>`Create · ${n} credits`,ratio:'Aspect ratio',duration:'Duration',check:'Check status',jobs:'In progress',disabled:'This kind of generation is not enabled on the server yet.',interrupted:'Connection interrupted; check recent jobs before creating again.',refund:'Refunded',complete:'Ready',pending:'Creating',unknown:'Needs review',seconds:'s',via:'via'},
 tr:{prompt:{image:'İstediğin görseli anlat…',video:'Video sahnesini anlat…',music:'Ruh hâlini ve tarzı yaz…'},generate:(n:string)=>`Oluştur · ${n} kredi`,ratio:'En-boy oranı',duration:'Süre',check:'Durumu kontrol et',jobs:'Hazırlanıyor',disabled:'Bu üretim türü sunucuda henüz açık değil.',interrupted:'Bağlantı kesildi; yeniden üretmeden önce son işleri kontrol et.',refund:'İade edildi',complete:'Hazır',pending:'Hazırlanıyor',unknown:'İnceleme gerekli',seconds:'sn',via:'ile'},
} as const;

/** Prompt card for one media type. The credit cost is printed on the create button, so tapping it is the consent. */
export function MediaComposer({type,locale,onError,onGenerated}:{type:'image'|'video'|'music';locale:Locale;color?:string;onError:(err:unknown)=>void;onGenerated:()=>void}){
 const {c,rtl}=useTheme();const t=copy[locale];
 const [referenceKey,setReferenceKey]=useState<string|undefined>(),[prompt,setPrompt]=useState(''),[ratio,setRatio]=useState<'1:1'|'16:9'|'9:16'>('1:1'),[duration,setDuration]=useState(5),[quote,setQuote]=useState<z.infer<typeof quoteSchema>|null>(null),[jobs,setJobs]=useState<z.infer<typeof jobSchema>[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState(''),[revision,setRevision]=useState(0);
 const actualDuration=type==='image'?5:type==='video'?([5,10].includes(duration)?duration:5):([30,60,120].includes(duration)?duration:30);
 useEffect(()=>{let active=true;
 // eslint-disable-next-line react-hooks/set-state-in-effect
 setQuote(null);request(`/api/mobile/v1/media?type=${type}&duration=${actualDuration}&reference=${referenceKey?1:0}`,locale).then(raw=>{if(active)setQuote(quoteSchema.parse(raw));}).catch(err=>{if(active)onError(err);});return()=>{active=false;};},[type,actualDuration,referenceKey,locale,onError]);
 useEffect(()=>{let active=true;request('/api/mobile/v1/media/jobs',locale).then(raw=>{if(active)setJobs(z.object({jobs:z.array(jobSchema)}).parse(raw).jobs);}).catch(err=>{if(active)onError(err);});return()=>{active=false;};},[locale,revision,onError]);
 async function generate(){if(!quote?.available||busy||!prompt.trim())return;setBusy(true);setError('');const key=`media_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),180000);try{await request('/api/mobile/v1/media',locale,{method:'POST',signal:controller.signal,body:JSON.stringify({type,prompt,ratio,duration:actualDuration,acceptedCredits:quote.credits,requestKey:key,...(referenceKey?{referenceKey}:{})})});setRevision(v=>v+1);onGenerated();}catch(err){setError(err instanceof Error?err.message:t.interrupted);setRevision(v=>v+1);onError(err);}finally{clearTimeout(timeout);setBusy(false);}}
 async function check(key:string){setBusy(true);try{await request(`/api/mobile/v1/media?requestKey=${encodeURIComponent(key)}`,locale);setRevision(v=>v+1);onGenerated();}catch(err){onError(err);}finally{setBusy(false);}}
 const status=(s:string)=>s==='COMPLETED'?t.complete:s==='REFUNDED'?t.refund:['RUNNING','PROVIDER_PENDING'].includes(s)?t.pending:t.unknown;
 const active=jobs.filter(j=>j.type===type&&(j.status==='RUNNING'||j.status==='PROVIDER_PENDING'));
 return <View style={{gap:space.md}}>
  <GradientCard>
   <View style={[s.prompt,{backgroundColor:c.bg}]}>
    <TextInput accessibilityLabel={t.prompt[type]} placeholder={t.prompt[type]} placeholderTextColor={c.faint} value={prompt} onChangeText={setPrompt} maxLength={6000} multiline editable={!busy}
     style={[typeScale.body,{fontFamily:fonts.regular,color:c.text,minHeight:96,textAlign:rtl?'right':'left',writingDirection:rtl?'rtl':'ltr',textAlignVertical:'top'}]}/>
   </View>
   {type==='image'?<PhotoReference locale={locale} color={c.text} onReady={setReferenceKey} onError={onError}/>:null}
   {type!=='music'?<Labeled label={t.ratio}><Options value={ratio} disabled={busy} onChange={setRatio} options={(['1:1','16:9','9:16'] as const).map(r=>({value:r,label:r}))}/></Labeled>:null}
   {type!=='image'?<Labeled label={t.duration}><Options value={String(actualDuration)} disabled={busy} onChange={v=>setDuration(Number(v))} options={(type==='video'?[5,10]:[30,60,120]).map(d=>({value:String(d),label:`${numberFormat(locale,d)} ${t.seconds}`}))}/></Labeled>:null}
   {quote&&!quote.available?<Banner tone="info" text={t.disabled}/>:null}
   <Button label={quote?.available?t.generate(numberFormat(locale,quote.credits)):'…'} icon="sparkles" busy={busy} disabled={!quote?.available||!prompt.trim()} onPress={()=>void generate()}/>
   {quote?.available&&quote.provider?<AppText variant="tiny" tone="faint" align="center">{t.via} {quote.provider}</AppText>:null}
  </GradientCard>
  {error?<Banner text={error}/>:null}
  {active.length?<View style={{gap:space.sm}}>
   <AppText variant="caption" weight="bold" tone="muted">{t.jobs}</AppText>
   {active.map(job=><Row key={job.requestKey} gap={space.md} style={[s.job,{backgroundColor:c.surface}]}><ActivityIndicator size="small" color={c.accent}/><AppText style={{flex:1}}>{status(job.status)}</AppText><Chip tone="raised" label={`${numberFormat(locale,job.creditsUsed)}`} icon="flash-outline"/><Button label={t.check} variant="ghost" disabled={busy} onPress={()=>void check(job.requestKey)}/></Row>)}
  </View>:null}
 </View>;
}
const s=StyleSheet.create({
 prompt:{borderRadius:radius.md,padding:space.md},
 job:{borderRadius:radius.md,padding:space.md},
});
