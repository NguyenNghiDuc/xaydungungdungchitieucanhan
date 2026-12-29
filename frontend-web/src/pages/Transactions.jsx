import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Edit2,
  Plus,
  Search,
  Trash2,
  Star,
  History,
  SlidersHorizontal,
  ChevronLeft,
  ChevronRight,
  X, Tag
} from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { api } from '../services/api';
import TransactionTools from '../components/TransactionTools';
import TransactionLabels from '../components/TransactionLabels';
import { useFinanceResource } from '../services/useFinanceResource';
import TransactionEditor, { Dialog, money, errorMessage } from '../components/TransactionEditor';
import '../styles/Transactions.css';

const blank = {
  search: '',
  from: '',
  to: '',
  minAmount: '',
  maxAmount: '',
  walletId: '',
  type: '',
  categoryId: '',
  label: '',
  sort: 'date',
  order: 'desc'
};
const date = (value) => new Date(value).toLocaleDateString('vi-VN');
const label = (type) => (type === 'expense' ? 'Chi' : 'Thu');

function Filters({ wallets, categories, labels, onChange, initialSearch='' }) {
  const [values, setValues] = useState({...blank,search:initialSearch});
  const previous = useRef(blank);
  const [expanded, setExpanded] = useState(false);
  const change = (key, value) => setValues((prev) => ({ ...prev, [key]: value }));
  const invalid =
    (values.from && values.to && values.from > values.to) ||
    (values.minAmount && values.maxAmount && Number(values.minAmount) > Number(values.maxAmount)) ||
    Number(values.minAmount) < 0 ||
    (values.maxAmount && Number(values.maxAmount) <= 0);
  const count = ['from', 'to', 'walletId', 'type', 'categoryId', 'label', 'minAmount', 'maxAmount'].filter(
    (k) => values[k]
  ).length;
  useEffect(() => {
    if (invalid || previous.current === values) return;
    const timeout = setTimeout(() => {
      const params = Object.fromEntries(Object.entries(values).filter(([, v]) => v !== ''));
      if (Number(params.minAmount) === 0) delete params.minAmount;
      if (values.from) params.from = new Date(values.from + 'T00:00:00').toISOString();
      if (values.to) params.to = new Date(values.to + 'T23:59:59.999').toISOString();
      previous.current = values;
      onChange(params);
    }, 250);
    return () => clearTimeout(timeout);
  }, [values, invalid, onChange]);
  return (
    <div className="space-y-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 grow basis-64">
          <Search size={17} className="absolute left-3 top-3.5 text-slate-400" />
          <input
            type="search"
            maxLength={100}
            className="input pl-10"
            placeholder="Tìm ghi chú, nơi giao dịch, danh mục, thẻ…"
            aria-label="Tìm kiếm giao dịch"
            value={values.search}
            onChange={(e) => change('search', e.target.value)}
          />
        </div>
        <button
          className={expanded ? 'btn-primary' : 'btn-secondary'}
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          <SlidersHorizontal size={16} />
          Bộ lọc{count ? ' (' + count + ')' : ''}
        </button>
        <button className="p-2 font-semibold text-emerald-700" onClick={() => setValues(blank)}>
          Đặt lại
        </button>
      </div>
      {expanded && (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <label>
            Loại giao dịch
            <select
              className="input mt-1"
              value={values.type}
              onChange={(e) => setValues({ ...values, type: e.target.value, categoryId: '' })}
            >
              <option value="">Tất cả</option>
              <option value="expense">Chi tiêu</option>
              <option value="income">Thu nhập</option>
            </select>
          </label>
          <label>
            Ví
            <select
              className="input mt-1"
              value={values.walletId}
              onChange={(e) => change('walletId', e.target.value)}
            >
              <option value="">Tất cả ví</option>
              {wallets.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name} · {w.currency}
                </option>
              ))}
            </select>
          </label>
          <label>
            Danh mục
            <select
              className="input mt-1"
              value={values.categoryId}
              onChange={(e) => change('categoryId', e.target.value)}
            >
              <option value="">Mọi danh mục</option>
              {categories
                .filter((c) => !values.type || c.type === values.type)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Thẻ giao dịch
            <select className="input mt-1" value={values.label} onChange={e => change('label', e.target.value)}>
              <option value="">Tất cả thẻ</option>
              {[...new Set([...labels, ...(values.label ? [values.label] : [])])].map(name => <option key={name} value={name}>{name}</option>)}
            </select>
          </label>
          <label>
            Sắp xếp
            <select
              className="input mt-1"
              value={values.sort + '-' + values.order}
              onChange={(e) => {
                const [sort, order] = e.target.value.split('-');
                setValues({ ...values, sort, order });
              }}
            >
              <option value="date-desc">Mới nhất</option>
              <option value="date-asc">Cũ nhất</option>
              <option value="amount-desc">Số tiền giảm dần</option>
              <option value="amount-asc">Số tiền tăng dần</option>
              <option value="createdAt-desc">Vừa nhập</option>
            </select>
          </label>
          {[
            ['from', 'Từ ngày'],
            ['to', 'Đến ngày'],
            ['minAmount', 'Số tiền tối thiểu'],
            ['maxAmount', 'Số tiền tối đa']
          ].map(([key, title], i) => (
            <label key={key}>
              {title}
              <input
                className="input mt-1 min-w-0"
                type={i < 2 ? 'date' : 'number'}
                min={i < 2 ? '0001-01-01' : i === 2 ? '0' : '0.01'}
                step={i < 2 ? 1 : '0.01'}
                max={i < 2 ? '9999-12-31' : undefined}
                value={values[key]}
                onChange={(e) => change(key, e.target.value)}
              />
            </label>
          ))}
        </div>
      )}
      {invalid && (
        <p role="alert" className="text-rose-600">
          Kiểm tra lại khoảng ngày hoặc số tiền tối thiểu và tối đa.
        </p>
      )}
    </div>
  );
}

