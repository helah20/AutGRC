/**
 * Knowledge base entry point.
 *
 * Assembles the domain requirement models from their source modules,
 * normalises the two authoring formats into one shape, and validates
 * referential integrity at load time so that a broken seed fails fast
 * rather than producing a subtly wrong governance document.
 */

import { DOMAIN_META, DOMAIN_INDEX, DOMAIN_CATEGORIES, domainName, domainShort, resolveText, unresolvedPlaceholders } from './domains.js';
import { FRAMEWORKS, REQUIREMENTS, CROSSWALKS, SOURCE_NOTE } from './frameworks.js';
import { ROLE_LIBRARY, ROLE_INDEX, roleName, roleShort, localisedRole, localisedRoles } from './roles.js';
import { buildProcedure, uniqueKpis, splitClauses, STD_ROLES } from './req-helpers.js';
import { ACCESS_DOMAINS } from './req-access.js';
import { OPERATE_DOMAINS } from './req-operate.js';
import { DATA_DOMAINS } from './req-data.js';
import { GOVERN_DOMAINS } from './req-govern.js';
import { TECH_DOMAINS } from './req-tech.js';
import { RESILIENCE_DOMAINS } from './req-resilience.js';
import { STEP_IO, withStepIo } from './step-io.js';
import { AR_STEP_IO } from './ar/ar-step-io.js';
import {
  AR_DOMAINS, LANGUAGES, isTranslated, translatedDomains,
  arText, arParameters, arObjectives, arDomainName, arFrequency, arParameterLabel, AR_ROLES,
  AR_PROCEDURES, arProcedure
} from './ar/index.js';

const SOURCES = [ACCESS_DOMAINS, OPERATE_DOMAINS, DATA_DOMAINS, GOVERN_DOMAINS, TECH_DOMAINS, RESILIENCE_DOMAINS];

/**
 * The clauses of one requirement's Standard, each with the role accountable
 * for it.
 *
 * A Standard paragraph states several separate requirements, and until now the
 * document rendered the paragraph whole. That leaves a reader to work out how
 * many obligations a requirement actually contains, and it names one
 * accountable role for all of them — when in practice the party who approves
 * an exception is rarely the party who configures the platform. The clause is
 * the unit an auditor cites and the unit somebody has to answer for, so it is
 * the unit the document renders.
 *
 * The text comes from the prose, so there is one source of truth for it and
 * the two languages stay comparable. Only the owners are authored, one role
 * code per clause, in `clauseOwners`. A count that does not match the clauses
 * derived from the prose is a load-time failure rather than a document that
 * silently attributes a clause to the wrong function.
 */
function clausesFor(domainKey, requirement, text) {
  const texts = splitClauses(text);
  const owners = requirement.clauseOwners || [];
  return texts.map((clause, i) => ({
    n: i + 1,
    text: clause,
    // Null rather than a fallback: an unauthored owner is reported by
    // validateKnowledgeBase and rendered as unassigned, because guessing one
    // from the requirement's default would read as a decision somebody made.
    owner: owners[i] || null
  }));
}

/** Normalise both authoring formats into a single domain-model shape. */
function assemble() {
  const models = {};
  for (const source of SOURCES) {
    for (const [key, raw] of Object.entries(source)) {
      if (models[key]) throw new Error(`Duplicate domain model for "${key}"`);
      const meta = DOMAIN_INDEX[key];
      if (!meta) throw new Error(`Domain model "${key}" has no entry in DOMAIN_META`);

      const built = raw.procedure
        ? raw.procedure
        : buildProcedure(meta.name, raw.procedureSeed, raw.requirements);
      const procedure = { ...built, steps: withStepIo(built.steps, STEP_IO[key]) };
      // A derived KPI list is the control KPIs verbatim, so the Arabic one is
      // derived from the Arabic control KPIs rather than authored as a copy of
      // a copy. An authored list states process-level indicators the controls
      // do not — "provisioning timeliness" is not any one control's measure —
      // and those are translated as content.
      const kpisDerived = !raw.procedure && !raw.procedureSeed?.kpis;

      // Compact seeds do not list roles explicitly; derive them from the RACI.
      // A declared list keeps its order; a role the RACI assigns but the list
      // omits is added rather than silently dropped from the matrix.
      const assigned = raw.raciActivities.flatMap((a) => Object.keys(a.assign));
      const roles = [...new Set([...(raw.roles || []), ...assigned])];

      models[key] = {
        key,
        name: meta.name,
        short: meta.short,
        category: meta.category,
        description: meta.description,
        objectives: raw.objectives,
        // Optional: the estate this domain governs, and the implementation
        // guides that help apply its regulatory controls without being
        // requirements themselves.
        scope: raw.scope || null,
        // Optional: the technical terms the Policy defines, in the order a
        // reader meets them.
        definitions: raw.definitions || [],
        guides: raw.guides || [],
        outsideActors: raw.outsideActors || [],
        // The regulation written for this domain, which a document should cite
        // when the organisation is subject to it.
        principal: raw.principal || [],
        parameters: raw.parameters || {},
        requirements: raw.requirements.map((r, i) => ({
          ...r, index: i + 1, clauses: clausesFor(key, r, r.standard)
        })),
        procedure,
        kpisDerived,
        roles,
        // Every role answers for every activity: a role added to one activity
        // is Informed of the others rather than left blank in the matrix.
        raciActivities: raw.raciActivities.map((a) => ({
          ...a, assign: Object.fromEntries(roles.map((r) => [r, a.assign[r] || 'I']))
        }))
      };
    }
  }
  return models;
}

