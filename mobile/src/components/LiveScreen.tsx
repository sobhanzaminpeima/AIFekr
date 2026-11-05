import {useCallback,useEffect,useRef,useState} from 'react';
import {ActivityIndicator,AppState,Pressable,ScrollView,StyleSheet,View} from 'react-native';
import {LinearGradient} from 'expo-linear-gradient';
import {RecordingPresets,createAudioPlayer,requestRecordingPermissionsAsync,setAudioModeAsync,useAudioRecorder,useAudioRecorderState,type AudioPlayer} from 'expo-audio';
import {File,Paths} from 'expo-file-system';
import {ApiError,authorizedFetch,request} from '../api';
import type {Locale} from '../i18n';
import {radius,space} from '../design';
import {AppText,Banner,Button,Card,Icon,IconButton,Row,tap} from '../ui/kit';
import {FikaAvatar} from '../ui/brand';
import {numberFormat,useTheme} from '../ui/theme';
import {SilenceDetector,appendHistory,bootstrapSchema,conversationsSchema,errorSchema,linesSchema,liveErrorMessage,nextPhase,stopsConversation,turnSchema,type Line,type LiveBootstrap,type LiveEvent,type Phase} from '../live';

const copy={
 fa:{title:'آی‌فکر لایو',sub:'گفت‌وگوی صوتی با فیکا؛ حرف بزن، گوش بده، وسط حرفش بپر.',start:(n:string)=>`شروع گفت‌وگو · حدود ${n} اعتبار هر نوبت`,consent:'صدایت برای تبدیل به متن و پاسخ به سرویس‌های هوش مصنوعی آی‌فکر فرستاده می‌شود. هزینهٔ هر نوبت پس از پاسخ کم می‌شود و اگر پاسخ خوانده نشود برمی‌گردد.',listening:'گوش می‌دهم…',thinking:'در حال فکر کردن…',speaking:'فیکا حرف می‌زند',idle:'برای حرف زدن لمس کن',done:'تمام شد، بفرست',interrupt:'وسط حرفش بپر',end:'پایان گفت‌وگو',balance:'موجودی',lastTurn:'این نوبت',credits:'اعتبار',voice:'صدا',history:'گفت‌وگوهای قبلی',newChat:'گفت‌وگوی تازه',unavailable:'آی‌فکر لایو فعلاً روی این حساب در دسترس نیست.',handsFree:'خودکار بعد از پاسخ گوش بده',realtime:'حالت زندهٔ پیوسته فعلاً فقط در نسخهٔ وب است.',retry:'تلاش دوباره',you:'تو',fika:'فیکا',back:'بازگشت'},
 en:{title:'AIFekr Live',sub:'A spoken conversation with FIKA: talk, listen, cut in.',start:(n:string)=>`Start talking · about ${n} credits per turn`,consent:"Your voice is sent to AIFekr's AI services to transcribe and answer it. Each turn is charged after the answer and refunded if it can't be spoken.",listening:'Listening…',thinking:'Thinking…',speaking:'FIKA is speaking',idle:'Tap to talk',done:"Done, send it",interrupt:'Cut in',end:'End conversation',balance:'Balance',lastTurn:'This turn',credits:'credits',voice:'Voice',history:'Earlier conversations',newChat:'New conversation',unavailable:'AIFekr Live is not available on this account right now.',handsFree:'Listen again after each answer',realtime:'Continuous live mode is web-only for now.',retry:'Retry',you:'You',fika:'FIKA',back:'Back'},
 tr:{title:'AIFekr Live',sub:'FIKA ile sesli sohbet: konuş, dinle, araya gir.',start:(n:string)=>`Konuşmaya başla · tur başına yaklaşık ${n} kredi`,consent:'Sesin metne çevrilmek ve yanıtlanmak için AIFekr yapay zekâ hizmetlerine gönderilir. Her tur yanıttan sonra ücretlendirilir, seslendirilemezse iade edilir.',listening:'Dinliyorum…',thinking:'Düşünüyor…',speaking:'FIKA konuşuyor',idle:'Konuşmak için dokun',done:'Bitti, gönder',interrupt:'Araya gir',end:'Sohbeti bitir',balance:'Bakiye',lastTurn:'Bu tur',credits:'kredi',voice:'Ses',history:'Önceki sohbetler',newChat:'Yeni sohbet',unavailable:'AIFekr Live şu anda bu hesapta kullanılamıyor.',handsFree:'Her yanıttan sonra yeniden dinle',realtime:'Sürekli canlı mod şimdilik yalnızca web’de.',retry:'Tekrar dene',you:'Sen',fika:'FIKA',back:'Geri'},
} as const;

