/**
 * Document builders.
 *
 * Every builder renders the SAME canonical requirement model into a different
 * document shape. This is what makes the generated package internally
 * consistent: the policy clause, the standard requirement, the procedure step
 * and the control record are four projections of one record, and numeric
 * commitments come from one shared parameter set.
 *
 * Each returned section carries `provenance` and `sourceRefs` so the platform
 * can always answer "where did this statement come from?".
 */

import { resolveText, domainShort, roleName, roleShort, arParameterLabel, localisedModel } from '../knowledge/index.js';
import { h, joinBlocks, escapeHtml } from './html.js';
import { swimlanes } from './swimlane.js';
import { translator, arabicTitle } from './doc-strings.js';
import { AR_FRAMEWORKS } from '../knowledge/ar/ar-frameworks.js';
import { assignRegulatory } from './regulatory-text.js';
import { evaluateApplicability } from './applicability.js';

const P = {
  REGULATORY: 'regulatory_requirement',
  FRAMEWORK: 'framework_guidance',
  POLICY: 'organizational_policy',
  STANDARD: 'organizational_standard',
  PROCEDURE: 'procedure',
  GUIDANCE: 'implementation_guidance',
  AI: 'ai_recommendation',
  USER: 'user_input'
};

export const PROVENANCE = P;

/** Source pointer helpers used to populate `document_sections.source_refs`. */
const ref = {
  requirement: (domainKey, key) => ({ type: 'requirement', domain: domainKey, key }),
  framework: (code, r) => ({ type: 'framework', framework: code, ref: r }),
  parameter: (name) => ({ type: 'parameter', name }),
  org: (field) => ({ type: 'org_profile', field })
};

function refsForRequirement(domainKey, req, frameworkCodes) {
  const out = [ref.requirement(domainKey, req.key)];
  for (const [code, list] of Object.entries(req.refs || {})) {
    if (frameworkCodes.length && !frameworkCodes.includes(code)) continue;
    for (const r of list) out.push(ref.framework(code, r));
  }
  return out;
}

/** Framework references applicable to a requirement, filtered to the selection. */
export function applicableRefs(req, frameworkCodes) {
  const out = [];
  for (const [code, list] of Object.entries(req.refs || {})) {
    if (frameworkCodes.length && !frameworkCodes.includes(code)) continue;
    for (const r of list) out.push({ framework: code, ref: r });
  }
  return out;
}

function refLabel(list) {
  if (!list.length) return '—';
  // Several requirements cite the same source control; the reader needs it once.
  return [...new Set(list.map((x) => `${x.framework} ${x.ref}`))].join('; ');
}

/**
 * The bracket after a Policy statement: each source once, its controls at
 * main-control level (NCA-OTCC 2-4-1, not each of its sixteen subcontrols),
 * and a subdomain dropped where one of its controls is cited. The Standard
 * cites, and quotes, every subcontrol; the Policy only has to say which
 * controls a statement answers to.
 */
function policyRefLabel(list) {
  if (!list.length) return '—';
  const mainControl = (r) => {
    const parts = String(r).split('-');
    if (!/^\d/.test(r) || parts.length < 3) return r;
    return parts.slice(0, /^[A-Z]+$/.test(parts[2]) ? 4 : 3).join('-');
  };
  const byFramework = new Map();
  for (const x of list) {
    if (!byFramework.has(x.framework)) byFramework.set(x.framework, []);
    const refs = byFramework.get(x.framework);
    const r = mainControl(x.ref);
    if (!refs.includes(r)) refs.push(r);
  }
  return [...byFramework].map(([code, refs]) => {
    const kept = refs.filter((r) => !refs.some((o) => o !== r && o.startsWith(`${r}-`)));
    return `${code} ${kept.join(', ')}`;
  }).join('; ');
}

/**
 * The heading is translated here rather than at each of the forty call sites.
 * `activeT` is set for the duration of one synchronous build; the builders do
 * no I/O, so there is no interleaving to worry about, and the alternative —
 * threading a translator through every helper signature — obscured the shape
 * of the builders for no gain.
 */
let activeT = translator('en');

const section = (key, heading, body, provenance, sourceRefs = []) => ({
  key, heading: activeT(heading), body, provenance, sourceRefs
});

/**
 * A document title in the right word order.
 *
 * English puts the type after the domain — "Identity & Access Management
 * Policy". Arabic puts it first — "سياسة إدارة الهويات والوصول". Substituting
 * the word alone would leave the English order behind, so the template differs
 * rather than the vocabulary.
 */
const docTitle = (model, type) => (activeT.isRtl
  ? arabicTitle(type, model.name)
  : `${model.name} ${type}`);

/** A framework's name and publisher in the language of the document being built. */
/**
 * Directional marks for an Arabic document, so a line that mixes Arabic and
 * English reads the same in Word, the browser and the PDF.
 * - A citation is bounded by right-to-left marks: "(OT/ICS)." before it and
 *   the reference inside it otherwise read as one English run, and the
 *   brackets and full stop land on the wrong side.
 * - A closing quotation mark after an English word gets a left-to-right mark:
 *   in "(Safety Instrumented Systems “SIS”)" the quotation mark otherwise
 *   takes the Arabic direction and is drawn before the term instead of after.
 * The marks are invisible and change no word of the text.
 */
const bidiText = (s) => (activeT.isRtl ? String(s).replace(/([A-Za-z0-9][\u201D\u2019])(?!\u200E)/g, '$1\u200E') : String(s));
const citation = (inner) => (activeT.isRtl ? `\u200F[${inner}]\u200F` : `[${inner}]`);

const fwName = (f) => (activeT.isRtl && AR_FRAMEWORKS[f.code]?.name) || f.name;
const fwVersion = (f) => (activeT.isRtl && AR_FRAMEWORKS[f.code]?.version) || f.version;
const fwPublisher = (f) => (activeT.isRtl && AR_FRAMEWORKS[f.code]?.publisher) || f.publisher;

/** Translate a phrase inside a builder. Falls back to the English unchanged. */
const T = (text, values) => activeT(text, values);

/**
 * Role names in the language of the document being built.
 *
 * A role name is not interface chrome: it names the party answerable for a
 * clause, and it appears in the Policy role table, the RACI column headers,
 * the Procedure actor column and every control record.
 */
const RN = (code) => roleName(code, activeT.language);
const RS = (code) => roleShort(code, activeT.language);

/**
 * The label for a parameter, in the language of the document.
 *
 * The Defined Values table is where the organisation states each numeric
 * commitment, so its subject column is document content rather than chrome. The
 * English fallback is the humanised camel-case name, which is visibly English
 * and so visibly missing rather than silently wrong.
 */
const PL = (name) => (activeT.isRtl && arParameterLabel(name))
  || name.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase()).trim();

/**
 * Connective prose.
 *
 * `key` selects a translation; `english` is the sentence to use when there is
 * none, and stays at the call site so the builder still reads as the document
 * it produces. Interpolated values are named so a translation can place them
 * where its own grammar needs them.
 */
const TP = (key, english, values) => (activeT.has(key) ? activeT(key, values) : english);

/** Run one build with a language in effect, and always put it back. */
export function withLanguage(language, build) {
  const previous = activeT;
  activeT = translator(language);
  try {
    return build();
  } finally {
    activeT = previous;
  }
}

// --------------------------------------------------------------- scope -----

/**
 * Whether the organisation chose to scope this package to the whole
 * organisation rather than to the domain. Recorded with the user's choices
 * (parameterOverrides.scopeMode), so a rebuild or the other language keeps it.
 */
export const isOrgWideScope = (params) => params?.scopeMode === 'organization';

/**
 * What the domain governs, as scope lines. A domain that states its own estate
 * is scoped to it; otherwise to the areas its requirements address, which are
 * specific to the domain and already exist in both languages.
 */
function domainAreas(model, params) {
  if (model.scope?.length) return model.scope.map((item) => resolveText(item, params));
  const seen = new Set();
  return (model.requirements || [])
    .map((r) => resolveText(r.title || '', params).trim())
    .filter((title) => title && !seen.has(title) && seen.add(title));
}

/**
 * The technical terms a Policy defines, each with its English name beside the
 * Arabic one in an Arabic document, so that the term a reader meets in a
 * quoted control or a vendor report is recognisable.
 */
function definitionsBlock(model, params) {
  const terms = model.definitions || [];
  if (!terms.length) return '';
  return joinBlocks(
    h.heading(4, TP('policy.definitions', 'Definitions')),
    h.ul(terms.map((d) => `${d.term}${d.en && activeT.isRtl ? ` (${d.en})` : ''}: ${resolveText(d.definition, params)}`))
  );
}

/**
 * The organisation-wide documents a Policy is read with, named as the
 * platform generates them so that each reference resolves to a document the
 * organisation can hold: the Governance Policy, the Asset Management Standard
 * (which carries information classification) and the Incident Management
 * Procedure. A domain does not list itself.
 */
