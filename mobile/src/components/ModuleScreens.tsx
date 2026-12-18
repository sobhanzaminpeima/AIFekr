// Native screens for the modules that were web-only: Agents, Lead gen, Social,
// InstaGrow, SEO Intelligence, Video Factory, Character Studio, Academy, Play
// and Industry packs. Every call goes to the existing backend route with the
// mobile Bearer session; access, plan gates and credit charges stay on the server.
import {useCallback,useEffect,useRef,useState,type ReactNode} from 'react';
import {ActivityIndicator,Image,Linking,View} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import {z} from 'zod';
import {ApiError,request} from '../api';
import type {Locale} from '../i18n';
import {space} from '../design';
import {webUrl} from '../modules';
import {appendNativeFile} from '../nativeUpload';
import {streamTool} from '../streamTool';
import {AppText,Banner,Button,Card,Chip,Field,Row} from '../ui/kit';
import {Markdown} from '../ui/Markdown';
import {numberFormat,useTheme} from '../ui/theme';

export type ScreenId='agents'|'lead-gen'|'social'|'instagram'|'seo-intelligence'|'video-factory'|'characters'|'learn'|'play'|'industry';
export const moduleScreens:readonly ScreenId[]=['agents','lead-gen','social','instagram','seo-intelligence','video-factory','characters','learn','play','industry'];

const tx=(l:Locale,fa:string,en:string,tr:string)=>l==='fa'?fa:l==='tr'?tr:en;
const errText=(err:unknown,l:Locale)=>err instanceof ApiError&&err.status===403&&err.message&&!/^HTTP \d+$/.test(err.message)?err.message:err instanceof ApiError&&(err.status===404||err.status===403)?tx(l,'این بخش برای حساب شما فعال نیست.','This section is not enabled for your account.','Bu bölüm hesabın için etkin değil.'):err instanceof Error?err.message:String(err);
const date=(l:Locale,v:string|number|Date)=>new Intl.DateTimeFormat(l,{dateStyle:'medium'}).format(new Date(v));

/** Loads one GET route and parses it; gives loading, error and retry for free. */
function useLoad<T>(path:string|null,schema:z.ZodType<T>,locale:Locale){
 const [data,setData]=useState<T|null>(null),[error,setError]=useState(''),[rev,setRev]=useState(0);
 useEffect(()=>{if(!path)return;let live=true;request(path,locale).then(raw=>{if(live)setData(schema.parse(raw));}).catch(err=>{if(live)setError(errText(err,locale));});return()=>{live=false;};},[path,locale,rev,schema]);
 const reload=useCallback(()=>{setError('');setRev(v=>v+1);},[]);
 return {data,error,reload};
}
function Shell({title,locale,error,loading,onRetry,children}:{title:string;locale:Locale;error?:string;loading?:boolean;onRetry?:()=>void;children?:ReactNode}){
 const {c}=useTheme();
 return <View style={{gap:space.md}}><AppText variant="title" weight="bold" accessibilityRole="header">{title}</AppText>
  {error?<Banner text={error} action={onRetry?{label:tx(locale,'تلاش دوباره','Retry','Tekrar dene'),onPress:onRetry}:undefined}/>:null}
  {loading&&!error?<ActivityIndicator color={c.accent}/>:null}{children}</View>;
}
const Empty=({locale}:{locale:Locale})=><AppText tone="muted">{tx(locale,'هنوز چیزی نیست.','Nothing yet.','Henüz bir şey yok.')}</AppText>;
const CreditNote=({locale}:{locale:Locale})=><AppText tone="faint">{tx(locale,'این کار طبق تعرفهٔ همان ابزار در وب از اعتبار شما کم می‌کند.','This uses credits at the same rate as the web tool.','Bu işlem web aracıyla aynı oranda kredi kullanır.')}</AppText>;
const openWeb=(path:string)=>{void Linking.openURL(webUrl(path));};

export function ModuleScreen({id,locale}:{id:ScreenId;locale:Locale}){
 switch(id){
  case 'agents':return <Agents locale={locale}/>;
  case 'lead-gen':return <LeadGen locale={locale}/>;
  case 'social':return <Social locale={locale}/>;
  case 'instagram':return <Instagram locale={locale}/>;
  case 'seo-intelligence':return <SeoIntelligence locale={locale}/>;
  case 'video-factory':return <VideoFactory locale={locale}/>;
  case 'characters':return <Characters locale={locale}/>;
  case 'learn':return <Academy locale={locale}/>;
  case 'play':return <Play locale={locale}/>;
  case 'industry':return <Industry locale={locale}/>;
 }
}

