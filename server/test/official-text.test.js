/**
 * The NCA controls held in the publisher's own words are quoted into
 * generated policies, so text carried over from the PDF layout must not reach
 * them: a running head or appendix title glued to the end of a control, the
 * opening words of the next control left on the previous one, a level table's
 * cells ("3 6 12 Months") inside a sentence, or words run together.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

process.env.JWT_SECRET = 'test-secret-for-the-official-text-suite-only';

const { REQUIREMENTS, FRAMEWORKS } = await import('../src/knowledge/index.js');

const NCA_OFFICIAL = FRAMEWORKS.filter((f) => f.code.startsWith('NCA-') && f.officialText).map((f) => f.code);

// Controls whose published English wording opens in lower case.
const LOWER_CASE_IN_PUBLICATION = new Set(['NCA-OTCC::1-8-2-1']);

// Controls whose published English wording ends without a full stop.
const UNPUNCTUATED_IN_PUBLICATION = new Set([
  'NCA-ECC::1-6-3-5',
  'NCA-CCC::1-3-P-1-1',
  'NCA-CCC::1-5-P-2'
]);

// Section headings of the publications that must never close a control.
const HEADINGS = [
  'Cybersecurity Governance', 'Cybersecurity Defense', 'Cybersecurity Resilience',
  'Third-Party Cybersecurity', 'Third-Party and Cloud Computing Cybersecurity',
  'Industrial Control Systems Cybersecurity', 'Appendices', 'Appendix'
];

// Publications whose numbered items name an algorithm, standard or process
// without a full stop ("ChaCha20 as in RFC 8439", "Key Generation") and set
// out the requirements in the sub-items beneath them.
const UNPUNCTUATED_ITEM_HEADINGS = new Set(['NCA-NCS-2']);

function controls() {
  const out = [];
  for (const code of NCA_OFFICIAL) {
    const rows = REQUIREMENTS[code] || [];
    const parents = new Set(rows.map((r) => r[4]));
    for (const [ref, title, , level, , statement] of rows) {
      if (level < 3 || !statement) continue;
      const heading = UNPUNCTUATED_ITEM_HEADINGS.has(code) && parents.has(ref);
      out.push({ key: `${code}::${ref}`, ref, title, statement: statement.trim(), heading });
    }
  }
  return out;
}

// A footnote the catalogue appends to a control ("[Footnote: …]") is the
// publisher's citation, not the end of the control's own sentence.
const body = (s) => s.replace(/(\s*\[(?:Footnote|حاشية): [^\]]*\])+$/, '');

test('NCA official control text carries no PDF layout residue', async (t) => {
  const list = controls();
  assert.ok(list.length > 900, `expected the NCA controls, found ${list.length}`);

  await t.test('every control opens a sentence', () => {
    const bad = list.filter((c) => /^[a-z]/.test(c.statement) && !LOWER_CASE_IN_PUBLICATION.has(c.key)).map((c) => c.key);
    assert.deepEqual(bad, [], 'controls starting mid-word or mid-sentence');
  });

  await t.test('every control closes a sentence', () => {
    const bad = list
      .filter((c) => !c.heading && !/[.:;)”"]$/.test(body(c.statement)) && !UNPUNCTUATED_IN_PUBLICATION.has(c.key))
      .map((c) => `${c.key}: …${c.statement.slice(-50)}`);
    assert.deepEqual(bad, [], 'controls cut off at a page or column break');
  });

  await t.test('no heading, appendix or next control is glued on', () => {
    const bad = [];
    for (const c of list) {
      const s = c.statement;
      if (HEADINGS.some((h) => s.endsWith(` ${h}`))) bad.push(`${c.key}: ends with a heading`);
      if (/\s\d+\.\d+\s+[A-Z][a-z]/.test(s)) bad.push(`${c.key}: carries a numbered section title`);
      // "With reference to the ECC control x-y-4" opens a review control; it
      // belongs at the start of its own row, never after another sentence.
      if (/\.\s+With reference to the ECC control/.test(s)) bad.push(`${c.key}: carries the next control's opening`);
      if (/-$/.test(s)) bad.push(`${c.key}: ends on a hyphenated line break`);
    }
    assert.deepEqual(bad, []);
  });

  await t.test('no table cells or repeated references inside a sentence', () => {
    const bad = [];
    for (const c of list) {
      if (/\bMonths\s+Months\b/.test(c.statement) || /[a-z]\d+\s+\d+\s+\d+\s+[a-z]/.test(c.statement)) bad.push(`${c.key}: level table cells`);
      if (/\b(\d+(?:-\d+)+)\s+\1\b/.test(c.statement)) bad.push(`${c.key}: repeated reference`);
    }
    assert.deepEqual(bad, []);
  });

  await t.test('no words run together', () => {
    // Joins seen in text extracted from the publications.
    const glued = /\b\w+(?:using|upon)\w*\b|[a-z]{3,}and\s+regulatory|[a-z]\(|\b(?:are|or|returning)(?:verified|upon|data)\b/;
    const bad = list.filter((c) => glued.test(c.statement.replace(/\b(?:causing|focusing|refusing|amusing)\b/g, '').replace(/\blen\(n\)/g, ''))).map((c) => `${c.key}: ${c.statement.match(glued)[0]}`);
    assert.deepEqual(bad, []);
  });

  await t.test('a title cut short is the start of its own statement', () => {
    const bad = list.filter((c) => c.title.endsWith('…') && !c.statement.startsWith(c.title.slice(0, -1).trimEnd())).map((c) => c.key);
    assert.deepEqual(bad, []);
  });
});
