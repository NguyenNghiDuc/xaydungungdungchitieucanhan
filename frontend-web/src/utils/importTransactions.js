const normal = value => String(value ?? '').toLowerCase().normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/\s+/g, ' ').trim();

function vnd(value) {
  if (typeof value === 'number') return Number.isSafeInteger(value) ? value : NaN;
  let text = normal(value).replace(/(?:vnd|₫|d)$/, '').trim();
  if (/^\(.+\)$/.test(text)) text = '-' + text.slice(1, -1);
  if (/^[+-]?\d{1,3}([., ])\d{3}(?:\1\d{3})*(?:[.,]00)?$/.test(text)) {
    text = text.replace(/[.,]00$/, '').replace(/[., ]/g, '');
  }
  if (!/^[+-]?\d+(?:[.,]0{1,2})?$/.test(text)) return NaN;
  return Number(text.replace(',', '.'));
}

function isoDate(raw) {
  if (raw instanceof Date) return raw.toISOString().slice(0, 10);
  const value = String(raw ?? '').trim().split(/[T ]/)[0];
  const dm = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(value);
  const iso = dm ? [dm[3], dm[2].padStart(2, '0'), dm[1].padStart(2, '0')].join('-') : value;
  if (!/^\d{4}-\d\d-\d\d$/.test(iso)) return '';
  const date = new Date(iso);
  return Number.isFinite(+date) && date.toISOString().slice(0, 10) === iso ? iso : '';
}

const rules = [
  ['Lương', /luong/], ['Thưởng', /thuong/], ['Di chuyển', /xang|grab|taxi|do xe|xe buyt/],
  ['Hóa đơn', /dien|nuoc|tien nha|internet/], ['Ăn uống', /\ban\b|com|pho|cafe|ca phe|tra sua|bun/],
  ['Mua sắm', /mua|sieu thi|shopee/], ['Giải trí', /phim|karaoke/]
];
function draft(note, amount, type, date, categories) {
  const guess = rules.find(([, pattern]) => pattern.test(normal(note)))?.[0];
  const category = categories.find(c => c.name === guess && c.type === type);
  return { note, amount: Number.isSafeInteger(amount) && amount > 0 && amount < 1e13 ? amount : '',
    date, type, categoryId: category?.id || '' };
}

const headers = {
  date: ['ngay', 'ngay gd', 'ngay giao dich', 'ngay hach toan', 'date', 'transaction date', 'posting date'],
  note: ['mo ta', 'noi dung', 'noi dung gd', 'noi dung giao dich', 'dien giai', 'ghi chu', 'description', 'details', 'narrative'],
  type: ['loai', 'loai giao dich', 'type', 'thu/chi'],
  amount: ['so tien', 'so tien giao dich', 'amount', 'gia tri'],
  debit: ['chi', 'ghi no', 'no', 'phat sinh no', 'so tien ghi no', 'debit', 'debit amount', 'tien ra'],
  credit: ['thu', 'ghi co', 'co', 'phat sinh co', 'so tien ghi co', 'credit', 'credit amount', 'tien vao']
};

export function statementRows(matrix, categories = []) {
  let indexes;
  const start = matrix.findIndex(row => {
    const names = row.map(cell => normal(cell).replace(/\s*\(?vnd\)?$/, ''));
    indexes = Object.fromEntries(Object.entries(headers).map(([key, aliases]) => [key, names.findIndex(v => aliases.includes(v))]));
    return indexes.date >= 0 && (indexes.amount >= 0 || indexes.credit >= 0 || indexes.debit >= 0);
  });
  if (start < 0) throw new Error('Thiếu cột Ngày hoặc Số tiền (có thể dùng Ghi nợ và Ghi có).');
  const rows = matrix.slice(start + 1).filter(row => row.some(cell => normal(cell)));
  if (!rows.length || rows.length > 200) throw new Error('Mỗi lần nhập cần từ 1 đến 200 dòng giao dịch.');
  return rows.map(row => {
    const get = key => row[indexes[key]];
    const note = String(get('note') ?? '').trim();
    let amount, type;
    if (indexes.debit >= 0 || indexes.credit >= 0) {
      const debit = vnd(get('debit') || 0), credit = vnd(get('credit') || 0);
      if (Number.isFinite(debit) && Number.isFinite(credit) && Boolean(debit) !== Boolean(credit)) {
        amount = Math.abs(debit || credit);
        type = debit ? 'expense' : 'income';
      }
    } else {
      const signed = vnd(get('amount'));
      const label = normal(get('type'));
      amount = Math.abs(signed);
      if (['chi', 'expense', 'no', 'debit', 'ghi no'].includes(label)) type = 'expense';
      else if (['thu', 'income', 'co', 'credit', 'ghi co'].includes(label)) type = 'income';
      else if (!label) type = signed < 0 ? 'expense' : 'income';
    }
    return draft(note, amount, type || '', isoDate(get('date')), categories);
  });
}