// ---------- Agents ----------
const agentItem=z.object({id:z.string(),href:z.string().optional(),name:z.string(),description:z.string().optional().default('')}).passthrough();
const agentsSchema=z.object({general:z.array(agentItem).default([]),industry:z.array(agentItem).default([])});
function Agents({locale}:{locale:Locale}){
 const {data,error,reload}=useLoad('/api/agents/workspace',agentsSchema,locale);
 const list=(items:z.infer<typeof agentItem>[])=>items.map(a=><Card key={a.id} onPress={a.href?()=>openWeb(a.href!):undefined} accessibilityLabel={a.name}><AppText weight="medium">{a.name}</AppText>{a.description?<AppText tone="muted">{a.description}</AppText>:null}</Card>);
 return <Shell title={tx(locale,'ایجنت‌ها و اتوماسیون','Agents and automation','Ajanlar ve otomasyon')} locale={locale} error={error} loading={!data} onRetry={reload}>
  {data?<>{list(data.general)}{data.industry.length?<><AppText weight="bold">{tx(locale,'ایجنت‌های صنف شما','Your industry agents','Sektör ajanların')}</AppText>{list(data.industry)}</>:null}{!data.general.length&&!data.industry.length?<Empty locale={locale}/>:null}</>:null}
 </Shell>;
}

// ---------- Lead generation ----------
const formsSchema=z.object({forms:z.array(z.object({id:z.string(),slug:z.string(),title:z.string(),titleEn:z.string().nullable().optional()}).passthrough())});
const reportSchema=z.object({totalLeads:z.number(),formLeads:z.number(),formSubmissions:z.number(),avgScore:z.number(),channels:z.unknown().optional()});
function LeadGen({locale}:{locale:Locale}){
 const forms=useLoad('/api/leadgen/forms',formsSchema,locale),report=useLoad('/api/leadgen/report',reportSchema,locale);
 const [title,setTitle]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 async function create(){setBusy(true);setError('');try{await request('/api/leadgen/forms',locale,{method:'POST',body:JSON.stringify({title:title.trim()})});setTitle('');forms.reload();}catch(err){setError(errText(err,locale));}finally{setBusy(false);}}
 const r=report.data;
 return <Shell title={tx(locale,'جذب لید','Lead generation','Potansiyel müşteri')} locale={locale} error={forms.error||report.error||error} loading={!forms.data} onRetry={()=>{forms.reload();report.reload();}}>
  {r?<Card highlight><Row justify="space-between"><AppText>{tx(locale,'کل لیدها','Total leads','Toplam')}</AppText><AppText weight="bold">{numberFormat(locale,r.totalLeads)}</AppText></Row><Row justify="space-between"><AppText>{tx(locale,'از فرم‌ها','From forms','Formlardan')}</AppText><AppText>{numberFormat(locale,r.formLeads)}</AppText></Row><Row justify="space-between"><AppText>{tx(locale,'میانگین امتیاز','Average score','Ortalama puan')}</AppText><AppText>{numberFormat(locale,r.avgScore)}</AppText></Row></Card>:null}
  <AppText weight="bold">{tx(locale,'فرم‌ها','Forms','Formlar')}</AppText>
  {forms.data?.forms.length===0?<Empty locale={locale}/>:null}
  {forms.data?.forms.map(f=><Card key={f.id} onPress={()=>openWeb(`/f/${f.slug}`)} accessibilityLabel={f.title}><AppText weight="medium">{locale!=='fa'&&f.titleEn?f.titleEn:f.title}</AppText><AppText tone="muted" selectable>{webUrl(`/f/${f.slug}`)}</AppText></Card>)}
  <Field value={title} onChangeText={setTitle} placeholder={tx(locale,'عنوان فرم جدید','New form title','Yeni form başlığı')} accessibilityLabel={tx(locale,'عنوان فرم جدید','New form title','Yeni form başlığı')}/>
  <Button label={tx(locale,'ساخت فرم','Create form','Form oluştur')} icon="add" busy={busy} disabled={title.trim().length<2} onPress={()=>void create()}/>
 </Shell>;
}

