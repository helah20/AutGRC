/**
 * The publisher's own wording of the regulatory controls a Policy cites.
 *
 * A Policy clause states the organisation's position in one sentence and cites
 * the regulator's controls it answers. A reader checking the Policy against the
 * regulation should not have to open the regulation: under each clause the
 * Policy carries every control it cites, in full, down to the subcontrols.
 *
 * The text comes from the catalogue, which holds the full wording only where
 * the organisation has imported its copy of the publication; the shipped rows
 * are identifiers and titles. A cited control without its text is reported, not
 * paraphrased, so the gap is visible rather than covered over.
 *
 * Regulations only. A standard's text (ISO) is licensed, and a framework's
 * guidance is not a legislative or regulatory obligation.
 */

import { q } from '../db/index.js';
import { FRAMEWORKS } from '../knowledge/index.js';

const naturalRef = (a, b) => a.ref.localeCompare(b.ref, undefined, { numeric: true });

/**
 * The catalogue rows of the regulations in scope, read once per build.
 * Returns { code: { rows: Map(ref -> row), children: Map(ref -> [row]) } }.
 */
export function loadRegulatoryText(frameworkCodes = []) {
  const codes = FRAMEWORKS
    .filter((f) => f.kind === 'regulation' && (!frameworkCodes.length || frameworkCodes.includes(f.code)))
    .map((f) => f.code);
  const out = {};
  for (const code of codes) {
    const rows = q.all(
      `SELECT r.ref, r.parent_ref, r.title, r.statement, r.statement_ar, r.level, r.source_status, r.applicability
         FROM framework_requirements r JOIN frameworks f ON f.id = r.framework_id
        WHERE f.code = ? AND f.edition_status != 'superseded'`, code);
    if (!rows.length) continue;
    // The shipped rows are reference metadata: a title, or a control's first
    // sentence. Only the publisher's text, imported or verified, is quoted.
    for (const r of rows) r.full = r.source_status !== 'reference' && Boolean(r.statement);
    const byRef = new Map(rows.map((r) => [r.ref, r]));
    const children = new Map();
    for (const r of rows) {
      const parent = r.parent_ref || (r.ref.includes('-') ? r.ref.replace(/-[^-]+$/, '') : null);
      if (!parent || parent === r.ref) continue;
      if (!children.has(parent)) children.set(parent, []);
      children.get(parent).push(r);
    }
    for (const list of children.values()) list.sort(naturalRef);
    out[code] = { rows: byRef, children };
  }
  return out;
}

/**
 * Every control a cited reference stands for, in order: the control and its
 * subcontrols, or, for a subdomain, each control within it.
 */
function expand(catalogue, ref) {
  const row = catalogue.rows.get(ref);
  const kids = catalogue.children.get(ref) || [];
  if (row?.full) return [row, ...kids.flatMap((k) => expandBelow(catalogue, k))];
  if (kids.length) return kids.flatMap((k) => expand(catalogue, k.ref));
  return [{ ref, title: row?.title || null, missing: true }];
}

function expandBelow(catalogue, row) {
  const kids = catalogue.children.get(row.ref) || [];
  return [row, ...kids.flatMap((k) => expandBelow(catalogue, k))];
}

/**
 * The regulatory controls under each clause of one Policy.
 *
 * A control is quoted once, beside its subcontrols, so a lead-in ("shall
 * include at least the following:") is never separated from the items it
 * introduces. Each control, with the subcontrols beneath it, goes under the
 * clause that cites it most directly: the clause naming the most of its refs,
 * the earlier clause on a tie. A clause citing a whole control otherwise
 * collects controls that belong to another clause's subject.
 *
 * Returns one list per requirement. Each item carries `parent`, the ref of the
 * quoted control it sits under in the same list, if any, so the Policy can
 * number subcontrols beneath their control (4.2.1.1).
 */
