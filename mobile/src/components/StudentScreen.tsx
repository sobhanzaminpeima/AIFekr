import {useEffect,useState} from 'react';
import {ActivityIndicator,AppState,Linking,Pressable,ScrollView,StyleSheet,View} from 'react-native';
import {z} from 'zod';
import {ApiError,request} from '../api';
import {StudyUpload} from './StudyUpload';
import {StudyPlanner} from './StudyPlanner';
import {OfflineLibrary,OfflineSaveButton} from './OfflineLibrary';
import {StudyQuizzes} from './StudyQuizzes';
import {StudyGroups} from './StudyGroups';
import {StudyAI} from './StudyAI';
import {StudyOCR} from './StudyOCR';
import type {Locale} from '../i18n';
import type {Palette} from '../design';
import {fonts,radius,space} from '../design';
import {AppText,Banner,Button,Card,Field,Icon,IconButton,Row,tap,type IconName} from '../ui/kit';
import {FikaAvatar,GradientCard} from '../ui/brand';
import {Labeled} from '../ui/forms';
import {useTheme} from '../ui/theme';
import {elapsedStudySeconds,studyCards,studyCourses,studyMaterials,studyNotes,studyTimer} from '../student';

type Tool='materials'|'notes'|'cards'|'ai'|'quiz'|'planner'|'ocr'|'groups'|'offline';
const copy={
 fa:{title:'AIFekr Student',hi:'سلام دانشجو!',assistant:'دستیار مطالعهٔ تو',back:'بازگشت',courses:'درس‌های من',pick:'یک درس انتخاب کن تا ابزارها باز شوند.',tools:'ابزارهای مطالعه',empty:'هنوز موردی ثبت نشده.',noCourses:'هنوز درسی نداری؛ درس‌ها را از نسخهٔ وب اضافه کن.',retry:'دریافت دوباره',timer:'زمان مطالعه',start:'شروع مطالعه',pause:'مکث',resume:'ادامه',stop:'پایان',sure:'جلسهٔ مطالعه تمام شود؟',yes:'بله، تمام شود',no:'نه',reveal:'نمایش پاسخ',hard:'سخت',good:'خوب',easy:'آسان',save:'ذخیرهٔ یادداشت',noteTitle:'عنوان',content:'متن یادداشت',uncertain:'نتیجهٔ ذخیره معلوم نیست. قبل از تلاش دوباره، فهرست را دریافت کن.',timerHint:'زمان‌سنج در حسابت فعال می‌ماند تا مکث یا تمامش کنی.',locked:'فضای مطالعه برای حساب دانشجویی با پکیج دانشجویی فعال است.',plans:'مشاهدهٔ پکیج دانشجویی',
  tool:{materials:'جزوه‌ها',notes:'یادداشت‌ها',cards:'فلش‌کارت',ai:'خلاصه و سؤال',quiz:'کوییز',planner:'برنامهٔ مطالعه',ocr:'اسکن جزوه',groups:'گروه مطالعه',offline:'آفلاین'}},
 en:{title:'AIFekr Student',hi:'Hi, student!',assistant:'Your study assistant',back:'Back',courses:'My courses',pick:'Pick a course to open the tools.',tools:'Study tools',empty:'Nothing here yet.',noCourses:'No courses yet; add them on the web.',retry:'Refresh',timer:'Study time',start:'Start studying',pause:'Pause',resume:'Resume',stop:'Finish',sure:'Finish this study session?',yes:'Yes, finish',no:'No',reveal:'Reveal answer',hard:'Hard',good:'Good',easy:'Easy',save:'Save note',noteTitle:'Title',content:'Note text',uncertain:'Save outcome is uncertain. Refresh the list before trying again.',timerHint:'The timer stays active in your account until you pause or finish it.',locked:'The study workspace is for student accounts with an active student plan.',plans:'See the student plan',
  tool:{materials:'Materials',notes:'Notes',cards:'Flashcards',ai:'Summaries and questions',quiz:'Quizzes',planner:'Study plan',ocr:'Scan notes',groups:'Study groups',offline:'Offline'}},
 tr:{title:'AIFekr Student',hi:'Merhaba öğrenci!',assistant:'Çalışma asistanın',back:'Geri',courses:'Derslerim',pick:'Araçları açmak için bir ders seç.',tools:'Çalışma araçları',empty:'Henüz bir şey yok.',noCourses:'Henüz ders yok; webden ekle.',retry:'Yenile',timer:'Çalışma süresi',start:'Çalışmaya başla',pause:'Duraklat',resume:'Devam et',stop:'Bitir',sure:'Bu oturum bitsin mi?',yes:'Evet, bitir',no:'Hayır',reveal:'Yanıtı göster',hard:'Zor',good:'İyi',easy:'Kolay',save:'Notu kaydet',noteTitle:'Başlık',content:'Not metni',uncertain:'Kayıt sonucu belirsiz. Tekrar denemeden önce listeyi yenile.',timerHint:'Duraklatana veya bitirene kadar zamanlayıcı hesabında aktif kalır.',locked:'Çalışma alanı, aktif öğrenci paketi olan öğrenci hesapları içindir.',plans:'Öğrenci paketini gör',
  tool:{materials:'Materyaller',notes:'Notlar',cards:'Bilgi kartları',ai:'Özet ve soru',quiz:'Testler',planner:'Çalışma planı',ocr:'Not tara',groups:'Çalışma grupları',offline:'Çevrimdışı'}},
} as const;
const toolIcons:Record<Tool,IconName>={materials:'document-text-outline',notes:'create-outline',cards:'albums-outline',ai:'sparkles-outline',quiz:'help-circle-outline',planner:'calendar-outline',ocr:'scan-outline',groups:'people-outline',offline:'cloud-download-outline'};
type Timer=z.infer<typeof studyTimer>['active'];

