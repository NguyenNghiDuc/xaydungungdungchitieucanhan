import { createContext, useContext, useEffect, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';

const Privacy = createContext(null);

export function PrivacyProvider({ userId, children }) {
  const key = 'safespend:hide-balances:' + userId;
  const [hidden, setHidden] = useState(() => localStorage.getItem(key) === '1');
  useEffect(() => {
    const sync = event => { if (event.key === key) setHidden(event.newValue === '1'); };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, [key]);
  function toggle() {
    localStorage.setItem(key, hidden ? '0' : '1');
    setHidden(!hidden);
  }
  return <Privacy.Provider value={{ hidden, toggle }}>{children}</Privacy.Provider>;
}

export function PrivacyToggle({ compact = false }) {
  const { hidden, toggle } = useContext(Privacy);
  const label = hidden ? 'Hiện số dư' : 'Ẩn số dư';
  const Icon = hidden ? EyeOff : Eye;
  return <button type="button" onClick={toggle} title={label} aria-label={label} aria-pressed={hidden}
    className="flex min-h-10 items-center justify-center gap-2 rounded-xl px-3 text-sm font-semibold hover:bg-emerald-500/10">
    <Icon size={18} />{!compact && label}
  </button>;
}

export function usePrivateMoney(format) {
  const { hidden } = useContext(Privacy);
  return hidden ? () => '••••••' : format;
}