function relatedDocuments(model) {
  return [['governance', 'Policy'], ['asset_management', 'Standard'], ['incident_management', 'Procedure']]
    .filter(([key]) => key !== model.key)
    .map(([key, type]) => docTitle(localisedModel(key, activeT.language) || { name: key }, type));
}

const conflictClause = () => h.p(TP('scope.conflict', 'Where a requirement in this document conflicts with a legal or regulatory obligation, the legal or regulatory obligation prevails and the conflict shall be recorded as an exception.'));

function estateList(org) {
  const env = Array.isArray(org?.technology_env) ? org.technology_env : [];
  return h.ul([
    TP('scope.allSystems', 'All information systems that store, process or transmit organisational information, regardless of hosting location.'),
    TP('scope.allEnvironments', 'All environments including production, disaster recovery, test and development.'),
    env.length
      ? TP('scope.envInUse', `Technology environments in use: ${env.join(', ')}.`, { list: env.join('، ') })
      : TP('scope.platforms', 'All technology platforms recorded in the asset inventory.'),
    TP('scope.thirdParty', 'All third-party services delivering or supporting in-scope functions.')
  ]);
}

function scopeBody(model, params, org) {
  const areas = domainAreas(model, params);
  // The whole organisation, when that is what was chosen: its people, its
  // estate, and within it what this domain governs.
  if (isOrgWideScope(params)) {
    return joinBlocks(
      h.p(TP('scope.orgWide',
        `This document applies across the whole of ${params.orgName}: every business unit, location and subsidiary, and all employees, contractors, consultants, temporary staff and third parties with access to its information or information systems.`,
        { org: params.orgName })),
      h.p(TP('scope.estateLead', 'It applies to the following in-scope estate:')),
      estateList(org),
      h.p(TP('scope.orgWideGoverns', `Within that scope, it governs the ${model.name} domain:`, { domain: model.name })),
      h.ul(areas),
      conflictClause()
    );
  }
  // The domain: the people who deal with it and what it covers. Listing the
  // whole technology stack in, say, a social media policy put the core
  // banking system and the database estate in scope of a document that
  // governs neither.
  return joinBlocks(
    h.p(TP('scope.appliesToDomain',
      `This document applies to all ${params.orgName} employees, contractors, consultants, temporary staff and third parties who manage, operate, support or have access to the assets of the ${model.name} domain.`,
      { org: params.orgName, domain: model.name })),
    h.p(model.scope?.length
      ? TP('scope.domainLead', 'It covers:')
      : TP('scope.areasLead', 'It covers the following areas, each addressed by a statement of this Policy:')),
    h.ul(areas),
    conflictClause()
  );
}

// -------------------------------------------------------- applicability ---

const LEVEL_AR = { Public: 'عام', Confidential: 'مقيد', Secret: 'سري', 'Top Secret': 'سري للغاية', CSP: 'مقدّم الخدمة', CST: 'المستفيد', L1: 'م1', L2: 'م2', L3: 'م3', A: '(أ)', B: '(ب)' };

/**
 * A CCC control written for the other party: a provider control in a
 * tenant's policy, or the reverse. The publication itself splits them, so
 * leaving them out decides nothing the publication has not.
 */
function otherCloudRole(x, org) {
  if (!x.applicability) return false;
  const app = typeof x.applicability === 'string' ? (() => { try { return JSON.parse(x.applicability); } catch { return null; } })() : x.applicability;
  return app?.basis === 'cloud_role' && evaluateApplicability(app, org)?.applies === false;
}

/**
 * Who a quoted control applies to, as its publication states it, read
 * against the organisation profile. A control the profile puts out of scope
 * is still quoted and marked: excluding it is a recorded decision in the
 * Statement of Applicability, not something a generated Policy decides.
 */
function applicabilityNote(stored, org) {
  const app = typeof stored === 'string' ? (() => { try { return JSON.parse(stored); } catch { return null; } })() : stored;
  if (!app?.basis) return '';
  const ar = activeT.isRtl;
  const list = (names) => names.map((n) => (ar ? LEVEL_AR[n] || n : n)).join(ar ? '، ' : ', ');
  if (app.basis === 'entity_category') {
    const own = org?.ncnicc_category;
    if (!own) return ar ? 'ملزم للفئة (أ)، والفئة (ب) بحسب الضابط؛ حدّد فئة الجهة في ملف المنظمة' : 'mandatory for category A; category B as the control states. Set the entity category in the organisation profile';
    const obligation = app.levels[own];
    if (obligation === 'recommended') return ar ? `موصى به، وليس ملزماً، للفئة ${LEVEL_AR[own]}` : `recommended, not mandatory, for category ${own}`;
    return '';
  }
  const result = evaluateApplicability(app, org);
  const named = Object.keys(app.levels);
  // OTCC sets some frequencies by facility level (2-9-1-3: every 3, 6 or 12
  // months): the frequency for the organisation's level, or each level's.
  if (app.basis === 'facility_level' && named.some((l) => typeof app.levels[l] === 'string')) {
    const say = (f) => (ar ? ({ 'every 3 months': 'كل 3 أشهر', 'every 6 months': 'كل 6 أشهر', 'every 12 months': 'كل 12 شهراً' }[f] || f) : f);
    if (result?.applies === true && result.frequency) return ar ? `لمستوى المرفق ${list(result.matched)}: ${say(result.frequency)}` : `for facility level ${result.matched.join(', ')}: ${result.frequency}`;
    return named.map((l) => `${list([l])}: ${say(app.levels[l])}`).join(ar ? '؛ ' : '; ');
  }
  if (!result || result.applies === true) {
    return app.basis === 'data_classification' && named.length < 4
      ? (ar ? `ينطبق على مستويات التصنيف: ${list(named)}` : `applies to ${list(named)} data`) : '';
  }
  if (result.applies === false) {
    return ar ? `ينطبق على ${list(named)} فقط، وهو خارج ما يذكره ملف المنظمة؛ يُقرَّر في بيان قابلية التطبيق`
      : `applies to ${list(named)} only, which the organisation profile does not include; decide in the Statement of Applicability`;
  }
  return ar ? `ينطبق على ${list(named)}` : `applies to ${list(named)}`;
}

// ------------------------------------------------------------ sources -----

/** What kind of source a framework is: a regulation binds, a standard guides. */
function sourceType(f) {
  return f.provenance === 'regulatory_requirement' || f.kind === 'regulation'
    ? TP('provenance.regulatory', 'Regulatory requirement')
    : TP('provenance.international', 'International standard or framework');
}

/** A source's name with its edition, unless the name already carries it. */
function sourceLabel(f) {
  const name = fwName(f);
  const version = fwVersion(f);
  return !version || name.includes(version) ? name : `${name} — ${version}`;
}

/**
 * Implementation guides for the cited sources: they explain how to meet a
 * requirement and are not requirements themselves, so they are listed apart
 * from the sources in the Compliance table.
 */
function guideReferences(cited, model) {
  const guides = (model.guides || []).filter((g) => !g.implements || cited.some((f) => f.code === g.implements));
  return guides.length
    ? [h.p(TP('references.guides', 'Implementation guides (explain how to apply the requirements; not requirements themselves):')),
      h.ul(guides.map((g) => `${(activeT.isRtl && g.nameAr) || g.name} — ${(activeT.isRtl && g.publisherAr) || g.publisher}`))]
    : [];
}

// -------------------------------------------------------------- policy -----

/** The section of a Policy that holds its statements, which numbers its clauses. */
export const POLICY_STATEMENTS_SECTION = 4;

/**
 * The regulatory controls a requirement implements, quoted in the publisher's
 * own words (services/regulatory-text.js), with the notes for those that
 * cannot be quoted. They are set out in the Standard, beneath the requirement
 * that implements them: the Policy states the organisation's own commitments
 * and cites the controls by reference, so the regulator's voice and the
 * organisation's are not mixed in one statement list.
 */
