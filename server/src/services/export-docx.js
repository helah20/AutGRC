/**
 * Word export.
 *
 * Produces a corporate-format document: cover page, document control table,
 * approval table, version history, table of contents, headers and footers
 * with page numbering, the document body, and references.
 */

import {
  Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType,
  Table, TableRow, TableCell, WidthType, BorderStyle, ShadingType,
  Header, Footer, PageNumber, PageBreak, convertInchesToTwip, ImageRun
} from 'docx';
import { htmlToBlocks, runsToText } from './html-to-blocks.js';
import { exportHeading } from './export-layout.js';
import { currentBrand, fitWithin } from './brand.js';
import { arDomainName, roleName } from '../knowledge/index.js';
import { paragraphDirection } from './bidi.js';

// The organisation's colours, set at the start of each build from its brand
// (services/brand.js) and used for that build only, like the direction flag.
let BRAND = '1F3A5F';
let ACCENT = '2E6F9E';
let LIGHT = 'F2F5F9';
let BORDER = 'C9D4E0';
let LOGO = null;

export const CLASSIFICATION_LABEL = {
  public: 'PUBLIC', internal: 'INTERNAL', confidential: 'CONFIDENTIAL',
  secret: 'SECRET', top_secret: 'TOP SECRET'
};

const STATUS_LABEL = {
  draft: 'Draft', under_review: 'Under Review', approved: 'Approved',
  published: 'Published', under_revision: 'Under Revision', retired: 'Retired'
};

/**
 * Document furniture in both languages.
 *
 * Word does Arabic shaping and bidi reordering itself, so an RTL document from
 * here is a real one rather than a mirrored picture: the reader can edit it,
 * and the text stays joined. That is why Word carries the Arabic export and
 * the PDF path does not.
 */
/**
 * The document roles shown in document control, the same ones the Policy's
 * Governance section names: the CISO owns a Policy, the person maintaining it
 * is its custodian, and the Cybersecurity Steering Committee approves it. Other
 * documents show the people recorded against them.
 */
/**
 * The approval table's rows. A Policy is approved by the Cybersecurity
 * Steering Committee, which the document control table names, so its
 * approval and publication rows name the committee as the role, with the
 * signatory's own title beside it: the two tables then name one authority.
 */
export function approvalRows({ doc, approvals, owner, approver, L, titleWord = (w) => w }) {
  const committeeRole = (a) => (doc.doc_type === 'policy' && (a.action === 'approved' || a.action === 'published')
    ? (a.actor_role && a.actor_role !== L.committee ? `${L.committee} (${a.actor_role})` : L.committee)
    : (a.actor_role || '—'));
  if (approvals.length) {
    return approvals.map((a) => [(L.actionLabel && L.actionLabel[a.action]) || titleWord(a.action), a.actor_name || '—', committeeRole(a), (a.created_at || '').slice(0, 10)]);
  }
  return [[L.prepared, owner?.name || '—', owner?.job_title || L.documentOwner, (doc.created_at || '').slice(0, 10)],
    [L.reviewed, '', '', ''],
    [L.approved, approver?.name || '', doc.doc_type === 'policy' ? L.committee : (approver?.job_title || L.approverRole), '']];
}

export function controlRoles({ doc, owner, approver, L, lang, sep }) {
  const person = (u) => (u?.name ? `${u.name}${u.job_title ? `${sep}${u.job_title}` : ''}` : L.notAssigned);
  if (doc.doc_type === 'policy') {
    return [
      [L.policyOwner, roleName('ciso', lang)],
      [L.owner, person(owner)],
      [L.approvingAuthority, approver?.name ? `${L.committee} (${L.signedBy} ${approver.name})` : L.committee]
    ];
  }
  return [[L.owner, person(owner)], [L.approver, person(approver)]];
}

