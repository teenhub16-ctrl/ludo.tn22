// ==========================================================================
// إعدادات الموقع: عند تغيير الدومين غيّري السطر التالي فقط ثم أعيدي البناء
// ==========================================================================
export const SITE_ORIGIN = 'https://ludotn.com'; // عنوان الموقع بدون شرطة في آخره
export const SITE_NAME = 'Ludotn'; // اسم الموقع الذي يظهر في العناوين
export const GAME_PATH = '/ludo/'; // مجلد اللعبة على الموقع

// عنوان كامل لصفحة من صفحات اللعبة، مثال: gameUrl('how-to-play/')
export const gameUrl = (subPath = ''): string => `${SITE_ORIGIN}${GAME_PATH}${subPath}`;

// وسم العنوان الأساسي للصفحة (يمنع تكرار الصفحات عند محركات البحث)
export const canonicalLink = (subPath = '') =>
  ({ tagName: 'link', rel: 'canonical', href: gameUrl(subPath) }) as const;

// وسم يطلب من محركات البحث عدم فهرسة الصفحة (للصفحات الوظيفية)
export const NO_INDEX = { name: 'robots', content: 'noindex, nofollow' } as const;

// روابط داخلية نسبية: تعمل مع أي دومين دون تعديل
export const HUB_URL = '/ludo-hub/';
export const DEPOSIT_URL = '/deposit-withdraw/';
export const API_START_URL = '/ludo-api/?action=start';
export const API_END_URL = '/ludo-api/?action=end';
// عنوان الخادم الأساسي لوضع الأونلاين
export const API_BASE_URL = '/ludo-api/';
// بوابة قراءة خفيفة جداً (لا تحمّل ووردبريس) للاستطلاع المتكرر
export const API_LITE_URL = '/ludo-api/poll.php';
