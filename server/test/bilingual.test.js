/**
 * One document in two languages: generated together, edited together, and
 * moved through approval together.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'autgrc-bilingual-'));
process.env.AUTGRC_DATA_DIR = tmpDir;
process.env.AUTGRC_DB_FILE = path.join(tmpDir, 'test.db');
process.env.JWT_SECRET = 'test-secret-for-the-bilingual-suite-only';
delete process.env.ANTHROPIC_API_KEY;

const { q, nowIso, toJson } = await import('../src/db/index.js');
const { syncCatalogue } = await import('../src/db/seed.js');
const { generatePackage } = await import('../src/services/generator.js');
const {
  counterpartOf, propagateSectionEdit, mirrorSectionAdd, mirrorSectionRemove, mirrorTransition, pendingTranslations
} = await import('../src/services/bilingual.js');
const { refreshGeneratedDocuments } = await import('../src/services/refresh.js');

syncCatalogue();
q.run(`INSERT INTO org_profile (id, org_name, applicable_frameworks, updated_at) VALUES (1, 'Test Org', ?, ?)`, toJson(['NCA-ECC']), nowIso());
q.run(`INSERT INTO users (id, email, name, password_hash, role, created_at, updated_at) VALUES ('u1','u1@t','U1','x','grc_manager',?,?)`, nowIso(), nowIso());

const base = { domainKey: 'iam', docTypes: ['policy', 'procedure'], frameworkCodes: ['NCA-ECC'], org: { org_name: 'Test Org' }, userId: 'u1' };
const ar = generatePackage({ ...base, language: 'ar' });
const en = generatePackage({ ...base, language: 'en', translationOf: ar.packageId });
const doc = (pkg, type) => q.get('SELECT * FROM documents WHERE package_id = ? AND doc_type = ?', pkg.packageId, type);
const section = (d, key) => q.get('SELECT * FROM document_sections WHERE document_id = ? AND section_key = ?', d.id, key);

test('each document is linked to the same document in the other language', () => {
  for (const type of ['policy', 'procedure']) {
    assert.equal(counterpartOf(doc(ar, type)).id, doc(en, type).id);
    assert.equal(counterpartOf(doc(en, type)).id, doc(ar, type).id);
  }
  const arPolicy = doc(ar, 'policy');
  assert.match(section(arPolicy, 'purpose').body, /[؀-ۿ]/, 'the Arabic text is Arabic');
  assert.doesNotMatch(section(doc(en, 'policy'), 'purpose').body, /[؀-ۿ]{4}/, 'the English text is English');
});

test('an edit with both texts saves both', async () => {
  const arPolicy = doc(ar, 'policy');
  const purpose = section(arPolicy, 'purpose');
  const result = await propagateSectionEdit({
    doc: arPolicy, section: purpose, body: '<p>نص عربي جديد.</p>', counterpartBody: '<p>New English text.</p>', user: { id: 'u1' }
  });
  assert.equal(result, 'saved');
  const other = section(doc(en, 'policy'), 'purpose');
  assert.equal(other.body, '<p>New English text.</p>');
  assert.equal(other.provenance, 'user_input', 'a refresh keeps it');
  assert.equal(other.sync_status, null);
});

test('without a language model, the other language is marked as awaiting translation', async () => {
  const enPolicy = doc(en, 'policy');
  const scope = section(enPolicy, 'scope');
  const result = await propagateSectionEdit({ doc: enPolicy, section: scope, body: '<p>Edited scope.</p>', user: { id: 'u1' } });
  assert.equal(result, 'needs_translation');
  const arPolicy = doc(ar, 'policy');
  assert.equal(section(arPolicy, 'scope').sync_status, 'needs_translation');
  assert.equal(pendingTranslations(arPolicy.id), 1);
  // Writing the Arabic clears it.
  q.run("UPDATE document_sections SET body = '<p>نطاق معدّل.</p>', provenance = 'user_input' WHERE document_id = ? AND section_key = 'scope'", arPolicy.id);
  await propagateSectionEdit({ doc: arPolicy, section: section(arPolicy, 'scope'), body: '<p>نطاق معدّل.</p>', counterpartBody: '<p>Edited scope.</p>', user: { id: 'u1' } });
  assert.equal(pendingTranslations(arPolicy.id), 0);
});

test('a section added or removed in one language is added to or removed from the other', () => {
  const enProc = doc(en, 'procedure');
  const arProc = doc(ar, 'procedure');
  mirrorSectionAdd({ doc: enProc, sectionKey: 'custom_notes', heading: 'Notes', afterKey: 'purpose' });
  const added = section(arProc, 'custom_notes');
  assert.ok(added, 'added to the Arabic');
  assert.equal(added.sync_status, 'needs_translation');
  assert.equal(added.position, section(arProc, 'purpose').position + 1, 'in the same place');
  mirrorSectionRemove({ doc: enProc, sectionKey: 'custom_notes' });
  assert.equal(section(arProc, 'custom_notes'), undefined);
});

test('a transition moves both languages together', () => {
  const arPolicy = doc(ar, 'policy');
  const at = nowIso();
  const other = mirrorTransition({
    doc: arPolicy, from: 'draft', to: 'under_review',
    fields: { version: arPolicy.version, effective_date: null, review_date: arPolicy.review_date, retired_date: null, updated_at: at },
    approval: { action: 'submitted', actorId: 'u1', actorName: 'U1', actorRole: 'grc_manager', comment: null }
  });
  assert.equal(other.id, doc(en, 'policy').id);
  assert.equal(doc(en, 'policy').status, 'under_review');
  assert.equal(q.get('SELECT COUNT(*) AS n FROM document_approvals WHERE document_id = ?', other.id).n, 1);
  // Not when the other already stands somewhere else.
  assert.equal(mirrorTransition({
    doc: arPolicy, from: 'approved', to: 'published',
    fields: { version: '1.0', effective_date: at, review_date: at, retired_date: null, updated_at: at },
    approval: { action: 'published', actorId: 'u1', actorName: 'U1', actorRole: 'grc_manager', comment: null }
  }), null);
});

test('a refresh keeps edited text in both languages', () => {
  q.run("UPDATE documents SET generation_meta = json_set(generation_meta, '$.contentRevision', 'older')");
  refreshGeneratedDocuments();
  assert.equal(section(doc(en, 'policy'), 'purpose').body, '<p>New English text.</p>');
  assert.equal(section(doc(ar, 'policy'), 'scope').body, '<p>نطاق معدّل.</p>');
});
