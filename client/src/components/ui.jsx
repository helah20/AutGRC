/** Shared UI primitives used across every page. */

import { useEffect, useRef, useState, createContext, useContext, useCallback, useMemo, useId, Children, isValidElement, cloneElement } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import {
  IconX, IconCheck, IconAlert, IconInfo, IconChevronDown, IconSearch, IconChevronRight
} from './Icons.jsx';
import { titleCase, STATUS_TONE, SEVERITY_TONE } from '../lib/format.js';
import { useI18n } from '../i18n/index.jsx';
import { useLabels } from '../i18n/labels.js';

/* ---------------------------------------------------------------- badges -- */

/**
 * Props that show an explanation when the pointer rests on an element or it
 * takes keyboard focus (styles: [data-tip]). Screen readers get it as a
 * description. Nothing is added when there is no text.
 */
export function tipProps(text) {
  return text ? { 'data-tip': text, 'aria-description': text } : {};
}

/** The dictionary text for a key, or nothing when the key has none. */
export function useHint() {
  const { t } = useI18n();
  return (key) => {
    const text = t(key);
    return text && text !== key ? text : '';
  };
}

export function Badge({ tone = 'neutral', children, dot = false, title, tip }) {
  return (
    <span className={`badge ${tone}`} title={title} {...tipProps(tip)} tabIndex={tip ? 0 : undefined}>
      {dot && <span className="badge-dot" />}
      {children}
    </span>
  );
}

export function StatusBadge({ status }) {
  const labels = useLabels();
  const hint = useHint();
  return <Badge tone={STATUS_TONE[status] || 'neutral'} dot tip={hint(`hints.status.${status}`)}>{labels.status(status)}</Badge>;
}

export function SeverityBadge({ severity }) {
  const labels = useLabels();
  const hint = useHint();
  return <Badge tone={SEVERITY_TONE[severity] || 'neutral'} tip={hint(`hints.severity.${severity}`)}>{labels.rating(severity)}</Badge>;
}

export function ProvenanceTag({ provenance }) {
  const { t } = useI18n();
  if (!provenance) return null;
  // The help text stays in the dictionary under provenanceHelp so the reason a
  // label matters is available in both languages, not only the label itself.
  const help = t(`provenanceHelp.${provenance}`);
  return (
    <span className={`provenance-tag ${provenance}`}
      title={help === provenance ? '' : help}>
      {t(`provenance.${provenance}`) === provenance ? titleCase(provenance) : t(`provenance.${provenance}`)}
    </span>
  );
}

/* ------------------------------------------------------------------ card -- */

export function Card({ title, subtitle, actions, children, flush, footer, className = '' }) {
  return (
    <section className={`card ${className}`}>
      {(title || actions) && (
        <header className="card-head">
          {title && <h3>{title}</h3>}
          {actions}
          {subtitle && <div className="card-head-sub">{subtitle}</div>}
        </header>
      )}
      <div className={flush ? 'card-body-flush' : 'card-body'}>{children}</div>
      {footer && <footer className="card-foot">{footer}</footer>}
    </section>
  );
}

export function Kpi({ label, value, meta, tone, progress, to, onClick }) {
  const { formatNumber } = useI18n();
  const Tag = to ? Link : onClick ? 'button' : 'div';
  const props = to ? { to } : onClick ? { onClick, type: 'button' } : {};
  return (
    <Tag className="kpi" style={Tag === 'button' ? { textAlign: 'start', font: 'inherit', cursor: 'pointer' } : undefined} {...props}>
      {tone && <span className={`kpi-accent ${tone}`} />}
      <span className="kpi-label">{label}</span>
      <span className="kpi-value">{typeof value === 'number' ? formatNumber(value) : value}</span>
      {meta && <span className="kpi-meta">{meta}</span>}
      {progress !== undefined && (
        <div className={`meter ${tone || ''}`}><span style={{ width: `${Math.min(Math.max(progress, 0), 100)}%` }} /></div>
      )}
    </Tag>
  );
}

/* ---------------------------------------------------------------- states -- */

