import { Link } from 'react-router-dom';
import { ArrowLeft, RefreshCw } from 'lucide-react';
import { maxVnd } from '../utils/financePartFour';
import '../styles/FinancePartFour.css';

export function FinancePage({ title, description, backTo, backLabel, children }) {
  return <div className="finance-part-four">
    <Link to={backTo} className="btn-secondary mb-4"><ArrowLeft size={16}/>{backLabel}</Link>
    <h1 className="text-2xl font-bold">{title}</h1>
    <p className="mt-2 text-sm text-slate-500">{description}</p>
    <div className="mt-5 space-y-5">{children}</div>
  </div>;
}
export function Feedback({ error, message }) {
  return <>{error && <p className="finance-alert" role="alert">{error}</p>}{message && <p className="finance-success" role="status">{message}</p>}</>;
}
export function ResourceState({ resource }) {
  return <>{resource.loading && <p role="status" className="text-sm text-slate-500">Đang tải…</p>}{resource.error && <div role="alert" className="finance-alert">{resource.error} <button type="button" onClick={resource.refresh} className="underline">Thử lại</button></div>}</>;
}
export function SectionHeader({ title, refresh, busy }) {
  return <div className="finance-section-head"><h2 className="font-bold">{title}</h2>{refresh && <button type="button" className="btn-secondary" onClick={refresh} disabled={busy}><RefreshCw size={16}/>Làm mới</button>}</div>;
}
export function Stat({ label, value, tone }) {
  return <div className={'finance-stat ' + (tone || '')}><p className="text-xs text-slate-500">{label}</p><strong>{value}</strong></div>;
}
export function Field({ label, children, wide = false }) {
  return <label className={'finance-field' + (wide ? ' finance-wide' : '')}><span>{label}</span>{children}</label>;
}
export function VndField({ label, value, onChange, min = 0, disabled }) {
  return <Field label={label}><input className="input" type="number" inputMode="numeric" min={min} max={maxVnd} step="1" required value={value} onChange={event => onChange(event.target.value)} disabled={disabled} placeholder="0"/></Field>;
}
export function ListEmpty({ resource, children }) {
  return !resource.loading && !resource.error && <p className="finance-empty">{children}</p>;
}
