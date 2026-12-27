import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CloudOff, Download, Wifi } from 'lucide-react';
import { api } from '../services/api';
import { discard, enqueue, forgetSnapshot, pending, prepare, snapshot, syncDrafts } from '../services/offline';
import { useAuth } from '../contexts/AuthContext';
import { usePrivateMoney } from '../contexts/Privacy';

let promptEvent;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  promptEvent = e;
  window.dispatchEvent(new Event('safespend:install'));
});
const sync = (id, confirmed) => syncDrafts(id, (draft) => api.post('/transactions', draft), confirmed);
const standalone = () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone;

function useDevice(id) {
  const [, render] = useState(0);
  useEffect(() => {
    const update = () => render((n) => n + 1);
    const events = ['online', 'offline', 'storage', 'safespend:queue', 'safespend:install'];
    events.forEach((name) => window.addEventListener(name, update));
    return () => events.forEach((name) => window.removeEventListener(name, update));
  }, []);
  const data = snapshot();
  return { online: navigator.onLine, rows: pending(id), data: data?.userId === id ? data : null };
}

export function OfflineStatus({ userId }) {
  const { online, rows, data } = useDevice(userId);
  useEffect(() => {
    const reconnect = () => {
      if (!navigator.onLine) return;
      prepare(userId, api).catch(() => {});
      sync(userId).catch(() => {});
    };
    reconnect();
    window.addEventListener('online', reconnect);
    return () => window.removeEventListener('online', reconnect);
  }, [userId]);
  if (online && !rows.length) return null;
  return (
    <Link
      className="mb-4 flex flex-wrap items-center gap-2 rounded-xl bg-amber-50 p-3 text-sm font-semibold text-amber-900"
      to="/offline"
    >
      <CloudOff size={18} />
      {online
        ? 'Kiểm tra đồng bộ'
        : data
          ? 'Mất mạng · Ghi chi ngoại tuyến'
          : 'Mất mạng · Chưa bật ghi ngoại tuyến'}{' '}
      · {rows.length} bản nháp
    </Link>
  );
}

function Capture({ data, onSave }) {
  const [message, setMessage] = useState('');
  function save(e) {
    e.preventDefault();
    const form = e.currentTarget;
    try {
      enqueue(data, Object.fromEntries(new FormData(form)));
      form.reset();
      setMessage('Đã lưu trên thiết bị. Số dư sẽ cập nhật sau khi đồng bộ.');
      onSave?.();
    } catch (error) {
      setMessage(
        error.name === 'Error'
          ? error.message
          : 'Không lưu được bản nháp. Kiểm tra dung lượng trình duyệt và kết nối HTTPS.'
      );
    }
  }
  return (
    <form onSubmit={save} className="card space-y-4">
      <h2 className="text-lg font-bold">Ghi chi ngoại tuyến</h2>
      <label className="block text-sm">
        Ví chi tiêu
        <select name="walletId" className="input mt-1" required defaultValue="">
          <option value="">Chọn ví</option>
          {data.wallets.map((w) => (
            <option key={w.id} value={w.id}>
              {w.name} · {w.currency}
            </option>
          ))}
        </select>
      </label>
      <label className="block text-sm">
        Số tiền
        <input
          className="input mt-1"
          name="amount"
          type="number"
          min="0.01"
          step="0.01"
          max="9999999999999.99"
          required
        />
      </label>
      <label className="block text-sm">
        Nội dung
        <input className="input mt-1" name="note" maxLength="500" required placeholder="Ví dụ Grab đi học" />
      </label>
      <label className="block text-sm">
        Danh mục
        <select name="categoryId" className="input mt-1">
          <option value="">Áp dụng quy tắc khi đồng bộ</option>
          {data.categories
            .filter((c) => c.type === 'expense')
            .map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
        </select>
      </label>
      <button className="btn-primary w-full">Lưu bản nháp</button>
      {message && (
        <p role="status" className="text-sm">
          {message}
        </p>
      )}
    </form>
  );
}

// No authenticated routes or ledger data are exposed during a failed session restore.
export function ColdCapture({ data }) {
  const { rows, online } = useDevice(data.userId);
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    const reconnect = () => {
      if (!dirty) window.location.reload();
    };
    window.addEventListener('online', reconnect);
    return () => window.removeEventListener('online', reconnect);
  }, [dirty]);
  return (
    <main className="mx-auto max-w-md space-y-4 p-5" onInput={() => setDirty(true)}>
      <h1 className="text-2xl font-bold">SafeSpend · Ngoại tuyến</h1>
      <p className="text-sm">Chưa kết nối máy chủ. Có {rows.length} bản nháp chờ đồng bộ.</p>
      <Capture
        data={data}
        onSave={() => {
          setDirty(false);
          if (online) window.location.reload();
        }}
      />
      <button className="btn-secondary w-full" onClick={() => window.location.reload()}>
        Kết nối lại
      </button>
    </main>
  );
}

