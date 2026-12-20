'use strict';
/** مولّد مراجع APA 7 (بصيغة عربية). دوال نقية قابلة للاختبار. */

const AUTHOR_SEPARATOR = /[;؛]/;
const NAME_SEPARATOR = /[,،]/;

function parseAuthors(authors) {
  return String(authors).split(AUTHOR_SEPARATOR).map((a) => a.trim()).filter(Boolean).map((a) => {
    const parts = a.split(NAME_SEPARATOR);
    const last = (parts[0] || '').trim();
    const given = parts.slice(1).join(' ').trim();
    const initials = given.split(/\s+/).filter(Boolean).map((n) => `${Array.from(n)[0]}.`).join(' ');
    return { last, initials };
  });
}

function formatAuthors(authors) {
  return parseAuthors(authors).map(({ last, initials }) => (initials ? `${last}، ${initials}` : last)).join('؛ ');
}

/** الاقتباس داخل النص: مؤلف، مؤلفان (و)، ثلاثة فأكثر (وآخرون). */
function inTextCitation(authors, year) {
  const list = parseAuthors(authors);
  if (list.length === 0) return `(${year})`;
  if (list.length === 1) return `(${list[0].last}، ${year})`;
  if (list.length === 2) return `(${list[0].last} و${list[1].last}، ${year})`;
  return `(${list[0].last} وآخرون، ${year})`;
}

function formatCitation({ authors, year, title, source, type }) {
  const auth = formatAuthors(authors);
  const tail = source ? ` ${source}` : '';
  let citation;
  if (type === 'thesis') citation = `${auth} (${year}). ${title} (مذكرة غير منشورة).${tail}`;
  else citation = `${auth} (${year}). ${title}.${tail}`;
  return { citation: citation.trim(), inText: inTextCitation(authors, year) };
}

module.exports = { formatCitation, formatAuthors, inTextCitation, parseAuthors };