function Revision({ title, value }) {
  return (
    <div className="min-w-0 break-words rounded-xl border p-3 text-sm">
      <p className="mb-1 text-xs font-semibold text-slate-500">{title}</p>
      <p className="font-semibold">
        {label(value.type)} · {money(value.amount, value.currency)}
      </p>
      <p>
        {value.wallet} · {date(value.date)}
      </p>
      {value.parts.length ? (
        value.parts.map((p, i) => (
          <p key={i}>
            {p.category || 'Khác'} · {money(p.amount, value.currency)}
          </p>
        ))
      ) : (
        <p>{value.category || 'Chưa phân loại'}</p>
      )}
      <p>{value.merchant}</p>
      <p>{value.note}</p>
    </div>
  );
}

function HistoryDialog({ row, onClose }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api
      .get('/money/transactions/' + row.id + '/history')
      .then((r) => setData(r.data))
      .catch((err) => setError(errorMessage(err)));
  }, [row.id]);
  return (
    <Dialog title="Lịch sử chỉnh sửa" onClose={onClose}>
      <p className="break-words font-semibold">{row.note || row.merchant || label(row.type)}</p>
      {error && (
        <p role="alert" className="text-rose-600">
          {error}
        </p>
      )}
      {!data && !error && <p>Đang tải…</p>}
      {data?.edits.map((edit) => (
        <article className="mt-4" key={edit.id}>
          <p className="mb-2 text-xs text-slate-500">{new Date(edit.createdAt).toLocaleString('vi-VN')}</p>
          <div className="grid gap-2 sm:grid-cols-2">
            <Revision title="Trước khi sửa" value={edit.before} />
            <Revision title="Sau khi sửa" value={edit.after} />
          </div>
        </article>
      ))}
      {data && !data.edits.length && <p className="mt-4 text-sm">Chưa ghi nhận lần chỉnh sửa nào.</p>}
      {data && (
        <p className="mt-4 text-sm text-slate-500">Tạo lúc {new Date(data.createdAt).toLocaleString('vi-VN')}</p>
      )}
    </Dialog>
  );
}

