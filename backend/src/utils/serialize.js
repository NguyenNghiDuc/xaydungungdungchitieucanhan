import { Prisma } from '@prisma/client';

export function serialize(value) {
  if (value == null) return value;
  if (Prisma.Decimal.isDecimal(value)) {
    return Number(value.toString());
  }
  if (Array.isArray(value)) return value.map(serialize);
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, serialize(item)]));
  }
  return value;
}

