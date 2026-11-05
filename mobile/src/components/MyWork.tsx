import {useEffect,useState} from 'react';
import {ActivityIndicator,Image,StyleSheet,View} from 'react-native';
import {z} from 'zod';
import {request} from '../api';
import type {Locale} from '../i18n';
import {radius,space} from '../design';
import {AppText,Banner,Card,Icon,Row,type IconName} from '../ui/kit';
import {SectionTabs} from '../ui/forms';
import {numberFormat,useTheme} from '../ui/theme';
import {BusinessScreen} from './BusinessScreen';

export type WorkSection='chats'|'creations'|'business';
type Kind='image'|'video'|'music';
const listSchema=z.object({conversations:z.array(z.object({id:z.string(),title:z.string()}))});
const gallerySchema=z.object({items:z.array(z.object({id:z.string(),prompt:z.string(),url:z.string(),credits:z.number(),createdAt:z.string(),refunded:z.boolean().optional()}))});
type Creation=z.infer<typeof gallerySchema>['items'][number]&{kind:Kind};
const copy={
 fa:{title:'کارهای من',chats:'گفت‌وگوها',creations:'ساخته‌ها',business:'کسب‌وکار',noChats:'هنوز گفت‌وگویی نداری.',noCreations:'هنوز چیزی نساخته‌ای.',failed:'دریافت نشد. دوباره تلاش کن.',retry:'تلاش دوباره',credits:'اعتبار',refunded:'بازپرداخت شد'},
 en:{title:'My Work',chats:'Chats',creations:'Creations',business:'Business',noChats:'No chats yet.',noCreations:'Nothing created yet.',failed:'Could not load. Please retry.',retry:'Retry',credits:'credits',refunded:'Refunded'},
 tr:{title:'Çalışmalarım',chats:'Sohbetler',creations:'Üretimler',business:'İş',noChats:'Henüz sohbet yok.',noCreations:'Henüz bir şey üretmedin.',failed:'Yüklenemedi. Tekrar dene.',retry:'Tekrar dene',credits:'kredi',refunded:'İade edildi'},
} as const;
const kindIcon:Record<Kind,IconName>={image:'image-outline',video:'film-outline',music:'musical-notes-outline'};

export function MyWork({locale,section,onSection,onOpenChat,onOpenCreation,onContact,onError,workspaceRevision,onWorkspaceChange}:{locale:Locale;section:WorkSection;onSection:(s:WorkSection)=>void;onOpenChat:(id:string)=>void;onOpenCreation:(kind:Kind)=>void;onContact:(id:string)=>void;onError:(err:unknown)=>void;workspaceRevision:number;onWorkspaceChange:()=>void}){
 const {c}=useTheme();const t=copy[locale];
 const [chats,setChats]=useState<{id:string;title:string}[]|null>(null);
 const [creations,setCreations]=useState<Creation[]|null>(null);
 const [failed,setFailed]=useState(false);const [revision,setRevision]=useState(0);
 useEffect(()=>{
  if(section==='business')return;let active=true;
  // eslint-disable-next-line react-hooks/set-state-in-effect
  setFailed(false);
  if(section==='chats'){setChats(null);request('/api/mobile/v1/conversations',locale).then(raw=>{if(active)setChats(listSchema.parse(raw).conversations);}).catch(()=>{if(active)setFailed(true);});}
  // One gated or failing kind must not hide the others; only report failure when every kind failed.
  else{setCreations(null);void Promise.allSettled((['image','video','music'] as Kind[]).map(kind=>request(`/api/gallery?type=${kind}`,locale).then(raw=>gallerySchema.parse(raw).items.map(item=>({...item,kind})))))
   .then(results=>{if(!active)return;const ok=results.flatMap(r=>r.status==='fulfilled'?[r.value]:[]);if(!ok.length){setFailed(true);return;}setCreations(ok.flat().sort((a,b)=>b.createdAt.localeCompare(a.createdAt)).slice(0,60));});}
  return()=>{active=false;};
 },[section,locale,revision,workspaceRevision]);
 const loading=section!=='business'&&!failed&&(section==='chats'?chats===null:creations===null);
 return <View style={{gap:space.lg}}>
  <AppText variant="display" weight="bold" accessibilityRole="header">{t.title}</AppText>
  <SectionTabs value={section} onChange={onSection} tabs={[{value:'chats',label:t.chats},{value:'creations',label:t.creations},{value:'business',label:t.business}]}/>
  {failed?<Banner text={t.failed} action={{label:t.retry,onPress:()=>setRevision(v=>v+1)}}/>:null}
  {loading?<ActivityIndicator color={c.accent}/>:null}
  {section==='chats'&&chats?(chats.length?chats.map(item=><Card key={item.id} onPress={()=>onOpenChat(item.id)} accessibilityLabel={item.title}><Row gap={space.md}><Icon name="chatbubble-ellipses-outline" size={20} color={c.accent}/><AppText numberOfLines={1} style={{flex:1}}>{item.title}</AppText><Icon name="chevron-forward" size={16} color={c.faint} mirror/></Row></Card>):<AppText tone="muted">{t.noChats}</AppText>):null}
  {section==='creations'&&creations?(creations.length?creations.map(item=><Card key={item.kind+item.id} onPress={()=>onOpenCreation(item.kind)} accessibilityLabel={item.prompt}><Row gap={space.md}>
   {item.kind==='image'&&/^https:\/\//.test(item.url)?<Image source={{uri:item.url}} style={s.thumb} accessibilityIgnoresInvertColors/>:<View style={[s.thumb,{backgroundColor:c.soft,alignItems:'center',justifyContent:'center'}]}><Icon name={kindIcon[item.kind]} size={22} color={c.accent}/></View>}
   <View style={{flex:1,gap:2}}><AppText numberOfLines={2}>{item.prompt}</AppText><AppText variant="caption" tone="muted">{item.refunded?t.refunded:`${numberFormat(locale,item.credits)} ${t.credits}`}</AppText></View>
  </Row></Card>):<AppText tone="muted">{t.noCreations}</AppText>):null}
  {section==='business'?<BusinessScreen locale={locale} onError={onError} onContact={onContact} workspaceRevision={workspaceRevision} onWorkspaceChange={onWorkspaceChange}/>:null}
 </View>;
}
const s=StyleSheet.create({thumb:{width:56,height:56,borderRadius:radius.sm}});
