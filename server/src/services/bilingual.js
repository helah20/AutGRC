/**
 * One document, two languages.
 *
 * A generated document is produced in Arabic and English together, as two
 * linked records (documents.translation_of). This keeps them one document in
 * practice:
 *
 * - An edit to a section reaches the same section in the other language. When
 *   the editor supplies both texts, both are saved. When a language model is
 *   configured, it translates the edit. Otherwise the other section is marked
 *   as awaiting translation, so the gap is visible rather than silent: the
 *   platform's own engine writes both languages from its knowledge base, but
 *   it cannot translate wording a person wrote.
 * - A section added or removed is added to or removed from both.
 * - A lifecycle transition moves both, so the Arabic text is never approved
 *   while the English is still a draft, or the reverse.
 */

import { q, nowIso, toJson } from '../db/index.js';
import { id } from '../utils/ids.js';
import { sanitiseHtml } from './html.js';
import { translateHtml } from './ai.js';

const OTHER = { ar: 'en', en: 'ar' };
export const otherLanguage = (lang) => OTHER[lang || 'en'] || 'ar';

/** The same document in its other language, if it has one. */
export function counterpartOf(doc) {
  if (!doc) return null;
  return q.get(
    `SELECT * FROM documents
      WHERE id != ? AND language = ? AND doc_type = ? AND status != 'retired'
        AND (translation_of = ? OR id = ? OR (translation_of IS NOT NULL AND translation_of = ?))
      ORDER BY created_at LIMIT 1`,
    doc.id, otherLanguage(doc.language), doc.doc_type, doc.id, doc.translation_of || '', doc.translation_of || ''
  ) || null;
}

const editable = (doc) => doc && !['published', 'retired'].includes(doc.status);

/**
 * Carry a section edit to the other language.
 * Returns what happened to the counterpart: 'saved' (the editor wrote it),
 * 'translated' (a model wrote it), 'needs_translation', or null (no counterpart).
 */
export async function propagateSectionEdit({ doc, section, body, counterpartBody, user }) {
  const other = counterpartOf(doc);
  if (!other || !editable(other)) return null;
  const at = nowIso();
  const target = q.get('SELECT * FROM document_sections WHERE document_id = ? AND section_key = ?', other.id, section.section_key);
  // The edited section matches its counterpart again once both are written.
  q.run('UPDATE document_sections SET sync_status = NULL WHERE id = ?', section.id);

  let text = null;
  let status = null;
  if (counterpartBody !== undefined) {
    text = sanitiseHtml(counterpartBody);
  } else {
    text = await translateHtml({ html: body, to: other.language, userId: user?.id, scopeId: other.id });
    status = text ? 'machine_translated' : 'needs_translation';
  }

  if (!target) {
    // The other language lacks the section: create it, so the two stay parallel.
    const max = q.get('SELECT COALESCE(MAX(position), -1) AS p FROM document_sections WHERE document_id = ? AND position < 900', other.id).p;
    q.run(
      `INSERT INTO document_sections (id, document_id, section_key, heading, body, position, provenance, source_refs, sync_status, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      id('sec'), other.id, section.section_key, section.heading, text || '', max + 1, 'user_input', toJson([]),
      text && status !== 'machine_translated' ? null : status, at, at
    );
  } else if (target.locked) {
    return 'locked';
  } else if (text) {
    // Written by a person, or translated from what a person wrote: either
    // way it is no longer the generated text, so a refresh keeps it.
    q.run('UPDATE document_sections SET body = ?, provenance = ?, sync_status = ?, updated_at = ? WHERE id = ?',
      text, 'user_input', status === 'machine_translated' ? status : null, at, target.id);
  } else {
    q.run('UPDATE document_sections SET sync_status = ?, updated_at = ? WHERE id = ?', 'needs_translation', at, target.id);
  }
  q.run('UPDATE documents SET updated_at = ? WHERE id = ?', at, other.id);
  return counterpartBody !== undefined ? 'saved' : (text ? 'translated' : 'needs_translation');
}

/** Add a section to the other language too, awaiting its text. */
export function mirrorSectionAdd({ doc, sectionKey, heading, afterKey }) {
  const other = counterpartOf(doc);
  if (!other || !editable(other)) return;
  if (q.get('SELECT id FROM document_sections WHERE document_id = ? AND section_key = ?', other.id, sectionKey)) return;
  const anchor = afterKey ? q.get('SELECT position FROM document_sections WHERE document_id = ? AND section_key = ?', other.id, afterKey) : null;
  const max = q.get('SELECT COALESCE(MAX(position), -1) AS p FROM document_sections WHERE document_id = ? AND position < 900', other.id).p;
  const position = anchor ? anchor.position + 1 : max + 1;
  const at = nowIso();
  q.run('UPDATE document_sections SET position = position + 1 WHERE document_id = ? AND position >= ? AND position < 900', other.id, position);
  q.run(
    `INSERT INTO document_sections (id, document_id, section_key, heading, body, position, provenance, source_refs, sync_status, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    id('sec'), other.id, sectionKey, heading, '', position, 'user_input', toJson([]), 'needs_translation', at, at
  );
}

/** Remove a section from the other language too. */
export function mirrorSectionRemove({ doc, sectionKey }) {
  const other = counterpartOf(doc);
  if (!other || !editable(other)) return;
  q.run('DELETE FROM document_sections WHERE document_id = ? AND section_key = ? AND locked = 0', other.id, sectionKey);
}

/** Put the other language's sections in the same order. */
export function mirrorSectionOrder({ doc }) {
  const other = counterpartOf(doc);
  if (!other || !editable(other)) return;
  const order = q.all('SELECT section_key, position FROM document_sections WHERE document_id = ? AND position < 900', doc.id);
  for (const { section_key: key, position } of order) {
    q.run('UPDATE document_sections SET position = ? WHERE document_id = ? AND section_key = ?', position, other.id, key);
  }
}

/**
 * Move the other language through the same transition, when it stands where
 * this one stood. Its approval record names the same person and decision.
 */
export function mirrorTransition({ doc, from, to, fields, approval }) {
  const other = counterpartOf(doc);
  if (!other || other.status !== from) return null;
  q.run(
    'UPDATE documents SET status = ?, version = ?, effective_date = ?, review_date = ?, retired_date = ?, updated_at = ? WHERE id = ?',
    to, fields.version, fields.effective_date, fields.review_date, fields.retired_date, fields.updated_at, other.id
  );
  q.run(
    `INSERT INTO document_approvals (id, document_id, action, from_status, to_status, actor_id, actor_name, actor_role, comment, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
    id('apr'), other.id, approval.action, from, to, approval.actorId, approval.actorName, approval.actorRole, approval.comment, fields.updated_at
  );
  return other;
}

/** How many sections of a document still wait for their translation. */
export function pendingTranslations(documentId) {
  return q.get("SELECT COUNT(*) AS n FROM document_sections WHERE document_id = ? AND sync_status = 'needs_translation'", documentId).n;
}
