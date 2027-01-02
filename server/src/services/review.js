/**
 * Governance quality engine.
 *
 * Runs deterministic checks over generated and hand-edited content:
 * completeness, cross-document consistency, accountability, auditability,
 * compliance coverage and ambiguity. The consistency check is the important
 * one: it detects when a human edit has moved a commitment in one document
 * (for example an access review frequency) without moving it in the others.
 *
 * Findings produced here are engine findings. The AI provider may add its own,
 * which are recorded separately with source = 'ai'.
 */

import { q, fromJson } from '../db/index.js';
import { htmlToText } from './html.js';
import { DOMAIN_MODELS, domainName, resolveText } from '../knowledge/index.js';
import { scorecard } from './scorecard.js';

// ------------------------------------------------------- required sections --

/** The sections a minimum baseline security standard carries (services/mbss.js). */
export const MBSS_SECTIONS = ['purpose', 'scope', 'sources', 'roles', 'golive', 'verification', 'exceptions', 'review'];

export const REQUIRED_SECTIONS = {
  // Governance was folded into Roles and Monitoring into Compliance: each
  // repeated what the other already said.
  policy: ['purpose', 'scope', 'objectives', 'statements', 'roles', 'compliance', 'exceptions', 'review', 'enforcement', 'references'],
  // A Standard's generic security properties and a Procedure's separate
  // decision table were dropped: the first said the same thing in every
  // Standard, and the decisions now sit in the step they belong to.
  standard: ['purpose', 'scope', 'mandatory', 'technical', 'controls', 'exceptions', 'monitoring', 'compliance'],
  procedure: ['purpose', 'scope', 'preconditions', 'inputs', 'process', 'steps', 'escalation', 'outputs', 'records', 'kpis', 'roles', 'exceptions'],
  guideline: ['purpose', 'scope', 'guidance', 'references'],
  framework: ['purpose', 'structure', 'sources', 'coverage', 'governance'],
  roles: ['purpose', 'structure'],
  raci: ['purpose', 'legend', 'matrix'],
  control_matrix: ['purpose', 'matrix', 'evidence']
};

const SECTION_LABEL = {
  purpose: 'Purpose', scope: 'Scope', objectives: 'Objectives', statements: 'Policy Statements',
  roles: 'Roles and Responsibilities', governance: 'Governance', compliance: 'Compliance',
  exceptions: 'Exceptions', monitoring: 'Monitoring', review: 'Review', enforcement: 'Enforcement',
  references: 'References', mandatory: 'Mandatory Requirements', technical: 'Technical Requirements',
  security: 'Security Requirements', controls: 'Minimum Controls', preconditions: 'Preconditions',
  inputs: 'Inputs', process: 'Process', steps: 'Detailed Steps', decisions: 'Decision Points',
  escalation: 'Escalation', outputs: 'Outputs', records: 'Records / Evidence', kpis: 'KPIs',
  guidance: 'Guidance', structure: 'Structure', sources: 'Sources', coverage: 'Coverage',
  legend: 'Legend', matrix: 'Matrix', evidence: 'Evidence'
};

// ----------------------------------------------------------- ambiguity -----

const AMBIGUOUS_TERMS = [
  { term: 'regularly', suggest: 'state the interval, for example "at least quarterly"' },
  { term: 'periodically', suggest: 'state the interval, for example "at least annually"' },
  { term: 'from time to time', suggest: 'state the interval' },
  { term: 'as needed', suggest: 'state the trigger condition that creates the need' },
  { term: 'as required', suggest: 'state who determines the requirement and against what criteria' },
  { term: 'as appropriate', suggest: 'state the criteria that make it appropriate' },
  { term: 'appropriately', suggest: 'state the standard to be met' },
  { term: 'where applicable', suggest: 'state the conditions under which it applies' },
  { term: 'where possible', suggest: 'state the constraint and the fallback when it is not possible' },
  { term: 'where feasible', suggest: 'state the feasibility criteria' },
  { term: 'timely', suggest: 'state the deadline in hours or days' },
  { term: 'in a timely manner', suggest: 'state the deadline in hours or days' },
  { term: 'adequate', suggest: 'state the measurable threshold' },
  { term: 'sufficient', suggest: 'state the measurable threshold' },
  { term: 'reasonable', suggest: 'state the objective criteria' },
  { term: 'best effort', suggest: 'state the committed outcome or remove the obligation' },
  { term: 'strong password', suggest: 'state the length and composition requirement' },
  { term: 'as soon as possible', suggest: 'state the deadline' },
  { term: 'should consider', suggest: 'state whether the action is mandatory or advisory' },
  { term: 'may be', suggest: 'state whether the action is mandatory or permitted' },
  { term: 'significant', suggest: 'state the threshold that makes it significant' },
  { term: 'promptly', suggest: 'state the deadline in hours or days' }
];

/** A quantified commitment nearby usually resolves the ambiguity. */
const QUANTIFIER = /\b(\d+\s*(hours?|days?|weeks?|months?|years?|business days?|%)|daily|weekly|monthly|quarterly|annually|semi-annually|continuous(ly)?|at least \d)/i;

// --------------------------------------------------------- commitments -----

const FREQUENCY_TERMS = [
  'continuously', 'continuous', 'real time', 'real-time',
  'hourly', 'daily', 'weekly', 'fortnightly', 'monthly', 'bi-monthly',
  'quarterly', 'semi-annually', 'semi annually', 'half-yearly', 'biannually',
  'annually', 'yearly', 'biennially', 'every shift', 'per request', 'per event'
];

const FREQUENCY_CANON = {
  continuously: 'continuous', continuous: 'continuous', 'real time': 'continuous', 'real-time': 'continuous',
  hourly: 'hourly', daily: 'daily', weekly: 'weekly', fortnightly: 'fortnightly',
  monthly: 'monthly', 'bi-monthly': 'bi-monthly', quarterly: 'quarterly',
  'semi-annually': 'semi-annually', 'semi annually': 'semi-annually', 'half-yearly': 'semi-annually',
  biannually: 'semi-annually', annually: 'annually', yearly: 'annually', biennially: 'biennially',
  'every shift': 'every shift', 'per request': 'per request', 'per event': 'per event'
};

const DURATION_RE = /\b(\d+)\s+(minutes?|hours?|business days?|days?|weeks?|months?|years?)\b/gi;

/**
 * The same vocabulary in Arabic.
 *
 * Without it the engine would read an Arabic document, find none of the terms
 * it knows, and report no findings — which reads as "these documents agree"
 * when it means "nothing was checked". That is the worst answer a consistency
 * engine can give, so Arabic frequencies and durations are recognised and
 * mapped to the same canonical values as their English equivalents.
 */
const AR_FREQUENCY_TERMS = {
  'مستمر': 'continuous', 'بشكل مستمر': 'continuous', 'آني': 'continuous', 'الوقت الفعلي': 'continuous',
  'كل ساعة': 'hourly', 'ساعي': 'hourly',
  'يومي': 'daily', 'يومياً': 'daily', 'كل يوم': 'daily',
  'أسبوعي': 'weekly', 'أسبوعياً': 'weekly', 'كل أسبوع': 'weekly',
  'نصف شهري': 'fortnightly', 'كل أسبوعين': 'fortnightly',
  'شهري': 'monthly', 'شهرياً': 'monthly', 'كل شهر': 'monthly',
  'كل شهرين': 'bi-monthly',
  'ربع سنوي': 'quarterly', 'ربع سنوياً': 'quarterly', 'كل ثلاثة أشهر': 'quarterly', 'فصلي': 'quarterly',
  'نصف سنوي': 'semi-annually', 'نصف سنوياً': 'semi-annually', 'كل ستة أشهر': 'semi-annually',
  'سنوي': 'annually', 'سنوياً': 'annually', 'كل سنة': 'annually', 'كل عام': 'annually',
  'كل سنتين': 'biennially',
  'كل وردية': 'every shift', 'عند الطلب': 'per request', 'لكل طلب': 'per request',
  'عند كل حدث': 'per event', 'لكل حدث': 'per event',
  // Adjectival forms. Arabic states a cycle as an adjective agreeing with its
  // noun — "المراجعة ربع السنوية", the quarterly review — as often as it states
  // it adverbially. Without these, "ربع السنوية" matched only its final word and
  // a correct quarterly commitment was read as annual, which reported a
  // contradiction against itself. The matcher blanks the longest term it finds
  // before trying shorter ones, so the definite forms are consumed before
  // "السنوية" can see them.
  'ربع السنوية': 'quarterly', 'ربع السنوي': 'quarterly',
  'ربع سنوية': 'quarterly',
  'نصف السنوية': 'semi-annually', 'نصف السنوي': 'semi-annually',
  'نصف سنوية': 'semi-annually',
  'السنوية': 'annually', 'السنوي': 'annually', 'سنوية': 'annually',
  'الشهرية': 'monthly', 'الشهري': 'monthly', 'شهرية': 'monthly',
  'الأسبوعية': 'weekly', 'الأسبوعي': 'weekly', 'أسبوعية': 'weekly',
  'اليومية': 'daily', 'اليومي': 'daily', 'يومية': 'daily'
};

