import { usePrivateMoney } from '../contexts/Privacy';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeftRight, CheckCircle2, Search } from 'lucide-react';
import { Link } from 'react-router-dom';
import { api } from '../services/api';
import '../styles/Transfers.css';
import { formatWalletMoney } from '../utils/walletTransfer';
import { TransferStatus } from './TransferHistory';

const walletTypeLabel = (type) => type === 'bank' ? 'Ngân hàng' : type === 'ewallet' ? 'Ví điện tử' : 'Tiền mặt';
const validAccountNumber = (account) => /^[0-9]{4,19}$/.test(account);
export default function BankTransferForm({ data }) {
  const money = usePrivateMoney(formatWalletMoney);
  const { wallets, walletLoading, walletError, loadWallets } = data;
  const refreshRef = useRef(data.refreshAfterTransfer);
  refreshRef.current = data.refreshAfterTransfer;
  const [provider, setProvider] = useState(null);
  const [banks, setBanks] = useState([]);
  const [providerLoading, setProviderLoading] = useState(true);
  const [form, setForm] = useState({
    fromWalletId: '',
    bankCode: '',
    accountNumber: '',
    recipientName: '',
    amount: '',
    note: ''
  });
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [lookupMessage, setLookupMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [lookingUp, setLookingUp] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [activeTransfer, setActiveTransfer] = useState(null);
  const idempotencyKey = useRef('');
  const submitLock = useRef(false);
  const retryPayload = useRef(null);
  const [uncertain, setUncertain] = useState(false);

  const load = useCallback(async () => {
    setProviderLoading(true);
    setLoadError('');
    setBanks([]);
    try {
      const { data: status } = await api.get('/payments/provider');
      setProvider(status);
      if (status.available) {
        const { data: list } = await api.get('/payments/banks');
        setBanks(list);
      }
    } catch (requestError) {
      setLoadError(requestError.response?.data?.message || 'Không thể tải thông tin đối tác thanh toán.');
    } finally { setProviderLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (reviewing || uncertain) return;
    const vndWallets = wallets.filter(wallet => wallet.currency === 'VND');
    setForm(current => vndWallets.some(wallet => wallet.id === current.fromWalletId) ? current
      : { ...current, fromWalletId: vndWallets[0]?.id || '' });
  }, [wallets, reviewing, uncertain]);

  const sourceWallet = wallets.find(wallet => wallet.id === form.fromWalletId && wallet.currency === 'VND');
  const amount = Number(form.amount);
  const validAmount = Number.isSafeInteger(amount) && amount >= 1000 && amount <= 9_999_999_999_999 && amount <= Number(sourceWallet?.balance || 0);
  const selectedBank = banks.find(bank => bank.code === form.bankCode);
  const transferPending = Boolean(activeTransfer && ['PENDING', 'PROCESSING'].includes(activeTransfer.status));
  const historyPending = data.transfers.some(transfer => transfer.providerName && ['PENDING', 'PROCESSING'].includes(transfer.status));
  const validForm = Boolean(!data.historyLoading && !data.historyError && !historyPending && provider?.available && !providerLoading && !loadError && !walletLoading && !walletError && !lookingUp && !transferPending && sourceWallet && selectedBank &&
    validAccountNumber(form.accountNumber) && form.recipientName.trim() && (!provider.recipientLookup || lookupMessage) && validAmount);
  const fieldsLocked = reviewing || transferPending || sending || lookingUp || uncertain;

  function changeRecipient(patch) {
    setForm(current => ({ ...current, ...patch, recipientName: '' }));
    setLookupMessage('');
    setError('');
  }

  const lookupRecipient = async () => {
    if (!selectedBank || !validAccountNumber(form.accountNumber) || fieldsLocked) return;
    setLookingUp(true);
    setError('');
    setLookupMessage('');
    try {
      const response = await api.post('/payments/recipients/lookup', {
        bankCode: selectedBank.code,
        accountNumber: form.accountNumber
      });
      setForm((current) => ({ ...current, recipientName: response.data.accountName }));
      setLookupMessage('Tên người nhận được đối tác xác minh. Hãy kiểm tra kỹ trước khi tiếp tục.');
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Không thể tra cứu người nhận.');
    } finally {
      setLookingUp(false);
    }
  };

  const beginReview = (event) => {
    event.preventDefault();
    if (!validForm) return;
    if (!idempotencyKey.current) {
      if (!globalThis.crypto?.randomUUID) {
        setError('Trình duyệt không hỗ trợ tạo mã giao dịch an toàn. Hãy cập nhật trình duyệt rồi thử lại.');
        return;
      }
      idempotencyKey.current = globalThis.crypto.randomUUID();
    }
    retryPayload.current = {
      fromWalletId: sourceWallet.id, bankCode: selectedBank.code, accountNumber: form.accountNumber,
      recipientName: form.recipientName.trim(), amount, note: form.note.trim() || undefined
    };
    setError('');
    setActiveTransfer(null);
    setReviewing(true);
  };

  const confirmTransfer = async () => {
    if ((!validForm && !uncertain) || submitLock.current || !idempotencyKey.current || !retryPayload.current) return;
    submitLock.current = true;
    setSending(true);
    setError('');
    try {
      const response = await api.post('/payments/transfers', retryPayload.current,
        { headers: { 'Idempotency-Key': idempotencyKey.current } });
      const transfer = response.data.transfer;
      setActiveTransfer(transfer);
      setReviewing(false);
      setUncertain(false);
      if (!['PENDING', 'PROCESSING'].includes(transfer.status)) {
        idempotencyKey.current = '';
        retryPayload.current = null;
        setForm(current => ({ ...current, accountNumber: '', recipientName: '', amount: '', note: '' }));
        setLookupMessage('');
      }
      await refreshRef.current();
    } catch (requestError) {
      // A lost/ambiguous reply may mean the payment was already accepted. Freeze
      // the original payload and reuse its key instead of issuing another payment.
      const status = requestError.response?.status;
      const definitive = !uncertain && [400, 401, 403, 404, 422, 429].includes(status);
      setUncertain(!definitive);
      if (definitive) {
        setReviewing(false);
        idempotencyKey.current = '';
        retryPayload.current = null;
      }
      setError(requestError.response?.data?.message || 'Không thể xác nhận lệnh chuyển khoản.');
      await refreshRef.current();
    } finally {
      submitLock.current = false;
      setSending(false);
    }
  };

  useEffect(() => {
    if (!activeTransfer || !['PENDING', 'PROCESSING'].includes(activeTransfer.status)) return undefined;
    let active = true;
    let polling = false;
    const refresh = async () => {
      if (polling) return;
      polling = true;
      try {
        const response = await api.get(`/payments/transfers/${activeTransfer.id}?refresh=true`);
        if (!active) return;
        const updated = response.data.transfer;
        setActiveTransfer(updated);
        setError('');
        if (!['PENDING', 'PROCESSING'].includes(updated.status)) {
          idempotencyKey.current = '';
          retryPayload.current = null;
          setForm(current => ({ ...current, accountNumber: '', recipientName: '', amount: '', note: '' }));
          setLookupMessage('');
          await refreshRef.current();
        }
      } catch {
        if (active) setError('Chưa thể cập nhật trạng thái từ đối tác. Giao dịch vẫn đang chờ xác nhận; vui lòng kiểm tra lại sau.');
      } finally { polling = false; }
    };
    const timer = window.setInterval(() => { void refresh(); }, 5000);
    return () => { active = false; window.clearInterval(timer); };
  }, [activeTransfer?.id, activeTransfer?.status]);

  // A manual reconciliation in the history can complete the active order
  // before the next poll. Keep the confirmation panel in sync immediately.
  useEffect(() => {
    if (!transferPending) return;
    const updated = data.transfers.find(transfer => transfer.id === activeTransfer.id);
    if (updated && ['SUCCESS', 'FAILED', 'REVERSED'].includes(updated.status)) {
      setActiveTransfer(updated);
      idempotencyKey.current = '';
      retryPayload.current = null;
      setError('');
      setLookupMessage('');
      setForm(current => ({ ...current, accountNumber: '', recipientName: '', amount: '', note: '' }));
    }
  }, [data.transfers, transferPending, activeTransfer?.id]);

  const cancelReview = () => {
    if (uncertain || submitLock.current) return;
    setReviewing(false);
    idempotencyKey.current = '';
    retryPayload.current = null;
  };

  return (
    <div className="bank-transfer-form">
      <p className="mt-2 text-sm text-slate-600">Chỉ gửi lệnh qua đối tác thanh toán đã cấu hình và xác nhận thành công sau khi có phản hồi kiểm chứng.</p>
      {providerLoading && <p className="mt-4 text-sm text-slate-500" role="status">Đang tải trạng thái đối tác…</p>}
      {loadError && <p role="alert" className="transfer-alert mt-4">{loadError} <button type="button" className="underline" disabled={fieldsLocked} onClick={load}>Thử lại</button></p>}
      {walletError && <p role="alert" className="transfer-alert mt-4">{walletError} <button type="button" className="underline" onClick={loadWallets}>Thử lại</button></p>}
      {error && <p role="alert" className="transfer-alert mt-4">{error}</p>}
      {provider && !provider.available && (
        <section className="mt-5 rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950" role="status">
          <h2 className="font-bold">Chuyển khoản đang tạm khóa</h2>
          <p className="mt-1 text-sm">{provider.reason || 'Chưa cấu hình đối tác thanh toán.'} Không thể tạo lệnh chuyển khoản mới.</p><button type="button" className="btn-secondary mt-3" disabled={providerLoading || fieldsLocked} onClick={load}>Kiểm tra lại</button>
        </section>
      )}

      {provider?.environment === 'SANDBOX' && provider.available && <p className="transfer-hint mt-3">Môi trường thử nghiệm (sandbox), không phải chuyển tiền thật.</p>}
      {!walletLoading && !walletError && !wallets.some(wallet => wallet.currency === 'VND') && <p className="transfer-hint mt-3">Cần một ví VND để chuyển khoản. <Link to="/wallets" className="underline">Quản lý ví</Link></p>}
      {(provider?.available || uncertain) && <form onSubmit={beginReview} className="card mt-5 transfer-form">
        <div className="transfer-fields transfer-details">
          <label className="transfer-field">
            Tài khoản nguồn
            <select className="input mt-1" value={form.fromWalletId} onChange={(event) => setForm((current) => ({ ...current, fromWalletId: event.target.value }))} required disabled={fieldsLocked || walletLoading || !!walletError}>
              <option value="">Chọn ví VND của bạn</option>
              {wallets.filter((wallet) => wallet.currency === 'VND').map((wallet) => (
                <option key={wallet.id} value={wallet.id}>{walletTypeLabel(wallet.type)} — {wallet.name} · {money(wallet.balance, wallet.currency)}</option>
              ))}
            </select>
            {sourceWallet && <span className="mt-1 block text-xs text-slate-500">Số dư theo dõi: {money(sourceWallet.balance, sourceWallet.currency)}</span>}
          </label>
          <label className="transfer-field">
            Ngân hàng nhận
            <select className="input mt-1" value={form.bankCode} onChange={event => changeRecipient({ bankCode: event.target.value })} required disabled={fieldsLocked || walletLoading || !!walletError}>
              <option value="">Chọn ngân hàng</option>
              {banks.map((bank) => <option key={bank.code} value={bank.code}>{bank.shortName || bank.name}</option>)}
            </select>
          </label>
          <label className="transfer-field">
            Số tài khoản nhận
            <input className="input mt-1" inputMode="numeric" autoComplete="off" maxLength={19} value={form.accountNumber} onChange={event => changeRecipient({ accountNumber: event.target.value.replace(/\D/g, '') })} placeholder="Nhập số tài khoản" required disabled={fieldsLocked || walletLoading || !!walletError}/>
            {form.accountNumber && !validAccountNumber(form.accountNumber) && <span className="mt-1 block text-xs text-rose-600">Số tài khoản cần từ 4 đến 19 chữ số.</span>}
          </label>
          <label className="transfer-field">
            Tên người nhận
            <div className="transfer-recipient-row">
              <input className="input min-w-0 flex-1 uppercase" maxLength={100} readOnly={!!provider?.recipientLookup} value={form.recipientName} onChange={event => { setForm(current => ({ ...current, recipientName: event.target.value.toLocaleUpperCase('vi-VN') })); setLookupMessage(''); }} placeholder={provider?.recipientLookup ? "Bấm tra cứu để lấy tên" : "Nhập tên người nhận"} required disabled={fieldsLocked || walletLoading || !!walletError}/>
              {provider?.recipientLookup && <button className="btn-secondary shrink-0" type="button" onClick={() => void lookupRecipient()} disabled={fieldsLocked || !selectedBank || !validAccountNumber(form.accountNumber)} aria-label="Tra cứu tên người nhận"><Search size={16}/>{lookingUp ? 'Đang tra cứu' : 'Tra cứu'}</button>}
            </div>
            {provider?.recipientLookup && <span className="mt-1 block text-xs text-slate-500">Tên tra cứu cần được đối chiếu trước khi xác nhận.</span>}
            {lookupMessage && <span role="status" className="mt-1 block text-xs text-emerald-700">{lookupMessage}</span>}
          </label>
          <label className="transfer-field">
            Số tiền (VND)
            <input className="input mt-1" type="number" min="1000" step="1" max={sourceWallet ? Number(sourceWallet.balance) : undefined} value={form.amount} onChange={(event) => setForm((current) => ({ ...current, amount: event.target.value }))} required disabled={fieldsLocked || walletLoading || !!walletError}/>
          </label>
          <label className="transfer-field">
            Nội dung chuyển khoản (tùy chọn)
            <input className="input mt-1" maxLength={180} value={form.note} onChange={(event) => setForm((current) => ({ ...current, note: event.target.value }))} disabled={fieldsLocked || walletLoading || !!walletError}/>
          </label>
        </div>
        {data.historyError && <p className="transfer-alert">Chưa tải được lịch sử. Hãy làm mới lịch sử trước khi gửi lệnh mới.</p>}
        {sourceWallet && Number(form.amount) > Number(sourceWallet.balance) && <p className="mt-3 text-sm text-rose-600">Số tiền vượt quá số dư đang theo dõi.</p>}

        {!reviewing ? <button type="submit" className="btn-primary mt-5" disabled={!validForm}>
          <ArrowLeftRight size={17}/>Kiểm tra và xác nhận
        </button> : <div className="mt-5 rounded-xl border border-amber-300 bg-amber-50 p-4">
          <h2 className="font-bold text-amber-950">Xác nhận lệnh chuyển</h2>
          <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
            <div><dt className="text-slate-500">Từ</dt><dd className="font-semibold">{sourceWallet?.name}</dd></div>
            <div><dt className="text-slate-500">Đến</dt><dd className="font-semibold">{form.recipientName} · {selectedBank?.name}</dd></div>
            <div><dt className="text-slate-500">Tài khoản</dt><dd className="font-semibold">••••{form.accountNumber.slice(-4)}</dd></div>
            <div><dt className="text-slate-500">Số tiền</dt><dd className="font-semibold">{money(amount, 'VND')}</dd></div>
            <div className="sm:col-span-2"><dt className="text-slate-500">Nội dung</dt><dd className="font-semibold">{form.note || 'Không có'}</dd></div>
          </dl>
          <p className="mt-3 text-xs text-amber-900">Sau khi xác nhận, số dư ví sẽ được giữ theo dõi trong lúc chờ đối tác. Không gửi lệnh lần nữa khi giao dịch đang chờ.</p>
          {uncertain && <p className="mt-3 text-sm font-semibold text-amber-950">Chưa rõ kết quả. Kiểm tra lại bằng cùng mã giao dịch; không tạo lệnh mới hoặc tải lại trang trong khi chưa đối soát.</p>}
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" className="btn-primary" onClick={() => void confirmTransfer()} disabled={sending || (!validForm && !uncertain)}>
              <CheckCircle2 size={17}/>{sending ? 'Đang gửi lệnh…' : uncertain ? 'Kiểm tra lại cùng lệnh' : 'Xác nhận chuyển'}
            </button>
            <button type="button" className="btn-secondary" onClick={cancelReview} disabled={sending || uncertain}>Quay lại</button>
          </div>
        </div>}
        {(transferPending || historyPending) && <p role="status" className="mt-3 text-sm text-amber-800">Có lệnh đang chờ đối tác phản hồi. Kiểm tra trạng thái trong lịch sử trước khi tạo lệnh mới.</p>}
      </form>}

      {activeTransfer && <section className="card mt-5" aria-live="polite">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-bold">Kết quả lệnh chuyển</h2>
          <TransferStatus status={activeTransfer.status}/>
        </div>
        <p className="mt-3 text-sm">{activeTransfer.destinationBankName} · {activeTransfer.destinationAccountName} · {activeTransfer.destinationAccount}</p>
        <p className="mt-1 text-lg font-bold">{money(activeTransfer.amount, activeTransfer.fromWallet?.currency || 'VND')}</p>
        {activeTransfer.status === 'SUCCESS' && <p className="mt-2 text-sm text-emerald-800">Đối tác đã xác nhận giao dịch thành công.</p>}
        {['PENDING', 'PROCESSING'].includes(activeTransfer.status) && <p className="mt-2 text-sm text-amber-800">Đang kiểm tra trạng thái tự động. Số dư sẽ được hoàn nếu đối tác xác nhận thất bại.</p>}
        {activeTransfer.status === 'FAILED' && <p className="mt-2 text-sm text-rose-800">{activeTransfer.failureMessage || 'Đối tác đã từ chối giao dịch.'}</p>}
      </section>}

    </div>
  );
}