export const DOMAIN_MODELS = assemble();

/** Framework requirement lookup: "ISO-27001::A.8.2" -> requirement tuple. */
const REQ_LOOKUP = new Map();
for (const [code, rows] of Object.entries(REQUIREMENTS)) {
  for (const row of rows) REQ_LOOKUP.set(`${code}::${row[0]}`, row);
}

export function frameworkRequirementExists(code, ref) {
  return REQ_LOOKUP.has(`${code}::${ref}`);
}

export function lookupFrameworkRequirement(code, ref) {
  const row = REQ_LOOKUP.get(`${code}::${ref}`);
  if (!row) return null;
  return { framework: code, ref: row[0], title: row[1], domainKey: row[2], level: row[3], parentRef: row[4] || null };
}

/**
 * Referential integrity check over the seed data. Returns a list of problems;
 * an empty list means the knowledge base is internally consistent.
 */
/**
 * How completely the reference catalogue represents each framework.
 *
 * The catalogue holds identifiers and titles compiled for mapping, not the
 * publications themselves, and it is not complete: ECC-2:2024 has 108 main
 * controls and 92 subcontrols and the catalogue carries 50 control-level rows,
 * with twelve of its twenty-eight subdomains represented only at subdomain level.
 * That is a material fact about what a generated compliance table can claim —
 * a Policy citing "ECC 2-4" is citing a subdomain, not the control inside it —
 * and it was visible nowhere.
 *
 * It is reported rather than fixed. Writing the missing control titles from
 * anywhere other than the publication would be composing regulatory text,
 * which docs/GOVERNANCE.md rule 1 forbids; the remedy is to import the
 * licensed copy, and this is what tells an organisation that it needs to.
 */
export function frameworkCoverage() {
  return FRAMEWORKS.map((framework) => {
    const rows = REQUIREMENTS[framework.code] || [];
    const childCount = new Map();
    for (const row of rows) if (row[4]) childCount.set(row[4], (childCount.get(row[4]) || 0) + 1);

    // A row nothing else names as its parent is as specific as this catalogue
    // gets, so it is what a requirement can map to precisely.
    const detailed = rows.filter((row) => !childCount.has(row[0]));

    // Which rows correspond to the publisher's own control set, so that the
    // comparison is like for like. ECC numbers controls at its third and fourth
    // levels; the ISO count covers Annex A only, while this catalogue also
    // carries the management clauses. Counting leaves for both would compare
    // one framework's controls against another framework's everything.
    // Within those levels, whether a row that has rows beneath it counts as a
    // control itself. The NCA frameworks number a control and its subcontrols
    // alike and publish a total that includes both, so a parent counts. SAMA's
    // continuity framework does not: "2.9 Testing" is a heading over 2.9.1 to
    // 2.9.3, and counting it made the catalogue report 16 of 15 published
    // controls — more than exist.
    const parentsCount = framework.parentsAreControls !== false;
    const controls = framework.controlLevels
      ? rows.filter((row) => framework.controlLevels.includes(row[3])
          && (parentsCount || !childCount.has(row[0])))
      : framework.controlPrefix
        ? rows.filter((row) => String(row[0]).startsWith(framework.controlPrefix) && !childCount.has(row[0]))
        : detailed;

    // A subdomain with no controls beneath it stands in for controls the
    // catalogue does not carry, so a requirement mapping to it is citing the
    // heading rather than the control. Only meaningful where the framework is
    // catalogued below subdomain level at all.
    const hasControlRows = rows.some((row) => row[3] >= 3);
    const groupsWithoutDetail = hasControlRows
      ? rows.filter((row) => row[3] === 2 && !childCount.has(row[0])).map((row) => ({ ref: row[0], title: row[1] }))
      : [];

    return {
      code: framework.code,
      name: framework.name,
      publisher: framework.publisher,
      rows: rows.length,
      detailed: detailed.length,
      controls: controls.length,
      publishedControls: framework.publishedControls ?? null,
      // Null where the publisher count is not recorded: an unknown denominator
      // is reported as unknown rather than assumed to be what we happen to hold.
      completeness: framework.publishedControls
        ? Math.round((controls.length / framework.publishedControls) * 100)
        : null,
      groupsWithoutDetail
    };
  });
}