/** Arabic-Indic digits, so "٩٠ يوماً" is read as ninety days. */
const AR_DIGITS = { '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9' };

const AR_DURATION_UNITS = {
  'دقيقة': 'minute', 'دقائق': 'minute',
  'ساعة': 'hour', 'ساعات': 'hour',
  'يوم عمل': 'business day', 'أيام عمل': 'business day',
  'يوم': 'day', 'يوماً': 'day', 'أيام': 'day',
  'أسبوع': 'week', 'أسابيع': 'week',
  'شهر': 'month', 'شهراً': 'month', 'أشهر': 'month', 'شهور': 'month',
  'سنة': 'year', 'سنوات': 'year', 'عام': 'year', 'أعوام': 'year'
};

// Longest first, so "يوم عمل" is matched before "يوم".
const AR_UNITS_ALTERNATION = Object.keys(AR_DURATION_UNITS)
  .sort((a, b) => b.length - a.length).join('|');

const AR_DURATION_RE = new RegExp(`([0-9٠-٩]+)\\s*(${AR_UNITS_ALTERNATION})`, 'g');

/**
 * "يوم عمل واحد" — one business day.
 *
 * Arabic counts one by agreement rather than with a numeral, and puts the word
 * after the unit, so the digit pattern above cannot see it. A parameter whose
 * Arabic reads naturally would otherwise carry a commitment the consistency
 * check could not extract, and nothing in a clean report would say so.
 */
const AR_DURATION_ONE_RE = new RegExp(
  `(${AR_UNITS_ALTERNATION})\\s+واحد[\u064B-\u0652]*[ةه]?[\u064B-\u0652]*`,
  'g'
);

function arabicDigitsToLatin(text) {
  return String(text).replace(/[٠-٩]/g, (d) => AR_DIGITS[d] ?? d);
}

/** True when a string carries Arabic script, used to pick the vocabulary. */
export function hasArabic(text) {
  return /[\u0600-\u06FF]/.test(String(text || ''));
}

/**
 * Words that only ever describe the shape of a parameter, never its subject.
 * Stripping these leaves the topic; stripping subject words as well (policy,
 * committee, retention) would reduce a parameter to a single generic term
 * such as "review", which then matches any sentence containing that word.
 */
const SUFFIX_WORDS = new Set([
  'frequency', 'sla', 'target', 'default', 'max', 'duration', 'threshold',
  'requirement', 'requirements', 'method', 'type', 'types', 'mode', 'value', 'level'
]);

/** accessReviewFrequency -> ['access','review'] */
function topicWords(paramName) {
  return paramName
    .replace(/([A-Z])/g, ' $1')
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length > 2 && !SUFFIX_WORDS.has(w));
}

/**
 * Match a topic word at a word boundary, allowing an inflected ending.
 * A plain substring test would match "priv" inside "privileged" wherever it
 * appeared, pulling in sentences about an unrelated subject.
 */
function mentions(sentence, word) {
  return new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i').test(sentence);
}

/**
 * Arabic subjects for the parameters this check compares.
 *
 * The English path derives a topic from the parameter name —
 * accessReviewFrequency gives "access review" — and requires every word in the
 * sentence. There is nothing to derive from for Arabic: an Arabic sentence
 * contains no English word, so the check simply never matched one. It appeared
 * to work only because the Arabic Procedure still carried English prose, and
 * the moment that prose was translated the engine would have gone quiet on
 * Arabic documents without reporting anything. A contradiction nobody hears
 * about is the worst failure this engine has, so the subjects are written out.
 *
 * Terms are stems, matched after normalisation and as substrings, because
 * Arabic attaches the article and prepositions to the word: مراجعة, المراجعة
 * and بمراجعة are one word for this purpose. All of a parameter's terms must
 * appear, which is what keeps "مراجعة الوصول" apart from "مراجعة الأصول".
 */
