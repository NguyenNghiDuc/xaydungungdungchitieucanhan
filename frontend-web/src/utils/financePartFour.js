export const currentMonth = (now = new Date()) => new Date(+now + 7 * 3600000).toISOString().slice(0, 7);
export function shiftedMonth(offset, now = new Date()) {
  const [year, month] = currentMonth(now).split('-').map(Number);
  return new Date(Date.UTC(year, month - 1 + offset, 1)).toISOString().slice(0, 7);
}
export const maxVnd = 9_999_999_999_999;
export const maxWalletAmount = 9_999_999_999_999.99;
export const normalizeLabels = text => [...new Set(text.split(',').map(value => value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('vi-VN')).filter(Boolean))];
export const widgetLabels = {
  health: 'Sức khỏe tài chính', forecast: 'Dự báo cuối tháng', cashflow: 'Dòng tiền 30 ngày',
  category: 'Chi tiêu theo danh mục', flow: 'Tỷ lệ thu chi', recent: 'Giao dịch gần đây'
};
export const defaultLayout = { widgets: Object.keys(widgetLabels), categoryChart: 'donut', flowChart: 'bar' };
export function moveWidget(widgets, key, offset) {
  const copy = [...widgets], from = copy.indexOf(key), to = from + offset;
  if (from < 0 || to < 0 || to >= copy.length) return widgets;
  [copy[from], copy[to]] = [copy[to], copy[from]];
  return copy;
}
export function walletDifference(actual, expected) {
  return (Math.round(Number(actual) * 100) - Math.round(Number(expected) * 100)) / 100;
}
