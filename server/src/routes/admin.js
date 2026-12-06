/** User administration, organisation profile and audit log. */

import express from 'express';
import { LAYOUT_PARTS, defaultLayout, normaliseLayout } from '../services/export-layout.js';
import { z } from 'zod';
import crypto from 'node:crypto';
import { q, nowIso, toJson } from '../db/index.js';
import { id } from '../utils/ids.js';
import {
  authenticate, requirePermission, audit, hashPassword, validatePassword,
  revokeAllSessions, ROLES, PERMISSIONS, permissionsFor, mfaRequiredRoles
} from '../middleware/auth.js';
import { asyncHandler, validate, notFound, HttpError } from '../middleware/errors.js';
import { getOrgProfile, listParam, paginate } from './_shared.js';
import { titleCatalogue, saveTitles } from '../services/titles.js';
import { demoSummary, removeDemoData } from '../services/demo-data.js';
import { listBackups, runBackup } from '../services/backup.js';
import { verifyAuditChain } from '../services/audit-chain.js';
import { providerInfo } from '../services/ai.js';
import { PALETTES, FONTS, DEFAULT_BRAND, colourProblem, parseLogo, brandFrom } from '../services/brand.js';
import { validateKnowledgeBase, DOMAIN_META, FRAMEWORKS } from '../knowledge/index.js';
import {
  loadMethodology, saveMethodology, DEFAULT_METHODOLOGY, getAutomation, saveAutomation, DEFAULT_AUTOMATION
} from '../services/risk-methodology.js';

const router = express.Router();
router.use(authenticate);

// ----------------------------------------------------------------- users ---

router.get('/users', requirePermission('user:manage'), asyncHandler(async (req, res) => {
  const rows = q.all(
    `SELECT id, email, name, role, job_title, status, last_login_at, failed_logins, locked_until, created_at,
            mfa_enabled, mfa_enrolled_at, must_change_password
       FROM users ORDER BY name`
  );
  res.json({
    items: rows.map((u) => ({ ...u, role_label: ROLES[u.role], permissions: permissionsFor(u.role).length })),
    roles: Object.entries(ROLES).map(([value, label]) => ({ value, label, permissions: permissionsFor(value) })),
    permissionMatrix: PERMISSIONS
  });
}));

router.post('/users', requirePermission('user:manage'), validate(z.object({
  email: z.string().email().max(200),
  name: z.string().min(2).max(150),
  role: z.enum(Object.keys(ROLES)),
  job_title: z.string().max(150).optional(),
  password: z.string().min(1)
})), asyncHandler(async (req, res) => {
  if (q.get('SELECT id FROM users WHERE lower(email) = lower(?)', req.body.email)) {
    throw new HttpError(409, 'An account already exists with that email address.');
  }
  const errors = validatePassword(req.body.password);
  if (errors.length) throw new HttpError(400, 'Password does not meet the policy', errors);

  const userId = id('usr');
  const at = nowIso();
  q.run(
    `INSERT INTO users (id, email, name, password_hash, role, job_title, status, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?)`,
    userId, req.body.email.toLowerCase(), req.body.name, hashPassword(req.body.password),
    req.body.role, req.body.job_title || null, 'active', at, at
  );
  audit(req, { action: 'user:create', entityType: 'user', entityId: userId, summary: `Created user ${req.body.email} with role ${req.body.role}` });
  res.status(201).json({ user: q.get('SELECT id, email, name, role, job_title, status, created_at FROM users WHERE id = ?', userId) });
}));

