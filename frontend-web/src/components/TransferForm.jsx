import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeftRight, ArrowRight, Info } from 'lucide-react';
import { usePrivateMoney } from '../contexts/Privacy';
import { api } from '../services/api';
import { compatibleWallets, formatWalletMoney, localDate, selectWalletPair, validateTransfer, walletCurrency } from '../utils/walletTransfer';
import '../styles/Transfers.css';

export default function TransferForm({ wallets, loading, loadError, onRetry, onSuccess, onCancel }) {
  const money = usePrivateMoney(formatWalletMoney);
  const [selection, setSelection] = useState({});
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [date, setDate] = useState(localDate);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const pair = selectWalletPair(wallets, selection);
  const source = wallets.find(wallet => wallet.id === pair.fromWalletId);
  const target = wallets.find(wallet => wallet.id === pair.toWalletId);
  const recipients = compatibleWallets(wallets, pair.fromWalletId);
  const currency = walletCurrency(source);
  const hasPair = wallets.some(wallet => compatibleWallets(wallets, wallet.id).length);
  const disabled = loading || !!loadError || busy;
  const optionText = wallet => `${wallet.name} · ${money(wallet.balance, walletCurrency(wallet))} (${walletCurrency(wallet)})`;

  async function submit(event) {
    event.preventDefault();
    if (lock.current || disabled) return;
    const issue = validateTransfer(wallets, { ...pair, amount });
    if (issue) { setError(issue); return; }
    if (!date || !Number.isFinite(new Date(date + 'T12:00:00').getTime())) {
      setError('Ngày chuyển không hợp lệ.'); return;
    }
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      await api.post('/wallets/transfers', {
        ...pair, amount: Number(amount), note: note.trim(),
        transferredAt: (date === localDate() ? new Date() : new Date(date + 'T12:00:00')).toISOString()
      });
      setAmount('');
      setNote('');
      await onSuccess();
    } catch (err) {
      setError(err.response?.data?.message || 'Không thể xác nhận chuyển tiền. Hãy kiểm tra lịch sử trước khi thử lại.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return <form className="transfer-form" onSubmit={submit}>
    {loading && <p role="status" className="text-sm text-slate-500">Đang tải danh sách ví…</p>}
    {loadError && <div className="transfer-alert" role="alert">{loadError} <button type="button" className="underline" onClick={onRetry}>Thử lại</button></div>}
    {!loading && !loadError && !hasPair && <div className="transfer-hint"><Info size={18}/><span>{wallets.length < 2 ? 'Cần ít nhất 2 ví để chuyển tiền.' : 'Cần hai ví có cùng loại tiền tệ.'} {onCancel ? <button type="button" className="underline font-semibold" onClick={onCancel}>Quay lại danh sách ví</button> : <Link to="/wallets" className="underline font-semibold">Quản lý ví</Link>}</span></div>}
    <div className="transfer-fields">
      <label className="transfer-field"><span>Ví chuyển</span>
        <select className="input" required value={pair.fromWalletId} disabled={disabled || !wallets.length}
          onChange={event => { setSelection({ fromWalletId: event.target.value }); setError(''); }}>
          <option value="" disabled>Chọn ví nguồn</option>
          {wallets.map(wallet => <option key={wallet.id} value={wallet.id}>{optionText(wallet)}</option>)}
        </select>
        {source && <small>Số dư: <strong>{money(source.balance, currency)}</strong></small>}
      </label>
      <ArrowRight className="transfer-direction" aria-hidden="true" size={20}/>
      <label className="transfer-field"><span>Ví nhận</span>
        <select className="input" required value={pair.toWalletId} disabled={disabled || !recipients.length}
          onChange={event => { setSelection({ ...pair, toWalletId: event.target.value }); setError(''); }}>
          <option value="" disabled>{source && !recipients.length ? 'Không có ví cùng loại tiền' : 'Chọn ví nhận'}</option>
          {recipients.map(wallet => <option key={wallet.id} value={wallet.id}>{optionText(wallet)}</option>)}
        </select>
        {target && <small>Số dư: <strong>{money(target.balance, currency)}</strong></small>}
      </label>
    </div>
    <div className="transfer-fields transfer-details">
      <label className="transfer-field"><span>Số tiền ({currency})</span>
        <input className="input" type="number" inputMode="decimal" min="0.01" max="9999999999999.99" step="0.01" value={amount} disabled={disabled || !target} onChange={event => { setAmount(event.target.value); setError(''); }} placeholder="0" required/>
        {source && target && amount && !validateTransfer(wallets, { ...pair, amount }) && <small>Số dư còn lại: <strong>{money((Math.round(Number(source.balance) * 100) - Math.round(Number(amount) * 100)) / 100, currency)}</strong></small>}
      </label>
      <label className="transfer-field"><span>Ngày chuyển</span><input className="input" type="date" value={date} onChange={event => setDate(event.target.value)} disabled={disabled || !target} required/></label>
    </div>
    <label className="transfer-field"><span>Ghi chú (không bắt buộc)</span><input className="input" maxLength={500} value={note} onChange={event => setNote(event.target.value)} disabled={disabled || !target} placeholder="Ví dụ: Chuyển sang ví tiết kiệm"/></label>
    {error && <p className="transfer-alert" role="alert">{error}</p>}
    <p className="transfer-hint"><Info size={17}/>Chỉ ghi nhận chuyển số dư trong SafeSpend, không chuyển tiền qua ngân hàng và không tính vào thu, chi.</p>
    <div className="transfer-actions">{onCancel && <button type="button" className="btn-secondary" disabled={busy} onClick={onCancel}>Hủy</button>}
      <button type="submit" className="btn-primary" disabled={disabled || !target}><ArrowLeftRight size={17}/>{busy ? 'Đang chuyển…' : 'Xác nhận chuyển tiền'}</button>
    </div>
  </form>;
}