// ---------- Social Media Studio ----------
const ideasSchema=z.object({ideas:z.array(z.union([z.string(),z.object({title:z.string().optional(),topic:z.string().optional(),idea:z.string().optional()}).passthrough()])),isGeneric:z.boolean().optional()});
const ideaText=(i:z.infer<typeof ideasSchema>['ideas'][number])=>typeof i==='string'?i:i.title||i.topic||i.idea||'';
const platforms=['instagram','linkedin','twitter','telegram'] as const;
function Social({locale}:{locale:Locale}){
 const ideas=useLoad('/api/social/content-ideas',ideasSchema,locale);
 const [topic,setTopic]=useState(''),[platform,setPlatform]=useState<typeof platforms[number]>('instagram'),[out,setOut]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');const abort=useRef<AbortController|null>(null);
 useEffect(()=>()=>abort.current?.abort(),[]);
 async function generate(){const ctl=new AbortController();abort.current=ctl;setBusy(true);setError('');setOut('');try{await streamTool('/api/social/generate',{type:'posts',platform,topic:topic.trim(),language:locale},locale,setOut,ctl.signal);}catch(err){if(!ctl.signal.aborted)setError(errText(err,locale));}finally{setBusy(false);}}
 return <Shell title={tx(locale,'استودیوی شبکه‌های اجتماعی','Social Media Studio','Sosyal Medya Stüdyosu')} locale={locale} error={ideas.error||error} onRetry={ideas.reload}>
  <Row style={{flexWrap:'wrap'}}>{platforms.map(p=><Chip key={p} label={p} tone={p===platform?'raised':'soft'} onPress={()=>setPlatform(p)}/>)}</Row>
  <Field value={topic} onChangeText={setTopic} multiline large placeholder={tx(locale,'موضوع پست','Post topic','Gönderi konusu')} accessibilityLabel={tx(locale,'موضوع پست','Post topic','Gönderi konusu')}/>
  <CreditNote locale={locale}/>
  {busy?<Button label={tx(locale,'توقف','Stop','Durdur')} variant="secondary" onPress={()=>abort.current?.abort()}/>:<Button label={tx(locale,'نوشتن پست','Write posts','Gönderi yaz')} icon="sparkles-outline" disabled={topic.trim().length<2} onPress={()=>void generate()}/>}
  {out?<Card><Markdown text={out}/></Card>:null}
  <AppText weight="bold">{tx(locale,'ایده‌های محتوا','Content ideas','İçerik fikirleri')}</AppText>
  {!ideas.data&&!ideas.error?<ActivityIndicator/>:null}
  {ideas.data?.ideas.map((i,n)=>{const t=ideaText(i);return t?<Chip key={n} label={t} onPress={()=>setTopic(t)}/>:null;})}
 </Shell>;
}

// ---------- InstaGrow ----------
const igSchema=z.object({connected:z.boolean(),igUsername:z.string().nullable(),canAutoPublish:z.boolean().optional(),posts:z.array(z.object({id:z.string().optional(),caption:z.string().nullable().optional(),like_count:z.number().optional(),comments_count:z.number().optional(),timestamp:z.string().optional()}).passthrough()).nullable().optional(),profile:z.object({followers_count:z.number().optional(),media_count:z.number().optional()}).passthrough().nullable().optional()});
function Instagram({locale}:{locale:Locale}){
 const {data,error,reload}=useLoad('/api/social/instagram/status',igSchema,locale);
 return <Shell title={tx(locale,'اینستاگرو','InstaGrow','InstaGrow')} locale={locale} error={error} loading={!data} onRetry={reload}>
  {data&&!data.connected?<><Banner tone="info" text={tx(locale,'اینستاگرام هنوز وصل نیست. اتصال از طریق ورود امن متا در وب انجام می‌شود.','Instagram is not connected yet. Connecting uses Meta’s secure sign-in on the web.','Instagram henüz bağlı değil. Bağlantı web’de Meta’nın güvenli girişiyle yapılır.')}/><Button label={tx(locale,'اتصال در وب','Connect on the web','Web’de bağla')} icon="open-outline" onPress={()=>openWeb('/social?tab=instagram')}/></>:null}
  {data?.connected?<><Card highlight><AppText weight="bold">@{data.igUsername}</AppText>{data.profile?<AppText tone="muted">{tx(locale,'دنبال‌کننده','Followers','Takipçi')}: {numberFormat(locale,data.profile.followers_count??0)} · {tx(locale,'پست','Posts','Gönderi')}: {numberFormat(locale,data.profile.media_count??0)}</AppText>:null}</Card>
   {(data.posts??[]).map((p,i)=><Card key={p.id??i}><AppText numberOfLines={3}>{p.caption||'—'}</AppText><AppText tone="muted">♥ {numberFormat(locale,p.like_count??0)} · 💬 {numberFormat(locale,p.comments_count??0)}{p.timestamp?` · ${date(locale,p.timestamp)}`:''}</AppText></Card>)}</>:null}
 </Shell>;
}