router.patch('/users/:id', requirePermission('user:manage'), validate(z.object({
  name: z.string().min(2).max(150).optional(),
  role: z.enum(Object.keys(ROLES)).optional(),
  job_title: z.string().max(150).nullable().optional(),
  status: z.enum(['active', 'suspended']).optional(),
  password: z.string().optional()
})), asyncHandler(async (req, res) => {
  const user = q.get('SELECT * FROM users WHERE id = ?', req.params.id);
  if (!user) throw notFound('User');

  // Guard against removing the last administrator.
  if ((req.body.role && req.body.role !== 'admin' && user.role === 'admin') ||
      (req.body.status === 'suspended' && user.role === 'admin')) {
    const admins = q.get("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND status = 'active'").n;
    if (admins <= 1) throw new HttpError(409, 'At least one active administrator must remain.');
  }

  const { password, ...fields } = req.body;
  if (password) {
    const errors = validatePassword(password);
    if (errors.length) throw new HttpError(400, 'Password does not meet the policy', errors);
    fields.password_hash = hashPassword(password);
    fields.failed_logins = 0;
    fields.locked_until = null;
    revokeAllSessions(user.id);
  }
  if (req.body.status === 'active' && user.status === 'suspended') {
    fields.failed_logins = 0;
    fields.locked_until = null;
  }
  if (req.body.status === 'suspended') revokeAllSessions(user.id);

  const entries = Object.entries(fields).filter(([, v]) => v !== undefined);
  if (entries.length) {
    q.run(`UPDATE users SET ${entries.map(([k]) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`,
      ...entries.map(([, v]) => v), nowIso(), user.id);
  }
  audit(req, {
    action: 'user:update', entityType: 'user', entityId: user.id,
    summary: `Updated ${user.email}${password ? ' (password reset)' : ''}`,
    detail: Object.fromEntries(entries.filter(([k]) => k !== 'password_hash'))
  });
  res.json({ user: q.get('SELECT id, email, name, role, job_title, status, last_login_at FROM users WHERE id = ?', user.id) });
}));

router.post('/users/:id/unlock', requirePermission('user:manage'), asyncHandler(async (req, res) => {
  const user = q.get('SELECT * FROM users WHERE id = ?', req.params.id);
  if (!user) throw notFound('User');
  q.run('UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = ?', user.id);
  audit(req, { action: 'user:unlock', entityType: 'user', entityId: user.id, summary: `Unlocked ${user.email}` });
  res.json({ ok: true });
}));

/**
 * Reset a password an administrator cannot see.
 *
 * There is no self-service reset, because there is no mail transport to send a
 * link through and a governance platform should not pretend to have one. The
 * temporary password is returned once, to be passed on out of band, and the
 * account can do nothing else until it is changed.
 */
router.post('/users/:id/reset-password', requirePermission('user:manage'), asyncHandler(async (req, res) => {
  const user = q.get('SELECT * FROM users WHERE id = ?', req.params.id);
  if (!user) throw notFound('User');

  // Long enough that it is not worth guessing, and it lives for one sign-in.
  const temporary = `${crypto.randomBytes(9).toString('base64url')}Aa1`;
  q.run(
    `UPDATE users SET password_hash = ?, must_change_password = 1,
       failed_logins = 0, locked_until = NULL, updated_at = ? WHERE id = ?`,
    hashPassword(temporary), nowIso(), user.id
  );
  // Whatever was signed in as this account no longer is.
  revokeAllSessions(user.id);

  audit(req, {
    action: 'user:reset_password', entityType: 'user', entityId: user.id,
    summary: `Reset the password for ${user.email}; all sessions revoked`
  });

  res.json({
    ok: true,
    temporaryPassword: temporary,
    message: 'Give this to the account holder through a channel other than email. They must change it at next sign-in.'
  });
}));

/**
 * Turn off a second factor for someone who has lost both their authenticator
 * and their recovery codes. Audited loudly: it is a way past a control.
 */
router.post('/users/:id/reset-mfa', requirePermission('user:manage'), asyncHandler(async (req, res) => {
  const user = q.get('SELECT * FROM users WHERE id = ?', req.params.id);
  if (!user) throw notFound('User');
  if (!user.mfa_enabled) throw new HttpError(409, 'Multi-factor authentication is not enabled on this account.');

  q.run(
    `UPDATE users SET mfa_enabled = 0, mfa_secret = NULL, mfa_enrolled_at = NULL,
       mfa_recovery_codes = NULL, updated_at = ? WHERE id = ?`,
    nowIso(), user.id
  );
  revokeAllSessions(user.id);

  const stillRequired = mfaRequiredRoles().includes(user.role);
  audit(req, {
    action: 'user:reset_mfa', entityType: 'user', entityId: user.id,
    summary: `Removed the second factor for ${user.email}; all sessions revoked`,
    detail: { role: user.role, mustReEnrol: stillRequired }
  });

  res.json({
    ok: true,
    mustReEnrol: stillRequired,
    message: stillRequired
      ? `${user.name} must enrol a new authenticator before they can use the platform again.`
      : `${user.name} can sign in with a password alone until they enrol again.`
  });
}));

/** Users the whole application needs for owner and approver pickers. */
router.get('/directory', asyncHandler(async (req, res) => {
  res.json(q.all("SELECT id, name, email, role, job_title FROM users WHERE status = 'active' ORDER BY name"));
}));

// ------------------------------------------------------- org profile -------

