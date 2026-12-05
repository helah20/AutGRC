/**
 * The security gaps found in the technical design review, closed: second-
 * factor seeds encrypted at rest, a tamper-evident audit log, backups, the
 * default password refused in production, and malformed markup neutralised.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'autgrc-hardening-'));
process.env.AUTGRC_DATA_DIR = tmpDir;
process.env.AUTGRC_DB_FILE = path.join(tmpDir, 'test.db');
process.env.JWT_SECRET = 'test-secret-for-the-hardening-suite-only';
process.env.BACKUP_RETENTION = '2';

const { q, nowIso } = await import('../src/db/index.js');
const { seal, open, isSealed, encryptStoredSecrets } = await import('../src/services/secret-box.js');
const { appendAudit, verifyAuditChain, chainExistingEntries } = await import('../src/services/audit-chain.js');
const { runBackup, listBackups } = await import('../src/services/backup.js');
const { sanitiseHtml } = await import('../src/services/html.js');
const { hashPassword } = await import('../src/middleware/auth.js');

test('a second-factor seed is stored encrypted and read back', () => {
  const sealed = seal('JBSWY3DPEHPK3PXP');
  assert.ok(isSealed(sealed));
  assert.doesNotMatch(sealed, /JBSWY3DPEHPK3PXP/);
  assert.equal(open(sealed), 'JBSWY3DPEHPK3PXP');
  assert.notEqual(seal('JBSWY3DPEHPK3PXP'), sealed, 'a fresh IV each time');
  const tampered = sealed.slice(0, -4) + (sealed.endsWith('AAAA') ? 'BBBB' : 'AAAA');
  assert.throws(() => open(tampered), 'an altered value is refused');
});

test('seeds stored before encryption are converted at startup', () => {
  q.run(`INSERT INTO users (id, email, name, password_hash, role, status, mfa_secret, created_at, updated_at)
         VALUES ('u-old','old@t','Old','x','grc_manager','active','JBSWY3DPEHPK3PXP',?,?)`, nowIso(), nowIso());
  assert.equal(encryptStoredSecrets(), 1);
  const stored = q.get("SELECT mfa_secret FROM users WHERE id = 'u-old'").mfa_secret;
  assert.ok(isSealed(stored));
  assert.equal(open(stored), 'JBSWY3DPEHPK3PXP');
  assert.equal(encryptStoredSecrets(), 0, 'nothing left to convert');
});

test('the audit log is a hash chain that reports an altered or removed entry', () => {
  q.run("INSERT INTO audit_log (at, action, outcome) VALUES (?, 'legacy:entry', 'success')", nowIso());
  assert.equal(chainExistingEntries(), 1, 'entries written before the chain are chained');
  for (let i = 0; i < 3; i += 1) appendAudit({ at: nowIso(), action: `test:${i}`, outcome: 'success', summary: `entry ${i}` });
  const intact = verifyAuditChain();
  assert.equal(intact.ok, true);
  assert.equal(intact.entries, 4);
  const middle = q.get("SELECT id FROM audit_log WHERE action = 'test:1'").id;
  q.run("UPDATE audit_log SET summary = 'rewritten' WHERE id = ?", middle);
  assert.deepEqual({ ...verifyAuditChain(), entries: undefined }, { ok: false, entries: undefined, brokenAt: middle, reason: 'entry_altered' });
  q.run("UPDATE audit_log SET summary = 'entry 1' WHERE id = ?", middle);
  q.run('DELETE FROM audit_log WHERE id = ?', middle);
  assert.equal(verifyAuditChain().reason, 'previous_hash_mismatch', 'a removed entry breaks the next link');
});

test('a backup holds the database, the evidence and the audit head, and old ones are pruned', async () => {
  fs.writeFileSync(path.join(tmpDir, 'evidence', 'artefact.txt'), 'evidence');
  const first = await runBackup({ reason: 'test' });
  const folder = path.join(tmpDir, 'backups', first.name);
  assert.ok(fs.existsSync(path.join(folder, 'autgrc.db')));
  assert.equal(fs.readFileSync(path.join(folder, 'evidence', 'artefact.txt'), 'utf8'), 'evidence');
  assert.ok(first.auditEntries > 0);
  await runBackup({ reason: 'test' });
  await runBackup({ reason: 'test' });
  assert.equal(listBackups().length, 2, 'retention keeps the newest two');
});

test('malformed markup is neutralised, not passed through', () => {
  const payloads = [
    '<p title="x" onmouseover=alert(1) ">x</p>',
    '<img src=x onerror=alert(1)>',
    '<a href=" JaVaScRiPt:alert(1)">x</a>',
    '<a href="&#106;avascript:alert(1)">x</a>',
    '<svg onload=alert(1)>',
    '<scr<script>ipt>alert(1)</script>',
    '<details open ontoggle=alert(1)>',
    '<a href="data:text/html,<script>alert(1)</script>">x</a>'
  ];
  for (const payload of payloads) {
    const out = sanitiseHtml(payload);
    assert.doesNotMatch(out, /<[^>]*\son\w+\s*=/i, `no event handler survives: ${payload}`);
    assert.doesNotMatch(out, /javascript:|data:text/i, `no script URL survives: ${payload}`);
    assert.doesNotMatch(out, /<(script|svg|img|details)\b/i, `no dangerous element survives: ${payload}`);
  }
  assert.equal(sanitiseHtml('<p>a &lt; b <strong>c</strong></p>'), '<p>a &lt; b <strong>c</strong></p>', 'ordinary content unchanged');
});

test('in production, an account on the default password must change it', async () => {
  q.run(`INSERT INTO users (id, email, name, password_hash, role, status, created_at, updated_at)
         VALUES ('u-demo','demo@autgrc.demo','Demo',?,'grc_manager','active',?,?)`, hashPassword('Autgrc#2025'), nowIso(), nowIso());
  const { enforceDefaultPasswordChange } = await import('../src/services/hardening.js');
  assert.deepEqual(enforceDefaultPasswordChange(), [], 'outside production the demonstration accounts keep working');
  const { config } = await import('../src/config.js');
  const previous = config.env;
  config.env = 'production';
  try {
    assert.deepEqual(enforceDefaultPasswordChange(), ['demo@autgrc.demo']);
    assert.equal(q.get("SELECT must_change_password FROM users WHERE id = 'u-demo'").must_change_password, 1);
  } finally { config.env = previous; }
});
