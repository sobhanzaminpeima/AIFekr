import {forwardRef} from 'react';
import {StyleSheet,Text as NativeText,type TextProps} from 'react-native';
import {fonts} from '../design';

const weightFont=(weight:unknown)=>{
 const w=String(weight??'400');
 if(w==='bold'||Number(w)>=600)return fonts.bold;
 if(Number(w)===500)return fonts.medium;
 return fonts.regular;
};

/**
 * Drop-in replacement for React Native's Text that always uses the app font.
 * Older screens set only fontWeight; on Android that falls back to Roboto, so the
 * weight is mapped to the matching Vazirmatn file and fontWeight is dropped
 * (a custom font plus fontWeight renders a synthetic bold on some devices).
 */
export const Text=forwardRef<NativeText,TextProps>(function Text({style,...rest},ref){
 const flat=StyleSheet.flatten(style)??{};
 if(flat.fontFamily)return <NativeText ref={ref} style={style} {...rest}/>;
 const {fontWeight,...others}=flat;
 return <NativeText ref={ref} style={[others,{fontFamily:weightFont(fontWeight)}]} {...rest}/>;
});
