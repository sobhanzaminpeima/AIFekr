import {useEffect,useState} from 'react';
import {AppState,View} from 'react-native';
import {Text} from '../ui/Text';
import {ActionButton} from '../ui/kit';
import {useAudioPlayer,useAudioPlayerStatus} from 'expo-audio';
import {useVideoPlayer,VideoView} from 'expo-video';
import {useEvent} from 'expo';
import type {Locale} from '../i18n';
const copy={fa:{play:'پخش',pause:'توقف',preview:'نمایش رسانه',error:'پخش فایل انجام نشد.'},en:{play:'Play',pause:'Pause',preview:'Preview media',error:'Media playback failed.'},tr:{play:'Oynat',pause:'Duraklat',preview:'Medyayı göster',error:'Medya oynatılamadı.'}};
function AudioPlayback({url,locale,color}:{url:string;locale:Locale;color:string}){const player=useAudioPlayer(url),status=useAudioPlayerStatus(player);useEffect(()=>{const sub=AppState.addEventListener('change',state=>{if(state!=='active')player.pause();});return()=>sub.remove();},[player]);return <ActionButton accessibilityRole="button" onPress={()=>{if(status.playing)player.pause();else{if(status.didJustFinish)void player.seekTo(0);player.play();}}}><Text style={{color}}>{status.playing?copy[locale].pause:copy[locale].play} · {Math.floor(status.currentTime)}s</Text></ActionButton>;}
function VideoPlayback({url,locale,color}:{url:string;locale:Locale;color:string}){const player=useVideoPlayer(url),status=useEvent(player,'statusChange',{status:player.status,error:undefined});useEffect(()=>{const sub=AppState.addEventListener('change',state=>{if(state!=='active')player.pause();});return()=>sub.remove();},[player]);return <View>{status.status==='error'?<Text style={{color}}>{copy[locale].error}</Text>:null}<VideoView accessibilityLabel={copy[locale].preview} player={player} nativeControls style={{width:'100%',height:240,borderRadius:12}} contentFit="contain"/></View>;}
export function MediaPlayback({url,type,locale,color}:{url:string;type:'video'|'music';locale:Locale;color:string}){const [opened,setOpened]=useState(false);if(!opened)return <ActionButton accessibilityRole="button" onPress={()=>setOpened(true)}><Text style={{color}}>{copy[locale].preview}</Text></ActionButton>;return type==='video'?<VideoPlayback url={url} locale={locale} color={color}/>:<AudioPlayback url={url} locale={locale} color={color}/>;}
