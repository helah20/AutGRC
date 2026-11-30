/**
 * Removing the demonstration data leaves the organisation's own documents,
 * and the figures built on the demonstration go with it.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'autgrc-demo-'));
process.env.AUTGRC_DATA_DIR = tmpDir;
process.env.AUTGRC_DB_FILE = path.join(tmpDir, 'test.db');
process.env.JWT_SECRET = 'test-secret-for-the-demo-suite-only';

const { q } = await import('../src/db/index.js');
const { runSeed } = await import('../src/db/seed.js');
const { generatePackage } = await import('../src/services/generator.js');
const { demoSummary, removeDemoData } = await import('../src/services/demo-data.js');

runSeed({ quiet: true });
// The organisation's own work, a day after the demonstration was seeded.
const later = new Date(Date.now() + 86400000).toISOString();
const user = q.get("SELECT id FROM users WHERE email = 'grc@autgrc.demo'").id;
const own = generatePackage({ domainKey: 'iam', docTypes: ['policy'], frameworkCodes: ['NCA-ECC'], org: q.get('SELECT * FROM org_profile'), userId: user, language: 'ar' });
q.run('UPDATE documents SET created_at = ? WHERE package_id = ?', later, own.packageId);
const count = (table) => q.get(`SELECT COUNT(*) AS n FROM ${table}`).n;

test('the summary separates the demonstration from the organisation\'s own work', () => {
  const summary = demoSummary();
  assert.equal(summary.present, true);
  assert.ok(summary.remove.documents > 100);
  assert.ok(summary.remove.risks > 0);
  assert.equal(summary.keep.documents, 1);
  assert.ok(summary.keep.controlsReset > 0, 'the controls its documents rely on are kept');
});

test('removing it keeps the organisation\'s documents and clears invented results', () => {
  const frameworks = count('framework_requirements');
  const users = count('users');
  const result = removeDemoData();
  assert.equal(result.removed, true);
  assert.equal(count('documents'), 1);
  assert.equal(q.get('SELECT package_id FROM documents').package_id, own.packageId);
  for (const table of ['risks', 'findings', 'corrective_actions', 'assessments', 'evidence_files']) assert.equal(count(table), 0, table);
  assert.equal(count('framework_requirements'), frameworks, 'the catalogue stays');
  assert.equal(count('users'), users, 'the accounts stay');
  // Only the documented domain's controls remain, none of them claimed implemented.
  assert.deepEqual(q.all('SELECT DISTINCT domain_key FROM controls').map((r) => r.domain_key), ['iam']);
  assert.equal(q.get("SELECT COUNT(*) AS n FROM controls WHERE status = 'implemented' OR operating_effectiveness IS NOT NULL").n, 0);
  assert.equal(q.get("SELECT COUNT(*) AS n FROM evidence WHERE status != 'required'").n, 0);
  assert.equal(demoSummary().present, false, 'nothing left to remove');
});
