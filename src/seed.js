function daysFromNow(days, hour = 10) {
  const d = new Date(Date.now() + days * 86400000);
  d.setHours(hour, 0, 0, 0);
  return d.toISOString();
}

function seed() {
  const users = [
    { id: 'u_admin', username: 'admin', password: '123456', name: 'مصلحة الإشراف الأكاديمي', role: 'admin' },
    { id: 'u_sup1', username: 'boussanan', password: '123456', name: 'بوسنان بكير', role: 'supervisor', title: 'أستاذ محاضر — قسم علم النفس' },
    { id: 'u_sup2', username: 'bichi', password: '123456', name: 'بيشي اسماعيل', role: 'supervisor', title: 'أستاذ مساعد — قسم علم النفس' },
    { id: 'u_std1', username: 'nour', password: '123456', name: 'ستي نور الهدى', role: 'student', track: 'startup', groupId: 'g1' },
    { id: 'u_std2', username: 'ahmed', password: '123456', name: 'أحمد بنعلي', role: 'student', track: 'startup', groupId: 'g1' },
    { id: 'u_std3', username: 'sara', password: '123456', name: 'سارة ماحي', role: 'student', track: 'licence', groupId: null },
    { id: 'u_lib', username: 'library', password: '123456', name: 'مكتبة جامعة غرداية', role: 'library' },
  ];

  const assignments = [
    { studentId: 'u_std1', supervisorId: 'u_sup1' },
    { studentId: 'u_std2', supervisorId: 'u_sup1' },
    { studentId: 'u_std3', supervisorId: 'u_sup2' },
  ];

  const chapters = [
    {
      id: 'c1', studentId: 'u_std1', title: 'الفصل الأول: الإطار النظري للدراسة',
      content: 'تناول هذا الفصل إشكالية الدراسة وتساؤلاتها وأهدافها ومفاهيمها والدراسات السابقة...',
      status: 'approved', version: 1,
      feedback: 'عمل ممتاز أستاذتي، الإشكالية مدعومة بالدراسات السابقة. يمكنك الانتقال إلى الفصل الثاني.',
      createdAt: daysFromNow(-30), updatedAt: daysFromNow(-20), submittedAt: daysFromNow(-22),
    },
    {
      id: 'c2', studentId: 'u_std1', title: 'الفصل الثاني: الإشراف الأكاديمي — ماهيته وصعوباته',
      content: 'تم التطرق إلى ماهية الإشراف العلمي وأهمية وصعوباته وأليات تجويده...',
      status: 'corrections', version: 2,
      feedback: 'يرجى توضيح تساؤلات الدراسة أكثر وربطها بمحاور الفصل، وتدقيق التوثيق وفق APA 7.',
      createdAt: daysFromNow(-12), updatedAt: daysFromNow(-3), submittedAt: daysFromNow(-4),
    },
    {
      id: 'c3', studentId: 'u_std3', title: 'الفصل الأول: مقدمة عامة',
      content: 'أهمية البحث العلمي في تكوين الكفاءات الجامعية...',
      status: 'submitted', version: 1,
      feedback: '', createdAt: daysFromNow(-6), updatedAt: daysFromNow(-2), submittedAt: daysFromNow(-2),
    },
  ];

  const messages = [
    { id: 'msg1', fromId: 'u_sup1', toId: 'u_std1', text: 'السلام عليكم نور الهدى، هل تقدمتم في إنجاز الفصل الثاني؟', createdAt: daysFromNow(-2, 9), readBy: ['u_std1'] },
    { id: 'msg2', fromId: 'u_std1', toId: 'u_sup1', text: 'وعليكم السلام أستاذ، نعم أرسلت النسخة للمراجعة عبر المنصة.', createdAt: daysFromNow(-2, 10), readBy: ['u_sup1'] },
    { id: 'msg3', fromId: 'u_sup1', toId: 'u_std1', text: 'استلمتها، س أضع ملاحظاتي عليكِ اليوم. لا تنسي دليل APA 7.', createdAt: daysFromNow(-1, 14), readBy: [] },
  ];

  const meetings = [
    {
      id: 'm1', studentId: 'u_std1', supervisorId: 'u_sup1',
      title: 'جلسة إشرافية — مراجعة الفصل الثاني', date: daysFromNow(3, 11),
      mode: 'حضوري', location: 'مكتب المشرف، الطابق الثاني', status: 'pending',
      createdAt: daysFromNow(-1),
    },
    {
      id: 'm2', studentId: 'u_std3', supervisorId: 'u_sup2',
      title: 'مناقشة تقدم مشروع التخرج', date: daysFromNow(6, 10),
      mode: 'عن بعد', location: 'رابط جلسة Vizio', status: 'confirmed',
      createdAt: daysFromNow(-4),
    },
  ];

  const documentTemplates = [
    {
      id: 't1', name: 'ترخيص التربص الميداني',
      description: 'نموذج طلب ترخيص القيام بالتربص الميداني ضمن إنجاز المذكرة.',
      body: 'الجمهورية الجزائرية الديمقراطية الشعبية\nجامعة غرداية — كلية العلوم الاجتماعية والإنسانية\n\nطلب ترخيص تربص ميداني\n\nالاسم واللقب: ....................\nالقسم: علم النفس وعلوم التربية\nعنوان المذكرة: ....................\nالأستاذ المشرف: ....................\nالهيئة المستقبلة للتربص: ....................\nالمدة المقترحة: ....................\n\nالإمضاء: ....................',
    },
    {
      id: 't2', name: 'شهادة إنجاز التربص الميداني',
      description: 'شهادة تسلمها الهيئة المستقبلية بعد إنجاز التربص الميداني.',
      body: 'شهادة إنجاز تربص ميداني\n\nنشهد نحن، هيئة ....................، بأن الطالبة/الطالب .................... أنجز تربصًا ميدانيًا فى إطار إعداد مذكرته من تاريخ .................... إلى تاريخ .....................\n\nإمضاء الهيئة: ....................',
    },
    {
      id: 't3', name: 'طلب تكليف بالإشراف على مذكرة',
      description: 'نموذج موجه إلى إدارة القسم لتكليف أستاذ بالإشراف.',
      body: 'إلى السيد رئيس قسم علم النفس وعلوم التربية\n\nالموضوع: طلب تكليف بالإشراف على مذكرة تخرج\n\nأنا الأستاذ/ة .................... أتقدم بطلب الإشراف على مذكرة الطالبة/الطالب .................... بعنون: ....................\n\nالإمضاء: ....................',
    },
    {
      id: 't4', name: 'بطاقة تعريف الطالب الباحث',
      description: 'بطاقة تعريفية تجمع بيانات الطالب ومشروعه البحثي.',
      body: 'بطاقة تعريف الطالب الباحث\n\nالاسم واللقب: ....................\nتاريخ ومكان الميلاد: ....................\nالسنة الدراسية: ....................\nعنوان البحث: ....................\nالإشكالية: ....................\nالأستاذ المشرف: ....................',
    },
  ];

  const documentRequests = [
    { id: 'd1', studentId: 'u_std1', templateId: 't1', status: 'pending', note: 'أرجو الترخيص للتربص الميداني بقسم علم النفس.', certificationCode: null, createdAt: daysFromNow(-2), validatedAt: null },
  ];

  const references = [
    { id: 'r1', title: 'تقييم أداء الأستاذ الجامعي في مجال الإشراف على الرسائل العلمية من وجهة نظر طلاب الدراسات العليا', authors: 'أبو دف، محمود خليل', year: 2002, source: 'مجلة القراءة والمعرفة، مصر', type: 'مقال' },
    { id: 'r2', title: 'دراسة تقويمية لدور المشرف الأكاديمي في الإشراف والمتابعة على مشاريع تخرج الطلبة', authors: 'دياب، رزق سهيل', year: 2015, source: 'جامعة القدس المفتوحة', type: 'دراسة' },
    { id: 'r3', title: 'صعوبات إعداد مشروع التخرج التي واجهت طلبة قسم الإرشاد النفسي', authors: 'حمشو، أحمد', year: 2024, source: 'مجلة العلوم النفسية والتربوية، سوريا', type: 'مقال' },
    { id: 'r4', title: 'صعوبات الإشراف الأكاديمي من وجهة نظر الطلبة المقبلين على التخرج طورلي ليسانس وماستر', authors: 'كروعة، نجاة؛ مساد، سارة', year: 2022, source: 'مذكرة ماستر غير منشورة، تيارت', type: 'مذكرة' },
    { id: 'r5', title: 'رؤية تطورية لدور المشرف الأكاديمي على الرسائل العلمية والبحوث التكميلية', authors: 'بن فالح السكران، عبد الله', year: 2016, source: 'مجلة علوم التربية، السعودية', type: 'مقال' },
    { id: 'r6', title: 'أبرز المعوقات التي تحد من إجراء البحوث العلمية في التعليم العالي بالجزائر', authors: 'تليوانت، عقيلة', year: 2018, source: 'مجلة المفكر للدراسات القانونية والسياسية', type: 'مقال' },
  ];

  const calendarEvents = [
    { id: 'e1', title: 'آخر أجل لإيداع فصول المذكرة', date: daysFromNow(20), description: 'إيداع النسخ النهائية للفصول عبر المنصة قبل غلق الرزنامة.' },
    { id: 'e2', title: 'فترة مناقصات مذكرات التخرج', date: daysFromNow(45), description: 'الرزنامة الرسمية للمناقصات تحدد لاحقًا من طرف الإدارة.' },
    { id: 'e3', title: 'تسليم تراخيص التربص الميداني', date: daysFromNow(10), description: 'إيداع طلبات تراخيص التربص لدى مصلحة الإشراف الأكاديمي.' },
  ];

  const groups = [
    { id: 'g1', name: 'فريق بوصلة — مؤسسة ناشئة', topic: 'تطبيق BOUSSALA لتخفيف صعوبات التواصل في الإشراف الأكاديمي', studentIds: ['u_std1', 'u_std2'], supervisorId: 'u_sup1', createdAt: daysFromNow(-25) },
  ];

  const groupTasks = [
    { id: 'tk1', groupId: 'g1', title: 'تعبئة كتل نموذج العمل التجاري BMC', assigneeId: 'u_std1', dueDate: daysFromNow(7), done: false },
    { id: 'tk2', groupId: 'g1', title: 'تجميع المراجع والدراسات السابقة', assigneeId: 'u_std2', dueDate: daysFromNow(5), done: true },
    { id: 'tk3', groupId: 'g1', title: 'تحضير العرض التقديمي للمشروع', assigneeId: 'u_std2', dueDate: daysFromNow(12), done: false },
  ];

  const groupMessages = [
    { id: 'gm1', groupId: 'g1', fromId: 'u_std1', text: 'السلام عليكم، تم توزيع مهام الفوج، بالتوفيق للجميع.', createdAt: daysFromNow(-3, 16), readBy: [] },
    { id: 'gm2', groupId: 'g1', fromId: 'u_sup1', text: 'بالتوفيق، تذكروا احترام آجال تسليم الأقسام.', createdAt: daysFromNow(-3, 17), readBy: [] },
  ];

  const bmc = [
    {
      id: 'bmc1', groupId: 'g1',
      blocks: {
        customerSegments: 'الطلبة المقبلون على التخرج، الأساتذة المشرفون، إدارات الأقسام، مكتبات الجامعات.',
        valuePropositions: 'منصة موحدة تلغي التشتت التواصلي وتجمع كل أدوات الإشراف الأكاديمي في مكان واحد.',
        channels: 'تطبيق ويب متجاوب بواجهة عربية، accessible من الحاسوب والهاتف.',
        customerRelationships: 'فضاء تواصل رسمي، متابعة صوتية، تغذية راجعة دورية.',
        revenueStreams: '',
        keyResources: 'فريق تقني، شراكة مع جامعة غرداية وحاضنة الأعمال.',
        keyActivities: 'تطوير المنصة، التكوين، المرافقة البيداغوجية.',
        keyPartners: '',
        costStructure: '',
      },
      updatedAt: daysFromNow(-2),
    },
  ];

  const evaluations = [
    { id: 'ev1', studentId: 'u_std1', supervisorId: 'u_sup1', period: 'السداسي الأول', score: 15, comment: 'تقدم جيد مع الحاجة إلى ضبط التوثيق وفق APA 7.', createdAt: daysFromNow(-15) },
  ];

  const apaGuide = [
    { title: 'النظام العام للمراجع APA 7', content: 'الترتيب الأبجدي حسب اسم المؤلف، ثم سنة النشر. نمط المؤلف: اللقب، الحرف الأول من الاسم. عنوان المقال بخط مائل (Italic) في المقالات المحكمة، وعنوان الفصل داخل كتاب بين علامتي تنصيص.' },
    { title: 'الاقتباس داخل النص', content: 'طريقة المؤلف-التاريخ: (أبو دف، 2002). اقتباس مباشر يحتوي على رقم الصفحة: (دياب، 2015، ص 107). اقتباس غير مباشر لا يحتاج رقم صفحة.' },
    { title: 'مقال في مجلة', content: 'المؤلف، ا. ا. (السنة). عنوان المقال. اسم المجلة، العدد(العدد)، الصفحات. مثال: أبو دف، م. خ. (2002). تقييم أداء الأستاذ الجامعي... مجلة القراءة والمعرفة، 17(1).' },
    { title: 'مذكرة أو أطروحة', content: 'المؤلف، ا. ا. (السنة). عنوان المذكرة (مذكرة ماستر غير منشورة). اسم المؤسسة.' },
    { title: 'كتاب', content: 'المؤلف، ا. ا. (السنة). عنوان الكتاب (الطبعة). الناشر.' },
  ];

  return {
    users, assignments, chapters, messages, meetings, documentTemplates,
    documentRequests, references, calendarEvents, groups, groupTasks,
    groupMessages, bmc, evaluations, apaGuide,
    sessions: {},
  };
}

module.exports = { seed, daysFromNow };
