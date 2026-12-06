import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import config from '../config.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const db = new Database(config.dbFile);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');

const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
db.exec(schema);

/**
 * Column migrations.
 *
 * schema.sql runs on every boot, but CREATE TABLE IF NOT EXISTS is a no-op
 * against a table that already exists, so a column added to an existing table
 * never reaches a database someone is already using. These are applied by
 * inspection instead: additive, idempotent, and safe to run on every start.
 * A column added here must also be added to schema.sql for fresh databases.
 */
const ADDED_COLUMNS = [
  // Multi-factor authentication on the platform itself.
  ['users', 'mfa_secret', 'TEXT'],
  ['users', 'mfa_enabled', 'INTEGER NOT NULL DEFAULT 0'],
  ['users', 'mfa_enrolled_at', 'TEXT'],
  ['users', 'mfa_recovery_codes', 'TEXT'],
  // Set when an administrator resets a password, cleared when the person picks
  // their own. While set, the session may do nothing but change it.
  ['users', 'must_change_password', 'INTEGER NOT NULL DEFAULT 0'],
  // Which roles may not sign in without a second factor.
  ['org_profile', 'mfa_required_roles', 'TEXT'],
  // The frameworks the organisation is subject to, recorded once at setup.
  // Null on an existing database means the question has not been asked yet,
  // which is what puts an upgraded installation through the setup step.
  ['org_profile', 'applicable_frameworks', 'TEXT'],
  // Framework editions: a new release of a standard coexists with the one the
  // organisation is still certified against.
  ['frameworks', 'edition_status',
    "TEXT NOT NULL DEFAULT 'current' CHECK (edition_status IN ('current','superseded','draft'))"],
  ['frameworks', 'supersedes_id', 'TEXT'],
  ['frameworks', 'published_on', 'TEXT'],
  ['frameworks', 'retires_on', 'TEXT'],
  // A document is approved in a language; a translation is a separate
  // controlled document that points back at its source.
  ['documents', 'language', "TEXT NOT NULL DEFAULT 'en' CHECK (language IN ('en','ar'))"],
  ['documents', 'translation_of', 'TEXT'],
  // Per-control scoping carried by an imported catalogue, and the profile
  // inputs it is evaluated against.
  ['framework_requirements', 'applicability', 'TEXT'],
  ['org_profile', 'ot_facility_level', "TEXT CHECK (ot_facility_level IN ('L1','L2','L3'))"],
  ['org_profile', 'cloud_roles', 'TEXT'],
  ['org_profile', 'ncnicc_category', "TEXT CHECK (ncnicc_category IN ('A','B'))"],
  ['org_profile', 'logo_data_url', 'TEXT'],
  ['org_profile', 'brand_palette', 'TEXT'],
  ['org_profile', 'brand_primary', 'TEXT'],
  ['org_profile', 'brand_accent', 'TEXT'],
  ['org_profile', 'brand_font', 'TEXT'],
  // Why the nonconformity happened (ISO/IEC 27001 10.2 b), so the action
  // removes the cause and not only the instance.
  ['corrective_actions', 'root_cause', 'TEXT'],
  // The publisher's own Arabic wording of a control, when the organisation
  // imports it, so an Arabic policy quotes the Arabic text.
  ['framework_requirements', 'statement_ar', 'TEXT'],
  // Which parts an exported document carries around its content
  // (services/export-layout.js), and whether a section appears in the file.
  ['org_profile', 'export_layout', 'TEXT'],
  ['document_sections', 'exported', 'INTEGER NOT NULL DEFAULT 1'],
  // A Word upload read as HTML, so its headings, lists and tables survive the import.
  ['uploads', 'extracted_html', 'TEXT'],
  // The risk methodology (scales, matrix, appetite, review cycles, control
  // effectiveness) and the reminder schedule, set by an administrator.
  ['org_profile', 'risk_methodology', 'TEXT'],
  ['org_profile', 'automation', 'TEXT'],
  // A risk's source, the effectiveness of the controls already in place (from
  // which its current position follows), who carries out its treatment, by
  // when, and when it was last reviewed. review_date is the next review.
  ['risks', 'risk_source', 'TEXT'],
  ['risks', 'control_effectiveness', 'TEXT'],
  ['risks', 'action_owner_id', 'TEXT REFERENCES users(id) ON DELETE SET NULL'],
  ['risks', 'target_date', 'TEXT'],
  ['risks', 'last_reviewed_at', 'TEXT'],
  // A control's named owner and the record of how well it is designed and
  // how well it operates, with the next assessment due.
  ['controls', 'owner_id', 'TEXT REFERENCES users(id) ON DELETE SET NULL'],
  ['controls', 'design_effectiveness', 'TEXT'],
  ['controls', 'operating_effectiveness', 'TEXT'],
  ['controls', 'last_assessed_at', 'TEXT'],
  ['controls', 'next_assessment_date', 'TEXT'],
  ['controls', 'assessment_note', 'TEXT'],
  // When the platform first linked controls to this requirement from the
  // knowledge base. Set once, so a mapping a person later removes is not put back.
  ['framework_requirements', 'auto_mapped_at', 'TEXT'],
  // Whether a section still matches its counterpart in the document's other
  // language: null when it does, 'needs_translation' when the other was
  // edited and this one not yet, 'machine_translated' when a model wrote it.
  ['document_sections', 'sync_status', 'TEXT'],
  // The organisation's own job titles and body names, in both languages
  // (knowledge/titles.js), used in every generated document.
  ['org_profile', 'titles', 'TEXT'],
  // A hash chain over the audit log, so an entry altered or removed after the
  // fact is detected (services/audit-chain.js).
  ['audit_log', 'prev_hash', 'TEXT'],
  ['audit_log', 'hash', 'TEXT'],
  // The organisation's name in Arabic, used by Arabic documents (services/org-name.js).
  ['org_profile', 'org_name_ar', 'TEXT']
];

function applyColumnMigrations() {
  const applied = [];
  for (const [table, column, definition] of ADDED_COLUMNS) {
    const exists = db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column);
    if (exists) continue;
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    applied.push(`${table}.${column}`);
  }
  return applied;
}

const migrated = applyColumnMigrations();
if (migrated.length) {
  console.log(`[AutGRC] Added ${migrated.length} column(s) to an existing database: ${migrated.join(', ')}`);
}

/** Convenience helpers so route code stays terse and consistent. */
export const q = {
  all: (sql, ...p) => db.prepare(sql).all(...p),
  get: (sql, ...p) => db.prepare(sql).get(...p),
  run: (sql, ...p) => db.prepare(sql).run(...p),
  tx: (fn) => db.transaction(fn)
};

export function nowIso() {
  return new Date().toISOString();
}

/** JSON columns are stored as text; these keep the call sites honest. */
export function toJson(value) {
  if (value === undefined || value === null) return null;
  return JSON.stringify(value);
}

export function fromJson(value, fallback = null) {
  if (value === undefined || value === null || value === '') return fallback;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

export default db;
