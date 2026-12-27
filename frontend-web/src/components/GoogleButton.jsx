import { useEffect, useRef, useState } from 'react';
import { api } from '../services/api';

const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID?.trim();
let script;
function sdk() {
  if (!script) script = new Promise((resolve, reject) => {
    const el = document.createElement('script');
    el.src = 'https://accounts.google.com/gsi/client';
    el.onload = () => resolve(window.google.accounts.id);
    el.onerror = () => { script = null; reject(new Error()); };
    document.head.appendChild(el);
  });
  return script;
}

export default function GoogleButton({ onCredential }) {
  const host = useRef(null);
  const handler = useRef(onCredential);
  handler.current = onCredential;
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!clientId) return;
    let active = true;
    const node = host.current;
    const fail = e => {
      if (active) {
        node.replaceChildren();
        setError(e.response?.data?.message || 'Không kết nối được Google.');
      }
    };
    async function init() {
      const google = await sdk();
      if (!active) return;
      const { data } = await api.post('/auth/google/nonce');
      if (!active) return;
      google.initialize({ client_id: clientId, nonce: data.nonce, auto_select: false,
        callback: result => {
          if (active) handler.current(result.credential).catch(fail);
        }
      });
      google.renderButton(node, { theme: 'outline', size: 'large', locale: 'vi', text: 'continue_with' });
    }
    init().catch(fail);
    return () => { active = false; node.replaceChildren(); };
  }, [attempt]);
  if (!clientId) return null;
  return <div className="mt-4 grid justify-items-center gap-2">
    <div ref={host} />
    {error && <div className="text-sm text-red-600" role="alert">{error} <button type="button" className="underline"
      onClick={() => { setError(''); setAttempt(n => n + 1); }}>Thử lại</button></div>}
  </div>;
}