// ---------- SEO Intelligence ----------
const sitesSchema=z.object({sites:z.array(z.object({id:z.string(),url:z.string(),lastScore:z.number().nullable().optional(),verifiedAt:z.string().nullable().optional()}).passthrough()),provider:z.object({enabled:z.boolean(),configured:z.boolean()}).passthrough()});
function SeoIntelligence({locale}:{locale:Locale}){
 const {data,error,reload}=useLoad('/api/seo/intelligence/sites',sitesSchema,locale);
 const [url,setUrl]=useState(''),[busy,setBusy]=useState(false),[msg,setMsg]=useState(''),[err,setErr]=useState('');
 async function add(){setBusy(true);setErr('');setMsg('');try{await request('/api/seo/sites',locale,{method:'POST',body:JSON.stringify({url:url.trim()})});setUrl('');reload();}catch(e){setErr(errText(e,locale));}finally{setBusy(false);}}
 async function token(siteId:string){setBusy(true);setErr('');setMsg('');try{const res=z.object({token:z.string().optional(),dnsName:z.string().optional(),fileUrl:z.string().optional()}).passthrough().parse(await request('/api/seo/intelligence/sites',locale,{method:'POST',body:JSON.stringify({siteId})}));if(res.token)setMsg(`${tx(locale,'برای تأیید مالکیت، این رکورد TXT را اضافه کنید','To verify ownership, add this TXT record','Sahipliği doğrulamak için bu TXT kaydını ekle')}:\n${res.dnsName} = ${res.token}\n${tx(locale,'یا فایل','or file','veya dosya')}: ${res.fileUrl}`);reload();}catch(e){setErr(errText(e,locale));}finally{setBusy(false);}}
 async function verify(siteId:string){setBusy(true);setErr('');try{await request('/api/seo/intelligence/sites',locale,{method:'POST',body:JSON.stringify({siteId,verify:true})});reload();}catch(e){setErr(errText(e,locale));}finally{setBusy(false);}}
 return <Shell title={tx(locale,'هوش سئو','SEO Intelligence','SEO Zekâsı')} locale={locale} error={error||err} loading={!data} onRetry={reload}>
  {data&&!data.provider.configured?<Banner tone="info" text={tx(locale,'دادهٔ رتبه و بک‌لینک هنوز روی سرور فعال نشده است.','Ranking and backlink data is not enabled on the server yet.','Sıralama ve geri bağlantı verisi sunucuda henüz etkin değil.')}/>:null}
  {data?.sites.map(s=><Card key={s.id}><AppText weight="medium" selectable>{s.url}</AppText>{s.lastScore!=null?<AppText>{tx(locale,'امتیاز','Score','Puan')}: {numberFormat(locale,s.lastScore)}/100</AppText>:null}<AppText tone={s.verifiedAt?'accent':'muted'}>{s.verifiedAt?tx(locale,'تأییدشده','Verified','Doğrulandı'):tx(locale,'در انتظار تأیید','Awaiting verification','Doğrulama bekliyor')}</AppText>{!s.verifiedAt?<Row style={{flexWrap:'wrap'}}><Button label={tx(locale,'دریافت کد تأیید','Get verification code','Doğrulama kodu al')} variant="ghost" busy={busy} onPress={()=>void token(s.id)}/><Button label={tx(locale,'بررسی تأیید','Check verification','Doğrulamayı kontrol et')} variant="secondary" busy={busy} onPress={()=>void verify(s.id)}/></Row>:<Button label={tx(locale,'رتبه‌ها در وب','Rankings on the web','Web’de sıralamalar')} variant="ghost" icon="open-outline" onPress={()=>openWeb('/seo/intelligence')}/>}</Card>)}
  {data?.sites.length===0?<Empty locale={locale}/>:null}
  <Field value={url} onChangeText={setUrl} autoCapitalize="none" keyboardType="url" placeholder="https://mysite.com" accessibilityLabel={tx(locale,'آدرس سایت','Site address','Site adresi')}/>
  <Button label={tx(locale,'افزودن سایت','Add site','Site ekle')} icon="add" busy={busy} disabled={!url.trim()} onPress={()=>void add()}/>
  {msg?<Card><AppText selectable>{msg}</AppText></Card>:null}
 </Shell>;
}