function Install() {
  const [installed, setInstalled] = useState(standalone);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const done = () => {
      promptEvent = null;
      setInstalled(true);
    };
    window.addEventListener('appinstalled', done);
    if ('serviceWorker' in navigator) navigator.serviceWorker.ready.then(() => setReady(true)).catch(() => {});
    return () => window.removeEventListener('appinstalled', done);
  }, []);
  async function install() {
    const event = promptEvent;
    promptEvent = null;
    window.dispatchEvent(new Event('safespend:install'));
    await event.prompt();
  }
  return (
    <section className="card space-y-3 text-sm leading-6">
      <h2 className="flex items-center gap-2 text-lg font-bold">
        <Download size={19} />
        {installed ? 'SafeSpend đã được cài' : 'Cài SafeSpend'}
      </h2>
      {!installed && (
        <>
          {promptEvent && (
            <button onClick={install} className="btn-primary">
              Cài ứng dụng
            </button>
          )}
          <p>
            <b>iPhone, iPad</b> · Trong Safari, chọn Chia sẻ → Thêm vào Màn hình chính.
          </p>
          <p>
            <b>Android, máy tính</b> · Mở trình đơn trình duyệt và chọn Cài đặt ứng dụng nếu có.
          </p>
        </>
      )}
      <p className="text-slate-500">
        {ready
          ? 'Giao diện đã sẵn sàng để mở khi mất mạng.'
          : 'Để mở lại khi mất mạng, cần bản triển khai HTTPS có hỗ trợ lưu ngoại tuyến.'}
      </p>
    </section>
  );
}

export default function Offline() {
  const { user } = useAuth();
  const { rows, data, online } = useDevice(user.id);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const money = usePrivateMoney(
    (value, currency) => Number(value).toLocaleString('vi-VN') + ' ' + (currency || '')
  );
  async function run(action) {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch {
      setError('Chưa thể cập nhật. Kiểm tra kết nối và quyền lưu trên thiết bị.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Ngoại tuyến và cài đặt</h1>
        <span className="flex items-center gap-2 text-sm">
          {online ? <Wifi size={18} /> : <CloudOff size={18} />}
          {online ? 'Có mạng' : 'Mất mạng'}
        </span>
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <div className="space-y-4">
          <section className="card space-y-3 text-sm leading-6">
            <h2 className="font-bold">Chỉ bật trên thiết bị cá nhân</h2>
            <p>
              Tên ví, danh mục và bản nháp được lưu trong trình duyệt, không mã hóa riêng. Bản nháp còn lại sau khi
              đăng xuất và chỉ gửi khi mở SafeSpend bằng đúng tài khoản có mạng. Xóa dữ liệu trình duyệt sẽ làm mất
              bản chưa gửi.
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                className={data ? 'btn-secondary' : 'btn-primary'}
                disabled={!online || busy}
                onClick={() => run(() => prepare(user.id, api, true))}
              >
                {data ? 'Cập nhật danh sách ví' : 'Bật ghi ngoại tuyến'}
              </button>
              {data && (
                <button className="btn-secondary" onClick={forgetSnapshot}>
                  Tắt ghi ngoại tuyến
                </button>
              )}
            </div>
          </section>
          {data && (
            <Capture
              data={data}
              onSave={() => {
                if (online) run(() => sync(user.id));
              }}
            />
          )}
        </div>
        <div className="space-y-4">
          <section className="card space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-bold">Chờ đồng bộ ({rows.length})</h2>
              <button
                className="btn-secondary"
                disabled={!online || !rows.length || busy}
                onClick={() => run(() => sync(user.id))}
              >
                Đồng bộ ngay
              </button>
            </div>
            {!rows.length && <p className="text-sm text-slate-500">Không có bản nháp chờ gửi.</p>}
            {rows.map(({ draft, error, risk }) => {
              const wallet = data?.wallets.find((w) => w.id === draft.walletId);
              return (
                <div className="space-y-2 break-words border-t pt-3 text-sm" key={draft.draftId}>
                  <strong>
                    {draft.note} · {money(draft.amount, wallet?.currency)}
                  </strong>
                  <p>
                    {wallet?.name} · {new Date(draft.date).toLocaleString('vi-VN')}
                  </p>
                  {error && (
                    <p role="alert" className="text-rose-600">
                      {error}
                    </p>
                  )}
                  <div className="flex flex-wrap gap-4">
                    {risk && (
                      <button
                        className="btn-secondary"
                        disabled={!online || busy}
                        onClick={() =>
                          confirm('Xác nhận ghi giao dịch này dù có cảnh báo?') &&
                          run(() => sync(user.id, draft.draftId))
                        }
                      >
                        Xác nhận và gửi
                      </button>
                    )}
                    <button
                      className="text-rose-600"
                      disabled={busy}
                      onClick={() =>
                        confirm('Bỏ bản nháp trên máy? Thao tác này không hoàn tác giao dịch đã gửi.') &&
                        discard(draft)
                      }
                    >
                      Bỏ bản nháp
                    </button>
                  </div>
                </div>
              );
            })}
          </section>
          <Install />
        </div>
      </div>
    </div>
  );
}
