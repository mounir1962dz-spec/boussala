'use strict';
/**
 * البيانات الأولية. لا كلمات مرور ثابتة هنا:
 *  - وضع العرض (BOUSSALA_DEMO_SEED): حسابات تجريبية بكلمة مرور من BOUSSALA_DEMO_PASSWORD،
 *    وإن لم تُضبط تُولَّد عشوائياً وتُطبع مرة واحدة في الطرفية.
 *  - الإنتاج: حساب إدارة واحد فقط بكلمة مرور من BOUSSALA_ADMIN_PASSWORD أو عشوائية تُطبع مرة واحدة.
 */
const crypto = require('crypto');
const { CURRENT_VERSION } = require('./migrations');

const ALGIERS_UTC_OFFSET_HOURS = 1; // الجزائر UTC+1 بلا توقيت صيفي

/** يوم نسبي من الآن، عند ساعة محلية (بتوقيت الجزائر) محددة. */
function daysFromNow(days, hourLocal = 10) {
  const d = new Date(Date.now() + days * 86400000);
  d.setUTCHours(hourLocal - ALGIERS_UTC_OFFSET_HOURS, 0, 0, 0);
  return d.toISOString();
}

const DEMO_ACCOUNTS = [
  { username: 'nour', label: 'ستي نور الهدى — طالبة (مسار مؤسسة ناشئة)' },
  { username: 'ahmed', label: 'أحمد بنعلي — طالب' },
  { username: 'sara', label: 'سارة ماحي — طالبة' },
  { username: 'boussanan', label: 'بوسنان بكير — مشرف' },
  { username: 'bichi', label: 'بيشي اسماعيل — مشرف' },
  { username: 'admin', label: 'مصلحة الإشراف الأكاديمي — إدارة' },
  { username: 'library', label: 'مكتبة الجامعة' },
];

const documentTemplates = () => [
  {
    id: 't1', name: 'ترخيص التربص الميداني',
    description: 'نموذج طلب ترخيص القيام بالتربص الميداني ضمن إنجاز المذكرة.',
    body: 'الجمهورية الجزائرية الديمقراطية الشعبية\nجامعة غرداية — كلية العلوم الاجتماعية والإنسانية\n\nطلب ترخيص تربص ميداني\n\nالاسم واللقب: ....................\nالقسم: علم النفس وعلوم التربية\nعنوان المذكرة: ....................\nالأستاذ المشرف: ....................\nالهيئة المستقبلة للتربص: ....................\nالمدة المقترحة: ....................\n\nالإمضاء: ....................',
  },
  {
    id: 't2', name: 'شهادة إنجاز التربص الميداني',
    description: 'شهادة تسلمها الهيئة المستقبلة بعد إنجاز التربص الميداني.',
    body: 'شهادة إنجاز تربص ميداني\n\nنشهد نحن، هيئة ....................، بأن الطالبة/الطالب .................... أنجز تربصًا ميدانيًا في إطار إعداد مذكرته من تاريخ .................... إلى تاريخ .....................\n\nإمضاء الهيئة: ....................',
  },
  {
    id: 't3', name: 'طلب تكليف بالإشراف على مذكرة',
    description: 'نموذج موجه إلى إدارة القسم لتكليف أستاذ بالإشراف.',
    body: 'إلى السيد رئيس قسم علم النفس وعلوم التربية\n\nالموضوع: طلب تكليف بالإشراف على مذكرة تخرج\n\nأنا الأستاذ/ة .................... أتقدم بطلب الإشراف على مذكرة الطالبة/الطالب .................... بعنوان: ....................\n\nالإمضاء: ....................',
  },
  {
    id: 't4', name: 'بطاقة تعريف الطالب الباحث',
    description: 'بطاقة تعريفية تجمع بيانات الطالب ومشروعه البحثي.',
    body: 'بطاقة تعريف الطالب الباحث\n\nالاسم واللقب: ....................\nتاريخ ومكان الميلاد: ....................\nالسنة الدراسية: ....................\nعنوان البحث: ....................\nالإشكالية: ....................\nالأستاذ المشرف: ....................',
  },
];