export function StudentScreen({locale,palette,onClose,onError,initialCourseId}:{initialCourseId?:string;locale:Locale;palette?:Palette;onClose:()=>void;onError:(error:unknown)=>void}){
 const {c:theme,rtl}=useTheme();const c=palette??theme;const t=copy[locale];
 const [courses,setCourses]=useState<z.infer<typeof studyCourses>['courses']>([]),[course,setCourse]=useState<string|null>(initialCourseId||null),[tool,setTool]=useState<Tool>('materials');
 const [materials,setMaterials]=useState<z.infer<typeof studyMaterials>['materials']>([]),[notes,setNotes]=useState<z.infer<typeof studyNotes>['notes']>([]),[cards,setCards]=useState<z.infer<typeof studyCards>['flashcards']>([]),[revealed,setRevealed]=useState<string|null>(null),[expanded,setExpanded]=useState<string|null>(null);
 const [timer,setTimer]=useState<Timer>(null),[receivedAt,setReceivedAt]=useState(0),[now,setNow]=useState(()=>Date.now()),[title,setTitle]=useState(''),[content,setContent]=useState(''),[noteId,setNoteId]=useState<string|undefined>(),[busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[error,setError]=useState(''),[uncertain,setUncertain]=useState(false),[revision,setRevision]=useState(0),[stopping,setStopping]=useState(false),[locked,setLocked]=useState(false);
 const section=tool==='materials'||tool==='notes'||tool==='cards'?tool:null;
 useEffect(()=>{let active=true;request('/api/student/courses',locale).then(raw=>{if(active)setCourses(studyCourses.parse(raw).courses);}).catch(err=>{if(!active)return;if(err instanceof ApiError&&(err.status===402||err.status===403)){setLocked(true);return;}setError(err instanceof Error?err.message:'');onError(err);}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[locale,onError,revision]);
 useEffect(()=>{let active=true;request('/api/student/study-sessions?activeOnly=1',locale).then(raw=>{if(active){setTimer(studyTimer.parse(raw).active);setReceivedAt(Date.now());}}).catch(err=>{if(active&&!(err instanceof ApiError&&(err.status===402||err.status===403)))onError(err);});return()=>{active=false;};},[locale,onError,revision]);
 useEffect(()=>{const tick=setInterval(()=>{if(AppState.currentState==='active')setNow(Date.now());},1000);const listener=AppState.addEventListener('change',state=>{if(state==='active')setRevision(v=>v+1);});return()=>{clearInterval(tick);listener.remove();};},[]);
 useEffect(()=>{if(!course||!section)return;let active=true;
 // eslint-disable-next-line react-hooks/set-state-in-effect
 setMaterials([]);setNotes([]);setCards([]);setRevealed(null);setExpanded(null);setLoading(true);setError('');
 const endpoint=section==='cards'?'flashcards':section;
 request(`/api/student/${endpoint}?courseId=${encodeURIComponent(course)}`,locale).then(raw=>{if(!active)return;if(section==='materials')setMaterials(studyMaterials.parse(raw).materials);else if(section==='notes')setNotes(studyNotes.parse(raw).notes);else setCards(studyCards.parse(raw).flashcards);}).catch(err=>{if(active){setError(err instanceof Error?err.message:'');onError(err);}}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[course,section,locale,onError,revision]);
 function refresh(){setUncertain(false);setRevision(v=>v+1);}
 async function mutate(path:string,method:string,body:unknown){if(busy||uncertain)return;setBusy(true);setError('');setStopping(false);try{const result=await request(path,locale,{method,body:JSON.stringify(body)});if(path==='/api/student/notes'){const saved=z.object({note:z.object({id:z.string()}).optional()}).parse(result);if(saved.note)setNoteId(saved.note.id);}setRevision(v=>v+1);}catch(err){setUncertain(true);setError(t.uncertain);onError(err);}finally{setBusy(false);}}
 const seconds=timer?elapsedStudySeconds(timer,receivedAt,now):0;
 const fmt=(n:number,min=1)=>new Intl.NumberFormat(locale==='fa'?'fa-IR':locale,{minimumIntegerDigits:min}).format(n);
 const sectionCount=section==='materials'?materials.length:section==='notes'?notes.length:cards.length;
 return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.page}>
  <Row justify="space-between"><IconButton icon="arrow-back" label={t.back} mirror onPress={onClose}/><AppText weight="bold">{t.title}</AppText><IconButton icon="refresh" label={t.retry} onPress={refresh}/></Row>
  <GradientCard><Row gap={space.md}><FikaAvatar size={56} mood="thinking"/><View style={{flex:1}}><AppText variant="title" weight="bold" accessibilityRole="header">{t.hi}</AppText><AppText variant="caption" tone="muted">{t.assistant}</AppText></View></Row></GradientCard>
  {error?<Banner text={error} action={uncertain?{label:t.retry,onPress:refresh}:undefined}/>:null}
  {locked?<View style={[s.locked,{backgroundColor:c.surface}]}><Icon name="lock-closed-outline" size={28} color={c.accent}/><AppText tone="muted" align="center">{t.locked}</AppText><Button label={t.plans} icon="school-outline" variant="secondary" onPress={()=>{void Linking.openURL('https://aifekr.com/pricing').catch(onError);}}/></View>:<>
  <Card>
   <Row justify="space-between"><AppText weight="bold">{t.timer}{timer?.course?` · ${timer.course.name}`:''}</AppText><Icon name="timer-outline" size={20} color={c.accent}/></Row>
   <AppText align="center" style={{fontSize:44,lineHeight:56,fontFamily:fonts.bold,color:c.text,fontVariant:['tabular-nums']}}>{fmt(Math.floor(seconds/60),2)}:{fmt(seconds%60,2)}</AppText>
   <AppText variant="tiny" tone="faint" align="center">{t.timerHint}</AppText>
   {stopping?<Row gap={space.sm}><AppText variant="caption" style={{flex:1}}>{t.sure}</AppText><Button label={t.yes} onPress={()=>void mutate('/api/student/study-sessions','PATCH',{action:'stop'})}/><Button label={t.no} variant="ghost" onPress={()=>setStopping(false)}/></Row>
   :timer?<Row gap={space.sm}><Button style={{flex:1}} label={timer.pausedAt?t.resume:t.pause} icon={timer.pausedAt?'play':'pause'} variant="secondary" disabled={uncertain} busy={busy} onPress={()=>void mutate('/api/student/study-sessions','PATCH',{action:timer.pausedAt?'resume':'pause'})}/><Button style={{flex:1}} label={t.stop} icon="stop" variant="ghost" disabled={uncertain} onPress={()=>setStopping(true)}/></Row>
   :<Button label={t.start} icon="play" disabled={uncertain} busy={busy} onPress={()=>void mutate('/api/student/study-sessions','POST',{courseId:course})}/>}
  </Card>
  <AppText variant="title" weight="bold">{t.courses}</AppText>
  {loading&&!courses.length?<ActivityIndicator color={c.accent}/>:!courses.length?<AppText variant="caption" tone="muted">{t.noCourses}</AppText>:null}
  <View style={{gap:space.sm}}>{courses.map(item=><Pressable key={item.id} accessibilityRole="radio" accessibilityState={{checked:course===item.id}} onPress={()=>{tap();setCourse(item.id);setTitle('');setContent('');setNoteId(undefined);}} style={[s.course,{backgroundColor:course===item.id?c.soft:c.surface,borderColor:course===item.id?c.accent:'transparent',flexDirection:rtl?'row-reverse':'row'}]}>
   <View style={[s.courseIcon,{backgroundColor:c.raised}]}><Icon name="book-outline" size={18} color={c.accent}/></View>
   <View style={{flex:1}}><AppText weight="bold">{item.name}</AppText>{item.courseCode||item.institution?<AppText variant="caption" tone="muted">{[item.courseCode,item.institution].filter(Boolean).join(' · ')}</AppText>:null}</View>
  </Pressable>)}</View>
  <AppText variant="title" weight="bold">{t.tools}</AppText>
  {!course?<AppText variant="caption" tone="muted">{t.pick}</AppText>:null}
  <View style={[s.grid,{flexDirection:rtl?'row-reverse':'row'}]}>{(['materials','notes','cards','ai','quiz','planner','ocr','groups','offline'] as const).map(key=>{const on=tool===key;const needsCourse=key!=='groups'&&key!=='offline';return <Pressable key={key} accessibilityRole="tab" accessibilityState={{selected:on,disabled:needsCourse&&!course}} disabled={needsCourse&&!course} onPress={()=>{tap();setTool(key);}} style={[s.tool,{backgroundColor:on?c.soft:c.surface,borderColor:on?c.accent:'transparent',opacity:needsCourse&&!course?.45:1}]}>
   <Icon name={toolIcons[key]} size={22} color={c.accent}/><AppText variant="tiny" weight="medium" align="center" numberOfLines={2}>{t.tool[key]}</AppText>
  </Pressable>;})}</View>
  {tool==='offline'?<Card><OfflineLibrary locale={locale} color={c.text} onError={onError} onCourse={id=>{setCourse(id);setTool('materials');}}/></Card>:null}
  {tool==='groups'?<Card><StudyGroups key={course||'all-groups'} courseId={course} locale={locale} palette={c} onError={onError}/></Card>:null}
  {course&&tool==='ocr'?<Card><StudyOCR key={`ocr-${course}`} courseId={course} locale={locale} palette={c} onError={onError} onChanged={()=>setRevision(v=>v+1)}/></Card>:null}
  {course&&tool==='ai'?<Card><StudyAI key={course} courseId={course} locale={locale} palette={c} onError={onError} onChanged={()=>setRevision(v=>v+1)}/></Card>:null}
  {course&&tool==='quiz'?<Card><StudyQuizzes refreshRevision={revision} key={`quiz-${course}`} courseId={course} locale={locale} palette={c} onError={onError}/></Card>:null}
  {course&&tool==='planner'?<Card><StudyPlanner key={course} courseId={course} courseName={courses.find(item=>item.id===course)?.name} locale={locale} palette={c} onError={onError}/></Card>:null}
  {course&&section?<View style={{gap:space.sm}}>
   {loading?<ActivityIndicator color={c.accent}/>:null}
   {section==='materials'?<><Card><StudyUpload key={course} courseId={course} locale={locale} palette={c} onSaved={()=>setRevision(v=>v+1)} onError={onError}/></Card>
    {materials.map(item=><Card key={item.id} onPress={()=>setExpanded(expanded===item.id?null:item.id)} accessibilityLabel={item.title}><Row gap={space.sm}><Icon name="document-text-outline" size={18} color={c.accent}/><AppText weight="bold" style={{flex:1}}>{item.title}</AppText><Icon name={expanded===item.id?'chevron-up':'chevron-down'} size={16} color={c.faint}/></Row>{expanded===item.id?<><AppText selectable>{item.content}</AppText><OfflineSaveButton document={{id:item.id,courseId:course,title:item.title,text:item.content,kind:'material'}} locale={locale} color={c.text} onError={onError}/></>:null}</Card>)}</>
   :section==='notes'?<><Card>
     <Labeled label={t.noteTitle}><Field accessibilityLabel={t.noteTitle} value={title} onChangeText={setTitle} maxLength={200}/></Labeled>
     <Labeled label={t.content}><Field accessibilityLabel={t.content} value={content} onChangeText={setContent} maxLength={20000} multiline style={{minHeight:120,textAlignVertical:'top'}}/></Labeled>
     <Button label={t.save} icon="checkmark" busy={busy} disabled={uncertain||!title.trim()||!content.trim()} onPress={()=>void mutate('/api/student/notes','POST',{courseId:course,title,content,id:noteId})}/>
    </Card>
    {notes.map(item=><Card key={item.id} accessibilityLabel={item.title} onPress={()=>{setNoteId(item.id);setTitle(item.title);setContent(item.content);setExpanded(expanded===item.id?null:item.id);}}><Row gap={space.sm}><Icon name="create-outline" size={18} color={c.accent}/><AppText weight="bold" style={{flex:1}}>{item.title}</AppText></Row>{expanded===item.id?<><AppText selectable>{item.content}</AppText><OfflineSaveButton document={{id:item.id,courseId:course,title:item.title,text:item.content,kind:'note'}} locale={locale} color={c.text} onError={onError}/></>:null}</Card>)}</>
   :cards.map(card=><GradientCard key={card.id}><AppText variant="title" weight="bold">{card.question}</AppText>{revealed===card.id?<><AppText selectable tone="muted">{card.answer}</AppText><OfflineSaveButton document={{id:card.id,courseId:course,title:card.question.slice(0,200),text:card.question+'\n\n'+card.answer,kind:'card'}} locale={locale} color={c.text} onError={onError}/><Row gap={space.sm}>{(['hard','good','easy'] as const).map(rating=><Button key={rating} style={{flex:1}} label={t[rating]} variant={rating==='good'?'primary':'secondary'} disabled={uncertain} onPress={()=>void mutate(`/api/student/flashcards/${encodeURIComponent(card.id)}`,'PATCH',{rating})}/>)}</Row></>:<Button label={t.reveal} icon="eye-outline" variant="secondary" onPress={()=>setRevealed(card.id)}/>}</GradientCard>)}
   {!loading&&!sectionCount?<AppText variant="caption" tone="muted">{t.empty}</AppText>:null}
  </View>:null}
  </>}
 </ScrollView>;
}
const s=StyleSheet.create({
 page:{padding:space.lg,gap:space.lg,paddingBottom:space.xxl},
 course:{alignItems:'center',gap:space.md,borderRadius:radius.lg,padding:space.md,borderWidth:1},
 courseIcon:{width:38,height:38,borderRadius:12,alignItems:'center',justifyContent:'center'},
 grid:{flexWrap:'wrap',gap:space.sm},
 locked:{borderRadius:radius.lg,padding:space.xl,alignItems:'center',gap:space.md},
 tool:{flexBasis:'31%',flexGrow:1,borderRadius:radius.md,borderWidth:1,paddingVertical:space.md,paddingHorizontal:space.xs,alignItems:'center',gap:6,minHeight:84},
});