// ---------- Video Factory ----------
const vfSchema=z.object({projects:z.array(z.object({id:z.string(),title:z.string(),updatedAt:z.string(),jobs:z.array(z.object({status:z.string(),stage:z.string().nullable().optional(),spentCredits:z.number().nullable().optional()}).passthrough()).default([])}).passthrough())});
function VideoFactory({locale}:{locale:Locale}){
 const {data,error,reload}=useLoad('/api/video-factory/projects',vfSchema,locale);
 const [title,setTitle]=useState(''),[brief,setBrief]=useState(''),[ratio,setRatio]=useState<'9:16'|'16:9'|'1:1'>('9:16'),[duration,setDuration]=useState('60'),[cap,setCap]=useState('1000'),[busy,setBusy]=useState(false),[err,setErr]=useState(''),[done,setDone]=useState(false);
 async function create(){setBusy(true);setErr('');setDone(false);try{await request('/api/video-factory/projects',locale,{method:'POST',body:JSON.stringify({title:title.trim(),brief:brief.trim(),configuration:{durationSeconds:Math.min(3600,Math.max(15,Math.round(Number(duration)||60))),language:locale,ratio,mode:'REVIEW_GATES',quality:'SMART',budgetCap:Math.min(1000000,Math.max(1,Math.round(Number(cap)||1000)))}})});setTitle('');setBrief('');setDone(true);reload();}catch(e){setErr(errText(e,locale));}finally{setBusy(false);}}
 return <Shell title={tx(locale,'کارخانهٔ ویدیو','Video Factory','Video Fabrikası')} locale={locale} error={error||err} loading={!data} onRetry={reload}>
  <Field value={title} onChangeText={setTitle} placeholder={tx(locale,'عنوان ویدیو','Video title','Video başlığı')} accessibilityLabel={tx(locale,'عنوان ویدیو','Video title','Video başlığı')}/>
  <Field value={brief} onChangeText={setBrief} multiline large placeholder={tx(locale,'شرح و پیام ویدیو (حداقل ۱۰ حرف)','Brief and message (at least 10 characters)','Özet ve mesaj (en az 10 karakter)')} accessibilityLabel={tx(locale,'شرح ویدیو','Brief','Özet')}/>
  <Row>{(['9:16','16:9','1:1'] as const).map(r=><Chip key={r} label={r} tone={r===ratio?'raised':'soft'} onPress={()=>setRatio(r)}/>)}</Row>
  <Field value={duration} onChangeText={setDuration} keyboardType="number-pad" placeholder={tx(locale,'مدت (ثانیه)','Length (seconds)','Süre (saniye)')} accessibilityLabel={tx(locale,'مدت (ثانیه)','Length (seconds)','Süre (saniye)')}/>
  <Field value={cap} onChangeText={setCap} keyboardType="number-pad" placeholder={tx(locale,'سقف بودجه (اعتبار)','Budget cap (credits)','Bütçe sınırı (kredi)')} accessibilityLabel={tx(locale,'سقف بودجه (اعتبار)','Budget cap (credits)','Bütçe sınırı (kredi)')}/>
  <AppText tone="faint">{tx(locale,'ساختن پروژه اعتباری مصرف نمی‌کند. تولید با بازبینی مرحله‌ای در وب شروع می‌شود و از سقف بودجه بیشتر نمی‌شود.','Creating a project spends no credits. Production starts on the web with review gates and never exceeds the budget cap.','Proje oluşturmak kredi harcamaz. Üretim web’de onay aşamalarıyla başlar ve bütçe sınırını aşmaz.')}</AppText>
  <Button label={tx(locale,'ساخت پروژه','Create project','Proje oluştur')} icon="videocam-outline" busy={busy} disabled={title.trim().length<3||brief.trim().length<10} onPress={()=>void create()}/>
  {done?<Banner tone="info" text={tx(locale,'پروژه ساخته شد. بازبینی صحنه‌ها و رندر در نسخهٔ وب.','Project created. Scene review and rendering are on the web.','Proje oluşturuldu. Sahne incelemesi ve render web’de.')}/>:null}
  {data?.projects.map(p=>{const j=p.jobs[0];return <Card key={p.id} onPress={()=>openWeb('/video-factory')} accessibilityLabel={p.title}><AppText weight="medium">{p.title}</AppText><AppText tone="muted">{date(locale,p.updatedAt)}{j?` · ${j.status}${j.stage?` / ${j.stage}`:''}`:''}{j?.spentCredits?` · ${numberFormat(locale,j.spentCredits)} cr`:''}</AppText></Card>;})}
  {data?.projects.length===0?<Empty locale={locale}/>:null}
 </Shell>;
}

