import { useEffect, useMemo, useState } from 'react';
import { api } from '../lib/api.js';
import { useFetch } from '../lib/useApi.js';
import { Card, Loading, ErrorNote, Badge, useToast, SearchInput } from './ui.jsx';
import { IconCheck } from './Icons.jsx';
import { useI18n } from '../i18n/index.jsx';
import { useLabels } from '../i18n/labels.js';

/**
 * The organisation's own titles, in Arabic and English, beside the platform's
 * wording they replace. The platform's wording is shown as a placeholder only:
 * a title counts as the organisation's once someone has typed it.
 */
export function TitlesTable({ rows, values, onChange, disabled, showDomains = true }) {
  const { t, language } = useI18n();
  const labels = useLabels();
  const set = (key, lang, value) => onChange({ ...values, [key]: { ...(values[key] || {}), [lang]: value } });
  return (
    <div className="table-wrap">
      <table className="table titles-table">
        <thead>
          <tr>
            <th>{t('titles.colTitle')}</th>
            <th>{t('titles.colArabic')}</th>
            <th>{t('titles.colEnglish')}</th>
            {showDomains && <th>{t('titles.colUsedIn')}</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const value = values[row.key] || {};
            const confirmed = Boolean(value.ar?.trim() && value.en?.trim());
            return (
              <tr key={row.key}>
                <td>
                  <div className="cell-title">{language === 'ar' ? row.platform.ar : row.platform.en}</div>
                  <div className="cell-sub">
                    {t(`titles.kind.${row.kind}`)}{' · '}
                    {confirmed
                      ? <Badge tone="ok">{t('titles.confirmed')}</Badge>
                      : <Badge tone="warning">{t('titles.unconfirmed')}</Badge>}
                  </div>
                </td>
                <td>
                  <input className="input" dir="rtl" lang="ar" value={value.ar || ''} placeholder={row.platform.ar}
                    disabled={disabled} aria-label={`${row.platform.en} — ${t('titles.colArabic')}`}
                    onChange={(e) => set(row.key, 'ar', e.target.value)} />
                </td>
                <td>
                  <input className="input" dir="ltr" lang="en" value={value.en || ''} placeholder={row.platform.en}
                    disabled={disabled} aria-label={`${row.platform.en} — ${t('titles.colEnglish')}`}
                    onChange={(e) => set(row.key, 'en', e.target.value)} />
                </td>
                {showDomains && (
                  <td className="small muted" title={row.domains.map((d) => labels.domain(d.key, d.name)).join(language === 'ar' ? '، ' : ', ')}>
                    {t('titles.domainCount', { count: row.domains.length })}
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Settings: every title the documents name. */
export default function TitlesSettings({ canEdit }) {
  const { t } = useI18n();
  const toast = useToast();
  const { data, loading, error, reload } = useFetch('/admin/titles');
  const [values, setValues] = useState({});
  const [search, setSearch] = useState('');
  const [onlyOpen, setOnlyOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (data) setValues(Object.fromEntries(data.titles.map((row) => [row.key, row.organisation || {}])));
  }, [data]);

  const rows = useMemo(() => {
    if (!data) return [];
    const term = search.trim().toLowerCase();
    return data.titles.filter((row) => {
      if (onlyOpen && values[row.key]?.ar?.trim() && values[row.key]?.en?.trim()) return false;
      if (!term) return true;
      return [row.platform.en, row.platform.ar, values[row.key]?.en, values[row.key]?.ar].some((v) => (v || '').toLowerCase().includes(term));
    });
  }, [data, search, onlyOpen, values]);

  if (loading) return <Loading />;
  if (error) return <ErrorNote error={error} onRetry={reload} />;

  const open = data.titles.filter((row) => !(values[row.key]?.ar?.trim() && values[row.key]?.en?.trim())).length;

  async function save() {
    setBusy(true);
    try {
      const res = await api.put('/admin/titles', { titles: values });
      toast.success(t('titles.saved'), t('titles.savedBody', { updated: res.documents.updated, flagged: res.documents.flagged }));
      reload();
    } catch (err) {
      toast.error(t('settingsUi.couldNotSave'), err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title={t('titles.title')} subtitle={t('titles.subtitle')}
      actions={canEdit && (
        <button className="btn btn-primary" disabled={busy} onClick={save}>
          <IconCheck width={13} height={13} />{t('titles.save')}
        </button>
      )}>
      <div className="row-tight" style={{ marginBottom: 12, flexWrap: 'wrap', gap: 10 }}>
        <SearchInput value={search} onChange={setSearch} placeholder={t('titles.search')} />
        <label className={`checkbox-chip ${onlyOpen ? 'on' : ''}`}>
          <input type="checkbox" checked={onlyOpen} onChange={(e) => setOnlyOpen(e.target.checked)} />
          {t('titles.onlyUnconfirmed', { count: open })}
        </label>
      </div>
      <TitlesTable rows={rows} values={values} onChange={setValues} disabled={!canEdit || busy} />
      <p className="tiny muted" style={{ marginTop: 10, marginBottom: 0 }}>{t('titles.footnote')}</p>
    </Card>
  );
}
