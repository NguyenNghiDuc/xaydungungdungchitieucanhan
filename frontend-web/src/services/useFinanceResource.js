import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';

export const financeError = error => error.response?.data?.message || 'Không thể hoàn tất yêu cầu. Vui lòng thử lại.';
export function useFinanceResource(path) {
  const [value, setValue] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const request = useRef(0);
  const refresh = useCallback(async () => {
    const id = ++request.current;
    setLoading(true); setError('');
    try {
      const { data } = await api.get(path);
      if (id === request.current) setValue(data);
    } catch (err) {
      if (id === request.current) setError(financeError(err));
    } finally {
      if (id === request.current) setLoading(false);
    }
  }, [path]);
  useEffect(() => {
    refresh();
    return () => { request.current++; };
  }, [refresh]);
  return { value, loading, error, refresh, setValue };
}
