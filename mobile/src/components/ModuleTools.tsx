// Native screens for web modules that previously only opened the website:
// Trade (paper trading), SEO page audit, Business Doctor, Meeting Room and
// Website Designer. Each one calls the same backend route the web app uses,
// with the mobile Bearer session; access, plan gates and credit charges stay
// on the server.
import {useEffect,useRef,useState} from 'react';
import {ActivityIndicator,View} from 'react-native';
import {z} from 'zod';
import {ApiError,request} from '../api';
import type {Locale} from '../i18n';
import {space} from '../design';
import {AppText,Banner,Button,Card,Chip,Field,Row} from '../ui/kit';
import {useTheme,numberFormat} from '../ui/theme';
import {Markdown} from '../ui/Markdown';
import {streamTool} from '../streamTool';
import {tradePlanCheck} from '../trade';

export type ToolScreenId='trade'|'seo'|'business-doctor'|'meeting'|'website-designer';
export const toolScreens:readonly ToolScreenId[]=['trade','seo','business-doctor','meeting','website-designer'];

type T3<V>={fa:V;en:V;tr:V};
const common:T3<{run:string;stop:string;credits:string;empty:string;retry:string;unavailable:string}>={
 fa:{run:'اجرا',stop:'توقف',credits:'این کار طبق تعرفهٔ همان ابزار در وب از اعتبار شما کم می‌کند.',empty:'هنوز چیزی نیست.',retry:'تلاش دوباره',unavailable:'این بخش برای حساب شما فعال نیست.'},
 en:{run:'Run',stop:'Stop',credits:'This uses credits at the same rate as the web tool.',empty:'Nothing yet.',retry:'Retry',unavailable:'This section is not enabled for your account.'},
 tr:{run:'Çalıştır',stop:'Durdur',credits:'Bu işlem web aracıyla aynı oranda kredi kullanır.',empty:'Henüz bir şey yok.',retry:'Tekrar dene',unavailable:'Bu bölüm hesabın için etkin değil.'},
};

function errorText(err:unknown,locale:Locale){if(err instanceof ApiError&&err.status===404)return common[locale].unavailable;return err instanceof Error?err.message:String(err);}

export function ModuleTool({id,locale,onError}:{id:ToolScreenId;locale:Locale;onError:(err:unknown)=>void}){
 switch(id){
  case 'trade':return <TradeTool locale={locale} onError={onError}/>;
  case 'seo':return <SeoTool locale={locale}/>;
  case 'business-doctor':return <StreamTool locale={locale} kind="doctor"/>;
  case 'meeting':return <StreamTool locale={locale} kind="meeting"/>;
  case 'website-designer':return <StreamTool locale={locale} kind="website"/>;
 }
}