export function Empty({ icon: Icon = IconInfo, title, children, action }) {
  return (
    <div className="empty">
      <Icon width={30} height={30} />
      {title && <h4>{title}</h4>}
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

export function Loading({ label }) {
  const { t } = useI18n();
  return <div className="loading-block"><span className="spinner" />{label ?? t('common.loading')}</div>;
}

export function ErrorNote({ error, onRetry }) {
  const { t } = useI18n();
  if (!error) return null;
  return (
    <div className="callout" data-callout="danger">
      <strong>{t('uiKit.somethingWentWrong')}</strong>
      <p>{error.message || String(error)}</p>
      {onRetry && <button className="btn btn-sm" onClick={onRetry} type="button">{t('common.retry')}</button>}
    </div>
  );
}

/* ----------------------------------------------------------------- modal -- */

export function Modal({ open, onClose, title, children, footer, size = '' }) {
  const { t } = useI18n();
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = previous; };
  }, [open, onClose]);

  if (!open) return null;
  return createPortal(
    <div className="overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`modal ${size}`} role="dialog" aria-modal="true" aria-label={title}>
        <header className="modal-head">
          <h3>{title}</h3>
          <button className="btn btn-ghost btn-icon btn-sm" onClick={onClose} aria-label={t('common.close')}><IconX /></button>
        </header>
        <div className="modal-body">{children}</div>
        {footer && <footer className="modal-foot">{footer}</footer>}
      </div>
    </div>,
    document.body
  );
}

export function Drawer({ open, onClose, title, children, footer, wide }) {
  const { t } = useI18n();
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  return createPortal(
    <>
      <div className="drawer-overlay" onClick={onClose} />
      <aside className={`drawer ${wide ? 'drawer-wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <header className="drawer-head">
          <h3 className="truncate">{title}</h3>
          <button className="btn btn-ghost btn-icon btn-sm" onClick={onClose} aria-label={t('common.close')}><IconX /></button>
        </header>
        <div className="drawer-body">{children}</div>
        {footer && <footer className="drawer-foot">{footer}</footer>}
      </aside>
    </>,
    document.body
  );
}

export function ConfirmDialog({ open, onClose, onConfirm, title, message, confirmLabel, danger }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  return (
    <Modal open={open} onClose={onClose} title={title}
      footer={
        <>
          <button className="btn" onClick={onClose} disabled={busy}>{t('common.cancel')}</button>
          <button className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`} disabled={busy}
            onClick={async () => { setBusy(true); try { await onConfirm(); } finally { setBusy(false); } }}>
            {busy && <span className="spinner" style={{ width: 13, height: 13 }} />}{confirmLabel ?? t('common.confirm')}
          </button>
        </>
      }>
      <p>{message}</p>
    </Modal>
  );
}

/* ---------------------------------------------------------------- toasts -- */

const ToastContext = createContext(null);

export function ToastProvider({ children }) {
  const { t } = useI18n();
  const [toasts, setToasts] = useState([]);
  const dismiss = useCallback((id) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const push = useCallback((toast) => {
    const id = Math.random().toString(36).slice(2);
    setToasts((t) => [...t, { id, ...toast }]);
    setTimeout(() => dismiss(id), toast.duration || 5200);
  }, [dismiss]);

  const value = useMemo(() => ({
    push,
    success: (title, msg) => push({ tone: 'ok', title, msg }),
    error: (title, msg) => push({ tone: 'danger', title, msg, duration: 8000 }),
    info: (title, msg) => push({ tone: 'info', title, msg }),
    warn: (title, msg) => push({ tone: 'warn', title, msg })
  }), [push]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      {createPortal(
        <div className="toast-stack">
          {toasts.map((item) => (
            <div key={item.id} className={`toast ${item.tone || ''}`} role="status">
              {item.tone === 'ok' ? <IconCheck style={{ color: 'var(--ok)' }} />
                : item.tone === 'danger' ? <IconAlert style={{ color: 'var(--danger)' }} />
                : <IconInfo style={{ color: 'var(--info)' }} />}
              <div className="toast-body">
                <div className="toast-title">{item.title}</div>
                {item.msg && <div className="toast-msg">{item.msg}</div>}
              </div>
              <button className="btn btn-ghost btn-icon btn-sm" onClick={() => dismiss(item.id)} aria-label={t('uiKit.dismiss')}><IconX /></button>
            </div>
          ))}
        </div>,
        document.body
      )}
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside ToastProvider');
  return ctx;
}

/* ------------------------------------------------------------------ tabs -- */

export function Tabs({ tabs, active, onChange }) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map((tab) => (
        <button key={tab.key} type="button" role="tab" aria-selected={active === tab.key}
          className={`tab ${active === tab.key ? 'active' : ''}`} onClick={() => onChange(tab.key)}>
          {tab.icon}
          {tab.label}
          {tab.count !== undefined && <span className="tab-count">{tab.count}</span>}
        </button>
      ))}
    </div>
  );
}