router.get('/org', asyncHandler(async (req, res) => res.json(getOrgProfile())));

router.put('/org', requirePermission('settings:write'), validate(z.object({
  org_name: z.string().min(2).max(200),
  // The name in Arabic, used by Arabic documents. Empty means none.
  org_name_ar: z.string().max(200).nullable().optional(),
  org_type: z.string().max(100).nullable().optional(),
  industry: z.string().max(100).nullable().optional(),
  size: z.string().max(100).nullable().optional(),
  country: z.string().max(100).nullable().optional(),
  regulators: z.array(z.string().max(120)).optional(),
  operating_model: z.string().max(200).nullable().optional(),
  technology_env: z.array(z.string().max(120)).optional(),
  risk_appetite: z.string().max(100).nullable().optional(),
  business_requirements: z.string().max(4000).nullable().optional(),
  data_classifications: z.array(z.string().max(60)).optional(),
  mfa_required_roles: z.array(z.enum(Object.keys(ROLES))).optional(),
  applicable_frameworks: z.array(z.string().max(60)).optional(),
  ot_facility_level: z.enum(['L1', 'L2', 'L3']).nullable().optional(),
  cloud_roles: z.array(z.enum(['CSP', 'CST'])).optional(),
  ncnicc_category: z.enum(['A', 'B']).nullable().optional()
})), asyncHandler(async (req, res) => {
  const b = req.body;
  const at = nowIso();
  // Omitting the field leaves the setting alone. The profile form does not
  // carry it, and a PUT that replaced everything would silently clear a choice
  // made during setup and send the installation back through it.
  const current = getOrgProfile().applicable_frameworks;
  const frameworks = b.applicable_frameworks === undefined
    ? (current === null ? null : toJson(current))
    : toJson(b.applicable_frameworks);
  // The same holds for the scoping inputs: a caller that does not mention them
  // has not asked to clear them.
  const previous = getOrgProfile();
  const facility = b.ot_facility_level === undefined ? (previous.ot_facility_level || null) : b.ot_facility_level;
  const cloudRoles = toJson(b.cloud_roles === undefined ? (previous.cloud_roles || []) : b.cloud_roles);
  const category = b.ncnicc_category === undefined ? (previous.ncnicc_category || null) : b.ncnicc_category;
  const nameAr = b.org_name_ar === undefined ? (previous.org_name_ar || null) : (String(b.org_name_ar || '').trim() || null);
  q.run(
    `INSERT INTO org_profile (id, org_name, org_type, industry, size, country, regulators, operating_model,
       technology_env, risk_appetite, business_requirements, data_classifications, mfa_required_roles,
       applicable_frameworks, ot_facility_level, cloud_roles, ncnicc_category, org_name_ar, updated_at)
     VALUES (1,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
     ON CONFLICT(id) DO UPDATE SET
       org_name = excluded.org_name, org_type = excluded.org_type, industry = excluded.industry,
       size = excluded.size, country = excluded.country, regulators = excluded.regulators,
       operating_model = excluded.operating_model, technology_env = excluded.technology_env,
       risk_appetite = excluded.risk_appetite, business_requirements = excluded.business_requirements,
       data_classifications = excluded.data_classifications,
       mfa_required_roles = excluded.mfa_required_roles,
       applicable_frameworks = excluded.applicable_frameworks,
       ot_facility_level = excluded.ot_facility_level, cloud_roles = excluded.cloud_roles,
       ncnicc_category = excluded.ncnicc_category, org_name_ar = excluded.org_name_ar,
       updated_at = excluded.updated_at`,
    b.org_name, b.org_type || null, b.industry || null, b.size || null, b.country || null,
    toJson(b.regulators || []), b.operating_model || null, toJson(b.technology_env || []),
    b.risk_appetite || null, b.business_requirements || null, toJson(b.data_classifications || []),
    b.mfa_required_roles ? b.mfa_required_roles.join(',') : mfaRequiredRoles().join(','), frameworks,
    facility, cloudRoles, category, nameAr, at
  );
  audit(req, { action: 'settings:org', entityType: 'org_profile', summary: `Updated the organisation profile for ${b.org_name}` });
  res.json(getOrgProfile());
}));

// ----------------------------------------------------------- brand ------
// The identity the exported files carry. Kept apart from the profile PUT so
// the logo, which can run to hundreds of kilobytes, travels only to the screen
// that edits it and is not sent with every profile read.

