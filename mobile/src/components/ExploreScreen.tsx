import {useMemo,useState} from 'react';
import {Linking,Pressable,StyleSheet,View} from 'react-native';
import type {Locale} from '../i18n';
import {fonts,radius,space,type} from '../design';
import {AppText,Field,Icon,Row,tap} from '../ui/kit';
import {SectionTabs} from '../ui/forms';
import {useTheme} from '../ui/theme';
import {categories,interests,modules,rankForInterests,searchModules,webUrl,type Category,type Interest,type ModuleDef} from '../modules';

const copy={
 fa:{title:'کاوش',sub:'همهٔ ابزارهای آی‌فکر در یک جا',search:'جستجوی ابزار…',all:'همه',web:'نسخهٔ وب',webHint:'در مرورگر باز می‌شود؛ نسخهٔ موبایل در دست ساخت است',none:'ابزاری با این نام پیدا نشد.',personalize:'علاقه‌مندی‌هایت',personalizeSub:'ترتیب پیشنهادها را شخصی می‌کند؛ هیچ ابزاری پنهان نمی‌شود.',skip:'فعلاً نه',
  cat:{studio:'استودیوی هوش مصنوعی',business:'کسب‌وکار',marketing:'بازاریابی',specialized:'تخصصی',assistants:'دستیارها',account:'حساب'},
  interest:{general:'هوش مصنوعی عمومی',content:'تولید محتوا',business:'کسب‌وکار',student:'دانشجو',realestate:'املاک',fitness:'تناسب اندام',other:'سایر'}},
 en:{title:'Explore',sub:'Every AIFekr tool in one place',search:'Search tools…',all:'All',web:'Web',webHint:'Opens in your browser; the mobile version is in progress',none:'No tool matches that search.',personalize:'Your interests',personalizeSub:'Reorders suggestions for you; nothing is hidden.',skip:'Not now',
  cat:{studio:'AI Studio',business:'Business',marketing:'Marketing',specialized:'Specialized',assistants:'Assistants',account:'Account'},
  interest:{general:'General AI',content:'Content creation',business:'Business',student:'Student',realestate:'Real estate',fitness:'Fitness',other:'Other'}},
 tr:{title:'Keşfet',sub:'Tüm AIFekr araçları tek yerde',search:'Araç ara…',all:'Tümü',web:'Web',webHint:'Tarayıcıda açılır; mobil sürüm hazırlanıyor',none:'Bu aramaya uyan araç yok.',personalize:'İlgi alanların',personalizeSub:'Önerileri sana göre sıralar; hiçbir şey gizlenmez.',skip:'Şimdi değil',
  cat:{studio:'Yapay Zekâ Stüdyosu',business:'İş',marketing:'Pazarlama',specialized:'Uzmanlık',assistants:'Asistanlar',account:'Hesap'},
  interest:{general:'Genel yapay zekâ',content:'İçerik üretimi',business:'İş',student:'Öğrenci',realestate:'Emlak',fitness:'Fitness',other:'Diğer'}},
} as const;

export function InterestPicker({locale,value,onChange,onSkip}:{locale:Locale;value:readonly Interest[];onChange:(next:Interest[])=>void;onSkip?:()=>void}){
 const {c,rtl}=useTheme();const t=copy[locale];
 const toggle=(i:Interest)=>{tap();onChange(value.includes(i)?value.filter(x=>x!==i):[...value,i]);};
 return <View style={[s.panel,{backgroundColor:c.surface}]}>
  <Row justify="space-between"><AppText weight="bold">{t.personalize}</AppText>{onSkip?<Pressable accessibilityRole="button" onPress={onSkip} hitSlop={8}><AppText variant="caption" tone="accent">{t.skip}</AppText></Pressable>:null}</Row>
  <AppText variant="caption" tone="muted">{t.personalizeSub}</AppText>
  <View style={{flexDirection:rtl?'row-reverse':'row',flexWrap:'wrap',gap:space.sm}}>{interests.map(i=>{const on=value.includes(i);return <Pressable key={i} accessibilityRole="checkbox" accessibilityState={{checked:on}} accessibilityLabel={t.interest[i]} onPress={()=>toggle(i)} style={[s.toggle,{backgroundColor:on?c.accent:c.raised}]}>
   <AppText variant="caption" weight="medium" style={{color:on?c.onAccent:c.text}}>{t.interest[i]}</AppText>
  </Pressable>;})}</View>
 </View>;
}

