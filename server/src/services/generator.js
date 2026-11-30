/**
 * Generation engine.
 *
 * Produces a complete, internally consistent governance package for one
 * domain: policy, standard, procedure, guideline, roles, RACI, control
 * matrix and framework document, together with the control library entries,
 * evidence register, framework mappings and document relationships.
 *
 * All documents in a package derive from one requirement model and one
 * parameter set, so cross-document agreement is structural rather than
 * something the author has to remember.
 */

import { db, q, nowIso, toJson, fromJson } from '../db/index.js';
import { id, padNumber } from '../utils/ids.js';
import {
  DOMAIN_MODELS, localisedModel, FRAMEWORKS, ROLE_LIBRARY, ROLE_INDEX,
  buildParameterSet, resolveText, domainShort, roleName, roleShort, localisedRoles, arParameterLabel
} from '../knowledge/index.js';
import {
  buildPolicy, buildStandard, buildProcedureDoc, buildGuideline,
  buildRolesDoc, buildRaciDoc, buildControlMatrix, buildFrameworkDoc, withLanguage,
  applicableRefs, defaultResponsible, defaultAccountable, PROVENANCE, POLICY_STATEMENTS_SECTION
} from './doc-builders.js';
import { loadRegulatoryText } from './regulatory-text.js';
import { contentRevision } from './content-revision.js';
import { withTitles } from '../knowledge/roles.js';
import { cleanTitles, applyTitlesToHtml, applyTitlesToText, titlesUsedBy, defaultTitle } from '../knowledge/titles.js';

/** The organisation's titles from its profile, whichever form the profile row is in. */
export function orgTitles(org) {
  const raw = typeof org?.titles === 'string' ? fromJson(org.titles, {}) : org?.titles;
  return cleanTitles(raw);
}

/** A built document with the organisation's titles in place of the platform's. */
function titledDoc(doc, titles, language) {
  if (!Object.keys(titles).length) return doc;
  const T = (text) => applyTitlesToText(text, titles, language);
  return {
    ...doc,
    title: T(doc.title),
    sections: doc.sections.map((sec) => ({ ...sec, heading: T(sec.heading), body: applyTitlesToHtml(sec.body, titles, language) })),
    flow: doc.flow ? JSON.parse(T(JSON.stringify(doc.flow))) : doc.flow
  };
}

const CONTROL_TEXT = ['name', 'description', 'requirement', 'implementation', 'responsible_role', 'accountable_role', 'frequency', 'kpi', 'risk'];
function titledControl(control, titles, language) {
  if (!Object.keys(titles).length) return control;
  const out = { ...control };
  for (const field of CONTROL_TEXT) if (typeof out[field] === 'string') out[field] = applyTitlesToText(out[field], titles, language);
  if (Array.isArray(out.evidenceItems)) out.evidenceItems = out.evidenceItems.map((e) => applyTitlesToText(e, titles, language));
  return out;
}
import { indexDocument, indexControl, indexRole, indexEvidence, indexRaciActivity } from './search.js';

export const DOC_TYPE_PREFIX = {
  policy: 'POL', standard: 'STD', procedure: 'PRC', guideline: 'GDL',
  framework: 'FRM', roles: 'ROL', raci: 'RAC', control_matrix: 'CTM',
  work_instruction: 'WIN'
};

export const DOC_TYPE_LABEL = {
  policy: 'Policy', standard: 'Standard', procedure: 'Procedure', guideline: 'Guideline',
  framework: 'Framework', roles: 'Roles & Responsibilities', raci: 'RACI / RASCI',
  control_matrix: 'Control Matrix', work_instruction: 'Work Instruction'
};

export const DOC_TYPE_LABEL_AR = {
  policy: 'سياسة', standard: 'معيار', procedure: 'إجراء', guideline: 'دليل إرشادي',
  framework: 'إطار', roles: 'الأدوار والمسؤوليات', raci: 'مصفوفة RACI / RASCI',
  control_matrix: 'مصفوفة ضوابط', work_instruction: 'تعليمات عمل'
};