export async function readStatement(file, categories) {
  if (file.size > 5 * 1024 * 1024) throw new Error('Tệp vượt quá 5 MB.');
  let rows;
  if (/\.xlsx$/i.test(file.name)) {
    const { default: read } = await import('read-excel-file');
    rows = await read(file);
  } else if (/\.csv$/i.test(file.name)) {
    const { default: papa } = await import('papaparse');
    const parsed = papa.parse(await file.text(), { skipEmptyLines: 'greedy', delimitersToGuess: [',', ';', '\t'] });
    if (parsed.errors.length) throw new Error('CSV không hợp lệ. Kiểm tra dấu phân cách và dấu ngoặc kép.');
    rows = parsed.data;
    const width = rows[0]?.length;
    if (rows.some(row => row.length !== width)) {
      throw new Error('Số cột CSV không khớp. Đặt số tiền chứa dấu phân cách trong ngoặc kép.');
    }
  } else throw new Error('Chỉ hỗ trợ tệp .xlsx hoặc .csv.');
  return statementRows(rows, categories);
}

function spokenNumber(phrase, scale) {
  if (/^\d+[.,]\d{1,2}$/.test(phrase) && scale > 1) return Math.round(Number(phrase.replace(',', '.')) * scale);
  if (/^\d/.test(phrase)) return vnd(phrase) * scale;
  const digits = { khong: 0, mot: 1, hai: 2, ba: 3, bon: 4, tu: 4, nam: 5, lam: 5, sau: 6, bay: 7, tam: 8, chin: 9 };
  let sum = 0, unit = 0;
  for (const token of phrase.split(' ')) {
    if (token === 'tram' || token === 'muoi') {
      sum += (unit || 1) * (token === 'tram' ? 100 : 10);
      unit = 0;
    } else if (token in digits) unit = digits[token];
  }
  return (sum + unit) * scale;
}

export function voiceRows(text, categories = [], now = new Date()) {
  const day = new Date(+now - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const source = text.trim().replace(/\s+/g, ' ').replace(/(nghìn|ngàn|triệu) đồng/gi, '$1');
  const normalized = normal(source);
  const pattern = /(?:^|\s)(\d+(?:[.,]\d+)*|(?:(?:khong|mot|hai|ba|bon|tu|nam|lam|sau|bay|tam|chin|muoi|tram|linh|le)\s+)+)(?:\s*(nghin|ngan|trieu|tr|k|dong|vnd|d|₫)(?=$|[\s.,;]))?/g;
  let start = 0;
  const rows = [];
  for (const match of normalized.matchAll(pattern)) {
    const phrase = match[1].trim(), suffix = match[2];
    if (!suffix && !/^\d/.test(phrase)) continue;
    if (!suffix && /^\d{1,2}$/.test(phrase) && match.index + match[0].length < source.length) continue;
    const scale = ['trieu', 'tr'].includes(suffix) ? 1e6 : ['k', 'ngan', 'nghin'].includes(suffix) ? 1e3 : 1;
    const amount = spokenNumber(phrase, scale);
    const note = source.slice(start, match.index).replace(/^[,.;\s]+/, '').replace(/^(và|rồi|đồng)\s+/i, '').trim();
    const type = /^(thu |nhan |luong|thuong)/.test(normal(note)) ? 'income' : 'expense';
    rows.push(draft(note, amount, type, day, categories));
    start = match.index + match[0].length;
  }
  const tail = source.slice(start).replace(/^[,.;\s]+/, '').trim();
  if (tail) rows.push(draft(tail, NaN, 'expense', day, categories));
  return rows;
}
