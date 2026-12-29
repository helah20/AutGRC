import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useFetch } from '../lib/useApi.js';
import { useAuth } from '../lib/auth.jsx';
import {
  Card, Loading, ErrorNote, Tabs, StatusBadge, Badge, Empty, Prose, ProvenanceTag,
  Modal, Drawer, ConfirmDialog, Field, Select, useToast, ScoreRing, DataTable, tipProps, useHint
} from '../components/ui.jsx';
import RichTextEditor from '../components/RichTextEditor.jsx';
import FlowDiagram, { DecisionList } from '../components/FlowDiagram.jsx';
import FindingCard from '../components/FindingCard.jsx';
import { ExportDialog, layoutQuery } from '../components/ExportLayout.jsx';
import { Scorecard, AssessmentPanel } from '../components/Scorecard.jsx';
import { formatDate, relativeTime, titleCase, daysUntil } from '../lib/format.js';
import {
  IconDownload, IconEdit, IconSparkles, IconHistory, IconComment, IconCheck, IconAlert,
  IconTrash, IconFlow, IconShield, IconLink, IconChevronRight, IconRefresh, IconX, IconInfo,
  IconPlus, IconArrowDown, IconEye
} from '../components/Icons.jsx';
import { useLabels } from '../i18n/labels.js';
import { useI18n } from '../i18n/index.jsx';
import { useSimpleMode } from '../lib/simpleMode.js';

/** Classification values are API keys; the label is looked up at render time. */
function classificationLabel(t, value) {
  switch (value) {
    case 'public': return t('documentDetailUi.classPublic');
    case 'internal': return t('documentDetailUi.classInternal');
    case 'confidential': return t('documentDetailUi.classConfidential');
    case 'secret': return t('documentDetailUi.classSecret');
    case 'top_secret': return t('documentDetailUi.classTopSecret');
    default: return titleCase(value);
  }
}