/** Next free reference in a series such as POL-IAM-001. */
function nextReference(docType, domainKey) {
  const prefix = `${DOC_TYPE_PREFIX[docType] || 'DOC'}-${domainShort(domainKey)}-`;
  const rows = q.all('SELECT reference FROM documents WHERE reference LIKE ?', `${prefix}%`);
  let max = 0;
  for (const r of rows) {
    const n = Number(String(r.reference).slice(prefix.length));
    if (Number.isFinite(n) && n > max) max = n;
  }
  return `${prefix}${padNumber(max + 1)}`;
}

function nextControlId(domainKey) {
  const prefix = `${domainShort(domainKey)}-`;
  const rows = q.all('SELECT control_id FROM controls WHERE control_id LIKE ?', `${prefix}%`);
  let max = 0;
  for (const r of rows) {
    const n = Number(String(r.control_id).slice(prefix.length));
    if (Number.isFinite(n) && n > max) max = n;
  }
  return (i) => `${prefix}${padNumber(max + i)}`;
}

function nextEvidenceId(domainKey) {
  const prefix = `EV-${domainShort(domainKey)}-`;
  const rows = q.all('SELECT evidence_id FROM evidence WHERE evidence_id LIKE ?', `${prefix}%`);
  let max = 0;
  for (const r of rows) {
    const n = Number(String(r.evidence_id).slice(prefix.length));
    if (Number.isFinite(n) && n > max) max = n;
  }
  return (i) => `${prefix}${padNumber(max + i)}`;
}

function addMonths(date, months) {
  const d = new Date(date);
  d.setMonth(d.getMonth() + months);
  return d.toISOString().slice(0, 10);
}

/**
 * Assumptions are recorded explicitly wherever the organisation profile does
 * not supply an input the generator needed. They are never presented as fact.
 */
