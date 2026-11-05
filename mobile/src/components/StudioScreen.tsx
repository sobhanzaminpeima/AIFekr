import {useEffect,useState} from 'react';
import {ActivityIndicator,Image,ScrollView,StyleSheet,View} from 'react-native';
import {z} from 'zod';
import {request} from '../api';
import type {Locale} from '../i18n';
import {radius,space} from '../design';
import {AppText,Banner,Card,Chip,Icon,Row,type IconName} from '../ui/kit';
import {SectionTabs} from '../ui/forms';
import {numberFormat,useTheme} from '../ui/theme';
import {MediaComposer} from './MediaComposer';
import {MediaPlayback} from './MediaPlayback';
import {MediaShare} from './MediaShare';
import {VoiceStudioPanel} from './VoiceStudioPanel';

const schema=z.object({items:z.array(z.object({id:z.string(),prompt:z.string(),url:z.string(),credits:z.number(),createdAt:z.string(),refunded:z.boolean().optional()}))});
type Kind='image'|'video'|'music';type Tab=Kind|'voice';
const copy={
 fa:{title:'استودیوی هوش مصنوعی',sub:'تصویر، ویدیو، موسیقی و صدا با هزینهٔ شفاف',image:'تصویر',video:'ویدیو',music:'موسیقی',voice:'صدا',recent:'ساخته‌های اخیر',empty:'هنوز چیزی نساخته‌ای. اولین ایده‌ات را بنویس.',retry:'تلاش دوباره',failed:'گالری دریافت نشد.',refunded:'بازپرداخت شد',pending:'هنوز آماده نیست'},
 en:{title:'AI Studio',sub:'Images, video, music and voice with clear costs',image:'Image',video:'Video',music:'Music',voice:'Voice',recent:'Recent creations',empty:'Nothing created yet. Write your first idea.',retry:'Retry',failed:'Could not load the gallery.',refunded:'Refunded',pending:'Not ready yet'},
 tr:{title:'Yapay Zekâ Stüdyosu',sub:'Şeffaf maliyetle görsel, video, müzik ve ses',image:'Görsel',video:'Video',music:'Müzik',voice:'Ses',recent:'Son üretimler',empty:'Henüz bir şey üretmedin. İlk fikrini yaz.',retry:'Tekrar dene',failed:'Galeri alınamadı.',refunded:'İade edildi',pending:'Henüz hazır değil'},
} as const;
const icons:Record<Kind,IconName>={image:'image-outline',video:'film-outline',music:'musical-notes-outline'};
const isMedia=(url:string)=>/^(https:\/\/|data:image\/)/.test(url);

