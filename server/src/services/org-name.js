/**
 * The organisation's name in a document's language.
 *
 * The organisation records its name in English and, optionally, in Arabic.
 * An Arabic document uses the Arabic name when there is one; everything else
 * uses the English name. Without an Arabic name an Arabic document keeps the
 * English one rather than inventing a translation of a legal name.
 */
export function orgNameFor(org, language = 'en', fallback = '') {
  const arabic = language === 'ar' ? String(org?.org_name_ar || '').trim() : '';
  return arabic || org?.org_name || org?.orgName || fallback;
}
