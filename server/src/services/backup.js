/**
 * Backups of everything the platform holds: the database, the evidence
 * artefacts and the imported files.
 *
 * Each backup is a folder under data/backups named by its time, holding a
 * consistent copy of the database (SQLite's online backup, safe while the
 * platform runs), copies of the evidence and upload folders, and a manifest
 * with the audit log's head hash, so a later rewrite of the log can be
 * detected against a record the live database does not hold.
 *
 * Backups run on a schedule (BACKUP_INTERVAL_HOURS, default 24; 0 turns the
 * schedule off) and keep the most recent BACKUP_RETENTION (default 14). They
 * are only as safe as the disk they are on: copy data/backups to another
 * machine or medium as part of operating the platform.
 */

import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';
import { db, q } from '../db/index.js';
import { verifyAuditChain } from './audit-chain.js';

export const backupDir = path.join(config.dataDir, 'backups');
const RETENTION = Math.max(1, Number(process.env.BACKUP_RETENTION) || 14);
// An empty value (as copied from .env.example) means the default, not 0.
const INTERVAL_HOURS = process.env.BACKUP_INTERVAL_HOURS?.trim() ? Number(process.env.BACKUP_INTERVAL_HOURS) : 24;

const stamp = () => new Date().toISOString().replace(/[:.]/g, '-');

function folderSize(dir) {
  if (!fs.existsSync(dir)) return 0;
  return fs.readdirSync(dir, { withFileTypes: true })
    .reduce((n, e) => n + (e.isDirectory() ? folderSize(path.join(dir, e.name)) : fs.statSync(path.join(dir, e.name)).size), 0);
}

/** Take one backup now. Returns its manifest. */
export async function runBackup({ reason = 'scheduled' } = {}) {
  fs.mkdirSync(backupDir, { recursive: true, mode: 0o700 });
  const name = `backup-${stamp()}`;
  const target = path.join(backupDir, name);
  fs.mkdirSync(target, { mode: 0o700 });
  await db.backup(path.join(target, 'autgrc.db'));
  for (const sub of ['evidence', 'uploads']) {
    const from = path.join(config.dataDir, sub);
    if (fs.existsSync(from)) fs.cpSync(from, path.join(target, sub), { recursive: true });
  }
  const chain = verifyAuditChain();
  const manifest = {
    name,
    createdAt: new Date().toISOString(),
    reason,
    auditEntries: chain.entries,
    auditHead: chain.ok ? chain.head : null,
    auditChainOk: chain.ok,
    documents: q.get('SELECT COUNT(*) AS n FROM documents').n,
    bytes: 0
  };
  manifest.bytes = folderSize(target);
  fs.writeFileSync(path.join(target, 'manifest.json'), JSON.stringify(manifest, null, 2), { mode: 0o600 });
  pruneBackups();
  return manifest;
}

/** The backups on disk, newest first. */
export function listBackups() {
  if (!fs.existsSync(backupDir)) return [];
  return fs.readdirSync(backupDir)
    .filter((n) => n.startsWith('backup-'))
    .sort().reverse()
    .map((n) => {
      try { return JSON.parse(fs.readFileSync(path.join(backupDir, n, 'manifest.json'), 'utf8')); } catch { return { name: n, incomplete: true }; }
    });
}

function pruneBackups() {
  const names = fs.readdirSync(backupDir).filter((n) => n.startsWith('backup-')).sort().reverse();
  for (const old of names.slice(RETENTION)) fs.rmSync(path.join(backupDir, old), { recursive: true, force: true });
}

let timer = null;
export function startBackupSchedule() {
  if (timer || !(INTERVAL_HOURS > 0)) return null;
  const tick = () => runBackup().then((m) => console.log(`[AutGRC] Backup written: ${m.name}`))
    .catch((err) => console.warn(`[AutGRC] Backup failed: ${err.message}`));
  // The first one shortly after start, then on the interval.
  setTimeout(tick, 60 * 1000).unref();
  timer = setInterval(tick, INTERVAL_HOURS * 3600 * 1000);
  timer.unref();
  return timer;
}
export function stopBackupSchedule() { if (timer) clearInterval(timer); timer = null; }
