import { usePrivateMoney } from '../contexts/Privacy';
import { useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight, CheckCircle2, Plus, QrCode, WalletCards } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { BanksObject, QRPay } from 'vietnam-qr-pay';
import { Link } from 'react-router-dom';
import { api } from '../services/api';
import '../styles/Transfers.css';

const banks = Object.values(BanksObject)
  .filter((bank) => bank.vietQRStatus === 1 && bank.bin)
  .sort((a, b) => a.shortName.localeCompare(b.shortName));
const formatWalletMoney = (value, currency) => new Intl.NumberFormat('vi-VN', { style: 'currency', currency: currency || 'VND' }).format(value || 0);
const walletTypeLabel = (type) => type === 'bank' ? 'Ngân hàng' : type === 'ewallet' ? 'Ví điện tử' : 'Tiền mặt';
const validAccountNumber = (account) => /^[0-9]{4,19}$/.test(account);

export default function Transfers() {
  const money = usePrivateMoney(formatWalletMoney);
  const [wallets, setWallets] = useState([]);
  const [items, setItems] = useState([]);
  const [form, setForm] = useState({
    fromWalletId: '',
    bankBin: '',
    accountNumber: '',
    accountName: '',
    amount: '',
    note: ''
  });
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);

  const load = async () => {
    try {
      const [walletResponse, transferResponse] = await Promise.all([
        api.get('/wallets'),
        api.get('/wallets/transfers')
      ]);
      const vndWallets = walletResponse.data.filter((wallet) => wallet.currency === 'VND');
      setWallets(walletResponse.data);
      setItems(transferResponse.data.items);
      setForm((current) => ({
        ...current,
        fromWalletId: vndWallets.some((wallet) => wallet.id === current.fromWalletId)
          ? current.fromWalletId
          : vndWallets[0]?.id || ''
      }));
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Không thể tải dữ liệu chuyển khoản.');
    }
  };

  useEffect(() => { load(); }, []);

  const sourceWallet = wallets.find((wallet) => wallet.id === form.fromWalletId && wallet.currency === 'VND');
  const amount = Number(form.amount);
  const validAmount = Number.isSafeInteger(amount) && amount >= 1000 && amount <= Number(sourceWallet?.balance || 0);
  const selectedBank = banks.find((bank) => bank.bin === form.bankBin);
  const qrValue = useMemo(() => {
    if (!selectedBank || !validAccountNumber(form.accountNumber) || !validAmount || !sourceWallet) return '';
    return QRPay.initVietQR({
      bankBin: selectedBank.bin,
      bankNumber: form.accountNumber,
      amount: String(amount),
      purpose: 'Chuyen tien'
    }).build();
  }, [amount, form.accountNumber, selectedBank, sourceWallet, validAmount]);

  const confirmTransfer = async () => {
    if (!qrValue || sending || !sourceWallet) return;
    const confirmed = window.confirm('Chỉ tiếp tục nếu bạn đã chuyển thành công trong ứng dụng ngân hàng và đã kiểm tra đúng tên người nhận, ngân hàng, số tiền. SafeSpend không thể xác minh giao dịch ngân hàng.');
    if (!confirmed) return;
    setSending(true);
    setError('');
    setMessage('');
    try {
      await api.post('/wallets/external-transfers', {
        fromWalletId: sourceWallet.id,
        bankName: selectedBank.shortName,
        bankBin: selectedBank.bin,
        accountNumber: form.accountNumber,
        accountName: form.accountName.trim(),
        amount,
        note: form.note.trim() || undefined
      });
      setMessage('Đã ghi nhận chuyển khoản. Số dư ví trong SafeSpend đã được cập nhật.');
      setForm((current) => ({ ...current, amount: '', note: '' }));
      await load();
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Không thể ghi nhận chuyển khoản.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div>
      <p className="text-sm text-slate-500">Tạo VietQR để chuyển từ app ngân hàng của bạn</p>
      <h1 className="mt-1 text-2xl font-bold">Chuyển khoản liên ngân hàng</h1>
      <p className="mt-2 max-w-3xl text-sm text-slate-600">
        Nhập thông tin người nhận, quét mã bằng ứng dụng ngân hàng và tự xác nhận giao dịch ở đó. SafeSpend chỉ tạo mã VietQR và cập nhật số dư theo xác nhận của bạn; ứng dụng không tự gửi hoặc xác minh tiền đã đến.
      </p>
      {error && <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {message && <p role="status" className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-700">{message}</p>}

      <form onSubmit={(event) => { event.preventDefault(); void confirmTransfer(); }} className="card mt-5 max-w-3xl">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="text-sm">
            Trừ tiền từ tài khoản
            <select className="input mt-1" value={form.fromWalletId} onChange={(event) => setForm((current) => ({ ...current, fromWalletId: event.target.value }))} required>
              <option value="">Chọn ví VND của bạn</option>
              {wallets.filter((wallet) => wallet.currency === 'VND').map((wallet) => (
                <option key={wallet.id} value={wallet.id}>{walletTypeLabel(wallet.type)} — {wallet.name} · {money(wallet.balance, wallet.currency)}</option>
              ))}
            </select>
            {sourceWallet && <span className="mt-1 block text-xs text-slate-500">Số dư theo dõi: {money(sourceWallet.balance, sourceWallet.currency)}</span>}
          </label>
          <label className="text-sm">
            Ngân hàng nhận
            <select className="input mt-1" value={form.bankBin} onChange={(event) => setForm((current) => ({ ...current, bankBin: event.target.value }))} required>
              <option value="">Chọn ngân hàng</option>
              {banks.map((bank) => <option key={bank.key} value={bank.bin}>{bank.shortName}</option>)}
            </select>
          </label>
          <label className="text-sm">
            Số tài khoản nhận
            <input className="input mt-1" inputMode="numeric" autoComplete="off" maxLength={19} value={form.accountNumber} onChange={(event) => setForm((current) => ({ ...current, accountNumber: event.target.value.replace(/\D/g, '') }))} placeholder="Nhập số tài khoản" required/>
            {form.accountNumber && !validAccountNumber(form.accountNumber) && <span className="mt-1 block text-xs text-rose-600">Số tài khoản cần từ 4 đến 19 chữ số.</span>}
          </label>
          <label className="text-sm">
            Tên người nhận
            <input className="input mt-1 uppercase" maxLength={100} value={form.accountName} onChange={(event) => setForm((current) => ({ ...current, accountName: event.target.value.toLocaleUpperCase('vi-VN') }))} placeholder="Nhập tên để đối chiếu" required/>
            <span className="mt-1 block text-xs text-slate-500">Đối chiếu tên hiện trên ứng dụng ngân hàng trước khi xác nhận.</span>
          </label>
          <label className="text-sm">
            Số tiền (VND)
            <input className="input mt-1" type="number" min="1000" step="1000" max={sourceWallet ? Number(sourceWallet.balance) : undefined} value={form.amount} onChange={(event) => setForm((current) => ({ ...current, amount: event.target.value }))} required/>
          </label>
          <label className="text-sm">
            Nội dung chuyển khoản (tùy chọn)
            <input className="input mt-1" maxLength={180} value={form.note} onChange={(event) => setForm((current) => ({ ...current, note: event.target.value }))}/>
          </label>
        </div>
        {sourceWallet && Number(form.amount) > Number(sourceWallet.balance) && <p className="mt-3 text-sm text-rose-600">Số tiền vượt quá số dư đang theo dõi.</p>}

        {qrValue && <div className="mt-6 rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 text-center">
          <div className="inline-flex items-center gap-2 font-semibold text-emerald-900"><QrCode size={18}/>Mã VietQR chuyển khoản</div>
          <QRCodeSVG className="mx-auto mt-3 max-w-full rounded-lg bg-white p-2" title="Mã VietQR chuyển khoản" value={qrValue} size={240} marginSize={4}/>
          <p className="mt-3 font-bold">{amount.toLocaleString('vi-VN')} ₫</p>
          <p className="mt-1 text-sm text-slate-600">{selectedBank.shortName} · tài khoản {form.accountNumber}</p>
          <p className="mt-2 text-xs text-amber-800">Dùng ứng dụng ngân hàng để quét. Kiểm tra ngân hàng, tên người nhận và số tiền trên màn hình ngân hàng trước khi gửi.</p>
        </div>}

        <button type="submit" className="btn-primary mt-5" disabled={!qrValue || !form.accountName.trim() || sending}>
          <CheckCircle2 size={17}/>{sending ? 'Đang ghi nhận…' : 'Tôi đã chuyển thành công — ghi nhận'}
        </button>
      </form>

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
            const recipient = item.toWallet?.name || `${item.destinationAccountName} · ${item.destinationBankName} · ••••${item.destinationAccount?.slice(-4) || ''}`;
            return (
              <div key={item.id} className="flex flex-wrap justify-between gap-2 py-3 text-sm">
                <div>
                  <b>{item.fromWallet?.name} → {recipient}</b>
                  <p className="text-xs text-slate-500">{new Date(item.transferredAt).toLocaleString('vi-VN')} · {item.note || (item.toWallet ? 'Chuyển nội bộ' : 'Chuyển khoản VietQR')}</p>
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
