/**
 * A generated Policy read the way a GRC reviewer reads it. Each assertion is a
 * finding from a review of the Social Media Account Security Policy, held
 * here so that a later change cannot quietly bring it back.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'autgrc-policy-'));
process.env.AUTGRC_DATA_DIR = tmpDir;
process.env.AUTGRC_DB_FILE = path.join(tmpDir, 'test.db');
process.env.JWT_SECRET = 'test-secret-for-the-policy-suite-only';

const { syncCatalogue } = await import('../src/db/seed.js');
syncCatalogue();
const { previewPackage } = await import('../src/services/generator.js');

const org = { org_name: 'Test Org', technology_env: ['Core Banking', 'Oracle Database', 'VMware'] };
const policy = (frameworkCodes, language = 'en') => previewPackage({
  domainKey: 'social_media_security', docTypes: ['policy'], frameworkCodes, org, language
}).documents[0];
const sectionText = (doc, key) => doc.sections.find((s) => s.key === key).body.replace(/<[^>]+>/g, ' ');

const adopted = ['NCA-ECC', 'NCA-CSCC', 'NCA-OSMACC', 'ISO-27001'];

test('the scope is the social media estate, not the whole technology stack', () => {
  const scope = sectionText(policy(adopted), 'scope');
  assert.doesNotMatch(scope, /Core Banking|Oracle Database|VMware/);
  assert.match(scope, /official accounts on every social media platform/);
});

test('ownership, custody and approval are stated once and agree', () => {
  const doc = policy(adopted);
  assert.ok(!doc.sections.some((s) => s.key === 'governance' || s.key === 'monitoring'), 'no section repeats another');
  const governance = sectionText(doc, 'roles');
  assert.match(governance, /Policy owner\s+Chief Information Security Officer/);
  assert.match(governance, /Document custodian\s+Cybersecurity GRC Manager/);
  assert.match(governance, /Policy approver\s+Cybersecurity Steering Committee/);
});

test('the policy states the account requirements a reviewer looks for', () => {
  const statements = sectionText(policy(adopted), 'statements');
  for (const expected of [
    /corporate email address dedicated to social media/,
    /Personal social media accounts shall not be used/,
    /held only in the organisation&#39;s password vault|held only in the organisation's password vault/,
    /shared credentials shall be issued only through the password vault/,
    /leaves the role or the organisation, their access shall be removed/,
    /recovery information/,
    /content approved by an authorised approver/,
    /suspended or closed only on the Business Owner/,
    /escalated as the Cybersecurity Incident Management Procedure sets/,
    /Impersonation shall be reported to the platform, documented and handled/
  ]) assert.match(statements, expected);
});

test('each Standard requirement quotes the OSMACC controls it implements, in the publisher\'s words', () => {
  const statements = previewPackage({ domainKey: 'social_media_security', docTypes: ['standard'], frameworkCodes: adopted, org, language: 'en' }).documents[0].sections.find((s) => s.key === 'mandatory').body;
  assert.match(statements, /NCA-OSMACC 2-2-1-5/);
  assert.match(statements, /class="subclause[^"]*"><span class="clause-ref">[\d.]+<\/span> Using multi-factor authentication for organization’s social media accounts logins\./);
});

test('a framework the policy never cites is not listed as a compliance source', () => {
  const compliance = sectionText(policy(adopted), 'compliance');
  assert.doesNotMatch(compliance, /Critical Systems Cybersecurity Controls/);
  assert.match(compliance, /not listed: NCA-CSCC/);
});

test('the regulation written for the domain is flagged when it is not adopted', () => {
  const compliance = policy(['NCA-ECC', 'ISO-27001']).sections.find((s) => s.key === 'compliance').body;
  assert.match(compliance, /data-callout="warn"/);
  assert.match(compliance, /NCA-OSMACC sets the controls for this domain/);
});

test('sources are listed once, typed, with implementation guides apart', () => {
  const doc = policy(adopted);
  const compliance = sectionText(doc, 'compliance');
  assert.match(compliance, /Regulatory requirement/);
  assert.match(compliance, /International standard or framework/);
  const references = sectionText(doc, 'references');
  assert.doesNotMatch(references, /Regulatory requirements:|International standards and frameworks:/, 'not repeated in References');
  assert.match(references, /Implementation guides/);
  assert.match(references, /GOSMACC-1:2023/);
});

test('an exception is approved independently and never breaches a mandatory requirement', () => {
  const exceptions = sectionText(policy(adopted), 'exceptions');
  assert.match(exceptions, /independent of its implementation/);
  assert.match(exceptions, /administrative and organisational controls/);
  assert.match(exceptions, /unless the competent regulator has expressly permitted it/);
});

test('the Arabic policy carries the same structure', () => {
  const doc = policy(adopted, 'ar');
  assert.match(sectionText(doc, 'roles'), /أمين الوثيقة/);
  // No English official text under the Arabic clauses: cited, and listed once.
  assert.doesNotMatch(doc.sections.find((s) => s.key === 'statements').body, /class="subclause"><span class="clause-ref">[\d.]+<\/span> [A-Z]/);
  assert.match(sectionText(doc, 'references'), /الأدلة الإرشادية/);
  assert.doesNotMatch(sectionText(doc, 'scope'), /Core Banking/);
});

test('the quality engine flags a policy made before these rules', async () => {
  const { q, nowIso, fromJson } = await import('../src/db/index.js');
  const { checkPolicyDesign } = await import('../src/services/review.js');
  q.run(`INSERT OR IGNORE INTO org_profile (id, org_name, technology_env, updated_at) VALUES (1, 'Test Org', ?, ?)`,
    JSON.stringify(['Core Banking', 'VMware']), nowIso());
  const doc = { id: 'd1', reference: 'POL-SMA-001', doc_type: 'policy', domain_key: 'social_media_security',
    generation_meta: JSON.stringify({ frameworks: ['NCA-ECC', 'NCA-OSMACC'] }) };
  const old = (key, body) => ({ section_key: key, body });
  const sections = [
    old('scope', '<p>It applies to: Core Banking, VMware.</p>'),
    old('statements', '<p>4.1 Accounts shall be secured. [NCA-OSMACC 2-2; NCA-ECC 2-2-3-2]</p>'),
    old('governance', '<p>The Cybersecurity GRC Manager maintains the Policy.</p>'),
    old('references', '<ul><li>NCA ECC</li><li>ISO/IEC 27001</li></ul>')
  ];
  const titles = checkPolicyDesign({ doc, sections }).map((f) => f.title);
  assert.ok(titles.includes('NCA-OSMACC is cited only by its headings'));
  assert.ok(titles.includes('The scope lists systems outside this domain'));
  assert.ok(titles.includes('The document roles are not stated as owner, custodian and approver'));
  assert.ok(titles.includes('References mix regulation, guidance and international standards'));
  assert.equal(fromJson('[]', []).length, 0);

  const fresh = policy(['NCA-ECC', 'NCA-OSMACC', 'ISO-27001']);
  const generated = fresh.sections.map((s) => ({ section_key: s.key, body: s.body }));
  assert.deepEqual(checkPolicyDesign({ doc: { ...doc, generation_meta: JSON.stringify({ frameworks: ['NCA-ECC', 'NCA-OSMACC', 'ISO-27001'] }) }, sections: generated }), [],
    'a policy generated now passes its own design rules');
});

test('an Arabic policy quotes the ECC in its Arabic wording', () => {
  const doc = previewPackage({ domainKey: 'iam', docTypes: ['standard'], frameworkCodes: ['NCA-ECC'], org, language: 'ar' }).documents[0];
  const statements = doc.sections.find((s) => s.key === 'mandatory').body;
  assert.match(statements, /التحقق من الهوية أحادي العنصر \(Single-factor authentication\)[^<]*<span class="clause-source">\u200F\[NCA-ECC 2-2-3-1\]\u200F/);
  assert.doesNotMatch(statements, /data-callout="note"/, 'no ECC control is left in English');
});

test('every ECC control carries Arabic text, and the two renumbered ones carry the right text', async () => {
  const { ECC_2024_CONTROLS } = await import('../src/knowledge/catalogue/ecc-2024.js');
  assert.equal(ECC_2024_CONTROLS.filter((r) => r[6]?.ar).length, 200);
  const ar = Object.fromEntries(ECC_2024_CONTROLS.map((r) => [r[0], r[6].ar]));
  assert.match(ar['1-7-1'], /اتفاقيات أو التزامات دولية/, 'English 1-7-1 is the international agreements control');
  assert.match(ar['2-7-3'], /مراجعة تطبيق متطلبات الأمن السيبراني لحماية بيانات/, 'English 2-7-3 is the periodic review');
});

test('the NCNICC category decides which controls a policy states as recommended', () => {
  const statements = (category) => previewPackage({
    // NCNICC is published in Arabic only, so it is quoted in the Arabic policy.
    domainKey: 'iam', docTypes: ['standard'], frameworkCodes: ['NCA-NCNICC'], org: { ...org, ncnicc_category: category }, language: 'ar'
  }).documents[0].sections.find((s) => s.key === 'mandatory').body;
  assert.match(statements('B'), /موصى به، وليس ملزماً، للفئة \(ب\)/);
  assert.doesNotMatch(statements('A'), /موصى به، وليس ملزماً/);
  assert.match(statements(null), /حدّد فئة الجهة في ملف المنظمة/);
});

test('a cloud tenant\'s policy does not quote the provider controls', () => {
  const body = previewPackage({
    domainKey: 'cloud_security', docTypes: ['standard'], frameworkCodes: ['NCA-CCC'], org: { ...org, cloud_roles: ['CST'] }, language: 'en'
  }).documents[0].sections.find((s) => s.key === 'mandatory').body;
  assert.doesNotMatch(body, /class="subclause">[^]*?\[NCA-CCC \d-\d+-P-/);
  assert.match(body, /\[NCA-CCC \d-\d+-T-/);
  assert.match(body, /Cloud controls for the other party are not quoted/);
});

test('the quality engine holds a Standard and a Procedure to the reviewer\'s rules', async () => {
  const { checkTierDesign } = await import('../src/services/review.js');
  const doc = (type) => ({ id: 'd', reference: 'X-001', doc_type: type, domain_key: 'iam' });
  const sec = (key, body) => ({ section_key: key, body });
  const titles = (type, sections) => checkTierDesign({ doc: doc(type), sections }).map((f) => f.title);

  assert.ok(titles('policy', [sec('statements', '<ol><li>Access shall be revoked within 4 hours.</li></ol>')])
    .includes('The Policy states a measurable value'));
  assert.deepEqual(titles('policy', [sec('statements', '<ol><li>Access shall be revoked within the period set in the accompanying Standard.</li><li class="subclause">within 4 hours [NCA-ECC 1-1-1]</li></ol>')]), [],
    'a value quoted from the regulator is not the Policy\'s own');

  const std = titles('standard', [
    sec('mandatory', '<ol><li>3.1.1 Do it. Accountable: Not yet assigned</li></ol>'),
    sec('monitoring', '<table><thead><tr><th>R</th><th>I</th></tr></thead><tbody><tr><td>Reviews</td><td>Reviews completed</td></tr></tbody></table>')
  ]);
  assert.ok(std.includes('1 Standard clause(s) have no accountable role'));
  assert.ok(std.includes('1 indicator(s) have no target'));

  const proc = titles('procedure', [
    sec('steps', '<table><thead><tr><th>In</th><th>Step</th><th>Who</th><th>Out</th></tr></thead><tbody><tr><td>A request</td><td>1. Approve</td><td></td><td>—</td></tr></tbody></table>'),
    sec('kpis', '<table><thead><tr><th>K</th><th>T</th></tr></thead><tbody><tr><td>Timeliness</td><td></td></tr></tbody></table>'),
    sec('records', '<ul><li>Approval record</li><li>Access log (retained 3 years)</li></ul>')
  ]);
  assert.ok(proc.includes('1 procedure step(s) lack a responsible role, an input or an output'));
  assert.ok(proc.includes('1 KPI(s) have no target'));
  assert.ok(proc.includes('1 record(s) have no retention period'));

  const fresh = previewPackage({ domainKey: 'iam', docTypes: ['policy', 'standard', 'procedure'], frameworkCodes: ['NCA-ECC'], org, language: 'en' });
  for (const d of fresh.documents) {
    assert.deepEqual(checkTierDesign({ doc: doc(d.docType), sections: d.sections.map((s) => ({ section_key: s.key, body: s.body })) }), [],
      `a generated ${d.docType} passes the rules it is held to`);
  }
});

test('a quoted control that introduces subcontrols numbers them beneath it, under the clause that cites it most directly', () => {
  const doc = previewPackage({ domainKey: 'third_party', docTypes: ['standard'], frameworkCodes: ['NCA-ECC'], org, language: 'en' }).documents[0];
  const body = doc.sections.find((s) => s.key === 'mandatory').body;
  const number = (ref) => {
    const m = body.match(new RegExp(`<span class="clause-ref">([\\d.]+)</span>(?:(?!<li).)*?\\[NCA-ECC ${ref}\\]`, 's'));
    assert.ok(m, `NCA-ECC ${ref} is quoted`);
    return m[1];
  };
  const lead = number('4-1-2');
  assert.match(lead, /^3\.\d+\.\d+$/);
  for (const sub of ['4-1-2-1', '4-1-2-2', '4-1-2-3']) {
    assert.ok(number(sub).startsWith(`${lead}.`), `${sub} sits beneath 4-1-2 (${lead})`);
  }
  assert.match(body, /class="subclause subclause-deep"/);
  // ECC 4-1-1 is about contract requirements: it is quoted under the contract
  // clause, not under supplier classification.
  const contracts = doc.sections.find((s) => s.key === 'mandatory').body.match(/<span class="clause-ref">(3\.\d+)<\/span> <strong>Contractual security requirements/);
  assert.ok(contracts);
  assert.ok(number('4-1-1').startsWith(`${contracts[1]}.`));
});

test('every Arabic standard clause reads on its own, and frequencies agree with "بتكرار"', async () => {
  const { DOMAIN_MODELS } = await import('../src/knowledge/index.js');
  for (const domainKey of Object.keys(DOMAIN_MODELS)) {
    const [doc] = previewPackage({ domainKey, docTypes: ['standard'], frameworkCodes: ['NCA-ECC', 'ISO-27001'], org, language: 'ar' }).documents;
    const html = doc.sections.map((s) => s.body).join('\n');
    // A clause split out of a paragraph keeps no leading conjunction: "وتُراجَع
    // …" alone continues a sentence the reader cannot see.
    const clauses = [...html.matchAll(/<span class="clause-ref">3\.\d+\.\d+<\/span>\s*([^<]{0,40})/g)].map((m) => m[1]);
    assert.ok(clauses.length, `${domainKey}: the standard has numbered clauses`);
    for (const c of clauses) {
      assert.ok(!/^و(?:ال|ي|ت|أن\s|ألا)/.test(c), `${domainKey}: clause starts with a conjunction: ${c}`);
    }
    assert.ok(!/بتكرار (?:ربع |نصف )?\S+ياً/.test(html), `${domainKey}: "بتكرار" followed by an adverb`);
  }
});

test('the Vulnerability Management Policy defines its terms and leaves testing and patching to their own policies', () => {
  const [doc] = previewPackage({ domainKey: 'vulnerability_management', docTypes: ['policy'], frameworkCodes: ['NCA-ECC', 'ISO-27001'], org, language: 'ar' }).documents;
  const scope = doc.sections.find((s) => s.key === 'scope').body;
  assert.match(scope, /التعريفات/);
  assert.match(scope, /نظام تقييم الثغرات الشائع \(CVSS\)/);
  assert.match(scope, /سياسة اختبار الاختراق/);
  assert.match(scope, /سياسة إدارة التحديثات الأمنية/);
  const statements = doc.sections.find((s) => s.key === 'statements').body;
  assert.doesNotMatch(statements, /NCA-ECC 2-11/);
  const purpose = doc.sections.find((s) => s.key === 'purpose').body;
  assert.doesNotMatch(purpose, /موقف/);
  const references = doc.sections.find((s) => s.key === 'references').body;
  assert.match(references, /إجراء إدارة الحوادث/);
});

test('the Patch Management Policy quotes only the patch item of ECC 2-3-3', () => {
  const [doc] = previewPackage({ domainKey: 'patch_management', docTypes: ['standard'], frameworkCodes: ['NCA-ECC', 'ISO-27001'], org, language: 'ar' }).documents;
  const statements = doc.sections.find((s) => s.key === 'mandatory').body;
  // The lead-in is kept with the one subcontrol cited; malware protection,
  // removable media and clock synchronisation belong to other policies.
  assert.match(statements, /NCA-ECC 2-3-3-3/);
  assert.match(statements, /\[NCA-ECC 2-3-3\]/);
  assert.doesNotMatch(statements, /NCA-ECC 2-3-3-[124]\b/);
});

test('the Penetration Testing Policy quotes the ECC penetration testing controls', () => {
  const [doc] = previewPackage({ domainKey: 'penetration_testing', docTypes: ['standard'], frameworkCodes: ['NCA-ECC', 'ISO-27001'], org, language: 'ar' }).documents;
  const statements = doc.sections.find((s) => s.key === 'mandatory').body;
  assert.match(statements, /NCA-ECC 2-11-3-1/);
  const scope = doc.sections.find((s) => s.key === 'scope').body;
  assert.match(scope, /قواعد الاشتباك/);
});

test('an Arabic citation and a quoted English term keep their direction', () => {
  const doc = previewPackage({ domainKey: 'ot_security', docTypes: ['standard'], frameworkCodes: ['NCA-OTCC'], org, language: 'ar' }).documents[0];
  const statements = doc.sections.find((s) => s.key === 'mandatory').body;
  // A citation is bounded by right-to-left marks, so "(OT/ICS)." before it
  // and the reference inside it are not read as one English run.
  assert.match(statements, /\(OT\/ICS\)\.(?: <em[^>]*>[^<]*<\/em>)? <span class="clause-source">\u200F\[NCA-OTCC 2-4-1-5\]\u200F/);
  // A closing quotation mark after an English term stays after it.
  assert.match(statements, /Safety Instrumented Systems “SIS”\u200E\)/);
  const en = previewPackage({ domainKey: 'ot_security', docTypes: ['standard'], frameworkCodes: ['NCA-OTCC'], org, language: 'en' }).documents[0];
  assert.doesNotMatch(en.sections.find((s) => s.key === 'mandatory').body, /[\u200E\u200F]/, 'no marks in an English policy');
});

test('an OT/ICS policy quotes network controls under segmentation, and states facility levels', () => {
  const doc = previewPackage({ domainKey: 'ot_security', docTypes: ['standard'], frameworkCodes: ['NCA-OTCC'], org, language: 'ar' }).documents[0];
  const statements = doc.sections.find((s) => s.key === 'mandatory').body;
  // Each quoted subclause is numbered beneath the clause that owns it.
  const clauseOf = (ref) => {
    const i = statements.indexOf(`[NCA-OTCC ${ref}]`);
    const number = [...statements.slice(0, i).matchAll(/<span class="clause-ref">([\d.]+)<\/span>/g)].pop()[1];
    return number.split('.').slice(0, 2).join('.');
  };
  const clause = (title) => statements.match(new RegExp(`<span class="clause-ref">([\\d.]+)</span> <strong>${title}`))[1];
  const segmentation = clause('تقسيم');
  assert.equal(clauseOf('2-4-1-2'), segmentation, 'zone segmentation is quoted under the segmentation clause');
  assert.equal(clauseOf('2-4-1-14'), segmentation);
  assert.notEqual(clause('الوصول عن بُعد'), segmentation);
  // OTCC 2-4-1-2 binds L1 facilities only; with no level in the profile the
  // policy says so beside the control.
  assert.match(statements, /\(ينطبق على م1\)<\/em> <span class="clause-source">\u200F\[NCA-OTCC 2-4-1-2\]/);
  assert.match(statements, /م1: كل 3 أشهر؛ م2: كل 6 أشهر؛ م3: كل 12 شهراً/);
  const l1 = previewPackage({ domainKey: 'ot_security', docTypes: ['standard'], frameworkCodes: ['NCA-OTCC'], org: { ...org, ot_facility_level: 'L1' }, language: 'ar' })
    .documents[0].sections.find((s) => s.key === 'mandatory').body;
  assert.match(l1, /لمستوى المرفق م1: كل 3 أشهر/);
  assert.doesNotMatch(l1, /ينطبق على م1\)/, 'a control for the organisation\'s own level needs no note');
});

test('a Policy states the organisation\'s own commitments and leaves the official text to the Standard', () => {
  for (const language of ['en', 'ar']) {
    const [doc] = previewPackage({ domainKey: 'ot_security', docTypes: ['policy'], frameworkCodes: ['NCA-OTCC', 'NCA-ECC'], org, language }).documents;
    const statements = doc.sections.find((s) => s.key === 'statements').body;
    assert.doesNotMatch(statements, /class="subclause/, `${language}: no regulatory text under the Policy statements`);
    assert.match(statements, /NCA-OTCC [^;\]]*\b2-4-1\b/, `${language}: the statements still cite the controls`);
    assert.doesNotMatch(statements, /2-4-1-\d/, `${language}: at main-control level`);
    assert.match(statements, language === 'ar' ? /يَرِد النص الرسمي لكل ضابط/ : /official text of each cited regulatory control/);
  }
});

test('the Arabic OT/ICS documents use the OTCC publication\'s own terms', () => {
  for (const type of ['policy', 'standard', 'procedure']) {
    const [doc] = previewPackage({ domainKey: 'ot_security', docTypes: [type], frameworkCodes: ['NCA-OTCC'], org, language: 'ar' }).documents;
    const text = doc.sections.map((s) => s.body).join('\n');
    // OTCC says مرفق (facility) and م1–م3; it calls the DMZ المنطقة المحايدة
    // and the SIS أنظمة معدات السلامة.
    assert.doesNotMatch(text, /منشأة|منشآت/, `${type}: facility is مرفق, as in OTCC`);
    assert.doesNotMatch(text, /\bL[123]\b/, `${type}: levels are م1–م3 in Arabic`);
    assert.doesNotMatch(text, /منزوعة السلاح|السلامة الآلية|قائمة السماح/, `${type}: OTCC's terms for the DMZ, SIS and application whitelisting`);
  }
});
