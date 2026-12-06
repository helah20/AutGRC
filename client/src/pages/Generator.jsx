/**
 * Document generation wizard.
 *
 * Step 1 document types · Step 2 domain ·
 * Step 3 organisation context and agreed values · Step 4 preview and generate.
 *
 * There is no framework step. Which authoritative sources apply is a fact about
 * the organisation, recorded once under Settings, so the wizard reports the
 * adopted set rather than asking again — asked per package it drifted, and two
 * policies in one library could cite different sources with nothing recording
 * why.
 */

import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useFetch } from '../lib/useApi.js';
import { useAuth } from '../lib/auth.jsx';
import {
  Card, Loading, ErrorNote, Field, Select, Badge, Empty, Prose, ProvenanceTag, useToast, Tabs
} from '../components/ui.jsx';
import {
  IconWand, IconCheck, IconChevronRight, IconChevronLeft, IconAlert,
  IconSparkles, IconEye, IconShield, IconBuilding
} from '../components/Icons.jsx';
import { titleCase } from '../lib/format.js';
import { useLabels } from '../i18n/labels.js';
import { useI18n } from '../i18n/index.jsx';
import { TitlesTable } from '../components/TitlesEditor.jsx';

const DEFAULT_TYPES = ['policy', 'standard', 'procedure', 'roles', 'raci', 'control_matrix'];

