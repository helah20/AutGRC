/**
 * Arabic for the sentences the review engine writes into findings, and the
 * corrective actions raised from them.
 *
 * Findings are stored as the English the engine wrote. Each pattern here
 * matches one of those sentences exactly and renders the same statement in
 * Arabic; the names inside it (a section heading, a control, an activity, a
 * domain) go back through the localiser, so a name a person changed stays as
 * they wrote it. A sentence no pattern matches is shown in English, which is
 * what a person typed into a finding of their own.
 */

import { AR_PARAMETER_LABELS } from '../knowledge/ar/ar-common.js';

const STATUS_AR = {
  draft: 'مسودة', under_review: 'قيد المراجعة', approved: 'معتمدة',
  published: 'منشورة', under_revision: 'قيد التحديث', retired: 'ملغاة'
};

/** review.js turns a parameter name into words; this maps those words back to its Arabic label. */
const PARAMETER_AR = Object.fromEntries(Object.entries(AR_PARAMETER_LABELS)
  .map(([name, label]) => [name.replace(/([A-Z])/g, ' $1').toLowerCase().trim(), label]));

const SUGGEST_AR = {
  'state the interval, for example "at least quarterly"': 'حدّد الدورية، مثل «ربع سنوي على الأقل»',
  'state the interval, for example "at least annually"': 'حدّد الدورية، مثل «سنوياً على الأقل»',
  'state the interval': 'حدّد الدورية',
  'state the trigger condition that creates the need': 'حدّد الحالة التي تنشأ عندها الحاجة',
  'state who determines the requirement and against what criteria': 'حدّد من يقرر الحاجة وبأي معايير',
  'state the criteria that make it appropriate': 'حدّد المعايير التي تجعله مناسباً',
  'state the standard to be met': 'حدّد المستوى المطلوب بلوغه',
  'state the conditions under which it applies': 'حدّد الحالات التي ينطبق فيها',
  'state the constraint and the fallback when it is not possible': 'حدّد القيد والبديل حين يتعذّر',
  'state the feasibility criteria': 'حدّد معايير الإمكان',
  'state the deadline in hours or days': 'حدّد المهلة بالساعات أو الأيام',
  'state the measurable threshold': 'حدّد حداً قابلاً للقياس',
  'state the objective criteria': 'حدّد معايير موضوعية',
  'state the committed outcome or remove the obligation': 'حدّد النتيجة الملتزم بها أو احذف الالتزام',
  'state the length and composition requirement': 'حدّد متطلب الطول والتركيب',
  'state the deadline': 'حدّد المهلة',
  'state whether the action is mandatory or advisory': 'حدّد هل الإجراء إلزامي أم استرشادي',
  'state whether the action is mandatory or permitted': 'حدّد هل الإجراء إلزامي أم جائز',
  'state the threshold that makes it significant': 'حدّد الحد الذي يجعله جوهرياً'
};

const TIER_AR = { Standard: 'معيار', Procedure: 'إجراء', standard: 'المعيار', procedure: 'الإجراء' };

/**
 * [pattern, render(match, t)] pairs. `t` translates a name through the
 * localiser and returns it unchanged when it is not knowledge-base text.
 */
const RISK_STATUS_AR = { identified: 'مُحدَّد', assessed: 'مُقيَّم', treated: 'مُعالَج', accepted: 'مقبول', closed: 'مُغلق' };
const ar = (n) => String(n).replace(/[0-9]/g, (d) => '٠١٢٣٤٥٦٧٨٩'[d]);

/** What a deadline is for, in Arabic: "review of risk RSK-IAM-004 — …". */
function deadlineWhat(text, t) {
  const m = text.match(/^(corrective action|review of risk|treatment of risk|acceptance of risk|assessment of control|collection of evidence) (\S+) — (.+)$/);
  if (!m) return text;
  const kind = {
    'corrective action': 'الإجراء التصحيحي', 'review of risk': 'مراجعة الخطر', 'treatment of risk': 'معالجة الخطر',
    'acceptance of risk': 'قبول الخطر', 'assessment of control': 'تقييم الضابط', 'collection of evidence': 'جمع الدليل'
  }[m[1]];
  return `${kind} ${m[2]} — ${t(m[3])}`;
}

