export const walletCurrency = wallet => wallet?.currency || 'VND';

export function formatWalletMoney(value, currency = 'VND') {
  try {
    return new Intl.NumberFormat('vi-VN', { style: 'currency', currency, maximumFractionDigits: 2 }).format(Number(value || 0));
  } catch {
    return new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 }).format(Number(value || 0)) + ' ' + currency;
  }
}

export function compatibleWallets(wallets, sourceId) {
  const source = wallets.find(wallet => wallet.id === sourceId);
  return source ? wallets.filter(wallet => wallet.id !== source.id && walletCurrency(wallet) === walletCurrency(source)) : [];
}

export function selectWalletPair(wallets, current = {}) {
  const source = wallets.find(wallet => wallet.id === current.fromWalletId)
    || wallets.find(wallet => compatibleWallets(wallets, wallet.id).length)
    || wallets[0];
  const recipients = compatibleWallets(wallets, source?.id);
  const target = recipients.find(wallet => wallet.id === current.toWalletId) || recipients[0];
  return { fromWalletId: source?.id || '', toWalletId: target?.id || '' };
}

export function validateTransfer(wallets, form) {
  const source = wallets.find(wallet => wallet.id === form.fromWalletId);
  if (!source) return 'Vui lòng chọn ví chuyển.';
  if (!compatibleWallets(wallets, source.id).some(wallet => wallet.id === form.toWalletId)) {
    return 'Vui lòng chọn ví nhận khác ví chuyển và cùng loại tiền tệ.';
  }
  const amount = Number(form.amount);
  if (!/^\d+(\.\d{1,2})?$/.test(String(form.amount)) || !Number.isFinite(amount)
    || amount <= 0 || amount > 9_999_999_999_999.99) {
    return 'Nhập số tiền hợp lệ, lớn hơn 0 và tối đa 2 chữ số thập phân.';
  }
  if (!Number.isFinite(Number(source.balance)) || Math.round(amount * 100) > Math.round(Number(source.balance) * 100)) {
    return 'Số dư ví chuyển không đủ.';
  }
  return '';
}

export function localDate(date = new Date()) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
}