export function assignRegulatory(requirements, regulatory, language = 'en') {
  const lists = requirements.map(() => []);
  const groups = new Map(); // `${code} ${root}` -> { code, rows: Map(ref -> row), score: Map(i -> n), first }
  requirements.forEach((requirement, i) => {
    for (const [code, refs] of Object.entries(requirement.refs || {})) {
      const catalogue = regulatory?.[code];
      if (!catalogue) continue;
      const direct = new Set(refs);
      for (const cited of refs) {
        for (const row of expand(catalogue, cited)) {
          if (row.missing || !row.full) {
            const key = `${code} ${row.ref}`;
            if (!groups.has(key)) groups.set(key, { code, rows: new Map([[row.ref, row]]), score: new Map([[i, 1]]), first: i });
            continue;
          }
          const root = rootOf(catalogue, row);
          const key = `${code} ${root}`;
          if (!groups.has(key)) groups.set(key, { code, rows: new Map(), score: new Map(), first: i });
          const g = groups.get(key);
          g.rows.set(row.ref, row);
          // A subcontrol cited on its own keeps the control that introduces
          // it ("shall cover at least the following:"), without that control's
          // other subcontrols: "Patch management" alone is a fragment, and the
          // malware and clock-synchronisation items beside it in ECC 2-3-3
          // belong to other policies.
          for (let up = parentRow(catalogue, row); up?.full; up = parentRow(catalogue, up)) {
            if (!g.rows.has(up.ref)) g.rows.set(up.ref, up);
          }
          if (!g.score.has(i)) g.score.set(i, 0);
          if (direct.has(row.ref)) g.score.set(i, g.score.get(i) + 1);
        }
      }
    }
  });
  for (const g of groups.values()) {
    let owner = g.first;
    for (const [i, n] of g.score) if (n > (g.score.get(owner) || 0) || (n === g.score.get(owner) && i < owner)) owner = i;
    const rows = [...g.rows.values()].sort(naturalRef);
    for (const row of rows) {
      const item = quote(g.code, row, language);
      const parent = row.parent_ref || (row.ref.includes('-') ? row.ref.replace(/-[^-]+$/, '') : null);
      if (parent && g.rows.has(parent)) item.parent = parent;
      lists[owner].push(item);
    }
  }
  return lists;
}

function parentRow(catalogue, row) {
  const parentRef = row.parent_ref || (row.ref.includes('-') ? row.ref.replace(/-[^-]+$/, '') : null);
  return parentRef && parentRef !== row.ref ? catalogue.rows.get(parentRef) : null;
}

/** The topmost quoted control above a row: the control a subcontrol belongs to. */
function rootOf(catalogue, row) {
  let top = row;
  for (;;) {
    const parentRef = top.parent_ref || (top.ref.includes('-') ? top.ref.replace(/-[^-]+$/, '') : null);
    const parent = parentRef && parentRef !== top.ref ? catalogue.rows.get(parentRef) : null;
    if (!parent?.full) return top.ref;
    top = parent;
  }
}

function quote(code, row, language) {
  if (row.missing || !row.full) return { framework: code, ref: row.ref, missing: true };
  // A control published only in Arabic (CSCC-2:2026, NCNICC-1:2025, the
  // PDPL) is already the publisher's Arabic text.
  // Arabic words, not a stray Arabic-Indic digit in an English text
  // (SAMA-ITGF 3.8 carries one).
  const inArabic = /[\u0621-\u064A]{2,}/.test(row.statement || '');
  const arabic = language === 'ar' ? (row.statement_ar || (inArabic ? row.statement : null)) : null;
  // An English Policy does not quote Arabic mid-document; it names the
  // control and points to the Arabic edition, where it is quoted.
  if (language !== 'ar' && inArabic) return { framework: code, ref: row.ref, arabicOnly: true };
  return {
    framework: code,
    ref: row.ref,
    text: arabic || row.statement,
    applicability: row.applicability || null,
    // An Arabic Policy quoting a control the organisation holds only in
    // English says so, rather than presenting a translation as the text.
    englishOnly: language === 'ar' && !arabic
  };
}