function brandSettings() {
  const row = q.get('SELECT logo_data_url, brand_palette, brand_primary, brand_accent, brand_font FROM org_profile WHERE id = 1') || {};
  const brand = brandFrom(row);
  return {
    palette: brand.palette,
    primary: brand.primary,
    accent: brand.accent,
    font: brand.font,
    logo: row.logo_data_url || null,
    palettes: PALETTES,
    fonts: FONTS,
    defaults: DEFAULT_BRAND,
    // The parts exported documents carry around their content.
    layout: defaultLayout(),
    layoutParts: LAYOUT_PARTS
  };
}

router.get('/org/brand', asyncHandler(async (req, res) => res.json(brandSettings())));

router.put('/org/brand', requirePermission('settings:write'), validate(z.object({
  palette: z.string().max(40),
  primary: z.string().max(7).optional(),
  accent: z.string().max(7).optional(),
  font: z.string().max(40),
  // A data URL replaces the logo, null removes it, and leaving it out keeps it.
  logo: z.string().max(800000).nullable().optional()
})), asyncHandler(async (req, res) => {
  const b = req.body;
  if (!q.get('SELECT id FROM org_profile WHERE id = 1')) {
    throw new HttpError(409, 'Set the organisation profile before its identity.');
  }
  if (b.palette !== 'custom' && !PALETTES[b.palette]) throw new HttpError(400, 'Unknown colour palette.');
  if (!FONTS[b.font]) throw new HttpError(400, 'Unknown font pairing.');
  const primary = b.palette === 'custom' ? String(b.primary || '').replace('#', '').toUpperCase() : null;
  const accent = b.palette === 'custom' ? String(b.accent || '').replace('#', '').toUpperCase() : null;
  if (b.palette === 'custom') {
    const problem = colourProblem(primary, accent);
    if (problem) throw new HttpError(400, problem);
  }
  if (b.logo) {
    const logo = parseLogo(b.logo);
    if (logo.error) throw new HttpError(400, logo.error);
  }
  const at = nowIso();
  q.run('UPDATE org_profile SET brand_palette = ?, brand_primary = ?, brand_accent = ?, brand_font = ?, updated_at = ? WHERE id = 1',
    b.palette, primary, accent, b.font, at);
  if (b.logo !== undefined) q.run('UPDATE org_profile SET logo_data_url = ? WHERE id = 1', b.logo || null);
  audit(req, {
    action: 'settings:brand', entityType: 'org_profile',
    summary: `Updated the document identity: ${b.palette} palette, ${b.font} fonts${b.logo === null ? ', logo removed' : b.logo ? ', new logo' : ''}`
  });
  res.json(brandSettings());
}));

/**
 * The risk methodology: scales, matrix, appetite, review cycles and how far
 * control effectiveness lowers likelihood. Read by anyone who can read the
 * register; changed by whoever holds the settings.
 */
router.get('/risk-methodology', requirePermission('risk:read'), asyncHandler(async (req, res) => {
  res.json({ methodology: loadMethodology(), defaults: DEFAULT_METHODOLOGY });
}));

router.put('/risk-methodology', requirePermission('settings:write'), asyncHandler(async (req, res) => {
  if (!q.get('SELECT id FROM org_profile WHERE id = 1')) {
    throw new HttpError(409, 'Set the organisation profile before its risk methodology.');
  }
  const result = saveMethodology(req.body);
  if (result.problems) throw new HttpError(400, `The methodology is not consistent: ${result.problems.join(' ')}`);
  audit(req, {
    action: 'settings:risk_methodology', entityType: 'org_profile', entityId: '1',
    summary: `Risk methodology updated: acceptable up to ${result.methodology.acceptableUpTo}`,
    detail: { acceptableUpTo: result.methodology.acceptableUpTo, reviewDays: result.methodology.reviewDays, effectivenessReduction: result.methodology.effectivenessReduction }
  });
  res.json({ methodology: result.methodology });
}));

/** When owners are reminded of a deadline, and when overdue work is escalated. */
router.get('/automation', asyncHandler(async (req, res) => {
  res.json({ automation: getAutomation(), defaults: DEFAULT_AUTOMATION });
}));

router.put('/automation', requirePermission('settings:write'), validate(z.object({
  reminderDays: z.array(z.number().int().min(1).max(365)).min(1).max(6),
  escalateAfterDays: z.number().int().min(0).max(90)
})), asyncHandler(async (req, res) => {
  if (!q.get('SELECT id FROM org_profile WHERE id = 1')) {
    throw new HttpError(409, 'Set the organisation profile before its reminder schedule.');
  }
  const automation = saveAutomation(req.body);
  audit(req, {
    action: 'settings:automation', entityType: 'org_profile', entityId: '1',
    summary: `Reminders at ${automation.reminderDays.join(', ')} days; escalation after ${automation.escalateAfterDays} days overdue`
  });
  res.json({ automation });
}));