/* ----------------------------------------------------------------- forms -- */

/** Controls a Field can name with its label: native ones, and the Select wrapper. */
const LABELLABLE = new Set(['input', 'select', 'textarea']);

export function Field({ label, hint, error, children, required }) {
  // A visible label that is not tied to its control is read by nobody using a
  // screen reader. Tie it when the Field holds one control and it has no id.
  const generated = useId();
  const only = Children.count(children) === 1 && isValidElement(children) ? children : null;
  const tie = only && !only.props.id && (LABELLABLE.has(only.type) || only.type === Select);
  const controlId = tie ? generated : only?.props.id;
  return (
    <div className="field">
      {label && (
        <label className="label" htmlFor={controlId}>
          {label}{required && <span style={{ color: 'var(--danger)' }}> *</span>}
        </label>
      )}
      {tie ? cloneElement(only, { id: generated }) : children}
      {hint && !error && <span className="hint">{hint}</span>}
      {error && <span className="error-text">{error}</span>}
    </div>
  );
}

export function Select({ value, onChange, options, placeholder, ...rest }) {
  // A filter select has no visible label; its placeholder names it. Inside a
  // Field, the Field's label names it instead.
  return (
    <select className="select" value={value ?? ''} onChange={(e) => onChange(e.target.value)}
      aria-label={rest.id ? undefined : placeholder} {...rest}>
      {placeholder && <option value="">{placeholder}</option>}
      {options.map((o) => (
        <option key={o.value ?? o} value={o.value ?? o}>{o.label ?? titleCase(o.value ?? o)}</option>
      ))}
    </select>
  );
}

export function SearchInput({ value, onChange, placeholder: placeholderProp, className = '' }) {
  const { t } = useI18n();
  const placeholder = placeholderProp ?? t('uiKit.searchPlaceholder');
  return (
    <div className={`topbar-search ${className}`} style={{ maxWidth: 'none' }}>
      <IconSearch width={14} height={14} />
      <input className="input" style={{ paddingInlineStart: 30, paddingInlineEnd: 28 }} value={value}
        onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} />
      {value && (
        <button className="btn btn-ghost btn-icon btn-sm" style={{ position: 'absolute', insetInlineEnd: 2 }}
          onClick={() => onChange('')} aria-label={t('uiKit.clearSearch')}><IconX width={13} height={13} /></button>
      )}
    </div>
  );
}

/* ------------------------------------------------------------- collapsible */

export function Collapsible({ title, subtitle, defaultOpen = false, children, badge }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="card">
      <button type="button" className="card-head" onClick={() => setOpen((o) => !o)}
        style={{ width: '100%', background: 'none', border: 'none', borderBottom: open ? '1px solid var(--border)' : 'none', cursor: 'pointer', font: 'inherit', textAlign: 'start' }}>
        <IconChevronRight style={{ transform: open ? 'rotate(90deg)' : 'none', transition: 'transform .15s', flex: '0 0 auto', color: 'var(--text-muted)' }} />
        <h3 style={{ flex: 1 }}>{title}</h3>
        {badge}
        {subtitle && <div className="card-head-sub">{subtitle}</div>}
      </button>
      {open && <div className="card-body">{children}</div>}
    </div>
  );
}

/* ---------------------------------------------------------------- tables -- */

