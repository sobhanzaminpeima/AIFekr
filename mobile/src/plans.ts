import type {Locale} from './i18n';

// Same names the web admin shows (src/app/admin/users/page.tsx PLAN_BADGE).
// The API returns the raw plan code, which must never reach the screen.
const labels:Record<string,Record<Locale,string>>={
 FREE:{fa:'رایگان',en:'Free',tr:'Ücretsiz'},
 BASIC:{fa:'پایه',en:'Basic',tr:'Temel'},
 ECHO:{fa:'اکو',en:'Echo',tr:'Echo'},
 PLUS:{fa:'پلاس',en:'Plus',tr:'Plus'},
 PRO:{fa:'حرفه‌ای',en:'Pro',tr:'Pro'},
 ALPHA:{fa:'آلفا',en:'Alpha',tr:'Alpha'},
 TEAM:{fa:'تیمی',en:'Team',tr:'Ekip'},
 STUDENT_MONTHLY:{fa:'دانشجویی ماهانه',en:'Student monthly',tr:'Öğrenci aylık'},
 STUDENT_QUARTERLY:{fa:'دانشجویی ۳ ماهه',en:'Student 3 months',tr:'Öğrenci 3 ay'},
 STUDENT_FIRST_THREE_MONTHS:{fa:'دانشجویی ۳ ماهه',en:'Student 3 months',tr:'Öğrenci 3 ay'},
};

/** Human plan name; unknown codes become "Some Plan" instead of SOME_PLAN. */
export function planLabel(code:string,locale:Locale):string{
 const key=code.trim().toUpperCase().replace(/_USD$/,'');
 const known=labels[key];
 if(known)return known[locale];
 return key.toLowerCase().split('_').filter(Boolean).map(w=>w[0]!.toUpperCase()+w.slice(1)).join(' ');
}
