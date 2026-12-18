/**
 * The organisation's job titles: what they are, where each is used, and
 * carrying a change to every record that names one.
 */

import { q, nowIso, toJson, fromJson } from '../db/index.js';
import { DOMAIN_MODELS, DOMAIN_META, localisedModel } from '../knowledge/index.js';
import { TITLE_CATALOGUE, TITLE_INDEX, cleanTitles, defaultTitle, titlesUsedBy } from '../knowledge/titles.js';
import { refreshGeneratedDocuments } from './refresh.js';

let usage = null;
/** For each title, the domains whose documents name it. */
function titleUsage() {
  if (usage) return usage;
  usage = {};
  for (const key of Object.keys(DOMAIN_MODELS)) {
    const ar = localisedModel(key, 'ar');
    const arText = ar && ar.language === 'ar' ? JSON.stringify(ar) : '';
    for (const titleKey of titlesUsedBy(DOMAIN_MODELS[key], arText)) (usage[titleKey] ||= []).push(key);
  }
  return usage;
}

export function storedTitles() {
  return cleanTitles(fromJson(q.get('SELECT titles FROM org_profile WHERE id = 1')?.titles, {}));
}

/** Every title with the platform's wording, the organisation's, and where it is used. */
export function titleCatalogue() {
  const titles = storedTitles();
  const used = titleUsage();
  const domainName = Object.fromEntries(DOMAIN_META.map((d) => [d.key, d.name]));
  return TITLE_CATALOGUE.map((t) => ({
    key: t.key,
    kind: t.kind,
    category: t.category || null,
    platform: { en: defaultTitle(t.key, 'en'), ar: defaultTitle(t.key, 'ar') },
    organisation: titles[t.key] || {},
    confirmed: Boolean(titles[t.key]?.en && titles[t.key]?.ar),
    domains: (used[t.key] || []).map((key) => ({ key, name: domainName[key] || key }))
  })).filter((t) => t.domains.length);
}

/** The titles a domain's documents name, with the organisation's values. */
export function titlesForDomain(domainKey) {
  return titleCatalogue().filter((t) => t.domains.some((d) => d.key === domainKey));
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Replace each `from` with its `to`, longest first, in text outside tags and quoted controls. */
function replacePairs(text, pairs, language) {
  if (!text || !pairs.length) return text;
  const sorted = [...pairs].sort((a, b) => b.from.length - a.from.length);
  const map = new Map(sorted.map((p) => [p.from, p.to]));
  const alternation = sorted.map((p) => escapeRe(p.from)).join('|');
  const pattern = language === 'ar'
    ? new RegExp(`(${alternation})(?![\\u0621-\\u064A])`, 'g')
    : new RegExp(`(?<![A-Za-z])(${alternation})(?![A-Za-z])`, 'g');
  const plain = (s) => s.replace(pattern, (m) => map.get(m) ?? m);
  return String(text)
    .split(/(<li class="subclause[^"]*">[\s\S]*?<\/li>)/)
    .map((part, i) => (i % 2 ? part : part.split(/(<[^>]+>)/).map((x) => (x.startsWith('<') ? x : plain(x))).join('')))
    .join('');
}

/** What each changed title was called before and is called now, per language. */
function changePairs(before, after) {
  const pairs = { en: [], ar: [] };
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    for (const lang of ['en', 'ar']) {
      const was = before[key]?.[lang];
      const now = after[key]?.[lang] || defaultTitle(key, lang);
      // Before the organisation named it, the record used the platform's wordings.
      const froms = was ? [was] : (TITLE_INDEX[key]?.[lang] || []);
      for (const from of froms) if (from && from !== now) pairs[lang].push({ from, to: now });
    }
  }
  return pairs;
}

const languageOf = (text) => (/[؀-ۿ]/.test(text || '') ? 'ar' : 'en');

/**
 * Carry a change of titles to the records generated earlier: roles, RACI
 * columns, controls, and sections a person wrote. Generated sections are
 * rebuilt by the refresh, which also marks published documents as having an
 * update rather than changing an approved text.
 */
function syncRecords(pairs) {
  const swap = (text) => replacePairs(text, pairs[languageOf(text)], languageOf(text));
  let changed = 0;
  const update = (table, idCol, row, fields) => {
    const next = {};
    for (const f of fields) {
      if (typeof row[f] !== 'string') continue;
      const value = swap(row[f]);
      if (value !== row[f]) next[f] = value;
    }
    const keys = Object.keys(next);
    if (!keys.length) return;
    q.run(`UPDATE ${table} SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE ${idCol} = ?`, ...keys.map((k) => next[k]), row[idCol]);
    changed += 1;
  };
  for (const row of q.all('SELECT id, name, short_name, purpose, reporting_line, authority FROM roles')) update('roles', 'id', row, ['name', 'short_name', 'purpose', 'reporting_line', 'authority']);
  for (const row of q.all('SELECT id, label FROM raci_roles')) update('raci_roles', 'id', row, ['label']);
  for (const row of q.all('SELECT * FROM controls')) update('controls', 'id', row, ['name', 'description', 'requirement', 'implementation', 'responsible_role', 'accountable_role', 'kpi', 'risk']);
  // A section a person wrote keeps its wording, with the titles in it updated.
  // Published documents are approved text and are not changed here.
  for (const row of q.all(
    `SELECT s.id, s.heading, s.body FROM document_sections s JOIN documents d ON d.id = s.document_id
      WHERE s.provenance = 'user_input' AND d.status IN ('draft', 'under_review', 'under_revision')`
  )) update('document_sections', 'id', row, ['heading', 'body']);
  return changed;
}

/** Record the organisation's titles and bring every record into line. */
export function saveTitles(input) {
  const before = storedTitles();
  const after = cleanTitles(input);
  q.run('UPDATE org_profile SET titles = ?, updated_at = ? WHERE id = 1', toJson(after), nowIso());
  const records = syncRecords(changePairs(before, after));
  // Bringing documents into line with the new titles is what was asked for.
  const documents = refreshGeneratedDocuments({ rebuildDrafts: true });
  return { titles: after, records, documents };
}
