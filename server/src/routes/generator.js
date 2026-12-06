/** Document generation wizard: domains, frameworks, preview and generate. */

import express from 'express';
import { z } from 'zod';
import { q } from '../db/index.js';
import { authenticate, requirePermission, audit, can } from '../middleware/auth.js';
import { titlesForDomain, saveTitles, storedTitles } from '../services/titles.js';
import { cleanTitles } from '../knowledge/titles.js';
import { asyncHandler, validate, HttpError } from '../middleware/errors.js';
import { generatePackage, previewPackage, DOC_TYPE_LABEL } from '../services/generator.js';
import { DOMAIN_META, DOMAIN_MODELS, FRAMEWORKS, buildParameterSet, ROLE_LIBRARY, arParameterLabel, localisedModel } from '../knowledge/index.js';
import { requestLanguage } from '../services/localise.js';
import { providerInfo } from '../services/ai.js';
import { existingDocuments } from '../services/duplicates.js';
import { applicableFrameworkCodes, getOrgProfile, enrichDocuments, assertActiveUser } from './_shared.js';

const router = express.Router();
router.use(authenticate);

router.get('/options', asyncHandler(async (req, res) => {
  const org = getOrgProfile();
  res.json({
    documentTypes: Object.entries(DOC_TYPE_LABEL).map(([value, label]) => ({
      value, label,
      description: {
        policy: 'The mandatory organisational position. States what must be achieved.',
        standard: 'Measurable requirements implementing the policy. States the agreed values.',
        procedure: 'Step-by-step execution with decision points and a process flow.',
        guideline: 'Advisory implementation guidance. Creates no obligation.',
        framework: 'How the domain control framework maps to adopted sources.',
        roles: 'Role purpose, authority, responsibilities, approvals and escalations.',
        raci: 'Responsibility assignment matrix with validation.',
        control_matrix: 'Controls, evidence, indicators and framework mapping.',
        work_instruction: 'Platform-specific execution detail beneath a procedure.'
      }[value] || ''
    })).filter((t) => t.value !== 'work_instruction'),
    domains: DOMAIN_META.map((d) => ({
      ...d,
      requirements: DOMAIN_MODELS[d.key]?.requirements.length || 0,
      activities: DOMAIN_MODELS[d.key]?.raciActivities.length || 0,
      existingDocuments: q.get('SELECT COUNT(*) AS n FROM documents WHERE translation_of IS NULL AND domain_key = ?', d.key).n
    })),
    // The adopted set, not the catalogue: the wizard reports which sources the
    // package will cite rather than asking again.
    frameworks: q.all('SELECT id, code, name, publisher, version, kind, jurisdiction, is_mandatory, description FROM frameworks ORDER BY kind, code')
      .filter((f) => applicableFrameworkCodes().includes(f.code)),
    frameworksChosen: org.applicable_frameworks !== null,
    roles: ROLE_LIBRARY.map((r) => ({ code: r.code, name: r.name, shortName: r.shortName, category: r.category })),
    org,
    ai: providerInfo(),
    users: q.all("SELECT id, name, email, role, job_title FROM users WHERE status = 'active' ORDER BY name")
  });
}));

router.get('/domains/:key', asyncHandler(async (req, res) => {
  const model = DOMAIN_MODELS[req.params.key];
  if (!model) throw new HttpError(404, 'Unknown domain');
  const params = buildParameterSet(req.params.key, getOrgProfile());
  res.json({
    key: model.key, name: model.name, description: model.description, category: model.category,
    objectives: model.objectives,
    parameters: Object.entries(model.parameters).map(([name, value]) => ({
      name,
      // The label in the reader's language; the camel-case name humanised only
      // where the knowledge base holds no Arabic for it.
      label: (requestLanguage(req) === 'ar' && arParameterLabel(name))
        || name.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase()).trim(),
      value: params[name] ?? value
    })),
    requirements: model.requirements.map((r) => ({
      key: r.key, title: r.title, controlName: r.controlName, controlType: r.controlType,
      riskRating: r.riskRating, evidence: r.evidence, refs: r.refs
    })),
    procedureSteps: model.procedure.steps.map((s) => ({ name: s.name, actor: s.actor, hasDecision: Boolean(s.decision) })),
    roles: model.roles,
    raciActivities: model.raciActivities.length,
    // The titles this domain's documents name, for the organisation to confirm.
    titles: titlesForDomain(model.key)
  });
}));

/** The user's choices, with the scope recorded among them only when it is not the default. */
function overridesOf(body) {
  const { scopeMode, ...rest } = body.parameterOverrides || {};
  return body.scope === 'organization' ? { ...rest, scopeMode: 'organization' } : rest;
}

const generateSchema = z.object({
  domainKey: z.string().min(2),
  docTypes: z.array(z.enum(['policy', 'standard', 'procedure', 'guideline', 'framework', 'roles', 'raci', 'control_matrix'])).min(1),
  // No frameworkCodes: which authoritative sources apply is a fact about the
  // organisation, recorded once under Settings, not a choice remade on every
  // document. Made per package it drifted, and two policies in one library
  // could cite different source sets with nothing recording why.
  parameterOverrides: z.record(z.string(), z.string()).default({}),
  // The scope the documents state: the domain they govern, or the whole
  // organisation. Kept with the package's choices so a rebuild keeps it.
  scope: z.enum(['domain', 'organization']).default('domain'),
  classification: z.enum(['public', 'internal', 'confidential', 'secret', 'top_secret']).default('internal'),
  ownerId: z.string().nullable().optional(),
  approverId: z.string().nullable().optional(),
  language: z.enum(['en', 'ar']).default('en'),
  // Set when generating the other language version of an existing package, so
  // the two are linked rather than looking like unrelated documents.
  translationOf: z.string().nullable().optional(),
  // Produce the package in both languages at once, linked as one document
  // each, so the Arabic and English texts are edited and approved together.
  bilingual: z.boolean().default(true),
  // Generate even though documents of these types already exist for the
  // domain. Without it the request is refused and the existing ones returned.
  allowDuplicate: z.boolean().default(false),
  // The organisation's titles, confirmed in the wizard. Recorded for the
  // organisation (not this package), so every document uses the same ones.
  titles: z.record(z.string(), z.object({ en: z.string().max(120).optional(), ar: z.string().max(120).optional() })).optional()
});

