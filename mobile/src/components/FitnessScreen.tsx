import {useEffect,useRef,useState} from 'react';
import {ActivityIndicator,AppState,Image,Pressable,ScrollView,StyleSheet,View} from 'react-native';
import {LinearGradient} from 'expo-linear-gradient';
import {randomUUID} from 'expo-crypto';
import {z} from 'zod';
import {request} from '../api';
import {FitnessJournal} from './FitnessJournal';
import {FitnessCoach} from './FitnessCoach';
import {FitnessProfile} from './FitnessProfile';
import {HealthSteps} from './HealthSteps';
import type {Locale} from '../i18n';
import {completeWorkout,initialSets,WorkoutSet,programSchema,setSchema} from '../fitness';
import {fonts,radius,space} from '../design';
import {AppText,Banner,Button,Card,Chip,Field,Icon,IconButton,Row,tap} from '../ui/kit';
import {fikaImages} from '../ui/brand';
import {Labeled,Options,SectionTabs} from '../ui/forms';
import {numberFormat,useTheme} from '../ui/theme';

const sessionSchema=z.object({id:z.string(),programId:z.string(),programSnapshot:z.string(),revision:z.number(),status:z.string(),startedAt:z.string(),sets:z.array(setSchema).optional()});
const schema=z.object({active:z.boolean(),profile:z.object({age:z.number(),goal:z.string(),level:z.string(),equipment:z.string(),limitations:z.string(),dietaryPreferences:z.string(),allergens:z.string(),daysPerWeek:z.number(),sessionMinutes:z.number(),trainingLocation:z.string(),heightCm:z.number().nullable(),weightKg:z.number().nullable(),targetWeightKg:z.number().nullable()}).nullable(),programs:z.array(z.object({id:z.string(),title:z.string(),description:z.string(),minutes:z.number(),content:z.string().optional()})),exercises:z.array(z.object({id:z.string(),name:z.string()})),sessions:z.array(sessionSchema)});
type Tab='workout'|'coach'|'progress'|'profile';
const copy={
 fa:{title:'AIFekr FIT',hero:'مربی هوشمند تو',heroSub:'برنامهٔ شخصی، ثبت ست‌ها و پیشرفت واقعی',readiness:'امروز چقدر آماده‌ای؟',low:'کم',high:'زیاد',start:'شروع',resume:'ادامهٔ تمرین',save:'ذخیرهٔ پیشرفت',complete:'پایان تمرین',sure:'این جلسه ثبت و بسته شود؟',yes:'بله، ثبت کن',no:'نه',done:'انجام شد',reps:'تکرار',weight:'وزن (گرم)',rest:'استراحت',set:'ست',of:'از',notice:'اگر درد داشتی تمرین را متوقف کن؛ این بخش خدمات پزشکی ارائه نمی‌کند.',locked:'برای استفاده از FIT اشتراک فعال لازم است.',retry:'به‌روزرسانی',back:'بازگشت',min:'دقیقه',programs:'برنامه‌ها',pickReadiness:'اول آمادگی امروز را انتخاب کن.',tabs:{workout:'تمرین',coach:'مربی',progress:'پیشرفت',profile:'پروفایل'}},
 en:{title:'AIFekr FIT',hero:'Your AI fitness coach',heroSub:'Personal plans, set logging and real progress',readiness:'How ready are you today?',low:'Low',high:'High',start:'Start',resume:'Resume workout',save:'Save progress',complete:'Finish workout',sure:'Save and close this session?',yes:'Yes, save',no:'No',done:'Done',reps:'Reps',weight:'Weight (g)',rest:'Rest',set:'sets',of:'of',notice:'Stop if you feel pain; this feature does not provide medical care.',locked:'An active FIT subscription is required.',retry:'Refresh',back:'Back',min:'min',programs:'Programs',pickReadiness:'Choose today’s readiness first.',tabs:{workout:'Workout',coach:'Coach',progress:'Progress',profile:'Profile'}},
 tr:{title:'AIFekr FIT',hero:'Yapay zekâ fitness koçun',heroSub:'Kişisel plan, set kaydı ve gerçek ilerleme',readiness:'Bugün ne kadar hazırsın?',low:'Düşük',high:'Yüksek',start:'Başla',resume:'Antrenmana devam et',save:'İlerlemeyi kaydet',complete:'Antrenmanı bitir',sure:'Bu oturum kaydedilip kapatılsın mı?',yes:'Evet, kaydet',no:'Hayır',done:'Tamam',reps:'Tekrar',weight:'Ağırlık (g)',rest:'Dinlen',set:'set',of:'/',notice:'Ağrı hissedersen dur; bu özellik tıbbi bakım sağlamaz.',locked:'Aktif FIT aboneliği gerekir.',retry:'Yenile',back:'Geri',min:'dk',programs:'Programlar',pickReadiness:'Önce bugünkü hazır oluşunu seç.',tabs:{workout:'Antrenman',coach:'Koç',progress:'İlerleme',profile:'Profil'}},
} as const;

