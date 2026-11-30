/**
 * The organisation's own job titles reach every document and record, and the
 * platform's wording is reported as unconfirmed rather than presented as the
 * organisation's.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'autgrc-titles-'));
process.env.AUTGRC_DATA_DIR = tmpDir;
process.env.AUTGRC_DB_FILE = path.join(tmpDir, 'test.db');
process.env.JWT_SECRET = 'test-secret-for-the-titles-suite-only';

const { q, nowIso, toJson, fromJson } = await import('../src/db/index.js');
const { syncCatalogue } = await import('../src/db/seed.js');
const { generatePackage, previewPackage } = await import('../src/services/generator.js');
const { saveTitles, titleCatalogue } = await import('../src/services/titles.js');
const { applyTitlesToHtml } = await import('../src/knowledge/titles.js');

syncCatalogue();
q.run(`INSERT INTO org_profile (id, org_name, applicable_frameworks, updated_at) VALUES (1, 'Test Org', ?, ?)`, toJson(['NCA-ECC']), nowIso());
q.run(`INSERT INTO users (id, email, name, password_hash, role, created_at, updated_at) VALUES ('u1','u1@t','U1','x','grc_manager',?,?)`, nowIso(), nowIso());
const org = () => ({ ...q.get('SELECT * FROM org_profile WHERE id = 1') });
const text = (pkg) => q.all('SELECT s.heading, s.body FROM document_sections s JOIN documents d ON d.id = s.document_id WHERE d.package_id = ?', pkg.packageId)
  .map((s) => `${s.heading} ${s.body}`).join(' ');

test('the catalogue lists the titles the documents name, with where each is used', () => {
  const catalogue = titleCatalogue();
  const ciso = catalogue.find((t) => t.key === 'ciso');
  assert.equal(ciso.platform.en, 'Chief Information Security Officer');
  assert.equal(ciso.platform.ar, 'رئيس الأمن السيبراني');
  assert.equal(ciso.confirmed, false);
  assert.ok(ciso.domains.length > 5);
  assert.ok(catalogue.some((t) => t.key === 'steering_committee'));
});

test('unconfirmed titles are an assumption of the document', () => {
  const preview = previewPackage({ domainKey: 'secure_sdlc', docTypes: ['procedure'], frameworkCodes: ['NCA-ECC'], org: org() });
  const note = preview.assumptions.find((a) => a.field === 'Job titles');
  assert.ok(note, 'reported');
  assert.match(note.assumption, /Security Architect/);
});

test('the organisation\'s titles replace the platform\'s, in both languages, everywhere', () => {
  saveTitles({
    ciso: { en: 'Director of Cybersecurity', ar: 'مدير إدارة الأمن السيبراني' },
    steering_committee: { en: 'Information Security Committee', ar: 'لجنة أمن المعلومات' },
    it_manager: { en: 'Head of Technology Operations', ar: 'رئيس عمليات التقنية' }
  });
  const base = { domainKey: 'secure_sdlc', docTypes: ['policy', 'procedure', 'raci', 'roles'], frameworkCodes: ['NCA-ECC'], org: org(), userId: 'u1' };
  const en = generatePackage({ ...base, language: 'en' });
  const enText = text(en);
  assert.match(enText, /Director of Cybersecurity/);
  assert.match(enText, /Head of Technology Operations/);
  assert.match(enText, /Information Security Committee/);
  assert.doesNotMatch(enText, /Chief Information Security Officer|\bCISO\b|Steering Committee|IT Manager/);

  const ar = generatePackage({ ...base, language: 'ar', translationOf: en.packageId });
  const arText = text(ar);
  assert.match(arText, /مدير إدارة الأمن السيبراني/);
  assert.match(arText, /رئيس عمليات التقنية/);
  assert.doesNotMatch(arText, /رئيس الأمن السيبراني|مدير تقنية المعلومات/);

  const control = q.get("SELECT * FROM controls WHERE domain_key = 'secure_sdlc' AND accountable_role LIKE '%Director of Cybersecurity%'");
  assert.ok(control, 'stored controls name the organisation\'s title');
  const flow = q.get("SELECT body FROM document_sections s JOIN documents d ON d.id = s.document_id WHERE d.package_id = ? AND s.section_key = '_flow'", en.packageId);
  assert.match(flow.body, /Head of Technology Operations/, 'the process flow lanes too');
});

test('a quoted regulatory control keeps the publisher\'s wording', () => {
  const html = '<p>The CISO approves.</p><ol><li class="subclause">the CISO shall approve</li></ol>';
  const out = applyTitlesToHtml(html, { ciso: { en: 'Director' } }, 'en');
  assert.match(out, /<p>The Director approves\.<\/p>/);
  assert.match(out, /<li class="subclause">the CISO shall approve<\/li>/);
});

test('a change of title reaches documents and records generated earlier', () => {
  q.run("UPDATE document_sections SET body = '<p>Reported to the Director of Cybersecurity monthly.</p>', provenance = 'user_input' WHERE section_key = 'purpose' AND document_id IN (SELECT id FROM documents WHERE language = 'en' AND doc_type = 'policy')");
  const result = saveTitles({
    ciso: { en: 'Chief Cybersecurity Officer', ar: 'الرئيس التنفيذي للأمن السيبراني' },
    steering_committee: { en: 'Information Security Committee', ar: 'لجنة أمن المعلومات' },
    it_manager: { en: 'Head of Technology Operations', ar: 'رئيس عمليات التقنية' }
  });
  assert.ok(result.documents.updated > 0, 'drafts rebuilt');
  const edited = q.get("SELECT body FROM document_sections WHERE section_key = 'purpose' AND provenance = 'user_input'").body;
  assert.equal(edited, '<p>Reported to the Chief Cybersecurity Officer monthly.</p>', 'the person\'s wording kept, the title updated');
  const policy = q.get("SELECT s.body FROM document_sections s JOIN documents d ON d.id = s.document_id WHERE d.language = 'en' AND d.doc_type = 'policy' AND s.section_key = 'governance'").body;
  assert.match(policy, /Chief Cybersecurity Officer/);
  assert.doesNotMatch(policy, /Director of Cybersecurity/);
  assert.equal(q.get("SELECT COUNT(*) AS n FROM controls WHERE accountable_role LIKE '%Director of Cybersecurity%'").n, 0);
  assert.equal(fromJson(q.get('SELECT titles FROM org_profile').titles).ciso.en, 'Chief Cybersecurity Officer');
});