export const FURNITURE = {
  en: {
    documentControl: 'Document Control',
    title: 'Document title',
    reference: 'Document reference',
    docType: 'Document type',
    domain: 'Domain',
    version: 'Version',
    status: 'Status',
    classification: 'Classification',
    owner: 'Document custodian',
    approver: 'Approver',
    policyOwner: 'Policy owner',
    approvingAuthority: 'Approving authority',
    committee: 'Cybersecurity Steering Committee',
    signedBy: 'signed by',
    effective: 'Effective date',
    nextReview: 'Next review date',
    reviewCycle: 'Review cycle',
    reviewCycleValue: 'At least annually, and on any change to the relevant legislative or regulatory requirements',
    lastReviewed: 'Last reviewed',
    notYetReviewed: 'Not yet reviewed',
    issuer: 'Issuing organisation',
    notAssigned: 'Not assigned',
    onApproval: 'On approval',
    toBeSet: 'To be set',
    approval: 'Approval',
    action: 'Action',
    name: 'Name',
    role: 'Role',
    date: 'Date',
    prepared: 'Prepared',
    reviewed: 'Reviewed',
    approved: 'Approved',
    documentOwner: 'Document custodian',
    approverRole: 'Approver',
    versionHistory: 'Version History',
    author: 'Author',
    change: 'Change',
    initialIssue: 'Initial issue',
    changeLabel: { generated: 'First draft', published: 'Approved and published', regenerated: 'Updated to the current content', revision: 'Revision' },
    autoAuthor: 'Platform (automatic update)',
    actionLabel: {
      submitted: 'Submitted', approved: 'Approved', published: 'Published', returned: 'Returned',
      rejected: 'Rejected', retired: 'Retired', revised: 'Opened for revision', reopened: 'Opened for revision'
    },
    docTypeLabel: {
      policy: 'Policy', standard: 'Standard', procedure: 'Procedure', guideline: 'Guideline', framework: 'Framework',
      roles: 'Roles and Responsibilities', raci: 'RACI Matrix', control_matrix: 'Control Matrix', report: 'Report'
    },
    contents: 'Contents',
    organisation: 'Organisation',
    statusLabel: STATUS_LABEL
  },
  ar: {
    documentControl: 'ضبط الوثيقة',
    title: 'عنوان الوثيقة',
    reference: 'الرقم المرجعي',
    docType: 'نوع الوثيقة',
    domain: 'المجال',
    version: 'الإصدار',
    status: 'الحالة',
    classification: 'التصنيف',
    owner: 'أمين الوثيقة',
    approver: 'المعتمِد',
    policyOwner: 'مالك السياسة',
    approvingAuthority: 'جهة الاعتماد',
    committee: 'اللجنة الإشرافية للأمن السيبراني',
    signedBy: 'وقّعها',
    effective: 'تاريخ السريان',
    nextReview: 'تاريخ المراجعة القادمة',
    reviewCycle: 'دورية المراجعة',
    reviewCycleValue: 'سنوياً على الأقل، وعند أي تغيّر في المتطلبات التشريعية أو التنظيمية ذات العلاقة',
    lastReviewed: 'تاريخ آخر مراجعة',
    notYetReviewed: 'لم تُراجَع بعد',
    issuer: 'الجهة المُصدِرة',
    notAssigned: 'غير مُسنَد',
    onApproval: 'عند الاعتماد',
    toBeSet: 'يُحدَّد لاحقاً',
    approval: 'الاعتماد',
    action: 'الإجراء',
    name: 'الاسم',
    role: 'الدور',
    date: 'التاريخ',
    prepared: 'أُعدّت',
    reviewed: 'رُوجعت',
    approved: 'اعتُمدت',
    documentOwner: 'أمين الوثيقة',
    approverRole: 'المعتمِد',
    versionHistory: 'سجل الإصدارات',
    author: 'المُعِد',
    change: 'التغيير',
    initialIssue: 'الإصدار الأول',
    changeLabel: { generated: 'المسودة الأولى', published: 'اعتُمدت ونُشرت', regenerated: 'حُدِّثت إلى المحتوى الحالي', revision: 'مراجعة' },
    autoAuthor: 'المنصة (تحديث آلي)',
    contents: 'المحتويات',
    organisation: 'المنظمة',
    actionLabel: {
      submitted: 'رُفعت للمراجعة', approved: 'اعتُمدت', published: 'نُشرت', returned: 'أُعيدت للتعديل',
      rejected: 'رُفضت', retired: 'أُلغيت', revised: 'فُتحت للتنقيح', reopened: 'فُتحت للتنقيح'
    },
    docTypeLabel: {
      policy: 'سياسة', standard: 'معيار', procedure: 'إجراء', guideline: 'دليل إرشادي', framework: 'إطار',
      roles: 'الأدوار والمسؤوليات', raci: 'مصفوفة RACI', control_matrix: 'مصفوفة الضوابط', report: 'تقرير'
    },
    statusLabel: {
      draft: 'مسودة', under_review: 'قيد المراجعة', approved: 'معتمدة',
      published: 'منشورة', under_revision: 'قيد التنقيح', retired: 'مُلغاة'
    }
  }
};

