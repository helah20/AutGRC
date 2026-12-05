import { useState } from 'react';
import { api } from '../lib/api.js';
import { useFetch } from '../lib/useApi.js';
import { useAuth } from '../lib/auth.jsx';
import { Card, Loading, Badge, useToast } from './ui.jsx';
import { useI18n } from '../i18n/index.jsx';
import { formatDate } from '../lib/format.js';

/** Backups (administrators) and the audit log's integrity (auditors and up). */
export default function SecurityStatus() {
  const { t, formatNumber } = useI18n();
  const { can } = useAuth();
  const toast = useToast();
  const admin = can('user:manage');
  const { data: chain, loading: chainLoading } = useFetch(can('audit:read') ? '/admin/audit/verify' : null);
  const { data: backups, loading: backupsLoading, reload } = useFetch(admin ? '/admin/backups' : null);
  const [busy, setBusy] = useState(false);

  if (!can('audit:read') && !admin) return null;
  return (
    <Card title={t('security.title')} subtitle={t('security.subtitle')}>
      {can('audit:read') && (
        <div style={{ marginBottom: 14 }}>
          <div className="strong small" style={{ marginBottom: 4 }}>{t('security.auditChain')}</div>
          {chainLoading || !chain ? <Loading /> : chain.ok
            ? <p className="small" style={{ margin: 0 }}><Badge tone="ok">{t('security.intact')}</Badge> {t('security.intactBody', { count: formatNumber(chain.entries) })}</p>
            : <p className="small" style={{ margin: 0 }}><Badge tone="critical">{t('security.broken')}</Badge> {t('security.brokenBody', { id: chain.brokenAt })}</p>}
        </div>
      )}
      {admin && (
        <div>
          <div className="row-tight" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
            <span className="strong small">{t('security.backups')}</span>
            <button className="btn btn-sm" disabled={busy} onClick={async () => {
              setBusy(true);
              try { await api.post('/admin/backups', {}); toast.success(t('security.backupTaken')); reload(); }
              catch (err) { toast.error(t('security.backupFailed'), err.message); }
              finally { setBusy(false); }
            }}>{t('security.backupNow')}</button>
          </div>
          {backupsLoading || !backups ? <Loading /> : backups.backups.length ? (
            <ul className="small" style={{ margin: 0, paddingInlineStart: 18 }}>
              {backups.backups.slice(0, 5).map((b) => (
                <li key={b.name}>{b.createdAt ? formatDate(b.createdAt, { withTime: true }) : b.name}{b.bytes ? ` · ${Math.max(1, Math.round(b.bytes / 1024 / 1024))} MB` : ''}</li>
              ))}
            </ul>
          ) : <p className="small muted" style={{ margin: 0 }}>{t('security.noBackups')}</p>}
          <p className="tiny muted" style={{ marginTop: 8, marginBottom: 0 }}>{t('security.backupNote')}</p>
        </div>
      )}
    </Card>
  );
}
