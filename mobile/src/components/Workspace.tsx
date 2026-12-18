import React, { useCallback, useEffect, useState } from 'react';
import {ActivityIndicator,AppState,KeyboardAvoidingView,Platform,Pressable,ScrollView,StyleSheet,useColorScheme,View,Image,type ImageSourcePropType} from 'react-native';
import {Text} from '../ui/Text';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { ApiError, hasSession, logout, profile, request } from '../api';
import { Locale, strings } from '../i18n';
import { router, useLocalSearchParams } from 'expo-router';
import { ChatScreen } from './ChatScreen';
import { StudioScreen, type StudioTab } from './StudioScreen';
import {ModuleTool,type ToolScreenId} from './ModuleTools';
import {ModuleScreen,type ScreenId} from './ModuleScreens';
import {presetPrompts} from '../modules';
import { StudioHub } from './StudioHub';
import { LiveScreen } from './LiveScreen';
import { ExploreScreen } from './ExploreScreen';
import { MyWork, type WorkSection } from './MyWork';
import { effectiveInterests, type Interest, type ModuleDef } from '../modules';
import { ContactDetail } from './ContactDetail';
import { FitnessScreen } from './FitnessScreen';
import {readPreferences,updatePreferences,type Purpose} from '../preferences';
import {fonts,palettes} from '../design';
import {Onboarding} from './Onboarding';
import {ThemeProvider} from '../ui/theme';
import {Icon,IconButton,Row,tap,type IconName} from '../ui/kit';
import {HomeScreen} from './HomeScreen';
import {StudentScreen} from './StudentScreen';
import {ProfileScreen} from './ProfileScreen';
import {GlobalSearch} from './GlobalSearch';
import {OfflineSync} from './OfflineSync';
const logoMark=require('../../assets/logo-mark.png') as ImageSourcePropType;