// The national data classification levels (NDMO): عام، مقيّد، سري، سري للغاية.
// "Internal" is the platform's own level between public and restricted.
export const CLASSIFICATION_AR = {
  public: 'عام', internal: 'داخلي', confidential: 'مقيّد',
  secret: 'سري', top_secret: 'سري للغاية'
};

let thinBorder = { style: BorderStyle.SINGLE, size: 4, color: BORDER };
let cellBorders = { top: thinBorder, bottom: thinBorder, left: thinBorder, right: thinBorder };

function applyBrand(brand) {
  BRAND = brand.primary;
  ACCENT = brand.accent;
  LIGHT = brand.light;
  BORDER = brand.border;
  LOGO = brand.logo;
  thinBorder = { style: BorderStyle.SINGLE, size: 4, color: BORDER };
  cellBorders = { top: thinBorder, bottom: thinBorder, left: thinBorder, right: thinBorder };
}

/** The logo as a Word image, fitted inside a box given in pixels. */
function logoRun(maxW, maxH) {
  if (!LOGO) return null;
  const size = fitWithin(LOGO, maxW, maxH);
  return new ImageRun({
    type: LOGO.type, data: LOGO.buffer,
    transformation: { width: Math.round(size.width), height: Math.round(size.height) },
    altText: { name: 'Logo', title: 'Logo', description: 'Organisation logo' }
  });
}

/**
 * A non-breaking hyphen between digits (U+2011) is a neutral character to the
 * bidirectional algorithm, so in a right-to-left paragraph "1‑2" is laid out
 * as "2‑1" — a control reference silently reversed. A plain hyphen keeps the
 * digits in order. Imported text is where this arrives from, usually pasted
 * from a document that used the non-breaking form to keep a reference on one
 * line.
 */
export function fixDigitHyphens(text) {
  return String(text).replace(/(\d)\u2011(?=\d)/g, '$1-');
}

/**
 * Paragraph and run properties for text in this document: an English
 * paragraph in an Arabic document is laid out left to right (its first
 * letter decides, as `dir="auto"` does), so a quoted regulatory sentence does
 * not read "(.The department … (annually 4.2.1".
 */
function directionOf(text) {
  if (!activeRtl) return { paragraph: {}, run: {} };
  return paragraphDirection(text) === 'ltr'
    ? { paragraph: { bidirectional: false }, run: { rightToLeft: false } }
    : { paragraph: {}, run: {} };
}
const runsText = (runs) => (runs || []).map((r) => r.text).join('');

function textRuns(runs, extra = {}) {
  if (!runs?.length) return [new TextRun({ text: '', ...extra })];
  return runs.flatMap((r) =>
    fixDigitHyphens(r.text).split('\n').flatMap((part, i) =>
      i === 0
        ? [new TextRun({ text: part, bold: r.bold, italics: r.italic, font: r.code ? 'Consolas' : undefined, ...extra })]
        : [new TextRun({ text: part, bold: r.bold, italics: r.italic, break: 1, font: r.code ? 'Consolas' : undefined, ...extra })]
    )
  );
}