/** The organisation's default for what exported documents carry. */
router.put('/org/export-layout', requirePermission('settings:write'), validate(z.object(
  Object.fromEntries(LAYOUT_PARTS.map((part) => [part, z.boolean()]))
)), asyncHandler(async (req, res) => {
  if (!q.get('SELECT id FROM org_profile WHERE id = 1')) {
    throw new HttpError(409, 'Set the organisation profile before its export layout.');
  }
  const layout = normaliseLayout(req.body);
  q.run('UPDATE org_profile SET export_layout = ?, updated_at = ? WHERE id = 1', JSON.stringify(layout), nowIso());
  const off = LAYOUT_PARTS.filter((part) => !layout[part]);
  audit(req, {
    action: 'settings:export_layout', entityType: 'org_profile',
    summary: off.length ? `Exported documents now leave out: ${off.join(', ')}` : 'Exported documents carry every part'
  });
  res.json(brandSettings());
}));

/**
 * Record which frameworks and regulations the organisation is subject to.
 *
 * Separate from the profile PUT because this is the question a new
 * installation is asked before it generates anything, and the setup screen
 * should not have to send a whole organisation profile to answer it.
 *
 * An empty list is a legitimate answer and is stored as one: it means the
 * organisation has decided no external source applies, and documents generate
 * without framework traceability. That is different from never having been
 * asked, which is what the null the column starts at means.
 */
router.put('/org/frameworks', requirePermission('settings:write'),
  validate(z.object({ codes: z.array(z.string().max(60)) })), asyncHandler(async (req, res) => {
    const known = new Map(q.all('SELECT code, name FROM frameworks').map((f) => [f.code, f.name]));
    const unknown = req.body.codes.filter((code) => !known.has(code));
    if (unknown.length) {
      throw new HttpError(400, `Not in the framework catalogue: ${unknown.join(', ')}`);
    }
    // De-duplicated and ordered by the catalogue so the stored list does not
    // depend on the order the boxes happened to be ticked in.
    const codes = [...known.keys()].filter((code) => req.body.codes.includes(code));

    const existing = q.get('SELECT id FROM org_profile WHERE id = 1');
    if (!existing) throw new HttpError(409, 'Set the organisation profile before choosing its frameworks.');
    q.run('UPDATE org_profile SET applicable_frameworks = ?, updated_at = ? WHERE id = 1', toJson(codes), nowIso());

    audit(req, {
      action: 'settings:frameworks', entityType: 'org_profile',
      summary: codes.length
        ? `Recorded ${codes.length} applicable framework(s): ${codes.join(', ')}`
        : 'Recorded that no external framework applies to this organisation',
      detail: { codes }
    });
    res.json(getOrgProfile());
  }));

// ------------------------------------------------------------- backups -----

/** The backups on disk, and taking one now. Administrators only: a backup holds everything. */
router.get('/backups', requirePermission('user:manage'), asyncHandler(async (req, res) => res.json({ backups: listBackups() })));

router.post('/backups', requirePermission('user:manage'), asyncHandler(async (req, res) => {
  const manifest = await runBackup({ reason: 'manual' });
  audit(req, { action: 'settings:backup', entityType: 'system', summary: `Backup taken: ${manifest.name}`, detail: manifest });
  res.status(201).json(manifest);
}));

// --------------------------------------------------------- audit chain -----

/** Whether the audit log is intact: every entry still matches the hash chain. */
router.get('/audit/verify', requirePermission('audit:read'), asyncHandler(async (req, res) => res.json(verifyAuditChain())));

// --------------------------------------------------- demonstration data -----

/**
 * The demonstration organisation's documents and invented results, and
 * removing them so the platform counts only the organisation's own work.
 */
router.get('/demo-data', requirePermission('settings:write'), asyncHandler(async (req, res) => res.json(demoSummary())));

router.delete('/demo-data', requirePermission('settings:write'), asyncHandler(async (req, res) => {
  const result = removeDemoData();
  if (!result.removed) throw new HttpError(409, 'There is no demonstration data to remove.');
  audit(req, {
    action: 'settings:demo_data_removed', entityType: 'org_profile',
    summary: `Removed the demonstration data: ${result.remove.documents} documents, ${result.remove.controls} controls, ${result.remove.risks} risks, ${result.remove.findings} findings`,
    detail: result
  });
  res.json(result);
}));

