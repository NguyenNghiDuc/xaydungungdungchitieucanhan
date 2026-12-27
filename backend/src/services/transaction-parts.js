import { Prisma } from '@prisma/client';
import { z } from 'zod';

export const partsSchema = z
  .array(
    z
      .object({
        categoryId: z.string().min(1),
        amount: z.coerce.number().positive().max(9999999999999.99)
      })
      .strict()
  )
  .max(20)
  .optional();
export const withParts = { include: { category: true }, orderBy: { id: 'asc' } };
export const withDetails = { category: true, wallet: true, parts: withParts };
const invalid = (message) => {
  throw Object.assign(new Error(message), { status: 400 });
};

export async function validateParts(tx, userId, type, amount, categoryId, parts) {
  if (!parts.length) return;
  if (categoryId || parts.length < 2) invalid('Hãy chia giao dịch cho ít nhất hai danh mục.');
  const ids = parts.map((p) => p.categoryId);
  if (new Set(ids).size !== ids.length) invalid('Mỗi danh mục chỉ được chọn một lần.');
  const total = parts.reduce((sum, part) => {
    const value = new Prisma.Decimal(part.amount);
    if (value.decimalPlaces() > 2) invalid('Số tiền chỉ được có tối đa hai chữ số thập phân.');
    return sum.plus(value);
  }, new Prisma.Decimal(0));
  if (!total.equals(amount)) invalid('Tổng các phần phải bằng số tiền giao dịch.');
  const count = await tx.category.count({ where: { id: { in: ids }, userId, type } });
  if (count !== ids.length) invalid('Danh mục không phù hợp với loại giao dịch hoặc tài khoản.');
}

// Sum parent transactions only once. Category reports replace each split parent with its allocations.
export async function categoryTotals(db, { where }) {
  const { categoryId, ...scope } = where;
  const [normal, parts] = await Promise.all([
    db.transaction.groupBy({
      by: ['categoryId'],
      where: { ...where, parts: { none: {} } },
      _sum: { amount: true }
    }),
    db.transactionPart.groupBy({
      by: ['categoryId'],
      where: { categoryId, transaction: scope },
      _sum: { amount: true }
    })
  ]);
  const totals = new Map();
  for (const row of [...normal, ...parts]) {
    const value = totals.get(row.categoryId) || new Prisma.Decimal(0);
    totals.set(row.categoryId, value.plus(row._sum.amount || 0));
  }
  return Array.from(totals, ([categoryId, amount]) => ({ categoryId, _sum: { amount } }));
}

export async function categorySum(db, { where }) {
  const rows = await categoryTotals(db, { where });
  return { _sum: { amount: rows[0]?._sum.amount || 0 } };
}

export function snapshot(item) {
  return {
    amount: String(item.amount),
    type: item.type,
    date: item.date.toISOString(),
    wallet: item.wallet.name,
    currency: item.wallet.currency,
    walletId: item.walletId,
    category: item.category?.name || null,
    categoryId: item.categoryId,
    merchant: item.merchant,
    note: item.note,
    parts: item.parts.map((p) => ({
      categoryId: p.categoryId,
      category: p.category?.name || null,
      amount: String(p.amount)
    }))
  };
}

export function allocatedRows(rows) {
  return rows.flatMap((row) =>
    row.parts?.length
      ? row.parts.map((part) => ({
          ...row,
          categoryId: part.categoryId,
          category: part.category,
          amount: part.amount
        }))
      : [row]
  );
}
