import {useRef,useState} from 'react';
import {ActivityIndicator,View} from 'react-native';
import {z} from 'zod';
import {request} from '../api';
import type {Locale} from '../i18n';
import {space} from '../design';
import {AppText,Card,Field,Icon,IconButton,Row} from '../ui/kit';
import {useTheme} from '../ui/theme';
const schema=z.object({results:z.array(z.object({id:z.string(),kind:z.enum(['contact','conversation','course','material']),title:z.string()})).max(60),truncated:z.boolean()});
const copy={fa:{title:'جستجو در فضای کار',hint:'عنوان گفتگو، درس، جزوه یا مشخصات مخاطب',search:'جستجو',empty:'نتیجه‌ای پیدا نشد.',more:'نتایج بیشتری وجود دارد؛ عبارت دقیق‌تری بنویسید.',contact:'مخاطب',conversation:'گفتگو',course:'درس',material:'جزوه'},en:{title:'Search workspace',hint:'Conversation, course, material title or contact',search:'Search',empty:'No results.',more:'More results exist; refine your query.',contact:'Contact',conversation:'Conversation',course:'Course',material:'Material'},tr:{title:'Çalışma alanında ara',hint:'Sohbet, ders, materyal başlığı veya kişi',search:'Ara',empty:'Sonuç bulunamadı.',more:'Daha fazla sonuç var; aramanızı daraltın.',contact:'Kişi',conversation:'Sohbet',course:'Ders',material:'Materyal'}};
const kindIcon={contact:'person-outline',conversation:'chatbubble-outline',course:'school-outline',material:'document-text-outline'} as const;

export function GlobalSearch({locale,onError,onContact}:{locale:Locale;onError:(e:unknown)=>void;onContact:(id:string)=>void}){
 const {c,rtl}=useTheme();
 const [query,setQuery]=useState(''),[data,setData]=useState<z.infer<typeof schema>|null>(null),[busy,setBusy]=useState(false);const generation=useRef(0),t=copy[locale];
 const ready=!busy&&query.trim().length>=2;
 async function search(){if(query.trim().length<2)return;const ticket=++generation.current;setBusy(true);setData(null);try{const result=schema.parse(await request('/api/mobile/v1/search?q='+encodeURIComponent(query.trim()),locale));if(ticket===generation.current)setData(result);}catch(e){if(ticket===generation.current)onError(e);}finally{if(ticket===generation.current)setBusy(false);}}
 return <View style={{gap:space.sm}}>
  <AppText variant="title" weight="bold" accessibilityRole="header">{t.title}</AppText>
  <View style={{flexDirection:rtl?'row-reverse':'row',alignItems:'center',gap:space.sm,backgroundColor:c.raised,borderRadius:16,paddingHorizontal:space.sm}}>
   <Icon name="search" size={18} color={c.faint}/>
   <Field accessibilityLabel={t.hint} placeholder={t.hint} value={query} maxLength={100} returnKeyType="search" onChangeText={value=>{generation.current++;setQuery(value);setData(null);setBusy(false);}} onSubmitEditing={()=>void search()} style={{flex:1,backgroundColor:'transparent',paddingHorizontal:0}}/>
   {busy?<ActivityIndicator color={c.accent}/>:<IconButton icon="arrow-forward" tone={ready?'accent':'plain'} mirror label={t.search} disabled={!ready} size={36} onPress={()=>void search()}/>}
  </View>
  {data?.results.map(row=><Card key={row.kind+row.id} onPress={row.kind==='contact'?()=>onContact(row.id):undefined} accessibilityLabel={row.title} style={{paddingVertical:space.md}}>
   <Row gap={space.md}><Icon name={kindIcon[row.kind]} size={18} color={c.accent}/><View style={{flex:1}}><AppText numberOfLines={1}>{row.title}</AppText><AppText variant="tiny" tone="muted">{t[row.kind]}</AppText></View>{row.kind==='contact'?<Icon name="chevron-forward" size={16} color={c.faint} mirror/>:null}</Row>
  </Card>)}
  {data&&!data.results.length?<AppText tone="muted" variant="caption">{t.empty}</AppText>:null}
  {data?.truncated?<AppText tone="muted" variant="caption">{t.more}</AppText>:null}
 </View>;
}