const apaGuide = () => [
  { title: 'النظام العام للمراجع APA 7', content: 'الترتيب الأبجدي حسب اسم المؤلف، ثم سنة النشر. نمط المؤلف: اللقب، الحرف الأول من الاسم. عنوان المقال بخط مائل (Italic) في المقالات المحكمة، وعنوان الفصل داخل كتاب بين علامتي تنصيص.' },
  { title: 'الاقتباس داخل النص', content: 'طريقة المؤلف-التاريخ: (أبو دف، 2002). اقتباس مباشر يحتوي على رقم الصفحة: (دياب، 2015، ص 107). اقتباس غير مباشر لا يحتاج رقم صفحة.' },
  { title: 'مقال في مجلة', content: 'المؤلف، ا. ا. (السنة). عنوان المقال. اسم المجلة، المجلد(العدد)، الصفحات. مثال: أبو دف، م. خ. (2002). تقييم أداء الأستاذ الجامعي... مجلة القراءة والمعرفة، 17(1).' },
  { title: 'مذكرة أو أطروحة', content: 'المؤلف، ا. ا. (السنة). عنوان المذكرة (مذكرة ماستر غير منشورة). اسم المؤسسة.' },
  { title: 'كتاب', content: 'المؤلف، ا. ا. (السنة). عنوان الكتاب (الطبعة). الناشر.' },
];

