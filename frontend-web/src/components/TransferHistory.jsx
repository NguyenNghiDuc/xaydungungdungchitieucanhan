import { useRef, useState } from 'react';
import { History, Undo2, AlertCircle, CheckCircle2, Clock3, RefreshCw } from 'lucide-react';
import { usePrivateMoney } from '../contexts/Privacy';
import { api } from '../services/api';
import { formatWalletMoney, walletCurrency } from '../utils/walletTransfer';
import '../styles/Transfers.css';

const statusLabels = {
  PENDING: 'Chờ đối tác xác nhận', PROCESSING: 'Đang xử lý', SUCCESS: 'Đã xác nhận thành công',
  FAILED: 'Thất bại — số dư đã được hoàn', REVERSED: 'Đã hoàn giao dịch'
};
export function TransferStatus({ status }) {
  const Icon = ['PENDING', 'PROCESSING'].includes(status) ? Clock3 : status === 'SUCCESS' ? CheckCircle2 : AlertCircle;
  const style = status === 'SUCCESS' ? 'bg-emerald-50 text-emerald-800' :
    ['PENDING', 'PROCESSING'].includes(status) ? 'bg-amber-50 text-amber-800' : 'bg-rose-50 text-rose-800';
  return <span className={'inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold ' + style}><Icon className="shrink-0" size={14}/>{statusLabels[status] || status}</span>;
}

export default function TransferHistory({ data, onReversed }) {
  const money = usePrivateMoney(formatWalletMoney);
  const [pending, setPending] = useState('');
  const [error, setError] = useState('');
  const lock = useRef(false);
  const { transfers, historyLoading, historyError, page, pages, loadHistory } = data;
  async function reverse(transfer) {
    if (lock.current || !window.confirm(`Hoàn tác giao dịch chuyển ${money(transfer.amount, walletCurrency(transfer.fromWallet))} từ ${transfer.fromWallet?.name || 'ví nguồn'} sang ${transfer.toWallet?.name || 'ví nhận'}? Số tiền sẽ được chuyển ngược lại.`)) return;
    lock.current = true;
    setPending(transfer.id);
    setError('');
    try {
      await api.delete('/wallets/transfers/' + transfer.id);
      await onReversed();
    } catch (err) {
      setError(err.response?.data?.message || 'Không thể hoàn tác giao dịch.');
    } finally {
      lock.current = false;
      setPending('');
    }
  }
  async function reconcile(transfer) {
    if (lock.current) return;
    lock.current = true;
    setPending(transfer.id);
    setError('');
    try {
      await api.get('/payments/transfers/' + transfer.id, { params: { refresh: true } });
      await data.refresh();
    } catch (err) {
      setError(err.response?.data?.message || 'Chưa thể cập nhật trạng thái giao dịch.');
    } finally { lock.current = false; setPending(''); }
  }

  return <section className="card transfer-history mt-5">
    <div className="flex items-center gap-2 flex-wrap justify-between"><h2 className="flex gap-2 items-center font-bold"><History size={18}/>Lịch sử chuyển tiền</h2><button className="btn-secondary" type="button" disabled={historyLoading || !!pending} onClick={() => loadHistory()}>Làm mới</button></div>
    {error && <p className="transfer-alert mt-3" role="alert">{error}</p>}
    {historyError && <p className="transfer-alert mt-3" role="alert">{historyError} <button type="button" className="underline" onClick={() => loadHistory()}>Thử lại</button></p>}
    {historyLoading && <p role="status" className="py-6 text-center text-sm text-slate-500">Đang tải lịch sử…</p>}
    {!historyLoading && !historyError && (transfers.length ? <div className="mt-3 divide-y">{transfers.map(transfer => <div className="transfer-history-row" key={transfer.id}>
      <div className="min-w-0">
        <p className="font-semibold">{transfer.fromWallet?.name || 'Ví nguồn'} <span className="text-slate-400">→</span> {transfer.toWallet?.name || [transfer.destinationAccountName, transfer.destinationBankName, transfer.destinationAccount ? '••••' + transfer.destinationAccount.slice(-4) : ''].filter(Boolean).join(' · ') || 'Ngân hàng nhận'}</p>
        <p className="mt-1 text-xs text-slate-500">{new Date(transfer.transferredAt).toLocaleString('vi-VN')} · {transfer.note || (transfer.toWallet ? 'Chuyển nội bộ' : 'Chuyển khoản liên ngân hàng')}</p>
        {transfer.providerName && <div className="mt-1"><TransferStatus status={transfer.status}/></div>}
        {!transfer.toWallet && !transfer.providerName && transfer.status === 'PENDING' && <p className="mt-1 text-xs text-amber-700">Chuyển khoản cũ — cần đối soát</p>}
      </div>
      <div className="transfer-history-action"><strong>{money(transfer.amount, walletCurrency(transfer.fromWallet))}</strong>
        {transfer.toWallet && <button type="button" className="btn-secondary" disabled={!!pending} onClick={() => reverse(transfer)}><Undo2 size={15}/>{pending === transfer.id ? 'Đang hoàn tác…' : 'Hoàn tác'}</button>}
        {transfer.providerName && ['PENDING','PROCESSING'].includes(transfer.status) && <button type="button" className="btn-secondary" disabled={!!pending} onClick={() => reconcile(transfer)}><RefreshCw size={15}/>{pending === transfer.id ? 'Đang kiểm tra…' : 'Kiểm tra trạng thái'}</button>}
      </div>
    </div>)}</div> : <p className="py-8 text-center text-sm text-slate-500">Chưa có giao dịch chuyển tiền.</p>)}
    {pages > 1 && <footer className="transfer-actions mt-3"><span className="text-sm mr-auto">Trang {page}/{pages}</span><button type="button" className="btn-secondary" disabled={historyLoading || !!pending || page <= 1} onClick={() => loadHistory(page - 1)}>Trước</button><button type="button" className="btn-secondary" disabled={historyLoading || !!pending || page >= pages} onClick={() => loadHistory(page + 1)}>Sau</button></footer>}
  </section>;
}
