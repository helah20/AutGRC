/**
 * Language and direction.
 *
 * A small provider rather than a library: the application needs a lookup, a
 * plural rule and a document direction, and Intl already supplies the hard
 * part. Keys are dotted paths into the dictionaries in ./en.js and ./ar.js.
 *
 * Arabic is not a translation layer bolted onto an English product here. The
 * platform is built around Saudi frameworks — NCA ECC, CSCC, DCC, TCC, CCC,
 * OTCC, OSMACC and SAMA CSF — whose audiences read Arabic, so direction is a first-class part
 * of the layout rather than a mirrored afterthought.
 */

import { createContext, useContext, useMemo, useState, useEffect, useCallback } from 'react';
import en from './en.js';
import ar from './ar.js';
import { setFormatLocale } from '../lib/format.js';
import { setRequestLanguage } from '../lib/api.js';

const DICTIONARIES = { en, ar };

export const LANGUAGES = [
  { code: 'en', label: 'English', native: 'English', dir: 'ltr' },
  { code: 'ar', label: 'Arabic', native: 'العربية', dir: 'rtl' }
];

const STORAGE_KEY = 'autgrc-language';
const LanguageContext = createContext(null);

function readStored() {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored && DICTIONARIES[stored]) return stored;
  } catch { /* private mode, or storage disabled */ }
  // Fall back to the browser's preference before defaulting to English.
  const preferred = (navigator.languages || [navigator.language || 'en'])
    .map((tag) => String(tag).slice(0, 2).toLowerCase())
    .find((code) => DICTIONARIES[code]);
  return preferred || 'en';
}

/** Walk a dotted key. Returns undefined rather than throwing on a miss. */
function lookup(dictionary, key) {
  return key.split('.').reduce((node, part) => (node == null ? undefined : node[part]), dictionary);
}

/**
 * Translate one key in a named language.
 *
 * Kept out of the provider so that a reader's interface language and the
 * language of what they are reading can differ. A document is approved in a
 * language and carries its own; the words a diagram supplies around that text
 * — "Yes", "No", "Start" — belong to the document, not to whoever opened it.
 * An Arabic Procedure viewed with an English interface was printing English
 * branch labels into Arabic decisions.
 *
 * A missing Arabic entry falls back to English rather than rendering a raw
 * key: a half-translated screen is usable, a screen of dotted paths is not.
 */
function translate(language, key, params) {
  let value = lookup(DICTIONARIES[language], key);
  if (value === undefined && language !== 'en') value = lookup(DICTIONARIES.en, key);
  if (value === undefined) {
    if (import.meta.env?.DEV) console.warn(`[i18n] missing key: ${key}`);
    // The last segment reads better than the whole path when something slips.
    return key.split('.').pop();
  }

  if (value && typeof value === 'object') {
    // A count may arrive already formatted, in Arabic-Indic digits.
    const count = Number(String(params?.count ?? '')
      .replace(/[\u0660-\u0669]/g, (d) => String('\u0660\u0661\u0662\u0663\u0664\u0665\u0666\u0667\u0668\u0669'.indexOf(d)))
      .replace(/[^\d.-]/g, ''));
    const category = Number.isFinite(count)
      ? new Intl.PluralRules(language).select(count)
      : 'other';
    value = value[category] ?? value.other ?? value.one ?? '';
  }

  if (!params) return value;
  return String(value).replace(/\{(\w+)\}/g, (match, name) => {
    if (params[name] === undefined) return match;
    // Plain numbers are written in the reader's digits.
    return typeof params[name] === 'number'
      ? new Intl.NumberFormat(language === 'ar' ? 'ar-SA-u-ca-gregory' : 'en-GB',
        { useGrouping: Math.abs(params[name]) >= 10000 }).format(params[name])
      : String(params[name]);
  });
}

/**
 * A translator bound to one language, for content whose language is a property
 * of the content rather than of the reader.
 */
export function translatorFor(language) {
  const code = DICTIONARIES[language] ? language : 'en';
  return (key, params) => translate(code, key, params);
}

export function LanguageProvider({ children }) {
  const [language, setLanguageState] = useState(readStored);
  const dir = LANGUAGES.find((l) => l.code === language)?.dir || 'ltr';
  // Set during render, before any child formats a date in this language.
  setFormatLocale(language);
  setRequestLanguage(language);

  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = dir;
    try { localStorage.setItem(STORAGE_KEY, language); } catch { /* nothing to do */ }
  }, [language, dir]);

  const setLanguage = useCallback((code) => {
    if (DICTIONARIES[code]) setLanguageState(code);
  }, []);

  /**
   * Translate. `params` fills {placeholders}; `params.count` also selects a
   * plural form when the entry is an object keyed by Intl plural category.
   *
   * A missing Arabic entry falls back to English rather than rendering a raw
   * key: a half-translated screen is usable, a screen of dotted paths is not.
   */
  const t = useCallback((key, params) => translate(language, key, params), [language]);

  /** Numbers and dates in the reader's own locale. */
  const locale = language === 'ar' ? 'ar-SA-u-ca-gregory' : 'en-GB';
  const formatNumber = useCallback(
    (value, options) => new Intl.NumberFormat(locale, options).format(Number(value) || 0),
    [locale]
  );
  /** A whole percentage: "١٠٠٪" in Arabic, "100%" in English. */
  const formatPercent = useCallback(
    (value) => new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 }).format((Number(value) || 0) / 100),
    [locale]
  );

  const value = useMemo(() => ({
    language, dir, locale, setLanguage, t, formatNumber, formatPercent,
    isRtl: dir === 'rtl',
    languages: LANGUAGES
  }), [language, dir, locale, setLanguage, t, formatNumber, formatPercent]);

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useI18n() {
  const ctx = useContext(LanguageContext);
  if (!ctx) throw new Error('useI18n must be used inside LanguageProvider');
  return ctx;
}

/** Shorthand for the common case of needing only the translate function. */
export function useT() {
  return useI18n().t;
}
