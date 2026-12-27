import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Award, CalendarClock, ListFilter, Trophy } from 'lucide-react';
import { api } from '../services/api';
import { usePrivateMoney } from '../contexts/Privacy';

const fields = (form) => Object.fromEntries(new FormData(form));
const dateLabel = (date) => new Date(date).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
const today = () => new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
const format = (n, currency = 'VND') => Number(n).toLocaleString('vi-VN', { style: 'currency', currency });

function usePanel(paths) {
  const [data, setData] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  async function run(action) {
    if (action && busy) return;
    setBusy(true);
    setError('');
    try {
      if (action) await action();
      const responses = await Promise.all(paths.map((path) => api.get(path)));
      setData(responses.map((r) => r.data));
    } catch (e) {
      setError(e.response?.data?.message || 'Chưa thể cập nhật dữ liệu. Hãy thử lại.');
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    run();
  }, []);
  return { data, run, error, busy };
}

function Panel({ title, icon: Icon, summary, form, panel, children }) {
  return (
    <div className="space-y-5">
      <header className="flex items-start gap-3">
        <span className="rounded-2xl bg-emerald-100 p-3 text-emerald-800">
          <Icon size={24} />
        </span>
        <div>
          <h1 className="text-2xl font-bold">{title}</h1>
          <p className="mt-1 max-w-3xl text-sm leading-6 text-slate-500">{summary}</p>
        </div>
      </header>
      {panel.error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between rounded-xl bg-rose-50 p-3 text-sm text-rose-700"
        >
          {panel.error}
          <button className="btn-secondary" onClick={() => panel.run()}>
            Tải lại
          </button>
        </div>
      )}
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(280px,340px)_1fr]">
        <div className="card min-w-0">{form}</div>
        <div className="min-w-0 space-y-4 break-words" aria-busy={panel.busy}>
          {panel.busy && !panel.data.length ? <p role="status">Đang tải…</p> : children}
        </div>
      </div>
    </div>
  );
}

function WalletOptions({ wallets, selected }) {
  return (
    <label className="block text-sm">
      Ví ghi nhận
      <select className="input mt-1" name="walletId" required defaultValue={selected || ''}>
        <option value="">Chọn ví</option>
        {wallets.map((w) => (
          <option key={w.id} value={w.id}>
            {w.name} · {w.currency}
          </option>
        ))}
      </select>
    </label>
  );
}