// ---------------------------------------------------------- job titles -----

/**
 * The organisation's own titles for the roles, bodies and teams its documents
 * name. Recorded once, in both languages; every document then uses them, and
 * a change reaches the documents and records generated earlier.
 */
router.get('/titles', asyncHandler(async (req, res) => res.json({ titles: titleCatalogue() })));

const titleValue = z.object({ en: z.string().max(120).optional(), ar: z.string().max(120).optional() });
router.put('/titles', requirePermission('settings:write'),
  validate(z.object({ titles: z.record(z.string(), titleValue) })), asyncHandler(async (req, res) => {
    if (!q.get('SELECT id FROM org_profile WHERE id = 1')) throw new HttpError(409, 'Set the organisation profile first.');
    const result = saveTitles(req.body.titles);
    audit(req, {
      action: 'settings:titles', entityType: 'org_profile',
      summary: `Recorded ${Object.keys(result.titles).length} organisation job title(s); ${result.documents.updated} draft document(s) updated, ${result.documents.flagged} published document(s) marked for update`,
      detail: { titles: result.titles }
    });
    res.json({ titles: titleCatalogue(), documents: result.documents, records: result.records });
  }));

// ----------------------------------------------------------- audit log -----

router.get('/audit', requirePermission('audit:read'), asyncHandler(async (req, res) => {
  const { limit, offset } = paginate(req, 100, 1000);
  const filters = [];
  const args = [];
  const actions = listParam(req.query.action);
  if (actions.length) { filters.push(`action IN (${actions.map(() => '?').join(',')})`); args.push(...actions); }
  if (req.query.user) { filters.push('user_email = ?'); args.push(req.query.user); }
  if (req.query.entityType) { filters.push('entity_type = ?'); args.push(req.query.entityType); }
  if (req.query.entityId) { filters.push('entity_id = ?'); args.push(req.query.entityId); }
  if (req.query.outcome) { filters.push('outcome = ?'); args.push(req.query.outcome); }
  if (req.query.from) { filters.push('at >= ?'); args.push(req.query.from); }
  if (req.query.to) { filters.push('at <= ?'); args.push(req.query.to); }
  if (req.query.search) { filters.push('(summary LIKE ? OR action LIKE ?)'); args.push(`%${req.query.search}%`, `%${req.query.search}%`); }

  const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
  const total = q.get(`SELECT COUNT(*) AS n FROM audit_log ${where}`, ...args).n;
  const rows = q.all(`SELECT * FROM audit_log ${where} ORDER BY at DESC LIMIT ? OFFSET ?`, ...args, limit, offset);
  res.json({
    total, limit, offset, items: rows,
    facets: {
      actions: q.all('SELECT action, COUNT(*) AS n FROM audit_log GROUP BY action ORDER BY n DESC LIMIT 40'),
      users: q.all('SELECT user_email, COUNT(*) AS n FROM audit_log WHERE user_email IS NOT NULL GROUP BY user_email ORDER BY n DESC LIMIT 20'),
      outcomes: q.all('SELECT outcome, COUNT(*) AS n FROM audit_log GROUP BY outcome')
    }
  });
}));

// ------------------------------------------------------------- system ------

router.get('/system', asyncHandler(async (req, res) => {
  const problems = validateKnowledgeBase();
  res.json({
    ai: providerInfo(),
    knowledgeBase: {
      domains: DOMAIN_META.length,
      frameworks: FRAMEWORKS.length,
      frameworkRequirements: q.get('SELECT COUNT(*) AS n FROM framework_requirements').n,
      crosswalks: q.get('SELECT COUNT(*) AS n FROM crosswalks').n,
      integrityProblems: problems
    },
    counts: {
      users: q.get('SELECT COUNT(*) AS n FROM users').n,
      documents: q.get('SELECT COUNT(*) AS n FROM documents').n,
      controls: q.get('SELECT COUNT(*) AS n FROM controls').n,
      evidence: q.get('SELECT COUNT(*) AS n FROM evidence').n,
      findings: q.get('SELECT COUNT(*) AS n FROM findings').n,
      auditEntries: q.get('SELECT COUNT(*) AS n FROM audit_log').n
    },
    roles: Object.entries(ROLES).map(([value, label]) => ({ value, label, permissions: permissionsFor(value) }))
  });
}));

export default router;
