// Directory of every AIFekr web module and where it lives in the app.
// `native` means a real mobile screen backed by the shared API; anything without
// it is honestly labelled as web-only and opens the matching web page.
// Keep this in sync with docs/mobile/FEATURE_INVENTORY.md.
import type {Locale} from './i18n';
import type {IconName} from './ui/kit';

export const interests=['general','content','business','student','realestate','fitness','other'] as const;
export type Interest=typeof interests[number];
export const categories=['studio','business','marketing','specialized','assistants','account'] as const;
export type Category=typeof categories[number];
export type NativeTarget=`screen:${'agents'|'lead-gen'|'social'|'instagram'|'seo-intelligence'|'video-factory'|'characters'|'learn'|'play'|'industry'}`|'preset'|`tool:${'trade'|'seo'|'business-doctor'|'meeting'|'website-designer'}`|'chat'|'voiceChat'|'live'|'studio:image'|'studio:video'|'studio:music'|'studio:voice'|'business'|'student'|'fitness'|'profile';
type Text3={fa:string;en:string;tr:string};
export type ModuleDef={id:string;category:Category;icon:IconName;web:string;native?:NativeTarget;interests:readonly Interest[];name:Text3;blurb:Text3;keywords?:string};

const m=(id:string,category:Category,icon:IconName,web:string,native:NativeTarget|undefined,ints:readonly Interest[],name:Text3,blurb:Text3,keywords=''):ModuleDef=>({id,category,icon,web,native,interests:ints,name,blurb,keywords});