function regulatoryForRequirements(reqs, regulatory, org) {
  const assigned = assignRegulatory(reqs, regulatory, activeT.language);
  const all = assigned.flat();
  const quotedAll = all.filter((x) => !x.missing && !x.arabicOnly && !otherCloudRole(x, org));
  const englishOnly = quotedAll.filter((x) => x.englishOnly);
  const otherRole = all.filter((x) => otherCloudRole(x, org));
  const missing = all.filter((x) => x.missing);
  const arabicOnly = all.filter((x) => x.arabicOnly);
  const shownFor = (i) => assigned[i].filter((x) => !x.missing && !x.arabicOnly && !x.englishOnly && !otherCloudRole(x, org));

  // A subcontrol is numbered beneath the control that introduces it, so the
  // control's lead-in reads into its own items.
  // Numbered on from the requirement's own clauses (start), so a quoted
  // control is cited by a number of its own in the Standard.
  const quotedList = (i, base, start = 0) => {
    const shown = shownFor(i);
    if (!shown.length) return '';
    const numbers = new Map();
    const counters = new Map([[base, start]]);
    const items = shown.map((x) => {
      const parentKey = x.parent && numbers.has(`${x.framework} ${x.parent}`) ? `${x.framework} ${x.parent}` : null;
      const at = parentKey ? numbers.get(parentKey) : base;
      const n = (counters.get(at) || 0) + 1;
      counters.set(at, n);
      const number = `${at}.${n}`;
      numbers.set(`${x.framework} ${x.ref}`, number);
      const depth = number.split('.').length - base.split('.').length;
      const scope = applicabilityNote(x.applicability, org);
      return `<li class="${depth > 1 ? 'subclause subclause-deep' : 'subclause'}"><span class="clause-ref">${escapeHtml(number)}</span> `
        + `${escapeHtml(bidiText(x.text))}${scope ? ` <em class="clause-scope">(${escapeHtml(scope)})</em>` : ''} <span class="clause-source">${citation(escapeHtml(`${x.framework} ${x.ref}`))}</span></li>`;
    });
    return `<p class="regulatory-lead">${escapeHtml(TP('standard.regulatoryUnder', 'Regulatory controls implemented by this requirement, as published:'))}</p>`
      + `<ol class="clause-list regulatory-list">${items.join('')}</ol>`;
  };

  const notes = [
    englishOnly.length
      ? h.callout('note', TP('policy.englishOnlyTitle', 'Regulatory text held in English only'),
        TP('standard.englishOnlyBody',
          `${englishOnly.length} regulatory control(s) are cited by reference only because the publisher's Arabic text has not been imported; their official wording is in the English edition and the publisher's source: ${englishOnly.map((x) => `${x.framework} ${x.ref}`).join(', ')}.`,
          { count: englishOnly.length, list: englishOnly.map((x) => `${x.framework} ${x.ref}`).join('، ') }))
      : '',
    otherRole.length
      ? h.callout('note', TP('policy.otherRoleTitle', 'Cloud controls for the other party are not quoted'),
        TP('policy.otherRoleBody',
          `${otherRole.length} CCC control(s) bind the other party to the cloud service (provider or tenant) the organisation profile does not name, and are not quoted: ${otherRole.map((x) => x.ref).join(', ')}.`,
          { count: otherRole.length, list: otherRole.map((x) => x.ref).join('، ') }))
      : '',
    arabicOnly.length
      ? h.callout('note', TP('policy.arabicOnlyTitle', 'Regulatory text published in Arabic only'),
        TP('standard.arabicOnlyBody',
          `${arabicOnly.length} cited regulatory control(s) are published by the regulator in Arabic only and are quoted in full in the Arabic edition of this Standard: ${arabicOnly.map((x) => `${x.framework} ${x.ref}`).join(', ')}.`,
          { count: arabicOnly.length, list: arabicOnly.map((x) => `${x.framework} ${x.ref}`).join('، ') }))
      : '',
    missing.length
      ? h.callout('warn', TP('policy.missingTitle', 'Regulatory controls cited without their text'),
        TP('standard.missingBody',
          `${missing.length} cited regulatory control(s) are not quoted because the catalogue holds only their reference: ${missing.map((x) => `${x.framework} ${x.ref}`).join(', ')}. Import the official publication under Frameworks and regenerate this Standard to include them in full.`,
          { count: missing.length, list: missing.map((x) => `${x.framework} ${x.ref}`).join('، ') }))
      : ''
  ];
  return { quotedList, notes, anyQuoted: quotedAll.some((x) => !x.englishOnly) };
}

export function buildPolicy({ model, params, org, frameworkCodes, frameworks }) {
  const reqs = model.requirements;
  const clauses = reqs.map((r, i) => ({
    ref: `${POLICY_STATEMENTS_SECTION}.${i + 1}`,
    text: resolveText(r.policy, params),
    req: r
  }));

  // The organisation's own statements, each citing the controls it
  // implements. Their official text is in the Standard (see
  // regulatoryForRequirements).
  const statementsBody = `<ol class="clause-list">${clauses
    .map((c) => `<li><span class="clause-ref">${escapeHtml(c.ref)}</span> <strong>${escapeHtml(c.req.title)}.</strong> `
      + `${escapeHtml(bidiText(c.text))} `
      + `<span class="clause-source">${citation(escapeHtml(policyRefLabel(applicableRefs(c.req, frameworkCodes))))}</span></li>`)
    .join('')}</ol>`;

  // The sources this Policy cites. An adopted framework this domain never
  // refers to (CSCC in a social media policy) adds nothing a reader can act on.
  const citedCodes = new Set(reqs.flatMap((r) => applicableRefs(r, frameworkCodes)).map((x) => x.framework));
  const cited = frameworks.filter((f) => citedCodes.has(f.code));
  const omitted = frameworks.filter((f) => !citedCodes.has(f.code));
  const unadopted = (model.principal || []).filter((code) => frameworkCodes.length && !frameworkCodes.includes(code));

  // A role with nothing to be accountable or responsible for in this domain
  // has no row: it would only say so.
  const listSep = activeT.language === 'ar' ? '؛ ' : '; ';
  const roleRows = model.roles.map((code) => {
    const acts = model.raciActivities.filter((a) => a.assign[code] === 'A').map((a) => a.activity);
    const resp = model.raciActivities.filter((a) => a.assign[code] === 'R').map((a) => a.activity);
    if (!acts.length && !resp.length) return null;
    return [RN(code), acts.length ? acts.join(listSep) : '—', resp.length ? resp.join(listSep) : '—'];
  }).filter(Boolean);

  return {
    reference: null,
    docType: 'policy',
    title: docTitle(model, 'Policy'),
    provenance: P.POLICY,
    sections: [
      section('purpose', 'Purpose',
        joinBlocks(
          h.p(TP('policy.purpose',
          `This Policy sets the mandatory requirements that govern ${model.name.toLowerCase()} at ${params.orgName}, and the principles against which compliance with them is measured. It states what must be achieved; the ${model.name} Standard sets the measurable requirements, and the ${model.name} Procedure sets the steps for carrying them out.`,
          { org: params.orgName, domain: model.name })),
          h.p(TP('policy.domainCovers',
            `The domain covers: ${/^[A-Z][a-z]/.test(model.description) ? model.description[0].toLowerCase() + model.description.slice(1) : model.description}`,
            { description: model.description }))
        ), P.POLICY, [ref.requirement(model.key, 'domain')]),

      section('scope', 'Scope', joinBlocks(scopeBody(model, params, org), definitionsBlock(model, params)), P.POLICY, [ref.org('technology_env')]),

      section('objectives', 'Objectives',
        joinBlocks(
          h.p(TP('policy.objectivesLead', 'This Policy is intended to achieve the following objectives:')),
          h.ul(model.objectives.map((o) => resolveText(o, params)))
        ),
        P.POLICY, [ref.requirement(model.key, 'objectives')]),

      section('statements', 'Policy Statements',
        joinBlocks(
          h.p(TP('policy.statementsLead', 'The following statements are mandatory. The bracketed reference after each statement identifies the authoritative source requirement it addresses.')),
          statementsBody,
          h.p(TP('policy.regulatoryInStandard',
            `The official text of each cited regulatory control, in the publisher's own words, is set out in the ${docTitle(model, 'Standard')} beneath the requirement that implements it, and is mandatory as written.`,
            { standard: docTitle(model, 'Standard') }))
        ), P.POLICY, reqs.flatMap((r) => refsForRequirement(model.key, r, frameworkCodes))),

      // One section for who does what: the document roles (named the same way
      // as in document control, so the owner, the custodian and the approver
      // never disagree with the cover page), then the domain's own roles.
      // A separate Governance section repeated the first table as a list.
      section('roles', 'Roles and Responsibilities',
        joinBlocks(
          h.table([T('Document role'), T('Assigned to')], [
            [TP('governance.roleOwner', 'Policy owner'), RN('ciso')],
            [TP('governance.roleApprover', 'Policy approver'), TP('governance.committee', 'Cybersecurity Steering Committee')],
            [TP('governance.roleCustodian', 'Document custodian'), RN('grc_manager')],
            [TP('governance.roleImplement', 'Policy implementation and execution'), implementers(model).map(RN).join(activeT.language === 'ar' ? '، ' : ', ')],
            [TP('governance.roleAssurance', 'Independent assurance'), RN('internal_auditor')]
          ]),
          h.p(TP('governance.custodian', 'The Cybersecurity GRC Manager is the document custodian: maintains the Policy, its supporting Standard and Procedure and the control library that implements it, and measures compliance with them.')),
          h.p(TP('policy.rolesLead',
            `The following roles carry accountability and responsibility for this Policy. The complete assignment is recorded in the ${model.name} RACI Matrix.`,
            { matrix: docTitle(model, 'RACI Matrix') })),
          h.table([T('Role'), T('Accountable for'), T('Responsible for')], roleRows)
        ), P.POLICY, [ref.requirement(model.key, 'raci')]),

      section('compliance', 'Compliance',
        joinBlocks(
          h.p(TP('compliance.mandatory', 'Compliance with this Policy is mandatory. Compliance is assessed through control testing, internal review and independent audit.')),
          // A Policy states what must be achieved; the indicator table, with its
          // targets and frequencies, is the Standard's.
          h.p(TP('monitoring.byStandard',
            `The effectiveness of this Policy is measured through the indicators defined in the ${docTitle(model, 'Standard')}, and the results are reported to the Cybersecurity Steering Committee on the agreed reporting cycle.`,
            { standard: docTitle(model, 'Standard') })),
          h.p(TP('compliance.sourcesLead', 'This Policy supports compliance with the following authoritative sources:')),
          h.table([TP('compliance.colSource', 'Source'), TP('compliance.colType', 'Type'), TP('compliance.colRequirements', 'Referenced requirements')],
            cited.map((f) => [
              sourceLabel(f),
              sourceType(f),
              policyRefLabel(reqs.flatMap((r) => applicableRefs(r, [f.code])))
            ])),
          unadopted.length
            ? h.callout('warn', TP('compliance.principalTitle', 'The regulation written for this domain is not adopted'),
              TP('compliance.principalBody',
                `${unadopted.join(', ')} sets the controls for this domain, but the organisation profile does not list it among the adopted sources, so this Policy cannot cite its controls. Adopt it under Settings and regenerate, or record why it does not apply.`,
                { list: unadopted.join('، ') }))
            : '',
          omitted.length
            ? h.p(TP('compliance.omitted',
              `Adopted sources this Policy does not cite are not listed: ${omitted.map((f) => f.code).join(', ')}.`,
              { list: omitted.map((f) => f.code).join('، ') }))
            : ''
        ), P.FRAMEWORK, [...cited.map((f) => ({ type: 'framework', framework: f.code })), ...reqs.map((r) => ref.requirement(model.key, r.key))]),

      section('exceptions', 'Exceptions',
        joinBlocks(
          h.p(TP('exceptions.lead', 'Any departure from this Policy requires a formal, time-bound exception.')),
          h.ul([
            TP('exceptions.record', 'Exception requests shall record the requirement not met, the business reason, the compensating controls in place and the residual risk.'),
            TP('exceptions.approve', 'Exceptions shall be approved by the Chief Information Security Officer, and by the Cybersecurity Steering Committee where the residual risk is rated Critical.'),
            TP('exceptions.independent', 'An exception shall never be approved by the person responsible for implementing the control alone; the approval shall come from a party independent of its implementation.'),
            TP('exceptions.scope', 'Exceptions cover administrative and organisational controls as well as technical ones.'),
            TP('exceptions.regulatory', 'No exception shall be approved that would breach a mandatory legal or regulatory requirement, unless the competent regulator has expressly permitted it.'),
            TP('exceptions.expiry', 'Exceptions shall carry an expiry date not exceeding 12 months and shall be re-evaluated on expiry rather than automatically renewed.'),
            TP('exceptions.register', 'All exceptions in force shall be recorded in the exception register and reported to the Cybersecurity Steering Committee.')
          ])
        ), P.POLICY, []),

      section('review', 'Review',
        joinBlocks(
          h.p(TP('review.lead', 'This Policy shall be reviewed at least annually, and additionally when any of the following occurs:')),
          h.ul([
            TP('review.lawChange', 'A change to applicable laws, regulations or adopted frameworks.'),
            TP('review.orgChange', 'A material change to the organisational structure, technology environment or operating model.'),
            TP('review.incident', 'A cybersecurity incident of high or critical severity within this domain.'),
            TP('review.auditFinding', 'An audit or assessment finding showing that the Policy does not achieve its objectives.')
          ]),
          h.p(TP('review.policyOwner', 'The Policy owner initiates the review through the document custodian, and the Policy approver reissues the Policy.'))
        ), P.POLICY, []),

      section('enforcement', 'Enforcement',
        joinBlocks(
          h.p(TP('enforcement.discipline', 'Failure to comply with this Policy may result in disciplinary action in accordance with the applicable human resources policies, and for third parties may constitute a breach of contract.')),
          h.p(TP('enforcement.circumvention', 'Deliberate circumvention of a security control required by this Policy shall be treated as a cybersecurity incident and investigated accordingly.'))
        ), P.POLICY, []),

      section('references', 'References',
        joinBlocks(
          h.p(TP('references.readWith', 'This Policy should be read together with:')),
          h.ul([
            docTitle(model, 'Standard'),
            docTitle(model, 'Procedure'),
            docTitle(model, 'Roles and Responsibilities'),
            docTitle(model, 'RACI Matrix'),
            docTitle(model, 'Control Matrix'),
            ...relatedDocuments(model)
          ]),
          // The sources themselves, with their type, are in the Compliance
          // table; listing them again here said the same thing twice.
          ...guideReferences(cited, model)
        ), P.POLICY, [])
    ]
  };
}

