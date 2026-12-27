import { useCallback, useEffect, useState } from 'react';
import { ArrowLeftRight, CalendarDays, CreditCard, Plus, Trash2, Undo2 } from 'lucide-react';
import { api } from '../services/api';
import { usePrivateMoney } from '../contexts/Privacy';
import { Dialog, errorMessage, localDay, money as format } from '../components/TransactionEditor';

const date = (value) => new Date(value).toLocaleDateString('vi-VN', { timeZone: 'UTC' });
const today = () => new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
const vnd = (value) => format(value, 'VND');
const path = '/money/';
const numberProps = { type: 'number', min: 1, step: 1, required: true, max: 9999999999999 };
function Field({ title, ...props }) {
  return (
    <label className="block min-w-0 text-sm">
      {title}
      <input className="input mt-1 min-w-0" {...props} />
    </label>
  );
}

function Summary({ items }) {
  return (
    <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
      {items.map(([name, value]) => (
        <div key={name} className="min-w-0 rounded-xl border p-3">
          <dt className="text-xs text-slate-500">{name}</dt>
          <dd className="mt-1 break-words font-bold tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function PaymentSource({ wallets }) {
  return (
    <label className="block text-sm">
      Nguồn thanh toán
      <select className="input mt-1" name="walletId">
        <option value="">Đã trả bên ngoài · Không trừ ví</option>
        {wallets.map((w) => (
          <option key={w.id} value={w.id}>
            {w.name}
          </option>
        ))}
      </select>
    </label>
  );
}

function LedgerDialog({ action, wallets, busy, error, close, submit }) {
  const { kind, card, period } = action;
  const pay = kind === 'payment' || kind === 'period';
  const titles = {
    installments: 'Thêm khoản trả góp',
    cards: 'Thêm thẻ tín dụng',
    charge: 'Ghi chi tiêu thẻ',
    payment: 'Ghi trả nợ thẻ',
    period: 'Ghi thanh toán kỳ ' + period?.number
  };
  function save(e) {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget));
    if (pay) data.walletId = data.walletId || null;
    if (card) {
      data.kind = kind;
      return submit('cards/' + card.id + '/entries', data);
    }
    if (period) return submit('periods/' + period.id + '/pay', data);
    submit(kind, data);
  }
  return (
    <Dialog busy={busy} onClose={close} title={titles[kind]}>
      <form className="space-y-4" onSubmit={save}>
        {kind === 'installments' && (
          <>
            <Field title="Tên khoản trả góp" name="name" placeholder="Ví dụ mua laptop" required maxLength={100} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field title="Tiền gốc trả góp (₫)" name="principal" {...numberProps} />
              <Field
                title="Tổng lãi cả hợp đồng (₫)"
                name="totalInterest"
                {...numberProps}
                min={0}
                defaultValue={0}
              />
              <Field title="Số kỳ hàng tháng" name="months" {...numberProps} max={360} defaultValue={12} />
              <Field title="Hạn kỳ đầu" name="firstDue" type="date" defaultValue={localDay()} required />
            </div>
            <p className="text-sm text-slate-500">
              Nhập số tiền sau khi trừ khoản trả trước. Gốc và tổng lãi được chia đều theo tháng, phần lẻ được cộng
              vào các kỳ đầu.
            </p>
          </>
        )}
        {kind === 'cards' && (
          <>
            <p className="text-sm text-slate-500">Chỉ nhập tên gợi nhớ. Không nhập số thẻ, mã PIN hoặc CVV.</p>
            <Field title="Tên gợi nhớ" name="name" required placeholder="Ví dụ thẻ mua sắm" maxLength={100} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field title="Hạn mức (₫)" name="creditLimit" {...numberProps} />
              <Field title="Dư nợ ban đầu (₫)" name="opening" {...numberProps} min={0} defaultValue={0} />
              <Field title="Ngày chốt sao kê" name="statementDay" {...numberProps} max={31} defaultValue={20} />
              <Field title="Ngày đến hạn" name="dueDay" {...numberProps} max={31} defaultValue={5} />
            </div>
            <p className="text-xs text-slate-500">
              Dư nợ ban đầu được ghi nhận hôm nay. Ngày đến hạn là ngày đã chọn tiếp theo sau khi chốt sao kê.
            </p>
          </>
        )}
        {card && (
          <>
            <p className="break-words text-sm">
              {card.name} ·{' '}
              {kind === 'charge'
                ? 'Còn có thể dùng ' + vnd(card.creditLimit - card.outstanding)
                : 'Dư nợ ' + vnd(card.outstanding)}
            </p>
            <Field
              title="Số tiền (₫)"
              name="amount"
              {...numberProps}
              max={kind === 'charge' ? card.creditLimit - card.outstanding : card.outstanding}
            />
            <Field title="Ghi chú" name="note" maxLength={200} />
          </>
        )}
        {period && (
          <p>
            Kỳ {period.number} · Hạn {date(period.dueAt)} ·{' '}
            <strong>{vnd(period.principal + period.interest)}</strong>
          </p>
        )}
        {pay && (
          <>
            <PaymentSource wallets={wallets} />
            <p className="text-sm text-slate-500">
              Chọn ví để ghi một khoản chi. Nếu đã ghi chi ở nơi khác, chọn thanh toán bên ngoài để tránh trừ tiền
              hai lần. Thao tác này chỉ ghi sổ.
            </p>
          </>
        )}
        {error && (
          <p className="text-rose-600" role="alert">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={close} disabled={busy}>
            Hủy
          </button>
          <button className="btn-primary" disabled={busy}>
            {pay ? 'Xác nhận đã trả' : 'Lưu'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function Plan({ item, open, remove, busy }) {
  const money = usePrivateMoney(vnd);
  const unpaid = item.periods.filter((p) => !p.paidAt);
  const paid = item.periods.length - unpaid.length;
  const remaining = unpaid.reduce((n, p) => n + p.principal + p.interest, 0);
  const next = unpaid[0];
  const overdue = next && next.dueAt.slice(0, 10) < today();
  return (
    <article className="card min-w-0 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="min-w-0 break-words text-lg font-bold">{item.name}</h2>
        {!paid && (
          <button
            className="p-2 text-rose-600"
            disabled={busy}
            aria-label="Xóa khoản trả góp"
            onClick={() => remove('installments/' + item.id, 'Xóa kế hoạch chưa thanh toán này?')}
          >
            <Trash2 size={16} />
          </button>
        )}
      </div>
      <Summary
        items={[
          ['Tiền gốc', money(item.principal)],
          ['Tổng lãi', money(item.totalInterest)],
          ['Còn phải trả', money(remaining)]
        ]}
      />
      <div className="flex flex-wrap justify-between gap-2 text-sm">
        <b>
          Đã trả {paid}/{item.periods.length} kỳ
        </b>
        {next ? (
          <span className={overdue ? 'text-rose-600' : ''}>
            {overdue ? 'Quá hạn từ ' : 'Kỳ tới '}
            {date(next.dueAt)} · {money(next.principal + next.interest)}
          </span>
        ) : (
          <span className="font-semibold text-emerald-700">Đã hoàn tất</span>
        )}
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-slate-100">
        <div
          className="h-full rounded-full bg-emerald-600"
          style={{ width: (paid / item.periods.length) * 100 + '%' }}
        />
      </div>
      <details>
        <summary className="cursor-pointer text-sm font-semibold">Lịch trả chi tiết</summary>
        <div className="mt-3 max-h-96 divide-y overflow-y-auto">
          {item.periods.map((p) => (
            <div key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
              <div>
                <b>
                  Kỳ {p.number} · {date(p.dueAt)}
                </b>
                <p className="text-xs text-slate-500">
                  Gốc {money(p.principal)} · Lãi {money(p.interest)}
                </p>
                {p.paidAt && (
                  <p className="text-xs text-emerald-700">
                    Đã trả {new Date(p.paidAt).toLocaleDateString('vi-VN')} ·{' '}
                    {p.transactionId ? 'Từ ví' : 'Bên ngoài'}
                  </p>
                )}
              </div>
              <strong>{money(p.principal + p.interest)}</strong>
              {p.paidAt ? (
                <button
                  disabled={busy}
                  className="btn-secondary"
                  onClick={() =>
                    remove('periods/' + p.id + '/pay', 'Hoàn tác kỳ này và hoàn số tiền đã trừ vào ví nếu có?')
                  }
                >
                  <Undo2 size={15} />
                  Hoàn tác
                </button>
              ) : (
                <button
                  className="btn-primary"
                  disabled={busy}
                  onClick={() => open({ kind: 'period', period: p })}
                >
                  Ghi đã trả
                </button>
              )}
            </div>
          ))}
        </div>
      </details>
    </article>
  );
}

function Card({ item: card, open, remove, busy }) {
  const money = usePrivateMoney(vnd);
  const available = card.creditLimit - card.outstanding;
  const s = card.statement;
  return (
    <article className="card min-w-0 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="min-w-0 break-words text-lg font-bold">{card.name}</h2>
        {!card.entries.length && (
          <button
            className="p-2 text-rose-600"
            aria-label="Xóa thẻ"
            disabled={busy}
            onClick={() => remove('cards/' + card.id, 'Xóa thẻ này?')}
          >
            <Trash2 size={16} />
          </button>
        )}
      </div>
      <Summary
        items={[
          ['Hạn mức', money(card.creditLimit)],
          ['Dư nợ hiện tại', money(card.outstanding)],
          ['Còn khả dụng', money(available)]
        ]}
      />
      <div className="rounded-xl border p-3 text-sm">
        <p>
          Chốt sao kê ngày {card.statementDay} · Đến hạn ngày {card.dueDay} hằng tháng
        </p>
        <p className="mt-1">
          Sao kê {date(s.last)} · {money(s.statementBalance)}
        </p>
        {s.remaining > 0 && (
          <p className={s.due.slice(0, 10) < today() ? 'font-bold text-rose-600' : 'font-bold'}>
            Còn phải trả {money(s.remaining)} · Hạn {date(s.due)}
          </p>
        )}
        <p className="mt-1 text-slate-500">Chốt tiếp theo {date(s.next)}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          className="btn-primary"
          disabled={busy || !available}
          onClick={() => open({ kind: 'charge', card })}
        >
          Ghi chi tiêu
        </button>
        <button
          className="btn-secondary"
          disabled={busy || !card.outstanding}
          onClick={() => open({ kind: 'payment', card })}
        >
          Ghi trả nợ
        </button>
      </div>
      <details>
        <summary className="cursor-pointer text-sm font-semibold">Lịch sử thẻ ({card.entries.length})</summary>
        <div className="max-h-96 divide-y overflow-y-auto">
          {card.entries.map((entry, i) => (
            <div key={entry.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
              <div className="min-w-0 break-words">
                <b>{entry.kind === 'charge' ? 'Chi tiêu' : entry.transactionId ? 'Trả từ ví' : 'Trả bên ngoài'}</b>{' '}
                · {new Date(entry.createdAt).toLocaleDateString('vi-VN')}
                <p>{entry.note}</p>
              </div>
              <strong>
                {entry.kind === 'charge' ? '+' : '−'}
                {money(entry.amount)}
              </strong>
              {i === 0 && (
                <button
                  className="btn-secondary"
                  disabled={busy}
                  onClick={() =>
                    remove(
                      'cards/' + card.id + '/entries/' + entry.id,
                      'Hoàn tác bút toán thẻ gần nhất và cập nhật lại ví nếu có?'
                    )
                  }
                >
                  <Undo2 size={15} />
                  Hoàn tác
                </button>
              )}
            </div>
          ))}
        </div>
      </details>
    </article>
  );
}

export function Ledger({ kind }) {
  const [items, setItems] = useState(null);
  const [wallets, setWallets] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [action, setAction] = useState(null);
  const [version, refresh] = useState(0);
  const cards = kind === 'cards';
  const View = cards ? Card : Plan;
  const Icon = cards ? CreditCard : CalendarDays;
  useEffect(() => {
    let active = true;
    Promise.all([api.get(path + kind), api.get('/wallets')])
      .then(([rows, w]) => {
        if (active) {
          setItems(rows.data);
          setWallets(w.data.filter((x) => x.currency === 'VND'));
          setError('');
        }
      })
      .catch((e) => {
        if (active) setError(errorMessage(e));
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [version, kind]);
  function open(data) {
    setError('');
    setAction(data);
  }
  async function mutate(url, data) {
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      if (data) await api.post(path + url, data);
      else await api.delete(path + url);
      setAction(null);
      refresh((n) => n + 1);
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }
  function remove(url, question) {
    if (window.confirm(question)) mutate(url);
  }
  return (
    <div className="mx-auto max-w-5xl space-y-5 pb-20">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="flex items-center gap-2 text-2xl font-bold">
          <Icon size={24} className="text-emerald-600" />
          {cards ? 'Thẻ tín dụng' : 'Trả góp'}
        </h1>
        <button className="btn-primary" disabled={busy || !items} onClick={() => open({ kind })}>
          <Plus size={17} />
          {cards ? 'Thêm thẻ' : 'Thêm khoản trả góp'}
        </button>
      </header>
      <p className="text-sm text-slate-500">
        {cards
          ? 'Ghi sổ thẻ bằng VND. Chi tiêu thẻ làm tăng dư nợ. Khi trả nợ từ ví, web ghi nhận khoản chi vào ví đó. Sao kê chỉ dựa trên các bút toán đã nhập.'
          : 'Theo dõi kỳ hạn, tiền gốc và lãi bằng VND. Mở lịch chi tiết để ghi nhận từng kỳ đã thanh toán.'}
      </p>
      {error && !action && (
        <p role="alert" className="text-rose-600">
          {error}{' '}
          <button className="underline" onClick={() => refresh((n) => n + 1)}>
            Tải lại
          </button>
        </p>
      )}
      {!items && !error && <p>Đang tải…</p>}
      {items?.length === 0 && (
        <p className="card py-12 text-center text-sm text-slate-500">
          {cards
            ? 'Chưa có thẻ. Thêm thẻ để theo dõi hạn mức và dư nợ.'
            : 'Chưa có kế hoạch trả góp. Thêm khoản đầu tiên để xem lịch trả hàng tháng.'}
        </p>
      )}
      {items?.map((item) => (
        <View key={item.id} item={item} open={open} busy={busy} remove={remove} />
      ))}
      {action && (
        <LedgerDialog
          action={action}
          wallets={wallets}
          busy={busy}
          error={error}
          close={() => open(null)}
          submit={mutate}
        />
      )}
    </div>
  );
}

export function Converter() {
  const [currency, setCurrency] = useState('USD');
  const [reverse, setReverse] = useState(false);
  const [rates, setRates] = useState({});
  const [drafts, setDrafts] = useState({});
  const [amount, setAmount] = useState('1');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  useEffect(() => {
    api
      .get(path + 'rates')
      .then(({ data }) => {
        setRates(Object.fromEntries(data.map((rate) => [rate.currency, rate])));
      })
      .catch((e) => setError(errorMessage(e)))
      .finally(() => setBusy(false));
  }, []);
  const rate = drafts[currency] ?? rates[currency]?.vndPerUnit ?? '';
  const target = reverse ? currency : 'VND';
  const result = reverse ? Number(amount) / Number(rate) : Number(amount) * Number(rate);
  const valid = Number(rate) > 0 && amount !== '' && Number(amount) >= 0 && Number.isFinite(result);
  const save = useCallback(
    async (e) => {
      e.preventDefault();
      setBusy(true);
      setError('');
      setNotice('');
      try {
        const { data } = await api.put(path + 'rates/' + currency, { vndPerUnit: Number(rate) });
        setRates((prev) => ({ ...prev, [currency]: data }));
        setNotice('Đã lưu tỷ giá ' + currency + ' cho tài khoản này.');
      } catch (err) {
        setError(errorMessage(err));
      } finally {
        setBusy(false);
      }
    },
    [rate, currency]
  );
  return (
    <div className="mx-auto max-w-2xl space-y-5 pb-20">
      <h1 className="text-2xl font-bold">Quy đổi ngoại tệ</h1>
      <form className="card space-y-5" onSubmit={save}>
        <p className="text-sm text-slate-500">
          Nhập tỷ giá bạn muốn dùng. Web lưu riêng tỷ giá của từng ngoại tệ và không tự chuyển tiền giữa các ví.
        </p>
        <fieldset disabled={busy} className="grid min-w-0 gap-3 sm:grid-cols-2">
          <label className="text-sm">
            Ngoại tệ
            <select
              className="input mt-1"
              value={currency}
              onChange={(e) => {
                setCurrency(e.target.value);
                setNotice('');
                setError('');
              }}
            >
              <option value="USD">USD · Đô la Mỹ</option>
              <option value="EUR">EUR · Euro</option>
            </select>
          </label>
          <Field
            title={'VND cho 1 ' + currency}
            type="number"
            placeholder="Nhập tỷ giá"
            min="0.0001"
            step="0.0001"
            max="99999999999"
            required
            value={rate}
            onChange={(e) => {
              setDrafts({ ...drafts, [currency]: e.target.value });
              setNotice('');
            }}
          />
        </fieldset>
        <Field
          title={'Số tiền (' + (reverse ? 'VND' : currency) + ')'}
          type="number"
          value={amount}
          min="0"
          step={reverse ? '1' : '0.01'}
          required
          onChange={(e) => setAmount(e.target.value)}
        />
        <div className="rounded-2xl bg-emerald-50 p-5 text-emerald-950">
          <p className="mb-1 text-xs font-semibold">Kết quả quy đổi · {target}</p>
          <output className="break-words text-2xl font-bold tabular-nums">
            {valid ? format(result, target) : '—'}
          </output>
        </div>
        {rates[currency] && (
          <p className="text-sm text-slate-500">
            Lần lưu trước ·{' '}
            {Number(rates[currency].vndPerUnit).toLocaleString('vi-VN', { maximumFractionDigits: 4 })} VND/
            {currency} · {new Date(rates[currency].updatedAt).toLocaleString('vi-VN')}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="btn-secondary"
            onClick={() => {
              if (valid) setAmount(result.toFixed(reverse ? 2 : 0));
              setReverse(!reverse);
            }}
          >
            <ArrowLeftRight size={16} />
            Đảo chiều
          </button>
          <button className="btn-primary" disabled={busy}>
            Lưu tỷ giá
          </button>
        </div>
        {notice && (
          <p role="status" className="text-sm text-emerald-700">
            {notice}
          </p>
        )}
        {error && (
          <p role="alert" className="text-rose-600">
            {error}
          </p>
        )}
      </form>
    </div>
  );
}
