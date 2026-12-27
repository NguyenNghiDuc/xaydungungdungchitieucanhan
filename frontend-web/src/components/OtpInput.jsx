import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';

export function OtpInput({ value, onChange, disabled }) {
  return (
    <label className="block text-sm font-semibold text-slate-700">
      Mã xác thực gồm 6 chữ số
      <input autoFocus required disabled={disabled} inputMode="numeric" autoComplete="one-time-code"
        pattern="[0-9]{6}" maxLength={6} placeholder="000000" value={value}
        onChange={event => onChange(event.target.value.replace(/\D/g, '').slice(0, 6))}
        className="input mt-2 py-3.5 text-center font-mono text-2xl tracking-[.36em] tabular-nums" />
    </label>
  );
}

export function ResendButton({ onSend, disabled, initialDelay = 60, label = 'Gửi lại mã' }) {
  const [deadline, setDeadline] = useState(() => Date.now() + initialDelay * 1000);
  const [now, setNow] = useState(Date.now);
  const seconds = Math.max(0, Math.ceil((deadline - now) / 1000));
  const waiting = seconds > 0;
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [waiting]);
  const send = async () => {
    if (await onSend()) {
      setNow(Date.now());
      setDeadline(Date.now() + 60_000);
    }
  };
  return (
    <button type="button" disabled={disabled || waiting} onClick={send}
      className="inline-flex items-center justify-center gap-1.5 py-2 text-sm font-semibold text-emerald-700 disabled:text-slate-500">
      <RefreshCw size={15} aria-hidden="true" />{waiting ? `Gửi lại sau ${seconds}s` : label}
    </button>
  );
}