// ---------- Trade (paper trading, educational) ----------
const universeSchema=z.object({universe:z.array(z.object({symbol:z.string(),label:z.string(),class:z.string(),last:z.number().nullable(),changePct:z.number().nullable(),asOf:z.string().nullable()})),intervals:z.array(z.string()),disclaimer:z.string().optional(),paperLabel:z.string().optional()});
const tierSchema=z.object({tier:z.string(),limits:z.record(z.string(),z.unknown()).optional()});
const simSchema=z.object({replays:z.number(),pTarget:z.number(),pStop:z.number(),pOpen:z.number(),medianBarsToHit:z.number().nullable()});
const tradeCopy={
 fa:{title:'ترید آزمایشی',paper:'معامله کاغذی و آموزشی؛ پول واقعی جابه‌جا نمی‌شود.',tier:'پلن ترید',buy:'خرید',sell:'فروش',entry:'ورود',stop:'حد ضرر',target:'هدف',bars:'تعداد کندل آینده',simulate:'ماشین زمان',bad:'ورود، حد ضرر و هدف با جهت معامله سازگار نیست.',rr:'نسبت سود به ریسک',pT:'رسیدن به هدف',pS:'خوردن حد ضرر',pO:'باز ماندن',median:'میانهٔ کندل تا برخورد'},
 en:{title:'Paper trading',paper:'Paper, educational trades; no real money moves.',tier:'Trade plan',buy:'Buy',sell:'Sell',entry:'Entry',stop:'Stop',target:'Target',bars:'Future bars',simulate:'Time machine',bad:'Entry, stop and target do not fit the trade direction.',rr:'Reward : risk',pT:'Hit target',pS:'Hit stop',pO:'Still open',median:'Median bars to hit'},
 tr:{title:'Kâğıt üzerinde işlem',paper:'Eğitsel, kâğıt üzerinde işlemler; gerçek para hareket etmez.',tier:'Trade planı',buy:'Al',sell:'Sat',entry:'Giriş',stop:'Zarar durdur',target:'Hedef',bars:'Gelecek mum',simulate:'Zaman makinesi',bad:'Giriş, stop ve hedef işlem yönüyle uyumlu değil.',rr:'Ödül : risk',pT:'Hedefe ulaşır',pS:'Stopa takılır',pO:'Açık kalır',median:'Temasa kadar medyan mum'},
};
function TradeTool({locale,onError}:{locale:Locale;onError:(err:unknown)=>void}){
 const t=tradeCopy[locale],k=common[locale];const {c}=useTheme();
 const [data,setData]=useState<z.infer<typeof universeSchema>|null>(null),[tier,setTier]=useState(''),[error,setError]=useState(''),[symbol,setSymbol]=useState(''),[interval,setInterval]=useState('1h');
 const [side,setSide]=useState<'buy'|'sell'>('buy'),[entry,setEntry]=useState(''),[stop,setStop]=useState(''),[target,setTarget]=useState(''),[bars,setBars]=useState('24'),[busy,setBusy]=useState(false),[result,setResult]=useState<z.infer<typeof simSchema>|null>(null),[rev,setRev]=useState(0);
 useEffect(()=>{let live=true;Promise.all([request(`/api/trade/market?interval=${encodeURIComponent(interval)}`,locale),request('/api/trade/me',locale)]).then(([m,me])=>{if(!live)return;const parsed=universeSchema.parse(m);setData(parsed);setTier(tierSchema.parse(me).tier);setSymbol(s=>{const next=s||parsed.universe[0]?.symbol||'';const last=parsed.universe.find(u=>u.symbol===next)?.last;setEntry(e=>e||(last?String(last):''));return next;});}).catch(err=>{if(live){setError(errorText(err,locale));if(!(err instanceof ApiError&&err.status===404))onError(err);}});return()=>{live=false;};},[locale,interval,rev,onError]);
 const plan=tradePlanCheck(side,Number(entry),Number(stop),Number(target));
 async function simulate(){setBusy(true);setError('');setResult(null);try{const raw=await request('/api/trade/simulate',locale,{method:'POST',body:JSON.stringify({symbol,interval,side,entry:Number(entry),stop:Number(stop),target:Number(target),horizonBars:Math.min(200,Math.max(1,Math.round(Number(bars)||24)))})});setResult(simSchema.parse(raw));}catch(err){setError(errorText(err,locale));}finally{setBusy(false);}}
 const pct=(v:number)=>`${numberFormat(locale,Math.round(v*1000)/10)}٪`.replace('٪',locale==='fa'?'٪':'%');
 return <View style={{gap:space.md}}>
  <AppText variant="title" weight="bold" accessibilityRole="header">{t.title}</AppText>
  <Banner tone="info" text={t.paper}/>
  {tier?<AppText tone="muted">{t.tier}: {tier}</AppText>:null}
  {error?<Banner text={error} action={{label:k.retry,onPress:()=>{setError('');setRev(v=>v+1);}}}/>:null}
  {!data&&!error?<ActivityIndicator color={c.accent}/>:null}
  {data?<><Row style={{flexWrap:'wrap'}}>{data.intervals.map(i=><Chip key={i} label={i} tone={i===interval?'raised':'soft'} onPress={()=>{setError('');setInterval(i);}}/>)}</Row>
   {data.universe.map(u=><Card key={u.symbol} highlight={u.symbol===symbol} accessibilityLabel={u.label} onPress={()=>{setSymbol(u.symbol);setEntry(u.last?String(u.last):'');setResult(null);}}><Row justify="space-between"><AppText weight="medium">{u.label} · {u.symbol}</AppText><AppText tone={u.changePct==null?'muted':u.changePct>=0?'accent':'danger'}>{u.last==null?'—':numberFormat(locale,u.last)}{u.changePct==null?'':` (${u.changePct>=0?'+':''}${numberFormat(locale,Math.round(u.changePct*100)/100)}%)`}</AppText></Row></Card>)}
   {data.disclaimer&&locale==='fa'?<AppText tone="faint">{data.disclaimer}</AppText>:null}
   <Row>{(['buy','sell'] as const).map(s=><Chip key={s} label={t[s]} tone={s===side?'raised':'soft'} onPress={()=>setSide(s)}/>)}</Row>
   <AppText tone="muted">{t.entry}</AppText><Field keyboardType="decimal-pad" value={entry} onChangeText={setEntry} accessibilityLabel={t.entry}/>
   <AppText tone="muted">{t.stop}</AppText><Field keyboardType="decimal-pad" value={stop} onChangeText={setStop} accessibilityLabel={t.stop}/>
   <AppText tone="muted">{t.target}</AppText><Field keyboardType="decimal-pad" value={target} onChangeText={setTarget} accessibilityLabel={t.target}/>
   <AppText tone="muted">{t.bars}</AppText><Field keyboardType="number-pad" value={bars} onChangeText={setBars} accessibilityLabel={t.bars}/>
   {stop&&target&&!plan.ok?<AppText tone="danger">{t.bad}</AppText>:null}{plan.rr!=null?<AppText>{t.rr}: {numberFormat(locale,plan.rr)}</AppText>:null}
   <Button label={t.simulate} icon="time-outline" busy={busy} disabled={!plan.ok||!symbol} onPress={()=>void simulate()}/>
   {result?<Card><AppText>{t.pT}: {pct(result.pTarget)}</AppText><AppText>{t.pS}: {pct(result.pStop)}</AppText><AppText>{t.pO}: {pct(result.pOpen)}</AppText>{result.medianBarsToHit!=null?<AppText tone="muted">{t.median}: {numberFormat(locale,result.medianBarsToHit)}</AppText>:null}</Card>:null}
  </>:null}
 </View>;
}