/**
 * Table direction for the document being written.
 *
 * The default style carries rightToLeft and bidirectional, which covers every
 * paragraph, but a table's column order is its own property: without
 * `w:bidiVisual` Word right-aligns the cells and still puts the first column on
 * the left, so an Arabic RACI matrix would read its activities from the wrong
 * end. Set for the duration of one build; buildDocx does no I/O between
 * setting it and using it.
 */
let activeRtl = false;
// Numbered lists so far in the document being written, one numbering instance each.
let listInstance = 0;

// Width of the text block: A4 (11906) less the one-inch margins either side.
// Column widths are given in these units as well as in percent, because a
// percentage on the cell alone is ignored by LibreOffice and by Word's own
// table grid, which then splits every table evenly.
const CONTENT_DXA = 11906 - 2 * 1440;
const dxa = (pct) => Math.round((pct / 100) * CONTENT_DXA);

function cell(content, { header = false, width, bold = false } = {}) {
  return new TableCell({
    borders: cellBorders,
    shading: header ? { type: ShadingType.CLEAR, fill: LIGHT } : undefined,
    margins: { top: 80, bottom: 80, left: 120, right: 120 },
    width: width ? { size: dxa(width), type: WidthType.DXA } : undefined,
    children: [
      new Paragraph({
        spacing: { before: 20, after: 20 },
        ...directionOf(Array.isArray(content) ? runsText(content) : content).paragraph,
        children: Array.isArray(content)
          ? textRuns(content, { ...(header || bold ? { bold: true, color: header ? BRAND : undefined } : {}), ...directionOf(runsText(content)).run })
          : [new TextRun({ text: String(content ?? ''), bold: header || bold, color: header ? BRAND : undefined, ...directionOf(content).run })]
      })
    ]
  });
}

function infoTable(rows) {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    visuallyRightToLeft: activeRtl || undefined,
    columnWidths: [dxa(30), dxa(70)],
    rows: rows.map(([k, v]) =>
      new TableRow({ children: [cell(k, { header: true, width: 30 }), cell(v, { width: 70 })] })
    )
  });
}

function gridTable(head, rows, widths) {
  const colCount = Math.max(head?.[0]?.length || 0, rows[0]?.length || 0) || 1;
  // A table that states its column widths keeps them; the procedure steps
  // table needs its step column wider than the input and output beside it.
  const widthOf = (i) => (widths?.length === colCount ? widths[i] : Math.floor(100 / colCount));
  const trs = [];
  for (const hr of head || []) {
    trs.push(new TableRow({ tableHeader: true, cantSplit: true, children: hr.map((c, i) => cell(c, { header: true, width: widthOf(i) })) }));
  }
  // A row is kept on one page: a procedure step split across a page break
  // separates its input from its output.
  for (const r of rows) {
    trs.push(new TableRow({ cantSplit: true, children: r.map((c, i) => cell(c, { width: widthOf(i) })) }));
  }
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    columnWidths: Array.from({ length: colCount }, (_, i) => dxa(widthOf(i))),
    visuallyRightToLeft: activeRtl || undefined,
    rows: trs
  });
}

