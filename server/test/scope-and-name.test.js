/**
 * A document's scope is specific to its domain and type, or covers the whole
 * organisation when that is chosen; and an Arabic document names the
 * organisation in Arabic when the organisation recorded an Arabic name.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'autgrc-scope-'));
process.env.AUTGRC_DATA_DIR = tmpDir;
process.env.AUTGRC_DB_FILE = path.join(tmpDir, 'test.db');
process.env.JWT_SECRET = 'test-secret-for-the-scope-suite-only';

const { syncCatalogue } = await import('../src/db/seed.js');
syncCatalogue();
const { previewPackage } = await import('../src/services/generator.js');
const { localisedModel } = await import('../src/knowledge/index.js');
const { orgNameFor } = await import('../src/services/org-name.js');

const org = { org_name: 'Najd Financial Group', org_name_ar: 'مجموعة نجد المالية', technology_env: ['Core Banking', 'Oracle Database'] };
const build = (domainKey, language, scopeMode) => previewPackage({
  domainKey, docTypes: ['policy', 'standard', 'procedure', 'guideline'], frameworkCodes: ['NCA-ECC'], org, language,
  parameterOverrides: scopeMode ? { scopeMode } : {}
}).documents;
const scopeOf = (docs, type) => docs.find((d) => d.docType === type).sections.find((s) => s.key === 'scope').body.replace(/<[^>]+>/g, ' ');

test('a domain scope names what the domain covers, not the whole estate', () => {
  for (const language of ['en', 'ar']) {
    const docs = build('iam', language);
    const model = localisedModel('iam', language);
    const policy = scopeOf(docs, 'policy');
    for (const r of model.requirements) assert.ok(policy.includes(r.title), `${language}: the policy scope names "${r.title}"`);
    assert.doesNotMatch(policy, /Core Banking|Oracle Database/, `${language}: no unrelated systems`);
    const standard = scopeOf(docs, 'standard');
    assert.ok(standard.includes(model.requirements[0].title), `${language}: the standard scope names what it sets requirements for`);
    const procedure = scopeOf(docs, 'procedure');
    assert.ok(procedure.includes(model.procedure.steps[0].name), `${language}: the procedure scope names its activities`);
  }
});

test('two domains get two different scopes', () => {
  assert.notEqual(scopeOf(build('iam', 'en'), 'policy'), scopeOf(build('third_party', 'en'), 'policy'));
});

test('an organisation-wide scope covers the whole organisation and its estate', () => {
  const en = build('iam', 'en', 'organization');
  assert.match(scopeOf(en, 'policy'), /whole of Najd Financial Group/);
  assert.match(scopeOf(en, 'policy'), /Core Banking, Oracle Database/);
  assert.match(scopeOf(en, 'policy'), /Unique identification of all users/, 'and still names what the domain governs');
  assert.match(scopeOf(en, 'standard'), /whole of Najd Financial Group/);
  assert.match(scopeOf(en, 'procedure'), /across Najd Financial Group/);
  assert.match(scopeOf(en, 'guideline'), /whole of Najd Financial Group/);
  const ar = build('iam', 'ar', 'organization');
  assert.match(scopeOf(ar, 'policy'), /مجموعة نجد المالية بأكملها/);
});

test('an Arabic document uses the Arabic name, an English one the English name', () => {
  const ar = build('iam', 'ar').map((d) => d.sections.map((s) => s.body).join(' ')).join(' ');
  const en = build('iam', 'en').map((d) => d.sections.map((s) => s.body).join(' ')).join(' ');
  assert.match(ar, /مجموعة نجد المالية/);
  assert.doesNotMatch(ar, /Najd Financial Group/);
  assert.match(en, /Najd Financial Group/);
  assert.doesNotMatch(en, /مجموعة نجد المالية/);
});

test('without an Arabic name, Arabic documents keep the English one', () => {
  assert.equal(orgNameFor({ org_name: 'Acme' }, 'ar'), 'Acme');
  assert.equal(orgNameFor({ org_name: 'Acme', org_name_ar: '  ' }, 'ar'), 'Acme');
  assert.equal(orgNameFor({ org_name: 'Acme', org_name_ar: 'أكمي' }, 'ar'), 'أكمي');
  assert.equal(orgNameFor({ org_name: 'Acme', org_name_ar: 'أكمي' }, 'en'), 'Acme');
});
