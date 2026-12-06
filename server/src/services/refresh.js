/**
 * Keeping generated documents in step with the platform.
 *
 * A generated document is a projection of the knowledge base: the domain
 * model, the framework catalogue and the document builders. When any of them
 * improves, documents generated earlier would otherwise keep the old text
 * until someone thought to generate them again. This rebuilds them.
 *
 * - No existing document changes on its own. At startup a document whose
 *   text would change is marked as having an update; a person applies it,
 *   one document at a time or all at once from the library.
 * - Applying it to a draft (draft, under review, under revision) rebuilds the
 *   draft in place, as a new draft version.
 * - A published document is a controlled record: applying the update opens a
 *   revision that goes through approval like any other.
 * - A deliberate organisation-wide change a person makes and confirms (the
 *   organisation's job titles) rebuilds drafts straight away, since bringing
 *   them into line is what was asked for.
 * - A section a person edited or locked is never overwritten.
 *
 * Each rebuild records a version first, so the previous text can be compared
 * and restored.
 */

import { q, nowIso, toJson, fromJson } from '../db/index.js';
import { id } from '../utils/ids.js';
import { DOMAIN_MODELS } from '../knowledge/index.js';
import { previewPackage } from './generator.js';
import { contentRevision } from './content-revision.js';

export { contentRevision };

const EDITABLE = new Set(['draft', 'under_review', 'under_revision']);
const CONTROLLED = new Set(['approved', 'published']);

function orgProfile() {
  const row = q.get('SELECT * FROM org_profile WHERE id = 1') || {};
  return {
    ...row,
    technology_env: fromJson(row.technology_env, []),
    data_classifications: fromJson(row.data_classifications, []),
    cloud_roles: fromJson(row.cloud_roles, []),
    titles: fromJson(row.titles, {}),
    applicable_frameworks: row.applicable_frameworks == null ? null : fromJson(row.applicable_frameworks, [])
  };
}

/** The document as the platform would generate it today, from what it was generated with. */
function rebuild(doc, org) {
  const meta = fromJson(doc.generation_meta, {});
  if (!meta.domain || !DOMAIN_MODELS[meta.domain]) return null;
  // The sources the organisation is subject to now, so adopting a framework
  // reaches documents already generated.
  const frameworkCodes = Array.isArray(org.applicable_frameworks) ? org.applicable_frameworks : (meta.frameworks || []);
  const built = previewPackage({
    domainKey: meta.domain,
    docTypes: [doc.doc_type],
    frameworkCodes,
    org,
    parameterOverrides: meta.parameterOverrides || {},
    language: meta.language || doc.language || 'en'
  }).documents[0];
  return built ? { built, meta, frameworkCodes } : null;
}

function snapshot(doc) {
  return {
    document: doc,
    sections: q.all('SELECT * FROM document_sections WHERE document_id = ? ORDER BY position', doc.id)
      .map((s) => ({ ...s, source_refs: fromJson(s.source_refs, []) }))
  };
}

/** The author recorded for a version the platform produced on its own. */
export const AUTO_AUTHOR = 'AutGRC automatic update';

function nextMinor(current) {
  const [maj, min] = String(current || '0.1').split('.').map(Number);
  return `${maj || 0}.${(min || 0) + 1}`;
}

const humanOwned = (section) => section.locked || section.provenance === 'user_input';

