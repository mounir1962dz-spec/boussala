'use strict';

/** توحيد النص العربي للبحث: يزيل التشكيل والتطويل ويوحّد الألف والياء والتاء المربوطة. */
function normalizeArabic(input) {
  return String(input || '')
    .normalize('NFKC')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .toLowerCase();
}

module.exports = { normalizeArabic };