export const modules:readonly ModuleDef[]=[
 // AI Studio
 m('chat','studio','chatbubbles-outline','/chat','chat',['general','content','business','student','realestate','fitness','other'],{fa:'چت هوشمند فیکا',en:'FIKA AI Chat',tr:'FIKA Yapay Zekâ Sohbet'},{fa:'بپرس، بنویس، تحلیل کن',en:'Ask, write and analyse',tr:'Sor, yaz, analiz et'},'chat gpt assistant گفتگو فیکا'),
 m('live','studio','radio-outline','/live','live',['general','content','business'],{fa:'آی‌فکر لایو',en:'AIFekr Live',tr:'AIFekr Live'},{fa:'گفت‌وگوی صوتی زنده با هوش مصنوعی',en:'Real-time voice conversation',tr:'Gerçek zamanlı sesli sohbet'},'live realtime voice زنده صوتی'),
 m('voice-chat','studio','mic-outline','/chat','voiceChat',['general','student','business'],{fa:'پرسش صوتی',en:'Voice question',tr:'Sesli soru'},{fa:'صحبت کن، فیکا جواب می‌دهد',en:'Speak and FIKA answers',tr:'Konuş, FIKA yanıtlasın'},'voice mic صدا میکروفون'),
 m('voice-studio','studio','megaphone-outline','/voice-studio','studio:voice',['content','business'],{fa:'استودیوی صدا',en:'Voice Studio',tr:'Ses Stüdyosu'},{fa:'تبدیل متن به گفتار حرفه‌ای',en:'Professional text to speech',tr:'Profesyonel metinden sese'},'tts voice studio elevenlabs گوینده'),
 m('image','studio','image-outline','/image/generate','studio:image',['content','business','realestate','general'],{fa:'استودیوی تصویر',en:'Image Studio',tr:'Görsel Stüdyosu'},{fa:'ساخت و ویرایش تصویر',en:'Create and edit images',tr:'Görsel üret ve düzenle'},'image picture photo عکس تصویر'),
 m('video','studio','film-outline','/video/generate','studio:video',['content','business'],{fa:'ساخت ویدیو',en:'Video generation',tr:'Video üretimi'},{fa:'ویدیوی کوتاه از متن یا تصویر',en:'Short video from text or image',tr:'Metin veya görselden kısa video'},'video clip ویدیو'),
 m('music','studio','musical-notes-outline','/music/generate','studio:music',['content'],{fa:'ساخت موسیقی',en:'Music',tr:'Müzik'},{fa:'آهنگ و موسیقی پس‌زمینه',en:'Songs and background music',tr:'Şarkı ve fon müziği'},'music song آهنگ موسیقی'),
 m('characters','studio','people-circle-outline','/image/generate','screen:characters',['content'],{fa:'استودیوی کاراکتر',en:'Character Studio',tr:'Karakter Stüdyosu'},{fa:'کاراکتر ثابت در چند تصویر',en:'Consistent characters across images',tr:'Görseller arasında tutarlı karakter'},'character board کاراکتر شخصیت'),
 m('video-factory','studio','videocam-outline','/video-factory','screen:video-factory',['content','business'],{fa:'کارخانهٔ ویدیو',en:'Video Factory',tr:'Video Fabrikası'},{fa:'تولید ویدیوی تبلیغاتی چندصحنه‌ای',en:'Multi-scene marketing videos',tr:'Çok sahneli tanıtım videoları'},'video factory ad تبلیغ'),
 m('gallery','studio','albums-outline','/gallery','studio:image',['content','general'],{fa:'گالری ساخته‌ها',en:'Creations gallery',tr:'Üretim galerisi'},{fa:'همهٔ تصاویر و ویدیوهای تو',en:'All your images and videos',tr:'Tüm görsel ve videoların'},'gallery media گالری'),
 // Business
 m('crm','business','briefcase-outline','/crm','business',['business','realestate'],{fa:'CRM و مشتریان',en:'CRM',tr:'CRM'},{fa:'مخاطبان، معاملات و پیگیری‌ها',en:'Contacts, deals and follow-ups',tr:'Kişiler, anlaşmalar ve takipler'},'crm customer lead مشتری معامله'),
 m('sales','business','trending-up-outline','/sales','preset',['business'],{fa:'مدیر فروش',en:'Sales Manager',tr:'Satış Yöneticisi'},{fa:'ایجنت فروش و تحلیل قیف',en:'Sales agent and funnel insight',tr:'Satış ajanı ve huni analizi'},'sales فروش'),
 m('lead-gen','business','magnet-outline','/lead-gen','screen:lead-gen',['business','realestate'],{fa:'جذب لید',en:'Lead Generation',tr:'Potansiyel Müşteri'},{fa:'پیدا کردن مشتری بالقوه',en:'Find potential customers',tr:'Potansiyel müşteri bul'},'lead leadgen لید'),
 m('call-center','business','call-outline','/voice-agent','business',['business','realestate'],{fa:'مرکز تماس هوشمند',en:'AI Call Center',tr:'Yapay Zekâ Çağrı Merkezi'},{fa:'تماس‌ها و نوبت‌ها',en:'Calls and appointments',tr:'Aramalar ve randevular'},'call voice agent receptionist تماس منشی'),
 m('agents','business','sparkles-outline','/agents','screen:agents',['business','content'],{fa:'ایجنت‌ها و اتوماسیون',en:'Agents and automation',tr:'Ajanlar ve otomasyon'},{fa:'کارهای تکراری را خودکار کن',en:'Automate repeat work',tr:'Tekrarlayan işleri otomatikleştir'},'agent automation workflow ایجنت اتوماسیون'),
 m('accounting','business','calculator-outline','/accounting','business',['business','realestate'],{fa:'حسابداری',en:'Accounting',tr:'Muhasebe'},{fa:'فاکتور، هزینه و گزارش مالی',en:'Invoices, expenses and reports',tr:'Fatura, gider ve raporlar'},'accounting invoice فاکتور حسابداری'),
 m('business-doctor','business','pulse-outline','/business-doctor','tool:business-doctor',['business'],{fa:'دکتر کسب‌وکار',en:'Business Doctor',tr:'İş Doktoru'},{fa:'عیب‌یابی و تحلیل کسب‌وکار',en:'Diagnose and analyse your business',tr:'İşini teşhis et ve analiz et'},'business doctor analysis تحلیل'),
 m('ceo','business','ribbon-outline','/ceo','preset',['business'],{fa:'مشاور مدیرعامل',en:'CEO Advisor',tr:'CEO Danışmanı'},{fa:'تصمیم‌های راهبردی',en:'Strategic decisions',tr:'Stratejik kararlar'},'ceo strategy مدیرعامل'),
 m('meeting','business','people-outline','/meeting','tool:meeting',['business'],{fa:'اتاق جلسه',en:'Meeting Room',tr:'Toplantı Odası'},{fa:'جلسه با تیم ایجنت‌ها',en:'Meet with an agent team',tr:'Ajan ekibiyle toplantı'},'meeting جلسه'),
 m('startup','business','rocket-outline','/startup/builder','preset',['business'],{fa:'استارتاپ‌ساز',en:'Startup Builder',tr:'Girişim Kurucu'},{fa:'از ایده تا طرح کسب‌وکار',en:'From idea to business plan',tr:'Fikirden iş planına'},'startup استارتاپ'),
 m('website-designer','business','globe-outline','/website-designer','tool:website-designer',['business','content'],{fa:'طراح وب‌سایت',en:'Website Designer',tr:'Web Sitesi Tasarımcısı'},{fa:'ساخت سایت با هوش مصنوعی',en:'Build a site with AI',tr:'Yapay zekâ ile site kur'},'website سایت'),
 // Marketing
 m('social','marketing','share-social-outline','/social','screen:social',['content','business','realestate'],{fa:'استودیوی شبکه‌های اجتماعی',en:'Social Media Studio',tr:'Sosyal Medya Stüdyosu'},{fa:'تقویم و تولید محتوا',en:'Content calendar and posts',tr:'İçerik takvimi ve gönderiler'},'social content محتوا'),
 m('instagram','marketing','logo-instagram','/social?tab=instagram','screen:instagram',['content','business'],{fa:'اینستاگرو',en:'InstaGrow',tr:'InstaGrow'},{fa:'مدیریت و انتشار اینستاگرام',en:'Instagram management and publishing',tr:'Instagram yönetimi ve yayın'},'instagram اینستاگرام'),
 m('seo','marketing','search-outline','/seo','tool:seo',['business','content'],{fa:'سئو',en:'SEO',tr:'SEO'},{fa:'تحلیل و بهینه‌سازی سایت',en:'Site analysis and optimisation',tr:'Site analizi ve optimizasyon'},'seo سئو'),
 m('seo-intelligence','marketing','analytics-outline','/seo/intelligence','screen:seo-intelligence',['business'],{fa:'هوش سئو',en:'SEO Intelligence',tr:'SEO Zekâsı'},{fa:'رتبه، بک‌لینک و دادهٔ واقعی',en:'Rankings, backlinks and real data',tr:'Sıralama, geri bağlantı ve gerçek veri'},'seo ranking backlink رتبه'),
 // Specialized
 m('real-estate','specialized','home-outline','/industry/real-estate','business',['realestate'],{fa:'املاک',en:'Real Estate',tr:'Emlak'},{fa:'فایل‌ها، مشتریان و ایجنت‌های املاک',en:'Listings, clients and property agents',tr:'İlanlar, müşteriler ve emlak ajanları'},'real estate property ملک املاک'),
 m('rentals','specialized','key-outline','/crm','business',['realestate','business'],{fa:'مدیریت اجاره',en:'Rental management',tr:'Kiralama yönetimi'},{fa:'نرخ‌ها، رزروها و مستأجران',en:'Rates, bookings and tenants',tr:'Fiyatlar, rezervasyonlar ve kiracılar'},'rental rent اجاره'),
 m('student','specialized','school-outline','/student','student',['student'],{fa:'فضای دانشجو',en:'Student',tr:'Öğrenci'},{fa:'درس، کوییز، برنامهٔ مطالعه و گروه‌ها',en:'Courses, quizzes, planner and groups',tr:'Dersler, testler, plan ve gruplar'},'student study quiz دانشجو درس'),
 m('learn','specialized','library-outline','/learn','screen:learn',['student','general'],{fa:'آکادمی',en:'Academy',tr:'Akademi'},{fa:'دوره‌ها و گواهی‌نامه',en:'Courses and certificates',tr:'Kurslar ve sertifikalar'},'academy learn course آکادمی دوره'),
 m('fitness','specialized','barbell-outline','/fitness','fitness',['fitness'],{fa:'آی‌فکر FIT',en:'AIFekr FIT',tr:'AIFekr FIT'},{fa:'برنامهٔ تمرین، مربی و ژورنال',en:'Workouts, coach and journal',tr:'Antrenman, koç ve günlük'},'fit fitness gym ورزش تمرین'),
 m('play','specialized','game-controller-outline','/play','screen:play',['general','student'],{fa:'بازی و چالش',en:'Play and challenges',tr:'Oyun ve meydan okumalar'},{fa:'بازی‌ها و امتیاز',en:'Games and points',tr:'Oyunlar ve puanlar'},'play game gamification بازی'),
 m('industry','specialized','grid-outline','/industry','screen:industry',['business','realestate'],{fa:'بسته‌های صنعتی',en:'Industry packs',tr:'Sektör paketleri'},{fa:'ابزارهای مخصوص صنف تو',en:'Tools for your industry',tr:'Sektörüne özel araçlar'},'industry pack صنعت'),
 m('business-ideas','specialized','bulb-outline','/tools/business-ideas','preset',['business','other'],{fa:'ایدهٔ کسب‌وکار',en:'Business Ideas',tr:'İş Fikirleri'},{fa:'ایده‌پردازی و ارزیابی',en:'Generate and assess ideas',tr:'Fikir üret ve değerlendir'},'idea ایده'),
 m('trading','specialized','stats-chart-outline','/tools/trading','preset',['business','other'],{fa:'تحلیل بازار',en:'Market Analysis',tr:'Pazar Analizi'},{fa:'تحلیل آموزشی بازار',en:'Educational market analysis',tr:'Eğitsel pazar analizi'},'market trading بازار'),
 m('trade','specialized','trending-up-outline','/tools/trading','tool:trade',['business','other'],{fa:'ترید آزمایشی',en:'Paper Trading',tr:'Kâğıt İşlem'},{fa:'بازار زنده، ماشین زمان و تمرین بدون پول واقعی',en:'Live market, time machine, no real money',tr:'Canlı piyasa, zaman makinesi, gerçek para yok'},'trade trading paper forex crypto ترید معامله بورس'),
 m('drop-shipping','specialized','cart-outline','/tools/drop-shipping','preset',['business','other'],{fa:'دراپشیپینگ',en:'Dropshipping',tr:'Stoksuz Satış'},{fa:'محصول و تأمین‌کننده',en:'Products and suppliers',tr:'Ürün ve tedarikçi'},'dropshipping'),
 m('math','specialized','calculator-outline','/tools/math','preset',['student'],{fa:'حل ریاضی',en:'Math Solver',tr:'Matematik Çözücü'},{fa:'حل گام‌به‌گام',en:'Step-by-step solutions',tr:'Adım adım çözüm'},'math ریاضی'),
 m('healthy-diet','specialized','nutrition-outline','/tools/healthy-diet','preset',['fitness'],{fa:'برنامهٔ غذایی',en:'Diet Plan',tr:'Diyet Planı'},{fa:'برنامهٔ تغذیهٔ آموزشی',en:'Educational meal plans',tr:'Eğitsel beslenme planı'},'diet food غذا رژیم'),
 // Assistants
 m('assistant-teacher','assistants','school-outline','/assistants/teacher','preset',['student'],{fa:'معلم',en:'Teacher',tr:'Öğretmen'},{fa:'دستیار آموزشی',en:'Learning assistant',tr:'Öğrenme asistanı'},'teacher معلم'),
 m('assistant-doctor','assistants','medkit-outline','/assistants/doctor','preset',['general'],{fa:'پزشک',en:'Doctor',tr:'Doktor'},{fa:'اطلاعات عمومی سلامت',en:'General health information',tr:'Genel sağlık bilgisi'},'doctor پزشک'),
 m('assistant-translator','assistants','language-outline','/assistants/translator','preset',['general','content'],{fa:'مترجم',en:'Translator',tr:'Çevirmen'},{fa:'ترجمهٔ روان',en:'Fluent translation',tr:'Akıcı çeviri'},'translate مترجم ترجمه'),
 m('assistant-cooking','assistants','restaurant-outline','/assistants/cooking','preset',['general'],{fa:'آشپز',en:'Chef',tr:'Şef'},{fa:'دستور پخت',en:'Recipes',tr:'Tarifler'},'cook chef آشپز'),
 m('assistant-fitness','assistants','fitness-outline','/assistants/fitness-coach','preset',['fitness'],{fa:'مربی بدنسازی',en:'Fitness Coach',tr:'Fitness Koçu'},{fa:'راهنمای تمرین',en:'Training guidance',tr:'Antrenman rehberi'},'coach مربی'),
 m('assistant-travel','assistants','airplane-outline','/assistants/travel-agent','preset',['general'],{fa:'مشاور سفر',en:'Travel Agent',tr:'Seyahat Acentesi'},{fa:'برنامهٔ سفر',en:'Trip planning',tr:'Seyahat planı'},'travel سفر'),
 m('assistant-code','assistants','code-slash-outline','/assistants/code-expert','preset',['other'],{fa:'کارشناس کد',en:'Code Expert',tr:'Kod Uzmanı'},{fa:'برنامه‌نویسی و دیباگ',en:'Coding and debugging',tr:'Kodlama ve hata ayıklama'},'code برنامه نویسی'),
 // Account
 m('credits','account','wallet-outline','/credits','profile',['general','content','business','student','realestate','fitness','other'],{fa:'اعتبار و اشتراک',en:'Credits and plan',tr:'Kredi ve plan'},{fa:'موجودی، مصرف و پلن',en:'Balance, usage and plan',tr:'Bakiye, kullanım ve plan'},'credit plan subscription اعتبار اشتراک'),
 m('referral','account','gift-outline','/referral','profile',['general','other'],{fa:'دعوت دوستان',en:'Invite friends',tr:'Arkadaş davet et'},{fa:'هدیهٔ اعتبار با دعوت',en:'Earn credits by inviting',tr:'Davetle kredi kazan'},'referral invite دعوت'),
];