// ------------------------------------------------------------ standard -----

export function buildStandard({ model, params, org, frameworkCodes, frameworks, regulatory = {} }) {
  const reqs = model.requirements;
  const reg = regulatoryForRequirements(reqs, regulatory, org);
  const mandatory = reqs.map((r, i) => ({
    ref: `3.${i + 1}`,
    title: r.title,
    policyRef: `${POLICY_STATEMENTS_SECTION}.${i + 1}`,
    req: r
  }));

  // Each requirement states several separate obligations, and rendering the
  // paragraph whole left the reader to work out how many, and named one
  // accountable role for all of them. The clause is the unit an auditor cites
  // and the unit somebody answers for, so each requirement renders as its own
  // numbered clause table with the accountable role beside every clause. The
  // clause text is derived from the same prose, so there is still one source
  // of truth for what the requirement says.
  const mandatoryBody = mandatory
    .map((c) => joinBlocks(
      `<p class="clause-heading"><span class="clause-ref">${escapeHtml(c.ref)}</span> `
      + `<strong>${escapeHtml(c.title)}</strong> `
      + `<span class="clause-source">[${escapeHtml(TP('mandatory.policyRef', 'Policy'))} §${escapeHtml(c.policyRef)} · `
      + `${escapeHtml(refLabel(applicableRefs(c.req, frameworkCodes)))}]</span></p>`,
      // A list and not a table, deliberately. htmlToText renders table cells
      // tab-separated and the consistency engine skips tabbed lines, because a
      // control-matrix row listing an attribute is not a statement of
      // commitment. Putting the clauses in a table therefore hid every one of
      // them from the cross-document check — the engine went on reporting a
      // clean result on documents it was no longer reading. The clause stays
      // prose; the accountable role follows it.
      `<ol class="clause-list">${c.req.clauses
        .map((clause) => `<li><span class="clause-ref">${escapeHtml(`${c.ref}.${clause.n}`)}</span> `
          + `${escapeHtml(resolveText(clause.text, params))} `
          + `<span class="clause-owner">${escapeHtml(TP('mandatory.colAccountable', 'Accountable'))}: `
          + `${escapeHtml(clause.owner ? RN(clause.owner) : TP('mandatory.unassigned', 'Not yet assigned'))}</span></li>`)
        .join('')}</ol>`,
      reg.quotedList(mandatory.indexOf(c), c.ref, Math.max(0, ...c.req.clauses.map((x) => Number(x.n) || 0)))
    ))
    .join('\n');

  const technical = reqs.filter((r) => r.controlNature === 'technical' || r.controlNature === 'hybrid');
  const administrative = reqs.filter((r) => r.controlNature === 'administrative' || r.controlNature === 'physical');

  const paramRows = Object.entries(model.parameters).map(([k, v]) => [
    PL(k),
    resolveText(String(v), params)
  ]);

  return {
    docType: 'standard',
    title: docTitle(model, 'Standard'),
    provenance: P.STANDARD,
    sections: [
      section('purpose', 'Purpose',
        joinBlocks(
          h.p(TP('standard.purposeLead',
            `This Standard defines the mandatory, measurable requirements that implement the ${model.name} Policy at ${params.orgName}.`,
            { org: params.orgName, policy: docTitle(model, 'Policy') }))
        ), P.STANDARD, []),

      section('scope', 'Scope',
        joinBlocks(
          h.p(isOrgWideScope(params)
            ? TP('standard.scopeOrgWide', `This Standard applies across the whole of ${params.orgName}, within the scope of the ${model.name} Policy, and sets measurable requirements for:`,
              { org: params.orgName, policy: docTitle(model, 'Policy') })
            : TP('standard.scopeFor', `This Standard applies within the scope of the ${model.name} Policy, and sets measurable requirements for:`,
              { policy: docTitle(model, 'Policy') })),
          h.ul(reqs.map((r) => resolveText(r.title, params))),
          technical.length
            ? h.p(TP('standard.scopePlatforms', 'Technical requirements apply to every platform capable of enforcing them. Where a platform cannot enforce a requirement, a documented exception with compensating controls is required before the platform enters or remains in service.'))
            : null
        ), P.STANDARD, []),

      section('mandatory', 'Mandatory Requirements',
        joinBlocks(
          reg.anyQuoted
            ? h.p(TP('standard.regulatoryLead', `Beneath each requirement, the legislative and regulatory controls it implements are set out in full, in the publisher's own words, and are mandatory as written; a subcontrol is numbered beneath the control that introduces it. Where a quoted control refers to "the organization", it means ${params.orgName}.`, { org: params.orgName }))
            : '',
          mandatoryBody,
          ...reg.notes
        ), P.STANDARD,
        reqs.flatMap((r) => refsForRequirement(model.key, r, frameworkCodes))),

      section('parameters', 'Defined Values',
        joinBlocks(
          h.p(TP('parameters.lead', 'The following values are the agreed organisational parameters for this domain. Any document, configuration or control referring to these commitments shall use these values.')),
          h.table([T('Parameter'), TP('parameters.colValue', 'Agreed value')], paramRows),
          h.callout('warning', TP('parameters.changeTitle', 'Change control'),
            TP('parameters.change', 'Changing a value in this table changes an organisational commitment. Amendments require Policy Owner approval and shall be propagated to the Procedure, the control library and any affected configuration baseline.'))
        ), P.STANDARD, Object.keys(model.parameters).map((k) => ref.parameter(k))),

      section('technical', 'Technical Requirements',
        technical.length
          ? joinBlocks(
              h.p(TP('technical.lead', 'The following requirements are enforced through technical configuration and shall be verifiable by configuration export, scan or platform report:')),
              h.table([T('Ref'), T('Requirement'), TP('technical.colPoint', 'Enforcement point'), TP('technical.colVerification', 'Verification')],
                technical.map((r) => {
                  const i = reqs.indexOf(r);
                  return [`3.${i + 1}`, r.title,
                    r.controlNature === 'hybrid'
                      ? TP('technical.hybrid', 'Technical with procedural support')
                      : TP('technical.configuration', 'Technical configuration'),
                    r.evidence[0] || TP('technical.defaultEvidence', 'Configuration evidence')];
                }))
            )
          : h.p(TP('technical.administrativeOnly', 'This domain is implemented primarily through administrative controls. Technical enforcement requirements are specified in the related domain Standards.')),
        P.STANDARD, technical.map((r) => ref.requirement(model.key, r.key))),

      section('controls', 'Minimum Controls',
        joinBlocks(
          h.p(TP('controls.lead', 'The following controls are the minimum required to satisfy this Standard. They are maintained in the Control Library and tested on the stated frequency.')),
          h.table([T('Control ID'), T('Control'), T('Type'), T('Frequency'), TP('controls.colResponsible', 'Responsible role')],
            reqs.map((r, i) => [
              `${domainShort(model.key)}-${String(i + 1).padStart(3, '0')}`,
              r.controlName,
              T(r.controlType),
              resolveText(r.frequency, params),
              RN(defaultResponsible(model, r))
            ]))
        ), P.STANDARD, reqs.map((r) => ref.requirement(model.key, r.key))),

      section('exceptions', 'Exceptions',
        joinBlocks(
          h.p(TP('standard.exceptionsLead', 'Exceptions to this Standard follow the exception process defined in the Policy.')),
          h.ul([
            TP('standard.exceptionTechnical', 'Technical exceptions shall record the platform limitation preventing compliance.'),
            TP('standard.exceptionCompensating', 'A compensating control shall be identified and its operation evidenced for the duration of the exception.'),
            TP('standard.exceptionCritical', 'Exceptions to requirements rated Critical risk shall require Cybersecurity Steering Committee approval.')
          ])
        ), P.STANDARD, []),

      section('monitoring', 'Monitoring',
        joinBlocks(
          h.p(TP('standard.monitoringLead', 'Compliance with this Standard is monitored as follows:')),
          h.table([T('Requirement'), T('Indicator'), T('Frequency'), TP('standard.colReportedTo', 'Reported to')],
            reqs.filter((r) => r.kpi).map((r) => [r.title, resolveText(r.kpi, params), resolveText(r.frequency, params), RN('grc_manager')]))
        ), P.STANDARD, []),

      section('compliance', 'Compliance',
        joinBlocks(
          h.p(TP('standard.complianceLead', 'This Standard supports compliance with the following authoritative sources:')),
          h.table([T('Source'), TP('compliance.colRequirements', 'Referenced requirements')],
            frameworks.map((f) => [fwName(f), policyRefLabel(reqs.flatMap((r) => applicableRefs(r, [f.code])))])),
          h.p(TP('standard.nonCompliance', 'Non-compliance identified through testing or audit shall be recorded as a finding, risk-rated and tracked to closure.'))
        ), P.FRAMEWORK, [])
    ]
  };
}

