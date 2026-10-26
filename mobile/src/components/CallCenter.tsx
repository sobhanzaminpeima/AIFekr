import {useEffect,useState} from 'react';
import {ActivityIndicator,Linking,StyleSheet,View} from 'react-native';
import {z} from 'zod';
import {ApiError,request} from '../api';
import {resourcePaths} from '../workResources';
import type {Locale} from '../i18n';
import {radius,space} from '../design';
import {AppText,Card,Chip,Icon,IconButton,Row} from '../ui/kit';
import {StatTile} from '../ui/brand';
import {numberFormat,useTheme} from '../ui/theme';

const schema=z.object({calls:z.array(z.object({id:z.string(),callerPhone:z.string().nullable(),summary:z.string().nullable(),status:z.string(),createdAt:z.string()}))});
// VoiceCallLog.status: in_progress | completed | failed | no_answer
const copy={
 fa:{title:'مرکز تماس هوشمند',sub:'تماس‌هایی که منشی صوتی AIFekr پاسخ داده',total:'کل تماس‌ها',answered:'پاسخ‌داده',missed:'بی‌پاسخ',recent:'تماس‌های اخیر',empty:'هنوز تماسی ثبت نشده. منشی صوتی را از نسخهٔ وب راه‌اندازی کن.',locked:'مرکز تماس با بستهٔ منشی صوتی فعال می‌شود.',call:'تماس',unknown:'شمارهٔ نامشخص',status:{in_progress:'در جریان',completed:'پاسخ داده شد',failed:'ناموفق',no_answer:'بی‌پاسخ'}},
 en:{title:'AI call center',sub:'Calls answered by the AIFekr voice receptionist',total:'Total calls',answered:'Answered',missed:'Missed',recent:'Recent calls',empty:'No calls yet. Set up the voice receptionist on the web.',locked:'The call center is available with the voice receptionist plan.',call:'Call',unknown:'Unknown number',status:{in_progress:'In progress',completed:'Answered',failed:'Failed',no_answer:'No answer'}},
 tr:{title:'Yapay zekâ çağrı merkezi',sub:'AIFekr sesli resepsiyonistin yanıtladığı aramalar',total:'Toplam arama',answered:'Yanıtlanan',missed:'Cevapsız',recent:'Son aramalar',empty:'Henüz arama yok. Sesli resepsiyonisti webden kur.',locked:'Çağrı merkezi sesli resepsiyonist paketiyle açılır.',call:'Ara',unknown:'Bilinmeyen numara',status:{in_progress:'Sürüyor',completed:'Yanıtlandı',failed:'Başarısız',no_answer:'Cevapsız'}},
} as const;

export function CallCenter({locale,onError,revision}:{locale:Locale;onError:(err:unknown)=>void;revision:number}){
 const {c}=useTheme();const t=copy[locale];
 const [calls,setCalls]=useState<z.infer<typeof schema>['calls']|null>(null),[locked,setLocked]=useState(false);
 useEffect(()=>{let active=true;request(resourcePaths.calls,locale).then(raw=>{if(active)setCalls(schema.parse(raw).calls);}).catch(err=>{if(!active)return;setCalls([]);if(err instanceof ApiError&&(err.status===402||err.status===403))setLocked(true);else onError(err);});return()=>{active=false;};},[locale,onError,revision]);
 const missed=(s:string)=>s==='no_answer'||s==='failed';
 const when=(iso:string)=>new Intl.DateTimeFormat(locale==='fa'?'fa-IR':locale,{dateStyle:'medium',timeStyle:'short'}).format(new Date(iso));
 const label=(s:string)=>(t.status as Record<string,string>)[s]??s;
 if(locked)return <View style={[s.empty,{backgroundColor:c.surface}]}><Icon name="lock-closed-outline" size={28} color={c.accent}/><AppText tone="muted" align="center">{t.locked}</AppText></View>;
 return <View style={{gap:space.md}}>
  <View style={{gap:2}}><AppText variant="title" weight="bold">{t.title}</AppText><AppText variant="caption" tone="muted">{t.sub}</AppText></View>
  {calls===null?<ActivityIndicator color={c.accent}/>:<>
   <Row gap={space.sm}>
    <StatTile icon="call-outline" value={numberFormat(locale,calls.length)} label={t.total}/>
    <StatTile icon="checkmark-done-outline" value={numberFormat(locale,calls.filter(x=>x.status==='completed').length)} label={t.answered}/>
    <StatTile icon="close-circle-outline" value={numberFormat(locale,calls.filter(x=>missed(x.status)).length)} label={t.missed}/>
   </Row>
   {calls.length?<AppText variant="caption" weight="bold" tone="muted">{t.recent}</AppText>:<View style={[s.empty,{backgroundColor:c.surface}]}><Icon name="call-outline" size={28} color={c.accent}/><AppText tone="muted" align="center">{t.empty}</AppText></View>}
   {calls.map(call=><Card key={call.id}>
    <Row gap={space.md}>
     <View style={[s.icon,{backgroundColor:missed(call.status)?c.raised:c.soft}]}><Icon name={missed(call.status)?'call-outline':'call'} size={18} color={missed(call.status)?c.danger:c.success}/></View>
     <View style={{flex:1,gap:2}}><AppText weight="medium" style={{writingDirection:'ltr'}}>{call.callerPhone||t.unknown}</AppText><AppText variant="tiny" tone="faint">{when(call.createdAt)}</AppText></View>
     <Chip tone={missed(call.status)?'raised':'soft'} label={label(call.status)}/>
     {call.callerPhone?<IconButton icon="call-outline" label={t.call} size={36} tone="raised" onPress={()=>{void Linking.openURL('tel:'+call.callerPhone).catch(onError);}}/>:null}
    </Row>
    {call.summary?<AppText variant="caption" tone="muted">{call.summary}</AppText>:null}
   </Card>)}
  </>}
 </View>;
}
const s=StyleSheet.create({
 icon:{width:40,height:40,borderRadius:14,alignItems:'center',justifyContent:'center'},
 empty:{borderRadius:radius.lg,padding:space.xl,alignItems:'center',gap:space.sm},
});