const AR_PARAMETER_TOPICS = {
  // identity and access. "راجع" rather than "مراجع" because the same statement
  // appears as a noun (مراجعة الوصول) and as a passive verb (تُراجَع), and a
  // stem that only matched the noun would miss half the corpus.
  accessReviewFrequency: ['راجع', 'وصول'],
  privAccessReviewFrequency: ['راجع', 'وصول', 'ممتاز'],
  serviceAccountReviewFrequency: ['راجع', 'حساب', 'خدم'],
  accountLockoutDuration: ['حساب', 'اغلاق'],
  dormantAccountThreshold: ['حساب', 'خامد'],
  sessionIdleTimeout: ['جلس', 'خمول'],
  // privileged access
  vaultRotationFrequency: ['دوير', 'الخزانه'],
  sessionRecordingRetention: ['تسجيل', 'جلس'],
  breakGlassTestFrequency: ['كسر الزجاج', 'ختبر'],
  privSessionTimeout: ['جلس', 'خمول', 'ممتاز'],
  emergencyAccessReviewSla: ['كسر الزجاج', 'راجع'],
  // The privileged revocation period, distinct from the general provisioning
  // service level the identity domain states: the clause names the review
  // decision it follows, which the general one does not.
  privRevocationSla: ['لغاء', 'ممتاز', 'راجع'],
  // vulnerabilities
  criticalRemediationSla: ['عالج', 'حرج'],
  highRemediationSla: ['عالج', 'عالي'],
  mediumRemediationSla: ['عالج', 'متوسط'],
  lowRemediationSla: ['عالج', 'منخفض'],
  emergencyPatchSla: ['ثغر', 'مستغل'],
  internalScanFrequency: ['فحص', 'داخلي'],
  externalScanFrequency: ['فحص', 'خارجي'],
  authenticatedScanFrequency: ['فحص', 'مصادق'],
  // penetration testing and patching
  criticalPentestFrequency: ['اختراق', 'حساس'],
  pentestReportSla: ['تقرير', 'اختراق'],
  pentestTesterRotation: ['مختبر', 'تغيير'],
  patchCycle: ['دور', 'تحديث'],
  patchAssessmentSla: ['تقييم', 'انطباق'],
  // incidents
  regulatoryNotificationSla: ['شعار', 'تنظيمي'],
  lessonsLearnedSla: ['راجع', 'بعد الحادث'],
  irPlanTestFrequency: ['خطة', 'استجاب', 'ختبر'],
  evidenceRetention: ['حتفاظ', 'دلة'],
  postIncidentActionSla: ['جراء', 'بعد الحادث'],
  // assets
  inventoryReviewFrequency: ['سجل', 'صديق'],
  // "اصول" and not "اصل": the plural drops the lam of the singular stem, and
  // the shorter "صول" would also match الوصول, an unrelated subject.
  unauthorisedAssetSla: ['اصول', 'غير المصرح'],
  assetRequirementReview: ['متطلبات', 'اداره الاصول'],
  licenceReconciliation: ['تراخيص', 'طابق'],
  endOfLifeHorizon: ['نتهاء الدعم', 'ستبدال'],
  // governance. Several parameters here are all "annually", so the subjects have
  // to separate them: a sentence attributed to the wrong one would compare a
  // correct value against a correct value and, if they ever diverge, blame the
  // wrong clause.
  policyReviewFrequency: ['راجع', 'سياس'],
  complianceReviewFrequency: ['قيم', 'التزام'],
  contextReviewFrequency: ['راجع', 'سجل', 'سياق'],
  ipComplianceReview: ['راجع', 'تراخيص'],
  // risk
  riskAssessmentFrequency: ['تقييم', 'مخاطر'],
  riskRegisterReviewFrequency: ['راجع', 'سجل', 'مخاطر'],
  riskAcceptanceMaxDuration: ['قبول', 'انتهاء'],
  criticalRiskEscalation: ['رفع', 'حرج'],
  appetiteReviewFrequency: ['راجع', 'نزعة'],
  // awareness
  phishingSimulationFrequency: ['حاكا', 'تصيد'],
  trainingCompletionTarget: ['تمام', 'تدريب'],
  // Without 'وصول' this also matched the training step, which mentions the
  // induction while stating the training cycle rather than the induction deadline.
  onboardingDeadline: ['تعريف', 'تمهيدي', 'وصول'],
  // The agreed value names its own audience, so the subject reaches the
  // sentence through the parameter rather than being restated around it.
  executiveBriefingFrequency: ['رفع', 'تنفيذي'],
  // human resources security. The return of assets is stated beside its
  // credentials in every document, while the leaver is often only implied.
  leaverReturnSla: ['اصول', 'اعتماد'],
  rescreeningFrequency: ['عاد', 'فحص'],
  hrNotificationSla: ['بلغ', 'موارد'],
  moverAccessReviewSla: ['ازال', 'وصول'],
  postEmploymentObligationPeriod: ['التزام', 'مستمر'],
  hrReconciliationFrequency: ['طابق', 'حساب'],
  hrReviewFrequency: ['راجع', 'تطبيق'],
  // security operations
  serviceReviewFrequency: ['راجع', 'خدم'],
  runbookReviewFrequency: ['راجع', 'دلة', 'تشغيل'],
  opsReportFrequency: ['رفع', 'داء'],
  capacityPlanningFrequency: ['خطيط', 'طاق'],
  // security monitoring. Coverage and the operating window are both stated as
  // "24 hours a day", so the window carries its own subject — "النافذة الزمنية"
  // — rather than sharing the coverage subject and being compared against it.
  monitoringCoverage: ['راقب', 'تغطي'],
  monitoringWindow: ['راقب', 'نافذ'],
  p1AlertTriageSla: ['فرز', 'اولى'],
  useCaseReviewFrequency: ['راجع', 'كشف'],
  threatModelUpdateFrequency: ['ولويات', 'كشف'],
  intelAssessmentSla: ['قيم', 'ستشاري'],
  toolHealthCheck: ['فحص', 'سلام'],
  // logging. The plural "سجلات" and not the singular "سجل": the Roles document
  // carries the whole role library, so the Risk Manager's "المراجعة ربع السنوية
  // لسجل المخاطر" sits inside every domain's Roles document and the singular
  // stem matched it — attributing a statement about the risk register to the log
  // review cycle, and reporting a conflict between two correct sentences.
  // The noun "الاحتفاظ" and not the stem shared with the passive verb "يُحتفظ":
  // Arabic drops the alef in the verb, and the wider stem also matched the
  // privileged-activity clause, which states the critical-system period rather
  // than this one. The clauses that state a retention period are worded with
  // the noun for exactly this reason.
  logRetention: ['حتفاظ', 'سجلات'],
  criticalLogRetention: ['حتفاظ', 'حرج'],
  logReviewFrequency: ['راجع', 'سجلات'],
  // The review of the controls' implementation, which ECC states per subdomain,
  // is a different commitment from the review of what the controls produce:
  // logReviewFrequency reviews the log sources, this reviews whether the
  // logging requirements are being met. 'تطبيق' keeps the two apart.
  monitoringReviewFrequency: ['راجع', 'تطبيق'],
  awarenessReviewFrequency: ['راجع', 'توعية'],
  mobileReviewFrequency: ['راجع', 'محمول'],
  vmReviewFrequency: ['راجع', 'ثغرات'],
  webAppReviewFrequency: ['راجع', 'ويب'],
  logOnboardingSla: ['دراج', 'سجلات'],
  // backup and recovery
  backupRetention: ['حتفاظ', 'احتياطي'],
  restoreTestFrequency: ['ختبار', 'ستعاد'],
  backupMonitoringSla: ['راقب', 'مهام'],
  backupScopeReconciliation: ['طابق', 'تغطي'],
  // business continuity. "خطط" is the plural: the singular "خطة" appears in
  // unrelated clauses about submitting a plan, and folding the two together
  // attributed those to the plan review cycle.
  bcpTestFrequency: ['مرين', 'خدمات'],
  planReviewFrequency: ['راجع', 'خطط'],
  bcmsScopeReview: ['راجع', 'نطاق'],
  crisisTeamActivation: ['نشيط', 'عيار'],
  // disaster recovery
  drPlanReviewFrequency: ['راجع', 'خطط'],
  // cryptography. Four parameters in this domain all resolve to "annually", so
  // each carries the noun its own clause names rather than a shared stem.
  keyRotationFrequency: ['دوير', 'مفاتيح'],
  certificateExpiryAlert: ['شهادات', 'نتهاء'],
  cryptoReviewFrequency: ['راجع', 'قائم'],
  cryptoInventoryReview: ['راجع', 'جرد'],
  pqcReadinessReview: ['جهوزي', 'نتقال'],
  // endpoints
  malwareSignatureUpdate: ['حدث', 'بصمات'],
  baselineReviewFrequency: ['راجع', 'اساس'],
  patchDeploymentSla: ['نشر', 'تحديثات'],
  endpointLogForwarding: ['حداث', 'طرفي'],
  unsupportedOsGrace: ['ستبدل', 'دعم'],
  // networks. The review cycle and the rule expiry cycle are stated in one
  // sentence, so they are separated by the verb each governs.
  firewallReviewFrequency: ['راجع', 'قواعد'],
  ruleExpiryReview: ['حذف', 'قواعد'],
  architectureReviewFrequency: ['راجع', 'معماري'],
  deviceConfigBackup: ['نسخ', 'تهيئات'],
  // applications
  appTestFrequency: ['اختبار', 'تطبيقات'],
  criticalAppFindingSla: ['عالج', 'ملاحظات'],
  appInventoryReviewFrequency: ['جرد', 'تطبيقات'],
  sessionIdleLimit: ['جلسات', 'رموز'],
  dependencyScanFrequency: ['فحص', 'مكونات'],
  // change management
  emergencyChangeReviewSla: ['طارئ', 'راجع'],
  configReviewFrequency: ['راجع', 'اساس'],
  unauthorisedChangeSla: ['حقق', 'مفسر'],
  // physical security. The recording retention period is carried by the noun
  // pair the clause actually uses — "تسجيلات" and "مرئية" — because Arabic
  // drops the alef in the passive verb "يُحتفظ", so the retention stem shared
  // by the other domains matches the noun "الاحتفاظ" and not this clause.
  cctvRetention: ['مرئي', 'تسجيلات'],
  // "مرافق" is both the escort and the facility, so the visitor is what
  // separates the escort rule from the policy sentence about the facilities
  // themselves.
  visitorEscortRequirement: ['زوار', 'مرافق'],
  // data protection. Two cycles here are both "annually", so each carries the
  // noun its own clause names: the classification, and the schedule.
  classificationReviewFrequency: ['راجع', 'صنيف'],
  retentionScheduleReviewFrequency: ['راجع', 'جدول'],
  piiBreachAssessmentSla: ['تسريب', 'شخصي'],
  criticalDataProtection: ['بيانات', 'حرج'],
  // cloud security. "وضع" plus "امني" and not the scan verb: the Procedure
  // states the same cycle as operating posture management rather than scanning
  // with it, and a stem taken from the verb would see only the Standard.
  cspmScanFrequency: ['وضع', 'امني'],
  privilegedCloudReview: ['راجع', 'دوار', 'سحاب'],
  exitPlanReviewFrequency: ['خروج', 'خطة'],
  cloudStrategyReview: ['راجع', 'ستراتيجي'],
  // "تقييم" and not the verb stem "قيم": the reassessment cycle is stated with
  // the verbal noun, which the shorter stem does not sit inside — Arabic
  // doubles the yeh in the noun and the stem would match nothing at all.
  cspAssessmentFrequency: ['تقييم', 'خدمات'],
  // third parties. The supplier is المورّد throughout; مزوّد is reserved for a
  // provider of something other than the contracted service, such as the
  // identity provider, so it is not a term for this subject.
  dueDiligenceValidity: ['عناي', 'واجب'],
  criticalSupplierReviewFrequency: ['مورد', 'حرج'],
  supplierIncidentNotificationSla: ['مورد', 'حادث'],
  // email. The review sentence names the archive but not recovery, so the
  // restore-test cycle and the review cycle stay apart.
  emailRestoreTestFrequency: ['سترجاع', 'بريد'],
  phishingTriageSla: ['بلاغ', 'تصيد'],
  emailReviewFrequency: ['راجع', 'بريد'],
  // databases. The review sentence does not name recovery, for the same reason.
  dbAccessReviewFrequency: ['صلاحيات', 'قواعد'],
  dbRestoreTestFrequency: ['ستعاد', 'قواعد'],
  // social media accounts
  smRiskAssessmentFrequency: ['قيم', 'مخاطر'],
  smInventoryReview: ['جرد', 'تحديث'],
  smAccessReviewFrequency: ['راجع', 'وصول'],
  smConfigReviewFrequency: ['راجع', 'عدادات'],
  smPasswordRotation: ['مرور', 'تغير'],
  // operational technology
  otVulnAssessmentFrequency: ['تقييم', 'ثغرات'],
  otAssetInventoryReview: ['جرد', 'راجع'],
  dataReturnSla: ['بيانات', 'عاد'],
  fourthPartyReview: ['مورد', 'عتمد'],
  supplierExitTesting: ['خروج', 'مورد']
};