function collectAssumptions(org, model, params) {
  const out = [];
  const ar = model.language === 'ar';
  // Each assumption in the language of the package it describes.
  const add = (field, assumption, impact) => out.push({
    field: ar ? field[1] : field[0], assumption: ar ? assumption[1] : assumption[0], impact: ar ? impact[1] : impact[0],
    provenance: PROVENANCE.AI
  });

  if (!org?.org_type) {
    add(['Organisation type', 'نوع المنشأة'],
      ['Treated as a general commercial organisation.', 'عوملت كمنشأة تجارية عامة.'],
      ['Sector-specific obligations may add requirements not reflected here.', 'قد تضيف التزامات القطاع متطلبات لا تظهر هنا.']);
  }
  if (!org?.industry) {
    add(['Industry', 'القطاع'],
      ['No sector-specific regulatory overlay applied.', 'لم تُطبَّق متطلبات تنظيمية خاصة بقطاع.'],
      ['Sector regulators may impose additional or stricter requirements.', 'قد تفرض جهات تنظيم القطاع متطلبات إضافية أو أشد.']);
  }
  if (!org?.size) {
    add(['Organisation size', 'حجم المنشأة'],
      ['Assumed to have a dedicated cybersecurity function with separate GRC and operations roles.', 'افتُرض وجود وظيفة أمن سيبراني مستقلة بأدوار منفصلة للحوكمة والتشغيل.'],
      ['Smaller organisations may need to combine roles, which affects segregation of duties.', 'قد تحتاج المنشآت الأصغر إلى دمج أدوار، وهذا يؤثر في فصل المهام.']);
  }
  if (!org?.operating_model) {
    add(['Cybersecurity operating model', 'نموذج تشغيل الأمن السيبراني'],
      ['Assumed centralised cybersecurity function with federated system ownership.', 'افتُرضت وظيفة أمن سيبراني مركزية مع ملكية موزعة للأنظمة.'],
      ['A devolved or outsourced model changes the RACI assignments materially.', 'النموذج اللامركزي أو المُسنَد لطرف خارجي يغيّر توزيع المسؤوليات في مصفوفة RACI جوهرياً.']);
  }
  if (!org?.risk_appetite) {
    add(['Risk appetite', 'مستوى تقبّل المخاطر'],
      ['Assumed moderate risk appetite; parameter values follow common regulated-sector practice.', 'افتُرض تقبّل متوسط للمخاطر؛ والقيم المعتمدة تتبع الممارسة الشائعة في القطاعات المنظَّمة.'],
      ['A lower appetite would tighten frequencies and thresholds in the Standard.', 'التقبّل الأقل يشدّد الدوريات والحدود في المعيار.']);
  }
  if (!Array.isArray(org?.technology_env) || !org.technology_env.length) {
    add(['Technology environment', 'البيئة التقنية'],
      ['Assumed a mixed on-premises and cloud estate.', 'افتُرضت بيئة مختلطة بين الأنظمة الداخلية والسحابية.'],
      ['Platform-specific requirements may not apply, or may be missing.', 'قد لا تنطبق متطلبات خاصة بمنصات معينة، أو قد تكون ناقصة.']);
  }
  // Titles the documents name that the organisation has not confirmed. They
  // read as the platform's wording, and the document says so.
  const titles = orgTitles(org);
  const lang = ar ? 'ar' : 'en';
  const unconfirmed = titlesUsedBy(model).filter((key) => !titles[key]?.[lang]);
  if (unconfirmed.length) {
    const names = unconfirmed.map((key) => defaultTitle(key, lang));
    add(['Job titles', 'المسميات الوظيفية'],
      [`These titles are the platform's wording, not yet confirmed by the organisation: ${names.join(', ')}.`,
        `هذه المسميات من صياغة المنصة ولم تؤكدها الجهة بعد: ${names.join('، ')}.`],
      ['Record the organisation\'s own titles under Settings, Job titles; every document then uses them.',
        'سجّل مسميات الجهة في الإعدادات، المسميات الوظيفية، فتستخدمها جميع الوثائق.']);
  }
  // Named by their labels, not their internal keys.
  const examples = Object.keys(model.parameters).slice(0, 3)
    .map((name) => (ar && arParameterLabel(name)) || name.replace(/([A-Z])/g, ' $1').toLowerCase().trim());
  add(['Parameter values', 'القيم المعتمدة'],
    [`Numeric commitments (for example ${examples.join(', ')}) are set to common regulated-sector practice.`,
      `ضُبطت الالتزامات الرقمية (مثل ${examples.join('، ')}) على الممارسة الشائعة في القطاعات المنظَّمة.`],
    ['These are organisational decisions. Review and adjust them in the Standard before approval.',
      'هذه قرارات تتخذها المنشأة. راجعها وعدّلها في المعيار قبل الاعتماد.']);
  return out;
}

/**
 * Build and persist a governance package.
 *
 * @param {object} opts
 * @param {string} opts.domainKey
 * @param {string[]} opts.docTypes         Document types to generate.
 * @param {string[]} opts.frameworkCodes   Selected authoritative sources.
 * @param {object}   opts.org              Organisation profile row.
 * @param {object}   opts.parameterOverrides  User-supplied parameter values.
 * @param {string}   opts.userId
 * @param {string}   opts.provider          Label recorded on generation metadata.
 */
export function generatePackage(opts) {
  const titles = orgTitles(opts.org);
  return withTitles(titles, () => generatePackageWithTitles(opts, titles));
}