function demoData(hash) {
  const u = (o) => ({ ...o, passwordHash: hash() });
  const users = [
    u({ id: 'u_admin', username: 'admin', name: 'مصلحة الإشراف الأكاديمي', role: 'admin' }),
    u({ id: 'u_sup1', username: 'boussanan', name: 'بوسنان بكير', role: 'supervisor', title: 'أستاذ محاضر — قسم علم النفس' }),
    u({ id: 'u_sup2', username: 'bichi', name: 'بيشي اسماعيل', role: 'supervisor', title: 'أستاذ مساعد — قسم علم النفس' }),
    u({ id: 'u_std1', username: 'nour', name: 'ستي نور الهدى', role: 'student', track: 'startup', groupId: 'g1' }),
    u({ id: 'u_std2', username: 'ahmed', name: 'أحمد بنعلي', role: 'student', track: 'startup', groupId: 'g1' }),
    u({ id: 'u_std3', username: 'sara', name: 'سارة ماحي', role: 'student', track: 'licence', groupId: null }),
    u({ id: 'u_lib', username: 'library', name: 'مكتبة جامعة غرداية', role: 'library' }),
  ];

  return {
    users,
    assignments: [
      { studentId: 'u_std1', supervisorId: 'u_sup1' },
      { studentId: 'u_std2', supervisorId: 'u_sup1' },
      { studentId: 'u_std3', supervisorId: 'u_sup2' },
    ],
    chapters: [
      {
        id: 'c1', studentId: 'u_std1', title: 'الفصل الأول: الإطار النظري للدراسة',
        content: 'تناول هذا الفصل إشكالية الدراسة وتساؤلاتها وأهدافها ومفاهيمها والدراسات السابقة...',
        status: 'approved', version: 1,
        feedback: 'عمل ممتاز، الإشكالية مدعومة بالدراسات السابقة. يمكنك الانتقال إلى الفصل الثاني.',
        createdAt: daysFromNow(-30), updatedAt: daysFromNow(-20), submittedAt: daysFromNow(-22),
      },
      {
        id: 'c2', studentId: 'u_std1', title: 'الفصل الثاني: الإشراف الأكاديمي — ماهيته وصعوباته',
        content: 'تم التطرق إلى ماهية الإشراف العلمي وأهميته وصعوباته وآليات تجويده...',
        status: 'corrections', version: 2,
        feedback: 'يرجى توضيح تساؤلات الدراسة أكثر وربطها بمحاور الفصل، وتدقيق التوثيق وفق APA 7.',
        createdAt: daysFromNow(-12), updatedAt: daysFromNow(-3), submittedAt: daysFromNow(-4),
      },
      {
        id: 'c3', studentId: 'u_std3', title: 'الفصل الأول: مقدمة عامة',
        content: 'أهمية البحث العلمي في تكوين الكفاءات الجامعية...',
        status: 'submitted', version: 1, feedback: '',
        createdAt: daysFromNow(-6), updatedAt: daysFromNow(-2), submittedAt: daysFromNow(-2),
      },
    ],
    messages: [
      { id: 'msg1', fromId: 'u_sup1', toId: 'u_std1', text: 'السلام عليكم نور الهدى، هل تقدمتِ في إنجاز الفصل الثاني؟', createdAt: daysFromNow(-2, 9), readBy: ['u_std1'] },
      { id: 'msg2', fromId: 'u_std1', toId: 'u_sup1', text: 'وعليكم السلام أستاذ، نعم أرسلت النسخة للمراجعة عبر المنصة.', createdAt: daysFromNow(-2, 10), readBy: ['u_sup1'] },
      { id: 'msg3', fromId: 'u_sup1', toId: 'u_std1', text: 'استلمتها، وسأضع ملاحظاتي عليها اليوم. لا تنسي دليل APA 7.', createdAt: daysFromNow(-1, 14), readBy: [] },
    ],
    meetings: [
      {
        id: 'm1', studentId: 'u_std1', supervisorId: 'u_sup1',
        title: 'جلسة إشرافية — مراجعة الفصل الثاني', date: daysFromNow(3, 11),
        mode: 'حضوري', location: 'مكتب المشرف، الطابق الثاني', status: 'pending',
        createdBy: 'u_std1', createdAt: daysFromNow(-1),
      },
      {
        id: 'm2', studentId: 'u_std3', supervisorId: 'u_sup2',
        title: 'مناقشة تقدم مشروع التخرج', date: daysFromNow(6, 10),
        mode: 'عن بعد', location: 'رابط جلسة Visio', status: 'confirmed',
        createdBy: 'u_std3', createdAt: daysFromNow(-4),
      },
    ],
    documentTemplates: documentTemplates(),
    documentRequests: [
      { id: 'd1', studentId: 'u_std1', templateId: 't1', status: 'pending', note: 'أرجو الترخيص للتربص الميداني بقسم علم النفس.', certificationCode: null, createdAt: daysFromNow(-2), validatedAt: null },
    ],
    references: [
      { id: 'r1', title: 'تقييم أداء الأستاذ الجامعي في مجال الإشراف على الرسائل العلمية من وجهة نظر طلاب الدراسات العليا', authors: 'أبو دف، محمود خليل', year: 2002, source: 'مجلة القراءة والمعرفة، مصر', type: 'مقال' },
      { id: 'r2', title: 'دراسة تقويمية لدور المشرف الأكاديمي في الإشراف والمتابعة على مشاريع تخرج الطلبة', authors: 'دياب، رزق سهيل', year: 2015, source: 'جامعة القدس المفتوحة', type: 'دراسة' },
      { id: 'r3', title: 'صعوبات إعداد مشروع التخرج التي واجهت طلبة قسم الإرشاد النفسي', authors: 'حمشو، أحمد', year: 2024, source: 'مجلة العلوم النفسية والتربوية، سوريا', type: 'مقال' },
      { id: 'r4', title: 'صعوبات الإشراف الأكاديمي من وجهة نظر الطلبة المقبلين على التخرج طوري ليسانس وماستر', authors: 'كروعة، نجاة؛ مساد، سارة', year: 2022, source: 'مذكرة ماستر غير منشورة، تيارت', type: 'مذكرة' },
      { id: 'r5', title: 'رؤية تطورية لدور المشرف الأكاديمي على الرسائل العلمية والبحوث التكميلية', authors: 'بن فالح السكران، عبد الله', year: 2016, source: 'مجلة علوم التربية، السعودية', type: 'مقال' },
      { id: 'r6', title: 'أبرز المعوقات التي تحد من إجراء البحوث العلمية في التعليم العالي بالجزائر', authors: 'تليوانت، عقيلة', year: 2018, source: 'مجلة المفكر للدراسات القانونية والسياسية', type: 'مقال' },
    ],
    calendarEvents: [
      { id: 'e1', title: 'آخر أجل لإيداع فصول المذكرة', date: daysFromNow(20, 9), description: 'إيداع النسخ النهائية للفصول عبر المنصة قبل غلق الرزنامة.' },
      { id: 'e2', title: 'فترة مناقشات مذكرات التخرج', date: daysFromNow(45, 9), description: 'الرزنامة الرسمية للمناقشات تحدد لاحقًا من طرف الإدارة.' },
      { id: 'e3', title: 'تسليم تراخيص التربص الميداني', date: daysFromNow(10, 9), description: 'إيداع طلبات تراخيص التربص لدى مصلحة الإشراف الأكاديمي.' },
    ],
    groups: [
      { id: 'g1', name: 'فريق بوصلة — مؤسسة ناشئة', topic: 'تطبيق BOUSSALA لتخفيف صعوبات التواصل في الإشراف الأكاديمي', studentIds: ['u_std1', 'u_std2'], supervisorId: 'u_sup1', createdAt: daysFromNow(-25) },
    ],
    groupTasks: [
      { id: 'tk1', groupId: 'g1', title: 'تعبئة كتل نموذج العمل التجاري BMC', assigneeId: 'u_std1', dueDate: daysFromNow(7, 12), done: false },
      { id: 'tk2', groupId: 'g1', title: 'تجميع المراجع والدراسات السابقة', assigneeId: 'u_std2', dueDate: daysFromNow(5, 12), done: true },
      { id: 'tk3', groupId: 'g1', title: 'تحضير العرض التقديمي للمشروع', assigneeId: 'u_std2', dueDate: daysFromNow(12, 12), done: false },
    ],
    groupMessages: [
      { id: 'gm1', groupId: 'g1', fromId: 'u_std1', text: 'السلام عليكم، تم توزيع مهام الفوج، بالتوفيق للجميع.', createdAt: daysFromNow(-3, 16), readBy: [] },
      { id: 'gm2', groupId: 'g1', fromId: 'u_sup1', text: 'بالتوفيق، تذكروا احترام آجال تسليم الأقسام.', createdAt: daysFromNow(-3, 17), readBy: [] },
    ],
    bmc: [
      {
        id: 'bmc1', groupId: 'g1',
        blocks: {
          customerSegments: 'الطلبة المقبلون على التخرج، الأساتذة المشرفون، إدارات الأقسام، مكتبات الجامعات.',
          valuePropositions: 'منصة موحدة تلغي التشتت التواصلي وتجمع كل أدوات الإشراف الأكاديمي في مكان واحد.',
          channels: 'تطبيق ويب متجاوب بواجهة عربية، متاح من الحاسوب والهاتف.',
          customerRelationships: 'فضاء تواصل رسمي، متابعة صوتية، تغذية راجعة دورية.',
          revenueStreams: '',
          keyResources: 'فريق تقني، شراكة مع جامعة غرداية وحاضنة الأعمال.',
          keyActivities: 'تطوير المنصة، التكوين، المرافقة البيداغوجية.',
          keyPartners: '',
          costStructure: '',
        },
        updatedAt: daysFromNow(-2),
      },
    ],
    evaluations: [
      { id: 'ev1', studentId: 'u_std1', supervisorId: 'u_sup1', period: 'السداسي الأول', score: 15, comment: 'تقدم جيد مع الحاجة إلى ضبط التوثيق وفق APA 7.', createdAt: daysFromNow(-15) },
    ],
    apaGuide: apaGuide(),
  };
}

