/**
 * NCS-2:2026 is held in both of the publisher's editions, English and Arabic,
 * row for row, as a new edition beside NCS-1:2020 rather than in its place.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

process.env.JWT_SECRET = 'test-secret-for-the-ncs-2026-suite-only';

const { REQUIREMENTS, FRAMEWORKS } = await import('../src/knowledge/index.js');
const { NCA_NCS_2026 } = await import('../src/knowledge/catalogue/nca-ncs-2026.js');

test('NCS-2:2026 is a new edition that supersedes NCS-1:2020', () => {
  const ncs2 = FRAMEWORKS.find((f) => f.code === 'NCA-NCS-2');
  assert.ok(ncs2, 'NCA-NCS-2 is in the catalogue');
  assert.equal(ncs2.version, 'NCS-2:2026');
  assert.equal(ncs2.supersedes, 'NCA-NCS');
  assert.ok(FRAMEWORKS.find((f) => f.code === 'NCA-NCS'), 'NCS-1:2020 is kept for assessments made against it');
  assert.ok(REQUIREMENTS['NCA-NCS'].length > 0);
  const controls = REQUIREMENTS['NCA-NCS-2'].filter((r) => ncs2.controlLevels.includes(r[3]));
  assert.equal(controls.length, ncs2.publishedControls);
});

test('every NCS-2:2026 row carries the Arabic edition and a parent it can hang from', () => {
  const refs = new Set(NCA_NCS_2026.map((r) => r[0]));
  assert.equal(refs.size, NCA_NCS_2026.length, 'references are unique');
  for (const [ref, title, domain, level, parent, statement, extra] of NCA_NCS_2026) {
    assert.match(ref, /^[2-8](-\d+){0,3}$/, ref);
    assert.equal(level, ref.split('-').length, ref);
    assert.equal(domain, 'cryptography');
    assert.ok(title && statement, ref);
    assert.ok(title.length <= 200, `${ref}: title too long`);
    if (level > 1) assert.ok(refs.has(parent), `${ref}: parent ${parent} is held`);
    assert.ok(extra?.ar, `${ref}: Arabic text`);
    // Footnote markers are resolved into the footnote's text, never left bare.
    assert.doesNotMatch(statement + extra.ar, /\[fn\d+\]/, ref);
  }
  // A few items are algorithm, mechanism or standard names the Arabic edition
  // prints in Latin script, sometimes shorter than the English ("Unilateral"
  // for "Unilateral authentication mechanisms."); the rest are in Arabic.
  const latinOnly = NCA_NCS_2026.filter((r) => !/[\u0621-\u064A]/.test(r[6].ar));
  assert.ok(latinOnly.length <= 10, `${latinOnly.length} rows have no Arabic letters`);
  const firstWord = (s) => s.split(/[\s.]/)[0];
  assert.ok(latinOnly.every((r) => firstWord(r[5]) === firstWord(r[6].ar)), 'Latin-only Arabic rows name what the English row names');
});