export function validateKnowledgeBase() {
  const problems = [];
  const frameworkCodes = new Set(FRAMEWORKS.map((f) => f.code));

  for (const code of Object.keys(REQUIREMENTS)) {
    if (!frameworkCodes.has(code)) problems.push(`REQUIREMENTS has entries for unknown framework "${code}"`);
  }

  for (const model of Object.values(DOMAIN_MODELS)) {
    const seenKeys = new Set();
    for (const req of model.requirements) {
      if (seenKeys.has(req.key)) problems.push(`${model.key}: duplicate requirement key "${req.key}"`);
      seenKeys.add(req.key);
      for (const field of ['policy', 'standard', 'controlName', 'risk', 'evidence', 'refs']) {
        if (!req[field]) problems.push(`${model.key}.${req.key}: missing "${field}"`);
      }
      // Every placeholder must resolve against the domain parameter set.
      for (const text of [req.policy, req.standard, req.kpi, req.frequency]) {
        for (const ph of unresolvedPlaceholders(text)) {
          if (ph !== 'orgName' && !(ph in model.parameters)) {
            problems.push(`${model.key}.${req.key}: placeholder {{${ph}}} has no parameter`);
          }
        }
      }
      // Every clause must name the role accountable for it. A missing owner is
      // reported rather than defaulted: the point of the clause list is that
      // the reader can see who answers for each obligation, and a guessed role
      // reads exactly like one somebody decided.
      if (!Array.isArray(req.clauseOwners)) {
        problems.push(`${model.key}.${req.key}: no clauseOwners for its ${req.clauses.length} Standard clause(s)`);
      } else if (req.clauseOwners.length !== req.clauses.length) {
        problems.push(
          `${model.key}.${req.key}: ${req.clauseOwners.length} clauseOwners for ${req.clauses.length} Standard clause(s)`
        );
      } else {
        for (const [i, code] of req.clauseOwners.entries()) {
          if (!ROLE_INDEX[code]) problems.push(`${model.key}.${req.key}: clause ${i + 1} names unknown role "${code}"`);
        }
      }

      for (const [code, refs] of Object.entries(req.refs || {})) {
        if (!frameworkCodes.has(code)) {
          problems.push(`${model.key}.${req.key}: unknown framework "${code}"`);
          continue;
        }
        for (const ref of refs) {
          if (!frameworkRequirementExists(code, ref)) {
            problems.push(`${model.key}.${req.key}: ${code} reference "${ref}" not in catalogue`);
          }
        }
      }
    }

    // A placeholder was only checked inside the steps, so one written into an
    // input, output, escalation condition or record would have reached the
    // document as literal "{{name}}" text.
    for (const field of ['inputs', 'outputs', 'escalation', 'records']) {
      for (const [i, text] of (model.procedure[field] || []).entries()) {
        for (const ph of unresolvedPlaceholders(text)) {
          if (ph !== 'orgName' && !(ph in model.parameters)) {
            problems.push(`${model.key}: procedure ${field} ${i + 1} placeholder {{${ph}}} has no parameter`);
          }
        }
      }
    }

    for (const step of model.procedure.steps) {
      for (const ph of unresolvedPlaceholders(`${step.detail} ${step.name} ${step.actor}`)) {
        if (ph !== 'orgName' && !(ph in model.parameters)) {
          problems.push(`${model.key}: procedure step "${step.name}" placeholder {{${ph}}} has no parameter`);
        }
      }
    }

    for (const activity of model.raciActivities) {
      const values = Object.values(activity.assign);
      const accountable = values.filter((v) => v === 'A').length;
      const responsible = values.filter((v) => v === 'R').length;
      if (accountable !== 1) problems.push(`${model.key}: "${activity.activity}" has ${accountable} accountable roles (must be exactly 1)`);
      if (responsible < 1) problems.push(`${model.key}: "${activity.activity}" has no responsible role`);
      for (const code of Object.keys(activity.assign)) {
        if (!ROLE_INDEX[code]) problems.push(`${model.key}: "${activity.activity}" references unknown role "${code}"`);
      }
    }

    // Every requirement needs at least one RACI activity, or the matrix leaves
    // it with nobody assigned. Matching an activity to a requirement is a
    // judgement the free text cannot carry, so the check is the floor the
    // count has to clear: application security had six activities for eight
    // requirements and secure development six for nine, and the requirements
    // that fell off the end were simply absent from the matrix.
    if (model.raciActivities.length < model.requirements.length) {
      problems.push(
        `${model.key}: ${model.raciActivities.length} RACI activities for ${model.requirements.length} requirements `
        + '— at least one requirement has no activity assigning it to anyone'
      );
    }

    // A Procedure states how performance is measured, so a control KPI that
    // never reaches it is measured nowhere the operator reads.
    const withKpi = new Set(model.requirements.filter((r) => r.kpi).map((r) => String(r.kpi).trim().toLowerCase())).size;
    if (model.kpisDerived && model.procedure.kpis.length < withKpi) {
      problems.push(
        `${model.key}: the Procedure publishes ${model.procedure.kpis.length} of ${withKpi} control KPIs`
      );
    }

    for (const code of model.roles) {
      if (!ROLE_INDEX[code]) problems.push(`${model.key}: roles list references unknown role "${code}"`);
    }
  }

  // ------------------------------------------------- cross-domain values --
  // A parameter name is a commitment, not a local variable. When two domains
  // use the same name they are stating the same organisational decision, and
  // two Standards that disagree about it commit the organisation to both. The
  // per-domain consistency engine cannot see this: it compares a domain's
  // documents against that domain's parameters, so a value that differs
  // between domains is internally consistent in each of them and contradictory
  // across the set.
  const byParameter = new Map();
  for (const model of Object.values(DOMAIN_MODELS)) {
    for (const [name, value] of Object.entries(model.parameters)) {
      if (!byParameter.has(name)) byParameter.set(name, new Map());
      const values = byParameter.get(name);
      const key = String(value);
      values.set(key, [...(values.get(key) || []), model.key]);
    }
  }
  for (const [name, values] of byParameter) {
    if (values.size < 2) continue;
    const stated = [...values].map(([value, domains]) => `${domains.join(', ')} say "${value}"`);
    problems.push(`Parameter {{${name}}} has different values in different domains: ${stated.join('; ')}`);
  }

  // ------------------------------------------------- audit independence --
  // An audit of a domain's controls answers to the head of internal audit,
  // never to the risk or GRC function whose work it examines.
  for (const model of Object.values(DOMAIN_MODELS)) {
    for (const activity of model.raciActivities) {
      if (!/^(Audit|Conduct independent audit)\b/.test(activity.activity)) continue;
      if (activity.assign.head_internal_audit !== 'A' || activity.assign.internal_auditor !== 'R') {
        problems.push(`${model.key}: "${activity.activity}" must be accountable to the Head of Internal Audit and performed by Internal Audit`);
      }
    }
  }

  // ------------------------------------------- procedure against RACI --
  // A Procedure step performed by someone the RACI never names leaves the
  // two documents disagreeing about who does the work. Every step's actor is
  // a role in the domain's RACI, or a party declared as acting outside it.
  {
    const byName = new Map();
    for (const role of ROLE_LIBRARY) {
      byName.set(role.name.toLowerCase(), role.code);
      if (role.shortName) byName.set(role.shortName.toLowerCase(), role.code);
    }
    for (const model of Object.values(DOMAIN_MODELS)) {
      for (const step of model.procedure?.steps || []) {
        // A swimlane lane is one function. An actor written as "A / B" gave the
        // pair a lane beside A's and B's, so the flow crossed into a lane that
        // was neither of them and back out again — incident management drew
        // seven lanes for five functions. The second party belongs in
        // `support`, which the Procedure prints beside the actor.
        if (/\s\/\s/.test(step.actor)) {
          problems.push(
            `${model.key}: procedure step "${step.name}" names two actors, "${step.actor}" — `
            + 'put the performer in `actor` and the other party in `support`'
          );
        }
        if ((model.outsideActors || []).includes(step.actor)) continue;
        const codes = step.actor.split(/\s*\/\s*/).map((part) => byName.get(part.toLowerCase()));
        if (!codes.some((code) => code && model.roles.includes(code))) {
          problems.push(`${model.key}: procedure step "${step.name}" is performed by "${step.actor}", who holds no role in the RACI`);
        }
      }
    }
  }

  // ------------------------------------------------ catalogue coverage --
  // A domain's package must answer for every requirement the catalogue
  // assigns to it. If none of its requirements cites one, the package is
  // generated with a gap the review then reports back as a missing control —
  // a finding about the platform's own model, raised against the
  // organisation's document. A heading with requirements beneath it is a
  // grouping, answered through its children.
  for (const [code, rows] of Object.entries(REQUIREMENTS)) {
    const parents = new Set(rows.map((row) => row[4]).filter(Boolean));
    for (const [ref, , domainKey] of rows) {
      if (parents.has(ref) || !domainKey) continue;
      const model = DOMAIN_MODELS[domainKey];
      if (!model) { problems.push(`${code} ${ref}: assigned to unknown domain "${domainKey}"`); continue; }
      if (!model.requirements.some((r) => (r.refs?.[code] || []).includes(ref))) {
        problems.push(`${code} ${ref} is assigned to ${domainKey}, but no ${domainKey} requirement cites it`);
      }
    }
  }

  // A catalogue cannot hold more of a framework's controls than the publisher
  // issued. When it reports that it does, the fault is always in how this entry
  // says its controls are identified — counting a heading alongside the rows
  // beneath it, or a level that is not a control level — never in the data. It
  // is caught here because the figure it produces is published on the
  // Frameworks page, where "16 of 15 (107%)" reads as a fact about the
  // framework rather than as a bug in the descriptor.
  for (const coverage of frameworkCoverage()) {
    if (coverage.publishedControls && coverage.controls > coverage.publishedControls) {
      problems.push(
        `${coverage.code}: the catalogue counts ${coverage.controls} controls against a published `
        + `${coverage.publishedControls} — check controlLevels, controlPrefix and parentsAreControls on this entry`
      );
    }
  }

  for (const [srcCode, srcRef, tgtCode, tgtRef] of CROSSWALKS) {
    if (!frameworkRequirementExists(srcCode, srcRef)) problems.push(`Crosswalk source ${srcCode} ${srcRef} not in catalogue`);
    if (!frameworkRequirementExists(tgtCode, tgtRef)) problems.push(`Crosswalk target ${tgtCode} ${tgtRef} not in catalogue`);
  }

  // ------------------------------------------------------- translations --
  // A domain that is partly translated is worse than one that is not: the
  // generated document would mix two languages mid-clause, and the wizard
  // would report it as translated. Either all of a domain's text is present
  // or none of it is.
  for (const [domainKey, arModel] of Object.entries(AR_DOMAINS)) {
    const model = DOMAIN_MODELS[domainKey];
    if (!model) {
      problems.push(`Arabic model exists for unknown domain "${domainKey}"`);
      continue;
    }
    if (!arModel.name) problems.push(`${domainKey}: Arabic model has no name`);

    const englishKeys = new Set(model.requirements.map((r) => r.key));
    for (const key of Object.keys(arModel.requirements || {})) {
      if (!englishKeys.has(key)) {
        problems.push(`${domainKey}: Arabic model has requirement "${key}" that does not exist in the English model`);
      }
    }

    for (const requirement of model.requirements) {
      const arabic = arModel.requirements?.[requirement.key];
      if (!arabic) {
        problems.push(`${domainKey}.${requirement.key}: no Arabic rendering`);
        continue;
      }
      for (const field of ['title', 'policy', 'standard', 'guidance', 'controlName', 'kpi', 'risk']) {
        if (requirement[field] && !arabic[field]) {
          problems.push(`${domainKey}.${requirement.key}: Arabic "${field}" is missing`);
        }
      }
      // The Standard's clauses must correspond one for one. Comparing the
      // paragraphs as wholes passes while the two languages commit the
      // organisation to different controls: the Arabic iam/access_authorisation
      // required an immutable approval log the English never mentioned, and the
      // English required role-based groups the Arabic never mentioned. Neither
      // the placeholder check nor the field-presence check could see it,
      // because both texts had the same placeholders and both were present.
      if (requirement.standard && arabic.standard) {
        const english = splitClauses(requirement.standard);
        const translated = splitClauses(arabic.standard);
        if (english.length !== translated.length) {
          problems.push(
            `${domainKey}.${requirement.key}: the Standard has ${english.length} clause(s) in English `
            + `and ${translated.length} in Arabic — the two languages state a different number of requirements`
          );
        } else {
          // Each clause must carry the same commitments as its counterpart.
          for (let i = 0; i < english.length; i += 1) {
            const en = new Set(unresolvedPlaceholders(english[i]));
            const ar = new Set(unresolvedPlaceholders(translated[i]));
            for (const name of en) {
              if (!ar.has(name)) problems.push(`${domainKey}.${requirement.key}: Standard clause ${i + 1} states {{${name}}} in English but not in Arabic`);
            }
            for (const name of ar) {
              if (!en.has(name)) problems.push(`${domainKey}.${requirement.key}: Standard clause ${i + 1} states {{${name}}} in Arabic but not in English`);
            }
          }
        }
      }

      // A placeholder dropped in translation would silently lose the numeric
      // commitment the whole consistency model rests on.
      for (const field of ['policy', 'standard', 'kpi']) {
        if (!requirement[field] || !arabic[field]) continue;
        const english = new Set(unresolvedPlaceholders(requirement[field]));
        const translated = new Set(unresolvedPlaceholders(arabic[field]));
        for (const name of english) {
          if (!translated.has(name)) {
            problems.push(`${domainKey}.${requirement.key}: Arabic "${field}" drops the {{${name}}} placeholder`);
          }
        }
        for (const name of translated) {
          if (!english.has(name)) {
            problems.push(`${domainKey}.${requirement.key}: Arabic "${field}" adds a {{${name}}} placeholder the English does not have`);
          }
        }
      }
    }

    // A domain declared translated must have a translated procedure, or the
    // generated Procedure document comes out in English inside an Arabic
    // package and nothing in the coverage figure says so.
    if (!AR_PROCEDURES[domainKey]) {
      problems.push(`${domainKey}: declared translated but has no Arabic procedure block`);
    }

    // Every parameter must carry Arabic wording: a half-translated set would
    // leave an English value embedded in an Arabic clause.
    for (const name of Object.keys(model.parameters || {})) {
      if (!(arModel.parameters || {})[name]) {
        problems.push(`${domainKey}: Arabic parameter "${name}" is missing`);
      }
    }
    for (const name of Object.keys(arModel.parameters || {})) {
      if (!(model.parameters || {})[name]) {
        problems.push(`${domainKey}: Arabic parameter "${name}" does not exist in the English model`);
      }
    }
  }

  // ------------------------------------------------- step inputs/outputs --
  // Each step states what starts it and what it hands on. The first step names
  // its trigger, since there is no step before it to take an input from; any
  // other step may leave its input to the previous output. The Arabic pairs
  // must sit in the same positions, or a derived input in one language would
  // be an authored one in the other and the two tables would disagree.
  for (const [domainKey, model] of Object.entries(DOMAIN_MODELS)) {
    const io = STEP_IO[domainKey];
    const steps = model.procedure.steps;
    if (!io) { problems.push(`${domainKey}: procedure steps have no inputs and outputs`); continue; }
    if (io.length !== steps.length) problems.push(`${domainKey}: ${io.length} step inputs/outputs for ${steps.length} steps`);
    if (!io[0]?.[0]) problems.push(`${domainKey}: the first procedure step names no trigger`);
    io.forEach(([, output], i) => { if (!output) problems.push(`${domainKey}: step ${i + 1} has no output`); });
    const arabic = AR_STEP_IO[domainKey];
    if (!arabic) { problems.push(`${domainKey}: Arabic step inputs and outputs are missing`); continue; }
    if (arabic.length !== io.length) problems.push(`${domainKey}: ${arabic.length} Arabic step inputs/outputs for ${io.length}`);
    arabic.forEach(([input, output], i) => {
      if (!output) problems.push(`${domainKey}: Arabic step ${i + 1} has no output`);
      if (Boolean(input) !== Boolean(io[i]?.[0])) problems.push(`${domainKey}: step ${i + 1} input is authored in one language only`);
    });
  }
  for (const key of Object.keys(STEP_IO)) {
    if (!DOMAIN_MODELS[key]) problems.push(`Step inputs/outputs exist for unknown domain "${key}"`);
  }

  // ------------------------------------------------- translated procedures --
  // Position carries meaning here: the flow diagram numbers the steps, the
  // decisions table pairs a question with its branches, and the RACI matrix
  // pairs an activity name with an assignment row keyed on role codes. A list
  // of the wrong length would shift a name onto the wrong row.
  for (const domainKey of Object.keys(AR_PROCEDURES)) {
    if (!DOMAIN_MODELS[domainKey]) problems.push(`Arabic procedure exists for unknown domain "${domainKey}"`);
  }
  for (const [domainKey, arabic] of Object.entries(AR_PROCEDURES)) {
    const model = DOMAIN_MODELS[domainKey];
    if (!model) continue;
    const proc = model.procedure;
    if (!arabic.purpose) problems.push(`${domainKey}: Arabic procedure has no purpose`);
    for (const field of ['preconditions', 'inputs', 'outputs', 'escalation', 'records', 'kpis', 'steps']) {
      // A derived KPI list is built from the Arabic control KPIs at load time,
      // so there is nothing for the Arabic procedure block to author and
      // nothing to compare. Only a list the domain wrote itself is checked.
      if (field === 'kpis' && model.kpisDerived) continue;
      const list = arabic[field];
      if (!Array.isArray(list)) { problems.push(`${domainKey}: Arabic procedure "${field}" is missing`); continue; }
      if (list.length !== proc[field].length) {
        problems.push(`${domainKey}: Arabic procedure "${field}" has ${list.length} entries where the English has ${proc[field].length}`);
      }
    }
    if (proc.scope && (!Array.isArray(arabic.scope) || arabic.scope.length !== proc.scope.length)) {
      problems.push(`${domainKey}: Arabic procedure "scope" must have ${proc.scope.length} entries like the English`);
    }
    if (!Array.isArray(arabic.raciActivities)) {
      problems.push(`${domainKey}: Arabic RACI activity names are missing`);
    } else if (arabic.raciActivities.length !== model.raciActivities.length) {
      problems.push(`${domainKey}: ${arabic.raciActivities.length} Arabic RACI activity names for ${model.raciActivities.length} activities`);
    }

    const placeholderPairs = [[`${domainKey}: procedure purpose`, arabic.purpose, proc.purpose]];
    for (const field of ['preconditions', 'inputs', 'outputs', 'escalation', 'records']) {
      (arabic[field] || []).forEach((text, i) => {
        if (proc[field][i] !== undefined) placeholderPairs.push([`${domainKey}: procedure ${field} ${i + 1}`, text, proc[field][i]]);
      });
    }
    (model.kpisDerived ? [] : arabic.kpis || []).forEach((kpi, i) => {
      const english = proc.kpis[i];
      if (!english) return;
      if (!kpi?.name || !kpi?.target) problems.push(`${domainKey}: Arabic procedure KPI ${i + 1} is incomplete`);
      placeholderPairs.push([`${domainKey}: procedure KPI ${i + 1} target`, kpi?.target, english.target]);
    });
    (arabic.steps || []).forEach((step, i) => {
      const english = proc.steps[i];
      if (!english) return;
      // A supporting party named only in English would print in English inside
      // an Arabic Procedure, in the column that says who does the work.
      if (english.support && !step.support) {
        problems.push(`${domainKey}: Arabic procedure step ${i + 1} does not name the supporting party "${english.support}"`);
      }
      for (const field of ['name', 'actor', 'detail']) {
        if (!step?.[field]) problems.push(`${domainKey}: Arabic procedure step ${i + 1} has no "${field}"`);
      }
      placeholderPairs.push([`${domainKey}: procedure step ${i + 1} detail`, step?.detail, english.detail]);
      if (Boolean(english.decision) !== Boolean(step?.decision)) {
        problems.push(`${domainKey}: Arabic procedure step ${i + 1} ${step?.decision ? 'adds a decision the English does not have' : 'drops the English decision'}`);
      } else if (english.decision && step.decision) {
        for (const field of ['question', 'yes', 'no']) {
          if (!step.decision[field]) problems.push(`${domainKey}: Arabic procedure step ${i + 1} decision has no "${field}"`);
          placeholderPairs.push([`${domainKey}: procedure step ${i + 1} decision ${field}`, step.decision[field], english.decision[field]]);
        }
      }
    });
    for (const [label, translated, english] of placeholderPairs) {
      if (!translated || !english) continue;
      const before = new Set(unresolvedPlaceholders(english));
      const after = new Set(unresolvedPlaceholders(translated));
      for (const name of before) {
        if (!after.has(name)) problems.push(`${label}: Arabic drops the {{${name}}} placeholder`);
      }
      for (const name of after) {
        if (!before.has(name)) problems.push(`${label}: Arabic adds a {{${name}}} placeholder the English does not have`);
      }
    }
    const known = new Set(['purpose', 'scope', 'preconditions', 'inputs', 'outputs', 'escalation', 'records', 'kpis', 'steps', 'raciActivities']);
    for (const field of Object.keys(arabic)) {
      if (!known.has(field)) problems.push(`${domainKey}: Arabic procedure has unknown field "${field}"`);
    }
  }

  // ------------------------------------------------------ translated roles --
  // The Roles document pairs each list against the role's RACI assignments by
  // position, so a translated list of a different length would misalign the
  // document rather than merely read oddly.
  const ROLE_TEXT = ['name', 'shortName', 'purpose', 'reportingLine', 'authority'];
  const ROLE_LISTS = ['competencies', 'responsibilities', 'accountabilities', 'activities', 'approvals', 'escalations'];
  for (const code of Object.keys(AR_ROLES)) {
    if (!ROLE_INDEX[code]) problems.push(`Arabic role exists for unknown role "${code}"`);
  }
  for (const role of ROLE_LIBRARY) {
    const arabic = AR_ROLES[role.code];
    if (!arabic) continue;
    for (const field of ROLE_TEXT) {
      if (!arabic[field]) problems.push(`role ${role.code}: Arabic "${field}" is missing`);
    }
    for (const field of ROLE_LISTS) {
      const list = arabic[field];
      if (!Array.isArray(list)) { problems.push(`role ${role.code}: Arabic "${field}" is missing`); continue; }
      if (list.length !== role[field].length) {
        problems.push(`role ${role.code}: Arabic "${field}" has ${list.length} entries where the English has ${role[field].length}`);
      }
    }
    if (!Array.isArray(arabic.interfaces)) {
      problems.push(`role ${role.code}: Arabic "interfaces" is missing`);
    } else {
      if (arabic.interfaces.length !== role.interfaces.length) {
        problems.push(`role ${role.code}: Arabic "interfaces" has ${arabic.interfaces.length} entries where the English has ${role.interfaces.length}`);
      }
      for (const [i, entry] of arabic.interfaces.entries()) {
        if (!entry?.role || !entry?.nature) problems.push(`role ${role.code}: Arabic interface ${i + 1} is incomplete`);
      }
    }
    // {{orgName}} is the only placeholder a role carries; dropping it would
    // leave the Arabic role purpose describing no organisation at all.
    for (const field of ['purpose', 'reportingLine', 'authority']) {
      if (!role[field] || !arabic[field]) continue;
      const english = new Set(unresolvedPlaceholders(role[field]));
      const translated = new Set(unresolvedPlaceholders(arabic[field]));
      for (const name of english) {
        if (!translated.has(name)) problems.push(`role ${role.code}: Arabic "${field}" drops the {{${name}}} placeholder`);
      }
      for (const name of translated) {
        if (!english.has(name)) problems.push(`role ${role.code}: Arabic "${field}" adds a {{${name}}} placeholder the English does not have`);
      }
    }
    const known = new Set([...ROLE_TEXT, ...ROLE_LISTS, 'interfaces']);
    for (const field of Object.keys(arabic)) {
      if (!known.has(field)) problems.push(`role ${role.code}: Arabic model has unknown field "${field}"`);
    }
  }

  return problems;
}