/**
 * Fold the spellings that carry no meaning for matching.
 *
 * Generated Arabic uses diacritics where they disambiguate a verb — مُمتاز,
 * يُراجَع — and a stem written without them would never match. Alef and yeh
 * variants are folded for the same reason: it is one word spelled two ways,
 * not two words.
 */
function normaliseArabic(text) {
  return String(text || '')
    .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
    .replace(/[\u0622\u0623\u0625]/g, '\u0627')
    .replace(/\u0649/g, '\u064A')
    .replace(/\u0629/g, '\u0647');
}

/** True when every Arabic subject term for the parameter is present. */
function mentionsArabic(sentence, terms) {
  const text = normaliseArabic(sentence);
  return terms.every((term) => text.includes(normaliseArabic(term)));
}

/**
 * The Arabic subjects for a parameter, or null when it has none.
 * Null means the sentence cannot be attributed, so nothing is asserted about
 * it — silence here is the only honest answer, and `arabicTopicGaps` reports
 * which parameters are in that position so it never passes unnoticed.
 */
export function arabicTopicsFor(paramName) {
  return AR_PARAMETER_TOPICS[paramName] ?? null;
}

function splitSentences(text) {
  return String(text || '')
    .split(/(?<=[.;:])\s+|\n+/)
    .map((s) => s.trim())
    // htmlToText renders table cells tab-separated. A control-matrix row
    // listing one control's frequency is an attribute listing, not a
    // statement of commitment, so comparing it against a parameter produces
    // false conflicts. Analyse prose only.
    .filter((s) => s.length > 15 && !s.includes('\t'));
}

export function frequenciesIn(sentence) {
  const lower = sentence.toLowerCase();
  const found = new Set();
  for (const term of FREQUENCY_TERMS) {
    // The leading guard stops "semi-annually" from also registering as
    // "annually", which would make a correct document look self-contradictory.
    const re = new RegExp(`(?<![\\w-])${term.replace(/[-\s]/g, '[-\\s]')}\\b`, 'i');
    if (re.test(lower)) found.add(FREQUENCY_CANON[term]);
  }

  if (hasArabic(sentence)) {
    // "نصف سنوي" contains "سنوي", so matching the shorter term inside the
    // longer one would turn a correct semi-annual commitment into an apparent
    // annual contradiction. The English path avoids that with a lookbehind,
    // which is positional; this does the same by consuming each match from the
    // text, longest first. Suppressing the short term globally instead would
    // lose a genuine second frequency in a sentence that states both — the
    // opposite error, and a worse one, because a missed contradiction is a
    // contradiction the reader never hears about.
    let remaining = sentence;
    for (const term of Object.keys(AR_FREQUENCY_TERMS).sort((a, b) => b.length - a.length)) {
      if (!remaining.includes(term)) continue;
      found.add(AR_FREQUENCY_TERMS[term]);
      // Blank out only the occurrences of this term, leaving everything else
      // available to the shorter terms that follow.
      remaining = remaining.split(term).join(' '.repeat(term.length));
    }
  }
  return [...found];
}

export function durationsIn(sentence) {
  const out = [];
  let m;
  const re = new RegExp(DURATION_RE.source, 'gi');
  while ((m = re.exec(sentence))) {
    const unit = m[2].toLowerCase().replace(/s$/, '');
    out.push({ value: Number(m[1]), unit: unit.replace(/^business day$/, 'business day'), text: m[0] });
  }

  if (hasArabic(sentence)) {
    const arabic = new RegExp(AR_DURATION_RE.source, 'g');
    while ((m = arabic.exec(sentence))) {
      out.push({
        value: Number(arabicDigitsToLatin(m[1])),
        unit: AR_DURATION_UNITS[m[2]],
        text: m[0]
      });
    }
    const one = new RegExp(AR_DURATION_ONE_RE.source, 'g');
    while ((m = one.exec(sentence))) {
      out.push({ value: 1, unit: AR_DURATION_UNITS[m[1]], text: m[0] });
    }
  }
  return out;
}

// ------------------------------------------------------------- helpers -----

function loadDocument(documentId) {
  const doc = q.get('SELECT * FROM documents WHERE id = ?', documentId);
  if (!doc) return null;
  const sections = q.all('SELECT * FROM document_sections WHERE document_id = ? ORDER BY position', documentId);
  return { doc, sections: sections.filter((s) => !s.section_key.startsWith('_')) };
}

function finding(partial) {
  return {
    category: 'completeness', severity: 'medium', source: 'engine',
    detail: '', location: '', recommendation: '', evidence: null,
    ...partial
  };
}

/**
 * Where a finding is fixed: the document, the section, and what to do there.
 * Carried in the evidence so it survives storage, and read by the screens to
 * take the reader straight to the place, after which the score is recomputed.
 */
function fixAt(doc, action, extra = {}, evidence = null) {
  return { ...(evidence || {}), target: { documentId: doc.id, reference: doc.reference, action, ...extra } };
}

// ------------------------------------------------------------- checks ------

