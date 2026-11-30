/**
 * A generated Procedure read the way a GRC reviewer reads it. Each assertion
 * is a finding from a review of the Secure SDLC Procedure (PRC-SDL-001), held
 * here so that a later change cannot quietly bring it back.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'autgrc-procedure-'));
process.env.AUTGRC_DATA_DIR = tmpDir;
process.env.AUTGRC_DB_FILE = path.join(tmpDir, 'test.db');
process.env.JWT_SECRET = 'test-secret-for-the-procedure-suite-only';

const { syncCatalogue } = await import('../src/db/seed.js');
syncCatalogue();
const { previewPackage } = await import('../src/services/generator.js');
const { DOMAIN_MODELS } = await import('../src/knowledge/index.js');

const procedure = (domainKey, language = 'en') => previewPackage({
  domainKey, docTypes: ['procedure'], frameworkCodes: ['NCA-ECC', 'ISO-27001'],
  org: { name: 'Test Org' }, parameterOverrides: {}, language
}).documents[0];
const body = (doc, key) => doc.sections.find((s) => s.key === key)?.body || '';

test('no procedure publishes the same indicator twice', () => {
  for (const [key, model] of Object.entries(DOMAIN_MODELS)) {
    const targets = model.procedure.kpis.map((k) => k.target.trim().toLowerCase());
    assert.equal(new Set(targets).size, targets.length, `${key} repeats a KPI`);
  }
});

test('every procedure carries the exception lifecycle and says what a missed target triggers', () => {
  for (const language of ['en', 'ar']) {
    const doc = procedure('iam', language);
    const exceptions = body(doc, 'exceptions');
    assert.ok((exceptions.match(/<li>/g) || []).length >= 8, `${language}: the full exception lifecycle`);
    assert.match(exceptions, language === 'en' ? /never renewed automatically/ : /لا يُجدَّد تلقائياً/);
    assert.match(body(doc, 'kpis'), language === 'en' ? /misses its target/ : /لم يبلغ المؤشر مستهدفه/);
    assert.match(body(doc, 'records'), language === 'en' ? /longer period applies/ : /المدة الأطول/);
    assert.match(body(doc, 'escalation'), language === 'en' ? /within 1 business day/ : /يوم عمل واحد/);
  }
});

test('the secure SDLC procedure gates production and defines who accepts residual risk', () => {
  const doc = procedure('secure_sdlc');
  const steps = body(doc, 'steps');
  assert.match(body(doc, 'purpose'), /no software reaches production without passing defined security gates/);
  assert.match(body(doc, 'scope'), /CI\/CD/);
  assert.match(steps, /reviewer other than its author/);
  assert.match(steps, /cannot bypass or disable it/);
  assert.match(steps, /revoke or rotate it/);
  assert.match(steps, /independent penetration test/);
  assert.match(steps, /risk management methodology/);
  assert.match(steps, /rollback plan/);
  assert.doesNotMatch(steps, /for critical applications, produce a threat model/);
  const kpis = body(doc, 'kpis');
  assert.match(kpis, /Measurement/);
  assert.doesNotMatch(kpis, /98%/);
  const model = DOMAIN_MODELS.secure_sdlc;
  assert.ok(model.raciActivities.some((a) => /residual risk/.test(a.activity)));
  assert.ok(model.raciActivities.some((a) => /deploy to production/.test(a.activity)));
});

test('the Arabic secure SDLC procedure matches the English one', () => {
  const doc = procedure('secure_sdlc', 'ar');
  assert.match(body(doc, 'scope'), /CI\/CD/);
  assert.match(body(doc, 'steps'), /اختبار اختراق مستقل/);
  assert.match(body(doc, 'kpis'), /طريقة القياس/);
  assert.doesNotMatch(body(doc, 'steps'), /Classify|Approve change/, 'no English step text leaks into the Arabic');
});

test('every step says when it runs, what evidences it and who decides; agents have boundaries', () => {
  for (const language of ['en', 'ar']) {
    for (const domain of ['iam', 'incident_management', 'secure_sdlc']) {
      const doc = procedure(domain, language);
      const steps = body(doc, 'steps');
      assert.match(steps, language === 'en' ? /When:/ : /التوقيت:/, `${domain} ${language}: timing`);
      assert.match(steps, language === 'en' ? /Evidence of completion:/ : /دليل الإنجاز:/, `${domain} ${language}: evidence`);
      assert.match(steps, language === 'en' ? /Gate:/ : /بوابة:/, `${domain} ${language}: gate`);
      assert.match(steps, language === 'en' ? /Decision authority:/ : /صاحب القرار:/, `${domain} ${language}: human decision`);
      const agents = body(doc, 'ai_agents');
      assert.match(agents, language === 'en' ? /does not approve risks, grant exceptions, authorise changes to production/ : /لا يعتمد المخاطر، ولا يمنح الاستثناءات/);
      assert.match(body(doc, 'escalation'), language === 'en' ? /is not skipped/ : /لا تُتجاوز الخطوة/);
    }
  }
});

test('every procedure KPI states its calculation, source, frequency and owner', () => {
  for (const key of Object.keys(DOMAIN_MODELS)) {
    for (const language of ['en', 'ar']) {
      const kpis = body(procedure(key, language), 'kpis');
      const rows = [...kpis.matchAll(/<tr>([\s\S]*?)<\/tr>/g)].slice(1).map((m) => [...m[1].matchAll(/<td>([\s\S]*?)<\/td>/g)].map((c) => c[1]));
      assert.ok(rows.length, `${key} ${language}: has KPIs`);
      for (const row of rows) {
        assert.equal(row.length, 6, `${key} ${language}: six columns`);
        assert.ok(row.every((cell) => cell && cell !== '—'), `${key} ${language}: complete row ${row[0]}`);
      }
    }
  }
});