function CategoryOptions({ categories, selected, optional = false }) {
  return (
    <label className="block text-sm">
      Danh mục
      <select className="input mt-1" name="categoryId" required={!optional} defaultValue={selected || ''}>
        <option value="">{optional ? 'Tự áp dụng quy tắc nếu có' : 'Chọn danh mục'}</option>
        {categories.map((c) => (
          <option key={c.id} value={c.id}>
            {c.type === 'expense' ? 'Chi' : 'Thu'} · {c.name}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Rules() {
  const panel = usePanel(['/advanced/rules', '/categories']);
  const {
    data: [rules = [], categories = []],
    run,
    busy
  } = panel;
  const [edit, setEdit] = useState(null);
  function save(e) {
    e.preventDefault();
    const form = e.currentTarget;
    run(async () => {
      if (edit) await api.patch('/advanced/rules/' + edit.id, fields(form));
      else await api.post('/advanced/rules', fields(form));
      form.reset();
      setEdit(null);
    });
  }
  return (
    <Panel
      title="Quy tắc phân loại"
      icon={ListFilter}
      panel={panel}
      summary="Khi bạn để trống danh mục, SafeSpend tìm từ khóa trong tên cửa hàng và ghi chú của giao dịch mới. Từ khóa dài nhất cùng loại thu hoặc chi được ưu tiên, không phân biệt hoa thường và dấu tiếng Việt."
      form={
        <form key={edit?.id || 'new'} className="space-y-4" onSubmit={save}>
          <h2 className="font-bold">{edit ? 'Sửa quy tắc' : 'Quy tắc mới'}</h2>
          <label className="block text-sm">
            Từ khóa
            <input
              className="input mt-1"
              name="keyword"
              required
              maxLength="80"
              placeholder="Ví dụ Grab"
              defaultValue={edit?.keyword}
            />
          </label>
          <CategoryOptions categories={categories} selected={edit?.categoryId} />
          <button disabled={busy} className="btn-primary w-full">
            Lưu quy tắc
          </button>
          {edit && (
            <button type="button" className="btn-secondary w-full" onClick={() => setEdit(null)}>
              Hủy
            </button>
          )}
        </form>
      }
    >
      {!rules.length && (
        <p className="card text-sm">
          Thử tạo quy tắc với từ khóa <b>Grab</b> và chọn danh mục di chuyển.
        </p>
      )}
      {rules.map((rule) => (
        <article key={rule.id} className="card flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-bold">{rule.keyword}</h2>
            <p className="text-sm text-slate-500">
              {rule.category.type === 'expense' ? 'Chi' : 'Thu'} · {rule.category.name}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <button
              disabled={busy}
              className="btn-secondary"
              aria-pressed={rule.active}
              onClick={() => run(() => api.patch('/advanced/rules/' + rule.id, { active: !rule.active }))}
            >
              {rule.active ? 'Đang bật' : 'Đã tắt'}
            </button>
            <button disabled={busy} className="font-semibold" onClick={() => setEdit(rule)}>
              Sửa
            </button>
            <button
              disabled={busy}
              className="text-rose-600"
              onClick={() =>
                confirm('Xóa quy tắc này?') &&
                run(async () => {
                  await api.delete('/advanced/rules/' + rule.id);
                  setEdit(null);
                })
              }
            >
              Xóa
            </button>
          </div>
        </article>
      ))}
    </Panel>
  );
}

export function Subscriptions() {
  const panel = usePanel(['/recurring', '/wallets', '/categories']);
  const {
    data: [all = [], wallets = [], categories = []],
    run,
    busy
  } = panel;
  const money = usePrivateMoney(format);
  const [edit, setEdit] = useState(null);
  const items = all
    .filter((item) => item.isSubscription)
    .sort((a, b) => new Date(a.nextRunAt) - new Date(b.nextRunAt));
  const yearly = items
    .filter((i) => i.isActive)
    .reduce((sum, i) => sum + i.amount * (i.frequency === 'monthly' ? 12 : 1), 0);
  function save(e) {
    e.preventDefault();
    const form = e.currentTarget;
    const { date, ...data } = fields(form);
    data.categoryId ||= null;
    run(async () => {
      if (edit) await api.put('/recurring/' + edit.id, { ...data, nextRunAt: date, isActive: true });
      else await api.post('/recurring', { ...data, startAt: date, isSubscription: true, type: 'expense' });
      form.reset();
      setEdit(null);
    });
  }
  return (
    <Panel
      title="Gói đăng ký"
      panel={panel}
      icon={CalendarClock}
      summary="SafeSpend nhắc trước tối đa 3 ngày và tự ghi phí vào ví khi đến hạn nếu đủ số dư. Việc ghi sổ không thanh toán hay hủy dịch vụ với nhà cung cấp."
      form={
        <form className="space-y-4" key={edit?.id || 'new'} onSubmit={save}>
          <h2 className="font-bold">{edit ? 'Cập nhật gói' : 'Theo dõi gói mới'}</h2>
          <label className="block text-sm">
            Tên dịch vụ
            <input
              className="input mt-1"
              required
              maxLength={120}
              name="merchant"
              placeholder="Netflix, Spotify, ChatGPT…"
              defaultValue={edit?.merchant}
            />
          </label>
          <label className="block text-sm">
            Phí mỗi kỳ (₫)
            <input
              className="input mt-1"
              name="amount"
              type="number"
              min="1"
              required
              defaultValue={edit?.amount}
            />
          </label>
          <label className="block text-sm">
            Chu kỳ
            <select className="input mt-1" name="frequency" defaultValue={edit?.frequency || 'monthly'}>
              <option value="monthly">Hàng tháng</option>
              <option value="yearly">Hàng năm</option>
            </select>
          </label>
          <label className="block text-sm">
            Ngày gia hạn tiếp theo
            <input
              className="input mt-1"
              type="date"
              name="date"
              min={today()}
              required
              defaultValue={edit?.nextRunAt.slice(0, 10)}
            />
          </label>
          <WalletOptions wallets={wallets.filter((w) => w.currency === 'VND')} selected={edit?.walletId} />
          <CategoryOptions
            categories={categories.filter((c) => c.type === 'expense')}
            selected={edit?.categoryId}
            optional
          />
          <label className="flex items-start gap-2 text-sm">
            <input className="mt-1" type="checkbox" required />
            Tôi đồng ý tự động ghi chi vào ví SafeSpend.
          </label>
          <button disabled={busy} className="btn-primary w-full">
            {edit ? 'Lưu và kích hoạt' : 'Theo dõi gói'}
          </button>
          {edit && (
            <button type="button" className="btn-secondary w-full" onClick={() => setEdit(null)}>
              Hủy
            </button>
          )}
        </form>
      }
    >
      <div className="grid grid-cols-2 gap-3 rounded-2xl bg-emerald-950 p-5 text-emerald-50">
        <div className="text-sm">
          Trung bình mỗi tháng<b className="mt-1 block text-xl">{money(yearly / 12)}</b>
        </div>
        <div className="text-sm">
          Dự kiến mỗi năm<b className="mt-1 block text-xl">{money(yearly)}</b>
        </div>
      </div>
      {!items.length && <p className="card text-sm">Chưa có gói đăng ký nào.</p>}
      {items.map((item) => (
        <article key={item.id} className="card space-y-3">
          <div className="flex flex-wrap justify-between gap-2 font-bold">
            <h2 className="min-w-0">{item.merchant}</h2>
            <span>
              {money(item.amount)} / {item.frequency === 'monthly' ? 'tháng' : 'năm'}
            </span>
          </div>
          <p className="text-sm text-slate-500">
            {item.isActive ? 'Gia hạn' : 'Tạm dừng'} · {dateLabel(item.nextRunAt)} · {item.wallet.name}
          </p>
          <div className="flex flex-wrap items-center gap-4 text-sm">
            <button disabled={busy} className="btn-secondary" onClick={() => setEdit(item)}>
              {item.isActive ? 'Sửa' : 'Kích hoạt lại'}
            </button>
            {item.isActive && (
              <button
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    await api.put('/recurring/' + item.id, { isActive: false });
                    setEdit(null);
                  })
                }
              >
                Tạm dừng
              </button>
            )}
            <button
              disabled={busy}
              className="text-rose-600"
              onClick={() =>
                confirm('Dừng theo dõi gói? Các giao dịch đã ghi vẫn được giữ.') &&
                run(async () => {
                  await api.delete('/recurring/' + item.id);
                  setEdit(null);
                })
              }
            >
              Xóa
            </button>
          </div>
        </article>
      ))}
    </Panel>
  );
}

export function Challenges() {
  const panel = usePanel(['/advanced/challenges', '/wallets', '/settings']);
  const {
    data: [items = [], wallets = [], settings = {}],
    run,
    busy
  } = panel;
  const currency = settings.currency || 'VND';
  const money = usePrivateMoney((n) => format(n, currency));
  function save(e, id) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = fields(form);
    run(async () => {
      if (id) await api.post('/goals/' + id + '/contributions', data);
      else await api.post('/advanced/challenges', { ...data, challengeDays: Number(data.challengeDays) });
      form.reset();
    });
  }
  return (
    <Panel
      title="Thử thách tiết kiệm"
      panel={panel}
      icon={Trophy}
      summary="Mỗi lần góp sẽ trừ tiền từ ví đã chọn. Góp nhiều lần trong ngày được tính là một ngày. Xem lịch sử và hoàn tác ở mục Mục tiêu."
      form={
        <form className="space-y-4" onSubmit={(e) => save(e)}>
          <h2 className="font-bold">Tạo thử thách</h2>
          <label className="block text-sm">
            Tên thử thách
            <input name="name" className="input mt-1" placeholder="Quỹ du lịch" required maxLength={100} />
          </label>
          <label className="block text-sm">
            Mục tiêu ({currency})
            <input name="targetAmount" className="input mt-1" type="number" step="0.01" min="0.01" required />
          </label>
          <label className="block text-sm">
            Thời gian
            <select className="input mt-1" name="challengeDays" defaultValue="30">
              {[7, 30, 60, 90].map((d) => (
                <option value={d} key={d}>
                  {d} ngày
                </option>
              ))}
            </select>
          </label>
          <button disabled={busy} className="btn-primary w-full">
            Bắt đầu thử thách
          </button>
          <Link className="block text-center text-sm font-semibold text-emerald-700" to="/goals">
            Xem mục tiêu và lịch sử góp
          </Link>
        </form>
      }
    >
      {!items.length && (
        <section className="card overflow-hidden">
          <h2 className="font-bold">Huy hiệu có thể nhận</h2>
          <p className="mt-2 text-sm text-slate-500">
            Bắt đầu với 30 ngày. Mỗi lần góp sẽ cập nhật tiến độ và huy hiệu của bạn.
          </p>
          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
            {[
              'Bước đầu tiên',
              '3 ngày liên tiếp',
              '7 ngày liên tiếp',
              '30 ngày liên tiếp',
              'Nửa chặng đường',
              'Về đích'
            ].map((name, i) => (
              <div
                key={name}
                className="flex flex-col items-center gap-2 rounded-xl border border-emerald-900/5 bg-emerald-50/50 px-2 py-4 text-center"
              >
                <span className="rounded-full bg-emerald-100 p-3 text-emerald-800">
                  {i === 5 ? <Trophy size={22} /> : <Award size={22} />}
                </span>
                <span className="text-xs font-semibold">{name}</span>
              </div>
            ))}
          </div>
        </section>
      )}
      {items.map((item) => {
        const percent = Math.min(100, Math.floor((100 * item.savedAmount) / item.targetAmount));
        const remaining = Math.round((item.targetAmount - item.savedAmount) * 100) / 100;
        return (
          <article key={item.id} className="card space-y-4">
            <div className="flex flex-wrap justify-between gap-2">
              <h2 className="font-bold">{item.name}</h2>
              <span className="text-sm font-semibold text-emerald-700">
                {item.status === 'completed'
                  ? 'Hoàn thành'
                  : !item.daysLeft
                    ? 'Hết hạn'
                    : 'Còn ' + item.daysLeft + '/' + item.challengeDays + ' ngày'}
              </span>
            </div>
            <div>
              <div className="mb-2 flex flex-wrap justify-between gap-2 text-sm">
                <b>
                  {money(item.savedAmount)} / {money(item.targetAmount)}
                </b>
                <span>{percent}%</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                <div className="h-full bg-emerald-500" style={{ width: percent + '%' }} />
              </div>
            </div>
            <p className="text-sm text-slate-500">
              Hạn {dateLabel(item.deadline)} · Đã góp {item.activeDays} ngày · Dài nhất {item.longest} ngày liên
              tiếp
            </p>
            <div className="flex flex-wrap gap-2">
              {item.badges.map((b) => (
                <span
                  key={b}
                  className="flex items-center gap-1 rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800"
                >
                  <Award size={15} />
                  {b}
                </span>
              ))}
            </div>
            {item.status === 'active' && item.daysLeft > 0 && (
              <form className="grid items-end gap-3 sm:grid-cols-2" onSubmit={(e) => save(e, item.id)}>
                <WalletOptions wallets={wallets.filter((w) => w.currency === currency)} />
                <label className="block text-sm">
                  Số tiền góp
                  <input
                    name="amount"
                    required
                    min="0.01"
                    max={remaining}
                    step="0.01"
                    type="number"
                    className="input mt-1"
                  />
                </label>
                <span className="self-center text-sm">
                  Mỗi ngày cần khoảng {money(Math.ceil(remaining / item.daysLeft))}
                </span>
                <button disabled={busy} className="btn-primary">
                  Góp tiết kiệm
                </button>
              </form>
            )}
          </article>
        );
      })}
    </Panel>
  );
}
