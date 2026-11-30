/**
 * The titles a generated document names: roles, governance bodies, and the
 * people and teams a procedure step is given to.
 *
 * The platform's names for them ("Chief Information Security Officer",
 * "Cybersecurity Steering Committee") are placeholders for the organisation's
 * own. The organisation records its titles once, in both languages, and every
 * document uses them. A title the organisation has not confirmed is reported
 * as an assumption of the document rather than presented as its own.
 *
 * Each entry lists the wordings the knowledge base uses for it, so a mention
 * written into a sentence ("escalates to the CISO") is replaced as well as a
 * mention produced from the role record.
 */

import { ROLE_LIBRARY } from './roles.js';
import { arRole } from './ar/index.js';

/** Titles other than the role library that the knowledge base names in its text. */
const OTHER_TITLES = [
  { key: 'steering_committee', kind: 'body',
    en: ['Cybersecurity Steering Committee', 'Steering Committee'],
    ar: ['اللجنة الإشرافية للأمن السيبراني', 'اللجنة الإشرافية'] },
  { key: 'audit_committee', kind: 'body', en: ['Audit Committee'], ar: ['لجنة المراجعة'] },
  { key: 'change_advisory_board', kind: 'body',
    en: ['Change Advisory Board'], ar: ['مجلس المشورة للتغيير', 'مجلس استشارة التغيير'] },
  { key: 'authorizing_official', kind: 'role', en: ['Authorizing Official'], ar: ['صاحب الصلاحية'] },
  { key: 'information_owner', kind: 'role', en: ['Information Owner'], ar: ['مالك المعلومات'] },
  { key: 'risk_owner', kind: 'role', en: ['Risk Owner'], ar: ['مالك الخطر'] },
  { key: 'facility_owner', kind: 'role', en: ['Facility Owner'], ar: ['مالك المرفق'] },
  { key: 'document_owner', kind: 'role', en: ['Document Owner'], ar: ['مالك الوثيقة'] },
  { key: 'line_manager', kind: 'role', en: ['Line Manager'], ar: ['المدير المباشر'] },
  { key: 'development_team', kind: 'team', en: ['Development team'], ar: ['فريق التطوير'] }
];

/** Every title, the role library first. */
export const TITLE_CATALOGUE = [
  ...ROLE_LIBRARY.map((role) => {
    const ar = arRole(role.code);
    return {
      key: role.code,
      kind: 'role',
      category: role.category,
      // A one-word short name ("Architect") is too common a word to replace
      // wherever it appears; an acronym ("CISO") is not, and is matched.
      en: [...new Set([role.name, role.shortName].filter((v) => v && (v === role.name || /\s/.test(v) || /^[A-Z]{2,}$/.test(v))))],
      ar: [...new Set([ar?.name, ar?.shortName].filter((v) => v && (v === ar?.name || /\s/.test(v))))]
    };
  }),
  ...OTHER_TITLES
];

export const TITLE_INDEX = Object.fromEntries(TITLE_CATALOGUE.map((t) => [t.key, t]));

/** The platform's own wording of a title: its first variant. */
export const defaultTitle = (key, language = 'en') => TITLE_INDEX[key]?.[language === 'ar' ? 'ar' : 'en']?.[0] || key;

/** Only the titles the organisation actually wrote, keyed by catalogue key. */
export function cleanTitles(titles) {
  const out = {};
  for (const [key, value] of Object.entries(titles || {})) {
    if (!TITLE_INDEX[key] || !value) continue;
    const en = String(value.en || '').trim().slice(0, 120);
    const ar = String(value.ar || '').trim().slice(0, 120);
    if (en || ar) out[key] = { ...(en ? { en } : {}), ...(ar ? { ar } : {}) };
  }
  return out;
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const matchers = new Map();

/**
 * One pattern per language over every variant, longest first, so that "IT
 * Manager" inside a longer title is never replaced on its own, and a title the
 * organisation has not set is matched only to protect it.
 */
function matcherFor(language) {
  if (matchers.has(language)) return matchers.get(language);
  const variants = [];
  for (const title of TITLE_CATALOGUE) {
    for (const v of title[language === 'ar' ? 'ar' : 'en'] || []) variants.push({ text: v, key: title.key });
  }
  variants.sort((a, b) => b.text.length - a.text.length);
  const byText = new Map(variants.map((v) => [v.text, v.key]));
  const alternation = variants.map((v) => escapeRe(v.text)).join('|');
  // English matches whole words; Arabic allows the attached prefixes (و، ل، ب)
  // before a title and only stops a match running into a following word.
  const pattern = language === 'ar'
    ? new RegExp(`(${alternation})(?![\\u0621-\\u064A])`, 'g')
    : new RegExp(`(?<![A-Za-z])(${alternation})(?![A-Za-z])`, 'g');
  const matcher = { pattern, byText };
  matchers.set(language, matcher);
  return matcher;
}

/** Replace the platform's titles with the organisation's in plain text. */
export function applyTitlesToText(text, titles, language = 'en') {
  if (!text || !titles || !Object.keys(titles).length) return text;
  const lang = language === 'ar' ? 'ar' : 'en';
  const { pattern, byText } = matcherFor(lang);
  return String(text).replace(pattern, (match) => titles[byText.get(match)]?.[lang] || match);
}

/**
 * Replace titles in generated HTML: in text only, never inside a tag, and
 * never inside a quoted regulatory control, which is the publisher's wording.
 */
export function applyTitlesToHtml(html, titles, language = 'en') {
  if (!html || !titles || !Object.keys(titles).length) return html;
  return String(html)
    .split(/(<li class="subclause">[\s\S]*?<\/li>)/)
    .map((part, i) => (i % 2 === 1
      ? part
      : part.split(/(<[^>]+>)/).map((piece) => (piece.startsWith('<') ? piece : applyTitlesToText(piece, titles, language))).join('')))
    .join('');
}

/** The titles a domain's documents name, in catalogue order. */
export function titlesUsedBy(model, arabicText = '') {
  const text = `${JSON.stringify(model)} ${arabicText}`;
  return TITLE_CATALOGUE.filter((t) => (model.roles || []).includes(t.key)
    || t.en.some((v) => new RegExp(`(?<![A-Za-z])${escapeRe(v)}(?![A-Za-z])`).test(text))
    || t.ar.some((v) => text.includes(v)))
    .map((t) => t.key);
}
