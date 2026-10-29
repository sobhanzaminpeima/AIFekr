import {useEffect,useState} from 'react';
import {ActivityIndicator,Share,View} from 'react-native';
import {z} from 'zod';
import {ApiError,authorizedFetch} from '../api';
import type {Locale} from '../i18n';
import {space} from '../design';
import {AppText,Banner,Button,Card,Chip,Field,Row} from '../ui/kit';
import {Labeled} from '../ui/forms';
import {numberFormat,useTheme} from '../ui/theme';

const schema=z.object({referralCode:z.string().nullable(),discountPercent:z.number().default(0),invitedCount:z.number().default(0),commissionPercent:z.number().nullable().optional()});
const copy={
 fa:{intro:'دوستانت را با کد یا لینک خودت دعوت کن؛ از خریدشان کمیسیون می‌گیری.',code:'کد دعوت',link:'لینک دعوت',share:'اشتراک‌گذاری لینک',invited:'دعوت‌شده',commission:'کمیسیون',discount:'تخفیف اولین خرید دوستان',change:'تغییر کد',save:'ذخیرهٔ کد',saved:'کد دعوت ذخیره شد.',taken:'این کد قبلاً انتخاب شده است.',invalid:'کد باید ۳ تا ۳۰ حرف انگلیسی، عدد، خط تیره یا زیرخط باشد.',limited:'کمی صبر کن و دوباره امتحان کن.',failed:'ذخیره نشد؛ دوباره تلاش کن.',loadFailed:'اطلاعات دعوت دریافت نشد.',retry:'تلاش دوباره',message:(link:string)=>`با لینک من در AIFekr ثبت‌نام کن: ${link}`},
 en:{intro:'Invite friends with your code or link and earn commission on their purchases.',code:'Invite code',link:'Invite link',share:'Share link',invited:'Invited',commission:'Commission',discount:"Friends' first-purchase discount",change:'Change code',save:'Save code',saved:'Invite code saved.',taken:'This code is already taken.',invalid:'Use 3–30 Latin letters, digits, hyphens or underscores.',limited:'Please wait a moment and try again.',failed:'Could not save. Please retry.',loadFailed:'Could not load your invite details.',retry:'Retry',message:(link:string)=>`Join AIFekr with my link: ${link}`},
 tr:{intro:'Arkadaşlarını kodun veya bağlantınla davet et, satın alımlarından komisyon kazan.',code:'Davet kodu',link:'Davet bağlantısı',share:'Bağlantıyı paylaş',invited:'Davet edilen',commission:'Komisyon',discount:'Arkadaşlara ilk alım indirimi',change:'Kodu değiştir',save:'Kodu kaydet',saved:'Davet kodu kaydedildi.',taken:'Bu kod zaten alınmış.',invalid:'3–30 Latin harfi, rakam, tire veya alt çizgi kullanın.',limited:'Biraz bekleyip tekrar dene.',failed:'Kaydedilemedi. Tekrar dene.',loadFailed:'Davet bilgileri alınamadı.',retry:'Tekrar dene',message:(link:string)=>`Bağlantımla AIFekr'e katıl: ${link}`},
} as const;

/** Same referral code and link as the web /referral page; changing the code keeps old links working on the server. */
export function InvitePanel({locale,onError}:{locale:Locale;onError:(err:unknown)=>void}){
 const {c}=useTheme();const t=copy[locale];
 const [data,setData]=useState<z.infer<typeof schema>|null>(null),[failed,setFailed]=useState(false),[revision,setRevision]=useState(0);
 const [editing,setEditing]=useState(false),[draft,setDraft]=useState(''),[busy,setBusy]=useState(false),[note,setNote]=useState<{text:string;ok:boolean}|null>(null);
 useEffect(()=>{let active=true;
  // eslint-disable-next-line react-hooks/set-state-in-effect
  setFailed(false);authorizedFetch('/api/referral/me',locale).then(async r=>{if(!r.ok)throw new ApiError(r.status,`HTTP ${r.status}`);return schema.parse(await r.json());}).then(d=>{if(active){setData(d);setDraft(d.referralCode??'');}}).catch(err=>{if(active){setFailed(true);onError(err);}});return()=>{active=false;};},[locale,revision,onError]);
 const pct=locale==='fa'?'٪':'%';
 const link=data?.referralCode?`https://aifekr.com/register?ref=${encodeURIComponent(data.referralCode)}`:'';
 async function save(){
  setBusy(true);setNote(null);
  try{
   const r=await authorizedFetch('/api/referral/me',locale,{method:'PATCH',body:JSON.stringify({code:draft.trim()})}),body:unknown=await r.json().catch(()=>null);
   if(!r.ok){const code=z.object({code:z.string()}).safeParse(body).data?.code;setNote({ok:false,text:code==='CODE_UNAVAILABLE'?t.taken:code==='INVALID_CODE'?t.invalid:code==='RATE_LIMITED'?t.limited:t.failed});return;}
   const next=z.object({referralCode:z.string()}).parse(body).referralCode;setData(d=>d?{...d,referralCode:next}:d);setDraft(next);setEditing(false);setNote({ok:true,text:t.saved});
  }catch(err){setNote({ok:false,text:t.failed});onError(err);}finally{setBusy(false);}
 }
 if(failed)return <Banner text={t.loadFailed} action={{label:t.retry,onPress:()=>setRevision(v=>v+1)}}/>;
 if(!data)return <ActivityIndicator color={c.accent}/>;
 return <View style={{gap:space.md}}>
  <AppText tone="muted">{t.intro}</AppText>
  <Card>
   <Row justify="space-between"><AppText variant="caption" tone="muted">{t.code}</AppText>{!editing?<Button variant="ghost" label={t.change} onPress={()=>{setEditing(true);setNote(null);}}/>:null}</Row>
   {editing?<View style={{gap:space.sm}}><Field value={draft} onChangeText={setDraft} autoCapitalize="none" autoCorrect={false} maxLength={30} accessibilityLabel={t.code} style={{writingDirection:'ltr',textAlign:'left'}}/><Button label={t.save} busy={busy} disabled={!draft.trim()} onPress={()=>void save()}/></View>
    :<AppText variant="display" weight="bold" selectable style={{writingDirection:'ltr'}}>{data.referralCode??'—'}</AppText>}
   {note?<AppText variant="caption" tone={note.ok?'accent':'danger'}>{note.text}</AppText>:null}
  </Card>
  {link?<Labeled label={t.link}><AppText variant="caption" selectable style={{writingDirection:'ltr'}}>{link}</AppText></Labeled>:null}
  {link?<Button icon="share-social-outline" label={t.share} onPress={()=>{void Share.share({message:t.message(link)}).catch(onError);}}/>:null}
  <Row gap={space.sm} style={{flexWrap:'wrap'}}>
   <Chip icon="people-outline" label={`${t.invited}: ${numberFormat(locale,data.invitedCount)}`}/>
   {data.commissionPercent!=null?<Chip icon="cash-outline" label={`${t.commission}: ${numberFormat(locale,data.commissionPercent)}${pct}`}/>:null}
   {data.discountPercent>0?<Chip icon="pricetag-outline" label={`${t.discount}: ${numberFormat(locale,data.discountPercent)}${pct}`}/>:null}
  </Row>
 </View>;
}
