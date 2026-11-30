import { useState } from 'react';
import { api } from '../lib/api.js';
import { useFetch } from '../lib/useApi.js';
import { Card, Loading, ConfirmDialog, useToast } from './ui.jsx';
import { IconTrash } from './Icons.jsx';
import { useI18n } from '../i18n/index.jsx';

/**
 * The demonstration organisation's data, and removing it so every figure in
 * the platform counts only the organisation's own documents and records.
 */
export default function DemoDataCard() {
  const { t, formatNumber } = useI18n();
  const toast = useToast();
  const { data, loading, reload } = useFetch('/admin/demo-data');
  const [confirm, setConfirm] = useState(false);

  if (loading) return <Card title={t('demoData.title')}><Loading /></Card>;
  if (!data) return null;
  if (!data.present) {
    return (
      <Card title={t('demoData.title')}>
        <p className="small muted" style={{ marginBottom: 0 }}>{t('demoData.none')}</p>
      </Card>
    );
  }
  const r = data.remove;
  const k = data.keep;
  return (
    <Card title={t('demoData.title')} subtitle={t('demoData.subtitle')}>
      <dl className="definition">
        <dt>{t('demoData.removeDocuments')}</dt><dd>{formatNumber(r.documents)}</dd>
        <dt>{t('demoData.removeControls')}</dt><dd>{formatNumber(r.controls)}</dd>
        <dt>{t('demoData.removeRisks')}</dt><dd>{formatNumber(r.risks)}</dd>
        <dt>{t('demoData.removeFindings')}</dt><dd>{formatNumber(r.findings + r.actions)}</dd>
        <dt>{t('demoData.removeEvidence')}</dt><dd>{formatNumber(r.evidenceFiles)}</dd>
      </dl>
      <p className="small" style={{ marginTop: 10 }}>
        {t('demoData.keep', { documents: formatNumber(k.documents), controls: formatNumber(k.controlsReset), users: formatNumber(k.users) })}
      </p>
      <button className="btn btn-danger" onClick={() => setConfirm(true)}>
        <IconTrash width={13} height={13} />{t('demoData.remove')}
      </button>
      <ConfirmDialog open={confirm} danger onClose={() => setConfirm(false)}
        title={t('demoData.confirmTitle')} message={t('demoData.confirmBody')} confirmLabel={t('demoData.remove')}
        onConfirm={async () => {
          try {
            await api.del('/admin/demo-data');
            toast.success(t('demoData.removed'));
            setConfirm(false);
            reload();
          } catch (err) { toast.error(t('demoData.failed'), err.message); }
        }} />
    </Card>
  );
}