// ---------- SEO page audit ----------
const seoSchema=z.object({score:z.number(),url:z.string(),groups:z.array(z.object({id:z.string(),titleFa:z.string(),titleEn:z.string(),checks:z.array(z.object({id:z.string(),label:z.string(),status:z.string(),detail:z.string()}))}))});
const seoCopy={fa:{title:'سئو و تحلیل سایت',url:'آدرس سایت (مثلاً mysite.com)',run:'تحلیل صفحه',score:'امتیاز'},en:{title:'SEO site analysis',url:'Website address (e.g. mysite.com)',run:'Analyse page',score:'Score'},tr:{title:'SEO site analizi',url:'Web adresi (ör. sitem.com)',run:'Sayfayı analiz et',score:'Puan'}};
function SeoTool({locale}:{locale:Locale}){
 const t=seoCopy[locale];const {c}=useTheme();const [url,setUrl]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[data,setData]=useState<z.infer<typeof seoSchema>|null>(null);
 async function run(){setBusy(true);setError('');setData(null);try{setData(seoSchema.parse(await request('/api/seo/analyze-url',locale,{method:'POST',body:JSON.stringify({url:url.trim(),language:locale})})));}catch(err){setError(errorText(err,locale));}finally{setBusy(false);}}
 const mark=(s:string)=>s==='pass'?'✓':s==='warn'?'!':'✕';
 return <View style={{gap:space.md}}><AppText variant="title" weight="bold" accessibilityRole="header">{t.title}</AppText>
  <Field value={url} onChangeText={setUrl} placeholder={t.url} autoCapitalize="none" keyboardType="url" accessibilityLabel={t.url}/>
  <Button label={t.run} icon="search-outline" busy={busy} disabled={!url.trim()} onPress={()=>void run()}/>
  {error?<Banner text={error}/>:null}
  {data?<><Card highlight><AppText variant="title" weight="bold">{t.score}: {numberFormat(locale,data.score)}/100</AppText><AppText tone="muted" selectable>{data.url}</AppText></Card>
   {data.groups.map(g=><Card key={g.id}><AppText weight="bold">{locale==='fa'?g.titleFa:g.titleEn}</AppText>{g.checks.map(ch=><View key={ch.id} style={{gap:2}}><AppText style={{color:ch.status==='pass'?c.success:ch.status==='warn'?c.softText:c.danger}}>{mark(ch.status)} {ch.label}</AppText>{ch.status!=='pass'?<AppText tone="muted">{ch.detail}</AppText>:null}</View>)}</Card>)}</>:null}
 </View>;
}