/** The role carrying 'R' for the activity most closely matching the control. */
/**
 * The roles that carry out most of a domain's activities: those holding R on
 * the most RACI rows, governance roles aside, since owning and measuring the
 * Policy are named separately.
 */
function implementers(model) {
  // Internal audit is named separately too, as independent assurance. Three
  // rather than two: a domain whose remediation sits with IT dropped IT from
  // the list whenever two security roles held more rows.
  const assurance = new Set(['ciso', 'grc_manager', 'internal_auditor', 'head_internal_audit']);
  const counts = new Map();
  for (const a of model.raciActivities) {
    for (const [code, value] of Object.entries(a.assign)) {
      if (value === 'R' && !assurance.has(code)) counts.set(code, (counts.get(code) || 0) + 1);
    }
  }
  const ranked = [...counts].sort((a, b) => b[1] - a[1]).map(([code]) => code);
  return ranked.length ? ranked.slice(0, 3) : ['ciso'];
}

function defaultResponsible(model, req) {
  const words = req.controlName.toLowerCase().split(/\W+/).filter((w) => w.length > 4);
  let best = null;
  let bestScore = 0;
  for (const activity of model.raciActivities) {
    const text = activity.activity.toLowerCase();
    const score = words.reduce((acc, w) => acc + (text.includes(w) ? 1 : 0), 0);
    if (score > bestScore) { bestScore = score; best = activity; }
  }
  const chosen = best || model.raciActivities[0];
  return Object.keys(chosen.assign).find((k) => chosen.assign[k] === 'R') || model.roles[0];
}

function defaultAccountable(model, req) {
  const words = req.controlName.toLowerCase().split(/\W+/).filter((w) => w.length > 4);
  let best = null;
  let bestScore = 0;
  for (const activity of model.raciActivities) {
    const text = activity.activity.toLowerCase();
    const score = words.reduce((acc, w) => acc + (text.includes(w) ? 1 : 0), 0);
    if (score > bestScore) { bestScore = score; best = activity; }
  }
  const chosen = best || model.raciActivities[0];
  return Object.keys(chosen.assign).find((k) => chosen.assign[k] === 'A') || 'ciso';
}

export { defaultResponsible, defaultAccountable };

// ----------------------------------------------------------- procedure -----

/**
 * A KPI the reader can act on states how it is measured, from what, how often
 * and by whom. Where the domain gives those, they are shown; either way the
 * section says what happens when a target is missed.
 */
/**
 * A step whose outcome is a decision a person is accountable for: one with a
 * decision point, or one that approves, accepts or authorises. Carrying out
 * an approved action (provisioning access) is not itself a decision.
 */
const HUMAN_DECISION = /approv|accept|authori[sz]|sign[- ]off|exception|اعتماد|قبول|إقرار|موافقة|استثناء|تفويض/i;
function humanDecision(step) {
  return Boolean(step.decision) || HUMAN_DECISION.test(step.name || '');
}

/**
 * A KPI derived from a control states how it is measured from what the
 * control already records: the indicator as written, the control's own
 * frequency, its accountable role and its first item of evidence. Nothing is
 * added that the knowledge base does not hold.
 */
function completeKpis(kpis, model) {
  return kpis.map((k) => {
    if (!k.requirementKey) return k;
    const req = model.requirements.find((r) => r.key === k.requirementKey);
    if (!req) return k;
    // An authored KPI states its own calculation; what it lacks comes from
    // the control it measures.
    if (k.method) {
      return {
        ...k,
        source: k.source || req.evidence?.[0] || null,
        frequency: k.frequency || req.frequency || null,
        owner: k.owner || RN(defaultAccountable(model, req))
      };
    }
    const text = String(k.target || '');
    const match = text.match(/\((?:target|المستهدف)\s*:\s*([^)]+)\)\s*$/i);
    return {
      ...k,
      method: match ? text.slice(0, match.index).trim() : text,
      target: match ? match[1].trim() : text,
      source: req.evidence?.[0] || null,
      frequency: req.frequency || null,
      owner: RN(defaultAccountable(model, req))
    };
  });
}

