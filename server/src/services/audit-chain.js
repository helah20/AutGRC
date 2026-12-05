/**
 * The audit log as a hash chain.
 *
 * Each entry carries the SHA-256 of the previous entry's hash and its own
 * fields. Changing or deleting an entry after the fact breaks every hash after
 * it, which verifyAuditChain() reports with the first entry that no longer
 * matches. The chain proves the log is internally consistent; to prove it was
 * not rewritten wholesale, keep its head hash somewhere the database cannot
 * reach: each backup records it (services/backup.js).
 */

import crypto from 'node:crypto';
import { db, q } from '../db/index.js';

const FIELDS = ['at', 'user_id', 'user_email', 'action', 'entity_type', 'entity_id', 'summary', 'detail', 'ip', 'outcome'];
const GENESIS = '0'.repeat(64);

function entryHash(prev, entry) {
  const h = crypto.createHash('sha256').update(prev);
  for (const f of FIELDS) h.update('\u001f').update(entry[f] == null ? '' : String(entry[f]));
  return h.digest('hex');
}

const lastHash = () => q.get('SELECT hash FROM audit_log WHERE hash IS NOT NULL ORDER BY id DESC LIMIT 1')?.hash || GENESIS;

/** Append one entry, chained to the last. Synchronous, so entries cannot interleave. */
export const appendAudit = db.transaction((entry) => {
  const prev = lastHash();
  const hash = entryHash(prev, entry);
  q.run(
    `INSERT INTO audit_log (at, user_id, user_email, action, entity_type, entity_id, summary, detail, ip, outcome, prev_hash, hash)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    ...FIELDS.map((f) => entry[f] ?? null), prev, hash
  );
});

/** Chain entries written before the chain existed, in the order they were written. */
export const chainExistingEntries = db.transaction(() => {
  const rows = q.all('SELECT * FROM audit_log WHERE hash IS NULL ORDER BY id');
  if (!rows.length) return 0;
  let prev = q.get('SELECT hash FROM audit_log WHERE hash IS NOT NULL AND id < ? ORDER BY id DESC LIMIT 1', rows[0].id)?.hash || GENESIS;
  for (const row of rows) {
    const hash = entryHash(prev, row);
    q.run('UPDATE audit_log SET prev_hash = ?, hash = ? WHERE id = ?', prev, hash, row.id);
    prev = hash;
  }
  return rows.length;
});

/** Walk the chain. Returns { ok, entries, head } or the first entry that breaks it. */
export function verifyAuditChain() {
  let prev = GENESIS;
  let entries = 0;
  for (const row of db.prepare('SELECT * FROM audit_log ORDER BY id').iterate()) {
    entries += 1;
    if (row.prev_hash !== prev) return { ok: false, entries, brokenAt: row.id, reason: 'previous_hash_mismatch' };
    if (entryHash(prev, row) !== row.hash) return { ok: false, entries, brokenAt: row.id, reason: 'entry_altered' };
    prev = row.hash;
  }
  return { ok: true, entries, head: prev };
}