// ---------- Streaming tools: Business Doctor, Meeting Room, Website Designer ----------
const meetingAgents=['ceo','marketing','finance','seo','sales','product','legal'] as const;
const streamCopy={
 doctor:{fa:{title:'دکتر کسب‌وکار',ask:'مشکل یا سؤال کسب‌وکارت را بنویس',run:'تحلیل کن'},en:{title:'Business Doctor',ask:'Describe your business problem or question',run:'Diagnose'},tr:{title:'İş Doktoru',ask:'İşindeki sorunu ya da soruyu yaz',run:'Teşhis et'}},
 meeting:{fa:{title:'اتاق جلسه',ask:'موضوع جلسه',run:'شروع جلسه',pick:'حداقل دو عضو انتخاب کن'},en:{title:'Meeting Room',ask:'Meeting topic',run:'Start meeting',pick:'Pick at least two members'},tr:{title:'Toplantı Odası',ask:'Toplantı konusu',run:'Toplantıyı başlat',pick:'En az iki üye seç'}},
 website:{fa:{title:'طراح وب‌سایت',ask:'نام کسب‌وکار',industry:'صنعت',goal:'هدف سایت',run:'ساخت سایت',saved:'سایت ساخته و در حساب شما ذخیره شد؛ پیش‌نمایش و انتشار در نسخهٔ وب.',list:'سایت‌های من'},en:{title:'Website Designer',ask:'Business name',industry:'Industry',goal:'Site goal',run:'Build site',saved:'Site generated and saved to your account; preview and publish on the web.',list:'My sites'},tr:{title:'Web Sitesi Tasarımcısı',ask:'İşletme adı',industry:'Sektör',goal:'Sitenin amacı',run:'Siteyi oluştur',saved:'Site oluşturuldu ve hesabına kaydedildi; önizleme ve yayın web sürümünde.',list:'Sitelerim'}},
};
const agentLabel:T3<Record<typeof meetingAgents[number],string>>={fa:{ceo:'مدیرعامل',marketing:'بازاریابی',finance:'مالی',seo:'سئو',sales:'فروش',product:'محصول',legal:'حقوقی'},en:{ceo:'CEO',marketing:'Marketing',finance:'Finance',seo:'SEO',sales:'Sales',product:'Product',legal:'Legal'},tr:{ceo:'CEO',marketing:'Pazarlama',finance:'Finans',seo:'SEO',sales:'Satış',product:'Ürün',legal:'Hukuk'}};
const sitesSchema=z.object({sites:z.array(z.object({id:z.string(),businessName:z.string(),createdAt:z.string(),sizeKB:z.number()}))});