/** Replace a document's generated sections with the rebuilt ones. Returns the count changed. */
function apply(doc, built, meta, frameworkCodes, user) {
  const at = nowIso();
  const existing = q.all('SELECT * FROM document_sections WHERE document_id = ?', doc.id);
  const byKey = new Map(existing.map((s) => [s.section_key, s]));
  const incoming = built.sections.map((s, position) => ({ ...s, position }));
  if (built.flow) incoming.push({ key: '_flow', heading: 'Process Flow (data)', body: toJson(built.flow), provenance: 'procedure', sourceRefs: [], position: 999 });

  const changes = incoming.filter((s) => {
    const old = byKey.get(s.key);
    return !old || (!humanOwned(old) && (old.body !== s.body || old.heading !== s.heading));
  });
  const keys = new Set(incoming.map((s) => s.key));
  const removed = existing.filter((s) => !keys.has(s.section_key) && !humanOwned(s));
  if (!changes.length && !removed.length) return 0;

  // Keep the text being replaced, unless a version row already holds it: the
  // history should not list the same version twice.
  const held = q.get('SELECT id FROM document_versions WHERE document_id = ? AND version = ?', doc.id, doc.version);
  if (!held) {
    q.run(
      `INSERT INTO document_versions (id, document_id, version, snapshot, change_note, change_type, author_id, author_name, created_at)
       VALUES (?,?,?,?,?,?,?,?,?)`,
      id('ver'), doc.id, doc.version, toJson(snapshot(doc)),
      'Before updating to the current knowledge base and document builders', 'revision',
      user?.id || null, user?.name || AUTO_AUTHOR, at
    );
  }
  for (const s of changes) {
    const old = byKey.get(s.key);
    if (old) {
      q.run('UPDATE document_sections SET heading = ?, body = ?, provenance = ?, source_refs = ?, position = ?, updated_at = ? WHERE id = ?',
        s.heading, s.body, s.provenance, toJson(s.sourceRefs || []), s.position, at, old.id);
    } else {
      q.run(
        `INSERT INTO document_sections (id, document_id, section_key, heading, body, position, provenance, source_refs, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?)`,
        id('sec'), doc.id, s.key, s.heading, s.body, s.position, s.provenance, toJson(s.sourceRefs || []), at, at
      );
    }
  }
  for (const s of removed) q.run('DELETE FROM document_sections WHERE id = ?', s.id);

  const nextMeta = { ...meta, frameworks: frameworkCodes, contentRevision: contentRevision(), refreshedAt: at, updateAvailable: false };
  // The updated text is a new draft version (0.1 -> 0.2, 1.0 -> 1.1), so the
  // history reads as a sequence rather than one number repeated.
  const version = nextMinor(doc.version);
  q.run('UPDATE documents SET title = ?, version = ?, generation_meta = ?, updated_at = ? WHERE id = ?', built.title || doc.title, version, toJson(nextMeta), at, doc.id);
  q.run(
    `INSERT INTO document_versions (id, document_id, version, snapshot, change_note, change_type, author_id, author_name, created_at)
     VALUES (?,?,?,?,?,?,?,?,?)`,
    id('ver'), doc.id, version, toJson(snapshot(q.get('SELECT * FROM documents WHERE id = ?', doc.id))),
    'Updated to the current knowledge base and document builders', 'regenerated',
    user?.id || null, user?.name || AUTO_AUTHOR, at
  );
  return changes.length + removed.length;
}

function markUpdate(doc, meta, available) {
  q.run('UPDATE documents SET generation_meta = ? WHERE id = ?',
    toJson({ ...meta, updateAvailable: available, ...(available ? {} : { contentRevision: contentRevision() }) }), doc.id);
}

/**
 * Find the generated documents the current platform would write differently,
 * and mark them as having an update. With rebuildDrafts, drafts are rebuilt
 * instead of marked. Returns counts for the startup log.
 */
export function refreshGeneratedDocuments({ user = null, rebuildDrafts = false } = {}) {
  const revision = contentRevision();
  const org = orgProfile();
  const result = { updated: 0, unchanged: 0, flagged: 0 };
  for (const doc of q.all("SELECT * FROM documents WHERE generation_meta IS NOT NULL AND status != 'retired'")) {
    const meta = fromJson(doc.generation_meta, {});
    if (meta.contentRevision === revision || !meta.domain) continue;
    let rebuilt;
    try { rebuilt = rebuild(doc, org); } catch { continue; }
    if (!rebuilt) continue;
    if (rebuildDrafts && EDITABLE.has(doc.status)) {
      const changed = apply(doc, rebuilt.built, rebuilt.meta, rebuilt.frameworkCodes, user);
      if (changed) result.updated += 1;
      else { result.unchanged += 1; markUpdate(doc, meta, false); }
    } else if (EDITABLE.has(doc.status) || CONTROLLED.has(doc.status)) {
      // Only flag a document whose text would actually change.
      const sections = q.all('SELECT * FROM document_sections WHERE document_id = ?', doc.id);
      const byKey = new Map(sections.map((s) => [s.section_key, s]));
      const differs = rebuilt.built.sections.some((s) => {
        const old = byKey.get(s.key);
        return !old || (!humanOwned(old) && old.body !== s.body);
      });
      if (differs) { result.flagged += 1; markUpdate(doc, meta, true); } else { markUpdate(doc, meta, false); }
    }
  }
  return result;
}

/**
 * Apply the update to one document on request. A published document moves to
 * Under Revision first, so the updated text is approved before it is live.
 */
export function refreshDocument(documentId, user) {
  const doc = q.get('SELECT * FROM documents WHERE id = ?', documentId);
  if (!doc) return { error: 'not_found' };
  if (doc.status === 'retired') return { error: 'retired' };
  if (doc.status === 'approved') return { error: 'approved' };
  const rebuilt = rebuild(doc, orgProfile());
  if (!rebuilt) return { error: 'not_generated' };
  let current = doc;
  if (doc.status === 'published') {
    q.run("UPDATE documents SET status = 'under_revision', updated_at = ? WHERE id = ?", nowIso(), doc.id);
    current = q.get('SELECT * FROM documents WHERE id = ?', doc.id);
  }
  const changed = apply(current, rebuilt.built, rebuilt.meta, rebuilt.frameworkCodes, user);
  if (!changed) markUpdate(current, rebuilt.meta, false);
  return { changed, status: current.status };
}