// ---------- Character Studio ----------
const genres=['cinematic_drama','luxury_editorial','sci_fi','fantasy','business_corporate','streetwear_urban','minimal_tech'] as const;
function Characters({locale}:{locale:Locale}){
 const [photo,setPhoto]=useState<{uri:string;name:string;type:string}|null>(null),[name,setName]=useState(''),[role,setRole]=useState(''),[genre,setGenre]=useState<typeof genres[number]>('cinematic_drama'),[busy,setBusy]=useState(false),[err,setErr]=useState(''),[result,setResult]=useState<string|null>(null);
 async function pick(){try{const r=await ImagePicker.launchImageLibraryAsync({mediaTypes:['images'],quality:0.85,exif:false});if(r.canceled)return;const a=r.assets[0];setPhoto({uri:a.uri,name:a.fileName||'face.jpg',type:a.mimeType||'image/jpeg'});}catch(e){setErr(errText(e,locale));}}
 async function generate(){if(!photo)return;setBusy(true);setErr('');setResult(null);try{const form=new FormData();appendNativeFile(form,photo.uri,photo.name,photo.type);const up=z.object({url:z.string()}).parse(await request('/api/upload',locale,{method:'POST',body:form}));const res=z.object({image:z.object({url:z.string().optional(),imageUrl:z.string().optional()}).passthrough()}).parse(await request('/api/image/character-board',locale,{method:'POST',body:JSON.stringify({referenceImageUrl:up.url,name:name.trim(),role:role.trim(),genre})}));setResult(res.image.url||res.image.imageUrl||null);}catch(e){setErr(errText(e,locale));}finally{setBusy(false);}}
 return <Shell title={tx(locale,'استودیوی کاراکتر','Character Studio','Karakter Stüdyosu')} locale={locale} error={err}>
  <AppText tone="muted">{tx(locale,'یک عکس واضح از چهره انتخاب کن تا کاراکتر با همان چهره در یک برد چندنمایی ساخته شود.','Pick a clear face photo; the character board keeps that face across several views.','Net bir yüz fotoğrafı seç; karakter panosu bu yüzü birçok görünümde korur.')}</AppText>
  {photo?<Image source={{uri:photo.uri}} style={{width:120,height:120,borderRadius:16}} accessibilityIgnoresInvertColors/>:null}
  <Button label={tx(locale,'انتخاب عکس چهره','Choose face photo','Yüz fotoğrafı seç')} variant="secondary" icon="image-outline" onPress={()=>void pick()}/>
  <Field value={name} onChangeText={setName} placeholder={tx(locale,'نام کاراکتر','Character name','Karakter adı')} accessibilityLabel={tx(locale,'نام کاراکتر','Character name','Karakter adı')}/>
  <Field value={role} onChangeText={setRole} placeholder={tx(locale,'نقش (اختیاری)','Role (optional)','Rol (isteğe bağlı)')} accessibilityLabel={tx(locale,'نقش','Role','Rol')}/>
  <Row style={{flexWrap:'wrap'}}>{genres.map(g=><Chip key={g} label={g.replace(/_/g,' ')} tone={g===genre?'raised':'soft'} onPress={()=>setGenre(g)}/>)}</Row>
  <CreditNote locale={locale}/>
  <Button label={tx(locale,'ساخت برد کاراکتر','Create character board','Karakter panosu oluştur')} icon="sparkles-outline" busy={busy} disabled={!photo||!name.trim()} onPress={()=>void generate()}/>
  {result?<Image source={{uri:result}} style={{width:'100%',aspectRatio:1,borderRadius:16}} resizeMode="contain" accessibilityLabel={name}/>:null}
 </Shell>;
}