export function checkCompleteness({ doc, sections }) {
  const out = [];
  // A minimum baseline security standard is a Standard of its own shape.
  const meta = typeof doc.generation_meta === 'string' ? (() => { try { return JSON.parse(doc.generation_meta); } catch { return {}; } })() : (doc.generation_meta || {});
  const required = meta?.kind === 'mbss' ? MBSS_SECTIONS : (REQUIRED_SECTIONS[doc.doc_type] || []);
  const present = new Set(sections.map((s) => s.section_key));

  for (const key of required) {
    if (!present.has(key)) {
      out.push(finding({
        category: 'completeness', severity: 'high',
        title: `Missing required section: ${SECTION_LABEL[key] || key}`,
        detail: `A ${doc.doc_type.replace('_', ' ')} is expected to contain a "${SECTION_LABEL[key] || key}" section. It is absent from ${doc.reference}.`,
        location: `${doc.reference}`,
        recommendation: `Add a "${SECTION_LABEL[key] || key}" section before submitting this document for approval.`,
        // It goes back where the document's shape puts it: after the nearest
        // required section before it that the document still has.
        evidence: fixAt(doc, 'add_section', {
          sectionKey: key, heading: SECTION_LABEL[key] || key,
          after: [...required.slice(0, required.indexOf(key))].reverse()
            .map((k) => sections.find((x) => x.section_key === k)?.id).find(Boolean) || null
        })
      }));
    }
  }

  for (const s of sections) {
    const text = htmlToText(s.body);
    if (text.length < 40) {
      out.push(finding({
        category: 'completeness', severity: text.length === 0 ? 'high' : 'low',
        title: `Section "${s.heading}" is ${text.length === 0 ? 'empty' : 'very short'}`,
        detail: text.length === 0
          ? `The section contains no content.`
          : `The section contains only ${text.length} characters, which is unlikely to state a complete requirement.`,
        location: `${doc.reference} — ${s.heading}`,
        recommendation: 'Complete the section or remove it if it does not apply to this document.',
        evidence: fixAt(doc, 'edit_section', { sectionKey: s.section_key, heading: s.heading })
      }));
    }
  }

  if (!doc.owner_id) {
    out.push(finding({
      category: 'ownership', severity: 'high',
      title: 'Document has no assigned owner',
      detail: `${doc.reference} has no Document Owner. An unowned document cannot be maintained or approved.`,
      location: doc.reference,
      recommendation: 'Assign a Document Owner accountable for the content and its review cycle.',
      evidence: fixAt(doc, 'properties', { field: 'owner' })
    }));
  }
  if (!doc.approver_id && ['under_review', 'approved', 'published'].includes(doc.status)) {
    out.push(finding({
      category: 'ownership', severity: 'high',
      title: 'Document has no approver',
      detail: `${doc.reference} is at status "${doc.status}" but no Approver is recorded.`,
      location: doc.reference,
      recommendation: 'Record the approving authority before the document proceeds.',
      evidence: fixAt(doc, 'properties', { field: 'approver' })
    }));
  }
  if (!doc.review_date) {
    out.push(finding({
      category: 'currency', severity: 'medium',
      title: 'No review date set',
      detail: `${doc.reference} does not carry a review date, so it cannot be reported as overdue.`,
      location: doc.reference,
      recommendation: 'Set a review date, normally 12 months from the effective date.',
      evidence: fixAt(doc, 'properties', { field: 'review_date' })
    }));
  } else if (new Date(doc.review_date) < new Date() && doc.status === 'published') {
    out.push(finding({
      category: 'currency', severity: 'high',
      title: 'Document is overdue for review',
      detail: `${doc.reference} was due for review on ${doc.review_date} and remains published.`,
      location: doc.reference,
      recommendation: 'Review and reissue the document, or move it to Under Revision.',
      evidence: fixAt(doc, 'revise')
    }));
  }
  return out;
}

export function checkAmbiguity({ doc, sections }) {
  const out = [];
  for (const s of sections) {
    const text = htmlToText(s.body);
    for (const sentence of splitSentences(text)) {
      const lower = sentence.toLowerCase();
      for (const { term, suggest } of AMBIGUOUS_TERMS) {
        if (!lower.includes(term)) continue;
        // A quantified commitment in the same sentence resolves the vagueness.
        const quantified = QUANTIFIER.test(sentence);
        out.push(finding({
          category: 'ambiguity',
          severity: quantified ? 'info' : 'medium',
          title: `Unmeasurable wording: "${term}"`,
          detail: quantified
            ? `"${term}" appears alongside a quantified commitment, so the obligation is measurable. Consider removing the vague word for clarity.`
            : `The statement uses "${term}" without a measurable value, so compliance cannot be objectively assessed or audited.`,
          location: `${doc.reference} — ${s.heading}`,
          recommendation: `Replace "${term}": ${suggest}.`,
          evidence: fixAt(doc, 'edit_section', { sectionKey: s.section_key, heading: s.heading }, { statement: sentence.slice(0, 400) })
        }));
        break; // one finding per sentence is enough
      }
    }
  }
  return out;
}

/**
 * English prose inside an Arabic document: an official text quoted in English
 * under an Arabic clause, or a passage left untranslated. Terms the regulator
 * itself gives in English in brackets, control references and RACI letters
 * are part of an Arabic text and are not counted.
 */