const randomPassword = () => crypto.randomBytes(12).toString('base64url');

/**
 * @param {{hashSync:(pw:string)=>string, config:object}} deps
 * @returns {{data:object, notices:string[]}}
 */
function buildInitialData({ hashSync, config }) {
  const notices = [];
  const base = { schemaVersion: CURRENT_VERSION, sessions: {} };

  if (config.demoSeed) {
    const generated = !config.demoPassword;
    const password = config.demoPassword || randomPassword();
    const hash = () => hashSync(password);
    const data = { ...base, ...demoData(hash) };
    notices.push('تم إنشاء بيانات تجريبية (BOUSSALA_DEMO_SEED).');
    if (generated) {
      notices.push(`كلمة مرور جميع الحسابات التجريبية (تظهر هذه المرة فقط): ${password}`);
      notices.push('لتثبيتها: عيّن BOUSSALA_DEMO_PASSWORD قبل أول تشغيل.');
    }
    return { data, notices };
  }

  const generated = !config.adminPassword;
  const password = config.adminPassword || randomPassword();
  const admin = {
    id: 'u_admin', username: config.adminUsername, name: 'مصلحة الإشراف الأكاديمي', role: 'admin',
    passwordHash: hashSync(password), mustChangePassword: generated,
  };
  const empty = {
    users: [admin], assignments: [], chapters: [], messages: [], meetings: [], documentTemplates: documentTemplates(),
    documentRequests: [], references: [], calendarEvents: [], groups: [], groupTasks: [], groupMessages: [],
    bmc: [], evaluations: [], apaGuide: apaGuide(),
  };
  notices.push(`تم إنشاء حساب الإدارة «${admin.username}».`);
  if (generated) notices.push(`كلمة مرور مؤقتة (تظهر هذه المرة فقط، ويُطلب تغييرها عند أول دخول): ${password}`);
  return { data: { ...base, ...empty }, notices };
}

module.exports = { buildInitialData, DEMO_ACCOUNTS, daysFromNow };
