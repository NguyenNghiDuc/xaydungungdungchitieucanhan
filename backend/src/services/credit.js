import { notifyLowWalletBalance } from './notification.service.js';

export function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}

// Dates here represent calendar days. Always use the original day, even after February.
export function monthlyDate(anchor, offset, day = anchor.getUTCDate()) {
  const end = new Date(Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth() + offset + 1, 0));
  end.setUTCDate(Math.min(day, end.getUTCDate()));
  return end;
}

export function schedule({ principal, totalInterest, months, firstDue }) {
  const portion = (total, i) => Math.floor(total / months) + Number(i < total % months);
  const anchor = new Date(firstDue);
  return Array.from({ length: months }, (_, i) => ({
    number: i + 1,
    dueAt: monthlyDate(anchor, i),
    principal: portion(principal, i),
    interest: portion(totalInterest, i)
  }));
}

export function statement(card, now = new Date()) {
  const toVietnamDay = (date) => new Date(+date + 7 * 3600000).toISOString().slice(0, 10);
  const today = new Date(toVietnamDay(now));
  const thisMonth = monthlyDate(today, 0, card.statementDay);
  // Statements close at the end of the configured day in Vietnam.
  const last = thisMonth < today ? thisMonth : monthlyDate(today, -1, card.statementDay);
  const next = monthlyDate(last, 1, card.statementDay);
  let due = monthlyDate(last, 0, card.dueDay);
  if (due <= last) due = monthlyDate(last, 1, card.dueDay);
  const cutoff = last.toISOString().slice(0, 10);
  let statementBalance = 0,
    paidAfter = 0;
  for (const entry of card.entries) {
    if (toVietnamDay(entry.createdAt) <= cutoff) {
      statementBalance += (entry.kind === 'charge' ? 1 : -1) * Number(entry.amount);
    } else if (entry.kind === 'payment') paidAfter += Number(entry.amount);
  }
  return { last, next, due, statementBalance, remaining: Math.max(0, statementBalance - paidAfter) };
}

// Paying externally only records the status. A wallet payment creates exactly one linked expense.
export async function debit(tx, userId, walletId, amount, note) {
  if (!walletId) return null;
  const result = await tx.wallet.updateMany({
    where: { id: walletId, userId, currency: 'VND', balance: { gte: amount } },
    data: { balance: { decrement: amount } }
  });
  if (!result.count) fail(409, 'Ví VND không tồn tại hoặc không đủ tiền.');
  const payment = await tx.transaction.create({ data: { userId, walletId, amount, type: 'expense', note } });
  await notifyLowWalletBalance(tx, { userId, walletId });
  return payment.id;
}

export async function reverseDebit(tx, userId, transactionId) {
  if (!transactionId) return;
  const item = await tx.transaction.findFirst({ where: { id: transactionId, userId, type: 'expense' } });
  if (!item) fail(409, 'Không tìm thấy giao dịch thanh toán gốc.');
  await tx.wallet.update({ where: { id: item.walletId, userId }, data: { balance: { increment: item.amount } } });
  await tx.transaction.delete({ where: { id: item.id, userId } });
}

// Count remaining principal only. Future interest is an upcoming cost, not borrowed principal.
export async function creditBalances(db, userId) {
  const [cards, periods] = await Promise.all([
    db.creditCard.aggregate({ where: { userId }, _sum: { outstanding: true } }),
    db.installmentPeriod.aggregate({ where: { plan: { userId }, paidAt: null }, _sum: { principal: true } })
  ]);
  const cardDebt = Number(cards._sum.outstanding || 0);
  const installmentPrincipal = Number(periods._sum.principal || 0);
  return { cardDebt, installmentPrincipal, total: cardDebt + installmentPrincipal };
}