export const FINDING_PATTERNS = [
  // ---- deadlines and risk status (services/notify.js, routes/risks.js) ----
  [/^Due in (\d+) day\(s\): (.+)$/, (m, t) => `يستحق خلال ${ar(m[1])} يوم: ${deadlineWhat(m[2], t)}`],
  [/^Overdue: (.+)$/, (m, t) => `متأخر: ${deadlineWhat(m[1], t)}`],
  [/^Escalated, (\d+) day\(s\) overdue: (.+)$/, (m, t) => `مُصعَّد، متأخر ${ar(m[1])} يوم: ${deadlineWhat(m[2], t)}`],
  [/^The deadline is (\S+)\.$/, (m) => `الموعد النهائي ${m[1]}.`],
  [/^The deadline was (\S+)\.$/, (m) => `كان الموعد النهائي ${m[1]}.`],
  [/^The deadline was (\S+)\. It is escalated to you because it is (\d+) day\(s\) overdue\.$/,
    (m) => `كان الموعد النهائي ${m[1]}. صُعِّد إليك لأنه متأخر ${ar(m[2])} يوم.`],
  [/^Risk (\S+) is now (\w+)$/, (m) => `أصبح الخطر ${m[1]} ${RISK_STATUS_AR[m[2]] || m[2]}`],
  [/^(.+) moved from (\w+) to (\w+)\.$/, (m, t) => `${t(m[1])}: انتقل من ${RISK_STATUS_AR[m[2]] || m[2]} إلى ${RISK_STATUS_AR[m[3]] || m[3]}.`],
  // ---- the analysis of an uploaded document (services/import.js) ----
  [/^Requirement not addressed: (.+)$/, (m, t) => `متطلب غير مُعالَج: ${t(m[1])}`],
  // ---- the built-in reviewer (services/ai.js) ----
  [/^The (.+) requirement model includes "(.+)", which does not appear to be addressed in this document\. Leaving it out creates a gap against (.+)\.$/,
    (m, t) => `يتضمن نموذج متطلبات ${t(m[1])} المتطلب «${t(m[2])}»، ولا يبدو أن هذه الوثيقة تعالجه. وإغفاله يترك فجوة مقابل ${m[3] === 'the domain model' ? 'نموذج المجال' : m[3].split(', ').join('، ')}.`],
  [/^Add a statement covering: (.+)\.$/, (m, t) => `أضف بنداً يغطي: ${t(m[1])}.`],
  [/^The built-in reviewer identified (\d+) requirements? from the domain model that this document does not appear to address\.$/,
    (m) => `حدّد المراجع المدمج ${ar(m[1])} من متطلبات نموذج المجال لا يبدو أن هذه الوثيقة تعالجها.`],
  [/^The built-in reviewer found no unaddressed requirements from the domain model in this document\.$/,
    () => 'لم يجد المراجع المدمج في هذه الوثيقة أي متطلب من نموذج المجال دون معالجة.'],
  [/^The uploaded document does not appear to address "(.+)", which the (.+) requirement model treats as mandatory\. This leaves a gap against (.+)\.$/,
    (m, t) => `لا يبدو أن الوثيقة المرفوعة تعالج «${t(m[1])}»، وهو متطلب إلزامي في نموذج متطلبات ${t(m[2])}. ويترك ذلك فجوة مقابل ${m[3].split(', ').join('، ')}.`],
  [/^Add a statement covering "(.+)", or record why it does not apply\.$/,
    (m, t) => `أضف بنداً يغطي «${t(m[1])}»، أو سجّل سبب عدم انطباقه.`],
  [/^Conflicting commitment: (.+)$/, (m) => `التزام متعارض: ${m[1]}`],
  [/^The uploaded document states "(.+)" where the organisational Standard for this domain records "(.+)"\.$/,
    (m, t) => `تنص الوثيقة المرفوعة على «${m[1]}» بينما يسجّل معيار المنشأة لهذا المجال «${t(m[2])}».`],
  [/^Reconcile the uploaded document to "(.+)", or change the Standard and propagate the change to every document in the domain\.$/,
    (m, t) => `وفّق الوثيقة المرفوعة مع «${t(m[1])}»، أو غيّر المعيار وعمّم التغيير على كل وثائق المجال.`],
  [/^(\d+) requirements? already exists? in the control library$/, (m) => `${m[1]} من المتطلبات موجودة مسبقاً في مكتبة الضوابط`],
  [/^The uploaded document restates subject matter already covered by (.+)\.$/,
    (m) => `تعيد الوثيقة المرفوعة تناول موضوعات تغطيها مسبقاً الضوابط ${m[1].split(', ').join('، ')}.`],
  [/^(\d+) unmeasurable statements?$/, (m) => `${m[1]} من العبارات غير قابلة للقياس`],
  [/^The document contains obligations expressed without a measurable value \(for example "(.+)"\), which cannot be objectively audited\.$/,
    (m) => `تتضمن الوثيقة التزامات بلا قيمة قابلة للقياس (مثل «${m[1]}»)، فلا يمكن تدقيقها موضوعياً.`],
  [/^The most recent year referenced is (\d{4}), suggesting the document has not been reviewed for at least (\d+) years\.$/,
    (m) => `أحدث سنة مذكورة في الوثيقة ${m[1]}، ما يشير إلى أنها لم تُراجَع منذ ${m[2]} سنوات على الأقل.`],

  [/^Finding: (.+)$/, (m, t) => `ملاحظة: ${t(m[1])}`],
  [/^Resolve: (.+)$/, (m, t) => `معالجة: ${t(m[1])}`],
  [/^Addressed by (.+) with documented policy, standard and procedure\.$/,
    (m) => `يعالجه ${m[1].split(', ').join('، ')} بسياسة ومعيار وإجراء موثّقة.`],

  [/^Missing required section: (.+)$/, (m, t) => `قسم مطلوب غير موجود: ${t(m[1])}`],
  [/^A .+ is expected to contain a "(.+)" section\. It is absent from (\S+)\.$/,
    (m, t) => `يُتوقَّع أن تتضمن الوثيقة قسم «${t(m[1])}»، وهو غير موجود في ${m[2]}.`],
  [/^Add a "(.+)" section before submitting this document for approval\.$/,
    (m, t) => `أضف قسم «${t(m[1])}» قبل تقديم الوثيقة للاعتماد.`],
  [/^Section "(.+)" is empty$/, (m, t) => `القسم «${t(m[1])}» فارغ`],
  [/^Section "(.+)" is very short$/, (m, t) => `القسم «${t(m[1])}» قصير جداً`],
  [/^The section contains no content\.$/, () => 'لا يحتوي القسم على أي محتوى.'],
  [/^The section contains only (\d+) characters, which is unlikely to state a complete requirement\.$/,
    (m) => `يحتوي القسم على ${m[1]} حرفاً فقط، ولا يكفي ذلك غالباً لبيان متطلب كامل.`],
  [/^Complete the section or remove it if it does not apply to this document\.$/,
    () => 'أكمل القسم، أو احذفه إن لم ينطبق على هذه الوثيقة.'],

  [/^Document has no assigned owner$/, () => 'لا مالك للوثيقة'],
  [/^(\S+) has no Document Owner\. An unowned document cannot be maintained or approved\.$/,
    (m) => `لا مالك للوثيقة ${m[1]}. والوثيقة التي لا مالك لها لا يمكن صيانتها ولا اعتمادها.`],
  [/^Assign a Document Owner accountable for the content and its review cycle\.$/,
    () => 'عيّن مالكاً للوثيقة مسؤولاً عن محتواها ودورة مراجعتها.'],
  [/^Document has no approver$/, () => 'لا معتمِد للوثيقة'],
  [/^(\S+) is at status "(\w+)" but no Approver is recorded\.$/,
    (m) => `الوثيقة ${m[1]} في حالة «${STATUS_AR[m[2]] || m[2]}» ولم يُسجَّل لها معتمِد.`],
  [/^Record the approving authority before the document proceeds\.$/,
    () => 'سجّل جهة الاعتماد قبل أن تمضي الوثيقة.'],
  [/^No review date set$/, () => 'لم يُحدَّد تاريخ مراجعة'],
  [/^(\S+) does not carry a review date, so it cannot be reported as overdue\.$/,
    (m) => `لا تحمل الوثيقة ${m[1]} تاريخ مراجعة، فلا يمكن الإبلاغ عن تأخرها.`],
  [/^Set a review date, normally 12 months from the effective date\.$/,
    () => 'حدّد تاريخ مراجعة، وعادةً يكون بعد 12 شهراً من تاريخ السريان.'],
  [/^Document is overdue for review$/, () => 'تأخرت مراجعة الوثيقة'],
  [/^(\S+) was due for review on (\S+) and remains published\.$/,
    (m) => `كان موعد مراجعة الوثيقة ${m[1]} في ${m[2]}، وما زالت منشورة.`],
  [/^Review and reissue the document, or move it to Under Revision\.$/,
    () => 'راجِع الوثيقة وأعد إصدارها، أو انقلها إلى حالة «قيد التحديث».'],

  [/^English text in an Arabic document: (.+)$/, (m, t) => `نص إنجليزي في وثيقة عربية: ${t(m[1])}`],
  [/^The Arabic section contains (\d+) passage\(s\) in English, for example "([\s\S]+)"\.$/,
    (m) => `يحتوي القسم العربي على ${ar(m[1])} من المقاطع بالإنجليزية، ومنها: «${m[2]}».`],
  [/^Apply the platform update to this document; where the English is a regulator's official text, import the publisher's Arabic text rather than translating it\.$/,
    () => 'طبّق تحديث المنصة على هذه الوثيقة؛ وإن كان النص الإنجليزي نصاً رسمياً لجهة تنظيمية فاستورد نصها العربي الرسمي بدل ترجمته.'],
  [/^Unmeasurable wording: "(.+)"$/, (m) => `صياغة غير قابلة للقياس: «${m[1]}»`],
  [/^"(.+)" appears alongside a quantified commitment, so the obligation is measurable\. Consider removing the vague word for clarity\.$/,
    (m) => `ترد «${m[1]}» مع التزام محدد بقيمة، فالالتزام قابل للقياس. ويُستحسن حذف الكلمة المبهمة للوضوح.`],
  [/^The statement uses "(.+)" without a measurable value, so compliance cannot be objectively assessed or audited\.$/,
    (m) => `يستخدم البند «${m[1]}» دون قيمة قابلة للقياس، فلا يمكن تقييم الالتزام به أو تدقيقه بموضوعية.`],
  [/^Replace "(.+)": (.+)\.$/, (m) => `استبدل «${m[1]}»: ${SUGGEST_AR[m[2]] || m[2]}.`],

  [/^Control (\S+) has no accountable role$/, (m) => `لا دور مساءل للضابط ${m[1]}`],
  [/^Control (\S+) has no responsible role$/, (m) => `لا دور منفّذ للضابط ${m[1]}`],
  [/^(\S+) \((.+)\) cannot be operated or assured without a named role\.$/,
    (m, t) => `لا يمكن تشغيل الضابط ${m[1]} (${t(m[2])}) ولا التحقق منه دون دور محدد.`],
  [/^Assign the role in the Control Library and reflect it in the domain RACI matrix\.$/,
    () => 'عيّن الدور في مكتبة الضوابط، وأظهره في مصفوفة RACI للمجال.'],
  [/^No accountable role for "(.+)"$/, (m, t) => `لا دور مساءل عن «${t(m[1])}»`],
  [/^Every activity requires exactly one Accountable role\. Without one, no individual answers for the outcome\.$/,
    () => 'يحتاج كل نشاط إلى دور مساءل واحد فقط، ومن دونه لا يُسأل أحد عن النتيجة.'],
  [/^Assign exactly one role as Accountable \(A\)\.$/, () => 'عيّن دوراً واحداً فقط مساءلاً (A).'],
  [/^Multiple accountable roles for "(.+)"$/, (m, t) => `أكثر من دور مساءل عن «${t(m[1])}»`],
  [/^(\d+) roles are marked Accountable \((.+)\)\. Shared accountability means no one is accountable\.$/,
    (m, t) => `${m[1]} أدوار محددة مساءلة (${m[2].split(', ').map(t).join('، ')}). والمساءلة المشتركة تعني ألا يُساءل أحد.`],
  [/^Retain exactly one Accountable role; change the others to Responsible or Consulted\.$/,
    () => 'أبقِ دوراً مساءلاً واحداً، وغيّر الأدوار الأخرى إلى منفّذ أو مستشار.'],
  [/^No responsible role for "(.+)"$/, (m, t) => `لا دور منفّذ لنشاط «${t(m[1])}»`],
  [/^No role is assigned to perform this activity\.$/, () => 'لم يُسنَد أي دور لأداء هذا النشاط.'],
  [/^Assign at least one role as Responsible \(R\)\.$/, () => 'عيّن دوراً واحداً على الأقل منفّذاً (R).'],
  [/^Role column "(.+)" has no assignments$/, (m, t) => `عمود الدور «${t(m[1])}» بلا إسناد`],
  [/^The role appears in the matrix but carries no responsibility in any activity\.$/,
    () => 'يظهر الدور في المصفوفة دون أي مسؤولية في أي نشاط.'],
  [/^Assign the role where it participates, or remove the column\.$/, () => 'أسند الدور حيث يشارك، أو احذف العمود.'],

  [/^Control (\S+) has no evidence requirement$/, (m) => `لا دليل مطلوب للضابط ${m[1]}`],
  [/^(\S+) \((.+)\) states a requirement but nothing records that it operated, so it cannot be tested or audited\.$/,
    (m, t) => `يحدد الضابط ${m[1]} (${t(m[2])}) متطلباً، لكن لا شيء يسجّل أنه عمل، فلا يمكن اختباره ولا تدقيقه.`],
  [/^Define at least one evidence artefact, its source system and its collection frequency\.$/,
    () => 'حدّد دليلاً واحداً على الأقل، ونظامه المصدر، ودورية جمعه.'],
  [/^Control (\S+) has no performance indicator$/, (m) => `لا مؤشر أداء للضابط ${m[1]}`],
  [/^Without an indicator the control cannot be reported on or trended\.$/,
    () => 'دون مؤشر لا يمكن الإبلاغ عن الضابط ولا تتبّع اتجاهه.'],
  [/^Define a measurable indicator with a target\.$/, () => 'حدّد مؤشراً قابلاً للقياس له قيمة مستهدفة.'],

  [/^The Policy states a measurable value$/, () => 'السياسة تذكر قيمة قابلة للقياس'],
  [/^The Policy statements contain "(.+)"\. Values, frequencies and deadlines belong in the Standard, so the Policy does not need reissuing when one changes\.$/,
    (m) => `تتضمن بنود السياسة «${m[1]}». ومكان القيم والدوريات والمهل هو المعيار، حتى لا تحتاج السياسة إلى إعادة إصدار عند تغيّر أحدها.`],
  [/^Move the value to the Standard and refer to it from the Policy\.$/, () => 'انقل القيمة إلى المعيار وأحِل إليه من السياسة.'],
  [/^(\d+) Standard clause\(s\) have no accountable role$/, (m) => `${m[1]} من بنود المعيار بلا دور مساءل`],
  [/^Each measurable requirement needs a role that answers for it, or it cannot be tested against anyone\.$/, () => 'يحتاج كل متطلب قابل للقياس إلى دور يُساءل عنه، وإلا تعذّر اختباره على أحد.'],
  [/^Assign an accountable role to each clause\.$/, () => 'أسند دوراً مساءلاً لكل بند.'],
  [/^(\d+) indicator\(s\) have no target$/, (m) => `${m[1]} من المؤشرات بلا قيمة مستهدفة`],
  [/^Indicators without a target cannot show whether the requirement is met: (.+)\.$/, (m, t) => `المؤشر بلا قيمة مستهدفة لا يبيّن إن كان المتطلب مستوفى: ${t(m[1])}.`],
  [/^State a measurable target for each indicator\.$/, () => 'حدّد قيمة مستهدفة قابلة للقياس لكل مؤشر.'],
  [/^(\d+) procedure step\(s\) lack a responsible role, an input or an output$/, (m) => `${m[1]} من خطوات الإجراء بلا مسؤول أو مدخل أو مخرج`],
  [/^Each step needs who performs it, what it starts from and what it produces, or it cannot be followed or evidenced\.$/, () => 'تحتاج كل خطوة إلى من ينفّذها وما تبدأ منه وما تنتجه، وإلا تعذّر اتباعها وإثباتها.'],
  [/^Complete the responsible role, the input and the output of each step\.$/, () => 'أكمل المسؤول والمدخل والمخرج لكل خطوة.'],
  [/^(\d+) KPI\(s\) have no target$/, (m) => `${m[1]} من مؤشرات الأداء بلا قيمة مستهدفة`],
  [/^A KPI without a target cannot show whether the procedure performs as intended\.$/, () => 'مؤشر الأداء بلا قيمة مستهدفة لا يبيّن إن كان الإجراء يعمل كما يجب.'],
  [/^State a target for each KPI\.$/, () => 'حدّد قيمة مستهدفة لكل مؤشر أداء.'],
  [/^(\d+) KPI\(s\) lack a calculation method, source, frequency or owner$/, (m) => `${m[1]} من مؤشرات الأداء بلا طريقة حساب أو مصدر أو تكرار أو مالك`],
  [/^A KPI is measurable only when it states how it is calculated, from which source, how often and who owns it, beside its target\.$/, () => 'لا يكون مؤشر الأداء قابلاً للقياس إلا إذا بيّن طريقة حسابه ومصدره وتكراره ومالكه، إلى جانب قيمته المستهدفة.'],
  [/^State the calculation method, data source, frequency and owner of each KPI\.$/, () => 'حدّد طريقة الحساب ومصدر البيانات والتكرار والمالك لكل مؤشر أداء.'],
  [/^The procedure defines no approval gate$/, () => 'لا يحدد الإجراء بوابة اعتماد'],
  [/^No step records a decision that prevents the process from continuing, so nothing stops a step being carried out without the approval it needs\.$/, () => 'لا تسجّل أي خطوة قراراً يمنع استمرار العملية، فلا شيء يمنع تنفيذ خطوة دون الاعتماد اللازم لها.'],
  [/^Add a decision to the step that must be approved before the process continues, with what happens if it is not\.$/, () => 'أضف قراراً إلى الخطوة التي يجب اعتمادها قبل استمرار العملية، مع ما يحدث إن لم تُعتمد.'],
  [/^The procedure does not set the boundaries of AI Agent support$/, () => 'لا يحدد الإجراء حدود دعم وكلاء الذكاء الاصطناعي'],
  [/^Without them, nothing states which decisions are reserved for people, or how an AI Agent's actions are logged and limited\.$/, () => 'من دونها لا يُبيَّن أي القرارات محفوظة للأشخاص، ولا كيف تُسجَّل إجراءات وكيل الذكاء الاصطناعي وتُقيَّد.'],
  [/^Add a section stating what an authorised AI Agent may do, the decisions it may not make, and how its actions are logged\.$/, () => 'أضف قسماً يبيّن ما يجوز لوكيل الذكاء الاصطناعي المُصرَّح له فعله، والقرارات التي لا يتخذها، وكيف تُسجَّل إجراءاته.'],
  [/^(\d+) record\(s\) have no retention period$/, (m) => `${m[1]} من السجلات بلا مدة احتفاظ`],
  [/^Records relied on as evidence need a retention period: (.+)\.$/, (m, t) => `تحتاج السجلات المعتمد عليها دليلاً إلى مدة احتفاظ: ${t(m[1])}.`],
  [/^State how long each record is retained\.$/, () => 'حدّد مدة الاحتفاظ بكل سجل.'],

  [/^The regulation written for this domain \((\S+)\) is not cited$/, (m) => `التنظيم المخصص لهذا المجال (${m[1]}) غير مُستشهد به`],
  [/^(\S+) sets the controls for (.+), but it is not among the sources this Policy was generated against\.$/,
    (m, t) => `يحدد ${m[1]} ضوابط مجال ${t(m[2])}، لكنه ليس ضمن المصادر التي وُلّدت هذه السياسة على أساسها.`],
  [/^Adopt it in the organisation profile and regenerate, or record why it does not apply\.$/,
    () => 'اعتمده في ملف المنظمة وأعد التوليد، أو وثّق سبب عدم انطباقه.'],
  [/^(\S+) is cited only by its headings$/, (m) => `يُستشهد بـ${m[1]} بعناوينه فقط`],
  [/^The Policy statements cite (\S+) at subdomain level, so a reviewer cannot trace any statement to a (\S+) control\.$/,
    (m) => `تستشهد بنود السياسة بـ${m[1]} على مستوى المكونات الفرعية، فلا يستطيع المراجع ربط أي بند بضابط من ضوابطه.`],
  [/^Regenerate the Policy so that each statement cites, and quotes, the controls it implements\.$/,
    () => 'أعد توليد السياسة ليستشهد كل بند بالضوابط التي يطبّقها وينقل نصها.'],
  [/^The scope lists systems outside this domain$/, () => 'النطاق يذكر أنظمة خارج هذا المجال'],
  [/^The scope names (.+), which the (.+) domain does not govern\.$/,
    (m, t) => `يذكر النطاق ${m[1]}، وهي لا تخضع لمجال ${t(m[2])}.`],
  [/^Limit the scope to the domain's estate; regenerating the Policy applies the domain's own scope\.$/,
    () => 'اقصر النطاق على أصول المجال؛ وإعادة توليد السياسة تطبّق نطاق المجال نفسه.'],
  [/^The document roles are not stated as owner, custodian and approver$/, () => 'أدوار الوثيقة غير محددة بوصفها مالكاً وأميناً ومعتمِداً'],
  [/^Governance names the owner and the maintainer differently from document control, so a reader cannot tell who owns, who maintains and who approves the Policy\.$/,
    () => 'يسمّي قسم الحوكمة المالك والقائم على الصيانة بخلاف صفحة ضبط الوثيقة، فلا يتبيّن القارئ من يملك السياسة ومن يصونها ومن يعتمدها.'],
  [/^State the Policy owner, the document custodian and the approver, named the same way as in document control\.$/,
    () => 'حدّد مالك السياسة وأمين الوثيقة والمعتمِد بالتسمية نفسها الواردة في صفحة ضبط الوثيقة.'],
  [/^References mix regulation, guidance and international standards$/, () => 'المراجع تخلط بين التنظيمات والأدلة الإرشادية والمعايير الدولية'],
  [/^The authoritative sources are listed together, so a regulatory requirement cannot be told apart from guidance on applying it or from a voluntary standard\.$/,
    () => 'تُسرد المصادر معاً، فلا يتميّز المتطلب التنظيمي عن الدليل الإرشادي لتطبيقه ولا عن المعيار الطوعي.'],
  [/^List regulatory requirements, implementation guides and international standards separately\.$/,
    () => 'افصل المتطلبات التنظيمية والأدلة الإرشادية والمعايير الدولية في قوائم مستقلة.'],

  [/^(\d+) (\S+) requirements? in this domain have no mapped control$/,
    (m) => `${m[1]} من متطلبات ${m[2]} في هذا المجال بلا ضابط مرتبط`],
  [/^Requirements (.+) are within the (.+) domain but no organisational control is mapped to them\.$/,
    (m, t) => `المتطلبات ${m[1]} ضمن مجال ${t(m[2])}، ولا يرتبط بها أي ضابط في المنظمة.`],
  [/^Map an existing control, create a control, or record the requirement as Not Applicable with a documented rationale\.$/,
    () => 'اربط ضابطاً قائماً، أو أنشئ ضابطاً، أو سجّل المتطلب «غير منطبق» مع مبرر موثّق.'],

  [/^Governance inconsistency: (.+)$/, (m) => `تعارض في الحوكمة: ${PARAMETER_AR[m[1]] || m[1]}`],
  [/^(\S+) states "(.+)" where the agreed organisational value is "(.+)" and (\S+) states it correctly\. Documents in the same domain must state the same commitment\.$/,
    (m, t) => `تنص الوثيقة ${m[1]} على «${t(m[2])}»، والقيمة المتفق عليها في المنظمة «${t(m[3])}»، وتنص عليها الوثيقة ${m[4]} صحيحة. ويجب أن تنص وثائق المجال الواحد على الالتزام نفسه.`],
  [/^(\S+) states "(.+)" where the agreed organisational value is "(.+)"\. Documents in the same domain must state the same commitment\.$/,
    (m, t) => `تنص الوثيقة ${m[1]} على «${t(m[2])}»، والقيمة المتفق عليها في المنظمة «${t(m[3])}». ويجب أن تنص وثائق المجال الواحد على الالتزام نفسه.`],
  [/^(\S+) states "(.+)" where the agreed organisational value is "(.+)"\.$/,
    (m, t) => `تنص الوثيقة ${m[1]} على «${t(m[2])}»، والقيمة المتفق عليها في المنظمة «${t(m[3])}».`],
  [/^Reconcile to the value recorded in the Standard \((.+)\), or change the Standard and propagate the change to every document in this domain\.$/,
    (m, t) => `وحّد القيمة على ما في المعيار (${t(m[1])})، أو عدّل المعيار وانقل التعديل إلى كل وثائق المجال.`],
  [/^Reconcile to the value recorded in the Standard \((.+)\)\.$/,
    (m, t) => `وحّد القيمة على ما في المعيار (${t(m[1])}).`],

  [/^(.+) has a Policy but no (Standard|Procedure)$/,
    (m, t) => `لمجال ${t(m[1])} سياسة دون ${TIER_AR[m[2]]}`],
  [/^The governance hierarchy expects Policy → Standard → Procedure\. The (standard|procedure) tier is missing, so the policy position is not translated into (?:measurable requirements|operational steps)\.$/,
    (m) => `يتوقع هرم الحوكمة: سياسة ← معيار ← إجراء. ومستوى ${TIER_AR[m[1]]} غير موجود، فلا يتحول موقف السياسة إلى ${m[1] === 'standard' ? 'متطلبات قابلة للقياس' : 'خطوات تشغيلية'}.`],
  [/^Generate the (.+) (Standard|Procedure) from the domain requirement model\.$/,
    (m, t) => `ولّد ${TIER_AR[m[2]]} مجال ${t(m[1])} من نموذج متطلبات المجال.`],

  // Generic shapes last, so a specific sentence above is matched first.
  [/^(\S+) — (.+)$/, (m, t) => `${m[1]} — ${t(m[2])}`],
  [/^([A-Z]{2,4}-(?:[A-Z]{2,4}-)?\d{3}) (.+)$/, (m, t) => `${m[1]} ${t(m[2])}`],
  // A list the platform joined with semicolons, such as evidence names.
  [/^[^;]+(?:; [^;]+)+$/, (m, t) => m[0].split('; ').map(t).join('؛ ')]
];