export type StudioTab=Tab;
export function StudioScreen({locale,onError,initialTab}:{locale:Locale;color?:string;surface?:string;onError:(err:unknown)=>void;initialTab?:Tab}){
 const {c,rtl}=useTheme();const t=copy[locale];
 const [tab,setTab]=useState<Tab>(initialTab??'image'),kind:Kind=tab==='voice'?'image':tab,[items,setItems]=useState<z.infer<typeof schema>['items']>([]),[busy,setBusy]=useState(true),[revision,setRevision]=useState(0),[failed,setFailed]=useState(false);
 useEffect(()=>{let active=true;
 // Clear the prior media category while resolving its authenticated replacement.
 // eslint-disable-next-line react-hooks/set-state-in-effect
 if(tab==='voice')return;setBusy(true);setItems([]);setFailed(false);request(`/api/gallery?type=${kind}`,locale).then(raw=>{if(active)setItems(schema.parse(raw).items);}).catch(err=>{if(active){setFailed(true);onError(err);}}).finally(()=>{if(active)setBusy(false);});return()=>{active=false;};},[tab,kind,locale,revision,onError]);
 const date=(iso:string)=>new Intl.DateTimeFormat(locale==='fa'?'fa-IR':locale,{dateStyle:'medium'}).format(new Date(iso));
 const images=kind==='image';
 return <ScrollView contentContainerStyle={s.page} keyboardShouldPersistTaps="handled">
  <View style={{gap:4}}><AppText variant="display" weight="bold" accessibilityRole="header">{t.title}</AppText><AppText variant="caption" tone="muted">{t.sub}</AppText></View>
  <SectionTabs value={tab} onChange={setTab} tabs={(['image','video','music','voice'] as const).map(v=>({value:v,label:t[v]}))}/>
  {tab==='voice'?<VoiceStudioPanel locale={locale} onError={onError}/>:<>
  <MediaComposer key={kind} type={kind} locale={locale} onError={onError} onGenerated={()=>setRevision(v=>v+1)}/>
  <AppText variant="title" weight="bold">{t.recent}</AppText>
  {failed?<Banner text={t.failed} action={{label:t.retry,onPress:()=>setRevision(v=>v+1)}}/>:null}
  {busy?<ActivityIndicator color={c.accent}/>:!items.length&&!failed?<View style={[s.empty,{backgroundColor:c.surface}]}><Icon name={icons[kind]} size={30} color={c.accent}/><AppText tone="muted" align="center">{t.empty}</AppText></View>:null}
  {images?<View style={[s.grid,{flexDirection:rtl?'row-reverse':'row'}]}>{items.map(item=><View key={item.id} style={[s.tile,{backgroundColor:c.surface}]}>
   {isMedia(item.url)?<Image source={{uri:item.url}} accessibilityLabel={item.prompt} style={s.image}/>:<View style={[s.image,s.placeholder,{backgroundColor:c.raised}]}><Icon name="hourglass-outline" size={22} color={c.faint}/><AppText variant="tiny" tone="faint">{t.pending}</AppText></View>}
   <View style={{padding:space.sm,gap:4}}><AppText variant="caption" numberOfLines={2}>{item.prompt}</AppText><Row justify="space-between"><AppText variant="tiny" tone="faint">{item.refunded?t.refunded:date(item.createdAt)}</AppText><Chip tone="raised" icon="flash-outline" label={numberFormat(locale,item.credits)}/></Row>{isMedia(item.url)?<MediaShare url={item.url} type={kind} locale={locale} color={c.text}/>:null}</View>
  </View>)}</View>
  :items.map(item=><Card key={item.id}>
   <Row gap={space.md}><View style={[s.icon,{backgroundColor:c.soft}]}><Icon name={icons[kind]} size={20} color={c.accent}/></View><AppText style={{flex:1}} numberOfLines={2}>{item.prompt}</AppText><Chip tone="raised" icon="flash-outline" label={numberFormat(locale,item.credits)}/></Row>
   {/^https:\/\//.test(item.url)?<MediaPlayback url={item.url} type={kind} locale={locale} color={c.text}/>:<AppText variant="caption" tone="faint">{t.pending}</AppText>}
   <Row justify="space-between"><AppText variant="tiny" tone="faint">{item.refunded?t.refunded:date(item.createdAt)}</AppText>{isMedia(item.url)?<MediaShare url={item.url} type={kind} locale={locale} color={c.text}/>:null}</Row>
  </Card>)}
  </>}
 </ScrollView>;
}
const s=StyleSheet.create({
 page:{padding:space.lg,gap:space.lg,paddingBottom:space.xxl},
 grid:{flexWrap:'wrap',gap:space.md},
 tile:{flexBasis:'47%',flexGrow:1,borderRadius:radius.lg,overflow:'hidden'},
 image:{width:'100%',aspectRatio:1},
 placeholder:{alignItems:'center',justifyContent:'center',gap:4},
 icon:{width:42,height:42,borderRadius:14,alignItems:'center',justifyContent:'center'},
 empty:{borderRadius:radius.lg,padding:space.xl,alignItems:'center',gap:space.sm},
});
