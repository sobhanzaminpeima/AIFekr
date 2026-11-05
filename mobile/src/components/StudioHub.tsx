import {Linking,Pressable,StyleSheet,View} from 'react-native';
import type {Locale} from '../i18n';
import {radius,space} from '../design';
import {AppText,Icon,tap} from '../ui/kit';
import {GradientCard,FikaAvatar} from '../ui/brand';
import {useTheme} from '../ui/theme';
import {homePriority,modules,webUrl,type ModuleDef} from '../modules';
import {ModuleRow} from './ExploreScreen';

const copy={
 fa:{title:'استودیوی هوش مصنوعی',sub:'چت، صدا، تصویر، ویدیو و موسیقی',more:'ابزارهای خلاقانهٔ بیشتر',web:'وب'},
 en:{title:'AI Studio',sub:'Chat, voice, image, video and music',more:'More creative tools',web:'Web'},
 tr:{title:'Yapay Zekâ Stüdyosu',sub:'Sohbet, ses, görsel, video ve müzik',more:'Daha fazla yaratıcı araç',web:'Web'},
} as const;

/** Big tiles for the four priority tools, shared by Home and AI Studio. */
export function PriorityTiles({locale,onOpen,onError}:{locale:Locale;onOpen:(def:ModuleDef)=>void;onError:(err:unknown)=>void}){
 const {c,rtl}=useTheme();const t=copy[locale];
 const defs=homePriority.map(id=>modules.find(def=>def.id===id)).filter((d):d is ModuleDef=>Boolean(d));
 return <View style={[s.grid,{flexDirection:rtl?'row-reverse':'row'}]}>{defs.map(def=><Pressable key={def.id} accessibilityRole={def.native?'button':'link'} accessibilityLabel={def.name[locale]} accessibilityHint={def.blurb[locale]} onPress={()=>{tap();if(def.native)onOpen(def);else void Linking.openURL(webUrl(def.web)).catch(onError);}} style={({pressed})=>[s.tile,{backgroundColor:c.surface,opacity:pressed?.85:1}]}>
  <View style={[s.icon,{backgroundColor:c.soft}]}><Icon name={def.icon} size={24} color={c.accent}/></View>
  <AppText weight="bold" numberOfLines={1}>{def.name[locale]}</AppText>
  <AppText variant="caption" tone="muted" numberOfLines={2}>{def.blurb[locale]}</AppText>
  {!def.native?<AppText variant="tiny" tone="faint">{t.web} ↗</AppText>:null}
 </Pressable>)}</View>;
}

export function StudioHub({locale,onOpen,onError}:{locale:Locale;onOpen:(def:ModuleDef)=>void;onError:(err:unknown)=>void}){
 const t=copy[locale];
 const rest=modules.filter(def=>def.category==='studio'&&!(homePriority as readonly string[]).includes(def.id));
 return <View style={{gap:space.lg}}>
  <GradientCard><View style={{gap:space.sm,alignItems:'center'}}><FikaAvatar size={56} mood="confident"/><AppText variant="title" weight="bold" align="center" accessibilityRole="header">{t.title}</AppText><AppText variant="caption" tone="muted" align="center">{t.sub}</AppText></View></GradientCard>
  <PriorityTiles locale={locale} onOpen={onOpen} onError={onError}/>
  <AppText variant="caption" weight="bold" tone="muted" accessibilityRole="header">{t.more}</AppText>
  <View style={{gap:space.sm}}>{rest.map(def=><ModuleRow key={def.id} def={def} locale={locale} onOpen={onOpen} onError={onError}/>)}</View>
 </View>;
}

const s=StyleSheet.create({
 grid:{flexWrap:'wrap',gap:space.sm},
 tile:{flexBasis:'47%',flexGrow:1,borderRadius:radius.lg,padding:space.lg,gap:space.xs,minHeight:132},
 icon:{width:46,height:46,borderRadius:16,alignItems:'center',justifyContent:'center',marginBottom:space.xs},
});