function kpiBody(kpis, params) {
  const R = (text) => (text ? resolveText(text, params) : '—');
  const detailed = kpis.some((k) => k.method || k.source || k.frequency || k.owner);
  const table = detailed
    ? h.table(
      [T('Indicator'), TP('kpis.colMethod', 'Measurement'), T('Source'), T('Frequency'), T('Owner'), TP('kpis.colTarget', 'Target')],
      kpis.map((k) => [R(k.name), R(k.method), R(k.source), R(k.frequency), R(k.owner), R(k.target)]))
    : h.table([T('Indicator'), TP('kpis.colTarget', 'Target')], kpis.map((k) => [R(k.name), R(k.target)]));
  return joinBlocks(
    table,
    h.p(TP('kpis.onMiss', 'Where an indicator misses its target, its owner records the cause and a corrective action with a due date in the next performance report. A target missed in two consecutive periods is escalated to the Policy owner.'))
  );
}

function resolveStep(step, params) {
  const out = { ...step };
  for (const key of ['name', 'detail', 'actor', 'input', 'output']) {
    if (typeof out[key] === 'string') out[key] = resolveText(out[key], params);
  }
  if (out.decision) {
    out.decision = Object.fromEntries(Object.entries(out.decision).map(([k, v]) => [k, typeof v === 'string' ? resolveText(v, params) : v]));
  }
  return out;
}

export function buildProcedureDoc({ model, params, frameworkCodes }) {
  const proc = model.procedure;
  const steps = proc.steps.map((s, i) => ({ ...s, no: i + 1 }));
  const decisions = steps.filter((s) => s.decision);

  // One table, one row per step: what starts the step, what is done and by
  // whom, and what it hands on. This is the form procedures are written in at
  // Saudi organisations, and it makes a gap visible on the page — a step that
  // produces nothing, or that waits for something no earlier step produced.
  // In an Arabic document the table direction puts the input column at the
  // reader's right, where the row starts.
  const R = (text) => escapeHtml(resolveText(text, params));
  // Each step states when it runs, what shows it was done, whether the process
  // may go on without it, and whether the decision is a person's to make, so
  // a reader or an authorised AI Agent can follow it without guessing.
  const label = (key, fallback) => `<strong>${escapeHtml(TP(key, fallback))}</strong>`;
  const when = (s, i) => (i > 0 && s.input && s.input === steps[i - 1].output
    ? TP('procedure.whenAfter', `On completion of step ${i}.`, { step: i })
    : TP('procedure.whenOn', `On receipt of ${resolveText(s.input || '', params).replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase())}.`, { input: resolveText(s.input || '', params) }));
  const stepCell = (s, i) =>
    `<strong>${s.no}. ${R(s.name)}:</strong> ${R(s.detail)}` +
    (s.decision
      ? `<br><strong>${escapeHtml(TP('procedure.decision', 'Decision:'))}</strong> ${R(s.decision.question)}` +
        `<br><strong>${escapeHtml(TP('procedure.ifYes', 'Yes'))}:</strong> ${R(s.decision.yes)}` +
        `<br><strong>${escapeHtml(TP('procedure.ifNo', 'No'))}:</strong> ${R(s.decision.no)}`
      : '') +
    `<br>${label('procedure.when', 'When:')} ${escapeHtml(when(s, i))}` +
    (s.output ? `<br>${label('procedure.evidence', 'Evidence of completion:')} ${escapeHtml(TP('procedure.evidenceRecord', `${resolveText(s.output, params)}, retained as a record of this Procedure.`, { output: resolveText(s.output, params) }))}` : '') +
    (s.decision ? `<br>${label('procedure.gate', 'Gate:')} ${escapeHtml(TP('procedure.gateText', `the process does not continue to step ${s.no + 1} until this decision is recorded.`, { next: s.no + 1 }))}` : '') +
    (humanDecision(s) ? `<br>${label('procedure.humanDecision', 'Decision authority:')} ${escapeHtml(TP('procedure.humanDecisionText', `${resolveText(s.actor, params)} decides. An AI Agent may prepare information for this step but does not make the decision.`, { actor: resolveText(s.actor, params) }))}` : '');
  const stepBody = joinBlocks(
    '<table class="proc-table">' +
      '<colgroup><col class="w-22"><col class="w-40"><col class="w-16"><col class="w-22"></colgroup>' +
      `<thead><tr>${[TP('procedure.colInput', 'Input'), T('Step'), TP('procedure.colResponsible', 'Responsible'), TP('procedure.colOutput', 'Output')]
        .map((x) => `<th scope="col">${escapeHtml(x)}</th>`).join('')}</tr></thead>` +
      `<tbody>${steps.map((s) => '<tr>' +
        `<td>${s.input ? R(s.input) : '—'}</td>` +
        `<td>${stepCell(s, steps.indexOf(s))}</td>` +
        // The actor owns the lane in the process flow; a second party that
        // acts with them is named here rather than folded into the actor,
        // which would give the pair a swimlane of its own beside each of
        // theirs.
        `<td>${R(s.actor)}${s.support ? ` <span class="muted">${escapeHtml(TP('procedure.withActor', `with ${resolveText(s.support, params)}`, { actor: resolveText(s.support, params) }))}</span>` : ''}</td>` +
        `<td>${s.output ? R(s.output) : '—'}</td>` +
        '</tr>').join('')}</tbody></table>`
  );

  // Lanes as columns and steps as rows: a procedure has two to seven actors and
  // six to nine steps, so this is the orientation that fits a page, and it
  // reads top to bottom in the order the process runs. In an Arabic document
  // the table direction reverses the columns with it, so the first lane stays
  // where the reader starts.
  const lane = swimlanes(steps, (text) => resolveText(text, params));
  const swimlaneGrid = h.table(
    [T('Step'), ...lane.lanes],
    lane.rows.map((row) => [
      String(row.no).padStart(2, '0'),
      ...lane.lanes.map((_, i) => (i === row.lane
        ? `${row.decision ? '◆ ' : ''}${row.name}`
        : ''))
    ])
  );

  return {
    docType: 'procedure',
    title: docTitle(model, 'Procedure'),
    provenance: P.PROCEDURE,
    // The flowchart shows the step text as the reader sees it in the table,
    // with the organisation's values in place of {{placeholders}}.
    flow: { steps: steps.map((s) => resolveStep(s, params)), title: docTitle(model, 'Process Flow'), lanes: lane.lanes, rows: lane.rows },
    sections: [
      section('purpose', 'Purpose',
        joinBlocks(
          h.p(resolveText(proc.purpose, params)),
          h.p(TP('procedure.implementsShort',
            `This Procedure implements the ${model.name} Policy and ${model.name} Standard.`,
            { policy: docTitle(model, 'Policy'), standard: docTitle(model, 'Standard') }))
        ), P.PROCEDURE, []),

      section('scope', 'Scope',
        joinBlocks(
          h.p(isOrgWideScope(params)
            ? TP('procedure.scopeOrgWide',
              `This Procedure applies to all personnel across ${params.orgName} performing the activities described, in every business unit and location, within the scope of the ${model.name} Policy.`,
              { org: params.orgName, policy: docTitle(model, 'Policy') })
            : TP('procedure.scope',
              `This Procedure applies to all personnel performing the activities described, across the scope defined in the ${model.name} Policy.`,
              { policy: docTitle(model, 'Policy') })),
          // What the procedure covers in its own words, or else its steps:
          // either is specific to this procedure, unlike a restated policy scope.
          ...(proc.scope?.length
            ? [h.p(TP('procedure.scopeCovers', 'In particular, it covers:')), h.ul(proc.scope.map((p) => resolveText(p, params)))]
            : (proc.steps?.length
              ? [h.p(TP('procedure.scopeActivities', 'It covers the following activities:')),
                h.ul(proc.steps.map((step) => resolveText(step.name || '', params)).filter(Boolean))]
              : []))
        ),
        P.PROCEDURE, []),

      section('preconditions', 'Preconditions',
        joinBlocks(h.p(TP('procedure.preconditionsLead', 'The following shall be in place before this Procedure is executed:')), h.ul(proc.preconditions.map((p) => resolveText(p, params)))),
        P.PROCEDURE, []),

      section('inputs', 'Inputs',
        joinBlocks(h.p(TP('procedure.inputsLead', 'This Procedure takes the following inputs:')), h.ul(proc.inputs.map((p) => resolveText(p, params)))),
        P.PROCEDURE, []),

      section('process', 'Process Overview',
        joinBlocks(
          h.p(TP('procedure.processLead', 'The process proceeds through the following stages:')),
          swimlaneGrid
        ), P.PROCEDURE, []),

      section('steps', 'Detailed Steps', stepBody, P.PROCEDURE, [ref.requirement(model.key, 'procedure')]),

      section('escalation', 'Escalation',
        joinBlocks(
          h.p(TP('procedure.escalationLead', 'The following conditions require escalation:')),
          h.ul(proc.escalation.map((p) => resolveText(p, params))),
          // Who raises an escalation and by when, so a condition nobody owns
          // is not left to wait for the next review.
          h.p(TP('procedure.escalationRule', 'The person who identifies the condition raises the escalation. Unless a shorter time is stated above, it is raised within 1 business day, and the escalation, the decision taken and its owner are recorded.')),
          h.p(TP('procedure.failuresLead', 'In addition, whatever the step:')),
          h.ul([
            TP('procedure.failedStep', 'A step that fails or cannot be completed is not skipped: the responsible role records the failure and its cause, the steps that depend on its output do not start, and the failure is escalated under this section.'),
            TP('procedure.overdueStep', 'An action not completed by its due date is escalated to the accountable role of the step, and then to the Policy owner if it is still open after a further 5 business days.'),
            TP('procedure.incidentStep', 'Anything suggesting a cybersecurity incident is reported at once through the Incident Management process, and the step waits for its direction.')
          ])
        ),
        P.PROCEDURE, []),

      section('outputs', 'Outputs',
        joinBlocks(h.p(TP('procedure.outputsLead', 'Successful execution produces:')), h.ul(proc.outputs.map((p) => resolveText(p, params)))),
        P.PROCEDURE, []),

      section('records', 'Records and Evidence',
        joinBlocks(
          h.p(TP('procedure.recordsLead', 'The following records shall be created and retained. These records are the evidence relied upon during control testing and audit.')),
          h.ul(proc.records.map((p) => resolveText(p, params))),
          h.p(TP('procedure.recordsRetention', 'The periods stated are minimums. Where the organisation\'s records retention schedule or a legal or regulatory requirement sets a longer period, the longer period applies.'))
        ), P.PROCEDURE, []),

      section('kpis', 'Key Performance Indicators', kpiBody(completeKpis(proc.kpis, model), params), P.PROCEDURE, []),

      section('roles', 'Roles',
        joinBlocks(
          h.p(TP('procedure.rolesSteps', 'The roles that perform this Procedure, and the steps each performs:')),
          // A count of RACI activities told the reader nothing they could act
          // on; the steps a role performs are what it needs to know.
          h.table([T('Role'), TP('procedure.colSteps', 'Steps')],
            lane.lanes.map((actor, l) => [
              actor,
              lane.rows.filter((row) => row.lane === l).map((row) => String(row.no)).join(activeT.language === 'ar' ? '، ' : ', ')
            ]))
        ), P.PROCEDURE, []),

      section('ai_agents', 'AI Agent Support and Boundaries',
        joinBlocks(
          h.p(TP('procedure.agentsLead', 'An authorised AI Agent may support this Procedure within the permissions granted to it:')),
          h.ul([
            TP('procedure.agentsMay', 'It may analyse inputs, prepare documentation, collect and check evidence, validate completeness and run workflow tasks assigned to it.'),
            TP('procedure.agentsMayNot', 'It does not approve risks, grant exceptions, authorise changes to production, or make any decision this Procedure assigns to a named role.'),
            TP('procedure.agentsTrace', 'Each action it takes is logged with the time, the action performed, the inputs used and the output produced, and is attributable to the person who authorised it.'),
            TP('procedure.agentsAccess', 'It works with least-privilege access and has no access to credentials, secrets or confidential information beyond what its assigned task requires.')
          ]),
          ...(steps.some(humanDecision)
            ? [h.p(TP('procedure.agentsHumanSteps', `Decisions reserved for people in this Procedure: steps ${steps.filter(humanDecision).map((s) => s.no).join(', ')}.`,
              { steps: steps.filter(humanDecision).map((s) => s.no).join(activeT.language === 'ar' ? '، ' : ', ') }))]
            : [])
        ), P.PROCEDURE, []),

      section('exceptions', 'Exceptions',
        joinBlocks(
          h.p(TP('procedure.exceptionsLead', 'Where this Procedure cannot be followed:')),
          h.ul([
            TP('procedure.deviationRecord', 'The deviation shall be recorded at the time it occurs, with the reason and the approver.'),
            TP('procedure.deviationControl', 'Deviations affecting a control required by the Standard shall be raised as an exception under the Policy exception process.'),
            // The rest of the exception lifecycle: request, assessment,
            // independent approval, limits, tracking and closure.
            TP('procedure.exceptionRequest', 'An exception request states the step or requirement not met, the business reason, the systems affected, the duration sought, the compensating controls and the residual risk.'),
            TP('procedure.exceptionAssess', 'The request is assessed by the document custodian with the risk owner, and approved at the authority the Policy sets for its residual risk; it is never approved by the requester or by the person who implements the control alone.'),
            TP('procedure.exceptionLimit', 'No exception may waive a mandatory legal or regulatory requirement, or a security gate or approval this Procedure makes mandatory.'),
            TP('procedure.exceptionTrack', 'An approved exception carries an expiry date, is entered in the exception register, and its compensating controls are monitored for as long as it is in force.'),
            TP('procedure.exceptionClose', 'At expiry the exception is closed with evidence that the requirement is now met, or re-assessed and re-approved; it is never renewed automatically.'),
            TP('procedure.deviationRepeat', 'Repeated deviation for the same cause shall trigger a review of this Procedure rather than continued exception.')
          ])
        ), P.PROCEDURE, [])
    ]
  };
}