/** Merge domain parameters with organisation context for text resolution. */
export function buildParameterSet(domainKey, orgProfile = {}, overrides = {}, language = 'en') {
  // The Arabic parameter set is the same commitments in Arabic wording, so it
  // is taken from the localised model rather than merged ad hoc here.
  const model = localisedModel(domainKey, language);
  const base = {
    // The Arabic name in an Arabic document, when the organisation gave one.
    orgName: (language === 'ar' && String(orgProfile.org_name_ar || '').trim())
      || orgProfile.org_name || orgProfile.orgName
      || (language === 'ar' ? 'المنظمة' : 'the Organisation'),
    ...(model ? model.parameters : {})
  };
  // Parameters may themselves contain {{orgName}}; resolve one level deep.
  for (const [k, v] of Object.entries(base)) {
    if (typeof v === 'string' && v.includes('{{')) base[k] = resolveText(v, base);
  }
  // A form sends back every value it showed, changed or not, and the server
  // maps Arabic it sent back to the stored English. An "override" that is
  // just the English default is no decision at all: honouring it would put
  // "annually" into an Arabic Standard. Only a value someone changed applies.
  if (language !== 'en' && overrides && Object.keys(overrides).length) {
    const english = buildParameterSet(domainKey, orgProfile, {}, 'en');
    overrides = Object.fromEntries(Object.entries(overrides)
      .filter(([k, v]) => v !== english[k] && v !== DOMAIN_MODELS[domainKey]?.parameters?.[k]));
  }
  return { ...base, ...overrides };
}

