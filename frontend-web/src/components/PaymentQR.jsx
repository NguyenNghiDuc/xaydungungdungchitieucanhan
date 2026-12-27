import { useState } from 'react';
import { BanksObject, QRPay } from 'vietnam-qr-pay';
import { QRCodeSVG } from 'qrcode.react';
import { QrCode } from 'lucide-react';

const banks = Object.values(BanksObject).filter(bank => bank.vietQRStatus === 1 && bank.bin)
  .sort((a, b) => a.shortName.localeCompare(b.shortName));

export default function PaymentQR({ name, amount }) {
  const [open, setOpen] = useState(false);
  const [bank, setBank] = useState('');
  const [account, setAccount] = useState('');
  if (!Number.isSafeInteger(amount) || amount <= 0) return null;
  const value = open && bank && /^[0-9]{4,19}$/.test(account) && QRPay.initVietQR({
    bankBin: bank, bankNumber: account, amount: String(amount), purpose: 'Chia tien'
  }).build();
  return <div className="mt-1">
    <button type="button" className="inline-flex items-center gap-1 text-sm font-semibold text-emerald-700" aria-expanded={open}
      onClick={() => { setOpen(!open); setAccount(''); setBank(''); }}>
      <QrCode size={16} />{open ? 'Đóng mã QR' : 'Tạo QR trả ' + name}
    </button>
    {open && <div className="mt-2 space-y-3 rounded-xl border p-3 text-sm">
      <p>Nhập tài khoản nhận của <b>{name}</b>. Dữ liệu chỉ dùng để tạo QR trên thiết bị.</p>
      <select className="input" aria-label="Ngân hàng nhận" value={bank} onChange={e => setBank(e.target.value)}>
        <option value="">Chọn ngân hàng</option>
        {banks.map(b => <option value={b.bin} key={b.key}>{b.shortName}</option>)}
      </select>
      <input className="input" inputMode="numeric" autoComplete="off" aria-label="Số tài khoản nhận" placeholder="Số tài khoản nhận"
        maxLength={19} value={account} onChange={e => setAccount(e.target.value.replace(/\s/g, ''))} />
      {account && !/^[0-9]{4,19}$/.test(account) && <p>Số tài khoản cần từ 4 đến 19 chữ số.</p>}
      {value && <div className="text-center"><QRCodeSVG className="mx-auto max-w-full" title="VietQR chia tiền" value={value} size={216} marginSize={4} />
        <strong>{amount.toLocaleString('vi-VN')} ₫</strong>
        <p>Kiểm tra tên người nhận và số tiền trên ứng dụng ngân hàng. Chủ nhóm đánh dấu đã trả sau khi xác nhận.</p>
      </div>}
    </div>}
  </div>;
}