export function FitnessScreen({locale,onError,onClose}:{locale:Locale;color?:string;surface?:string;onError:(err:unknown)=>void;onClose:()=>void}){
 const {c,rtl}=useTheme();const t=copy[locale];
 const [data,setData]=useState<z.infer<typeof schema>|null>(null),[revision,setRevision]=useState(0),[session,setSession]=useState<z.infer<typeof sessionSchema>|null>(null),[sets,setSets]=useState<WorkoutSet[]>([]),[busy,setBusy]=useState(false),[end,setEnd]=useState<number|null>(null),[remaining,setRemaining]=useState(0),[recovery,setRecovery]=useState<number|null>(null),[tab,setTab]=useState<Tab>('workout'),[finishing,setFinishing]=useState(false);
 const keys=useRef(new Map<string,string>());
 useEffect(()=>{let active=true;request('/api/fitness',locale).then(raw=>{if(active)setData(schema.parse(raw));}).catch(err=>{if(active)onError(err);});return()=>{active=false;};},[locale,revision,onError]);
 useEffect(()=>{if(end===null)return;const tick=()=>setRemaining(Math.max(0,Math.ceil((end-Date.now())/1000)));tick();const interval=setInterval(tick,1000);const sub=AppState.addEventListener('change',state=>{if(state!=='active'){setEnd(null);setRemaining(0);}});return()=>{clearInterval(interval);sub.remove();};},[end]);
 async function start(programId:string){if(busy||recovery===null)return;setBusy(true);try{let clientKey=keys.current.get(programId);if(!clientKey){clientKey=randomUUID();keys.current.set(programId,clientKey);}const raw=z.object({session:sessionSchema}).parse(await request('/api/fitness',locale,{method:'POST',body:JSON.stringify({action:'start',programId,clientKey,recovery})}));setSession(raw.session);setSets(initialSets(raw.session.programSnapshot));}catch(err){onError(err);}finally{setBusy(false);}}
 async function save(complete:boolean){if(!session||busy)return;setBusy(true);setFinishing(false);try{const logs=z.array(setSchema).parse(sets.filter(s=>s.completed));const raw=z.object({session:sessionSchema}).parse(await request('/api/fitness',locale,{method:'POST',body:JSON.stringify({action:'sync',id:session.id,revision:session.revision,sets:logs,complete})}));setSession(raw.session);setRevision(v=>v+1);if(complete){keys.current.delete(session.programId);setSession(null);setSets([]);}}catch(err){onError(err);}finally{setBusy(false);}}
 function edit(index:number,field:'repetitions'|'weightGrams',value:string){const n=Number(value.replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))));if(Number.isSafeInteger(n)&&n>=0)setSets(current=>current.map((s,i)=>i===index?{...s,[field]:n}:s));}
 const date=(iso:string)=>new Intl.DateTimeFormat(locale==='fa'?'fa-IR':locale,{dateStyle:'medium'}).format(new Date(iso));
 const doneCount=sets.filter(s=>s.completed).length;
 const planned=session?programSchema.parse(JSON.parse(session.programSnapshot)):[];
 return <ScrollView contentContainerStyle={s.page} keyboardShouldPersistTaps="handled">
  <Row justify="space-between"><IconButton icon="arrow-back" label={t.back} mirror onPress={onClose}/><AppText weight="bold">{t.title}</AppText><IconButton icon="refresh" label={t.retry} onPress={()=>setRevision(v=>v+1)}/></Row>
  <View style={[s.hero,{backgroundColor:c.surface}]}>
   <Image source={fikaImages.fitness} resizeMode="cover" style={[s.heroImage,rtl?{left:0}:{right:0}]} accessibilityIgnoresInvertColors/>
   <LinearGradient pointerEvents="none" colors={rtl?['rgba(41,45,51,0)','rgba(41,45,51,.95)']:['rgba(41,45,51,.95)','rgba(41,45,51,0)']} start={{x:0,y:.5}} end={{x:1,y:.5}} style={StyleSheet.absoluteFill}/>
   <View style={[s.heroText,{alignSelf:rtl?'flex-end':'flex-start'}]}><Chip label="FIT" icon="barbell-outline"/><AppText variant="title" weight="bold">{t.hero}</AppText><AppText variant="caption" tone="muted">{t.heroSub}</AppText></View>
  </View>
  <Banner tone="info" text={t.notice}/>
  {!data?<ActivityIndicator color={c.accent}/>:!data.active?<View style={[s.empty,{backgroundColor:c.surface}]}><Icon name="lock-closed-outline" size={28} color={c.accent}/><AppText tone="muted" align="center">{t.locked}</AppText></View>:null}
  {data?.active?<SectionTabs value={tab} onChange={setTab} tabs={(['workout','coach','progress','profile'] as const).map(v=>({value:v,label:t.tabs[v]}))}/>:null}
  {busy?<ActivityIndicator color={c.accent}/>:null}
  {data?.active&&tab==='workout'&&!session?<>
   <Card>
    <AppText weight="bold">{t.readiness}</AppText>
    <Options value={recovery===null?null:String(recovery)} onChange={v=>setRecovery(Number(v))} options={[1,2,3,4,5].map(v=>({value:String(v),label:numberFormat(locale,v)}))}/>
    <Row justify="space-between"><AppText variant="tiny" tone="faint">{t.low}</AppText><AppText variant="tiny" tone="faint">{t.high}</AppText></Row>
   </Card>
   {data.sessions.filter(x=>x.status==='IN_PROGRESS').map(x=><Button key={x.id} label={`${t.resume} · ${date(x.startedAt)}`} icon="play" variant="secondary" disabled={busy} onPress={()=>{setSession(x);setSets(initialSets(x.programSnapshot,x.sets));}}/>)}
   <AppText variant="title" weight="bold">{t.programs}</AppText>
   {recovery===null?<AppText variant="caption" tone="muted">{t.pickReadiness}</AppText>:null}
   {data.programs.map(p=><Card key={p.id}>
    <Row gap={space.md}><View style={[s.icon,{backgroundColor:c.soft}]}><Icon name="barbell-outline" size={20} color={c.accent}/></View><View style={{flex:1}}><AppText weight="bold">{p.title}</AppText><AppText variant="caption" tone="muted" numberOfLines={2}>{p.description}</AppText></View><Chip tone="raised" icon="time-outline" label={`${numberFormat(locale,p.minutes)} ${t.min}`}/></Row>
    <Button label={t.start} icon="play" disabled={busy||recovery===null} onPress={()=>void start(p.id)}/>
   </Card>)}
  </>:null}
  {data?.active&&tab==='workout'&&session?<>
   <Card><Row justify="space-between"><AppText weight="bold">{numberFormat(locale,doneCount)} {t.of} {numberFormat(locale,sets.length)} {t.set}</AppText>{remaining>0?<Chip icon="hourglass-outline" label={`${t.rest} ${numberFormat(locale,remaining)}″`}/>:null}</Row>
    <View style={[s.track,{backgroundColor:c.raised}]}><View style={[s.fill,{backgroundColor:c.accent,width:`${sets.length?doneCount/sets.length*100:0}%`}]}/></View></Card>
   {sets.map((x,i)=>{const ex=data.exercises.find(e=>e.id===x.exerciseId),plan=planned.find(e=>e.exerciseId===x.exerciseId);return <Card key={`${x.exerciseId}-${x.setNumber}`} highlight={x.completed}>
    <Row justify="space-between"><AppText weight="bold">{ex?.name||x.exerciseId}</AppText><Chip tone="raised" label={`${t.set} ${numberFormat(locale,x.setNumber)}`}/></Row>
    <Row gap={space.sm}>
     <View style={{flex:1}}><Labeled label={t.reps}><Field accessibilityLabel={t.reps} editable={!busy} keyboardType="number-pad" value={String(x.repetitions)} onChangeText={v=>edit(i,'repetitions',v)} style={{textAlign:'center'}}/></Labeled></View>
     <View style={{flex:1}}><Labeled label={t.weight}><Field accessibilityLabel={t.weight} editable={!busy} keyboardType="number-pad" value={String(x.weightGrams)} onChangeText={v=>edit(i,'weightGrams',v)} style={{textAlign:'center'}}/></Labeled></View>
    </Row>
    <Row gap={space.sm}>
     <Pressable accessibilityRole="checkbox" accessibilityState={{checked:x.completed}} disabled={busy} onPress={()=>{tap();setSets(current=>current.map((row,j)=>i===j?{...row,completed:!row.completed}:row));}} style={[s.check,{backgroundColor:x.completed?c.accent:c.raised,flexDirection:rtl?'row-reverse':'row'}]}><Icon name={x.completed?'checkmark-circle':'ellipse-outline'} size={18} color={x.completed?c.onAccent:c.text}/><AppText weight="medium" style={{color:x.completed?c.onAccent:c.text,fontFamily:fonts.medium}}>{t.done}</AppText></Pressable>
     <Button label={t.rest} icon="hourglass-outline" variant="ghost" onPress={()=>setEnd(Date.now()+(plan?.rest||60)*1000)}/>
    </Row>
   </Card>;})}
   <Button label={t.save} icon="cloud-upload-outline" variant="secondary" disabled={busy} onPress={()=>void save(false)}/>
   {finishing?<Card><AppText>{t.sure}</AppText><Row gap={space.sm}><Button style={{flex:1}} label={t.yes} onPress={()=>void save(true)}/><Button label={t.no} variant="ghost" onPress={()=>setFinishing(false)}/></Row></Card>
   :<Button label={t.complete} icon="flag-outline" disabled={busy||!completeWorkout(sets)} onPress={()=>setFinishing(true)}/>}
  </>:null}
  {data?.active&&tab==='coach'?<Card><FitnessCoach key={revision} locale={locale} color={c.text} onError={onError}/></Card>:null}
  {data?.active&&tab==='progress'?<><Card><HealthSteps locale={locale} color={c.text} onError={onError}/></Card><Card><FitnessJournal locale={locale} color={c.text} surface={c.raised} onError={onError}/></Card></>:null}
  {data?.active&&tab==='profile'?<Card><FitnessProfile key={String(data.profile!==null)} locale={locale} color={c.text} initial={data.profile} onError={onError} onSaved={()=>setRevision(v=>v+1)}/></Card>:null}
 </ScrollView>;
}
const s=StyleSheet.create({
 page:{padding:space.lg,gap:space.lg,paddingBottom:space.xxl},
 hero:{borderRadius:radius.lg,overflow:'hidden',minHeight:180,justifyContent:'center'},
 heroImage:{position:'absolute',top:0,bottom:0,width:'55%',height:'100%'},
 heroText:{padding:space.lg,gap:space.xs,maxWidth:'62%'},
 empty:{borderRadius:radius.lg,padding:space.xl,alignItems:'center',gap:space.sm},
 icon:{width:42,height:42,borderRadius:14,alignItems:'center',justifyContent:'center'},
 track:{height:8,borderRadius:4,overflow:'hidden'},
 fill:{height:8,borderRadius:4},
 check:{flex:1,minHeight:46,borderRadius:radius.md,alignItems:'center',justifyContent:'center',gap:space.sm},
});