router.post('/preview', requirePermission('generate:run'), validate(generateSchema), asyncHandler(async (req, res) => {
  // The preview shows the titles as the wizard has them, saved or not.
  const org = getOrgProfile();
  const preview = previewPackage({
    domainKey: req.body.domainKey,
    docTypes: req.body.docTypes,
    frameworkCodes: applicableFrameworkCodes(),
    org: req.body.titles ? { ...org, titles: { ...org.titles, ...req.body.titles } } : org,
    parameterOverrides: overridesOf(req.body),
    language: req.body.language
  });
  res.json({ ...preview, existing: existingDocuments(req.body.domainKey, req.body.docTypes, req.body.language), ai: providerInfo() });
}));

router.post('/generate', requirePermission('generate:run'), validate(generateSchema), asyncHandler(async (req, res) => {
  assertActiveUser(req.body.ownerId, 'The owner');
  assertActiveUser(req.body.approverId, 'The approver');
  // A second Policy for the same domain is a duplicate, not a new version:
  // send the user to the first one unless they confirm.
  if (!req.body.translationOf && !req.body.allowDuplicate) {
    const existing = existingDocuments(req.body.domainKey, req.body.docTypes, req.body.language);
    if (existing.length) {
      throw new HttpError(409, `Documents of this type already exist for this domain: ${existing.map((d) => d.reference).join(', ')}. Open the existing document, or confirm to generate another.`, { code: 'duplicate', existing });
    }
  }
  if (req.body.titles && can(req.user.role, 'settings:write') && q.get('SELECT id FROM org_profile WHERE id = 1')) {
    // Only what changed: the wizard sends the domain's titles, not every one.
    const merged = { ...storedTitles(), ...req.body.titles };
    if (JSON.stringify(cleanTitles(merged)) !== JSON.stringify(storedTitles())) {
      saveTitles(merged);
      audit(req, { action: 'settings:titles', entityType: 'org_profile', summary: 'Recorded organisation job titles from the generator' });
    }
  }
  const org = getOrgProfile();
  const result = generatePackage({
    domainKey: req.body.domainKey,
    docTypes: req.body.docTypes,
    frameworkCodes: applicableFrameworkCodes(),
    org,
    parameterOverrides: overridesOf(req.body),
    userId: req.user.id,
    ownerId: req.body.ownerId || req.user.id,
    approverId: req.body.approverId || null,
    classification: req.body.classification,
    provider: providerInfo().provider,
    language: req.body.language,
    translationOf: req.body.translationOf || null
  });

  // The same package in the other language, linked document by document.
  // Skipped when the domain has no model in that language: an "Arabic"
  // version that is English text would only look bilingual.
  let counterpart = null;
  const otherLanguage = req.body.language === 'ar' ? 'en' : 'ar';
  if (req.body.bilingual && !req.body.translationOf) {
    const model = localisedModel(req.body.domainKey, otherLanguage);
    if (model && model.language === otherLanguage) {
      counterpart = generatePackage({
        domainKey: req.body.domainKey,
        docTypes: req.body.docTypes,
        frameworkCodes: applicableFrameworkCodes(),
        org,
        parameterOverrides: overridesOf(req.body),
        userId: req.user.id,
        ownerId: req.body.ownerId || req.user.id,
        approverId: req.body.approverId || null,
        classification: req.body.classification,
        provider: providerInfo().provider,
        language: otherLanguage,
        translationOf: result.packageId
      });
    }
  }

  audit(req, {
    action: 'generate:package', entityType: 'package', entityId: result.packageId,
    summary: `Generated ${result.documents.length} ${req.body.language === 'ar' ? 'Arabic ' : ''}document(s) for ${req.body.domainKey}`,
    detail: {
      domain: req.body.domainKey, docTypes: req.body.docTypes, frameworks: applicableFrameworkCodes(),
      controls: result.controls, language: req.body.language,
      bilingual: Boolean(counterpart)
    }
  });

  const rows = q.all('SELECT * FROM documents WHERE package_id = ? ORDER BY created_at', result.packageId);
  res.status(201).json({
    ...result,
    documents: enrichDocuments(rows),
    bilingual: counterpart ? { packageId: counterpart.packageId, language: otherLanguage, documents: counterpart.documents.length } : null
  });
}));

router.get('/packages', asyncHandler(async (req, res) => {
  const rows = q.all(
    `SELECT package_id, domain_key, MIN(created_at) AS created_at, COUNT(*) AS documents
       FROM documents WHERE package_id IS NOT NULL
      GROUP BY package_id ORDER BY created_at DESC LIMIT 60`
  );
  res.json(rows.map((r) => ({
    ...r,
    domain_label: DOMAIN_META.find((d) => d.key === r.domain_key)?.name || r.domain_key,
    items: enrichDocuments(q.all('SELECT * FROM documents WHERE package_id = ?', r.package_id))
  })));
}));

export default router;