// ---------- Academy ----------
const courseItem=z.object({id:z.string(),title:z.string(),description:z.string().nullable().optional(),moduleCount:z.number().nullable().optional(),progress:z.array(z.object({progressPercent:z.number().nullable().optional()}).passthrough()).default([])}).passthrough();
const coursesSchema=z.object({courses:z.array(courseItem)});
const detailSchema=z.object({certificate:z.object({verificationCode:z.string(),status:z.string()}).passthrough().nullable().optional(),course:z.object({id:z.string(),title:z.string(),description:z.string().nullable().optional(),content:z.object({overview:z.string().optional(),chapters:z.array(z.object({title:z.string(),lessons:z.array(z.object({id:z.string(),title:z.string()}))}))}).passthrough()}).passthrough(),progress:z.object({progressPercent:z.number().nullable().optional(),completedLessons:z.unknown().optional()}).passthrough().nullable()});
const lessonSchema=z.object({lesson:z.object({id:z.string(),title:z.string(),content:z.string().optional().default(''),activity:z.string().optional()}).passthrough()});
function Academy({locale}:{locale:Locale}){
 const [course,setCourse]=useState<string|null>(null),[lesson,setLesson]=useState<string|null>(null);
 const list=useLoad('/api/learn/courses',coursesSchema,locale);
 if(course)return <CourseView id={course} lesson={lesson} onLesson={setLesson} onBack={()=>{if(lesson)setLesson(null);else setCourse(null);}} locale={locale}/>;
 return <Shell title={tx(locale,'آکادمی','Academy','Akademi')} locale={locale} error={list.error} loading={!list.data} onRetry={list.reload}>
  {list.data?.courses.map(c=>{const p=c.progress[0]?.progressPercent;return <Card key={c.id} onPress={()=>setCourse(c.id)} accessibilityLabel={c.title}><AppText weight="medium">{c.title}</AppText>{c.description?<AppText tone="muted" numberOfLines={2}>{c.description}</AppText>:null}{p!=null?<AppText tone="accent">{numberFormat(locale,Math.round(p))}%</AppText>:null}</Card>;})}
  {list.data?.courses.length===0?<Empty locale={locale}/>:null}
 </Shell>;
}
function CourseView({id,lesson,onLesson,onBack,locale}:{id:string;lesson:string|null;onLesson:(id:string)=>void;onBack:()=>void;locale:Locale}){
 const detail=useLoad(`/api/learn/courses/${encodeURIComponent(id)}`,detailSchema,locale);
 const less=useLoad(lesson?`/api/learn/courses/${encodeURIComponent(id)}/lesson?lesson=${encodeURIComponent(lesson)}`:null,lessonSchema,locale);
 const [busy,setBusy]=useState(false),[err,setErr]=useState('');
 async function post(path:string,body:unknown){setBusy(true);setErr('');try{await request(path,locale,{method:'POST',body:JSON.stringify(body)});detail.reload();}catch(e){setErr(errText(e,locale));}finally{setBusy(false);}}
 const back=<Button label={tx(locale,'بازگشت','Back','Geri')} variant="ghost" icon="chevron-back" onPress={onBack}/>;
 if(lesson){const l=less.data?.lesson;return <Shell title={l?.title||'…'} locale={locale} error={less.error||err} loading={!l}>{back}{l?<><Markdown text={l.content}/>{l.activity?<Card><Markdown text={l.activity}/></Card>:null}{lesson!=='final'?<Button label={tx(locale,'این درس را تمام کردم','Mark lesson complete','Dersi tamamlandı işaretle')} icon="checkmark" busy={busy} onPress={()=>void post(`/api/learn/courses/${encodeURIComponent(id)}/progress`,{lessonId:lesson,action:'complete'})}/>:<AppText tone="muted">{tx(locale,'ارزیابی نهایی و گواهی در نسخهٔ وب.','The final assessment and certificate are on the web.','Final değerlendirmesi ve sertifika web’de.')}</AppText>}</>:null}</Shell>;}
 const d=detail.data;
 return <Shell title={d?.course.title||'…'} locale={locale} error={detail.error||err} loading={!d} onRetry={detail.reload}>{back}
  {d?<>{d.course.content.overview?<AppText tone="muted">{d.course.content.overview}</AppText>:null}
   {d.progress?<AppText tone="accent">{tx(locale,'پیشرفت','Progress','İlerleme')}: {numberFormat(locale,Math.round(d.progress.progressPercent??0))}%</AppText>:<Button label={tx(locale,'ثبت‌نام در دوره','Enrol','Kaydol')} icon="school-outline" busy={busy} onPress={()=>void post(`/api/learn/courses/${encodeURIComponent(id)}/enroll`,{})}/>}
   {d.certificate?<Card highlight><AppText weight="bold">{tx(locale,'گواهی','Certificate','Sertifika')}: {d.certificate.verificationCode}</AppText></Card>:null}
   {d.course.content.chapters.map((ch,i)=><Card key={i}><AppText weight="bold">{ch.title}</AppText>{ch.lessons.map(ls=><Chip key={ls.id} label={ls.title} onPress={d.progress?()=>onLesson(ls.id):undefined}/>)}</Card>)}
   {d.progress?<Chip label={tx(locale,'پروژهٔ نهایی','Final project','Final projesi')} onPress={()=>onLesson('final')}/>:null}</>:null}
 </Shell>;
}

