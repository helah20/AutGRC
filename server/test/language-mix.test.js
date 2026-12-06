/**
 * An Arabic document carries no English prose: the quality review flags a
 * passage left in English, and a freshly generated Arabic package has none
 * (an official text without its Arabic edition is cited, not quoted).
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'autgrc-langmix-'));
process.env.AUTGRC_DATA_DIR = tmpDir;
process.env.AUTGRC_DB_FILE = path.join(tmpDir, 'test.db');
process.env.JWT_SECRET = 'test-secret-for-the-language-suite-only';

const { q } = await import('../src/db/index.js');
const { runSeed } = await import('../src/db/seed.js');
const { generatePackage } = await import('../src/services/generator.js');
const { reviewDocument } = await import('../src/services/review.js');

runSeed({ quiet: true, demo: false });
const user = q.get("SELECT id FROM users WHERE email = 'grc@autgrc.demo'").id;
const org = q.get('SELECT * FROM org_profile');
// Physical security cites SAMA-CSF and CCC provider controls held only in English.
const pkg = generatePackage({
  domainKey: 'physical_security', docTypes: ['policy', 'procedure'],
  frameworkCodes: ['NCA-ECC', 'NCA-CCC', 'SAMA-CSF', 'ISO-27001'], org, userId: user, language: 'ar'
});
const policy = pkg.documents.find((d) => d.docType === 'policy');
const mixed = (id) => reviewDocument(id).findings.filter((f) => f.title.startsWith('English text in an Arabic document'));

test('a generated Arabic package has no English prose and no placeholders', () => {
  for (const d of pkg.documents) assert.deepEqual(mixed(d.id), [], d.reference);
  assert.equal(q.get("SELECT COUNT(*) AS n FROM document_sections WHERE body LIKE '%{{%'").n, 0);
});

test('a passage left in English is flagged in the section that holds it', () => {
  const section = q.get("SELECT id FROM document_sections WHERE document_id = ? AND section_key = 'statements'", policy.id);
  q.run('UPDATE document_sections SET body = body || ? WHERE id = ?',
    '<p>Principle The Member Organization should ensure all facilities which host information assets are physically protected.</p>', section.id);
  const found = mixed(policy.id);
  assert.equal(found.length, 1);
  assert.match(found[0].detail, /Member Organization/);
});

test('the built-in reviewer reads an Arabic policy in Arabic', async () => {
  const { aiReview } = await import('../src/services/ai.js');
  const fresh = generatePackage({
    domainKey: 'iam', docTypes: ['policy'], frameworkCodes: ['NCA-ECC', 'ISO-27001'], org, userId: user, language: 'ar'
  }).documents[0];
  const document = q.get('SELECT * FROM documents WHERE id = ?', fresh.id);
  const sections = q.all("SELECT * FROM document_sections WHERE document_id = ? AND section_key NOT LIKE '\\_%' ESCAPE '\\'", fresh.id);
  const full = await aiReview({ document, sections, engineFindings: [], userId: user });
  assert.deepEqual(full.findings.map((f) => f.title), [], 'every requirement the policy states is found');
  // Without its statements, the requirements are reported missing, against the adopted sources only.
  const gutted = await aiReview({ document, sections: sections.filter((s) => s.section_key !== 'statements'), engineFindings: [], userId: user });
  assert.ok(gutted.findings.length > 0);
  assert.doesNotMatch(gutted.findings[0].detail, /HIPAA|PCI|NIST-800-53/);
});

test('an Arabic response never writes Arabic into the shared English model', async () => {
  const { localise } = await import('../src/services/localise.js');
  const { DOMAIN_MODELS } = await import('../src/knowledge/index.js');
  const model = DOMAIN_MODELS.cryptography;
  const before = JSON.stringify(model.objectives);
  // What a route answering an Arabic reader with the domain model does.
  const sent = localise({ domain: model }, 'ar');
  assert.ok(sent.domain.objectives.some((o) => /[؀-ۿ]/.test(o)), 'the reader gets Arabic objectives');
  assert.equal(JSON.stringify(model.objectives), before, 'the model itself stays English');

  // So an English policy generated afterwards is English throughout.
  const after = generatePackage({
    domainKey: 'cryptography', docTypes: ['policy'], frameworkCodes: ['NCA-ECC'], org, userId: user, language: 'en'
  });
  const objectives = q.get(
    "SELECT body FROM document_sections WHERE document_id = ? AND section_key = 'objectives'", after.documents[0].id
  ).body;
  assert.ok(!/[؀-ۿ]{2,}/.test(objectives), objectives);
});