const ENGLISH_RUN = /[A-Za-z][A-Za-z’',;: -]{40,}/g;
export function checkLanguageMix({ doc, sections }) {
  if (doc.language !== 'ar') return [];
  const out = [];
  for (const s of sections) {
    if (s.section_key.startsWith('_')) continue;
    const text = htmlToText((s.body || '').replace(/<span class="clause-source">[\s\S]*?<\/span>/g, ' '))
      .replace(/\([^()]*\)/g, ' ');
    const runs = text.match(ENGLISH_RUN) || [];
    if (!runs.length) continue;
    out.push(finding({
      category: 'consistency', severity: 'medium',
      title: `English text in an Arabic document: ${s.heading}`,
      detail: `The Arabic section contains ${runs.length} passage(s) in English, for example "${runs[0].trim().slice(0, 120)}".`,
      location: `${doc.reference} — ${s.heading}`,
      recommendation: 'Apply the platform update to this document; where the English is a regulator\'s official text, import the publisher\'s Arabic text rather than translating it.',
      evidence: fixAt(doc, 'edit_section', { sectionKey: s.section_key, heading: s.heading }, { passage: runs[0].trim().slice(0, 400) })
    }));
  }
  return out;
}

export function checkAccountability({ doc, sections }) {
  const out = [];
  const model = DOMAIN_MODELS[doc.domain_key];
  if (!model) return out;

  if (doc.doc_type === 'raci') {
    const matrix = q.get('SELECT * FROM raci_matrices WHERE document_id = ?', doc.id);
    if (matrix) out.push(...validateMatrix(matrix.id).map((f) => ({ ...f, location: `${doc.reference} — ${f.location}` })));
    return out;
  }

  // Controls in this domain must have both an accountable and responsible role.
  const controls = q.all('SELECT * FROM controls WHERE domain_key = ?', doc.domain_key);
  for (const c of controls) {
    if (!c.responsible_role || !c.accountable_role) {
      out.push(finding({
        category: 'accountability', severity: 'high',
        title: `Control ${c.control_id} has no ${!c.accountable_role ? 'accountable' : 'responsible'} role`,
        detail: `${c.control_id} (${c.name}) cannot be operated or assured without a named role.`,
        location: `Control ${c.control_id}`,
        recommendation: 'Assign the role in the Control Library and reflect it in the domain RACI matrix.'
      }));
    }
  }
  return out;
}

/** RACI integrity: exactly one Accountable, at least one Responsible. */
export function validateMatrix(matrixId) {
  const out = [];
  const activities = q.all('SELECT * FROM raci_activities WHERE matrix_id = ? ORDER BY position', matrixId);
  const cols = q.all('SELECT * FROM raci_roles WHERE matrix_id = ? ORDER BY position', matrixId);
  const assignments = q.all('SELECT * FROM raci_assignments WHERE matrix_id = ?', matrixId);
  const byActivity = new Map();
  for (const a of assignments) {
    if (!byActivity.has(a.activity_id)) byActivity.set(a.activity_id, []);
    byActivity.get(a.activity_id).push(a);
  }
  const colLabel = Object.fromEntries(cols.map((c) => [c.id, c.label]));

  for (const act of activities) {
    const rows = byActivity.get(act.id) || [];
    const accountable = rows.filter((r) => r.value === 'A');
    const responsible = rows.filter((r) => r.value === 'R');

    if (accountable.length === 0) {
      out.push(finding({
        category: 'accountability', severity: 'high',
        title: `No accountable role for "${act.activity}"`,
        detail: 'Every activity requires exactly one Accountable role. Without one, no individual answers for the outcome.',
        location: act.activity,
        recommendation: 'Assign exactly one role as Accountable (A).'
      }));
    } else if (accountable.length > 1) {
      out.push(finding({
        category: 'accountability', severity: 'high',
        title: `Multiple accountable roles for "${act.activity}"`,
        detail: `${accountable.length} roles are marked Accountable (${accountable.map((r) => colLabel[r.role_col_id]).join(', ')}). Shared accountability means no one is accountable.`,
        location: act.activity,
        recommendation: 'Retain exactly one Accountable role; change the others to Responsible or Consulted.',
        evidence: { roles: accountable.map((r) => colLabel[r.role_col_id]) }
      }));
    }

    if (responsible.length === 0) {
      out.push(finding({
        category: 'accountability', severity: 'medium',
        title: `No responsible role for "${act.activity}"`,
        detail: 'No role is assigned to perform this activity.',
        location: act.activity,
        recommendation: 'Assign at least one role as Responsible (R).'
      }));
    }
  }

  // A role column with no assignment at all is noise in the matrix.
  for (const col of cols) {
    const used = assignments.some((a) => a.role_col_id === col.id && a.value);
    if (!used) {
      out.push(finding({
        category: 'accountability', severity: 'low',
        title: `Role column "${col.label}" has no assignments`,
        detail: 'The role appears in the matrix but carries no responsibility in any activity.',
        location: col.label,
        recommendation: 'Assign the role where it participates, or remove the column.'
      }));
    }
  }
  return out;
}

export function checkAuditability({ doc }) {
  const out = [];
  const controls = q.all('SELECT * FROM controls WHERE domain_key = ?', doc.domain_key);
  for (const c of controls) {
    const evidence = q.all('SELECT * FROM evidence WHERE control_id = ?', c.id);
    if (!evidence.length) {
      out.push(finding({
        category: 'auditability', severity: 'high',
        title: `Control ${c.control_id} has no evidence requirement`,
        detail: `${c.control_id} (${c.name}) states a requirement but nothing records that it operated, so it cannot be tested or audited.`,
        location: `Control ${c.control_id}`,
        recommendation: 'Define at least one evidence artefact, its source system and its collection frequency.'
      }));
    }
    if (!c.kpi) {
      out.push(finding({
        category: 'auditability', severity: 'low',
        title: `Control ${c.control_id} has no performance indicator`,
        detail: 'Without an indicator the control cannot be reported on or trended.',
        location: `Control ${c.control_id}`,
        recommendation: 'Define a measurable indicator with a target.'
      }));
    }
  }
  return out;
}

export function checkCompliance({ doc }) {
  const out = [];
  const meta = fromJson(doc.generation_meta, {});
  const codes = meta.frameworks || [];
  if (!codes.length) return out;

  for (const code of codes) {
    const fw = q.get('SELECT * FROM frameworks WHERE code = ?', code);
    if (!fw) continue;
    // A heading with requirements beneath it is a grouping, not something a
    // control answers; its children are checked instead. Reporting it made
    // every package look short of controls it had in full.
    const reqs = q.all(
      `SELECT fr.* FROM framework_requirements fr
        WHERE fr.framework_id = ? AND fr.domain_key = ?
          AND NOT EXISTS (SELECT 1 FROM framework_requirements c WHERE c.framework_id = fr.framework_id AND c.parent_ref = fr.ref)`,
      fw.id, doc.domain_key
    );
    if (!reqs.length) continue;
    const covered = new Set(
      q.all(
        `SELECT cm.requirement_id FROM control_mappings cm
           JOIN controls c ON c.id = cm.control_id
          WHERE c.domain_key = ? AND cm.coverage IN ('covered','partial')`,
        doc.domain_key
      ).map((r) => r.requirement_id)
    );
    const uncovered = reqs.filter((r) => !covered.has(r.id));
    if (uncovered.length) {
      out.push(finding({
        category: 'compliance',
        severity: uncovered.length > reqs.length / 2 ? 'high' : 'medium',
        title: `${uncovered.length} ${fw.code} requirement${uncovered.length === 1 ? '' : 's'} in this domain have no mapped control`,
        detail: `Requirements ${uncovered.slice(0, 8).map((r) => r.ref).join(', ')}${uncovered.length > 8 ? ', …' : ''} are within the ${domainName(doc.domain_key)} domain but no organisational control is mapped to them.`,
        location: `${fw.code} — ${domainName(doc.domain_key)}`,
        recommendation: 'Map an existing control, create a control, or record the requirement as Not Applicable with a documented rationale.',
        evidence: { framework: fw.code, refs: uncovered.map((r) => r.ref) }
      }));
    }
  }
  return out;
}

/**
 * Parameters a translated domain compares across documents but has no Arabic
 * subject for, so Arabic prose about them is never attributed.
 *
 * Exported so the test suite can assert the list is empty: the engine going
 * quiet on Arabic is exactly the failure that is invisible from the outside,
 * and a passing consistency check on documents nothing was compared in would
 * read as a clean bill of health.
 */
/**
 * The design rules a GRC reviewer applies to a Policy (docs/GOVERNANCE.md):
 * the domain's own regulation is cited at control level, the scope is the
 * domain's estate, the document roles are stated once, and references are
 * kept apart by kind. A document generated before these rules is flagged so
 * that regenerating it brings it in line.
 */
export function checkPolicyDesign({ doc, sections }) {
  if (doc.doc_type !== 'policy') return [];
  const out = [];
  const model = DOMAIN_MODELS[doc.domain_key];
  if (!model) return out;
  const meta = fromJson(doc.generation_meta, {});
  const adopted = meta.frameworks || [];
  const body = (key) => htmlToText(sections.find((x) => x.section_key === key)?.body || '');
  const statements = body('statements');

  for (const code of model.principal || []) {
    if (adopted.length && !adopted.includes(code)) {
      out.push(finding({
        category: 'compliance', severity: 'medium',
        title: `The regulation written for this domain (${code}) is not cited`,
        detail: `${code} sets the controls for ${domainName(doc.domain_key)}, but it is not among the sources this Policy was generated against.`,
        location: 'Compliance',
        recommendation: 'Adopt it in the organisation profile and regenerate, or record why it does not apply.',
        evidence: fixAt(doc, 'edit_section', { sectionKey: 'compliance' }, { framework: code })
      }));
      continue;
    }
    const controlLevel = new RegExp(`${code.replace(/[-]/g, '\\-')} \\d+-\\d+-`);
    if (adopted.includes(code) && !controlLevel.test(statements)) {
      out.push(finding({
        category: 'compliance', severity: 'high',
        title: `${code} is cited only by its headings`,
        detail: `The Policy statements cite ${code} at subdomain level, so a reviewer cannot trace any statement to a ${code} control.`,
        location: 'Policy Statements',
        recommendation: 'Regenerate the Policy so that each statement cites the controls it implements; their text is quoted in the Standard.',
        evidence: fixAt(doc, 'edit_section', { sectionKey: 'statements' }, { framework: code })
      }));
    }
  }

  // An organisation-wide scope names the whole estate on purpose.
  const genMeta = typeof doc.generation_meta === 'string' ? fromJson(doc.generation_meta, {}) : (doc.generation_meta || {});
  if (model.scope?.length && genMeta?.parameterOverrides?.scopeMode !== 'organization') {
    const org = q.get('SELECT technology_env FROM org_profile WHERE id = 1');
    const estate = fromJson(org?.technology_env, []);
    const scope = body('scope');
    const stray = estate.filter((system) => system && scope.includes(system)
      && !model.scope.some((line) => line.includes(system)));
    if (stray.length) {
      out.push(finding({
        category: 'completeness', severity: 'medium',
        title: 'The scope lists systems outside this domain',
        detail: `The scope names ${stray.join(', ')}, which the ${domainName(doc.domain_key)} domain does not govern.`,
        location: 'Scope',
        recommendation: 'Limit the scope to the domain\'s estate; regenerating the Policy applies the domain\'s own scope.',
        evidence: fixAt(doc, 'edit_section', { sectionKey: 'scope' }, { systems: stray })
      }));
    }
  }

  // Policies generated before Governance was folded into Roles keep it there.
  const governance = body('governance') || body('roles');
  if (governance && !/custodian|أمين الوثيقة/i.test(governance)) {
    out.push(finding({
      category: 'accountability', severity: 'medium',
      title: 'The document roles are not stated as owner, custodian and approver',
      detail: 'Governance names the owner and the maintainer differently from document control, so a reader cannot tell who owns, who maintains and who approves the Policy.',
      location: 'Governance',
      recommendation: 'State the Policy owner, the document custodian and the approver, named the same way as in document control.',
      evidence: fixAt(doc, 'edit_section', { sectionKey: body('governance') ? 'governance' : 'roles' })
    }));
  }

  // The sources' types are in the Compliance table; only a Policy that
  // lists them in its references needs them grouped there.
  const references = body('references');
  const typed = /Regulatory requirement|متطلب تنظيمي/.test(body('compliance'));
  if (references && !typed && !/Implementation guides|International standards|الأدلة الإرشادية|المعايير والأطر الدولية|Regulatory requirements:|المتطلبات التنظيمية:/.test(references)) {
    out.push(finding({
      category: 'completeness', severity: 'low',
      title: 'References mix regulation, guidance and international standards',
      detail: 'The authoritative sources are listed together, so a regulatory requirement cannot be told apart from guidance on applying it or from a voluntary standard.',
      location: 'References',
      recommendation: 'List regulatory requirements, implementation guides and international standards separately.',
      evidence: fixAt(doc, 'edit_section', { sectionKey: 'references' })
    }));
  }
  return out;
}

/** The body rows of the first table in an HTML section, as text cells. */
function tableRows(html) {
  const body = (html || '').split(/<tbody[^>]*>/)[1] || '';
  return [...body.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)]
    .map((row) => [...row[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/g)].map((c) => htmlToText(c[1]).trim()));
}