export default function Generator() {
  const labels = useLabels();
  const { t, language } = useI18n();
  const { data: options, loading, error, reload } = useFetch('/generator/options');
  const navigate = useNavigate();
  const toast = useToast();
  const { user, can } = useAuth();

  const [step, setStep] = useState(0);
  const [docTypes, setDocTypes] = useState(DEFAULT_TYPES);
  const [domainKey, setDomainKey] = useState('');
  const [classification, setClassification] = useState('internal');
  // The scope the documents state: the domain, or the whole organisation.
  const [scope, setScope] = useState('domain');
  // Generated in whichever language the reader is working in by default.
  const [docLanguage, setDocLanguage] = useState(language);
  // By default the package is written in both languages, linked section by
  // section; the reader's language is the one they open first.
  const [bilingual, setBilingual] = useState(true);
  // The organisation's titles for the roles and bodies this domain names,
  // confirmed here and recorded for every document.
  const [titleValues, setTitleValues] = useState({});
  const [titlesTouched, setTitlesTouched] = useState(false);
  const [ownerId, setOwnerId] = useState('');
  const [approverId, setApproverId] = useState('');
  const [overrides, setOverrides] = useState({});
  const [domainDetail, setDomainDetail] = useState(null);
  const [preview, setPreview] = useState(null);
  // Generating a domain's documents again needs an explicit confirmation.
  const [allowDuplicate, setAllowDuplicate] = useState(false);
  const [previewTab, setPreviewTab] = useState('policy');
  const [busy, setBusy] = useState(false);
  const [domainFilter, setDomainFilter] = useState('');

  useEffect(() => {
    if (options?.users?.length && !ownerId) {
      setOwnerId(user?.id || options.users[0].id);
      const approver = options.users.find((u) => u.role === 'approver');
      if (approver) setApproverId(approver.id);
    }
  }, [options, ownerId, user]);

  // Loading a domain resets the agreed values to that domain's defaults.
  useEffect(() => {
    if (!domainKey) { setDomainDetail(null); return; }
    let cancelled = false;
    api.get(`/generator/domains/${domainKey}`)
      .then((d) => {
        if (cancelled) return;
        setDomainDetail(d);
        setOverrides(Object.fromEntries(d.parameters.map((p) => [p.name, p.value])));
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [domainKey]);

  const domains = useMemo(() => {
    if (!options) return [];
    const term = domainFilter.trim().toLowerCase();
    if (!term) return options.domains;
    return options.domains.filter((d) => `${d.name} ${d.description}`.toLowerCase().includes(term));
  }, [options, domainFilter]);

  if (loading) return <Loading label={t('generatorUi.loading')} />;
  if (error) return <ErrorNote error={error} onRetry={reload} />;

  // The adopted sources, reported rather than chosen. A domain cites only the
  // ones it maps to, so this is the set the package draws from, not the set it
  // will necessarily show.
  const frameworkCodes = (options.frameworks || []).map((f) => f.code);

  const steps = [
    t('generatorUi.stepTypes'), t('generatorUi.domain'), t('generatorUi.stepContext'), t('generatorUi.stepReview')
  ];

  const classificationLabels = {
    public: t('generatorUi.classPublic'),
    internal: t('generatorUi.classInternal'),
    confidential: t('generatorUi.classConfidential'),
    secret: t('generatorUi.classSecret'),
    top_secret: t('generatorUi.classTopSecret')
  };

  const canAdvance = [
    docTypes.length > 0,
    Boolean(domainKey),
    true,
    Boolean(preview)
  ][step];

  // Only the values the reader changed are decisions. Sending every value
  // shown would send this interface's wording of the defaults, which is not
  // the wording of a package generated in the other language.
  const changedOverrides = () => Object.fromEntries(Object.entries(overrides)
    .filter(([name, value]) => value !== domainDetail?.parameters.find((p) => p.name === name)?.value));

  const toggle = (list, setList, value) =>
    setList(list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);

  async function runPreview() {
    setBusy(true);
    try {
      const res = await api.post('/generator/preview', {
        domainKey, docTypes, parameterOverrides: changedOverrides(), classification, scope,
        language: docLanguage,
        ...(titlesTouched ? { titles: titleValues } : {})
      });
      setPreview(res);
      setAllowDuplicate(false);
      setPreviewTab(res.documents[0]?.docType || 'policy');
      setStep(3);
    } catch (err) {
      toast.error(t('generatorUi.previewFailed'), err.message);
    } finally {
      setBusy(false);
    }
  }

  async function generate() {
    setBusy(true);
    try {
      const res = await api.post('/generator/generate', {
        domainKey, docTypes, parameterOverrides: changedOverrides(), scope,
        classification, ownerId: ownerId || null, approverId: approverId || null,
        language: docLanguage, bilingual, allowDuplicate,
        ...(titlesTouched && can('settings:write') ? { titles: titleValues } : {})
      });
      toast.success(
        t('generatorUi.generatedToast', { count: res.documents.length }),
        t('generatorUi.generatedToastBody', {
          controls: res.controls, evidence: res.evidence,
          domain: labels.domain(domainKey, domainDetail?.name)
        })
      );
      const policy = res.documents.find((d) => d.doc_type === 'policy') || res.documents[0];
      navigate(policy ? `/documents/${policy.id}` : '/documents');
    } catch (err) {
      // Documents generated meanwhile: show them rather than a bare error.
      if (err.status === 409 && err.payload?.detail?.code === 'duplicate') {
        setPreview((p) => (p ? { ...p, existing: err.payload.detail.existing } : p));
        toast.error(t('generatorUi.duplicateTitle'), t('generatorUi.duplicateBody'));
        return;
      }
      toast.error(t('generatorUi.generationFailed'), err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page-narrow" style={{ margin: '0 auto' }}>
      <div className="page-head">
        <div className="page-head-text">
          <h1 className="page-title"><IconWand width={20} height={20} />{t('generator.title')}</h1>
          <p className="page-sub">{t('generator.subtitle')}</p>
        </div>
      </div>

      <div className="wizard-steps">
        {steps.map((label, i) => (
          <div key={label} className={`wizard-step ${i === step ? 'active' : ''} ${i < step ? 'done' : ''}`}>
            <span className="wizard-num">{i < step ? <IconCheck width={13} height={13} /> : i + 1}</span>
            <span className="wizard-label">{label}</span>
          </div>
        ))}
      </div>

      {step === 0 && (
        <Card title={t('generatorUi.typesTitle')} subtitle={t('generatorUi.typesSubtitle')}>
          <div className="grid grid-2">
            {options.documentTypes.map((t) => (
              <label key={t.value} className={`option-card ${docTypes.includes(t.value) ? 'selected' : ''}`}>
                <input type="checkbox" checked={docTypes.includes(t.value)}
                  onChange={() => toggle(docTypes, setDocTypes, t.value)} />
                <span className="option-card-body">
                  <span className="option-card-title">{t.label}</span>
                  <span className="option-card-desc">{t.description}</span>
                </span>
              </label>
            ))}
          </div>
          {!docTypes.includes('policy') && docTypes.includes('standard') && (
            <div className="callout" data-callout="warning">
              <strong>{t('generatorUi.noPolicyTitle')}</strong>
              <p>{t('generatorUi.noPolicyBody')}</p>
            </div>
          )}
        </Card>
      )}

      {step === 1 && (
        <Card title={t('generatorUi.domainTitle')}
          subtitle={t('generatorUi.domainSubtitle')}
          actions={
            <input className="input" style={{ width: 200, height: 30 }} placeholder={t('generatorUi.filterDomains')}
              value={domainFilter} onChange={(e) => setDomainFilter(e.target.value)} />
          }>
          <div className="grid grid-3">
            {domains.map((d) => (
              <button key={d.key} type="button"
                className={`option-card ${domainKey === d.key ? 'selected' : ''}`}
                style={{ textAlign: 'start', font: 'inherit' }}
                onClick={() => setDomainKey(d.key)}>
                <span className="option-card-body">
                  <span className="option-card-title">
                    {labels.domain(d.key, d.name)}
                    <span className="pill mono">{d.short}</span>
                  </span>
                  <span className="option-card-desc">{d.description}</span>
                  <span className="row-tight" style={{ marginTop: 6 }}>
                    <Badge tone="neutral">{t('generatorUi.requirementsCount', { count: d.requirements })}</Badge>
                    <Badge tone="neutral">{t('generatorUi.activitiesCount', { count: d.activities })}</Badge>
                    {d.existingDocuments > 0 && <Badge tone="info">{t('generatorUi.existingCount', { count: d.existingDocuments })}</Badge>}
                  </span>
                </span>
              </button>
            ))}
          </div>
          {!domains.length && <Empty title={t('generatorUi.noMatchingDomain')} >{t('generatorUi.clearFilterHint')}</Empty>}
        </Card>
      )}

      {step === 2 && domainDetail && (
        <div className="stack">
          <Card title={t('generatorUi.orgTitle')} subtitle={t('generatorUi.orgSubtitle')}>
            <dl className="definition">
              <dt>{t('generatorUi.orgName')}</dt><dd>{options.org.org_name || t('generatorUi.notSet')}</dd>
              <dt>{t('generatorUi.orgNameAr')}</dt><dd lang="ar">{options.org.org_name_ar || <span className="muted">{t('generatorUi.orgNameArUnset')}</span>}</dd>
              <dt>{t('generatorUi.orgType')}</dt><dd>{options.org.org_type || <span className="muted">{t('generatorUi.notSetAssumption')}</span>}</dd>
              <dt>{t('generatorUi.industry')}</dt><dd>{options.org.industry || <span className="muted">{t('generatorUi.notSetAssumption')}</span>}</dd>
              <dt>{t('generatorUi.size')}</dt><dd>{options.org.size || <span className="muted">{t('generatorUi.notSet')}</span>}</dd>
              <dt>{t('generatorUi.operatingModel')}</dt><dd>{options.org.operating_model || <span className="muted">{t('generatorUi.notSet')}</span>}</dd>
              <dt>{t('generatorUi.riskAppetite')}</dt><dd>{options.org.risk_appetite || <span className="muted">{t('generatorUi.notSet')}</span>}</dd>
              <dt>{t('generatorUi.regulators')}</dt><dd>{options.org.regulators?.join(', ') || <span className="muted">{t('generatorUi.notSet')}</span>}</dd>
              <dt>{t('generatorUi.technology')}</dt><dd>{options.org.technology_env?.join(', ') || <span className="muted">{t('generatorUi.notSet')}</span>}</dd>
            </dl>
          </Card>

          <Card title={t('generator.languageTitle')} subtitle={t('generator.languageSubtitle')}>
            <div className="checkbox-row">
              {[
                { code: 'both', label: t('generator.languageBoth') },
                { code: 'ar', label: 'العربية' },
                { code: 'en', label: 'English' }
              ].map((opt) => {
                const on = opt.code === 'both' ? bilingual : !bilingual && docLanguage === opt.code;
                return (
                  <label key={opt.code} lang={opt.code === 'both' ? undefined : opt.code}
                    className={`checkbox-chip ${on ? 'on' : ''}`}>
                    <input type="radio" name="doc-language" checked={on}
                      onChange={() => {
                        if (opt.code === 'both') { setBilingual(true); setDocLanguage(language); } else { setBilingual(false); setDocLanguage(opt.code); }
                      }} />
                    {opt.label}
                  </label>
                );
              })}
            </div>
            {bilingual && <p className="tiny muted" style={{ marginTop: 8, marginBottom: 0 }}>{t('generator.languageBothHint')}</p>}
            {/* An untranslated domain would silently produce English, so the
                wizard says so before the package is built rather than after. */}
            {docLanguage === 'ar' && domainDetail && preview && preview.fullyTranslated === false && (
              <div className="callout" data-callout="warning" style={{ marginTop: 10 }}>
                <strong>{t('generator.noArabicModel')}</strong>
                <p style={{ marginBottom: 0 }}>{t('generator.noArabicModelBody')}</p>
              </div>
            )}
          </Card>

          <Card title={t('generator.scopeTitle')} subtitle={t('generator.scopeSubtitle')}>
            <div className="checkbox-row">
              {['domain', 'organization'].map((code) => (
                <label key={code} className={`checkbox-chip ${scope === code ? 'on' : ''}`}>
                  <input type="radio" name="doc-scope" checked={scope === code} onChange={() => setScope(code)} />
                  {t(`generator.scope_${code}`)}
                </label>
              ))}
            </div>
            <p className="tiny muted" style={{ marginTop: 8, marginBottom: 0 }}>{t(`generator.scopeHint_${scope}`)}</p>
          </Card>

          {domainDetail.titles?.length > 0 && (
            <Card title={t('titles.generatorTitle')} subtitle={t('titles.generatorSubtitle')}>
              <TitlesTable rows={domainDetail.titles} showDomains={false}
                values={{ ...Object.fromEntries(domainDetail.titles.map((row) => [row.key, row.organisation || {}])), ...titleValues }}
                disabled={!can('settings:write')}
                onChange={(next) => { setTitleValues(next); setTitlesTouched(true); }} />
              <p className="tiny muted" style={{ marginTop: 8, marginBottom: 0 }}>
                {can('settings:write') ? t('titles.generatorNote') : t('titles.generatorReadOnly')}
              </p>
            </Card>
          )}

          <Card title={t('generatorUi.agreedValuesTitle')}
            subtitle={t('generatorUi.agreedValuesSubtitle')}>
            <div className="field-row">
              {domainDetail.parameters.map((p) => (
                <Field key={p.name} label={p.label}>
                  <input className="input" value={overrides[p.name] ?? p.value}
                    onChange={(e) => setOverrides((o) => ({ ...o, [p.name]: e.target.value }))} />
                </Field>
              ))}
            </div>
          </Card>

          <Card title={t('generatorUi.ownershipTitle')}>
            <div className="field-row">
              <Field label={t('generatorUi.documentOwner')} hint={t('generatorUi.ownerHint')}>
                <Select value={ownerId} onChange={setOwnerId}
                  options={options.users.map((u) => ({ value: u.id, label: `${u.name} — ${u.job_title || labels.role(u.role)}` }))} />
              </Field>
              <Field label={t('generatorUi.approver')} hint={t('generatorUi.approverHint')}>
                <Select value={approverId} onChange={setApproverId} placeholder={t('generatorUi.assignLater')}
                  options={options.users.filter((u) => ['approver', 'admin'].includes(u.role))
                    .map((u) => ({ value: u.id, label: `${u.name} — ${u.job_title || labels.role(u.role)}` }))} />
              </Field>
              <Field label={t('generatorUi.classification')}>
                <Select value={classification} onChange={setClassification}
                  options={['public', 'internal', 'confidential', 'secret', 'top_secret'].map((v) => ({ value: v, label: classificationLabels[v] || titleCase(v) }))} />
              </Field>
            </div>
          </Card>
        </div>
      )}

      {step === 3 && preview && (
        <div className="stack">
          <Card title={t('generatorUi.packageSummary')}>
            <div className="grid grid-4" style={{ marginBottom: 14 }}>
              <div><div className="kpi-label">{t('generatorUi.domain')}</div><div className="strong">{labels.domain(preview.domain.key || domainKey, preview.domain.name)}</div></div>
              <div><div className="kpi-label">{t('generatorUi.documents')}</div><div className="strong">{preview.documents.length}</div></div>
              <div><div className="kpi-label">{t('generatorUi.controls')}</div><div className="strong">{preview.controls.length}</div></div>
              <div><div className="kpi-label">{t('generatorUi.evidenceItems')}</div><div className="strong">{preview.controls.reduce((a, c) => a + c.evidenceItems.length, 0)}</div></div>
            </div>
            {/* The adopted sources, shown so the reader knows what this package
                will be traced to — not offered for change here, because it is a
                property of the organisation rather than of this document. */}
            <div className="row" style={{ alignItems: 'center' }}>
              <span className="tiny muted">{t('generator.adoptedSources')}</span>
              {frameworkCodes.map((code) => <Badge key={code} tone="info">{code}</Badge>)}
              {!frameworkCodes.length && (
                <span className="small" style={{ color: 'var(--warn)' }}>{t('generator.noAdoptedSources')}</span>
              )}
              <Link className="tiny" to="/settings">{t('generator.changeSources')}</Link>
            </div>
          </Card>

          {/* Generating again for a domain that already has documents adds a
              second set beside the first; the reader should know before,
              not discover it in the register. */}
          {preview.existing?.length > 0 && (
            <div className="callout" data-callout="warning" role="alert">
              <strong>{t('generatorUi.duplicateTitle')}</strong>
              <p>{t('generatorUi.duplicateBody')}</p>
              <ul style={{ margin: '6px 0' }}>
                {preview.existing.map((d) => (
                  <li key={d.docType}>
                    <Link to={`/documents/${d.id}`} className="strong">{d.reference}</Link>
                    {' — '}{d.title}{' · '}{labels.status(d.status)}
                    {d.count > 1 ? ` · ${t('generatorUi.duplicateCount', { count: d.count })}` : ''}
                  </li>
                ))}
              </ul>
              <div className="row-tight" style={{ flexWrap: 'wrap', gap: 10, marginTop: 8 }}>
                <Link className="btn btn-primary" to={`/documents/${preview.existing[0].id}`}>
                  {t('generatorUi.openExisting')}
                </Link>
                <label className={`checkbox-chip ${allowDuplicate ? 'on' : ''}`}>
                  <input type="checkbox" checked={allowDuplicate} onChange={(e) => setAllowDuplicate(e.target.checked)} />
                  {t('generatorUi.allowDuplicate')}
                </label>
              </div>
            </div>
          )}

          {preview.assumptions.length > 0 && (
            <Card title={t('generatorUi.assumptionsTitle')}
              subtitle={t('generatorUi.assumptionsSubtitle')}>
              <div className="stack-sm">
                {preview.assumptions.map((a, i) => (
                  <div key={i} className="finding low">
                    <div className="finding-head">
                      <span className="finding-title">{a.field}</span>
                      <ProvenanceTag provenance="ai_recommendation" />
                    </div>
                    <div className="finding-detail">{a.assumption}</div>
                    <div className="finding-rec">{a.impact}</div>
                  </div>
                ))}
              </div>
            </Card>
          )}

          <Card title={t('generatorUi.controlsToCreate')} flush>
            <div className="table-wrap" style={{ maxHeight: 320, overflowY: 'auto' }}>
              <table className="data">
                <thead><tr>
                  <th>{t('generatorUi.colId')}</th><th>{t('generatorUi.colControl')}</th><th>{t('generatorUi.colType')}</th>
                  <th>{t('generatorUi.colFrequency')}</th><th>{t('generatorUi.colResponsible')}</th><th>{t('generatorUi.colMapping')}</th>
                </tr></thead>
                <tbody>
                  {preview.controls.map((c) => (
                    <tr key={c.control_id}>
                      <td className="mono nowrap">{c.control_id}</td>
                      <td><div className="cell-title">{c.name}</div><div className="cell-sub">{t('generatorUi.evidenceItemCount', { count: c.evidenceItems.length })}</div></td>
                      <td className="nowrap"><Badge tone="neutral">{labels.controlType(c.control_type)}</Badge></td>
                      <td className="small">{c.frequency}</td>
                      <td className="small nowrap">{c.responsible_role}</td>
                      <td className="tiny mono">{c.mappingLabel || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Card title={t('generatorUi.documentPreview')} flush>
            <Tabs
              tabs={preview.documents.map((d) => ({ key: d.docType, label: labels.docType(d.docType, titleCase(d.docType)) }))}
              active={previewTab} onChange={setPreviewTab} />
            {preview.documents.filter((d) => d.docType === previewTab).map((d) => (
              <div key={d.docType} style={{ padding: 16 }}>
                <div className="row-tight" style={{ marginBottom: 10 }}>
                  <span className="ref-tag">{d.reference}</span>
                  <span className="strong">{d.title}</span>
                </div>
                <div className="preview-pane">
                  {d.sections.map((s) => (
                    <section key={s.key} style={{ marginBottom: 18 }}>
                      <div className="row-tight" style={{ marginBottom: 6 }}>
                        <h4 style={{ margin: 0 }}>{s.heading}</h4>
                        <ProvenanceTag provenance={s.provenance} />
                      </div>
                      <Prose html={s.body} />
                    </section>
                  ))}
                </div>
              </div>
            ))}
          </Card>
        </div>
      )}

      <div className="between" style={{ marginTop: 18 }}>
        <button className="btn" disabled={step === 0 || busy}
          onClick={() => { setStep((s) => Math.max(0, s - 1)); if (step === 3) setPreview(null); }}>
          <IconChevronLeft />{t('generatorUi.back')}
        </button>
        <div className="row-tight">
          {step === 3 ? (
            <>
              <button className="btn" onClick={() => { setPreview(null); setStep(3); }} disabled={busy}>
                <IconEye />{t('generatorUi.changeInputs')}
              </button>
              <button className="btn btn-primary btn-lg" onClick={generate} disabled={busy || (preview?.existing?.length > 0 && !allowDuplicate)}>
                {busy ? <><span className="spinner" style={{ width: 14, height: 14 }} />{t('generatorUi.generating')}</> : <><IconSparkles />{t('generatorUi.generatePackage')}</>}
              </button>
            </>
          ) : step === 2 ? (
            <button className="btn btn-primary" onClick={runPreview} disabled={busy || !canAdvance}>
              {busy ? <><span className="spinner" style={{ width: 14, height: 14 }} />{t('generatorUi.buildingPreview')}</> : <><IconEye />{t('generatorUi.previewPackage')}</>}
            </button>
          ) : (
            <button className="btn btn-primary" disabled={!canAdvance || busy} onClick={() => setStep((s) => s + 1)}>
              {t('generatorUi.continue')}<IconChevronRight />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