function StreamTool({locale,kind}:{locale:Locale;kind:'doctor'|'meeting'|'website'}){
 const t=streamCopy[kind][locale] as Record<string,string>,k=common[locale];
 const [text,setText]=useState(''),[industry,setIndustry]=useState(''),[goal,setGoal]=useState(''),[agents,setAgents]=useState<string[]>(['ceo','marketing','finance']);
 const [answer,setAnswer]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[done,setDone]=useState(false),[sites,setSites]=useState<z.infer<typeof sitesSchema>['sites']>([]);
 const abort=useRef<AbortController|null>(null);
 useEffect(()=>()=>abort.current?.abort(),[]);
 useEffect(()=>{if(kind!=='website')return;let live=true;request('/api/website-designer/list',locale).then(raw=>{if(live)setSites(sitesSchema.parse(raw).sites);}).catch(()=>{});return()=>{live=false;};},[kind,locale,done]);
 const path=kind==='doctor'?'/api/business-doctor':kind==='meeting'?'/api/meeting/start':'/api/website-designer/generate';
 const body=()=>kind==='doctor'?{question:text.trim()}:kind==='meeting'?{topic:text.trim(),agents}:{businessName:text.trim(),industry:industry.trim(),audience:'',goal:goal.trim(),colorPref:'',style:'modern',sections:[]};
 const ready=text.trim().length>1&&(kind!=='meeting'||agents.length>=2)&&(kind!=='website'||industry.trim().length>0);
 async function run(){const ctl=new AbortController();abort.current=ctl;setBusy(true);setError('');setAnswer('');setDone(false);try{await streamTool(path,body(),locale,full=>setAnswer(full),ctl.signal);setDone(true);}catch(err){if(!ctl.signal.aborted)setError(errorText(err,locale));}finally{setBusy(false);}}
 return <View style={{gap:space.md}}><AppText variant="title" weight="bold" accessibilityRole="header">{t.title}</AppText>
  <Field value={text} onChangeText={setText} placeholder={t.ask} accessibilityLabel={t.ask} multiline={kind!=='website'} large={kind!=='website'}/>
  {kind==='website'?<><Field value={industry} onChangeText={setIndustry} placeholder={t.industry} accessibilityLabel={t.industry}/><Field value={goal} onChangeText={setGoal} placeholder={t.goal} accessibilityLabel={t.goal}/></>:null}
  {kind==='meeting'?<><AppText tone="muted">{t.pick}</AppText><Row style={{flexWrap:'wrap'}}>{meetingAgents.map(a=><Chip key={a} label={agentLabel[locale][a]} tone={agents.includes(a)?'raised':'soft'} onPress={()=>setAgents(cur=>cur.includes(a)?cur.filter(x=>x!==a):[...cur,a])}/>)}</Row></>:null}
  <AppText tone="faint">{k.credits}</AppText>
  {busy?<Button label={k.stop} variant="secondary" icon="stop-circle-outline" onPress={()=>abort.current?.abort()}/>:<Button label={t.run} icon="sparkles-outline" disabled={!ready} onPress={()=>void run()}/>}
  {error?<Banner text={error}/>:null}
  {kind==='website'&&done?<Banner tone="info" text={t.saved}/>:null}
  {answer&&kind!=='website'?<Card><Markdown text={answer}/></Card>:null}
  {kind==='website'&&busy?<ActivityIndicator/>:null}
  {kind==='website'?<><AppText weight="bold">{t.list}</AppText>{sites.length?sites.map(s=><Card key={s.id}><AppText weight="medium">{s.businessName}</AppText><AppText tone="muted">{new Intl.DateTimeFormat(locale,{dateStyle:'medium'}).format(new Date(s.createdAt))} · {numberFormat(locale,s.sizeKB)} KB</AppText></Card>):<AppText tone="muted">{k.empty}</AppText>}</>:null}
 </View>;
}