const MEASURE = /\b\d+\s*(days?|hours?|minutes?|months?|years?|%|characters)\b|[\d٠-٩]+\s*(يوماً|يوم|أيام|ساعة|ساعات|دقيقة|دقائق|شهراً|شهر|أشهر|سنة|سنوات|٪|%|حرفاً)/i;

/**
 * The same reviewer's rules for a Standard and a Procedure: a Policy states
 * no measurable value (that is the Standard's), every Standard clause has an
 * accountable role and every indicator a target, and every Procedure step
 * has someone responsible, an input and an output, every KPI a target and
 * every record a retention period.
 */
export function checkTierDesign({ doc, sections }) {
  const out = [];
  const section = (key) => sections.find((x) => x.section_key === key);
  const text = (key) => htmlToText(section(key)?.body || '');
  const add = (sectionKey, partial) => out.push(finding({ ...partial, evidence: fixAt(doc, 'edit_section', { sectionKey }) }));

  if (doc.doc_type === 'policy') {
    const statements = (section('statements')?.body || '').replace(/<li class="subclause[^"]*">[\s\S]*?<\/li>/g, '');
    const hit = htmlToText(statements).match(MEASURE);
    if (hit) {
      add('statements', {
        category: 'ambiguity', severity: 'low',
        title: 'The Policy states a measurable value',
        detail: `The Policy statements contain "${hit[0]}". Values, frequencies and deadlines belong in the Standard, so the Policy does not need reissuing when one changes.`,
        location: 'Policy Statements',
        recommendation: 'Move the value to the Standard and refer to it from the Policy.'
      });
    }
  }

  if (doc.doc_type === 'standard') {
    const unassigned = (text('mandatory').match(/Not yet assigned|غير مُسنَد بعد|لم يُسنَد بعد/g) || []).length;
    if (unassigned) {
      add('mandatory', {
        category: 'accountability', severity: 'medium',
        title: `${unassigned} Standard clause(s) have no accountable role`,
        detail: 'Each measurable requirement needs a role that answers for it, or it cannot be tested against anyone.',
        location: 'Mandatory Requirements',
        recommendation: 'Assign an accountable role to each clause.'
      });
    }
    const noTarget = tableRows(section('monitoring')?.body).filter((r) => r.length > 1 && !/target|المستهدف|\d|[٠-٩]/i.test(r[1]));
    if (noTarget.length) {
      add('monitoring', {
        category: 'auditability', severity: 'medium',
        title: `${noTarget.length} indicator(s) have no target`,
        detail: `Indicators without a target cannot show whether the requirement is met: ${noTarget.map((r) => r[0]).slice(0, 5).join('; ')}.`,
        location: 'Monitoring',
        recommendation: 'State a measurable target for each indicator.'
      });
    }
  }

  if (doc.doc_type === 'procedure') {
    const steps = tableRows(section('steps')?.body).filter((r) => r.length >= 4);
    const incomplete = steps.filter((r) => r.some((cell) => !cell || cell === '—'));
    if (incomplete.length) {
      add('steps', {
        category: 'accountability', severity: 'medium',
        title: `${incomplete.length} procedure step(s) lack a responsible role, an input or an output`,
        detail: 'Each step needs who performs it, what it starts from and what it produces, or it cannot be followed or evidenced.',
        location: 'Detailed Steps',
        recommendation: 'Complete the responsible role, the input and the output of each step.'
      });
    }
    const kpis = tableRows(section('kpis')?.body).filter((r) => r.length > 1 && !r[1]);
    if (kpis.length) {
      add('kpis', {
        category: 'auditability', severity: 'medium',
        title: `${kpis.length} KPI(s) have no target`,
        detail: 'A KPI without a target cannot show whether the procedure performs as intended.',
        location: 'Key Performance Indicators',
        recommendation: 'State a target for each KPI.'
      });
    }
    // A KPI is measurable only with how it is calculated, from what, how
    // often and by whom, beside its target.
    const kpiBodyHtml = section('kpis')?.body || '';
    const kpiHead = (kpiBodyHtml.match(/<thead>[\s\S]*?<\/thead>/) || [''])[0];
    const kpiRows = tableRows(kpiBodyHtml);
    const detailed = (kpiHead.match(/<th/g) || []).length >= 6;
    const partial = detailed ? kpiRows.filter((r) => r.length >= 6 && r.slice(1, 5).some((c) => !c || c === '—')) : [];
    if (kpiRows.length && (!detailed || partial.length)) {
      add('kpis', {
        category: 'auditability', severity: 'medium',
        title: `${detailed ? partial.length : kpiRows.length} KPI(s) lack a calculation method, source, frequency or owner`,
        detail: 'A KPI is measurable only when it states how it is calculated, from which source, how often and who owns it, beside its target.',
        location: 'Key Performance Indicators',
        recommendation: 'State the calculation method, data source, frequency and owner of each KPI.'
      });
    }
    // A procedure with no decision point has no gate that can stop it.
    if (steps.length && !/Decision:|قرار:/.test(htmlToText(section('steps')?.body || ''))) {
      add('steps', {
        category: 'accountability', severity: 'low',
        title: 'The procedure defines no approval gate',
        detail: 'No step records a decision that prevents the process from continuing, so nothing stops a step being carried out without the approval it needs.',
        location: 'Detailed Steps',
        recommendation: 'Add a decision to the step that must be approved before the process continues, with what happens if it is not.'
      });
    }
    // Who may decide, and what an AI Agent may and may not do.
    if (!section('ai_agents')) {
      add('steps', {
        category: 'accountability', severity: 'low',
        title: 'The procedure does not set the boundaries of AI Agent support',
        detail: 'Without them, nothing states which decisions are reserved for people, or how an AI Agent\'s actions are logged and limited.',
        location: 'Procedure',
        recommendation: 'Add a section stating what an authorised AI Agent may do, the decisions it may not make, and how its actions are logged.'
      });
    }
    const records = (section('records')?.body || '').match(/<li>([\s\S]*?)<\/li>/g) || [];
    const unretained = records.map((li) => htmlToText(li)).filter((r) => !/retain|kept|life of|until|years?|months?|يُحتفظ|طوال|سنة|سنوات|أشهر/i.test(r));
    if (unretained.length) {
      add('records', {
        category: 'auditability', severity: 'low',
        title: `${unretained.length} record(s) have no retention period`,
        detail: `Records relied on as evidence need a retention period: ${unretained.slice(0, 4).join('; ')}.`,
        location: 'Records and Evidence',
        recommendation: 'State how long each record is retained.'
      });
    }
  }
  return out;
}

export function arabicTopicGaps(domainKey) {
  const model = DOMAIN_MODELS[domainKey];
  if (!model) return [];
  const gaps = [];
  for (const [paramName, rawValue] of Object.entries(model.parameters)) {
    if (topicWords(paramName).length < 2) continue;
    const value = String(rawValue);
    if (!frequenciesIn(value).length && !durationsIn(value).length) continue;
    if (!arabicTopicsFor(paramName)) gaps.push(paramName);
  }
  return gaps;
}

// -------------------------------------------------- cross-document check ---

/**
 * Detect commitments that disagree between documents in the same domain.
 *
 * For each canonical parameter the generator agreed (for example
 * `accessReviewFrequency: quarterly`), find the sentences across every
 * document in the domain that talk about that topic, extract the frequency
 * or duration each states, and report any that disagree.
 */