export {
  DOMAIN_META, DOMAIN_INDEX, DOMAIN_CATEGORIES, domainName, domainShort, resolveText, unresolvedPlaceholders,
  FRAMEWORKS, REQUIREMENTS, CROSSWALKS, SOURCE_NOTE,
  ROLE_LIBRARY, ROLE_INDEX, roleName, roleShort, localisedRole, localisedRoles, STD_ROLES,
  AR_DOMAINS, LANGUAGES, isTranslated, translatedDomains,
  arText, arParameters, arObjectives, arDomainName, arFrequency, arParameterLabel
};

/**
 * The canonical model for one domain in one language.
 *
 * Arabic is a rendering of the same model, not a different model: the keys,
 * the structure, the control types and the framework references are shared,
 * and only the wording differs. A field with no translation falls back to the
 * English text rather than rendering empty, and `translated` records which
 * fields actually came from the Arabic model so the generator can mark the
 * document honestly.
 */
export function localisedModel(domainKey, language = 'en') {
  const model = DOMAIN_MODELS[domainKey];
  if (!model) return null;
  if (language !== 'ar' || !isTranslated(domainKey)) {
    return { ...model, language: 'en', fullyTranslated: language === 'en' };
  }

  const TEXT_FIELDS = ['title', 'policy', 'standard', 'guidance', 'controlName', 'kpi', 'risk'];
  let translatedFields = 0;
  let totalFields = 0;

  const requirements = model.requirements.map((requirement) => {
    const out = { ...requirement };
    for (const field of TEXT_FIELDS) {
      if (requirement[field] === undefined) continue;
      totalFields += 1;
      const arabic = arText(domainKey, requirement.key, field);
      if (arabic) { out[field] = arabic; translatedFields += 1; }
    }
    const evidence = arText(domainKey, requirement.key, 'evidence');
    if (Array.isArray(evidence) && evidence.length) out.evidence = evidence;
    // The clauses are derived from the Standard's prose, so a translated
    // Standard has to derive its own. Leaving the ones built at assembly time
    // in place rendered the English clause text inside the Arabic document —
    // and, because the Arabic subject terms then had English prose to match
    // against, it also stopped the consistency engine attributing any clause of
    // an Arabic Standard. The accountable roles are language-independent codes,
    // so they carry across unchanged and the clause count is already asserted
    // equal in both languages.
    if (out.standard !== requirement.standard) {
      out.clauses = clausesFor(domainKey, requirement, out.standard);
    }
    // A test frequency comes from a vocabulary shared by every domain, so it
    // is translated centrally rather than restated per requirement. A value
    // that is only a placeholder is already Arabic through its parameter.
    if (requirement.frequency) {
      totalFields += 1;
      const arabic = arFrequency(requirement.frequency);
      if (arabic !== requirement.frequency || !/[A-Za-z]/.test(requirement.frequency.replace(/\{\{\w+\}\}/g, ''))) {
        out.frequency = arabic;
        translatedFields += 1;
      }
    }
    return out;
  });

  // The procedure block and the RACI activity names are the organisation's own
  // process, so they are translated as content. Both are structural: the flow
  // diagram numbers the steps and the RACI matrix pairs each activity name with
  // an assignment row, so a translation of a different length would misalign
  // the document rather than merely read oddly. validateKnowledgeBase enforces
  // the shape; here an incomplete block is simply not used.
  const arabicProcedure = arProcedure(domainKey);
  let procedure = model.procedure;
  let raciActivities = model.raciActivities;
  // Counted whether or not a translation exists. Counting it only when present
  // meant a domain with translated requirements and no translated procedure
  // reported fullyTranslated while generating an English Procedure — precisely
  // the mixed-language document this figure is supposed to expose.
  totalFields += 1;
  if (arabicProcedure) {
    const sameShape =
      arabicProcedure.steps?.length === model.procedure.steps.length &&
      arabicProcedure.raciActivities?.length === model.raciActivities.length;
    if (sameShape) {
      const arabicIo = AR_STEP_IO[domainKey]
        ? withStepIo(model.procedure.steps, AR_STEP_IO[domainKey])
        : [];
      procedure = {
        ...model.procedure,
        purpose: arabicProcedure.purpose || model.procedure.purpose,
        scope: arabicProcedure.scope || model.procedure.scope,
        preconditions: arabicProcedure.preconditions || model.procedure.preconditions,
        inputs: arabicProcedure.inputs || model.procedure.inputs,
        outputs: arabicProcedure.outputs || model.procedure.outputs,
        escalation: arabicProcedure.escalation || model.procedure.escalation,
        records: arabicProcedure.records || model.procedure.records,
        kpis: model.kpisDerived
          ? uniqueKpis(requirements.filter((r) => r.kpi).map((r) => ({ name: r.controlName, target: r.kpi, requirementKey: r.key })))
          // An authored KPI keeps its link to the control it measures; the
          // Arabic block supplies the wording.
          : (arabicProcedure.kpis || model.procedure.kpis).map((k, i) => ({ ...model.procedure.kpis[i], ...k })),
        steps: model.procedure.steps.map((step, i) => {
          const arabicStep = arabicProcedure.steps[i];
          if (!arabicStep) return step;
          const io = arabicIo[i];
          return {
            ...step,
            ...(io ? { input: io.input, output: io.output } : {}),
            name: arabicStep.name || step.name,
            actor: arabicStep.actor || step.actor,
            // Without this the Arabic document names the supporting party in
            // English, because it would fall through from the English step.
            ...(step.support ? { support: arabicStep.support || step.support } : {}),
            detail: arabicStep.detail || step.detail,
            ...(step.decision && arabicStep.decision ? { decision: arabicStep.decision } : {})
          };
        })
      };
      // The assignment map is keyed on role codes, so only the name changes.
      raciActivities = model.raciActivities.map((activity, i) => ({
        ...activity,
        activity: arabicProcedure.raciActivities[i] || activity.activity
      }));
      translatedFields += 1;
    }
  }

  return {
    ...model,
    requirements,
    procedure,
    raciActivities,
    // Arabic parameter wording for the same commitment, never a different one.
    parameters: { ...model.parameters, ...(arParameters(domainKey) || {}) },
    objectives: arObjectives(domainKey) || model.objectives,
    scope: AR_DOMAINS[domainKey]?.scope || model.scope,
    definitions: AR_DOMAINS[domainKey]?.definitions || model.definitions,
    name: arDomainName(domainKey) || model.name,
    // The description is rendered inside the generated policy, so it is
    // document content rather than interface chrome.
    description: AR_DOMAINS[domainKey]?.description || model.description,
    language: 'ar',
    fullyTranslated: translatedFields === totalFields,
    translationCoverage: totalFields ? Math.round((translatedFields / totalFields) * 100) : 0
  };
}