// ----------------------------------------------------------- guideline -----

export function buildGuideline({ model, params }) {
  const reqs = model.requirements;
  return {
    docType: 'guideline',
    title: docTitle(model, 'Guideline'),
    provenance: P.GUIDANCE,
    sections: [
      section('purpose', 'Purpose',
        joinBlocks(
          h.p(TP('guideline.purpose', `This Guideline offers non-mandatory implementation advice for the ${model.name} Standard.`,
            { standard: docTitle(model, 'Standard') })),
          h.callout('note', TP('guideline.statusTitle', 'Status of this document'),
            TP('guideline.status', 'This Guideline is advisory. It does not create obligations. Where it appears to conflict with the Policy or Standard, the Policy or Standard prevails.'))
        ), P.GUIDANCE, []),
      section('scope', 'Scope',
        h.p(isOrgWideScope(params)
          ? TP('guideline.scopeOrgWide', `Intended for teams across the whole of ${params.orgName} implementing or operating ${model.name.toLowerCase()} controls.`,
            { domain: model.name, org: params.orgName })
          : TP('guideline.scope', `Intended for teams implementing or operating ${model.name.toLowerCase()} controls at ${params.orgName}.`,
            { domain: model.name, org: params.orgName })), P.GUIDANCE, []),
      section('guidance', 'Implementation Guidance',
        reqs.map((r) => `<h4>${escapeHtml(r.title)}</h4><p>${escapeHtml(resolveText(r.guidance || r.standard, params))}</p>`).join(''),
        P.GUIDANCE, reqs.map((r) => ref.requirement(model.key, r.key))),
      section('pitfalls', 'Common Pitfalls',
        joinBlocks(
          h.p(TP('guideline.pitfallsLead', 'The following are the failure modes most frequently observed in this domain:')),
          h.ul(reqs.map((r) => `${r.title}: ${resolveText(r.risk, params)}`))
        ), P.GUIDANCE, []),
      section('references', 'References',
        h.ul([docTitle(model, 'Policy'), docTitle(model, 'Standard'), docTitle(model, 'Procedure')]), P.GUIDANCE, [])
    ]
  };
}

// ----------------------------------------------- roles & responsibilities --

export function buildRolesDoc({ model, params, roles }) {
  const sections = [
    section('purpose', 'Purpose',
      joinBlocks(
        h.p(TP('roles.purposeLead',
          `This document defines the cybersecurity roles and responsibilities applicable to the ${model.name} domain at ${params.orgName}.`,
          { domain: model.name, org: params.orgName })),
        h.p(TP('roles.purposeContents', 'Each role records its purpose, reporting line, authority, responsibilities, accountabilities, required approvals, escalation duties, competencies and interfaces with other roles.'))
      ), P.POLICY, []),
    section('structure', 'Role Summary',
      h.table([T('Role'), T('Category'), TP('roles.colReportingLine', 'Reporting line')],
        roles.map((r) => [r.name, T(r.category), resolveText(r.reportingLine, params)])),
      P.POLICY, [])
  ];

  for (const role of roles) {
    const accountable = model.raciActivities.filter((a) => a.assign[role.code] === 'A').map((a) => a.activity);
    const responsible = model.raciActivities.filter((a) => a.assign[role.code] === 'R').map((a) => a.activity);
    const consulted = model.raciActivities.filter((a) => ['C', 'S'].includes(a.assign[role.code])).map((a) => a.activity);

    sections.push(section(`role_${role.code}`, role.name,
      joinBlocks(
        `<p class="role-purpose">${escapeHtml(resolveText(role.purpose, params))}</p>`,
        h.table([TP('roles.colAttribute', 'Attribute'), TP('roles.colDefinition', 'Definition')], [
          [TP('roles.colReportingLine', 'Reporting line'), resolveText(role.reportingLine, params)],
          [TP('roles.authority', 'Authority'), resolveText(role.authority, params)],
          [T('Category'), T(role.category)]
        ]),
        h.heading(4, TP('roles.responsibilities', 'Key Responsibilities')), h.ul(role.responsibilities.map((x) => resolveText(x, params))),
        h.heading(4, TP('roles.accountabilities', 'Accountabilities')), h.ul(role.accountabilities.map((x) => resolveText(x, params))),
        h.heading(4, TP('roles.activities', 'Required Activities')), h.ul(role.activities.map((x) => resolveText(x, params))),
        h.heading(4, TP('roles.approvals', 'Required Approvals')), h.ul(role.approvals.map((x) => resolveText(x, params))),
        h.heading(4, TP('roles.escalations', 'Escalation Responsibilities')), h.ul(role.escalations.map((x) => resolveText(x, params))),
        h.heading(4, TP('roles.competencies', 'Required Competencies')), h.ul(role.competencies),
        h.heading(4, TP('roles.interfaces', 'Interfaces with Other Roles')),
        h.table([TP('roles.colInterfacesWith', 'Interfaces with'), TP('roles.colInterfaceNature', 'Nature of the interface')],
          role.interfaces.map((i) => [i.role, i.nature])),
        h.heading(4, TP('roles.raciIn', `RACI Assignment in ${model.name}`, { domain: model.name })),
        h.table([TP('roles.colAssignment', 'Assignment'), TP('roles.colActivities', 'Activities')], [
          [T('Accountable'), accountable.length ? accountable.join('; ') : '—'],
          [T('Responsible'), responsible.length ? responsible.join('; ') : '—'],
          [TP('roles.consultedSupport', 'Consulted / Support'), consulted.length ? consulted.join('; ') : '—']
        ])
      ), P.POLICY, [ref.requirement(model.key, 'roles')]));
  }

  sections.push(section('review', 'Review',
    h.p(TP('roles.review', 'Role definitions shall be reviewed at least annually and whenever the organisational structure changes. Vacant roles shall be reported to the Chief Information Security Officer and reassigned within 10 business days.')),
    P.POLICY, []));

  return { docType: 'roles', title: docTitle(model, 'Roles and Responsibilities'), provenance: P.POLICY, sections };
}

