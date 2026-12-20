function parseAmount(value) {
  const normalized = value.replace(/\s/g, '').replace(/[^\d.,]/g, '');
  if (!normalized) return null;
  const lastDot = normalized.lastIndexOf('.');
  const lastComma = normalized.lastIndexOf(',');
  if (lastDot >= 0 && lastComma >= 0) {
    const decimalSeparator = lastDot > lastComma ? '.' : ',';
    const thousandsSeparator = decimalSeparator === '.' ? ',' : '.';
    return Number(normalized.split(thousandsSeparator).join('').replace(decimalSeparator, '.'));
  }
  const separator = lastDot >= 0 ? '.' : lastComma >= 0 ? ',' : null;
  if (!separator) return Number(normalized);
  const parts = normalized.split(separator);
  if (parts.length > 2 || parts.at(-1).length === 3) return Number(parts.join(''));
  return Number(parts.slice(0, -1).join('') + `.${parts.at(-1)}`);
}

export function extractReceiptFields(text) {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const totalLine = lines.find((line) => /(?:total|tổng|thành tiền|số tiền|amount due)/i.test(line));
  const amountMatch = totalLine?.match(/(\d[\d.,\s]*)\s*(?:vnd|đ|₫)?\s*$/i);
  const rawDate = text.match(/\b(\d{1,2})[/-](\d{1,2})[/-](\d{4})\b|\b(\d{4})-(\d{2})-(\d{2})\b/);
  let date = null;
  if (rawDate) {
    const [, day, month, year, isoYear, isoMonth, isoDay] = rawDate;
    const parsedDate = isoYear
      ? new Date(Date.UTC(Number(isoYear), Number(isoMonth) - 1, Number(isoDay)))
      : new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
    if (!Number.isNaN(parsedDate.getTime())) date = parsedDate.toISOString();
  }
  const products = lines.filter((line) => /\d[\d.,]*\s*(?:vnd|đ|₫)$/i.test(line) && line !== totalLine);
  return {
    merchant: lines[0]?.slice(0, 120) || null,
    amount: amountMatch ? parseAmount(amountMatch[1]) : null,
    date,
    note: lines.slice(0, 5).join(' ').slice(0, 500) || null,
    products: products.slice(0, 50)
  };
}
