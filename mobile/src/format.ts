import type {Locale} from './i18n';

const persianDigits='۰۱۲۳۴۵۶۷۸۹';

/**
 * Grouped number in the locale's own digits. Hermes' Intl on Android returns
 * Latin digits with "," for fa-IR, so Persian is formatted by hand: Persian
 * digits, "٬" thousands separator and "٫" decimal point.
 */
export function formatNumber(locale:Locale,value:number):string{
 if(!Number.isFinite(value))return '—';
 const negative=value<0;
 const fixed=Math.abs(value).toFixed(Number.isInteger(value)?0:2);
 const [int,frac]=(fixed.includes('.')?fixed.replace(/0+$/,'').replace(/\.$/,''):fixed).split('.');
 const sep=locale==='fa'?'٬':locale==='tr'?'.':',';
 const dec=locale==='fa'?'٫':locale==='tr'?',':'.';
 let out=int!.replace(/\B(?=(\d{3})+(?!\d))/g,sep)+(frac?dec+frac:'');
 if(locale==='fa')out=out.replace(/\d/g,d=>persianDigits[Number(d)]!);
 return (negative?'-':'')+out;
}
