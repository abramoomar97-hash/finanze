// Funzioni pure: importi (sempre in centesimi interi), date, periodi.
const EUR = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR', useGrouping: 'always' });
export const euro = c => EUR.format(c / 100);
export const uid = () => Date.now().toString(36) + crypto.getRandomValues(new Uint32Array(1))[0].toString(36);
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
export const sum = (a, f) => a.reduce((t, x) => t + f(x), 0);

// "1.234,56" "1234.5" "12" -> centesimi, oppure null
export function parseAmount(t) {
  let s = String(t).replace(/[\s€]/g, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  if (!/^-?(\d+\.?\d*|\.\d+)$/.test(s)) return null;
  const c = Math.round(Number(s) * 100 + (s[0] === '-' ? -1e-7 : 1e-7));
  return Number.isSafeInteger(c) ? c : null;
}
export const plain = c => (c / 100).toFixed(2).replace('.', ',').replace(',00', '');
// Calcolatrice: numeri con virgola e + − × ÷, con le precedenze giuste
export function calc(expr) {
  const tk = expr.replace(/,/g, '.').match(/\d+\.?\d*|\.\d+|[+−×÷]/g);
  if (!tk) return null;
  while (tk.length && /^[+−×÷]$/.test(tk.at(-1))) tk.pop();
  if (!tk.length) return null;
  const terms = []; let sign = 1, cur = null, op = null;
  for (const t of tk) {
    if (t === '+' || t === '−') { if (cur !== null) terms.push(sign * cur); cur = null; op = null; sign = t === '+' ? 1 : -1; }
    else if (t === '×' || t === '÷') op = t;
    else { const n = Number(t); cur = cur === null ? n : op === '×' ? cur * n : op === '÷' ? cur / n : n; }
  }
  if (cur !== null) terms.push(sign * cur);
  const r = terms.reduce((a, b) => a + b, 0);
  return Number.isFinite(r) ? Math.round(r * 100 + 1e-7) : null;
}

const p2 = n => String(n).padStart(2, '0');
export const iso = d => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
export const day = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, 12); };
export const today = () => iso(new Date());
export const addDays = (s, n) => { const d = day(s); d.setDate(d.getDate() + n); return iso(d); };
export function addMonths(s, n) { // 31 gennaio + 1 mese = 28/29 febbraio
  const d = day(s), t = new Date(d.getFullYear(), d.getMonth() + n, 1, 12);
  t.setDate(Math.min(d.getDate(), new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate()));
  return iso(t);
}
export const occurrence = (r, n) => r.freq === 'week' ? addDays(r.start, 7 * n) : addMonths(r.start, n * (r.freq === 'year' ? 12 : 1));

const fmt = o => { const f = new Intl.DateTimeFormat('it-IT', o); return s => f.format(day(s)); };
export const dLong = fmt({ day: 'numeric', month: 'long', year: 'numeric' });
export const dDay = fmt({ day: 'numeric', month: 'long' });
export const dShort = fmt({ day: 'numeric', month: 'short' });
export const dMonth = fmt({ month: 'long', year: 'numeric' });
export const dMon = fmt({ month: 'short' });
export const dNum = fmt({ day: '2-digit', month: '2-digit' });

export const KINDS = { day: 'Giorno', week: 'Settimana', month: 'Mese', year: 'Anno', custom: 'Periodo', all: 'Tutto' };
export function range(p) {
  const a = p.anchor;
  if (p.kind === 'day') return [a, a];
  if (p.kind === 'week') { const f = addDays(a, -((day(a).getDay() + 6) % 7)); return [f, addDays(f, 6)]; }
  if (p.kind === 'month') { const f = a.slice(0, 7) + '-01'; return [f, addDays(addMonths(f, 1), -1)]; }
  if (p.kind === 'year') return [a.slice(0, 4) + '-01-01', a.slice(0, 4) + '-12-31'];
  if (p.kind === 'custom') return [p.from, p.to];
  return ['0000-01-01', '9999-12-31'];
}
export function rangeLabel(p) {
  const [f, t] = range(p);
  if (p.kind === 'day') return f === today() ? `Oggi, ${dDay(f)}` : dLong(f);
  if (p.kind === 'month') return dMonth(f);
  if (p.kind === 'year') return f.slice(0, 4);
  if (p.kind === 'all') return 'Da sempre';
  const yy = f.slice(0, 4) !== t.slice(0, 4) || t.slice(0, 4) !== today().slice(0, 4);
  return yy ? `${dShort(f)} ${f.slice(0, 4)} – ${dShort(t)} ${t.slice(0, 4)}` : `${dShort(f)} – ${dShort(t)}`;
}
export function shift(p, n) {
  const a = p.anchor;
  return { ...p, anchor: p.kind === 'day' ? addDays(a, n) : p.kind === 'week' ? addDays(a, 7 * n)
    : addMonths(p.kind === 'month' ? a.slice(0, 7) + '-01' : a.slice(0, 4) + '-01-01', p.kind === 'year' ? 12 * n : n) };
}