function blocksToDocx(blocks) {
  const out = [];
  for (const b of blocks) {
    if (b.type === 'heading') {
      const level = Math.min(Math.max(b.level, 2), 5);
      out.push(new Paragraph({
        heading: { 2: HeadingLevel.HEADING_2, 3: HeadingLevel.HEADING_3, 4: HeadingLevel.HEADING_4, 5: HeadingLevel.HEADING_5 }[level],
        spacing: { before: 240, after: 120 },
        children: textRuns(b.runs, { color: BRAND })
      }));
    } else if (b.type === 'paragraph') {
      const dir = directionOf(runsText(b.runs));
      out.push(new Paragraph({ spacing: { after: 120, line: 276 }, alignment: AlignmentType.JUSTIFIED, ...dir.paragraph, children: textRuns(b.runs, dir.run) }));
    } else if (b.type === 'list') {
      // Each numbered list counts from 1: one shared numbering would carry
      // the count from one list into the next across the whole document.
      const instance = b.ordered ? (listInstance += 1) : undefined;
      for (const item of b.items) {
        const dir = directionOf(runsText(item.runs));
        out.push(b.plain
          ? new Paragraph({
            indent: item.level ? { start: 480 * item.level } : undefined,
            spacing: { after: 100, line: 276 },
            alignment: AlignmentType.JUSTIFIED,
            ...dir.paragraph,
            children: textRuns(item.runs, dir.run)
          })
          : new Paragraph({
            numbering: b.ordered ? { reference: 'ordered-list', level: Math.min(item.level, 2), instance } : undefined,
            bullet: b.ordered ? undefined : { level: Math.min(item.level, 2) },
            spacing: { after: 80 },
            ...dir.paragraph,
            children: textRuns(item.runs, dir.run)
          }));
      }
    } else if (b.type === 'table') {
      if (b.caption) out.push(new Paragraph({ spacing: { before: 120, after: 60 }, children: [new TextRun({ text: b.caption, italics: true, size: 18 })] }));
      out.push(gridTable(b.head, b.rows, b.widths));
      out.push(new Paragraph({ spacing: { after: 160 }, children: [] }));
    } else if (b.type === 'callout') {
      out.push(new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        visuallyRightToLeft: activeRtl || undefined,
        rows: [new TableRow({
          children: [new TableCell({
            // The accent rule marks the start of the line, which is the right
            // edge in Arabic.
            borders: activeRtl
              ? { top: thinBorder, bottom: thinBorder, left: thinBorder, right: { style: BorderStyle.SINGLE, size: 18, color: ACCENT } }
              : { top: thinBorder, bottom: thinBorder, right: thinBorder, left: { style: BorderStyle.SINGLE, size: 18, color: ACCENT } },
            shading: { type: ShadingType.CLEAR, fill: LIGHT },
            margins: { top: 120, bottom: 120, left: 160, right: 160 },
            children: [
              ...(b.title ? [new Paragraph({ children: [new TextRun({ text: b.title, bold: true, color: BRAND })] })] : []),
              new Paragraph({ children: textRuns(b.runs) })
            ]
          })]
        })]
      }));
      out.push(new Paragraph({ spacing: { after: 160 }, children: [] }));
    } else if (b.type === 'rule') {
      out.push(new Paragraph({ border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: BORDER } }, spacing: { after: 160 }, children: [] }));
    }
  }
  return out;
}

function coverPage({ doc, org, classification, rtl = false, L }) {
  // Letter-spacing an Arabic word breaks the joins between its letters, so the
  // tracking that makes the English cover look considered is dropped in Arabic.
  const tracking = (value) => (rtl ? undefined : value);
  const caps = (text) => (rtl ? text : String(text).toUpperCase());
  const run = (options) => new TextRun({ rightToLeft: rtl, ...options });
  const centred = (children, spacing) => new Paragraph({
    alignment: AlignmentType.CENTER, bidirectional: rtl, spacing, children
  });

  const logo = logoRun(220, 110);
  return [
    ...(logo ? [centred([logo], { before: 1200, after: 360 })] : []),
    centred([run({ text: caps(org?.org_name || L.organisation), bold: true, size: 28, color: ACCENT, characterSpacing: tracking(40) })],
      { before: logo ? 0 : 1800, after: 120 }),
    centred([run({ text: rtl ? 'حوكمة الأمن السيبراني' : 'CYBERSECURITY GOVERNANCE', size: 20, color: '6B7C8F', characterSpacing: tracking(60) })],
      { after: 240 }),
    // A short rule in the primary colour between the issuer and the title.
    new Paragraph({
      alignment: AlignmentType.CENTER, indent: { left: 3600, right: 3600 },
      border: { bottom: { style: BorderStyle.SINGLE, size: 18, color: BRAND } }, spacing: { after: 480 }, children: []
    }),
    centred([run({ text: doc.title, bold: true, size: 52, color: BRAND })], { after: 160 }),
    centred([run({
      text: `${doc.reference}  ·  ${L.version} ${doc.version}  ·  ${L.statusLabel[doc.status] || doc.status}`,
      size: 22, color: '6B7C8F'
    })], { after: 1200 }),
    centred([run({ text: `${caps(L.classification)}: ${classification}`, bold: true, size: 20, color: BRAND })], { after: 240 }),
    centred([run({
      text: `${L.effective} ${doc.effective_date || L.onApproval}  ·  ${L.nextReview} ${doc.review_date || L.toBeSet}`,
      size: 18, color: '8A97A6'
    })], { before: 1600 }),
    new Paragraph({ children: [new PageBreak()] })
  ];
}

