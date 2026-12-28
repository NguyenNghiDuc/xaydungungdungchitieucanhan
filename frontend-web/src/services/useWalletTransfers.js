import { useEffect, useRef, useState } from 'react';
import { api } from './api';

// Load wallets and history independently: a history error must not empty the wallet selectors.
export function useWalletTransfers(enabled = true) {
  const [wallets, setWallets] = useState([]);
  const [transfers, setTransfers] = useState([]);
  const [walletLoading, setWalletLoading] = useState(true);
  const [historyLoading, setHistoryLoading] = useState(enabled);
  const [walletError, setWalletError] = useState('');
  const [historyError, setHistoryError] = useState('');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const walletRequest = useRef(0);
  const historyRequest = useRef(0);
  const limit = 30;

  async function loadWallets() {
    const id = ++walletRequest.current;
    setWalletLoading(true);
    setWalletError('');
    try {
      const { data } = await api.get('/wallets');
      if (id === walletRequest.current) setWallets(data);
    } catch (error) {
      if (id === walletRequest.current) setWalletError(error.response?.data?.message || 'Không thể tải danh sách ví.');
    } finally {
      if (id === walletRequest.current) setWalletLoading(false);
    }
  }

  async function loadHistory(targetPage = page) {
    const id = ++historyRequest.current;
    if (!enabled) { setTransfers([]); setHistoryLoading(false); return; }
    setHistoryLoading(true);
    setHistoryError('');
    try {
      const { data } = await api.get('/wallets/transfers', { params: { page: targetPage, limit } });
      if (id !== historyRequest.current) return;
      const lastPage = Math.max(1, Math.ceil(data.total / limit));
      if (targetPage > lastPage) {
        setPage(lastPage);
        await loadHistory(lastPage);
        return;
      }
      setTransfers(data.items || []);
      setTotal(data.total || 0);
      setPage(targetPage);
    } catch (error) {
      if (id === historyRequest.current) setHistoryError(error.response?.data?.message || 'Không thể tải lịch sử chuyển tiền.');
    } finally {
      if (id === historyRequest.current) setHistoryLoading(false);
    }
  }

  const refresh = () => Promise.all([loadWallets(), loadHistory()]);
  useEffect(() => {
    loadWallets();
    loadHistory(1);
    return () => { walletRequest.current++; historyRequest.current++; };
  }, [enabled]);

  return { wallets, transfers, walletLoading, historyLoading, walletError, historyError,
    page, pages: Math.max(1, Math.ceil(total / limit)), loadWallets, loadHistory, refresh,
    refreshAfterTransfer: () => Promise.all([loadWallets(), loadHistory(1)]) };
}