// ---------- Play ----------
const rankSchema=z.object({rankings:z.array(z.object({rank:z.number(),name:z.string(),points:z.number(),mine:z.boolean()}))});
const overviewSchema=z.object({games:z.array(z.object({slug:z.string().optional(),id:z.string().optional(),title:z.string().optional(),name:z.string().optional()}).passthrough()).optional(),profile:z.object({points:z.number().optional(),level:z.number().optional(),streak:z.number().optional()}).passthrough().nullable().optional()}).passthrough();
function Play({locale}:{locale:Locale}){
 const [period,setPeriod]=useState<'weekly'|'monthly'|'all'>('weekly');
 const ov=useLoad('/api/play',overviewSchema,locale),rk=useLoad(`/api/play/leaderboard?period=${period}`,rankSchema,locale);
 const p=ov.data?.profile;
 return <Shell title={tx(locale,'بازی و چالش','Play and challenges','Oyun ve meydan okumalar')} locale={locale} error={ov.error||rk.error} loading={!ov.data} onRetry={()=>{ov.reload();rk.reload();}}>
  {p?<Card highlight><Row justify="space-between"><AppText>{tx(locale,'امتیاز','Points','Puan')}</AppText><AppText weight="bold">{numberFormat(locale,p.points??0)}</AppText></Row>{p.streak!=null?<Row justify="space-between"><AppText>{tx(locale,'روزهای پیاپی','Streak','Seri')}</AppText><AppText>{numberFormat(locale,p.streak)}</AppText></Row>:null}</Card>:null}
  {ov.data?.games?.length?<><AppText weight="bold">{tx(locale,'بازی‌ها','Games','Oyunlar')}</AppText><Row style={{flexWrap:'wrap'}}>{ov.data.games.map((g,i)=><Chip key={g.slug??g.id??i} label={g.title??g.name??g.slug??'—'} onPress={()=>openWeb(`/play${g.slug?`/${g.slug}`:''}`)}/>)}</Row><AppText tone="faint">{tx(locale,'بازی‌ها در مرورگر باز می‌شوند.','Games open in the browser.','Oyunlar tarayıcıda açılır.')}</AppText></>:null}
  <AppText weight="bold">{tx(locale,'جدول امتیازات','Leaderboard','Sıralama')}</AppText>
  <Row>{(['weekly','monthly','all'] as const).map(x=><Chip key={x} label={x==='weekly'?tx(locale,'هفته','Week','Hafta'):x==='monthly'?tx(locale,'ماه','Month','Ay'):tx(locale,'همه','All','Tümü')} tone={x===period?'raised':'soft'} onPress={()=>setPeriod(x)}/>)}</Row>
  {rk.data?.rankings.map(r=><Card key={r.rank} highlight={r.mine}><Row justify="space-between"><AppText>{numberFormat(locale,r.rank)}. {r.name}</AppText><AppText weight="bold">{numberFormat(locale,r.points)}</AppText></Row></Card>)}
  {rk.data?.rankings.length===0?<Empty locale={locale}/>:null}
 </Shell>;
}

// ---------- Industry packs ----------
const industrySchema=z.object({signedIn:z.boolean(),currentPackSlug:z.string().nullable(),hasBusinessSubscription:z.boolean()});
function Industry({locale}:{locale:Locale}){
 const {data,error,reload}=useLoad('/api/industry/status',industrySchema,locale);
 return <Shell title={tx(locale,'بسته‌های صنعتی','Industry packs','Sektör paketleri')} locale={locale} error={error} loading={!data} onRetry={reload}>
  {data?<Card highlight><AppText>{tx(locale,'بستهٔ فعلی','Current pack','Mevcut paket')}: <AppText weight="bold">{data.currentPackSlug??tx(locale,'ندارد','None','Yok')}</AppText></AppText><AppText tone="muted">{data.hasBusinessSubscription?tx(locale,'اشتراک کسب‌وکار فعال است.','Business subscription active.','İşletme aboneliği etkin.'):tx(locale,'اشتراک کسب‌وکار ندارید.','No business subscription.','İşletme aboneliği yok.')}</AppText></Card>:null}
  <Button label={tx(locale,'دیدن و انتخاب بسته‌ها','Browse and choose packs','Paketlere göz at')} icon="open-outline" variant="secondary" onPress={()=>openWeb(data?.currentPackSlug?`/industry/${data.currentPackSlug}`:'/industry')}/>
  <AppText tone="faint">{tx(locale,'خرید و تغییر بسته طبق قوانین پرداخت، در وب انجام می‌شود.','Buying or changing a pack happens on the web, under the payment rules.','Paket satın alma veya değiştirme, ödeme kurallarına göre web’de yapılır.')}</AppText>
 </Shell>;
}