export default function Transactions() {
  const location=useLocation();
  const initialSearch=(new URLSearchParams(location.search).get('search')||'').slice(0,100);
  const [items, setItems] = useState([]);
  const [categories, setCategories] = useState([]);
  const [wallets, setWallets] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [query, setQuery] = useState({ page: 1, limit: 20, ...(initialSearch&&{search:initialSearch}) });
  const [total, setTotal] = useState(0);
  const [editor, setEditor] = useState(null);
  const [history, setHistory] = useState(null);
  const [labelRow, setLabelRow] = useState(null);
  const labels = useFinanceResource('/transactions/labels');
  const [favorite, setFavorite] = useState(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [version, reload] = useState(0);
  const request = useRef(0);
  const refresh = useCallback(() => reload((n) => n + 1), []);
  useEffect(() => { if (version > 0) labels.refresh(); }, [version]);
  useEffect(() => {
    window.addEventListener('safespend:synced', refresh);
    return () => window.removeEventListener('safespend:synced', refresh);
  }, [refresh]);
  const filter = useCallback((params) => setQuery((q) => ({ ...params, page: 1, limit: q.limit })), []);
  const pages = Math.max(1, Math.ceil(total / query.limit));
  useEffect(() => {
    let active = true;
    Promise.all([api.get('/wallets'), api.get('/categories'), api.get('/money/templates')])
      .then(([w, c, t]) => {
        if (active) {
          setWallets(w.data);
          setCategories(c.data);
          setTemplates(t.data);
        }
      })
      .catch((err) => {
        if (active) setError(errorMessage(err));
      });
    return () => {
      active = false;
    };
  }, [version]);
  useEffect(() => {
    const current = ++request.current;
    setLoading(true);
    setError('');
    api
      .get('/transactions', { params: query })
      .then(({ data, headers }) => {
        if (request.current !== current) return;
        const n = Number(headers['x-total-count'] ?? data.length);
        const last = Math.max(1, Math.ceil(n / query.limit));
        if (query.page > last) {
          setQuery((q) => ({ ...q, page: last }));
          return;
        }
        setItems(data);
        setTotal(n);
      })
      .catch((err) => {
        if (request.current === current) {
          setError(errorMessage(err));
          setItems([]);
          setTotal(0);
        }
      })
      .finally(() => {
        if (request.current === current) setLoading(false);
      });
    return () => {
      request.current++;
    };
  }, [query, version]);
  async function act(fn, success) {
    if (busy) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await fn();
      setMessage(success);
      setFavorite(null);
      refresh();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  function fromTemplate(draft) {
    const valid = (id) => (categories.some((c) => c.id === id && c.type === draft.type) ? id : '');
    setEditor({
      ...draft,
      walletId: wallets.some((w) => w.id === draft.walletId && w.currency === draft.currency)
        ? draft.walletId
        : '',
      categoryId: valid(draft.categoryId),
      parts: draft.parts.map((p) => ({ ...p, categoryId: valid(p.categoryId) }))
    });
  }
  return (
    <div className="page-transactions min-w-0 pb-20">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm text-slate-500">Quản lý dòng tiền</p>
          <h1 className="mt-1 text-2xl font-bold">Giao dịch</h1>
        </div>
        <button className="btn-primary" onClick={() => setEditor({})}>
          <Plus size={17} />
          Thêm giao dịch
        </button>
      </header>
      <TransactionTools categories={categories} wallets={wallets} reload={refresh} />
      {message && (
        <p role="status" className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">
          {message}
        </p>
      )}
      {error && !favorite && (
        <p role="alert" className="mt-4 text-sm text-rose-600">
          {error}
        </p>
      )}
      {templates.length > 0 && (
        <section className="mt-5">
          <h2 className="mb-2 text-sm font-semibold">Giao dịch yêu thích</h2>
          <div className="flex flex-wrap gap-2">
            {templates.map((t) => (
              <div
                key={t.id}
                className="flex max-w-full items-center rounded-xl border border-emerald-200 bg-white text-sm"
              >
                <button
                  className="flex min-w-0 flex-wrap items-center gap-2 break-all p-3 text-left"
                  onClick={() => fromTemplate(t.draft)}
                >
                  <Star size={15} className="shrink-0 fill-amber-400 text-amber-500" />
                  <b>{t.name}</b>
                  {money(t.draft.amount, t.draft.currency)}
                </button>
                <button
                  className="p-3 text-slate-500"
                  aria-label={'Xóa mẫu ' + t.name}
                  disabled={busy}
                  onClick={() =>
                    window.confirm('Xóa mẫu ' + t.name + '?') &&
                    act(() => api.delete('/money/templates/' + t.id), 'Đã xóa mẫu.')
                  }
                >
                  <X size={16} />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
      <section className="card mt-5 min-w-0">
        <Filters key={location.search} initialSearch={initialSearch} wallets={wallets} categories={categories} labels={labels.value || []} onChange={filter} />
        {labels.error && <p className="mt-2 text-sm text-rose-600">{labels.error} <button className="underline" onClick={labels.refresh}>Tải lại thẻ</button></p>}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-2 text-sm text-slate-500">
          <span aria-live="polite">{loading ? 'Đang tải…' : total + ' giao dịch'}</span>
          <label>
            Hiển thị{' '}
            <select
              className="rounded-lg border p-1"
              value={query.limit}
              onChange={(e) => setQuery({ ...query, page: 1, limit: Number(e.target.value) })}
            >
              {[10, 20, 50, 100].map((n) => (
                <option key={n} value={n}>
                  {n} dòng
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className={'mt-2 divide-y ' + (loading ? 'opacity-50' : '')} aria-busy={loading}>
          {items.map((t) => (
            <article
              key={t.id}
              className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 py-3 text-sm xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto_auto]"
            >
              <div className="min-w-0 break-words">
                <p className="font-semibold">{t.merchant || t.note || 'Không có ghi chú'}</p>
                {t.merchant && t.note && <p className="text-xs text-slate-500">{t.note}</p>}
                <p className="mt-1 text-xs text-slate-500">
                  {t.wallet?.name} · {date(t.date)}
                </p>
                {!!t.labels?.length && <div className="flex flex-wrap gap-1 mt-2">{t.labels.map(({name}) => <span key={name} className="rounded-full bg-emerald-50 px-2 py-1 text-xs text-emerald-800 break-all">#{name}</span>)}</div>}
              </div>
              <div className="col-start-1 row-start-2 min-w-0 break-words text-xs text-slate-500 xl:col-start-auto xl:row-start-auto">
                {t.parts.length
                  ? t.parts.map((p) => (
                      <p key={p.id}>
                        {p.category?.name || 'Khác'} · {money(p.amount, t.wallet.currency)}
                      </p>
                    ))
                  : t.category?.name || 'Chưa phân loại'}
              </div>
              <b
                className={
                  'break-words text-right tabular-nums ' +
                  (t.type === 'income' ? 'text-emerald-700' : 'text-rose-600')
                }
              >
                {t.type === 'income' ? '+' : '−'}
                {money(t.amount, t.wallet.currency)}
              </b>
              <div className="col-span-2 flex flex-wrap justify-end xl:col-span-1">
                <button className="p-2 text-emerald-700" type="button" aria-label="Gắn thẻ giao dịch" title="Gắn thẻ giao dịch" onClick={() => setLabelRow(t)}><Tag size={17}/></button>
                {t.cardPayment || t.installmentPayment ? (
                  <Link
                    className="p-2 text-xs font-semibold text-emerald-700"
                    to={t.cardPayment ? '/cards' : '/installments'}
                  >
                    {t.cardPayment ? 'Xem thẻ' : 'Xem kỳ trả góp'}
                  </Link>
                ) : (
                  <>
                    <button
                      className="p-2 text-amber-600"
                      title="Lưu mẫu yêu thích"
                      aria-label="Lưu mẫu yêu thích"
                      onClick={() => {
                        setError('');
                        setFavorite(t);
                      }}
                    >
                      <Star size={17} />
                    </button>
                    <button
                      className="flex items-center gap-1 p-2 text-slate-500"
                      aria-label="Lịch sử chỉnh sửa"
                      title="Lịch sử chỉnh sửa"
                      onClick={() => setHistory(t)}
                    >
                      <History size={17} />
                      {t._count.edits || ''}
                    </button>
                    <button
                      className="p-2 text-emerald-700"
                      aria-label="Sửa giao dịch"
                      title="Sửa giao dịch"
                      onClick={() => setEditor(t)}
                    >
                      <Edit2 size={17} />
                    </button>
                    <button
                      className="p-2 text-rose-600"
                      title="Xóa giao dịch"
                      aria-label="Xóa giao dịch"
                      disabled={busy}
                      onClick={() =>
                        window.confirm('Chuyển giao dịch vào thùng rác trong 30 ngày?') &&
                        act(
                          () => api.delete('/transactions/' + t.id),
                          'Đã chuyển giao dịch vào thùng rác trong 30 ngày.'
                        )
                      }
                    >
                      <Trash2 size={17} />
                    </button>
                  </>
                )}
              </div>
            </article>
          ))}
          {!loading && !items.length && !error && (
            <p className="py-10 text-center text-sm text-slate-500">Chưa có giao dịch phù hợp.</p>
          )}
        </div>
        <nav
          aria-label="Phân trang giao dịch"
          className="mt-3 flex flex-wrap items-center justify-center gap-3 border-t pt-4 text-sm"
        >
          <button
            className="btn-secondary"
            aria-label="Trang trước"
            disabled={loading || query.page <= 1}
            onClick={() => setQuery({ ...query, page: query.page - 1 })}
          >
            <ChevronLeft size={16} />
          </button>
          <span>
            Trang {query.page} / {pages}
          </span>
          <button
            className="btn-secondary"
            aria-label="Trang sau"
            disabled={loading || query.page >= pages}
            onClick={() => setQuery({ ...query, page: query.page + 1 })}
          >
            <ChevronRight size={16} />
          </button>
        </nav>
      </section>
      {editor && (
        <TransactionEditor
          initial={editor}
          wallets={wallets}
          categories={categories}
          onClose={(msg) => {
            setEditor(null);
            if (msg) setMessage(msg);
          }}
          onSave={(msg) => {
            setEditor(null);
            setMessage(msg);
            refresh();
          }}
        />
      )}
      {labelRow && <TransactionLabels row={labelRow} available={labels.value || []} onClose={() => setLabelRow(null)} onSaved={() => { setLabelRow(null); setMessage('Đã lưu thẻ giao dịch.'); refresh(); }}/>}
      {history && <HistoryDialog row={history} onClose={() => setHistory(null)} />}
      {favorite && (
        <Dialog
          title="Lưu mẫu yêu thích"
          busy={busy}
          onClose={() => {
            setError('');
            setFavorite(null);
          }}
        >
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              const name = e.currentTarget.elements.name.value.trim();
              act(
                () => api.post('/money/templates', { name, transactionId: favorite.id }),
                'Đã lưu mẫu yêu thích.'
              );
            }}
          >
            <label className="block text-sm">
              Tên mẫu
              <input
                className="input mt-1"
                maxLength={80}
                name="name"
                defaultValue={(favorite.merchant || favorite.note || '').slice(0, 80)}
                required
              />
            </label>
            <p className="text-sm text-slate-500">Khi dùng mẫu, bạn có thể sửa số tiền và ngày trước khi lưu.</p>
            {error && (
              <p role="alert" className="text-rose-600">
                {error}
              </p>
            )}
            <button className="btn-primary" disabled={busy}>
              Lưu mẫu
            </button>
          </form>
        </Dialog>
      )}
    </div>
  );
}