// ---------------------------------------------------------------- RACI -----

export function buildRaciDoc({ model, params, mode = 'raci' }) {
  const cols = model.roles;
  const headers = [T('Activity'), T('Phase'), ...cols.map((c) => RS(c))];
  const rows = model.raciActivities.map((a) => [
    a.activity,
    a.phase ? T(a.phase) : '—',
    ...cols.map((c) => a.assign[c] || '')
  ]);

  const LEGEND = {
    R: [T('Responsible'), TP('raci.defR', 'Performs the activity.')],
    A: [T('Accountable'), TP('raci.defA', 'Answerable for the outcome. Exactly one per activity.')],
    S: [T('Supportive'), TP('raci.defS', 'Provides resources or assistance to the responsible role.')],
    C: [T('Consulted'), TP('raci.defC', 'Provides input before the activity completes. Two-way communication.')],
    I: [T('Informed'), TP('raci.defI', 'Told of the outcome. One-way communication.')]
  };
  const legend = (mode === 'rasci' ? ['R', 'A', 'S', 'C', 'I'] : ['R', 'A', 'C', 'I'])
    .map((code) => [code, ...LEGEND[code]]);

  return {
    docType: 'raci',
    title: docTitle(model, 'RACI Matrix'),
    provenance: P.POLICY,
    matrix: { cols, activities: model.raciActivities, mode },
    sections: [
      section('purpose', 'Purpose',
        h.p(TP('raci.purpose',
          `This matrix assigns responsibility and accountability for each ${model.name} activity at ${params.orgName}. Exactly one role is Accountable for every activity.`,
          { domain: model.name, org: params.orgName })),
        P.POLICY, []),
      section('legend', 'Legend',
        h.table([TP('raci.colCode', 'Code'), TP('raci.colMeaning', 'Meaning'), TP('roles.colDefinition', 'Definition')], legend),
        P.POLICY, []),
      section('matrix', 'Matrix', h.table(headers, rows), P.POLICY, [ref.requirement(model.key, 'raci')]),
      section('notes', 'Notes',
        h.ul([
          TP('raci.noteOneAccountable', 'Exactly one role is Accountable for each activity. Where two roles appear to share accountability, the matrix has not yet been agreed.'),
          TP('raci.noteDelegation', 'Accountability may not be delegated; responsibility may.'),
          TP('raci.noteConsulted', 'Roles listed as Consulted shall be engaged before the activity completes, not informed afterwards.'),
          TP('raci.noteReview', 'This matrix is reviewed whenever the organisational structure changes and at least annually.')
        ]), P.POLICY, [])
    ]
  };
}

// ------------------------------------------------------- control matrix ----

export function buildControlMatrix({ model, params, frameworkCodes, controls }) {
  return {
    docType: 'control_matrix',
    title: docTitle(model, 'Control Matrix'),
    provenance: P.STANDARD,
    sections: [
      section('purpose', 'Purpose',
        h.p(TP('matrix.purpose',
          `This matrix records the ${model.name} controls, their attributes, the evidence that demonstrates their operation, and the authoritative requirements they satisfy.`,
          { domain: model.name })),
        P.STANDARD, []),
      section('matrix', 'Control Matrix',
        h.table(
          [T('Control ID'), T('Control'), T('Type'), T('Frequency'), T('Responsible'), T('Risk'), TP('matrix.colMapping', 'Framework mapping')],
          controls.map((c) => [c.control_id, c.name, `${T(c.control_type)} / ${T(c.control_nature)}`, c.frequency, c.responsible_role, T(c.risk_rating), c.mappingLabel || '—'])
        ), P.STANDARD, []),
      section('evidence', 'Evidence Requirements',
        h.table([T('Control ID'), TP('matrix.colEvidence', 'Evidence required'), TP('matrix.colCollection', 'Collection frequency')],
          controls.flatMap((c) => c.evidenceItems.map((e) => [c.control_id, e, c.frequency]))),
        P.STANDARD, []),
      section('kpis', 'Control Indicators',
        h.table([T('Control ID'), T('Indicator'), T('Risk addressed')], controls.map((c) => [c.control_id, c.kpi || '—', c.risk])),
        P.STANDARD, [])
    ]
  };
}

// -------------------------------------------------------- framework doc ----

export function buildFrameworkDoc({ model, params, frameworks, frameworkCodes }) {
  const reqs = model.requirements;
  return {
    docType: 'framework',
    title: docTitle(model, 'Control Framework'),
    provenance: P.POLICY,
    sections: [
      section('purpose', 'Purpose',
        h.p(TP('framework.purpose',
          `This document describes the ${params.orgName} control framework for the ${model.name} domain and how it maps to the adopted authoritative sources.`,
          { org: params.orgName, domain: model.name })),
        P.POLICY, []),
      section('structure', 'Framework Structure',
        joinBlocks(
          h.p(TP('framework.structureLead', 'The framework follows the organisation-wide governance hierarchy:')),
          h.ol([
            TP('framework.tierRegulation', 'Regulation and framework — authoritative external requirements.'),
            TP('framework.tierControl', 'Organisational control — the control the organisation operates to satisfy them.'),
            TP('framework.tierPolicy', 'Policy — the mandatory organisational position.'),
            TP('framework.tierStandard', 'Standard — measurable requirements implementing the policy.'),
            TP('framework.tierProcedure', 'Procedure — the steps by which requirements are carried out.'),
            TP('framework.tierWorkInstruction', 'Work instruction — platform-specific execution detail.'),
            TP('framework.tierEvidence', 'Evidence — the record demonstrating the control operated.')
          ])
        ), P.POLICY, []),
      section('sources', 'Adopted Sources',
        joinBlocks(
          h.table([T('Source'), TP('framework.colPublisher', 'Publisher'), T('Type'), TP('framework.colVersion', 'Version')],
            frameworks.map((f) => [fwName(f), fwPublisher(f),
              f.kind === 'regulation' ? TP('framework.kindRegulatory', 'Regulatory') : TP('framework.kindFramework', 'Framework'),
              fwVersion(f) || '—'])),
          h.callout('note', TP('framework.provenanceTitle', 'Provenance'),
            TP('framework.provenance', 'Requirements drawn from these sources are authoritative. Controls, policies, standards and procedures produced by the organisation are organisational content and are labelled as such throughout this platform.'))
        ), P.FRAMEWORK, []),
      section('coverage', 'Control Coverage',
        h.table([TP('framework.colControl', 'Organisational control'), TP('framework.colAddresses', 'Addresses')],
          reqs.map((r, i) => [`${domainShort(model.key)}-${String(i + 1).padStart(3, '0')} — ${r.controlName}`, refLabel(applicableRefs(r, frameworkCodes))])),
        P.POLICY, []),
      section('governance', 'Framework Governance',
        h.ul([
          TP('framework.govOwner', 'The Chief Information Security Officer owns this framework.'),
          TP('framework.govMapping', 'The Cybersecurity GRC Manager maintains the mapping between source requirements and organisational controls.'),
          TP('framework.govReview', 'Mapping coverage is reviewed at least annually and whenever an adopted source is revised.'),
          TP('framework.govGaps', 'Coverage gaps are recorded in the gap assessment and tracked to closure.')
        ]), P.POLICY, [])
    ]
  };
}
