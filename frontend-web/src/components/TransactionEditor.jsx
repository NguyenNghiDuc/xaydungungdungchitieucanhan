import { useSite } from '../contexts/Site';
import { useEffect, useRef, useState } from 'react';
import { Camera, Sparkles, X, Split } from 'lucide-react';
import { api } from '../services/api';
import { saveTransaction } from './TransactionTools';

export const money = (amount, currency = 'VND') =>
  Number(amount).toLocaleString('vi-VN', { style: 'currency', currency });
export const localDay = (date = new Date()) =>
  new Date(+date - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
export const errorMessage = (err) => err.response?.data?.message || 'Chưa thể cập nhật. Vui lòng thử lại.';

export function Dialog({ title, children, onClose, busy }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
      className="card m-auto max-h-[90dvh] w-[min(36rem,94vw)] overflow-y-auto text-inherit backdrop:bg-slate-950/50"
    >
      <header className="mb-4 flex items-center justify-between gap-3">
        <h2 className="text-lg font-bold">{title}</h2>
        <button type="button" aria-label="Đóng" className="p-2" disabled={busy} onClick={onClose}>
          <X size={18} />
        </button>
      </header>
      {children}
    </dialog>
  );
}

export default function TransactionEditor({ initial, wallets, categories, onClose, onSave }) {
  const { enabled } = useSite();
  const [busy, setBusy] = useState(false);
  const [receiptId, setReceiptId] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const day = initial.date ? localDay(new Date(initial.date)) : localDay();
  const [form, setForm] = useState({
    walletId: initial.walletId ?? wallets[0]?.id ?? '',
    type: initial.type || 'expense',
    categoryId: initial.categoryId || '',
    merchant: initial.merchant || '',
    note: initial.note || '',
    date: day,
    amount: initial.amount ?? ''
  });
  useEffect(() => {
    if (initial.walletId === undefined && wallets.length) {
      setForm((f) => (f.walletId ? f : { ...f, walletId: wallets[0].id }));
    }
  }, [initial.walletId, wallets]);
  const [parts, setParts] = useState(
    (initial.parts || []).map((p) => ({ categoryId: p.categoryId || '', amount: p.amount }))
  );
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const currency = wallets.find((w) => w.id === form.walletId)?.currency || 'VND';
  const options = categories.filter((c) => c.type === form.type);
  const remaining =
    Math.round(100 * Number(form.amount)) - parts.reduce((sum, p) => sum + Math.round(100 * Number(p.amount)), 0);
  const changePart = (i, patch) => setParts(parts.map((p, j) => (i === j ? { ...p, ...patch } : p)));

  async function close() {
    if (busy) return;
    if (receiptId) {
      setBusy(true);
      try {
        await api.delete('/receipts/' + receiptId);
      } catch {
        onClose('Đã đóng biểu mẫu. Ảnh vẫn còn trong lịch sử hóa đơn.');
        return;
      }
    }
    onClose();
  }
  async function readReceipt(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    if (file.size > 10 * 1024 * 1024) return setError('Ảnh không được vượt quá 10 MB.');
    const body = new FormData();
    body.append('image', file);
    setBusy(true);
    setError('');
    try {
      const { data } = await api.post('/receipts', body);
      setReceiptId(data.id);
      const fields = data.extracted || {};
      set({
        merchant: fields.merchant || form.merchant,
        note: fields.note || form.note,
        amount: fields.amount || form.amount,
        date: fields.date ? localDay(new Date(fields.date)) : form.date
      });
      setNotice('Đã đọc hóa đơn. Kiểm tra số tiền, ngày và danh mục trước khi lưu.');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  async function classify() {
    setBusy(true);
    setError('');
    try {
      const { data } = await api.post('/ai/classify', { text: (form.merchant + ' ' + form.note).trim() });
      set({ type: data.type || form.type, categoryId: data.categoryId || '' });
      setNotice('Đã gợi ý danh mục. Bạn có thể sửa trước khi lưu.');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    if (parts.length && remaining !== 0) return setError('Tổng các phần phải bằng số tiền giao dịch.');
    setBusy(true);
    setError('');
    try {
      const payload = {
        ...form,
        amount: Number(form.amount),
        categoryId: parts.length ? null : form.categoryId || null,
        date: initial.date && day === form.date ? initial.date : new Date(form.date + 'T12:00:00').toISOString(),
        parts: parts.map((p) => ({ categoryId: p.categoryId, amount: Number(p.amount) }))
      };
      if (initial.id) {
        await api.put('/transactions/' + initial.id, payload);
        return onSave('Đã cập nhật giao dịch.');
      }
      const saved = await saveTransaction(payload);
      if (!saved) return;
      if (receiptId) {
        try {
          await api.post('/receipts/' + receiptId + '/attach', { transactionId: saved.id });
        } catch {
          return onSave('Đã lưu giao dịch. Ảnh chưa gắn được và vẫn nằm trong lịch sử hóa đơn.');
        }
      }
      onSave('Đã thêm giao dịch.');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog title={initial.id ? 'Sửa giao dịch' : 'Thêm giao dịch'} busy={busy} onClose={close}>
      <form onSubmit={submit}>
        <fieldset disabled={busy} className="min-w-0 space-y-4 text-sm">
          <div className="grid gap-3 sm:grid-cols-2">
            <label>
              Loại
              <select
                className="input mt-1"
                value={form.type}
                onChange={(e) => {
                  set({ type: e.target.value, categoryId: '' });
                  setParts(parts.map((p) => ({ ...p, categoryId: '' })));
                }}
              >
                <option value="expense">Chi tiêu</option>
                <option value="income">Thu nhập</option>
              </select>
            </label>
            <label>
              Ví
              <select
                className="input mt-1"
                required
                value={form.walletId}
                onChange={(e) => set({ walletId: e.target.value })}
              >
                <option value="">Chọn ví</option>
                {wallets.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name} · {w.currency}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Số tiền ({currency})
              <input
                required
                className="input mt-1"
                type="number"
                min="0.01"
                step="0.01"
                value={form.amount}
                onChange={(e) => set({ amount: e.target.value })}
              />
            </label>
            <label>
              Ngày
              <input
                className="input mt-1 min-w-0"
                type="date"
                required
                value={form.date}
                onChange={(e) => set({ date: e.target.value })}
              />
            </label>
          </div>
          <div className="rounded-xl border p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong>Danh mục</strong>
              <button
                type="button"
                className="inline-flex items-center gap-1 font-semibold text-emerald-700"
                onClick={() => {
                  setError('');
                  setParts(
                    parts.length
                      ? []
                      : [
                          { categoryId: form.categoryId, amount: '' },
                          { categoryId: '', amount: '' }
                        ]
                  );
                }}
              >
                <Split size={16} />
                {parts.length ? 'Dùng một danh mục' : 'Chia nhiều danh mục'}
              </button>
            </div>
            {!parts.length ? (
              <select
                aria-label="Danh mục"
                className="input mt-2"
                value={form.categoryId}
                onChange={(e) => set({ categoryId: e.target.value })}
              >
                <option value="">{initial.id || !enabled('/rules') ? 'Chưa phân loại' : 'Tự áp dụng quy tắc nếu có'}</option>
                {options.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            ) : (
              <>
                {parts.map((p, i) => (
                  <div key={i} className="mt-2 flex items-center gap-2">
                    <select
                      className="input min-w-0"
                      aria-label={'Danh mục ' + (i + 1)}
                      required
                      value={p.categoryId}
                      onChange={(e) => changePart(i, { categoryId: e.target.value })}
                    >
                      <option value="">Chọn mục</option>
                      {options.map((c) => (
                        <option
                          key={c.id}
                          value={c.id}
                          disabled={parts.some((item, j) => j !== i && item.categoryId === c.id)}
                        >
                          {c.name}
                        </option>
                      ))}
                    </select>
                    <input
                      className="input min-w-0"
                      type="number"
                      step="0.01"
                      min="0.01"
                      required
                      value={p.amount}
                      placeholder="Số tiền"
                      aria-label={'Phần ' + (i + 1)}
                      onChange={(e) => changePart(i, { amount: e.target.value })}
                    />
                    {parts.length > 2 && (
                      <button
                        type="button"
                        aria-label={'Bỏ phần ' + (i + 1)}
                        onClick={() => setParts(parts.filter((_, j) => i !== j))}
                      >
                        <X size={16} />
                      </button>
                    )}
                  </div>
                ))}
                <div className="mt-3 flex flex-wrap justify-between gap-2 text-xs">
                  <button
                    className="font-semibold text-emerald-700 disabled:opacity-40"
                    type="button"
                    disabled={parts.length >= Math.min(options.length, 20)}
                    onClick={() => setParts([...parts, { categoryId: '', amount: '' }])}
                  >
                    + Thêm phần
                  </button>
                  <span className={remaining ? 'text-amber-700' : 'text-emerald-700'}>
                    {remaining < 0 ? 'Vượt ' : 'Còn lại '}
                    {money(Math.abs(remaining) / 100, currency)}
                  </span>
                </div>
              </>
            )}
          </div>
          <label className="block">
            Nơi giao dịch
            <input
              className="input mt-1"
              maxLength={120}
              value={form.merchant}
              onChange={(e) => set({ merchant: e.target.value })}
            />
          </label>
          <label className="block">
            Ghi chú
            <input
              className="input mt-1"
              maxLength={500}
              value={form.note}
              onChange={(e) => set({ note: e.target.value })}
            />
          </label>
          <div className="flex flex-wrap gap-2">
            {enabled('/ai') && !parts.length && (
              <button
                type="button"
                className="btn-secondary"
                onClick={classify}
                disabled={!form.merchant && !form.note}
              >
                <Sparkles size={15} />
                Gợi ý danh mục
              </button>
            )}
            {!initial.id && !receiptId && (
              <label className="btn-secondary cursor-pointer">
                <Camera size={16} />
                Chụp hoặc tải ảnh hóa đơn
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="sr-only"
                  onChange={readReceipt}
                />
              </label>
            )}
          </div>
          {notice && <p role="status">{notice}</p>}
          {error && (
            <p role="alert" className="text-rose-600">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={close}>
              Hủy
            </button>
            <button className="btn-primary">{busy ? 'Đang xử lý…' : 'Lưu giao dịch'}</button>
          </div>
        </fieldset>
      </form>
    </Dialog>
  );
}