export function moduleName(def:ModuleDef,locale:Locale){return def.name[locale];}

const fold=(value:string,locale:Locale)=>value.toLocaleLowerCase(locale==='tr'?'tr':'en').replace(/[ي]/g,'ی').replace(/[ك]/g,'ک').replace(/‌/g,' ').trim();

/** Matches every word of the query against names, blurbs and keywords in all languages, so a Persian user can type English and vice versa. */
export function searchModules(query:string,locale:Locale,list:readonly ModuleDef[]=modules):ModuleDef[]{
 const words=fold(query,locale).split(/\s+/).filter(Boolean);
 if(!words.length)return [...list];
 return list.filter(def=>{const hay=fold([def.id,def.keywords??'',...Object.values(def.name),...Object.values(def.blurb)].join(' '),locale);return words.every(w=>hay.includes(w));});
}

/** Puts modules matching the user's interests first (stable order otherwise). Never hides anything. */
export function rankForInterests(selected:readonly Interest[],list:readonly ModuleDef[]=modules):ModuleDef[]{
 if(!selected.length)return [...list];
 const score=(def:ModuleDef)=>def.interests.filter(i=>selected.includes(i)).length;
 return list.map((def,index)=>({def,index,score:score(def)})).sort((a,b)=>b.score-a.score||a.index-b.index).map(x=>x.def);
}