export function checkConsistency(domainKey) {
  const out = [];
  const model = DOMAIN_MODELS[domainKey];
  if (!model) return out;

  const docs = q.all(
    "SELECT * FROM documents WHERE domain_key = ? AND status != 'retired'", domainKey
  );
  if (docs.length < 2) return out;

  // Prefer the parameter set actually agreed at generation time.
  let params = { ...model.parameters };
  for (const d of docs) {
    const meta = fromJson(d.generation_meta, {});
    if (meta.parameters) { params = { ...params, ...meta.parameters }; break; }
  }

  const corpus = docs.map((d) => ({
    doc: d,
    sections: q.all('SELECT * FROM document_sections WHERE document_id = ? ORDER BY position', d.id)
      .filter((s) => !s.section_key.startsWith('_'))
  }));

  for (const [paramName, rawValue] of Object.entries(model.parameters)) {
    const value = resolveText(String(params[paramName] ?? rawValue), params);
    const words = topicWords(paramName);
    // A single-word topic cannot be matched precisely enough to assert a
    // conflict, so those parameters are not compared across documents.
    if (words.length < 2) continue;
    // The Arabic subject is written out rather than derived; without one an
    // Arabic sentence cannot be attributed to this parameter at all.
    const arabicTerms = arabicTopicsFor(paramName);

    const expectedFreq = frequenciesIn(value);
    const expectedDur = durationsIn(value);
    if (!expectedFreq.length && !expectedDur.length) continue;

    const observations = [];
    for (const { doc, sections } of corpus) {
      for (const s of sections) {
        const text = htmlToText(s.body);
        for (const sentence of splitSentences(text)) {
          // Every topic word must appear. Requiring only some of them lets
          // "service account review" match a sentence about "accountable"
          // reviewers, and lets the privileged-access parameter match any
          // sentence about access review. Arabic is matched the same way
          // against its own written-out subject; a parameter with none is not
          // compared against Arabic prose rather than compared wrongly.
          const arabic = hasArabic(sentence);
          if (arabic && !arabicTerms) continue;
          if (arabic
            ? !mentionsArabic(sentence, arabicTerms)
            : !words.every((w) => mentions(sentence, w))) continue;

          const freqs = frequenciesIn(sentence);
          const durs = durationsIn(sentence);
          if (!freqs.length && !durs.length) continue;
          observations.push({ doc, section: s, sentence: sentence.slice(0, 400), freqs, durs });
        }
      }
    }

    if (observations.length < 2) continue;

    // Frequency disagreement across documents.
    if (expectedFreq.length) {
      const withFreq = observations.filter((o) => o.freqs.length);
      const distinct = new Set(withFreq.flatMap((o) => o.freqs));
      const conflicting = withFreq.filter((o) => !o.freqs.some((f) => expectedFreq.includes(f)));
      if (distinct.size > 1 && conflicting.length) {
        const agreeing = withFreq.filter((o) => o.freqs.some((f) => expectedFreq.includes(f)));
        for (const bad of conflicting) {
          const good = agreeing.find((a) => a.doc.id !== bad.doc.id) || agreeing[0];
          out.push(finding({
            category: 'consistency', severity: 'high',
            title: `Governance inconsistency: ${humanParam(paramName)}`,
            detail: `${bad.doc.reference} states "${bad.freqs.join(', ')}" where the agreed organisational value is "${expectedFreq.join(', ')}"${good ? ` and ${good.doc.reference} states it correctly` : ''}. Documents in the same domain must state the same commitment.`,
            location: `${bad.doc.reference} — ${bad.section.heading}`,
            recommendation: `Reconcile to the value recorded in the Standard (${value}), or change the Standard and propagate the change to every document in this domain.`,
            evidence: fixAt(bad.doc, 'edit_section', { sectionKey: bad.section.section_key, heading: bad.section.heading }, {
              parameter: paramName,
              agreedValue: value,
              conflicting: { document: bad.doc.reference, section: bad.section.heading, statement: bad.sentence },
              agreeing: good ? { document: good.doc.reference, section: good.section.heading, statement: good.sentence } : null
            })
          }));
        }
      }
    }

    // Duration disagreement across documents (e.g. 4 hours vs 24 hours).
    if (expectedDur.length) {
      const expected = expectedDur[0];
      const withDur = observations.filter((o) => o.durs.length);
      for (const obs of withDur) {
        const match = obs.durs.some((d) => d.unit === expected.unit && d.value === expected.value);
        if (match) continue;
        const sameUnit = obs.durs.filter((d) => d.unit === expected.unit);
        if (!sameUnit.length) continue;
        out.push(finding({
          category: 'consistency', severity: 'high',
          title: `Governance inconsistency: ${humanParam(paramName)}`,
          detail: `${obs.doc.reference} states "${sameUnit.map((d) => d.text).join(', ')}" where the agreed organisational value is "${expected.text}".`,
          location: `${obs.doc.reference} — ${obs.section.heading}`,
          recommendation: `Reconcile to the value recorded in the Standard (${value}).`,
          evidence: fixAt(obs.doc, 'edit_section', { sectionKey: obs.section.section_key, heading: obs.section.heading }, {
            parameter: paramName,
            agreedValue: value,
            conflicting: { document: obs.doc.reference, section: obs.section.heading, statement: obs.sentence }
          })
        }));
      }
    }
  }

  // A domain with a Policy but no Standard or Procedure is an incomplete chain.
  const types = new Set(docs.map((d) => d.doc_type));
  if (types.has('policy')) {
    for (const missing of ['standard', 'procedure']) {
      if (!types.has(missing)) {
        out.push(finding({
          category: 'completeness', severity: 'medium',
          title: `${domainName(domainKey)} has a Policy but no ${missing === 'standard' ? 'Standard' : 'Procedure'}`,
          detail: `The governance hierarchy expects Policy → Standard → Procedure. The ${missing} tier is missing, so the policy position is not translated into ${missing === 'standard' ? 'measurable requirements' : 'operational steps'}.`,
          location: domainName(domainKey),
          recommendation: `Generate the ${domainName(domainKey)} ${missing === 'standard' ? 'Standard' : 'Procedure'} from the domain requirement model.`
        }));
      }
    }
  }

  return dedupe(out);
}

function humanParam(name) {
  return name.replace(/([A-Z])/g, ' $1').toLowerCase().trim();
}

function dedupe(findings) {
  const seen = new Set();
  return findings.filter((f) => {
    const key = `${f.category}|${f.title}|${f.location}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// ------------------------------------------------------------ entrypoint ---

/** Full review of one document plus the domain consistency picture. */
export function reviewDocument(documentId) {
  const loaded = loadDocument(documentId);
  if (!loaded) throw Object.assign(new Error('Document not found'), { status: 404 });

  const findings = dedupe([
    ...checkCompleteness(loaded),
    ...checkAmbiguity(loaded),
    ...checkAccountability(loaded),
    ...checkAuditability(loaded),
    ...checkCompliance(loaded),
    ...checkPolicyDesign(loaded),
    ...checkTierDesign(loaded),
    ...checkLanguageMix(loaded),
    ...checkConsistency(loaded.doc.domain_key)
  ]);

  return {
    document: loaded.doc,
    findings,
    score: scoreOf(findings),
    scorecard: scorecard(findings, { documents: 1 })
  };
}

/** Domain-wide review across every document in the domain. */
export function reviewDomain(domainKey) {
  const docs = q.all("SELECT * FROM documents WHERE domain_key = ? AND status != 'retired'", domainKey);
  let findings = [...checkConsistency(domainKey)];
  for (const d of docs) {
    const loaded = loadDocument(d.id);
    findings.push(
      ...checkCompleteness(loaded),
      ...checkAmbiguity(loaded),
      ...checkAccountability(loaded),
      ...checkPolicyDesign(loaded),
      ...checkTierDesign(loaded)
    );
  }
  if (docs.length) {
    findings.push(...checkAuditability({ doc: docs[0] }), ...checkCompliance({ doc: docs[0] }));
  }
  findings = dedupe(findings);
  return {
    domainKey,
    documents: docs.length,
    findings,
    score: scoreOf(findings),
    scorecard: scorecard(findings, { documents: docs.length })
  };
}

const SEVERITY_WEIGHT = { critical: 25, high: 12, medium: 5, low: 2, info: 0 };

/** 0–100 readiness score. Deterministic, so it can be trended. */
export function scoreOf(findings) {
  const penalty = findings.reduce((acc, f) => acc + (SEVERITY_WEIGHT[f.severity] || 0), 0);
  const score = Math.max(0, 100 - penalty);
  const byCategory = {};
  for (const f of findings) byCategory[f.category] = (byCategory[f.category] || 0) + 1;
  const bySeverity = {};
  for (const f of findings) bySeverity[f.severity] = (bySeverity[f.severity] || 0) + 1;
  return { score, penalty, byCategory, bySeverity, total: findings.length };
}