export function ModuleRow({def,locale,onOpen,onError}:{def:ModuleDef;locale:Locale;onOpen:(def:ModuleDef)=>void;onError:(err:unknown)=>void}){
 const {c}=useTheme();const t=copy[locale];
 const open=()=>{tap();if(def.native){onOpen(def);return;}void Linking.openURL(webUrl(def.web)).catch(onError);};
 return <Pressable accessibilityRole={def.native?'button':'link'} accessibilityLabel={def.name[locale]} accessibilityHint={def.native?def.blurb[locale]:t.webHint} onPress={open} style={({pressed})=>[s.row,{backgroundColor:c.surface,opacity:pressed?.85:1}]}>
  <Row gap={space.md}>
   <View style={[s.icon,{backgroundColor:c.soft}]}><Icon name={def.icon} size={22} color={c.accent}/></View>
   <View style={{flex:1,gap:2}}>
    <AppText weight="medium" numberOfLines={1}>{def.name[locale]}</AppText>
    <AppText variant="caption" tone="muted" numberOfLines={1}>{def.blurb[locale]}</AppText>
   </View>
   {def.native?<Icon name="chevron-forward" size={16} color={c.faint} mirror/>:<Row gap={4}><AppText variant="tiny" tone="faint">{t.web}</AppText><Icon name="open-outline" size={14} color={c.faint}/></Row>}
  </Row>
 </Pressable>;
}

export function ExploreScreen({locale,selected,onInterests,onOpen,onError}:{locale:Locale;selected:readonly Interest[];onInterests:(next:Interest[])=>void;onOpen:(def:ModuleDef)=>void;onError:(err:unknown)=>void}){
 const {c,rtl}=useTheme();const t=copy[locale];
 const [query,setQuery]=useState('');const [category,setCategory]=useState<Category|'all'>('all');
 const list=useMemo(()=>{const base=category==='all'?modules:modules.filter(def=>def.category===category);return rankForInterests(selected,searchModules(query,locale,base));},[query,locale,category,selected]);
 const grouped=category==='all'&&!query.trim();
 return <View style={{gap:space.lg}}>
  <View><AppText variant="display" weight="bold" accessibilityRole="header">{t.title}</AppText><AppText tone="muted">{t.sub}</AppText></View>
  <Field accessibilityLabel={t.search} placeholder={t.search} value={query} onChangeText={setQuery} maxLength={80} returnKeyType="search" style={[type.body,{fontFamily:fonts.regular,textAlign:rtl?'right':'left'}]}/>
  <SectionTabs value={category} onChange={setCategory} tabs={[{value:'all',label:t.all},...categories.map(cat=>({value:cat,label:t.cat[cat]}))]}/>
  <InterestPicker locale={locale} value={selected} onChange={onInterests}/>
  {!list.length?<AppText tone="muted" align="center">{t.none}</AppText>:null}
  {grouped?categories.map(cat=>{const items=list.filter(def=>def.category===cat);return items.length?<View key={cat} style={{gap:space.sm}}>
   <AppText variant="caption" weight="bold" tone="muted" accessibilityRole="header">{t.cat[cat]}</AppText>
   {items.map(def=><ModuleRow key={def.id} def={def} locale={locale} onOpen={onOpen} onError={onError}/>)}
  </View>:null;}):<View style={{gap:space.sm}}>{list.map(def=><ModuleRow key={def.id} def={def} locale={locale} onOpen={onOpen} onError={onError}/>)}</View>}
  <View style={{height:space.xl,borderColor:c.border}}/>
 </View>;
}

const s=StyleSheet.create({
 panel:{borderRadius:radius.lg,padding:space.lg,gap:space.sm},
 toggle:{borderRadius:radius.pill,paddingHorizontal:space.md,paddingVertical:space.sm,minHeight:40,justifyContent:'center'},
 row:{borderRadius:radius.md,padding:space.md,minHeight:64,justifyContent:'center'},
 icon:{width:42,height:42,borderRadius:14,alignItems:'center',justifyContent:'center'},
});