function generatePackageWithTitles(opts, titles) {
  const {
    domainKey,
    docTypes = ['policy', 'standard', 'procedure', 'roles', 'raci', 'control_matrix'],
    frameworkCodes = [],
    org = {},
    parameterOverrides = {},
    userId = null,
    provider = 'builtin',
    ownerId = null,
    approverId = null,
    classification = 'internal',
    aiSections = null,
    language = 'en',
    translationOf = null
  } = opts;

  // The Arabic model is the same record in Arabic wording; an untranslated
  // domain falls back to English and says so in fullyTranslated, so the
  // document can record what it actually is rather than what was asked for.
  const model = localisedModel(domainKey, language);
  if (!model) throw Object.assign(new Error(`Unknown domain "${domainKey}"`), { status: 400 });
  const documentLanguage = model.language;

  const selectedFrameworks = FRAMEWORKS.filter((f) => frameworkCodes.includes(f.code));
  const params = buildParameterSet(domainKey, org, parameterOverrides, documentLanguage);
  const assumptions = collectAssumptions(org, model, params);
  const packageId = id('pkg');
  const at = nowIso();
  const roles = localisedRoles(model.roles, documentLanguage);

  // ------------------------------------------------ build control records --
  const controlIdFor = nextControlId(domainKey);
  const evidenceIdFor = nextEvidenceId(domainKey);
  let evidenceCounter = 0;

  // An Arabic version of a domain that already has its controls is the same
  // control set in another language, not a second one: the localiser already
  // shows the registered controls in Arabic. It adds documents only, and its
  // control matrix cites the controls that exist.
  const existingControls = documentLanguage === 'ar' || translationOf
    ? q.all('SELECT control_id, requirement_key FROM controls WHERE domain_key = ?', domainKey)
    : [];
  const documentsOnly = existingControls.length > 0;
  const existingByRequirement = Object.fromEntries(existingControls.map((c) => [c.requirement_key, c.control_id]));

  const controlDrafts = model.requirements.map((req, i) => {
    const mappings = applicableRefs(req, frameworkCodes);
    // The control's link to every framework the requirement cites, adopted or
    // not: which requirement a control answers is a fact, and an organisation
    // that adopts a framework later finds it already mapped. Documents still
    // cite only the adopted frameworks (mappings above).
    const allMappings = applicableRefs(req, []);
    return {
      id: id('ctl'),
      control_id: (documentsOnly && existingByRequirement[req.key]) || controlIdFor(i + 1),
      requirementKey: req.key,
      ...titledControl(controlText(model, req, params, documentLanguage), titles, documentLanguage),
      control_type: req.controlType,
      control_nature: req.controlNature,
      risk_rating: req.riskRating,
      mappings,
      allMappings,
      mappingLabel: mappings.map((m) => `${m.framework} ${m.ref}`).join('; ')
    };
  });

  // ---------------------------------------------------- build documents ----
  const builders = {
    policy: () => buildPolicy({ model, params, org, frameworkCodes, frameworks: selectedFrameworks, regulatory: loadRegulatoryText(frameworkCodes) }),
    standard: () => buildStandard({ model, params, frameworkCodes, frameworks: selectedFrameworks }),
    procedure: () => buildProcedureDoc({ model, params, frameworkCodes }),
    guideline: () => buildGuideline({ model, params }),
    roles: () => buildRolesDoc({ model, params, roles }),
    raci: () => buildRaciDoc({ model, params }),
    control_matrix: () => buildControlMatrix({ model, params, frameworkCodes, controls: controlDrafts }),
    framework: () => buildFrameworkDoc({ model, params, frameworks: selectedFrameworks, frameworkCodes })
  };

  const ordered = ['policy', 'standard', 'procedure', 'guideline', 'framework', 'roles', 'raci', 'control_matrix']
    .filter((t) => docTypes.includes(t));

  // One language is in effect for the whole synchronous build.
  const built = withLanguage(documentLanguage, () => ordered.map((t) => ({ type: t, doc: titledDoc(builders[t](), titles, documentLanguage) })));

  // ------------------------------------------------------------- persist --
  const run = db.transaction(() => {
    const created = {};

    for (const { type, doc } of built) {
      const docId = id('doc');
      const reference = nextReference(type, domainKey);
      const genMeta = {
        provider,
        generatedAt: at,
        domain: domainKey,
        language: documentLanguage,
        // False when a domain has no Arabic model and the body fell back to
        // English; the library shows that rather than claiming a translation.
        fullyTranslated: model.fullyTranslated !== false,
        frameworks: frameworkCodes,
        parameters: params,
        // The values the user chose, as opposed to the resolved set above, so
        // the document can be rebuilt in the other language with the same
        // commitments (routes/exports.js).
        parameterOverrides,
        assumptions,
        docTypes: ordered,
        // What the text was built from, so a later improvement can rebuild it
        // (services/refresh.js).
        contentRevision: contentRevision()
      };

      q.run(
        `INSERT INTO documents
           (id, reference, title, doc_type, domain_key, status, classification, version,
            owner_id, approver_id, effective_date, review_date, summary, package_id,
            generation_meta, provenance, created_by, created_at, updated_at,
            language, translation_of)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        docId, reference, doc.title, type, domainKey, 'draft', classification, '0.1',
        ownerId, approverId, null, addMonths(at, 12),
        documentLanguage === 'ar'
          ? `${model.name} — ${DOC_TYPE_LABEL_AR[type] || DOC_TYPE_LABEL[type]}. مُولَّدة من نموذج متطلبات ${model.name} مقابل ${frameworkCodes.join('، ') || 'لا إطار محدد'}.`
          : `${model.name} — ${DOC_TYPE_LABEL[type]}. Generated from the ${model.name} requirement model against ${frameworkCodes.join(', ') || 'no selected framework'}.`,
        packageId, toJson(genMeta), doc.provenance, userId, at, at,
        documentLanguage,
        // translationOf names the source package; each document points at its
        // own counterpart in it, so the two versions can be shown side by side.
        translationOf
          ? (q.get('SELECT id FROM documents WHERE package_id = ? AND doc_type = ?', translationOf, type)?.id || translationOf)
          : null
      );

      doc.sections.forEach((s, i) => {
        q.run(
          `INSERT INTO document_sections
             (id, document_id, section_key, heading, body, position, provenance, source_refs, created_at, updated_at)
           VALUES (?,?,?,?,?,?,?,?,?,?)`,
          id('sec'), docId, s.key, s.heading, s.body, i, s.provenance, toJson(s.sourceRefs), at, at
        );
      });

      // Procedure flow and RACI matrix structure ride alongside the sections.
      if (type === 'procedure' && doc.flow) {
        q.run(
          `INSERT INTO document_sections
             (id, document_id, section_key, heading, body, position, provenance, source_refs, created_at, updated_at)
           VALUES (?,?,?,?,?,?,?,?,?,?)`,
          id('sec'), docId, '_flow', 'Process Flow (data)', toJson(doc.flow), 999, PROVENANCE.PROCEDURE, toJson([]), at, at
        );
      }

      const row = q.get('SELECT * FROM documents WHERE id = ?', docId);
      const sections = q.all('SELECT * FROM document_sections WHERE document_id = ? ORDER BY position', docId);
      indexDocument(row, sections);

      q.run(
        `INSERT INTO document_versions (id, document_id, version, snapshot, change_note, change_type, author_id, author_name, created_at)
         VALUES (?,?,?,?,?,?,?,?,?)`,
        id('ver'), docId, '0.1', toJson({ document: row, sections }),
        'Initial generation from the domain requirement model.', 'generated', userId, 'Generation engine', at
      );

      created[type] = { id: docId, reference, title: doc.title, docType: type, built: doc };
    }

    // ------------------------------------------------ document hierarchy ---
    const link = (fromType, toType, linkType, note) => {
      if (!created[fromType] || !created[toType]) return;
      q.run(
        'INSERT OR IGNORE INTO document_links (id, from_id, to_id, link_type, note, created_at) VALUES (?,?,?,?,?,?)',
        id('lnk'), created[fromType].id, created[toType].id, linkType, note, at
      );
    };
    link('standard', 'policy', 'implements', 'The Standard sets measurable requirements implementing the Policy.');
    link('procedure', 'standard', 'implements', 'The Procedure carries out the requirements defined in the Standard.');
    link('guideline', 'standard', 'supports', 'The Guideline offers advisory implementation guidance.');
    link('roles', 'policy', 'supports', 'Role definitions supporting the Policy.');
    link('raci', 'roles', 'derived_from', 'The RACI matrix assigns the roles defined in the Roles document.');
    link('control_matrix', 'standard', 'derived_from', 'Controls implementing the Standard requirements.');
    link('policy', 'framework', 'references', 'The Policy operates within the domain control framework.');

    if (created.policy && created.standard) {
      q.run('UPDATE documents SET parent_id = ? WHERE id = ?', created.policy.id, created.standard.id);
    }
    if (created.standard && created.procedure) {
      q.run('UPDATE documents SET parent_id = ? WHERE id = ?', created.standard.id, created.procedure.id);
    }

    // ------------------------------------------------------- controls -----
    const controlRows = [];
    for (const c of documentsOnly ? [] : controlDrafts) {
      q.run(
        `INSERT INTO controls
           (id, control_id, name, domain_key, description, requirement, control_type, control_nature,
            implementation, responsible_role, accountable_role, frequency, kpi, risk, risk_rating,
            testing_method, policy_ref, standard_ref, procedure_ref, policy_id, standard_id, procedure_id,
            requirement_key, status, provenance, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        c.id, c.control_id, c.name, domainKey, c.description, c.requirement, c.control_type, c.control_nature,
        c.implementation, c.responsible_role, c.accountable_role, c.frequency, c.kpi, c.risk, c.risk_rating,
        c.testing_method,
        created.policy ? `${created.policy.reference} §${POLICY_STATEMENTS_SECTION}.${model.requirements.findIndex((r) => r.key === c.requirementKey) + 1}` : null,
        created.standard ? `${created.standard.reference} §3.${model.requirements.findIndex((r) => r.key === c.requirementKey) + 1}` : null,
        created.procedure ? `${created.procedure.reference}` : null,
        created.policy?.id || null, created.standard?.id || null, created.procedure?.id || null,
        c.requirementKey, 'proposed', PROVENANCE.STANDARD, at, at
      );

      for (const item of c.evidenceItems) {
        evidenceCounter += 1;
        const evId = id('evd');
        q.run(
          `INSERT INTO evidence
             (id, evidence_id, name, description, evidence_type, domain_key, control_id, frequency,
              owner_role, status, provenance, created_at, updated_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          evId, evidenceIdFor(evidenceCounter), item,
          `Evidence demonstrating operation of control ${c.control_id} (${c.name}).`,
          classifyEvidence(item), domainKey, c.id, c.frequency, c.responsible_role, 'required',
          PROVENANCE.STANDARD, at, at
        );
        indexEvidence(q.get('SELECT * FROM evidence WHERE id = ?', evId));
      }

      // Map the control to the authoritative requirements it addresses.
      for (const m of c.allMappings || c.mappings) {
        const fw = q.get('SELECT id FROM frameworks WHERE code = ?', m.framework);
        if (!fw) continue;
        const fr = q.get('SELECT id FROM framework_requirements WHERE framework_id = ? AND ref = ?', fw.id, m.ref);
        if (!fr) continue;
        q.run(
          `INSERT OR IGNORE INTO control_mappings
             (id, control_id, requirement_id, coverage, rationale, confidence, mapped_by, provenance, created_at, updated_at)
           VALUES (?,?,?,?,?,?,?,?,?,?)`,
          id('map'), c.id, fr.id, 'covered',
          `Control ${c.control_id} implements this requirement through the ${model.name} Standard.`,
          'high', 'generator', PROVENANCE.AI, at, at
        );
      }

      const row = q.get('SELECT * FROM controls WHERE id = ?', c.id);
      controlRows.push(row);
      indexControl(row, c.evidenceItems);
    }

    // ---------------------------------------------------------- roles -----
    const roleIds = {};
    for (const role of roles) {
      let existing = q.get('SELECT * FROM roles WHERE code = ?', role.code);
      if (!existing) {
        const rid = id('rol');
        q.run(
          `INSERT INTO roles (id, code, name, short_name, category, purpose, reporting_line, authority,
             domain_key, competencies, interfaces, document_id, provenance, created_at, updated_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          rid, role.code, role.name, role.shortName, role.category,
          resolveText(role.purpose, params), resolveText(role.reportingLine, params), resolveText(role.authority, params),
          domainKey, toJson(role.competencies), toJson(role.interfaces),
          created.roles?.id || null, PROVENANCE.POLICY, at, at
        );
        const kinds = [
          ['responsibility', role.responsibilities],
          ['accountability', role.accountabilities],
          ['activity', role.activities],
          ['approval', role.approvals],
          ['escalation', role.escalations]
        ];
        for (const [kind, list] of kinds) {
          list.forEach((text, i) => {
            q.run(
              'INSERT INTO role_items (id, role_id, kind, text, position, domain_key, provenance, created_at) VALUES (?,?,?,?,?,?,?,?)',
              id('rit'), rid, kind, resolveText(text, params), i, domainKey, PROVENANCE.AI, at
            );
          });
        }
        existing = q.get('SELECT * FROM roles WHERE id = ?', rid);
      }
      roleIds[role.code] = existing.id;
      indexRole(existing, q.all('SELECT * FROM role_items WHERE role_id = ?', existing.id));
    }

    // ----------------------------------------------------------- RACI -----
    let matrixId = null;
    if (created.raci && !documentsOnly) {
      matrixId = id('mtx');
      q.run(
        'INSERT INTO raci_matrices (id, name, domain_key, mode, description, document_id, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)',
        matrixId, `${model.name} RACI Matrix`, domainKey, 'raci',
        `Responsibility assignment for ${model.name} activities.`, created.raci.id, at, at
      );
      const colIds = {};
      model.roles.forEach((code, i) => {
        const cid = id('rcl');
        q.run('INSERT INTO raci_roles (id, matrix_id, role_id, label, position) VALUES (?,?,?,?,?)',
          cid, matrixId, roleIds[code] || null, roleShort(code, documentLanguage), i);
        colIds[code] = cid;
      });
      model.raciActivities.forEach((a, i) => {
        const aid = id('rac');
        q.run('INSERT INTO raci_activities (id, matrix_id, activity, phase, position) VALUES (?,?,?,?,?)',
          aid, matrixId, a.activity, a.phase || null, i);
        for (const [code, value] of Object.entries(a.assign)) {
          if (!colIds[code]) continue;
          q.run('INSERT INTO raci_assignments (id, matrix_id, activity_id, role_col_id, value) VALUES (?,?,?,?,?)',
            id('ras'), matrixId, aid, colIds[code], value);
        }
        const summary = Object.entries(a.assign)
          .map(([code, v]) => `${v}: ${roleName(code, documentLanguage)}`).join('; ');
        indexRaciActivity(matrixId, { id: aid, activity: a.activity, phase: a.phase }, summary, domainKey);
      });
    }

    return {
      packageId,
      domainKey,
      documents: Object.values(created).map(({ id: did, reference, title, docType }) => ({ id: did, reference, title, docType })),
      controls: controlRows.length,
      evidence: evidenceCounter,
      raciMatrixId: matrixId,
      frameworks: frameworkCodes,
      assumptions,
      parameters: params
    };
  });

  return run();
}

/** Rough evidence typing so the register can be filtered meaningfully. */
function classifyEvidence(text) {
  const t = text.toLowerCase();
  if (/(config|configuration|policy setting|baseline|export)/.test(t)) return 'configuration';
  if (/(report|analysis|trend|dashboard)/.test(t)) return 'report';
  if (/(log|audit trail|recording|timestamp)/.test(t)) return 'log';
  if (/(approval|sign-off|authorisation|minutes|acknowledg)/.test(t)) return 'approval';
  if (/(register|inventory|catalogue|list|matrix)/.test(t)) return 'register';
  if (/(certificate|attestation|assurance)/.test(t)) return 'attestation';
  if (/(test|exercise|scan|assessment)/.test(t)) return 'test_result';
  return 'record';
}

export const TESTING_METHOD = {
  en: 'Inspection of evidence and sample testing against the stated frequency',
  ar: 'فحص الأدلة واختبار عيّنة منها وفق الدورية المحددة'
};

/**
 * The wording of one control as generated from its requirement. Shared with
 * the read-time localiser, which compares a stored control with this text to
 * tell knowledge-base wording (shown in the reader's language) from wording a
 * person has edited (shown as written).
 */
export function controlText(model, req, params, language) {
  return {
    name: req.controlName,
    description: resolveText(req.policy, params),
    requirement: resolveText(req.standard, params),
    implementation: resolveText(req.guidance || req.standard, params),
    responsible_role: roleName(defaultResponsible(model, req), language),
    accountable_role: roleName(defaultAccountable(model, req), language),
    frequency: resolveText(req.frequency, params),
    kpi: resolveText(req.kpi, params),
    risk: resolveText(req.risk, params),
    testing_method: TESTING_METHOD[language] || TESTING_METHOD.en,
    evidenceItems: req.evidence.map((e) => resolveText(e, params))
  };
}

/** Preview a package without persisting it — used by the wizard. */
export function previewPackage(opts) {
  const titles = orgTitles(opts.org);
  const out = withTitles(titles, () => previewPackageWithTitles(opts));
  return {
    ...out,
    controls: out.controls.map((c) => titledControl(c, titles, out.language)),
    documents: out.documents.map((d) => titledDoc(d, titles, out.language))
  };
}

function previewPackageWithTitles({
  domainKey, docTypes, frameworkCodes = [], org = {}, parameterOverrides = {}, language = 'en'
}) {
  const model = localisedModel(domainKey, language);
  if (!model) throw Object.assign(new Error(`Unknown domain "${domainKey}"`), { status: 400 });
  const params = buildParameterSet(domainKey, org, parameterOverrides, model.language);
  const selectedFrameworks = FRAMEWORKS.filter((f) => frameworkCodes.includes(f.code));
  const roles = localisedRoles(model.roles, model.language);

  const controlDrafts = model.requirements.map((req, i) => ({
    control_id: `${domainShort(domainKey)}-${padNumber(i + 1)}`,
    name: req.controlName,
    control_type: req.controlType,
    control_nature: req.controlNature,
    frequency: resolveText(req.frequency, params),
    responsible_role: roleName(defaultResponsible(model, req), model.language),
    risk: resolveText(req.risk, params),
    risk_rating: req.riskRating,
    kpi: resolveText(req.kpi, params),
    evidenceItems: req.evidence.map((e) => resolveText(e, params)),
    mappingLabel: applicableRefs(req, frameworkCodes).map((m) => `${m.framework} ${m.ref}`).join('; ')
  }));

  const builders = {
    policy: () => buildPolicy({ model, params, org, frameworkCodes, frameworks: selectedFrameworks, regulatory: loadRegulatoryText(frameworkCodes) }),
    standard: () => buildStandard({ model, params, frameworkCodes, frameworks: selectedFrameworks }),
    procedure: () => buildProcedureDoc({ model, params, frameworkCodes }),
    guideline: () => buildGuideline({ model, params }),
    roles: () => buildRolesDoc({ model, params, roles }),
    raci: () => buildRaciDoc({ model, params }),
    control_matrix: () => buildControlMatrix({ model, params, frameworkCodes, controls: controlDrafts }),
    framework: () => buildFrameworkDoc({ model, params, frameworks: selectedFrameworks, frameworkCodes })
  };

  return {
    domain: { key: domainKey, name: model.name },
    parameters: params,
    assumptions: collectAssumptions(org, model, params),
    controls: controlDrafts,
    language: model.language,
    // False when the domain has no Arabic model: the preview shows English and
    // says so, rather than letting the wizard imply a translation exists.
    fullyTranslated: model.fullyTranslated !== false,
    documents: withLanguage(model.language, () => (docTypes || []).filter((t) => builders[t]).map((t) => {
      const d = builders[t]();
      return {
        docType: t,
        title: d.title,
        reference: `${DOC_TYPE_PREFIX[t]}-${domainShort(domainKey)}-XXX`,
        sections: d.sections.map((s) => ({ key: s.key, heading: s.heading, body: s.body, provenance: s.provenance })),
        flow: d.flow || null
      };
    }))
  };
}