/** Recommended modules for Home: interest matches that aren't already in the priority row. */
export function recommended(selected:readonly Interest[],exclude:readonly string[],count=6):ModuleDef[]{
 const pool=modules.filter(def=>!exclude.includes(def.id)&&def.category!=='account'&&def.category!=='assistants');
 const ranked=selected.length?rankForInterests(selected,pool).filter(def=>def.interests.some(i=>selected.includes(i))):pool.filter(def=>def.native);
 return ranked.slice(0,count);
}

/** Opening prompt for modules that run as a focused FIKA chat on mobile (same chat API and credit rules as the web assistants). */
export const presetPrompts:Record<string,Text3>={
 sales:{fa:'به‌عنوان مدیر فروش کمکم کن قیف فروش و پیگیری مشتری‌هایم را بهتر کنم.',en:'Act as my sales manager and help me improve my funnel and follow-ups.',tr:'Satış yöneticim ol, huni ve takiplerimi iyileştirmeme yardım et.'},
 ceo:{fa:'به‌عنوان مشاور مدیرعامل در یک تصمیم راهبردی کمکم کن.',en:'Act as my CEO advisor and help me with a strategic decision.',tr:'CEO danışmanım ol, stratejik bir kararda yardım et.'},
 startup:{fa:'ایدهٔ استارتاپم را به یک طرح کسب‌وکار قدم‌به‌قدم تبدیل کن.',en:'Turn my startup idea into a step-by-step business plan.',tr:'Girişim fikrimi adım adım bir iş planına dönüştür.'},
 'business-ideas':{fa:'چند ایدهٔ کسب‌وکار متناسب با مهارت‌ها و بودجه‌ام پیشنهاد و ارزیابی کن.',en:'Suggest and assess business ideas that fit my skills and budget.',tr:'Becerilerime ve bütçeme uygun iş fikirleri öner ve değerlendir.'},
 trading:{fa:'یک تحلیل آموزشی بازار انجام بده (توصیهٔ سرمایه‌گذاری نیست).',en:'Give me an educational market analysis (not investment advice).',tr:'Eğitsel bir piyasa analizi yap (yatırım tavsiyesi değildir).'},
 'drop-shipping':{fa:'برای شروع دراپشیپینگ محصول و تأمین‌کننده پیدا کنم.',en:'Help me pick products and suppliers to start dropshipping.',tr:'Stoksuz satışa başlamak için ürün ve tedarikçi seçmeme yardım et.'},
 math:{fa:'این مسئلهٔ ریاضی را گام‌به‌گام حل کن:',en:'Solve this math problem step by step:',tr:'Bu matematik problemini adım adım çöz:'},
 'healthy-diet':{fa:'یک برنامهٔ غذایی آموزشی و سالم برای من بنویس.',en:'Write me an educational healthy meal plan.',tr:'Bana eğitsel, sağlıklı bir beslenme planı yaz.'},
 'assistant-teacher':{fa:'معلم من باش و این موضوع را ساده توضیح بده:',en:'Be my teacher and explain this simply:',tr:'Öğretmenim ol ve bunu basitçe açıkla:'},
 'assistant-doctor':{fa:'به‌عنوان راهنمای سلامت (نه جایگزین پزشک) دربارهٔ این علائم توضیح بده:',en:'As a health guide (not a doctor replacement), explain these symptoms:',tr:'Sağlık rehberi olarak (doktor yerine geçmez) bu belirtileri açıkla:'},
 'assistant-translator':{fa:'این متن را ترجمه کن:',en:'Translate this text:',tr:'Bu metni çevir:'},
 'assistant-cooking':{fa:'با مواد موجود در خانه‌ام یک دستور پخت پیشنهاد بده:',en:'Suggest a recipe with what I have at home:',tr:'Evdeki malzemelerle bir tarif öner:'},
 'assistant-fitness':{fa:'به‌عنوان مربی بدنسازی یک برنامهٔ تمرین برایم بنویس.',en:'As my fitness coach, write me a workout plan.',tr:'Fitness koçum olarak bana bir antrenman planı yaz.'},
 'assistant-travel':{fa:'برای سفرم برنامه‌ریزی کن:',en:'Plan my trip:',tr:'Seyahatimi planla:'},
 'assistant-code':{fa:'به‌عنوان کارشناس کد این مشکل برنامه‌نویسی را حل کن:',en:'As a code expert, solve this programming problem:',tr:'Kod uzmanı olarak bu programlama sorununu çöz:'},
};

export const homePriority=['chat','live','voice-studio','image'] as const;

export function webUrl(path:string,origin=process.env.EXPO_PUBLIC_WEB_URL||'https://aifekr.com'){
 if(!path.startsWith('/')||path.startsWith('//'))throw new Error('Module paths must be site-relative');
 return new URL(path,origin).toString();
}

const purposeInterest:Record<string,Interest>={personal:'general',student:'student',business:'business',fitness:'fitness',realestate:'realestate'};
/** Saved interests win; otherwise the single first-run purpose seeds them. */
export function effectiveInterests(saved:readonly Interest[]|undefined,purpose:string|undefined):Interest[]{
 if(saved)return [...saved];
 return purpose&&purposeInterest[purpose]?[purposeInterest[purpose]]:[];
}