type Tab = 'home' | 'studio' | 'explore' | 'work' | 'profile';
const tabs:Tab[]=['home','studio','explore','work','profile'];
// Old links (push payloads, saved routes) used the previous tab names.
const legacyTabs:Record<string,Tab>={fika:'studio',create:'studio',you:'profile'};
const tabIcons:Record<Tab,[IconName,IconName]>={home:['home-outline','home'],studio:['sparkles-outline','sparkles'],explore:['compass-outline','compass'],work:['folder-open-outline','folder-open'],profile:['person-outline','person']};
const tabLabels:Record<Locale,Record<Tab,string>>={fa:{home:'خانه',studio:'استودیو',explore:'کاوش',work:'کارهای من',profile:'پروفایل'},en:{home:'Home',studio:'AI Studio',explore:'Explore',work:'My Work',profile:'Profile'},tr:{home:'Ana sayfa',studio:'Stüdyo',explore:'Keşfet',work:'Çalışmalarım',profile:'Profil'}};
type StudioView={kind:'hub'}|{kind:'chat'}|{kind:'live'}|{kind:'tool';id:ToolScreenId}|{kind:'screen';id:ScreenId}|{kind:'media';tab:StudioTab};
type ChatIntent={prompt?:string;conversation?:string;voice?:boolean;nonce:number};
type Account = {name:string; plan:string; displayCredits:number};
export default function App() {
  const [locale,setLocale] = useState<Locale>('fa');
  const [mode,setMode] = useState<'dark'|'light'|'system'>('system');
  const [introSeen,setIntroSeen]=useState(true);const [purpose,setPurpose]=useState<Purpose|undefined>();const [savedInterests,setSavedInterests]=useState<Interest[]|undefined>();const [studio,setStudio]=useState<StudioView>({kind:'hub'});const [workSection,setWorkSection]=useState<WorkSection>('chats');const [prefsReady,setPrefsReady]=useState(false);const [chat,setChat]=useState<ChatIntent>({nonce:0});
  const loadPrefs=useCallback(()=>readPreferences().then(p=>{setLocale(p.locale);setMode(p.mode);setIntroSeen(p.introSeen);setPurpose(p.purpose);setSavedInterests(p.interests);}).catch(()=>{}).finally(()=>setPrefsReady(true)),[]);
  useEffect(()=>{void loadPrefs();},[loadPrefs]);
  const system = useColorScheme(); const dark = mode === 'dark' || (mode === 'system' && system !== 'light');
  const c = dark ? palettes.dark : palettes.light;
  const t = strings[locale]; const rtl = locale === 'fa';
  const [signed,setSigned] = useState(false); const [ready,setReady] = useState(false);
  const params = useLocalSearchParams<{tab?:string;courseId?:string}>();
  const rawTab=params.tab||'';const tab:Tab = (tabs as string[]).includes(rawTab) ? rawTab as Tab : legacyTabs[rawTab] ?? 'home';
  const interests=effectiveInterests(savedInterests,purpose);
  const setTab = (value:Tab) => router.setParams({tab:value});
  const [account,setAccount] = useState<Account|null>(null);const [selectedContact,setSelectedContact]=useState<string|null>(null);
  const [busy,setBusy] = useState(false); const [error,setError] = useState(''); const [revision,setRevision] = useState(0);const [accountType,setAccountType]=useState('PERSONAL');const [showFitness,setShowFitness]=useState(false);const [showStudent,setShowStudent]=useState(false);
  useEffect(()=>{
    const subscription=AppState.addEventListener('change',state=>{
      if(state==='active')setRevision(v=>v+1);
      else setAccount(null);
    });
    return()=>subscription.remove();
  },[]);
  const handleError = useCallback((err:unknown)=>{
    if(err instanceof ApiError&&err.status===401){setSigned(false);setAccount(null);setShowFitness(false);setShowStudent(false);setSelectedContact(null);setAccountType('PERSONAL');}
    setError(err instanceof ApiError?err.message:t.error);
  },[t.error]);
  useEffect(() => { hasSession().then(setSigned).catch(() => setError(t.error)).finally(() => setReady(true)); }, [t.error]);
  useEffect(() => {
    if (!signed || (tab !== 'home' && tab !== 'profile')) return;
    let active = true;
    // Clear the previous authorized response before fetching a new account/locale/tab.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setBusy(true); setError(''); setAccount(null);
    request('/api/user/profile',locale).then(data => {
      if (!active || AppState.currentState !== 'active') return;
      const dataProfile=profile.parse(data).user;setAccount(dataProfile);setAccountType(dataProfile.accountType||'PERSONAL');
    }).catch(err => {
      if (!active) return;
      if (err instanceof ApiError && err.status === 401) { setSigned(false); setAccount(null); setError(t.expired); }
      else setError(err instanceof ApiError ? err.message : t.error);
    }).finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [signed,tab,locale,revision,t.error,t.expired,showFitness,showStudent,accountType]);
  const button = (label:string,action:()=>void,selected=false) => <Pressable accessibilityRole="button" accessibilityState={{disabled:busy,selected}} disabled={busy} onPress={action} style={[s.button,{backgroundColor:selected?'#FF6B00':c.surface,borderColor:c.border}]}><Text style={{color:selected?'#171719':c.text,fontWeight:'600'}}>{label}</Text></Pressable>;
  async function leave() {
    setBusy(true); setError('');
    try { const result=await logout(locale); setSigned(false); setAccount(null);setAccountType('PERSONAL');setShowFitness(false);setShowStudent(false);setSelectedContact(null);if(!result.revoked||result.localCleared===false)setError(t.error); }
    catch { setError(t.error); } finally { setBusy(false); }
  }
  const openChat=(intent:Omit<ChatIntent,'nonce'>)=>{setChat(v=>({...intent,nonce:v.nonce+1}));setStudio({kind:'chat'});setTab('studio');};
  const openMedia=(media:StudioTab)=>{setStudio({kind:'media',tab:media});setTab('studio');};
  const openWork=(target:'business'|'student'|'fitness')=>{setSelectedContact(null);setShowFitness(target==='fitness');setShowStudent(target==='student');if(target==='business')setWorkSection('business');setTab('work');};
  const openModule=(def:ModuleDef)=>{switch(def.native){
   case 'chat':openChat({});break;case 'live':setStudio({kind:'live'});setTab('studio');break;case 'voiceChat':openChat({voice:true});break;
   case 'studio:image':openMedia('image');break;case 'studio:video':openMedia('video');break;case 'studio:music':openMedia('music');break;case 'studio:voice':openMedia('voice');break;
   case 'business':case 'student':case 'fitness':openWork(def.native);break;
   case 'profile':setTab('profile');break;
   case 'preset':openChat({prompt:presetPrompts[def.id]?.[locale]});break;
   default:if(def.native?.startsWith('screen:')){setStudio({kind:'screen',id:def.native.slice(7) as ScreenId});setTab('studio');}else if(def.native?.startsWith('tool:')){setStudio({kind:'tool',id:def.native.slice(5) as ToolScreenId});setTab('studio');}break;}};
  const changeInterests=(next:Interest[])=>{setSavedInterests(next);void updatePreferences({interests:next}).catch(handleError);};
  const changeLocale=(l:Locale)=>{setLocale(l);void updatePreferences({locale:l}).catch(handleError);if(signed)void request('/api/user/profile',l,{method:'PATCH',body:JSON.stringify({language:l})}).catch(handleError);};
  return <ThemeProvider value={{c,dark,locale,rtl}}><SafeAreaProvider><SafeAreaView style={[s.root,{backgroundColor:c.bg}]}>
    <StatusBar style={dark?'light':'dark'} />
    <KeyboardAvoidingView style={s.root} behavior={Platform.OS==='ios'?'padding':undefined}>
      {signed&&!(tab==='studio'&&studio.kind==='chat')?<View style={[s.header,{flexDirection:rtl?'row-reverse':'row'}]}><View accessible accessibilityRole="header" accessibilityLabel="AIFekr" style={s.brandRow}><Image source={logoMark} style={s.logo} accessibilityIgnoresInvertColors/><Text style={[s.brand,{color:c.text}]}>AI<Text style={{color:c.accent}}>Fekr</Text></Text></View></View>:null}
      
      {error&&signed ? <View style={s.notice}><Text accessibilityRole="alert" style={{color:dark?'#FFB89C':'#9C2700'}}>{error}</Text>{signed && button(t.retry,()=>setRevision(v=>v+1))}</View>:null}
      {!ready || !prefsReady || (busy&&signed) ? <ActivityIndicator accessibilityLabel={t.loading} color="#FF6B00" style={{margin:16}}/>:null}
      {ready && prefsReady && !signed ? <Onboarding locale={locale} onLocale={changeLocale} introSeen={introSeen} onSignedIn={()=>{setError('');setSigned(true);setTab('home');void loadPrefs();}}/>:ready && signed ? <View style={s.root}>
        {tab==='work'&&showStudent?<StudentScreen initialCourseId={params.courseId} locale={locale} palette={c} onError={handleError} onClose={()=>{setShowStudent(false);setTab('home');}}/>:tab==='work'&&(showFitness||accountType==='FITNESS')?<FitnessScreen locale={locale} color={c.text} surface={c.surface} onError={handleError} onClose={()=>{setShowFitness(false);setTab('home');}}/>:tab==='work'&&selectedContact?<ContactDetail id={selectedContact} locale={locale} onError={handleError} onClose={()=>{setSelectedContact(null);setRevision(v=>v+1);}} workspaceRevision={revision}/>:
        tab==='studio'&&studio.kind==='chat'?<View style={s.root}><Row style={s.back}><IconButton icon="chevron-back" mirror label={tabLabels[locale].studio} onPress={()=>setStudio({kind:'hub'})}/></Row><ChatScreen key={chat.nonce} locale={locale} onError={handleError} initialPrompt={chat.prompt} initialConversation={chat.conversation} openVoice={chat.voice}/></View>:
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.content}>
          {tab==='studio'&&studio.kind==='media'?<><Row><IconButton icon="chevron-back" mirror label={tabLabels[locale].studio} onPress={()=>setStudio({kind:'hub'})}/></Row><StudioScreen key={studio.tab} initialTab={studio.tab} locale={locale} color={c.text} surface={c.surface} onError={handleError}/></>:null}
          {tab==='studio'&&studio.kind==='live'?<><Row><IconButton icon="chevron-back" mirror label={tabLabels[locale].studio} onPress={()=>setStudio({kind:'hub'})}/></Row><LiveScreen locale={locale} onError={handleError}/></>:null}
          {tab==='studio'&&studio.kind==='tool'?<><Row><IconButton icon="chevron-back" mirror label={tabLabels[locale].studio} onPress={()=>setStudio({kind:'hub'})}/></Row><ModuleTool key={studio.id} id={studio.id} locale={locale} onError={handleError}/></>:null}
          {tab==='studio'&&studio.kind==='screen'?<><Row><IconButton icon="chevron-back" mirror label={tabLabels[locale].studio} onPress={()=>setStudio({kind:'hub'})}/></Row><ModuleScreen key={studio.id} id={studio.id} locale={locale}/></>:null}
          {tab==='studio'&&studio.kind==='hub'?<StudioHub locale={locale} onOpen={openModule} onError={handleError}/>:null}
          {tab==='explore'?<ExploreScreen locale={locale} selected={interests} onInterests={changeInterests} onOpen={openModule} onError={handleError}/>:null}
          {tab==='work'?<MyWork locale={locale} section={workSection} onSection={setWorkSection} onOpenChat={id=>openChat({conversation:id})} onOpenCreation={openMedia} onContact={id=>setSelectedContact(id)} onError={handleError} workspaceRevision={revision} onWorkspaceChange={()=>{setAccount(null);setRevision(v=>v+1);}}/>:null}
          {tab==='home'?<HomeScreen locale={locale} account={account} purpose={purpose} interests={interests} fitnessOnly={accountType==='FITNESS'} onAsk={prompt=>openChat(prompt?{prompt}:{voice:true})} onOpenChat={id=>openChat({conversation:id})} onModule={openModule} onExplore={()=>setTab('explore')} onError={handleError} onOpen={target=>{if(target==='fika')openChat({});else if(target==='create')openMedia('image');else if(target==='you')setTab('profile');else openWork(target==='work'?'business':target);}}/>:null}{tab==='home'&&accountType!=='FITNESS'?<GlobalSearch key={locale+revision} locale={locale} onError={handleError} onContact={id=>{setSelectedContact(id);setShowStudent(false);setShowFitness(false);setTab('work');}}/>:null}
          {tab==='profile'?<ProfileScreen locale={locale} account={account} mode={mode} onMode={m=>{setMode(m);void updatePreferences({mode:m}).catch(handleError);}} onLocale={changeLocale} onLogout={()=>void leave()} onCourse={id=>{setShowStudent(true);setShowFitness(false);router.setParams({tab:'work',courseId:id});}} onError={handleError}/>:null}
        </ScrollView>}
        <View accessibilityRole="tablist" style={[s.nav,{backgroundColor:c.surface,borderColor:c.border,flexDirection:rtl?'row-reverse':'row'}]}>{tabs.map(item=><Pressable key={item} accessibilityRole="tab" accessibilityLabel={tabLabels[locale][item]} accessibilityState={{selected:tab===item}} onPress={()=>{tap();if(item==='studio'&&tab==='studio')setStudio({kind:'hub'});setTab(item);}} style={s.tab}><Icon name={tabIcons[item][tab===item?1:0]} size={24} color={tab===item?c.accent:c.faint}/><Text style={{color:tab===item?c.accent:c.faint,fontSize:11,fontFamily:fonts.medium,marginTop:2}} numberOfLines={1}>{tabLabels[locale][item]}</Text></Pressable>)}</View>
      <OfflineSync locale={locale}/></View>:null}
    </KeyboardAvoidingView>
  </SafeAreaView></SafeAreaProvider></ThemeProvider>;
}
const s = StyleSheet.create({root:{flex:1},header:{paddingHorizontal:24,paddingTop:12,paddingBottom:4,alignItems:'center',justifyContent:'space-between'},brand:{fontSize:22,lineHeight:30,fontFamily:fonts.bold},brandRow:{flexDirection:'row',alignItems:'center',gap:6},logo:{width:34,height:34},languages:{flexDirection:'row',paddingHorizontal:16,gap:8},content:{padding:24,gap:16},title:{fontSize:30,fontWeight:'700',marginBottom:8},subtitle:{fontSize:20,fontWeight:'600'},caption:{fontSize:15,lineHeight:24},input:{minHeight:52,borderWidth:1,borderRadius:16,padding:16},button:{minHeight:48,borderWidth:1,borderRadius:16,paddingHorizontal:16,paddingVertical:12,alignItems:'center',justifyContent:'center'},card:{borderWidth:1,borderRadius:24,padding:24,gap:12,marginBottom:12},balance:{fontSize:42,fontWeight:'700'},notice:{padding:16,gap:8},nav:{borderTopWidth:1,paddingVertical:6,paddingHorizontal:8},tab:{flex:1,minHeight:52,alignItems:'center',justifyContent:'center'},back:{paddingHorizontal:8}});
