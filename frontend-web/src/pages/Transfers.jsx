import { usePrivateMoney } from '../contexts/Privacy';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, ArrowLeftRight, CheckCircle2, Clock3, Plus, Search, WalletCards } from 'lucide-react';
import { Link } from 'react-router-dom';
import { api } from '../services/api';
import '../styles/Transfers.css';

const formatWalletMoney = (value, currency) => new Intl.NumberFormat('vi-VN', { style: 'currency', currency: currency || 'VND' }).format(value || 0);
const walletTypeLabel = (type) => type === 'bank' ? 'Ngân hàng' : type === 'ewallet' ? 'Ví điện tử' : 'Tiền mặt';
const validAccountNumber = (account) => /^[0-9]{4,19}$/.test(account);
const statusLabels = {
  PENDING: 'Chờ đối tác xác nhận',
  PROCESSING: 'Đang xử lý',
  SUCCESS: 'Đã xác nhận thành công',
  FAILED: 'Thất bại — số dư đã được hoàn',
  REVERSED: 'Đã hoàn giao dịch'
};

function TransferStatus({ status }) {
  const Icon = ['PENDING', 'PROCESSING'].includes(status) ? Clock3 : status === 'SUCCESS' ? CheckCircle2 : AlertCircle;
  const style = status === 'SUCCESS' ? 'bg-emerald-50 text-emerald-800' :
    ['PENDING', 'PROCESSING'].includes(status) ? 'bg-amber-50 text-amber-800' : 'bg-rose-50 text-rose-800';
  return <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${style}`}><Icon size={14}/>{statusLabels[status] || status}</span>;
}

export default function Transfers() {
  const money = usePrivateMoney(formatWalletMoney);
  const [wallets, setWallets] = useState([]);
  const [items, setItems] = useState([]);
  const [provider, setProvider] = useState(null);
  const [banks, setBanks] = useState([]);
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

  const load = useCallback(async () => {
    setLoadError('');
    try {
      const [walletResponse, transferResponse, providerResponse] = await Promise.all([
        api.get('/wallets'),
        api.get('/wallets/transfers'),
        api.get('/payments/provider')
      ]);
      const vndWallets = walletResponse.data.filter((wallet) => wallet.currency === 'VND');
      setWallets(walletResponse.data);
      setItems(transferResponse.data.items);
      setProvider(providerResponse.data);
      setForm((current) => ({
        ...current,
        fromWalletId: vndWallets.some((wallet) => wallet.id === current.fromWalletId)
          ? current.fromWalletId
          : vndWallets[0]?.id || ''
      }));
      if (providerResponse.data.available) {
        const bankResponse = await api.get('/payments/banks');
        setBanks(bankResponse.data);
      } else {
        setBanks([]);
      }
    } catch (requestError) {
      setLoadError(requestError.response?.data?.message || 'Không thể tải dữ liệu chuyển khoản.');
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const sourceWallet = wallets.find((wallet) => wallet.id === form.fromWalletId && wallet.currency === 'VND');
  const amount = Number(form.amount);
  const validAmount = Number.isSafeInteger(amount) && amount >= 1000 && amount <= Number(sourceWallet?.balance || 0);
  const selectedBank = banks.find((bank) => bank.code === form.bankCode);
  const transferPending = Boolean(activeTransfer && ['PENDING', 'PROCESSING'].includes(activeTransfer.status));
  const validForm = Boolean(provider?.available && !transferPending && sourceWallet && selectedBank &&
    validAccountNumber(form.accountNumber) && form.recipientName.trim() && validAmount);

  const lookupRecipient = async () => {
    if (!selectedBank || !validAccountNumber(form.accountNumber) || lookingUp) return;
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
    setError('');
    setReviewing(true);
  };

  const confirmTransfer = async () => {
    if (!validForm || sending || !idempotencyKey.current) return;
    setSending(true);
    setError('');
    try {
      const response = await api.post('/payments/transfers', {
        fromWalletId: sourceWallet.id,
        bankCode: selectedBank.code,
        accountNumber: form.accountNumber,
        recipientName: form.recipientName.trim(),
        amount,
        note: form.note.trim() || undefined
      }, { headers: { 'Idempotency-Key': idempotencyKey.current } });
      const transfer = response.data.transfer;
      setActiveTransfer(transfer);
      setReviewing(false);
      if (!['PENDING', 'PROCESSING'].includes(transfer.status)) {
        idempotencyKey.current = '';
        setForm((current) => ({ ...current, accountNumber: '', recipientName: '', amount: '', note: '' }));
        await load();
      }
    } catch (requestError) {
      if (requestError.response?.status && requestError.response.status < 500) idempotencyKey.current = '';
      setError(requestError.response?.data?.message || 'Không thể gửi lệnh chuyển khoản. Nếu kết nối gián đoạn, hãy thử lại cùng thông tin để tránh tạo lệnh trùng.');
    } finally {
      setSending(false);
    }
  };

  useEffect(() => {
    if (!activeTransfer || !['PENDING', 'PROCESSING'].includes(activeTransfer.status)) return undefined;
    let active = true;
    const refresh = async () => {
      try {
        const response = await api.get(`/payments/transfers/${activeTransfer.id}?refresh=true`);
        if (!active) return;
        const updated = response.data.transfer;
        setActiveTransfer(updated);
        if (!['PENDING', 'PROCESSING'].includes(updated.status)) {
          idempotencyKey.current = '';
          setForm((current) => ({ ...current, accountNumber: '', recipientName: '', amount: '', note: '' }));
          await load();
        }
      } catch {
        if (active) setError('Chưa thể cập nhật trạng thái từ đối tác. Giao dịch vẫn đang chờ xác nhận; vui lòng kiểm tra lại sau.');
      }
    };
    const timer = window.setInterval(() => { void refresh(); }, 5000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [activeTransfer?.id, activeTransfer?.status, load]);

  const cancelReview = () => {
    setReviewing(false);
    idempotencyKey.current = '';
  };

  return (
    <div className="page-transfers">
      <p className="text-sm text-slate-500">Chuyển tiền qua đối tác thanh toán đã cấu hình</p>
      <h1 className="mt-1 text-2xl font-bold">Chuyển khoản liên ngân hàng</h1>
      <p className="mt-2 max-w-3xl text-sm text-slate-600">
        Lệnh chuyển được gửi qua máy chủ tới đối tác. SafeSpend chỉ hiển thị thành công sau khi nhận xác nhận có thể kiểm chứng từ đối tác.
      </p>
      {loadError && <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{loadError}</p>}
      {error && <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      {provider && !provider.available && (
        <section className="mt-5 max-w-3xl rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950" role="status">
          <h2 className="font-bold">Chuyển khoản đang tạm khóa</h2>
          <p className="mt-1 text-sm">{provider.reason || 'Chưa cấu hình đối tác thanh toán.'} Chưa có tiền nào bị trừ khỏi ví.</p>
        </section>
      )}

      {provider?.available && <form onSubmit={beginReview} className="card mt-5 max-w-3xl">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="text-sm">
            Tài khoản nguồn
            <select className="input mt-1" value={form.fromWalletId} onChange={(event) => setForm((current) => ({ ...current, fromWalletId: event.target.value }))} required disabled={reviewing || transferPending}>
              <option value="">Chọn ví VND của bạn</option>
              {wallets.filter((wallet) => wallet.currency === 'VND').map((wallet) => (
                <option key={wallet.id} value={wallet.id}>{walletTypeLabel(wallet.type)} — {wallet.name} · {money(wallet.balance, wallet.currency)}</option>
              ))}
            </select>
            {sourceWallet && <span className="mt-1 block text-xs text-slate-500">Số dư theo dõi: {money(sourceWallet.balance, sourceWallet.currency)}</span>}
          </label>
          <label className="text-sm">
            Ngân hàng nhận
            <select className="input mt-1" value={form.bankCode} onChange={(event) => setForm((current) => ({ ...current, bankCode: event.target.value }))} required disabled={reviewing || transferPending}>
              <option value="">Chọn ngân hàng</option>
              {banks.map((bank) => <option key={bank.code} value={bank.code}>{bank.shortName || bank.name}</option>)}
            </select>
          </label>
          <label className="text-sm">
            Số tài khoản nhận
            <input className="input mt-1" inputMode="numeric" autoComplete="off" maxLength={19} value={form.accountNumber} onChange={(event) => setForm((current) => ({ ...current, accountNumber: event.target.value.replace(/\D/g, '') }))} placeholder="Nhập số tài khoản" required disabled={reviewing || transferPending}/>
            {form.accountNumber && !validAccountNumber(form.accountNumber) && <span className="mt-1 block text-xs text-rose-600">Số tài khoản cần từ 4 đến 19 chữ số.</span>}
          </label>
          <label className="text-sm">
            Tên người nhận
            <div className="mt-1 flex gap-2">
              <input className="input min-w-0 flex-1 uppercase" maxLength={100} value={form.recipientName} onChange={(event) => setForm((current) => ({ ...current, recipientName: event.target.value.toLocaleUpperCase('vi-VN') }))} placeholder="Tên do đối tác tra cứu hoặc nhập" required disabled={reviewing || transferPending}/>
              {provider.recipientLookup && <button className="btn-secondary shrink-0" type="button" onClick={() => void lookupRecipient()} disabled={lookingUp || transferPending || !selectedBank || !validAccountNumber(form.accountNumber)} aria-label="Tra cứu tên người nhận"><Search size={16}/>{lookingUp ? 'Đang tra cứu' : 'Tra cứu'}</button>}
            </div>
            {provider.recipientLookup && <span className="mt-1 block text-xs text-slate-500">Tên tra cứu cần được đối chiếu trước khi xác nhận.</span>}
            {lookupMessage && <span role="status" className="mt-1 block text-xs text-emerald-700">{lookupMessage}</span>}
          </label>
          <label className="text-sm">
            Số tiền (VND)
            <input className="input mt-1" type="number" min="1000" step="1000" max={sourceWallet ? Number(sourceWallet.balance) : undefined} value={form.amount} onChange={(event) => setForm((current) => ({ ...current, amount: event.target.value }))} required disabled={reviewing || transferPending}/>
          </label>
          <label className="text-sm">
            Nội dung chuyển khoản (tùy chọn)
            <input className="input mt-1" maxLength={180} value={form.note} onChange={(event) => setForm((current) => ({ ...current, note: event.target.value }))} disabled={reviewing || transferPending}/>
          </label>
        </div>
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
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" className="btn-primary" onClick={() => void confirmTransfer()} disabled={sending}>
              <CheckCircle2 size={17}/>{sending ? 'Đang gửi lệnh…' : 'Xác nhận chuyển'}
            </button>
            <button type="button" className="btn-secondary" onClick={cancelReview} disabled={sending}>Quay lại</button>
          </div>
        </div>}
        {transferPending && <p role="status" className="mt-3 text-sm text-amber-800">Đang chờ đối tác phản hồi; tạm khóa tạo lệnh mới để tránh chuyển trùng.</p>}
      </form>}

      {activeTransfer && <section className="card mt-5 max-w-3xl" aria-live="polite">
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

      <section className="card mt-5 max-w-5xl">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-bold">Các tài khoản của bạn</h2>
            <p className="mt-1 text-sm text-slate-500">Số dư theo dõi riêng trong SafeSpend.</p>
          </div>
          <Link to="/wallets" className="btn-secondary"><Plus size={16}/>Quản lý tài khoản</Link>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {wallets.map((wallet) => (
            <article key={wallet.id} className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="flex items-center gap-2 text-sm text-slate-500"><WalletCards size={16}/>{walletTypeLabel(wallet.type)}</div>
              <h3 className="mt-3 font-semibold text-slate-800">{wallet.name}</h3>
              <p className="mt-1 text-lg font-bold">{money(wallet.balance, wallet.currency)}</p>
            </article>
          ))}
          {!wallets.length && <p className="text-sm text-slate-500">Bạn chưa tạo tài khoản. Thêm ví ở mục Quản lý tài khoản để bắt đầu.</p>}
        </div>
      </section>

      <section className="card mt-5">
        <h2 className="font-bold">Lịch sử chuyển khoản</h2>
        <div className="mt-3 divide-y">
          {items.map((item) => {
            const storedAccount = item.destinationAccount || '';
            const maskedAccount = storedAccount.startsWith('••••') ? storedAccount : `••••${storedAccount.slice(-4)}`;
            const recipient = item.toWallet?.name || `${item.destinationAccountName} · ${item.destinationBankName} · ${maskedAccount}`;
            return (
              <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                <div>
                  <b>{item.fromWallet?.name} → {recipient}</b>
                  <p className="text-xs text-slate-500">{new Date(item.transferredAt).toLocaleString('vi-VN')} · {item.note || (item.toWallet ? 'Chuyển nội bộ' : 'Chuyển khoản liên ngân hàng')}</p>
                  {item.providerName && <div className="mt-1"><TransferStatus status={item.status}/></div>}
                  {!item.toWallet && !item.providerName && item.status === 'PENDING' && <span className="mt-1 inline-block rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800">Chuyển khoản cũ — cần đối soát</span>}
                </div>
                <b>{money(item.amount, item.fromWallet?.currency)}</b>
              </div>
            );
          })}
          {!items.length && <p className="py-8 text-center text-sm text-slate-400">Chưa có lần chuyển khoản nào.</p>}
        </div>
      </section>
    </div>
  );
}