const TURN_TIMEOUT=100000;

export function LiveScreen({locale,onError}:{locale:Locale;onError:(err:unknown)=>void}){
 const {c,rtl}=useTheme();const t=copy[locale];
 const recorder=useAudioRecorder({...RecordingPresets.HIGH_QUALITY,isMeteringEnabled:true});const rec=useAudioRecorderState(recorder,120);
 const [boot,setBoot]=useState<LiveBootstrap|null>(null),[loadFailed,setLoadFailed]=useState(false),[reload,setReload]=useState(0);
 const [voiceId,setVoiceId]=useState<string>(''),[phase,setPhase]=useState<Phase>('idle'),[lines,setLines]=useState<Line[]>([]),[conversationId,setConversationId]=useState<string|null>(null);
 const [error,setError]=useState(''),[lastCost,setLastCost]=useState<number|null>(null),[balance,setBalance]=useState<number|null>(null),[handsFree,setHandsFree]=useState(true),[started,setStarted]=useState(false);
 const [past,setPast]=useState<{id:string;title?:string|null;updatedAt:string}[]>([]);
 const phaseRef=useRef<Phase>('idle'),generation=useRef(0),detector=useRef<SilenceDetector|null>(null),player=useRef<AudioPlayer|null>(null),files=useRef<File[]>([]),abort=useRef<AbortController|null>(null),mounted=useRef(true);
 const linesRef=useRef<Line[]>([]),convRef=useRef<string|null>(null),handsRef=useRef(true);
 // Callbacks run long after render (playback end, metering), so they read the latest values from refs.
 useEffect(()=>{linesRef.current=lines;convRef.current=conversationId;handsRef.current=handsFree;},[lines,conversationId,handsFree]);

 const go=useCallback((event:LiveEvent)=>{const next=nextPhase(phaseRef.current,event);phaseRef.current=next;if(mounted.current)setPhase(next);return next;},[]);

 useEffect(()=>{let active=true;
  request('/api/live',locale).then(raw=>{if(!active)return;const data=bootstrapSchema.parse(raw);setBoot(data);setBalance(data.credits);setVoiceId(v=>v&&data.voices.some(x=>x.id===v)?v:data.voices[0]?.id??'');}).catch(err=>{if(!active)return;setLoadFailed(true);if(err instanceof ApiError&&err.status===401)onError(err);});
  request('/api/live/conversations',locale).then(raw=>{if(active)setPast(conversationsSchema.parse(raw).conversations.slice(0,10));}).catch(()=>{});
  return()=>{active=false;};},[locale,onError,reload]);

 const clearAudio=useCallback(()=>{try{player.current?.pause();player.current?.remove();}catch{/* already released */}player.current=null;for(const f of files.current){try{if(f.exists)f.delete();}catch{/* cache file already gone */}}files.current=[];},[]);
 const stopRecorder=useCallback(async()=>{try{if(recorder.isRecording)await recorder.stop();}catch{/* not recording */}const uri=recorder.uri;return uri;},[recorder]);
 const discardRecording=(uri:string|null)=>{if(!uri)return;try{const f=new File(uri);if(f.exists)f.delete();}catch{/* ignore */}};

 /** Hangs up: stops mic, playback and any request in flight. A turn already received by the server may still be charged. */
 const end=useCallback(async()=>{generation.current++;abort.current?.abort();abort.current=null;detector.current=null;discardRecording(await stopRecorder());clearAudio();go({type:'end'});await setAudioModeAsync({allowsRecording:false}).catch(()=>{});},[stopRecorder,clearAudio,go]);

 const fail=useCallback(async(code:string)=>{if(!mounted.current)return;setError(liveErrorMessage(code,locale));if(stopsConversation(code)){await end();return;}go({type:'fail'});},[locale,end,go]);

 const listen=useCallback(async()=>{
  const gen=generation.current;setError('');
  const permission=await requestRecordingPermissionsAsync().catch(()=>({granted:false}));
  if(!permission.granted){await fail('denied');return;}
  if(gen!==generation.current)return;
  try{
   clearAudio();
   await setAudioModeAsync({allowsRecording:true,playsInSilentMode:true,interruptionMode:'doNotMix',shouldPlayInBackground:false,allowsBackgroundRecording:false});
   await recorder.prepareToRecordAsync();recorder.record({forDuration:60});
   detector.current=new SilenceDetector();
   if(phaseRef.current==='speaking')go({type:'interrupt'});else go({type:'listen'});
  }catch{await fail('fallback');}
 },[recorder,clearAudio,fail,go]);

 const play=useCallback(async(parts:string[],gen:number)=>{
  for(let i=0;i<parts.length;i++){
   if(gen!==generation.current||phaseRef.current!=='speaking')return false;
   const file=new File(Paths.cache,`live-${Date.now().toString(36)}-${i}.mp3`);file.write(parts[i],{encoding:'base64'});files.current.push(file);
   // Resolves true when the part finished, false when the user interrupted or hung up.
   // The cap keeps a player that never reports its end from freezing the conversation.
   const finished=await new Promise<boolean>(resolve=>{
    const p=createAudioPlayer(file.uri);player.current=p;let settled=false;
    const finish=(ok:boolean)=>{if(settled)return;settled=true;clearInterval(watchdog);clearTimeout(cap);sub.remove();resolve(ok);};
    const sub=p.addListener('playbackStatusUpdate',status=>{if(status.didJustFinish)finish(true);});
    const watchdog=setInterval(()=>{if(gen!==generation.current||phaseRef.current!=='speaking')finish(false);},200);
    const cap=setTimeout(()=>finish(true),90000);
    p.play();
   });
   try{player.current?.remove();}catch{/* released */}player.current=null;
   if(!finished)return false;
  }
  return true;
 },[]);

 const send=useCallback(async()=>{
  if(phaseRef.current!=='listening')return;
  const gen=generation.current;detector.current=null;go({type:'stopListening'});
  const uri=await stopRecorder();await setAudioModeAsync({allowsRecording:false,playsInSilentMode:true,interruptionMode:'doNotMix'}).catch(()=>{});
  if(!uri||gen!==generation.current){discardRecording(uri);return;}
  const form=new FormData();
  form.append('audio',{uri,name:'live-turn.m4a',type:'audio/mp4'} as unknown as Blob);
  form.append('voiceId',voiceId);form.append('history',JSON.stringify(linesRef.current.slice(-12)));
  if(convRef.current)form.append('conversationId',convRef.current);
  const controller=new AbortController();abort.current=controller;const timer=setTimeout(()=>controller.abort(),TURN_TIMEOUT);
  let response:Response;
  try{response=await authorizedFetch('/api/live/turn',locale,{method:'POST',body:form,signal:controller.signal});}
  catch(err){clearTimeout(timer);discardRecording(uri);if(gen!==generation.current)return;if(err instanceof ApiError&&err.status===401){onError(err);await end();return;}await fail('network');return;}
  finally{clearTimeout(timer);if(abort.current===controller)abort.current=null;}
  discardRecording(uri);
  const data:unknown=await response.json().catch(()=>null);
  if(gen!==generation.current)return;
  if(!response.ok){const parsed=errorSchema.safeParse(data);if(response.status===401){onError(new ApiError(401,'Session expired'));await end();return;}
   if(parsed.success&&parsed.data.transcript)setLines(l=>[...l,{role:'user',content:parsed.data.transcript!}]);
   if(parsed.success&&typeof parsed.data.available==='number')setBalance(parsed.data.available);
   await fail(parsed.success?parsed.data.error:'fallback');
   if(handsRef.current&&parsed.success&&['NO_SPEECH','EMPTY_TURN','INVALID_AUDIO','TRANSCRIPTION_FAILED'].includes(parsed.data.error)&&gen===generation.current)await listen();
   return;}
  const turn=turnSchema.safeParse(data);if(!turn.success){await fail('fallback');return;}
  setConversationId(turn.data.conversationId);setLines(l=>appendHistory(l,turn.data.transcript,turn.data.reply,200));setLastCost(turn.data.credits);setBalance(turn.data.balance);
  go({type:'answer'});
  let completed=false;
  try{completed=await play(turn.data.audio,gen);}catch{completed=false;}
  clearAudio();
  if(gen!==generation.current||!completed)return;
  if(handsRef.current){await listen();}else go({type:'end'});
 },[voiceId,locale,stopRecorder,go,fail,end,onError,play,clearAudio,listen]);

 // End-of-speech detection drives the hands-free loop.
 useEffect(()=>{if(phase!=='listening'||!detector.current)return;const verdict=detector.current.feed(rec.metering,Date.now());
  if(verdict==='done')void send();
  else if(verdict==='noSpeech'){void (async()=>{discardRecording(await stopRecorder());detector.current=null;go({type:'end'});await setAudioModeAsync({allowsRecording:false}).catch(()=>{});setError(liveErrorMessage('NO_SPEECH',locale));})();}
 },[rec.metering,rec.durationMillis,phase,send,stopRecorder,go,locale]);

 // Leaving the app, an incoming call or unmounting ends the conversation: no background mic.
 useEffect(()=>{mounted.current=true;const sub=AppState.addEventListener('change',s=>{if(s!=='active')void end();});return()=>{mounted.current=false;sub.remove();void end();};},[end]);

 async function openPast(id:string){await end();try{const data=linesSchema.parse(await request(`/api/live/conversations/${encodeURIComponent(id)}`,locale));setConversationId(data.id);setLines(data.messages.filter((m):m is Line=>m.role==='user'||m.role==='assistant'));setStarted(true);}catch(err){onError(err);}}
 async function fresh(){await end();setConversationId(null);setLines([]);setLastCost(null);}

 const micPress=()=>{tap();if(phase==='idle'){setStarted(true);void listen();}else if(phase==='listening')void send();else if(phase==='speaking')void listen();};
 const status={idle:t.idle,listening:t.listening,thinking:t.thinking,speaking:t.speaking}[phase];
 const level=phase==='listening'?Math.max(0,Math.min(1,((rec.metering??-60)+60)/60)):phase==='speaking'?.6:0;

 if(loadFailed)return <Banner text={liveErrorMessage('fallback',locale)} action={{label:t.retry,onPress:()=>{setLoadFailed(false);setReload(v=>v+1);}}}/>;
 if(!boot)return <ActivityIndicator color={c.accent} style={{margin:space.xl}}/>;
 if(!boot.enabled)return <Card><Row gap={space.md}><FikaAvatar size={44} mood="thinking"/><AppText style={{flex:1}}>{t.unavailable}</AppText></Row></Card>;

 return <View style={{gap:space.lg}}>
  <View style={{gap:space.xs}}><AppText variant="display" weight="bold" accessibilityRole="header">{t.title}</AppText><AppText tone="muted">{t.sub}</AppText></View>
  {boot.voices.length>1?<Row gap={space.sm}><AppText variant="caption" tone="muted">{t.voice}</AppText>{boot.voices.map(v=><Pressable key={v.id} accessibilityRole="radio" accessibilityState={{checked:v.id===voiceId,disabled:phase!=='idle'}} disabled={phase!=='idle'} onPress={()=>{tap();setVoiceId(v.id);}} style={[s.pill,{backgroundColor:v.id===voiceId?c.accent:c.raised,opacity:phase!=='idle'?.6:1}]}><AppText variant="caption" weight="medium" style={{color:v.id===voiceId?c.onAccent:c.text}}>{v.name}</AppText></Pressable>)}</Row>:null}

  <View style={s.stage}>
   <LinearGradient pointerEvents="none" colors={[`rgba(255,107,0,${.18+level*.45})`,'rgba(255,107,0,0)']} style={[s.halo,{transform:[{scale:1+level*.35}]}]}/>
   <FikaAvatar size={112} mood={phase==='thinking'?'thinking':phase==='speaking'?'smile':'neutral'}/>
   <View accessibilityLiveRegion="polite"><AppText weight="bold" align="center">{status}</AppText></View>
   {phase==='thinking'?<ActivityIndicator color={c.accent}/>:null}
   {started||phase!=='idle'?<Pressable accessibilityRole="button" accessibilityLabel={phase==='listening'?t.done:phase==='speaking'?t.interrupt:t.idle} disabled={phase==='thinking'} onPress={micPress} style={({pressed})=>[s.mic,{backgroundColor:c.accent,opacity:phase==='thinking'?.5:pressed?.85:1}]}>
    <Icon name={phase==='listening'?'arrow-up':phase==='speaking'?'hand-left':'mic'} size={34} color={c.onAccent}/>
   </Pressable>:<Button label={t.start(numberFormat(locale,boot.typicalTurn))} icon="mic" onPress={micPress}/>}
   {phase==='listening'?<AppText variant="caption" tone="muted">{t.done}</AppText>:phase==='speaking'?<AppText variant="caption" tone="muted">{t.interrupt}</AppText>:null}
   {phase!=='idle'?<Button label={t.end} variant="ghost" icon="close" onPress={()=>void end()}/>:null}
  </View>

  {!started?<AppText variant="caption" tone="muted" align="center">{t.consent}</AppText>:null}
  {error?<Banner text={error}/>:null}
  <Row justify="space-between">
   <AppText variant="caption" tone="muted">{t.balance}: {balance===null?'…':numberFormat(locale,balance)} {t.credits}</AppText>
   {lastCost!==null?<AppText variant="caption" tone="muted">{t.lastTurn}: {numberFormat(locale,lastCost)} {t.credits}</AppText>:null}
  </Row>
  <Pressable accessibilityRole="switch" accessibilityState={{checked:handsFree}} onPress={()=>{tap();setHandsFree(v=>!v);}} style={s.toggleRow}>
   <Row gap={space.sm}><Icon name={handsFree?'checkbox':'square-outline'} size={20} color={c.accent}/><AppText variant="caption">{t.handsFree}</AppText></Row>
  </Pressable>
  {boot.realtime?.enabled?<AppText variant="tiny" tone="faint">{t.realtime}</AppText>:null}

  {lines.length?<ScrollView style={{maxHeight:360}} contentContainerStyle={{gap:space.sm}}>{lines.map((line,i)=><View key={i} style={[s.bubble,{alignSelf:(line.role==='user')!==rtl?'flex-end':'flex-start',backgroundColor:line.role==='user'?c.soft:c.surface}]}>
   <AppText variant="tiny" tone="faint">{line.role==='user'?t.you:t.fika}</AppText><AppText selectable>{line.content}</AppText>
  </View>)}</ScrollView>:null}

  <Row justify="space-between"><AppText variant="caption" weight="bold" tone="muted">{t.history}</AppText>{lines.length?<IconButton icon="add" label={t.newChat} onPress={()=>void fresh()}/>:null}</Row>
  {past.map(p=><Card key={p.id} onPress={()=>void openPast(p.id)} accessibilityLabel={p.title||t.title} highlight={p.id===conversationId}><Row gap={space.md}><Icon name="radio-outline" size={18} color={c.accent}/><AppText numberOfLines={1} style={{flex:1}}>{p.title||t.title}</AppText><AppText variant="tiny" tone="faint">{new Date(p.updatedAt).toLocaleDateString(locale==='fa'?'fa-IR':locale)}</AppText></Row></Card>)}
 </View>;
}

const s=StyleSheet.create({
 stage:{alignItems:'center',justifyContent:'center',paddingVertical:space.xl,gap:space.md},
 halo:{position:'absolute',top:0,width:240,height:240,borderRadius:120},
 mic:{width:88,height:88,borderRadius:44,alignItems:'center',justifyContent:'center'},
 pill:{borderRadius:radius.pill,paddingHorizontal:space.md,paddingVertical:space.sm,minHeight:40,justifyContent:'center'},
 bubble:{maxWidth:'86%',borderRadius:radius.md,padding:space.md,gap:2},
 toggleRow:{minHeight:44,justifyContent:'center'},
});
