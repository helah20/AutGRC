/**
 * The demonstration data, and removing it.
 *
 * A new installation is seeded with an imaginary organisation's programme:
 * documents for every domain already published, controls marked implemented,
 * evidence "verified" from placeholder files, risks, findings, corrective
 * actions, a gap assessment. It shows what the platform does, but every
 * figure built on it is invented. Removing it leaves what the organisation
 * itself has produced, so the dashboard and reports count only that.
 *
 * Kept: users, the organisation profile (with its titles and adopted
 * frameworks), the framework catalogue, the role library and the audit log.
 * Documents and records created after the demonstration was seeded are the
 * organisation's own and are kept; controls their documents rely on are kept
 * with the demonstration's assessments, owners and evidence cleared, so they
 * read as not yet assessed rather than as invented results.
 */

import fs from 'node:fs';
import path from 'node:path';
import { db, q, nowIso } from '../db/index.js';
import { config } from '../config.js';

/** The demonstration's documents were all generated in one burst at seed time. */
const BURST_GAP_MS = 10 * 60 * 1000;

/**
 * When the demonstration was seeded: from the first demonstration account to
 * the last document of the burst of generation that followed it. Null when
 * there is no demonstration data (removed already, or never seeded).
 */
export function demoWindow() {
  const seeded = q.get("SELECT MIN(created_at) AS at FROM users WHERE email LIKE '%@autgrc.demo'")?.at;
  if (!seeded) return null;
  const docs = q.all('SELECT created_at FROM documents WHERE created_at >= ? ORDER BY created_at', seeded);
  if (!docs.length) return null;
  const start = Date.parse(seeded);
  // The demonstration is generated straight after its accounts.
  if (Date.parse(docs[0].created_at) - start > BURST_GAP_MS) return null;
  let end = Date.parse(docs[0].created_at);
  for (const d of docs) {
    const at = Date.parse(d.created_at);
    if (at - end > BURST_GAP_MS) break;
    end = at;
  }
  // Records written just after the last document (the risk register, the
  // gap assessment) belong to the same run.
  return { start: new Date(start - 60 * 1000).toISOString(), end: new Date(end + 2 * 60 * 1000).toISOString() };
}

/** Tables of invented results, removed outright when they fall in the window. */
const RESULT_TABLES = [
  'risks', 'corrective_actions', 'findings', 'assessments', 'management_reviews', 'soa_decisions', 'notifications', 'ai_runs'
];

function domainsWithOwnDocuments(window) {
  return q.all('SELECT DISTINCT domain_key FROM documents WHERE created_at > ? AND domain_key IS NOT NULL', window.end).map((r) => r.domain_key);
}

/** What removing the demonstration data would remove and keep. */
export function demoSummary() {
  const window = demoWindow();
  if (!window) return { present: false };
  const inWindow = (table) => q.get(`SELECT COUNT(*) AS n FROM ${table} WHERE created_at BETWEEN ? AND ?`, window.start, window.end).n;
  const own = domainsWithOwnDocuments(window);
  const ownList = own.length ? own.map(() => '?').join(',') : "''";
  return {
    present: true,
    seededAt: window.start,
    remove: {
      documents: inWindow('documents'),
      controls: q.get(`SELECT COUNT(*) AS n FROM controls WHERE created_at BETWEEN ? AND ? AND domain_key NOT IN (${ownList})`, window.start, window.end, ...own).n,
      evidenceFiles: inWindow('evidence_files'),
      risks: inWindow('risks'),
      findings: inWindow('findings'),
      actions: inWindow('corrective_actions'),
      assessments: inWindow('assessments')
    },
    keep: {
      documents: q.get('SELECT COUNT(*) AS n FROM documents WHERE created_at > ?', window.end).n,
      controlsReset: q.get(`SELECT COUNT(*) AS n FROM controls WHERE created_at BETWEEN ? AND ? AND domain_key IN (${ownList})`, window.start, window.end, ...own).n,
      users: q.get('SELECT COUNT(*) AS n FROM users').n
    }
  };
}

/** Remove the demonstration data. Returns what was removed. */
export function removeDemoData() {
  const window = demoWindow();
  if (!window) return { removed: false };
  const summary = demoSummary();
  const own = domainsWithOwnDocuments(window);
  const ownList = own.length ? own.map(() => '?').join(',') : "''";
  const between = [window.start, window.end];
  const storedFiles = q.all('SELECT stored_name FROM evidence_files WHERE created_at BETWEEN ? AND ?', ...between).map((f) => f.stored_name);
  const at = nowIso();

  db.transaction(() => {
    for (const table of RESULT_TABLES) q.run(`DELETE FROM ${table} WHERE created_at BETWEEN ? AND ?`, ...between);
    q.run('DELETE FROM evidence_files WHERE created_at BETWEEN ? AND ?', ...between);
    // Controls of domains the organisation has not documented itself go with
    // the demonstration documents; their evidence goes with them.
    q.run(`DELETE FROM controls WHERE created_at BETWEEN ? AND ? AND domain_key NOT IN (${ownList})`, ...between, ...own);
    // Controls its own documents rely on stay, without invented results.
    q.run(
      `UPDATE controls SET status = 'proposed', maturity = 0, owner_id = NULL, design_effectiveness = NULL,
         operating_effectiveness = NULL, last_assessed_at = NULL, next_assessment_date = NULL, assessment_note = NULL, updated_at = ?
       WHERE created_at BETWEEN ? AND ?`, at, ...between);
    q.run(
      `UPDATE evidence SET status = 'required', last_collected = NULL, file_id = NULL, updated_at = ?
       WHERE created_at BETWEEN ? AND ?`, at, ...between);
    q.run(`DELETE FROM raci_matrices WHERE created_at BETWEEN ? AND ? AND (domain_key IS NULL OR domain_key NOT IN (${ownList}))`, ...between, ...own);
    q.run('DELETE FROM documents WHERE created_at BETWEEN ? AND ?', ...between);
    // A link from the organisation's own document to a removed one has nothing to point at.
    q.run('UPDATE documents SET translation_of = NULL WHERE translation_of IS NOT NULL AND translation_of NOT IN (SELECT id FROM documents)');
    // The search index lists only what is still there.
    const index = {
      document: 'documents', control: 'controls', evidence: 'evidence', gap_item: 'gap_items'
    };
    for (const [type, table] of Object.entries(index)) {
      q.run(`DELETE FROM search_index WHERE entity_type = ? AND entity_id NOT IN (SELECT id FROM ${table})`, type);
    }
    q.run("DELETE FROM search_index WHERE entity_type = 'raci_activity' AND entity_id NOT IN (SELECT id FROM raci_activities)");
  })();

  // The placeholder artefacts the demonstration wrote to disk.
  const dir = config.evidenceDir;
  for (const name of storedFiles) {
    if (!/^demo-[\w.-]+$/.test(name)) continue;
    try { fs.unlinkSync(path.join(dir, name)); } catch { /* already gone */ }
  }
  return { removed: true, ...summary };
}