export function DataTable({ columns, rows, onRowClick, empty, keyOf, rowClass }) {
  const { t, formatNumber } = useI18n();
  if (!rows?.length) {
    return <div className="card-body">{empty || <Empty title={t('uiKit.nothingToShow')} />}</div>;
  }
  return (
    // Focusable so a keyboard user can scroll a table wider than the screen.
    <div className="table-wrap" tabIndex={0}>
      <table className="data">
        <thead>
          <tr>{columns.map((c) => <th key={c.key} className={`${c.align === 'right' ? 'num' : ''} ${c.minor ? 'col-minor' : ''}`} style={c.width ? { width: c.width } : undefined}>{c.header}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={keyOf ? keyOf(row) : row.id || i}
              className={`${onRowClick ? 'clickable' : ''} ${rowClass ? rowClass(row) : ''}`}
              onClick={onRowClick ? () => onRowClick(row) : undefined}>
              {columns.map((c) => (
                <td key={c.key} className={`${c.align === 'right' ? 'num' : ''} ${c.nowrap ? 'nowrap' : ''} ${c.minor ? 'col-minor' : ''}`}>
                  {c.render ? c.render(row) : typeof row[c.key] === 'number' ? formatNumber(row[c.key]) : row[c.key]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ------------------------------------------------------------ misc bits --- */

export function ScoreRing({ score, size = 76 }) {
  const { t } = useI18n();
  const tone = score >= 85 ? 'ok' : score >= 60 ? 'warn' : 'danger';
  const colour = { ok: 'var(--ok)', warn: 'var(--warn)', danger: 'var(--danger)' }[tone];
  const r = (size - 9) / 2;
  const circumference = 2 * Math.PI * r;
  return (
    <div className="score-ring">
      <svg width={size} height={size} style={{ transform: 'rotate(-90deg)', flex: '0 0 auto' }} aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--bg-sunken)" strokeWidth="7" />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={colour} strokeWidth="7" strokeLinecap="round"
          strokeDasharray={circumference} strokeDashoffset={circumference * (1 - Math.max(0, Math.min(score, 100)) / 100)}
          style={{ transition: 'stroke-dashoffset .6s ease' }} />
      </svg>
      <div>
        <div className="score-value" style={{ color: colour }}>{score}</div>
        <div className="tiny muted">{t('uiKit.outOf100')}</div>
      </div>
    </div>
  );
}

export function CoverageBar({ value, label }) {
  const { formatPercent } = useI18n();
  const tone = value >= 80 ? 'ok' : value >= 50 ? 'warn' : 'danger';
  return (
    <div style={{ minWidth: 118 }}>
      <div className="between" style={{ marginBottom: 2 }}>
        {label && <span className="tiny muted">{label}</span>}
        <span className="tiny strong">{formatPercent(value)}</span>
      </div>
      <div className={`meter ${tone}`}><span style={{ width: `${value}%` }} /></div>
    </div>
  );
}

/**
 * Whether a body of document HTML is Arabic: more Arabic letters than Latin
 * ones once the markup is removed. A generated Arabic document still carries
 * Latin references (ECC 2-2, ISO 27001), so the presence of either alone
 * decides nothing.
 */
function isArabicHtml(html) {
  const text = String(html || '').replace(/<[^>]*>/g, ' ');
  const arabic = (text.match(/[\u0600-\u06FF]/g) || []).length;
  const latin = (text.match(/[A-Za-z]/g) || []).length;
  return arabic > latin;
}

/**
 * Renders sanitised document HTML produced by the server, in the direction of
 * its own language: an Arabic document reads right to left in either
 * interface, and an English one left to right.
 */
export function Prose({ html, className = '' }) {
  const rtl = isArabicHtml(html);
  return (
    <div className={`prose ${className}`} dir={rtl ? 'rtl' : 'ltr'}
      dangerouslySetInnerHTML={{ __html: rtl ? isolateLatin(html || '') : (html || '') }} />
  );
}

/**
 * Isolates each English run in Arabic text (an organisation name, a term the
 * regulator gives in English, a control reference) so the bidirectional
 * algorithm keeps it whole: without it "(Single-factor authentication)"
 * reads "Single-) … factor authentication(" and a wrapped list of references
 * comes out in the wrong order. Only text between tags is touched, and
 * entities are left as they are.
 */
const LATIN_RUN = /(&[#\w]+;)|([A-Za-z][A-Za-z0-9 .\-\/+_:#’']*[A-Za-z0-9])|([A-Za-z])/g;
export function isolateLatin(html) {
  return html.split(/(<[^>]*>)/).map((part) => (
    part.startsWith('<') ? part
      : part.replace(LATIN_RUN, (m, entity) => (entity ? m : `<bdi>${m}</bdi>`))
  )).join('');
}
