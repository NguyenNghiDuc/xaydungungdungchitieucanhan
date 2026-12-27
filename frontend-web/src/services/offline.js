const metadataKey = 'safespend:offline';
const marker = () => localStorage.getItem('safespend_web_session');
const prefix = (id) => 'safespend:pending:' + id + ':';
const changed = () => window.dispatchEvent(new Event('safespend:queue'));
const keyOf = (draft) => prefix(draft.offlineOwner) + draft.draftId;

function read(key) {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
}

// A device snapshot can populate the capture form. It cannot establish a login.
export function snapshot() {
  const data = read(metadataKey);
  return data?.session && data.session === marker() ? data : null;
}

export function forgetSnapshot() {
  localStorage.removeItem(metadataKey);
  changed();
}

export async function prepare(userId, api, enable = false) {
  const session = marker();
  if (!session || (!enable && snapshot()?.userId !== userId)) return;
  const [wallets, categories] = await Promise.all([api.get('/wallets'), api.get('/categories')]);
  if (session !== marker() || (!enable && snapshot()?.userId !== userId)) return;
  localStorage.setItem(
    metadataKey,
    JSON.stringify({
      session,
      userId,
      wallets: wallets.data.map(({ id, name, currency }) => ({ id, name, currency })),
      categories: categories.data.map(({ id, name, type }) => ({ id, name, type }))
    })
  );
  changed();
}

export function pending(userId) {
  return Object.keys(localStorage)
    .filter((k) => k.startsWith(prefix(userId)))
    .map(read)
    .filter((row) => row?.draft?.offlineOwner === userId)
    .sort((a, b) => a.draft.date.localeCompare(b.draft.date));
}

export function enqueue(data, form) {
  if (!data || snapshot()?.userId !== data.userId) throw new Error('Hãy bật lại ghi ngoại tuyến.');
  const draft = {
    offlineOwner: data.userId,
    draftId: crypto.randomUUID(),
    walletId: form.walletId,
    categoryId: form.categoryId || null,
    date: new Date().toISOString(),
    type: 'expense',
    note: form.note.trim(),
    amount: Number(form.amount)
  };
  if (!draft.note || !Number.isFinite(draft.amount) || draft.amount <= 0)
    throw new Error('Hãy nhập số tiền và nội dung.');
  localStorage.setItem(keyOf(draft), JSON.stringify({ draft }));
  changed();
}

export function discard(draft) {
  localStorage.removeItem(keyOf(draft));
  changed();
}

const running = new Map();
export async function syncDrafts(userId, post, confirmedId = null) {
  if (!navigator.onLine) return;
  if (running.has(userId)) {
    await running.get(userId);
    return syncDrafts(userId, post, confirmedId);
  }
  const session = marker();
  if (!session) return;

  const send = async () => {
    for (const row of pending(userId)) {
      const { draft } = row;
      const key = keyOf(draft);
      if (!navigator.onLine || marker() !== session) break;
      if (!localStorage.getItem(key) || (row.risk && draft.draftId !== confirmedId)) continue;
      if (confirmedId && draft.draftId !== confirmedId) continue;
      try {
        await post({ ...draft, riskAcknowledged: draft.draftId === confirmedId });
        discard(draft);
        window.dispatchEvent(new Event('safespend:synced'));
      } catch (error) {
        if (marker() !== session || error.response?.status === 401) break;
        const info = error.response?.data;
        if (localStorage.getItem(key))
          localStorage.setItem(
            key,
            JSON.stringify({
              draft,
              risk: info?.code === 'TRANSACTION_RISK_CONFIRMATION_REQUIRED',
              error: info?.message || 'Chưa kết nối được máy chủ. Bản nháp vẫn được giữ.'
            })
          );
        changed();
        if (!error.response) break;
      }
    }
  };
  const work = navigator.locks ? navigator.locks.request('safespend-drafts:' + userId, send) : send();
  running.set(userId, work);
  try {
    await work;
  } finally {
    running.delete(userId);
  }
}