/**
 * The date the document last passed review: its latest approval or
 * publication. NCA templates carry this beside the review cycle, so a reader
 * can see the cycle being kept, not only the next date it falls due.
 */
/** An action key as a word, for the English approval table. */
function titleWord(value) {
  return String(value || '').replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
}

/** A version the platform produced itself is labelled as such, in the document's language. */
export function authorLabel(name, L) {
  if (!name) return '—';
  if (name === 'System' || name === 'AutGRC automatic update') return L.autoAuthor || name;
  return name;
}

export function lastReviewed(approvals = []) {
  const dates = approvals.filter((a) => a.action === 'approved' || a.action === 'published')
    .map((a) => (a.created_at || '').slice(0, 10)).filter(Boolean).sort();
  return dates.at(-1) || null;
}

/**
 * @param {object} data  { document, sections, org, owner, approver, versions, approvals, frameworks }
 * @returns {Promise<Buffer>}
 */
export async function buildDocx(data) {
  const { document: doc, sections, org, owner, approver, versions = [], approvals = [] } = data;
  // Arabic is a real RTL document, not a mirrored one: Word joins the letters
  // and reorders the line itself, so the reader can edit what they receive.
  const lang = data.lang === 'ar' ? 'ar' : 'en';
  const rtl = lang === 'ar';
  activeRtl = rtl;
  listInstance = 0;
  const brand = data.brand || currentBrand();
  applyBrand(brand);
  const L = FURNITURE[lang];
  const classification = rtl
    ? (CLASSIFICATION_AR[doc.classification] || CLASSIFICATION_AR.internal)
    : (CLASSIFICATION_LABEL[doc.classification] || 'INTERNAL');

  // The parts around the content, as the organisation or this export chose
  // them (services/export-layout.js). Every part is on unless turned off.
  const layout = { cover: true, control: true, approvals: true, versions: true, contents: true, numbering: true, ...data.layout };
  const number = (i) => (layout.numbering ? `${i + 1}. ` : '');

  const body = [
    ...(layout.cover ? coverPage({ doc, org, classification, rtl, L }) : []),

    ...(layout.control ? [
    new Paragraph({ heading: HeadingLevel.HEADING_1, spacing: { after: 200 }, children: [new TextRun({ text: L.documentControl, color: BRAND, rightToLeft: rtl })] }),
    infoTable([
      [L.title, doc.title],
      [L.reference, doc.reference],
      [L.docType, data.docTypeLabel || (rtl && L.docTypeLabel[doc.doc_type]) || (doc.doc_type || '').replace('_', ' ').replace(/\b\w/g, (c) => c.toUpperCase())],
      [L.domain, (rtl && arDomainName(doc.domain_key)) || data.domainName || doc.domain_key],
      [L.version, doc.version],
      [L.status, L.statusLabel[doc.status] || doc.status],
      [L.classification, classification],
      ...controlRoles({ doc, owner, approver, L, lang: rtl ? 'ar' : 'en', sep: rtl ? '، ' : ', ' }),
      [L.effective, doc.effective_date || L.onApproval],
      [L.reviewCycle, L.reviewCycleValue],
      [L.lastReviewed, lastReviewed(approvals) || L.notYetReviewed],
      [L.nextReview, doc.review_date || L.toBeSet],
      [L.issuer, org?.org_name || '—']
    ]),
    new Paragraph({ spacing: { after: 300 }, children: [] })] : []),

    ...(layout.approvals ? [
    new Paragraph({ heading: HeadingLevel.HEADING_1, spacing: { after: 200 }, children: [new TextRun({ text: L.approval, color: BRAND, rightToLeft: rtl })] }),
    gridTable(
      [[[{ text: L.action }], [{ text: L.name }], [{ text: L.role }], [{ text: L.date }]]],
      approvalRows({ doc, approvals, owner, approver, L, titleWord })
    ),
    new Paragraph({ spacing: { after: 300 }, children: [] })] : []),

    ...(layout.versions ? [
    new Paragraph({ heading: HeadingLevel.HEADING_1, spacing: { after: 200 }, children: [new TextRun({ text: L.versionHistory, color: BRAND, rightToLeft: rtl })] }),
    gridTable(
      [[[{ text: L.version }], [{ text: L.date }], [{ text: L.author }], [{ text: L.change }]]],
      versions.length
        ? versions.map((v) => [v.version, (v.created_at || '').slice(0, 10), authorLabel(v.author_name, L),
            L.changeLabel[v.change_type] || v.change_note || '—'])
        : [[doc.version, (doc.created_at || '').slice(0, 10), owner?.name || L.documentOwner, L.initialIssue]]
    ),
    new Paragraph({ spacing: { after: 300 }, children: [] })] : []),

    // The contents as a numbered list of the sections, written out rather than
    // as a Word field: a field is empty until the reader updates it, and Word
    // asks about updating fields every time the file is opened.
    ...(layout.contents ? [
    new Paragraph({ heading: HeadingLevel.HEADING_1, spacing: { after: 200 }, children: [new TextRun({ text: L.contents, color: BRAND, rightToLeft: rtl })] }),
    ...sections.map((s, i) => new Paragraph({
      spacing: { after: 60 }, bidirectional: rtl,
      children: [new TextRun({ text: `${number(i)}${exportHeading(s.heading, layout.numbering)}`.trim(), color: '1C2733', rightToLeft: rtl })]
    }))] : [])
  ];
  // The content starts on a page of its own after any front matter; the
  // cover ends with its own page break.
  if (layout.control || layout.approvals || layout.versions || layout.contents) {
    body.push(new Paragraph({ children: [new PageBreak()] }));
  }

  sections.forEach((s, i) => {
    body.push(new Paragraph({
      heading: HeadingLevel.HEADING_1,
      spacing: { before: i === 0 ? 0 : 360, after: 160 },
      children: [new TextRun({ text: `${number(i)}${exportHeading(s.heading, layout.numbering)}`, color: BRAND })]
    }));
    body.push(...blocksToDocx(htmlToBlocks(s.body)));
  });

  // No appendix of sources: a Policy lists them under Compliance and
  // References already, and the appendix was English in an Arabic document.

  const document = new Document({
    creator: org?.org_name || 'AutGRC',
    title: `${doc.reference} — ${doc.title}`,
    description: doc.summary || '',
    numbering: {
      config: [{
        reference: 'ordered-list',
        levels: [
          // AlignmentType.START already follows the paragraph direction; the
          // indent is physical, so it is stated on the side the text starts.
          { level: 0, format: 'decimal', text: '%1.', alignment: AlignmentType.START,
            style: { paragraph: { indent: rtl ? { right: 720, hanging: 360 } : { left: 720, hanging: 360 } } } },
          { level: 1, format: 'lowerLetter', text: '%2.', alignment: AlignmentType.START,
            style: { paragraph: { indent: rtl ? { right: 1440, hanging: 360 } : { left: 1440, hanging: 360 } } } },
          { level: 2, format: 'lowerRoman', text: '%3.', alignment: AlignmentType.START,
            style: { paragraph: { indent: rtl ? { right: 2160, hanging: 360 } : { left: 2160, hanging: 360 } } } }
        ]
      }]
    },
    styles: {
      default: {
        document: {
          // Word shapes Arabic and reorders the line from these two flags, so
          // the body inherits direction rather than each paragraph declaring it.
          // Latin and Arabic faces set separately: Word draws Arabic from the
          // complex-script slot, so one name would leave one script in a
          // fallback face.
          run: {
            font: { ascii: brand.fonts.latin, hAnsi: brand.fonts.latin, cs: brand.fonts.arabic, eastAsia: brand.fonts.latin },
            size: rtl ? 22 : 21,
            sizeComplexScript: 22 + brand.fonts.arabicBoost,
            color: '1C2733',
            rightToLeft: rtl
          },
          paragraph: { bidirectional: rtl }
        }
      },
      paragraphStyles: [
        { id: 'Heading1', name: 'Heading 1', basedOn: 'Normal', next: 'Normal', quickFormat: true,
          run: { size: 30, bold: true, color: BRAND, rightToLeft: rtl },
          paragraph: { spacing: { before: 320, after: 160 }, bidirectional: rtl } },
        { id: 'Heading2', name: 'Heading 2', basedOn: 'Normal', next: 'Normal', quickFormat: true,
          run: { size: 26, bold: true, color: BRAND, rightToLeft: rtl },
          paragraph: { spacing: { before: 260, after: 120 }, bidirectional: rtl } },
        { id: 'Heading3', name: 'Heading 3', basedOn: 'Normal', next: 'Normal', quickFormat: true,
          run: { size: 23, bold: true, color: ACCENT, rightToLeft: rtl },
          paragraph: { spacing: { before: 220, after: 100 }, bidirectional: rtl } }
      ]
    },
    sections: [{
      properties: {
        page: {
          margin: {
            top: convertInchesToTwip(1), bottom: convertInchesToTwip(1),
            left: convertInchesToTwip(1), right: convertInchesToTwip(1)
          }
        }
      },
      headers: {
        default: new Header({
          children: [new Paragraph({
            border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: BORDER } },
            tabStops: [{ type: 'right', position: 9360 }],
            children: [
              ...(LOGO ? [logoRun(90, 24), new TextRun({ text: '  ', size: 16 })] : []),
              new TextRun({ text: `${org?.org_name || L.organisation}  |  ${doc.title}`, size: 16, color: '6B7C8F', rightToLeft: rtl }),
              new TextRun({ text: `\t${classification}`, size: 16, bold: true, color: BRAND, rightToLeft: rtl })
            ]
          })]
        })
      },
      footers: {
        default: new Footer({
          children: [new Paragraph({
            border: { top: { style: BorderStyle.SINGLE, size: 6, color: BORDER } },
            tabStops: [{ type: 'right', position: 9360 }],
            bidirectional: rtl,
            // Arabic words around the page fields, in a right-to-left run, so
            // the line reads «صفحة ٥ من ٩» rather than English words reordered
            // around the numbers.
            children: [
              new TextRun({ text: `${doc.reference}  ·  ${rtl ? 'الإصدار' : 'Version'} ${doc.version}`, size: 16, color: '6B7C8F', rightToLeft: rtl }),
              new TextRun({ text: rtl ? '\tصفحة ' : '\tPage ', size: 16, color: '6B7C8F', rightToLeft: rtl }),
              new TextRun({ children: [PageNumber.CURRENT], size: 16, color: '6B7C8F', rightToLeft: rtl }),
              new TextRun({ text: rtl ? ' من ' : ' of ', size: 16, color: '6B7C8F', rightToLeft: rtl }),
              new TextRun({ children: [PageNumber.TOTAL_PAGES], size: 16, color: '6B7C8F', rightToLeft: rtl })
            ]
          })]
        })
      },
      children: body
    }]
  });

  // Put the flag back before returning: the buffer is already described by the
  // document object, and leaving it set would give the next English export
  // right-to-left tables.
  activeRtl = false;
  LOGO = null;
  return Packer.toBuffer(document);
}