export default function DocumentDetail() {
  const labels = useLabels();
  const hint = useHint();
  const { t, language } = useI18n();
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const { can, user } = useAuth();
  const { simple } = useSimpleMode();

  const { data, loading, error, reload } = useFetch(`/documents/${id}`);
  const { data: directory } = useFetch('/admin/directory');
  // The same document in its other language, shown and edited beside this one.
  const counterpartId = data?.bilingual?.counterpartId || null;
  const { data: counterpartData, reload: reloadCounterpart } = useFetch(counterpartId ? `/documents/${counterpartId}` : null, [counterpartId]);
  const [sideBySide, setSideBySide] = useState(() => {
    try { return localStorage.getItem('autgrc.sideBySide') !== '0'; } catch { return true; }
  });
  const [editingCounterpart, setEditingCounterpart] = useState(null);
  const [tab, setTab] = useState('content');
  const [editing, setEditing] = useState(null);
  const [transitions, setTransitions] = useState([]);
  const [transitionsLoaded, setTransitionsLoaded] = useState(false);
  const [transitionTarget, setTransitionTarget] = useState(null);
  // A fix asked for on a published document waits for it to be opened for revision.
  const [pendingFix, setPendingFix] = useState(null);
  const [transitionNote, setTransitionNote] = useState('');
  const [review, setReview] = useState(null);
  const [reviewBusy, setReviewBusy] = useState(false);
  const [propsOpen, setPropsOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [comment, setComment] = useState('');
  const [compare, setCompare] = useState(null);
  const [aiBusy, setAiBusy] = useState(false);
  // The document's structure: a section being added (after which section),
  // renamed, or removed.
  const [adding, setAdding] = useState(null);
  const [newHeading, setNewHeading] = useState('');
  const [renaming, setRenaming] = useState(null);
  const [removing, setRemoving] = useState(null);
  const [exportFormat, setExportFormat] = useState(null);
  // The platform's checks as the document stands now, recomputed after every
  // change, so a fix shows in the score without re-running the review.
  const [quality, setQuality] = useState(null);
  const [searchParams, setSearchParams] = useSearchParams();

  useEffect(() => {
    if (!id) return;
    api.get(`/documents/${id}/transitions`).then(setTransitions).catch(() => {}).finally(() => setTransitionsLoaded(true));
  }, [id, data?.document?.status]);

  const doc = data?.document;
  const params = doc?.generation_meta?.parameters || {};

  const editable = doc && can('document:update') && !['published', 'retired'].includes(doc.status);

  const saveSection = useCallback(async (sectionId, html) => {
    try {
      const res = await api.put(`/documents/${id}/sections/${sectionId}`, { body: html });
      // Say what happened to the same section in the other language.
      if (res.counterpart === 'translated') toast.success(t('documentDetailUi.sectionSaved'), t('bilingual.translatedToast'));
      else if (res.counterpart === 'needs_translation') toast.info(t('documentDetailUi.sectionSaved'), t('bilingual.needsTranslationToast'));
      else toast.success(t('documentDetailUi.sectionSaved'));
      setEditing(null);
      reload();
      if (res.counterpart) reloadCounterpart();
    } catch (err) {
      toast.error(t('documentDetailUi.couldNotSave'), err.message);
      throw err;
    }
  }, [id, reload, reloadCounterpart, toast, t]);

  /** Save the other language's text of a section, from this document. */
  const saveCounterpart = useCallback(async (sectionId, html) => {
    try {
      await api.put(`/documents/${id}/sections/${sectionId}`, { counterpartBody: html });
      toast.success(t('documentDetailUi.sectionSaved'));
      setEditingCounterpart(null);
      reload();
      reloadCounterpart();
    } catch (err) {
      toast.error(t('documentDetailUi.couldNotSave'), err.message);
      throw err;
    }
  }, [id, reload, reloadCounterpart, toast, t]);

  async function translateSection(sectionId, sourceHtml) {
    setAiBusy(true);
    try {
      const res = await api.post(`/documents/${id}/sections/${sectionId}/translate`, { body: sourceHtml });
      toast.info(t('bilingual.translatedReview'));
      return res.html;
    } catch (err) {
      toast.error(t('bilingual.translateFailed'), err.message);
      return null;
    } finally {
      setAiBusy(false);
    }
  }

  useEffect(() => {
    if (!data?.document) return;
    api.get(`/ai/quality/document/${id}`).then(setQuality).catch(() => {});
  }, [data, id]);

  /** Take the reader to where a finding is fixed. */
  const fixFinding = useCallback(async (target) => {
    if (!data) return;
    const goTo = (key) => setTimeout(() => document.getElementById(`section-${key}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 150);
    if (target.action === 'properties') { setPropsOpen(true); return; }
    if (target.action === 'revise') {
      const revise = transitions.find((x) => x.to === 'under_revision' && x.allowed);
      if (revise) setTransitionTarget(revise); else toast.info(t('scorecard.reviseHint'));
      return;
    }
    if (!editable) {
      // A published document is opened for revision first, then the fix goes on.
      const revise = transitions.find((x) => x.to === 'under_revision' && x.allowed);
      if (revise) { setPendingFix(target); setTransitionTarget(revise); toast.info(t('scorecard.reviseFirst')); } else toast.info(t('scorecard.notEditableHint'));
      return;
    }
    setTab('content');
    if (target.action === 'edit_section') {
      const section = data.sections.find((x) => x.section_key === target.sectionKey);
      if (section) { setEditing(section.id); goTo(section.section_key); }
      return;
    }
    if (target.action === 'add_section') {
      try {
        const res = await api.post(`/documents/${id}/sections`, {
          section_key: target.sectionKey, heading: target.heading || target.sectionKey, body: '',
          ...(target.after ? { after: target.after } : { position: 0 })
        });
        toast.success(t('documentDetailUi.sectionAdded'));
        reload();
        setEditing(res.section.id);
        goTo(target.sectionKey);
      } catch (err) { toast.error(t('documentDetailUi.couldNotSave'), err.message); }
    }
  }, [data, editable, id, reload, t, toast, transitions]);

  // The document is open for revision now: carry on with the fix that asked for it.
  useEffect(() => {
    if (pendingFix && editable && !transitionTarget) {
      const target = pendingFix;
      setPendingFix(null);
      fixFinding(target);
    }
  }, [pendingFix, editable, transitionTarget, fixFinding]);

  // Arriving from a scorecard elsewhere (?fix=…): go straight to the place.
  useEffect(() => {
    const action = searchParams.get('fix');
    if (!action || !data?.document) return;
    // A published document needs its transitions to offer the revision.
    if (!editable && !transitionsLoaded) return;
    const target = {
      action, sectionKey: searchParams.get('section') || undefined, heading: searchParams.get('heading') || undefined,
      field: searchParams.get('field') || undefined, after: searchParams.get('after') || undefined
    };
    setSearchParams({}, { replace: true });
    fixFinding(target);
  }, [searchParams, data, fixFinding, setSearchParams, editable, transitionsLoaded]);

  // Structure changes: each one is a request, then the document reloads.
  const changeStructure = useCallback(async (work, done) => {
    try {
      const result = await work();
      if (done) toast.success(done);
      reload();
      return result;
    } catch (err) {
      toast.error(t('documentDetailUi.couldNotSave'), err.message);
      return null;
    }
  }, [reload, toast, t]);

  async function addSection() {
    const heading = newHeading.trim();
    if (!heading) return;
    const res = await changeStructure(() => api.post(`/documents/${id}/sections`, {
      section_key: `custom_${Date.now().toString(36)}`, heading, body: '',
      ...(adding && adding !== 'start' ? { after: adding } : { position: 0 })
    }), t('documentDetailUi.sectionAdded'));
    setAdding(null);
    setNewHeading('');
    // A new section opens for writing straight away.
    if (res?.section) setEditing(res.section.id);
  }

  function moveSection(index, step) {
    const order = data.sections.map((x) => x.id);
    const target = index + step;
    if (target < 0 || target >= order.length) return;
    [order[index], order[target]] = [order[target], order[index]];
    changeStructure(() => api.post(`/documents/${id}/sections/reorder`, { order }));
  }

  async function saveHeading() {
    const heading = renaming?.heading.trim();
    if (!heading) return;
    await changeStructure(() => api.put(`/documents/${id}/sections/${renaming.id}`, { heading }), t('documentDetailUi.sectionSaved'));
    setRenaming(null);
  }

  const runReview = useCallback(async () => {
    setReviewBusy(true);
    try {
      const res = await api.post(`/ai/review/document/${id}`);
      setReview(res);
      setTab('review');
      const high = res.findings.filter((f) => ['critical', 'high'].includes(f.severity)).length;
      if (high) toast.warn(t('documentDetailUi.reviewCompleteHigh', { count: high }), t('documentDetailUi.readinessLine', { score: res.score.score }));
      else toast.success(t('documentDetailUi.reviewComplete'), t('documentDetailUi.readinessLineClean', { score: res.score.score }));
    } catch (err) {
      toast.error(t('documentDetailUi.reviewFailed'), err.message);
    } finally {
      setReviewBusy(false);
    }
  }, [id, toast, t]);

  async function applyTransition() {
    try {
      const res = await api.post(`/documents/${id}/transition`, { to: transitionTarget.to, comment: transitionNote || undefined });
      toast.success(
        t('documentDetailUi.transitionDone', { status: labels.status(res.document.status, res.document.status_label) }),
        t('documentDetailUi.transitionDoneBody', { reference: res.document.reference, version: res.document.version })
      );
      setTransitionTarget(null);
      setTransitionNote('');
      reload();
    } catch (err) {
      toast.error(t('documentDetailUi.transitionRejected'), err.message);
    }
  }

  // A button names the action, not the status it leads to: "Submit for
  // review", not "Under review".
  const transitionLabel = (tr) => {
    const key = `documentDetailUi.transitionAction.${tr.to}`;
    const label = t(key);
    return label && label !== key && !label.endsWith(tr.to) ? label : labels.status(tr.to, tr.label);
  };

  // Every file comes out in the interface's language: the download carries it.
  async function exportAs(format, layout) {
    try {
      const name = await api.download(`/export/documents/${id}.${format}${layout ? `?${layoutQuery(layout)}` : ''}`);
      toast.success(t('documents.exportReady'), name);
    } catch (err) {
      toast.error(t('common.exportFailed'), err.message);
    }
  }

  async function aiRewrite(html, mode) {
    setAiBusy(true);
    try {
      const res = await api.post('/ai/rewrite', { text: html, mode, documentId: id });
      if (res.changes?.length) {
        toast.info(t('documentDetailUi.changesApplied', { count: res.changes.length }), res.notes?.[0]);
      } else {
        toast.info(t('documentDetailUi.noChangesNeeded'), res.notes?.[0]);
        return null;
      }
      return res.html;
    } catch (err) {
      toast.error(t('documentDetailUi.rewriteFailed'), err.message);
      return null;
    } finally {
      setAiBusy(false);
    }
  }

  if (loading) return <Loading label={t('documentDetail.loading')} />;
  if (error) return <ErrorNote error={error} onRetry={reload} />;
  if (!doc) return <Empty title={t('documentDetailUi.notFound')} />;

  const reviewDays = daysUntil(doc.review_date);

  const approvalActionLabels = {
    submitted: t('documentDetailUi.actionSubmitted'),
    approved: t('documentDetailUi.actionApproved'),
    published: t('documentDetailUi.actionPublished'),
    reopened: t('documentDetailUi.actionReopened'),
    retired: t('documentDetailUi.actionRetired'),
    returned: t('documentDetailUi.actionReturned')
  };

  const diffStatusLabels = {
    added: t('documentDetailUi.diffAdded'),
    removed: t('documentDetailUi.diffRemoved'),
    modified: t('documentDetailUi.diffModified'),
    unchanged: t('documentDetailUi.diffUnchanged')
  };
  const openFindings = review?.findings || data.findings || [];

  const tabs = [
    { key: 'content', label: t('documentDetail.tabContent'), count: data.sections.length },
    ...(data.flow ? [{ key: 'flow', label: t('documentDetail.processFlow') }] : []),
    { key: 'review', label: t('documentDetail.tabQuality'), count: openFindings.length || undefined },
    ...(simple ? [] : [{ key: 'traceability', label: t('documentDetail.tabTraceability'), count: data.controls.length || undefined }]),
    { key: 'history', label: t('documentDetail.tabHistory'), count: data.versions.length },
    { key: 'comments', label: t('documentDetail.tabComments'), count: data.comments.length || undefined }
  ];

  return (
    <>
      <div className="breadcrumb">
        <Link to="/documents">{t('documentDetailUi.documents')}</Link><IconChevronRight width={12} height={12} />
        <span>{labels.docType(doc.doc_type, doc.doc_type_label)}</span><IconChevronRight width={12} height={12} />
        <span className="mono">{doc.reference}</span>
      </div>

      <div className="page-head">
        <div className="page-head-text">
          <div className="row-tight" style={{ marginBottom: 5 }}>
            <span className="ref-tag">{doc.reference}</span>
            <StatusBadge status={doc.status} />
            <Badge tone="neutral">v{doc.version}</Badge>
            <Badge tone={doc.classification === 'public' ? 'neutral' : doc.classification === 'internal' ? 'info' : 'critical'}>
              {classificationLabel(t, doc.classification)}
            </Badge>
            <ProvenanceTag provenance={doc.provenance} />
          </div>
          <h1 className="page-title">{doc.title}</h1>
          <p className="page-sub">
            {labels.domain(doc.domain_key, doc.domain_label)} · {t('documentDetailUi.ownerLine', { name: doc.owner_name || t('documentDetailUi.unassigned') })}
            {doc.approver_name ? ` · ${t('documentDetailUi.approverLine', { name: doc.approver_name })}` : ''}
            {doc.review_date ? ` · ${t('documentDetailUi.reviewDueLine', { date: formatDate(doc.review_date) })}` : ''}
          </p>
        </div>
        <div className="page-actions">
          <div className="btn-group">
            <button className="btn" onClick={() => setExportFormat('docx')} {...tipProps(hint('hints.document.word'))}><IconDownload />{t('documentDetail.word')}</button>
            {data.flow && (
              <button className="btn" onClick={() => exportAs('pptx')}
                title={t('documentDetail.powerpointHint')}>
                <IconDownload />{t('documentDetail.powerpoint')}
              </button>
            )}
            <button className="btn" onClick={() => setExportFormat('pdf')} {...tipProps(hint('hints.document.pdf'))}>PDF</button>
            {doc.generation_meta?.kind === 'mbss' && (
              <button className="btn" title={t('mbss.checklist')} onClick={async () => {
                try { await api.download(`/export/mbss/${id}.xlsx`); } catch (err) { toast.error(t('common.exportFailed'), err.message); }
              }}>Excel</button>
            )}
          </div>
          {can('ai:use') && (
            <button className="btn" onClick={runReview} disabled={reviewBusy} {...tipProps(hint('hints.document.reviewWithAi'))}>
              {reviewBusy ? <span className="spinner" style={{ width: 13, height: 13 }} /> : <IconSparkles />}
              {t('documentDetail.reviewWithAi')}
            </button>
          )}
          {can('document:update') && <button className="btn" onClick={() => setPropsOpen(true)} {...tipProps(hint('hints.document.properties'))}><IconEdit />{t('documentDetail.properties')}</button>}
          {transitions.filter((tr) => tr.allowed).map((tr) => (
            <button key={tr.to} className={`btn ${tr.to === 'published' || tr.to === 'approved' ? 'btn-primary' : ''}`}
              onClick={() => setTransitionTarget(tr)} {...tipProps(hint(`hints.transition.${tr.to}`))}>
              {tr.to === 'approved' ? <IconCheck /> : null}{tr.to === 'draft' ? t('documentDetailUi.returnToDraft') : transitionLabel(tr)}
            </button>
          ))}
        </div>
      </div>

      {doc.generation_meta?.updateAvailable && (
        // The platform's content has improved since this controlled document
        // was approved. Its text does not change on its own; applying the
        // update opens a revision that is approved like any other.
        <div className="callout" data-callout="note">
          <strong>{t('documentDetailUi.updateTitle')}</strong>
          <p>{t('documentDetailUi.updateBody')}</p>
          {can('document:update') && ['published', 'draft', 'under_review', 'under_revision'].includes(doc.status) && (
            <button className="btn btn-primary btn-sm" onClick={async () => {
              try {
                const res = await api.post(`/documents/${id}/refresh`, {});
                toast.success(t('documentDetailUi.updateApplied'), t('documentDetailUi.updateAppliedBody', { count: res.changed }));
                reload();
              } catch (err) { toast.error(t('documentDetailUi.updateFailed'), err.message); }
            }}>{t('documentDetailUi.updateApply')}</button>
          )}
        </div>
      )}

      {doc.language && doc.language !== language && (() => {
        // The reader works in one language and this document is in the other.
        const counterpart = (data.otherLanguages || []).find((d) => d.language === language);
        const languageName = t(language === 'ar' ? 'documentDetailUi.languageArabic' : 'documentDetailUi.languageEnglish');
        return counterpart ? (
          <div className="callout" data-callout="note">
            <strong>{t('documentDetailUi.inOtherLanguageTitle')}</strong>
            <p style={{ marginBottom: 0 }}>
              {t('documentDetailUi.inOtherLanguageBody', { language: languageName, reference: counterpart.reference })}{' '}
              <Link to={`/documents/${counterpart.id}`}>{t('documentDetailUi.openVersion', { language: languageName })}</Link>
            </p>
          </div>
        ) : (
          <div className="callout" data-callout="note">
            <strong>{t('documentDetailUi.noVersionTitle')}</strong>
            <p style={{ marginBottom: 0 }}>{t('documentDetailUi.noVersionBody')}</p>
          </div>
        );
      })()}

      {doc.status === 'published' && reviewDays !== null && reviewDays < 0 && (
        <div className="callout" data-callout="warning">
          <strong>{t('documentDetail.overdue')}</strong>
          <p style={{ marginBottom: 0 }}>
            {t('documentDetailUi.overdueBody', {
              days: t('documentDetailUi.overdueDays', { count: Math.abs(reviewDays) }),
              date: formatDate(doc.review_date)
            })}
          </p>
        </div>
      )}

      {doc.status === 'published' && can('document:update') && (
        <div className="callout" data-callout="note">
          <strong>{t('documentDetail.readOnly')}</strong>
          <p style={{ marginBottom: 0 }}>{t('documentDetailUi.readOnlyBody')}</p>
        </div>
      )}

      {data.bilingual && (
        <div className="bilingual-bar">
          <span>
            <strong>{t('bilingual.title')}</strong>{' '}
            <span className="muted">
              {data.bilingual.pending + data.bilingual.pendingInCounterpart > 0
                ? t('bilingual.pendingCount', { count: data.bilingual.pending + data.bilingual.pendingInCounterpart })
                : t('bilingual.inStep')}
            </span>
          </span>
          <span className="row-tight">
            <Link className="btn btn-ghost btn-sm" to={`/documents/${data.bilingual.counterpartId}`}>
              {t('documentDetailUi.openVersion', { language: t(data.bilingual.language === 'ar' ? 'documentDetailUi.languageArabic' : 'documentDetailUi.languageEnglish') })}
            </Link>
            <label className="checkbox-chip on" style={{ cursor: 'pointer' }} {...tipProps(hint('hints.document.bothLanguages'))}>
              <input type="checkbox" checked={sideBySide}
                onChange={(e) => {
                  setSideBySide(e.target.checked);
                  try { localStorage.setItem('autgrc.sideBySide', e.target.checked ? '1' : '0'); } catch { /* per-viewer convenience only */ }
                }} />
              {t('bilingual.sideBySide')}
            </label>
          </span>
        </div>
      )}

      <Card flush>
        <Tabs tabs={tabs} active={tab} onChange={setTab} />

        {tab === 'content' && (
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) 208px', gap: 20, padding: 18 }}>
            <div className="doc-surface" style={{ padding: 0, border: 'none', background: 'none' }}>
              {data.sections.map((section, i) => (
                <section key={section.id} id={`section-${section.section_key}`}
                  className={`doc-section ${section.exported === 0 ? 'doc-section-hidden' : ''}`}>
                  <div className="doc-section-head">
                    <span className="doc-section-num">{i + 1}</span>
                    {renaming?.id === section.id ? (
                      <span className="row-tight" style={{ flex: 1 }}>
                        <input className="input" autoFocus value={renaming.heading} aria-label={t('documentDetailUi.sectionHeading')}
                          onChange={(e) => setRenaming({ ...renaming, heading: e.target.value })}
                          onKeyDown={(e) => { if (e.key === 'Enter') saveHeading(); if (e.key === 'Escape') setRenaming(null); }} />
                        <button className="btn btn-primary btn-sm" onClick={saveHeading}><IconCheck width={13} height={13} /></button>
                        <button className="btn btn-ghost btn-sm" onClick={() => setRenaming(null)}><IconX width={13} height={13} /></button>
                      </span>
                    ) : <h3>{section.heading}</h3>}
                    {section.exported === 0 && <Badge tone="neutral">{t('documentDetailUi.hiddenFromFile')}</Badge>}
                    <ProvenanceTag provenance={section.provenance} />
                    {section.sync_status === 'needs_translation' && <Badge tone="warning">{t('bilingual.needsTranslation')}</Badge>}
                    {section.sync_status === 'machine_translated' && <Badge tone="info">{t('bilingual.machineTranslated')}</Badge>}
                    {editable && editing !== section.id && renaming?.id !== section.id && (
                      <span className="doc-section-tools">
                        <button className="btn btn-ghost btn-sm" onClick={() => setEditing(section.id)}>
                          <IconEdit width={13} height={13} />{t('documentDetailUi.edit')}
                        </button>
                        <button className="btn btn-ghost btn-sm btn-icon" title={t('documentDetailUi.renameSection')} aria-label={t('documentDetailUi.renameSection')}
                          onClick={() => setRenaming({ id: section.id, heading: section.heading })}>Aa</button>
                        <button className="btn btn-ghost btn-sm btn-icon" disabled={i === 0} title={t('documentDetailUi.moveUp')} aria-label={t('documentDetailUi.moveUp')}
                          onClick={() => moveSection(i, -1)}><IconArrowDown width={13} height={13} style={{ transform: 'rotate(180deg)' }} /></button>
                        <button className="btn btn-ghost btn-sm btn-icon" disabled={i === data.sections.length - 1} title={t('documentDetailUi.moveDown')} aria-label={t('documentDetailUi.moveDown')}
                          onClick={() => moveSection(i, 1)}><IconArrowDown width={13} height={13} /></button>
                        <button className="btn btn-ghost btn-sm btn-icon"
                          title={section.exported === 0 ? t('documentDetailUi.showInFile') : t('documentDetailUi.hideFromFile')}
                          aria-label={section.exported === 0 ? t('documentDetailUi.showInFile') : t('documentDetailUi.hideFromFile')}
                          aria-pressed={section.exported === 0}
                          onClick={() => changeStructure(() => api.put(`/documents/${id}/sections/${section.id}`, { exported: section.exported === 0 }),
                            section.exported === 0 ? t('documentDetailUi.shownInFileToast') : t('documentDetailUi.hiddenFromFileToast'))}>
                          <IconEye width={13} height={13} />
                        </button>
                        {!section.locked && (
                          <button className="btn btn-ghost btn-sm btn-icon" title={t('documentDetailUi.removeSection')} aria-label={t('documentDetailUi.removeSection')}
                            onClick={() => setRemoving(section)}><IconTrash width={13} height={13} /></button>
                        )}
                      </span>
                    )}
                  </div>

                  {(() => {
                    const own = (
                      <>
                    {editing === section.id ? (
                      <RichTextEditor
                        value={section.body}
                        busy={aiBusy}
                        onCancel={() => setEditing(null)}
                        onSave={(html) => saveSection(section.id, html)}
                        aiActions={can('ai:use') ? [
                          { label: t('documentDetailUi.aiImprove'), title: t('documentDetailUi.aiImproveTitle'), run: (html) => aiRewrite(html, 'improve') },
                          { label: t('documentDetailUi.aiFormalise'), title: t('documentDetailUi.aiFormaliseTitle'), run: (html) => aiRewrite(html, 'formalise') },
                          { label: t('documentDetailUi.aiShorten'), title: t('documentDetailUi.aiShortenTitle'), run: (html) => aiRewrite(html, 'shorten') }
                        ] : undefined}
                      />
                    ) : (
                      <>
                        <Prose html={section.body} />
                        {section.source_refs?.length > 0 && (
                          <details style={{ marginTop: 8 }}>
                            <summary className="tiny muted" style={{ cursor: 'pointer' }}>
                              {t('documentDetailUi.sourceRefCount', { count: section.source_refs.length })}
                            </summary>
                            <div className="row-tight" style={{ marginTop: 6, flexWrap: 'wrap' }}>
                              {section.source_refs.filter((r) => r.type === 'framework').map((r, j) => (
                                <span key={j} className="pill mono">{r.framework} {r.ref}</span>
                              ))}
                              {section.source_refs.filter((r) => r.type === 'parameter').map((r, j) => (
                                <span key={`p${j}`} className="pill">{t('documentDetailUi.valueRef', { name: r.name })}</span>
                              ))}
                            </div>
                          </details>
                        )}
                      </>
                    )}
                      </>
                    );
                    const other = sideBySide && counterpartData ? counterpartData.sections.find((x) => x.section_key === section.section_key) : null;
                    if (!sideBySide || !counterpartData) return own;
                    const otherLang = counterpartData.document.language;
                    return (
                      <div className="bilingual-grid">
                        <div className="bilingual-col" lang={doc.language} dir={doc.language === 'ar' ? 'rtl' : 'ltr'}>
                          <div className="bilingual-label">{t(doc.language === 'ar' ? 'documentDetailUi.languageArabic' : 'documentDetailUi.languageEnglish')}</div>
                          {own}
                        </div>
                        <div className="bilingual-col" lang={otherLang} dir={otherLang === 'ar' ? 'rtl' : 'ltr'}>
                          <div className="bilingual-label">
                            {t(otherLang === 'ar' ? 'documentDetailUi.languageArabic' : 'documentDetailUi.languageEnglish')}
                            {other?.sync_status === 'needs_translation' && <Badge tone="warning">{t('bilingual.needsTranslation')}</Badge>}
                            {other?.sync_status === 'machine_translated' && <Badge tone="info">{t('bilingual.machineTranslated')}</Badge>}
                            {editable && editingCounterpart !== section.section_key && (
                              <button className="btn btn-ghost btn-sm" onClick={() => setEditingCounterpart(section.section_key)}>
                                <IconEdit width={13} height={13} />{t('documentDetailUi.edit')}
                              </button>
                            )}
                          </div>
                          {editingCounterpart === section.section_key ? (
                            <RichTextEditor
                              value={other?.body || ''}
                              busy={aiBusy}
                              onCancel={() => setEditingCounterpart(null)}
                              onSave={(html) => saveCounterpart(section.id, html)}
                              aiActions={can('ai:use') ? [
                                { label: t('bilingual.translateFromOther'), title: t('bilingual.translateFromOtherTitle'), run: () => translateSection(section.id, section.body) }
                              ] : undefined}
                            />
                          ) : other?.body
                            ? <Prose html={other.body} />
                            : <p className="muted tiny">{t('bilingual.empty')}</p>}
                        </div>
                      </div>
                    );
                  })()}
                  {editable && (
                    <AddSectionRow open={adding === section.id} heading={newHeading} onHeading={setNewHeading}
                      onOpen={() => { setAdding(section.id); setNewHeading(''); }} onCancel={() => setAdding(null)} onAdd={addSection} />
                  )}
                </section>
              ))}
              {editable && !data.sections.length && (
                <AddSectionRow open={adding === 'start'} heading={newHeading} onHeading={setNewHeading}
                  onOpen={() => { setAdding('start'); setNewHeading(''); }} onCancel={() => setAdding(null)} onAdd={addSection} />
              )}
            </div>

            <nav className="doc-toc" aria-label={t('documentDetail.sectionNavigation')}>
              <div className="nav-group-label" style={{ color: 'var(--text-faint)', padding: '0 0 6px' }}>{t('documentDetail.onThisPage')}</div>
              {data.sections.map((s, i) => (
                <a key={s.id} href={`#section-${s.section_key}`}>{i + 1}. {s.heading}</a>
              ))}
            </nav>
          </div>
        )}

        {tab === 'flow' && data.flow && (
          <div style={{ padding: 18 }}>
            <div className="stack">
              <div>
                <h3 style={{ marginBottom: 4 }}>{data.flow.title}</h3>
                <p className="muted small">{t('documentDetail.swimlaneCaption')}</p>
              </div>
              {/* The flow belongs to the document: its branch labels and its
                  direction follow the language the document was approved in,
                  not the language the reader happens to be using. */}
              <FlowDiagram
                steps={data.flow.steps}
                lanes={data.flow.lanes}
                rows={data.flow.rows}
                params={params}
                rtl={doc.language === 'ar'}
                language={doc.language}
              />
              <div>
                <h4 style={{ marginBottom: 8 }}>{t('documentDetail.decisionPoints')}</h4>
                <DecisionList steps={data.flow.steps} params={params} language={doc.language} />
              </div>
            </div>
          </div>
        )}

        {tab === 'review' && (
          <div style={{ padding: 18 }}>
            {quality?.scorecard && (
              <Card title={t('scorecard.title')} subtitle={t('scorecard.liveSubtitle', { score: quality.score.score })} className="card-gap-b">
                <Scorecard scorecard={quality.scorecard} onFix={fixFinding} live documentId={id} />
              </Card>
            )}
            {!review && !openFindings.length && (
              <Empty icon={IconSparkles} title={t('documentDetailUi.noReviewTitle')}
                action={can('ai:use') ? <button className="btn btn-primary" onClick={runReview} disabled={reviewBusy}><IconSparkles />{t('documentDetail.reviewWithAi')}</button> : null}>
                {t('documentDetailUi.noReviewBody')}
              </Empty>
            )}

            {(review || openFindings.length > 0) && (
              <div className="stack">
                {review && (
                  <div className="between" style={{ padding: 14, border: '1px solid var(--border)', borderRadius: 9 }}>
                    <ScoreRing score={review.score.score} />
                    <div style={{ flex: 1, minWidth: 220 }}>
                      <div className="strong">{t('documentDetail.readinessScore')}</div>
                      <p className="small muted" style={{ marginBottom: 6 }}>{review.summary}</p>
                      <div className="row-tight">
                        {Object.entries(review.score.bySeverity || {}).map(([sev, n]) => (
                          <Badge key={sev} tone={sev === 'critical' ? 'critical' : sev === 'high' ? 'danger' : sev === 'medium' ? 'warn' : 'neutral'}>
                            {n} {labels.rating(sev)}
                          </Badge>
                        ))}
                      </div>
                    </div>
                    <div className="stack-sm" style={{ alignItems: 'flex-end' }}>
                      <span className="tiny muted">{t('documentDetailUi.engineLine', { engine: review.provider === 'anthropic' ? `Claude (${review.model})` : t('documentDetailUi.builtInEngineLower') })}</span>
                      <button className="btn btn-sm" onClick={runReview} disabled={reviewBusy}><IconRefresh width={13} height={13} />{t('documentDetail.rerun')}</button>
                    </div>
                  </div>
                )}


                {openFindings.length === 0 ? (
                  <Empty icon={IconCheck} title={t('documentDetailUi.noFindingsTitle')} >{t('documentDetailUi.noFindingsBody')}</Empty>
                ) : (
                  <div className="stack-sm">
                    {openFindings.map((f, i) => (
                      <FindingCard key={f.id || i} finding={f} canManage={can('finding:write')}
                        onStatusChange={async (finding, status) => {
                          try {
                            await api.patch(`/findings/${finding.id}`, { status });
                            toast.success(t('documentDetailUi.findingUpdated'), labels.findingStatus(status, titleCase(status)));
                            setReview((r) => (r ? { ...r, findings: r.findings.filter((x) => x.id !== finding.id) } : r));
                            reload();
                          } catch (err) { toast.error(t('documentDetailUi.updateFailed'), err.message); }
                        }} />
                    ))}
                  </div>
                )}
              </div>
            )}

            <div style={{ marginTop: 18 }}>
              <AssessmentPanel documentId={id} showEngine={false} />
            </div>
          </div>
        )}

        {tab === 'traceability' && (
          <div style={{ padding: 18 }} className="stack">
            <Card title={t('documentDetailUi.relatedDocuments')} flush>
              {data.links.length || data.backlinks.length ? (
                <div className="table-wrap">
                  <table className="data">
                    <thead><tr><th>{t('documentDetail.direction')}</th><th>{t('documentDetail.relationship')}</th><th>{t('documentDetailUi.colDocument')}</th><th>{t('documentDetailUi.colStatus')}</th></tr></thead>
                    <tbody>
                      {data.links.map((l) => (
                        <tr key={`o-${l.id}`}>
                          <td><Badge tone="neutral">{t('documentDetail.outbound')}</Badge></td>
                          <td className="small">{labels.linkType(l.link_type)}</td>
                          <td><Link to={`/documents/${l.to_id}`}><span className="ref-tag">{l.reference}</span> {l.title}</Link></td>
                          <td><StatusBadge status={l.status} /></td>
                        </tr>
                      ))}
                      {data.backlinks.map((l) => (
                        <tr key={`i-${l.id}`}>
                          <td><Badge tone="info">{t('documentDetail.inbound')}</Badge></td>
                          <td className="small">{labels.linkType(l.link_type)}</td>
                          <td><Link to={`/documents/${l.from_id}`}><span className="ref-tag">{l.reference}</span> {l.title}</Link></td>
                          <td><StatusBadge status={l.status} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <div className="card-body"><Empty icon={IconLink} title={t('documentDetailUi.noRelationships')} /></div>}
            </Card>

            <Card title={t('documentDetailUi.implementingControls')} flush>
              <DataTable
                columns={[
                  { key: 'control_id', header: t('documentDetailUi.colControlId'), nowrap: true, render: (c) => <span className="mono">{c.control_id}</span> },
                  { key: 'name', header: t('documentDetailUi.colControl') },
                  { key: 'control_type', header: t('documentDetailUi.colType'), nowrap: true, render: (c) => <Badge tone="neutral">{labels.controlType(c.control_type)}</Badge> },
                  { key: 'risk_rating', header: t('documentDetailUi.colRisk'), nowrap: true, render: (c) => <Badge tone={c.risk_rating === 'critical' ? 'critical' : c.risk_rating === 'high' ? 'danger' : c.risk_rating === 'medium' ? 'warn' : 'ok'}>{labels.rating(c.risk_rating, titleCase(c.risk_rating))}</Badge> }
                ]}
                rows={data.controls}
                onRowClick={() => navigate('/controls')}
                empty={<Empty icon={IconShield} title={t('documentDetailUi.noControlsTitle')} >{t('documentDetailUi.noControlsBody')}</Empty>}
              />
            </Card>

            {doc.generation_meta && (
              <Card title={t('documentDetailUi.generationRecord')} subtitle={t('documentDetailUi.generationRecordSubtitle')}>
                <dl className="definition">
                  <dt>{t('documentDetail.engine')}</dt><dd>{doc.generation_meta.provider === 'anthropic' ? 'Claude' : doc.generation_meta.provider === 'import' ? t('documentDetailUi.importedDocument') : t('documentDetailUi.builtInEngine')}</dd>
                  <dt>{t('documentDetail.generated')}</dt><dd>{formatDate(doc.generation_meta.generatedAt || doc.created_at, { withTime: true })}</dd>
                  <dt>{t('documentDetail.sources')}</dt><dd>{doc.generation_meta.frameworks?.length ? doc.generation_meta.frameworks.join(', ') : <span className="muted">{t('documentDetail.noneSelected')}</span>}</dd>
                </dl>
                {doc.generation_meta.assumptions?.length > 0 && (
                  <>
                    <div className="divider" />
                    <h4 style={{ marginBottom: 8 }}>{t('documentDetail.assumptions')}</h4>
                    <div className="stack-sm">
                      {doc.generation_meta.assumptions.map((a, i) => (
                        <div key={i} className="evidence-quote">
                          <div className="evidence-quote-label">{a.field}</div>
                          {a.assumption}
                          <div className="tiny muted" style={{ marginTop: 4 }}>{a.impact}</div>
                        </div>
                      ))}
                    </div>
                  </>
                )}
                {doc.generation_meta.parameters && (
                  <>
                    <div className="divider" />
                    <h4 style={{ marginBottom: 8 }}>{t('documentDetail.agreedValues')}</h4>
                    <dl className="definition">
                      {Object.entries(doc.generation_meta.parameters)
                        .filter(([k]) => k !== 'orgName')
                        .map(([k, v]) => (
                          <div key={k} style={{ display: 'contents' }}>
                            <dt>{titleCase(k.replace(/([A-Z])/g, ' $1'))}</dt><dd>{String(v)}</dd>
                          </div>
                        ))}
                    </dl>
                  </>
                )}
              </Card>
            )}
          </div>
        )}

        {tab === 'history' && (
          <div style={{ padding: 18 }} className="stack">
            <Card title={t('documentDetailUi.approvalHistory')} flush>
              <DataTable
                columns={[
                  { key: 'action', header: t('documentDetailUi.colAction'), nowrap: true, render: (a) => <Badge tone={a.action === 'approved' || a.action === 'published' ? 'ok' : a.action === 'retired' ? 'neutral' : 'info'}>{approvalActionLabels[a.action] || titleCase(a.action)}</Badge> },
                  { key: 'from', header: t('documentDetailUi.colTransition'), nowrap: true, render: (a) => <span className="small muted">{labels.status(a.from_status, titleCase(a.from_status))} → {labels.status(a.to_status, titleCase(a.to_status))}</span> },
                  { key: 'actor_name', header: t('documentDetailUi.colBy'), nowrap: true, render: (a) => <>{a.actor_name}<div className="cell-sub">{labels.role(a.actor_role, titleCase(a.actor_role))}</div></> },
                  { key: 'comment', header: t('documentDetailUi.colComment'), render: (a) => a.comment || <span className="muted">—</span> },
                  { key: 'created_at', header: t('documentDetailUi.colWhen'), nowrap: true, render: (a) => <span className="small">{formatDate(a.created_at, { withTime: true })}</span> }
                ]}
                rows={data.approvals}
                empty={<Empty icon={IconHistory} title={t('documentDetailUi.noApprovalActivity')} />}
              />
            </Card>

            <Card title={t('documentDetailUi.versionHistory')} flush
              actions={data.versions.length > 1 ? <span className="tiny muted">{t('documentDetailUi.selectVersionHint')}</span> : null}>
              <DataTable
                columns={[
                  { key: 'version', header: t('documentDetailUi.colVersion'), nowrap: true, render: (v) => <span className="mono strong">{v.version}</span> },
                  { key: 'change_type', header: t('documentDetailUi.colType'), nowrap: true, render: (v) => <Badge tone="neutral">{labels.changeType(v.change_type)}</Badge> },
                  { key: 'change_note', header: t('documentDetailUi.colChangeNote'), render: (v) => v.change_note || <span className="muted">—</span> },
                  { key: 'author_name', header: t('documentDetailUi.colAuthor'), nowrap: true },
                  { key: 'created_at', header: t('documentDetailUi.colWhen'), nowrap: true, render: (v) => <span className="small">{formatDate(v.created_at, { withTime: true })}</span> },
                  {
                    key: 'actions', header: '', nowrap: true, render: (v) => (
                      <button className="btn btn-sm" onClick={async (e) => {
                        e.stopPropagation();
                        try { setCompare(await api.get(`/documents/${id}/compare?from=${v.id}`)); }
                        catch (err) { toast.error(t('documentDetailUi.comparisonFailed'), err.message); }
                      }}>{t('documentDetail.compare')}</button>
                    )
                  }
                ]}
                rows={data.versions}
                empty={<Empty icon={IconHistory} title={t('documentDetailUi.noVersions')} />}
              />
            </Card>
          </div>
        )}

        {tab === 'comments' && (
          <div style={{ padding: 18 }} className="stack">
            {can('comment:write') && (
              <Card>
                <Field label={t('documentDetail.addComment')}>
                  <textarea className="textarea" value={comment} onChange={(e) => setComment(e.target.value)}
                    placeholder={t('documentDetailUi.commentPlaceholder')} />
                </Field>
                <button className="btn btn-primary btn-sm" disabled={!comment.trim()} onClick={async () => {
                  try {
                    await api.post(`/documents/${id}/comments`, { body: comment });
                    setComment('');
                    toast.success(t('documentDetailUi.commentAdded'));
                    reload();
                  } catch (err) { toast.error(t('documentDetailUi.couldNotAddComment'), err.message); }
                }}><IconComment width={13} height={13} />{t('documentDetail.postComment')}</button>
              </Card>
            )}
            {data.comments.length ? (
              <div className="stack-sm">
                {data.comments.map((c) => (
                  <div key={c.id} className="card" style={{ padding: 12 }}>
                    <div className="between">
                      <div className="row-tight">
                        <span className="avatar" style={{ width: 24, height: 24, fontSize: 10 }}>
                          {(c.author_name || '?').split(' ').map((w) => w[0]).slice(0, 2).join('')}
                        </span>
                        <span className="strong small">{c.author_name}</span>
                        <span className="tiny muted">{relativeTime(c.created_at)}</span>
                        {c.resolved ? <Badge tone="ok">{t('documentDetail.resolved')}</Badge> : null}
                      </div>
                      {can('comment:write') && !c.resolved && (
                        <button className="btn btn-ghost btn-sm" onClick={async () => {
                          await api.patch(`/documents/${id}/comments/${c.id}`, { resolved: true });
                          reload();
                        }}><IconCheck width={12} height={12} />{t('documentDetail.resolve')}</button>
                      )}
                    </div>
                    <p style={{ marginTop: 6, marginBottom: 0 }}>{c.body}</p>
                  </div>
                ))}
              </div>
            ) : <Empty icon={IconComment} title={t('documentDetailUi.noCommentsTitle')} >{t('documentDetailUi.noCommentsBody')}</Empty>}
          </div>
        )}
      </Card>

      {/* ------------------------------------------------------ dialogs -- */}

      <Modal open={Boolean(transitionTarget)} onClose={() => { setTransitionTarget(null); setPendingFix(null); }}
        title={t('documentDetailUi.moveTo', { status: transitionTarget?.label ? labels.status(transitionTarget.to, transitionTarget.label) : '' })}
        footer={
          <>
            <button className="btn" onClick={() => { setTransitionTarget(null); setPendingFix(null); }}>{t('documentDetailUi.cancel')}</button>
            <button className="btn btn-primary" onClick={applyTransition}>{t('documentDetailUi.confirm')}</button>
          </>
        }>
        <p className="muted small">
          {transitionTarget?.to === 'approved' && t('documentDetailUi.explainApproved')}
          {transitionTarget?.to === 'published' && t('documentDetailUi.explainPublished')}
          {transitionTarget?.to === 'under_review' && t('documentDetailUi.explainUnderReview')}
          {transitionTarget?.to === 'retired' && t('documentDetailUi.explainRetired')}
          {transitionTarget?.to === 'under_revision' && t('documentDetailUi.explainUnderRevision')}
          {transitionTarget?.to === 'draft' && t('documentDetailUi.explainDraft')}
        </p>
        <Field label={t('documentDetail.addComment')} hint={t('documentDetailUi.recordedInHistory')}>
          <textarea className="textarea" value={transitionNote} onChange={(e) => setTransitionNote(e.target.value)} />
        </Field>
      </Modal>

      <PropertiesModal open={propsOpen} onClose={() => setPropsOpen(false)} doc={doc}
        directory={directory || []} onSaved={() => { setPropsOpen(false); reload(); }}
        onDelete={() => { setPropsOpen(false); setConfirmDelete(true); }} canDelete={can('document:delete')} />

      <ExportDialog format={exportFormat} onClose={() => setExportFormat(null)} onExport={exportAs}
        hiddenSections={data.sections.filter((x) => x.exported === 0).length} />

      <ConfirmDialog open={Boolean(removing)} onClose={() => setRemoving(null)} danger
        title={t('documentDetailUi.removeSectionTitle')} confirmLabel={t('documentDetailUi.removeSection')}
        message={t('documentDetailUi.removeSectionMessage', { heading: removing?.heading || '' })}
        onConfirm={async () => {
          await changeStructure(() => api.del(`/documents/${id}/sections/${removing.id}`), t('documentDetailUi.sectionRemoved'));
          setRemoving(null);
        }} />

      <ConfirmDialog open={confirmDelete} onClose={() => setConfirmDelete(false)} danger
        title={t('documentDetailUi.deleteTitle')} confirmLabel={t('documentDetailUi.delete')}
        message={t('documentDetailUi.deleteMessage', { reference: doc.reference })}
        onConfirm={async () => {
          try {
            await api.del(`/documents/${id}`);
            toast.success(t('documentDetailUi.documentDeleted'));
            navigate('/documents');
          } catch (err) { toast.error(t('documentDetailUi.deleteFailed'), err.message); }
        }} />

      <Drawer open={Boolean(compare)} onClose={() => setCompare(null)} wide
        title={t('documentDetailUi.compareTitle', { version: compare?.from?.version || '' })}>
        {compare && (
          <div className="stack-sm">
            <p className="small muted">
              {t('documentDetailUi.compareIntro', { version: compare.from.version, author: compare.from.author, date: formatDate(compare.from.created_at) })}
            </p>
            {compare.sections.map((s) => (
              <div key={s.section_key} className="card" style={{ padding: 12 }}>
                <div className="row-tight" style={{ marginBottom: s.diff ? 8 : 0 }}>
                  <span className="strong small">{s.heading}</span>
                  <Badge tone={s.status === 'unchanged' ? 'neutral' : s.status === 'added' ? 'ok' : s.status === 'removed' ? 'danger' : 'warn'}>
                    {diffStatusLabels[s.status] || titleCase(s.status)}
                  </Badge>
                </div>
                {s.diff && (
                  <div className="mono tiny" style={{ display: 'grid', gap: 2 }}>
                    {s.diff.filter((d) => d.type !== 'same').slice(0, 30).map((d, i) => (
                      <div key={i} style={{
                        padding: '3px 7px', borderRadius: 3,
                        background: d.type === 'added' ? 'var(--ok-soft)' : 'var(--danger-soft)',
                        color: d.type === 'added' ? 'var(--ok)' : 'var(--danger)'
                      }}>
                        <span style={{ fontWeight: 700, marginInlineEnd: 6 }}>{d.type === 'added' ? '+' : '−'}</span>{d.text}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </Drawer>
    </>
  );
}

function PropertiesModal({ open, onClose, doc, directory, onSaved, onDelete, canDelete }) {
  const { t } = useI18n();
  const labels = useLabels();
  const toast = useToast();
  const [form, setForm] = useState({});
  useEffect(() => {
    if (!open) return;
    setForm({
      title: doc.title, summary: doc.summary || '', classification: doc.classification,
      owner_id: doc.owner_id || '', approver_id: doc.approver_id || '',
      effective_date: doc.effective_date || '', review_date: doc.review_date || ''
    });
  }, [open, doc]);

  return (
    <Modal open={open} onClose={onClose} title={t('documentDetailUi.propertiesTitle')} size="modal-lg"
      footer={
        <>
          {canDelete && doc.status !== 'published' && (
            <button className="btn btn-ghost" style={{ marginInlineEnd: 'auto', color: 'var(--danger)' }} onClick={onDelete}>
              <IconTrash width={13} height={13} />{t('documentDetailUi.deleteDocument')}
            </button>
          )}
          <button className="btn" onClick={onClose}>{t('documentDetailUi.cancel')}</button>
          <button className="btn btn-primary" onClick={async () => {
            try {
              await api.patch(`/documents/${doc.id}`, {
                ...form,
                owner_id: form.owner_id || null,
                approver_id: form.approver_id || null,
                effective_date: form.effective_date || null,
                review_date: form.review_date || null
              });
              toast.success(t('documentDetailUi.propertiesUpdated'));
              onSaved();
            } catch (err) { toast.error(t('documentDetailUi.updateFailed'), err.message); }
          }}>{t('documentDetail.saveChanges')}</button>
        </>
      }>
      <Field label={t('documentDetail.docTitle')} required>
        <input className="input" value={form.title || ''} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} />
      </Field>
      <Field label={t('documentDetail.summary')}>
        <textarea className="textarea" value={form.summary || ''} onChange={(e) => setForm((f) => ({ ...f, summary: e.target.value }))} />
      </Field>
      <div className="field-row">
        <Field label={t('documentDetail.documentOwner')} hint={t('documentDetailUi.ownerHint')}>
          <Select value={form.owner_id} onChange={(v) => setForm((f) => ({ ...f, owner_id: v }))} placeholder={t('documentDetailUi.unassignedOption')}
            options={directory.map((u) => ({ value: u.id, label: `${u.name} — ${u.job_title || labels.role(u.role)}` }))} />
        </Field>
        <Field label={t('documentDetail.approver')}>
          <Select value={form.approver_id} onChange={(v) => setForm((f) => ({ ...f, approver_id: v }))} placeholder={t('documentDetailUi.unassignedOption')}
            options={directory.filter((u) => ['approver', 'admin'].includes(u.role)).map((u) => ({ value: u.id, label: `${u.name} — ${u.job_title || labels.role(u.role)}` }))} />
        </Field>
      </div>
      <div className="field-row">
        <Field label={t('documentDetail.classification')}>
          <Select value={form.classification} onChange={(v) => setForm((f) => ({ ...f, classification: v }))}
            options={['public', 'internal', 'confidential', 'secret', 'top_secret'].map((v) => ({ value: v, label: classificationLabel(t, v) }))} />
        </Field>
        <Field label={t('documentDetail.effectiveDate')}>
          <input className="input" type="date" value={form.effective_date || ''} onChange={(e) => setForm((f) => ({ ...f, effective_date: e.target.value }))} />
        </Field>
        <Field label={t('documentDetail.reviewDate')}>
          <input className="input" type="date" value={form.review_date || ''} onChange={(e) => setForm((f) => ({ ...f, review_date: e.target.value }))} />
        </Field>
      </div>
    </Modal>
  );
}

/** Between sections: a quiet "add a section here" that opens to a heading field. */
function AddSectionRow({ open, heading, onHeading, onOpen, onCancel, onAdd }) {
  const { t } = useI18n();
  if (!open) {
    return (
      <div className="doc-section-add">
        <button className="btn btn-ghost btn-sm" onClick={onOpen}><IconPlus width={12} height={12} />{t('documentDetailUi.addSectionHere')}</button>
      </div>
    );
  }
  return (
    <div className="doc-section-add open row-tight">
      <input className="input" autoFocus placeholder={t('documentDetailUi.newSectionHeading')} value={heading}
        aria-label={t('documentDetailUi.newSectionHeading')}
        onChange={(e) => onHeading(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') onAdd(); if (e.key === 'Escape') onCancel(); }} />
      <button className="btn btn-primary btn-sm" disabled={!heading.trim()} onClick={onAdd}><IconPlus width={12} height={12} />{t('documentDetailUi.addSection')}</button>
      <button className="btn btn-ghost btn-sm" onClick={onCancel}>{t('common.cancel')}</button>
    </div>
  );
}
