import * as db from './db.js';
import * as lock from './lock.js';
import { icon, CAT_ICONS, COLORS } from './icons.js';
import { euro, uid, esc, sum, parseAmount, plain, calc, today, addDays, addMonths, occurrence, day,
  dLong, dDay, dMonth, dMon, dNum, KINDS, range, rangeLabel, shift } from './lib.js';

const $ = s => document.querySelector(s);
const app = $('#app'), dlg = $('#sheet');
const S = {};            // copia in memoria dell'archivio
let shown = false;       // saldo visibile?
let D = null;            // movimento in compilazione
let route = { p: 'home' };
let tab = 'out', acc = '', q = '', pick = null, sel = new Set();
const per = {            // periodo scelto nelle varie pagine
  home: { kind: 'week', anchor: today() }, tag: { kind: 'year', anchor: today() }, charts: { kind: 'year', anchor: today() } };

/* ---------- dati ---------- */
const SEED = () => {
  const c = (id, type, name, ic, color) => ({ id, type, name, icon: ic, color: COLORS[color] });
  const cats = [
    c('salute', 'out', 'Salute', 'heart', 0), c('svago', 'out', 'Svago', 'ticket', 1), c('casa', 'out', 'Casa', 'home', 2),
    c('caffe', 'out', 'Caffè', 'coffee', 3), c('istruzione', 'out', 'Istruzione', 'school', 4), c('regali', 'out', 'Regali', 'gift', 5),
    c('alimentari', 'out', 'Alimentari', 'basket', 6), c('trasporti', 'out', 'Trasporti', 'car', 7), c('altro-out', 'out', 'Altro', 'other', 11),
    c('conguaglio-out', 'out', 'Conguaglio', 'coin', 9),
    c('stipendio', 'in', 'Stipendio', 'work', 4), c('regalo', 'in', 'Regalo', 'gift', 5), c('interessi', 'in', 'Interessi', 'bank', 6),
    c('altro-in', 'in', 'Altro', 'other', 11), c('conguaglio-in', 'in', 'Conguaglio', 'coin', 9)];
  return [['put', 'accounts', { id: 'principale', name: 'Principale', initial: 0 }],
    ...cats.map((x, i) => ['put', 'categories', { ...x, order: i }]), ['put', 'meta', { id: 'settings', created: today() }]];
};
async function load() {
  for (const s of ['tx', 'accounts', 'categories', 'tags', 'recurring', 'dues', 'meta']) S[s] = await db.all(s);
  S.tx.sort((a, b) => b.date.localeCompare(a.date) || b.created - a.created);
  S.categories.sort((a, b) => a.order - b.order);
  S.dues.sort((a, b) => b.created - a.created);
  S.tags.sort((a, b) => a.name.localeCompare(b.name, 'it'));
  if (acc && !by('accounts', acc)) acc = '';
}
const by = (s, id) => S[s].find(x => x.id === id);
const cfg = () => by('meta', 'settings') || { id: 'settings' };
async function save(ops) {
  try { await db.write(ops); await load(); return true; }
  catch (e) { console.error(e); toast('Non sono riuscito a salvare. Riprova.'); return false; }
}
const setCfg = o => save([['put', 'meta', { ...cfg(), ...o }]]);
const signed = t => t.type === 'in' ? t.cents : -t.cents;
const balance = id => sum(S.accounts.filter(a => !id || a.id === id), a => a.initial)
  + sum(S.tx.filter(t => (!id || t.accountId === id) && t.date <= today()), signed);
// Pagamenti in sospeso: il ricevuto e' sempre la somma dei movimenti collegati, mai un numero salvato a parte
const paid = d => sum(S.tx.filter(t => t.dueId === d.id), t => t.cents);
const left = d => Math.max(0, d.total - paid(d));
const dueName = d => d.note || d.tagIds.map(i => by('tags', i)?.name).filter(Boolean).join(', ') || by('categories', d.catId)?.name || 'Pagamento';
const verb = d => d.type === 'in' ? 'ricevuti' : 'pagati';
const openDues = () => S.dues.filter(left);
const inRange = ([f, t], list = S.tx) => list.filter(x => x.date >= f && x.date <= t);

// Registra i pagamenti regolari arrivati a scadenza dall'ultima apertura
async function runRecurring() {
  const ops = []; let k = 0;
  for (const r of S.recurring) {
    let n = r.n;
    while (occurrence(r, n) <= today() && k < 2000) {
      const { type, cents, accountId, catId, tagIds, note } = r;
      ops.push(['put', 'tx', { id: `r_${r.series}_${n}`, type, cents, accountId, catId, tagIds, note, date: occurrence(r, n), photoIds: [], created: Date.now() + k }]);
      n++; k++;
    }
    if (n !== r.n) ops.push(['put', 'recurring', { ...r, n }]);
  }
  if (k && await save(ops)) toast(k === 1 ? 'Registrato 1 pagamento regolare' : `Registrati ${k} pagamenti regolari`);
}

/* ---------- navigazione e finestre ---------- */
function go(r) { route = r; history.pushState(r, ''); render(true); }
function reset(r) { route = r; history.replaceState(r, ''); render(true); }
const back = () => history.length > 1 && !TOP.includes(history.state?.p) ? history.back() : reset({ p: 'home' });
addEventListener('popstate', e => { if (dlg.open) dlg.close(''); route = e.state || { p: 'home' }; render(true); });

let toastT;
function toast(t) { const el = $('#toast'); el.textContent = t; el.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('on'), 3200); }
function sheet(html) {
  dlg.innerHTML = `<form method="dialog">${html}</form>`;
  dlg.returnValue = '';
  dlg.showModal();
  return new Promise(res => { dlg.onclose = () => {
    const f = dlg.querySelector('form');
    const v = dlg.returnValue; res(v ? { v, ...Object.fromEntries(new FormData(f)) } : null);
  }; });
}
const title = t => `<h2>${esc(t)}</h2>`;
const okBtn = (t = 'Salva') => `<button class="btn primary" value="ok">${t}</button>`;
const cancelBtn = '<button type="button" class="btn ghost" data-act="closeSheet">Annulla</button>';
const field = (label, attrs) => `<label class="field"><span>${label}</span><input ${attrs}></label>`;
const confirmBox = async (t, text, ok, danger = true) => !!await sheet(`${title(t)}<p>${esc(text)}</p><button class="btn ${danger ? 'danger' : 'primary'}" value="ok">${ok}</button>${cancelBtn}`);

/* ---------- pezzi di interfaccia ---------- */
const TOP = ['home', 'tags', 'dues', 'more'];
const head = (t, right = '') => TOP.includes(route.p) ? `<header class="bar big"><h1>${esc(t)}</h1>${right}</header>`
  : `<header class="bar"><button class="ib" data-act="back" aria-label="Indietro">${icon('back')}</button><h1>${esc(t)}</h1>${right || '<span class="ib"></span>'}</header>`;
function nav() {
  if (!TOP.includes(route.p)) return '';
  const n = openDues().length, b = (p, l, i) => `<button data-act="go" data-p="${p}" ${route.p === p ? 'aria-current="page"' : ''}>${icon(i)}<span>${l}</span>${p === 'dues' && n ? `<em aria-label="${n} aperti">${n}</em>` : ''}</button>`;
  return `<nav class="nav">${b('home', 'Home', 'home')}${b('tags', 'Fotografi', 'camera')}<button class="add" data-act="add" aria-label="Aggiungi movimento">${icon('plus')}</button>${b('dues', 'Sospesi', 'clock')}${b('more', 'Altro', 'dots')}</nav>`;
}
const typeTabs = v => `<div class="types" role="tablist">${[['out', 'Spese'], ['in', 'Entrate']].map(([k, l]) => `<button role="tab" aria-selected="${v === k}" data-act="type" data-v="${k}">${l}</button>`).join('')}</div>`;
const mask = (id = '') => shown ? euro(balance(id)) : '<span aria-label="Saldo nascosto">••••••</span>';
function periodBar(key, kinds) {
  const p = per[key], [, to] = range(p), move = !['custom', 'all'].includes(p.kind);
  const more = to < today() || S.tx.some(t => t.date > to);
  return `<div class="kinds" role="tablist">${kinds.map(k => `<button role="tab" aria-selected="${p.kind === k}" data-act="kind" data-k="${key}" data-v="${k}">${KINDS[k]}</button>`).join('')}</div>
  <div class="when">${move ? `<button class="ib" data-act="shift" data-k="${key}" data-v="-1" aria-label="Periodo precedente">${icon('back')}</button>` : '<span class="ib"></span>'}
  <button class="lbl" data-act="pickDate" data-k="${key}" ${p.kind === 'all' ? 'disabled' : ''}>${rangeLabel(p)}</button>
  ${move && more ? `<button class="ib" data-act="shift" data-k="${key}" data-v="1" aria-label="Periodo successivo">${icon('next')}</button>` : '<span class="ib"></span>'}</div>`;
}
const dot = c => `<span class="dot" style="--c:${c?.color || '#75857e'}">${icon(c?.icon)}</span>`;
function row(t, { date = false, sel: s = false } = {}) {
  const c = by('categories', t.catId), tags = t.tagIds.map(i => by('tags', i)?.name).filter(Boolean).join(', ');
  const main = date ? dDay(t.date) : c?.name || 'Senza categoria';
  const due = t.dueId && by('dues', t.dueId);
  const sub = [date ? c?.name : tags, t.note, due && `parte di ${euro(due.total)}`].filter(Boolean).join(' · ');
  return `<button class="row" data-act="${s ? 'pickTx' : 'edit'}" data-id="${esc(t.id)}" ${s ? `aria-pressed="${sel.has(t.id)}"` : ''}>${s ? `<span class="tick">${icon('check')}</span>` : dot(c)}<span class="grow"><b>${esc(main)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span><span class="amt ${t.type}">${t.type === 'in' ? '+' : '−'}${euro(t.cents)}</span></button>`;
}
function grouped(list, key, label, opt, val = signed) {
  const m = Map.groupBy ? Map.groupBy(list, key) : list.reduce((a, t) => a.set(key(t), [...(a.get(key(t)) || []), t]), new Map());
  return [...m].map(([, l]) => `<section class="group"><h3><span>${label(l[0].date)}</span><span>${euro(sum(l, val))}</span></h3>${l.map(t => row(t, opt)).join('')}</section>`).join('');
}
const dueRow = d => { const l = left(d); return `<button class="row" data-act="go" data-p="due" data-id="${esc(d.id)}"><span class="ini">${icon(l ? 'clock' : 'check')}</span><span class="grow"><b>${esc(dueName(d))}</b><small>${verb(d)} ${euro(paid(d))} di ${euro(d.total)}</small><span class="prog"><i style="width:${Math.min(100, paid(d) / d.total * 100)}%"></i></span></span><span class="amt">${l ? euro(l) : 'Saldato'}${l ? `<small>${d.type === 'in' ? 'da ricevere' : 'da pagare'}</small>` : ''}</span></button>`; };
const empty = (t, sub = '') => `<div class="empty"><p>${t}</p>${sub ? `<small>${sub}</small>` : ''}</div>`;
// Una sola barra divisa per categoria: stessi colori delle righe sotto
const strip = (parts, total) => `<div class="strip" aria-hidden="true">${parts.map(p => `<i style="flex:${Math.max(p.v / total, .012)};background:${p.c?.color || '#75857e'}"></i>`).join('')}</div>`;
// Colonne: data = [{label, name, vals:[{v, cls}], act}]
function columns(data) {
  const max = Math.max(1, ...data.flatMap(d => d.vals.map(x => x.v)));
  return `<div class="cols">${data.map(d => `<button data-act="${d.act}" data-v="${d.id}" aria-pressed="${!!d.on}" aria-label="${esc(d.name)}: ${d.vals.map(x => `${x.n} ${euro(x.v)}`).join(', ')}" title="${esc(d.name)}: ${d.vals.map(x => euro(x.v)).join(' / ')}"><span class="stack">${d.vals.map(x => `<i class="${x.cls}" style="height:${x.v ? Math.max(x.v / max * 100, 1.5) : 0}%"></i>`).join('')}</span><small>${d.label}</small></button>`).join('')}</div>`;
}
const MONTHS = y => Array.from({ length: 12 }, (_, i) => `${y}-${String(i + 1).padStart(2, '0')}`);

/* ---------- pagine ---------- */
const PAGES = {
  home() {
    const r = range(per.home), l = inRange(r).filter(t => !acc || t.accountId === acc), list = l.filter(t => t.type === tab), total = sum(list, t => t.cents);
    const m = new Map(); list.forEach(t => m.set(t.catId, (m.get(t.catId) || 0) + t.cents));
    const parts = [...m].map(([id, v]) => ({ id, v, c: by('categories', id) })).sort((a, b) => b.v - a.v);
    const ios = /iPhone|iPad/.test(navigator.userAgent) && !navigator.standalone;
    const fig = (k, w) => `<button role="tab" aria-selected="${tab === k}" data-act="type" data-v="${k}"><span>${w}</span><b>${euro(sum(l.filter(t => t.type === k), t => t.cents))}</b></button>`;
    return `<header class="bal">${S.accounts.length > 1 ? `<button class="acct" data-act="chooseAcc">${esc(acc ? by('accounts', acc).name : 'Saldo totale')} <span class="car"></span></button>` : '<span class="acct">Saldo</span>'}
      <button class="saldo" data-act="reveal" aria-label="${shown ? 'Nascondi saldo' : 'Mostra saldo con Face ID'}">${mask(acc)}${shown ? '' : icon('face')}</button></header>
      ${ios ? '<div class="hint">Prima di inserire i dati: tocca Condividi, poi <b>Aggiungi alla schermata Home</b>, e usa l\'app da lì. Safari e l\'icona hanno archivi separati.</div>' : ''}${backupHint()}
      ${periodBar('home', ['day', 'week', 'month', 'year', 'custom'])}
      <div class="pair" role="tablist">${fig('out', 'Spese')}${fig('in', 'Entrate')}</div>
      ${total ? strip(parts, total) : `<p class="none">Nessuna ${tab === 'out' ? 'spesa' : 'entrata'} in questo periodo</p>`}
      <div class="rows">${parts.map(p => `<button class="row" data-act="go" data-p="list" data-cat="${esc(p.id)}">${dot(p.c)}<span class="grow"><b>${esc(p.c?.name || 'Senza categoria')}</b></span><span class="pct">${Math.round(p.v / total * 100)}%</span><span class="amt">${euro(p.v)}</span></button>`).join('')}</div>
      <button class="link mid" data-act="go" data-p="list">Tutti i movimenti</button>`;
  },
  more() {
    return head('Altro') + `<div class="rows">${[['accounts', 'Conti e conguaglio', 'wallet'], ['charts', 'Grafici', 'bars'], ['categories', 'Categorie', 'grid'], ['recurring', 'Pagamenti regolari', 'repeat'], ['settings', 'Backup e Face ID', 'gear']].map(([p, w, i]) => `<button class="row nv" data-act="go" data-p="${p}">${icon(i)}<span class="grow"><b>${w}</b></span>${icon('next')}</button>`).join('')}</div>`;
  },
  list() {
    const c = route.cat && by('categories', route.cat);
    let l = c ? inRange(range(per.home)).filter(t => t.catId === c.id && (!acc || t.accountId === acc)) : S.tx.filter(t => !acc || t.accountId === acc);
    if (q && !c) { const s = q.toLowerCase(); l = l.filter(t => [t.note, by('categories', t.catId)?.name, plain(t.cents), ...t.tagIds.map(i => by('tags', i)?.name)].some(x => x?.toLowerCase().includes(s))); }
    return head(c ? c.name : 'Movimenti') + (c ? `<p class="sub">${rangeLabel(per.home)}</p>` : `<label class="search">${icon('search')}<input id="q" type="search" placeholder="Cerca nota, categoria, tag o importo" value="${esc(q)}" aria-label="Cerca"></label>`)
      + `<div id="results">${results(l)}</div>`;
  },
  tags() {
    const l = S.tags.map(t => { const x = S.tx.filter(m => m.type === 'in' && m.tagIds.includes(t.id)); return { t, n: x.length, v: sum(x, m => m.cents) }; }).sort((a, b) => !!a.t.archived - !!b.t.archived || b.v - a.v);
    return head('Fotografi', `<button class="ib" data-act="tagNew" aria-label="Nuovo tag">${icon('plus')}</button>`)
      + (l.length ? `<p class="sub">Totale guadagnato da sempre</p><div class="rows">${l.map(({ t, n, v }) => `<button class="row" data-act="go" data-p="tag" data-id="${esc(t.id)}"><span class="ini">${esc([...t.name][0]?.toUpperCase())}</span><span class="grow"><b>${esc(t.name)}</b><small>${n === 1 ? '1 entrata' : n + ' entrate'}${t.archived ? ' · nascosto' : ''}</small></span><span class="amt">${euro(v)}</span></button>`).join('')}</div>`
        : empty('Qui vedrai quanto hai guadagnato da ogni fotografo.', 'Aggiungi il primo con il + in alto.'));
  },
  tag() {
    const t = by('tags', route.id); if (!t) return head('Tag') + empty('Questo tag non esiste più.');
    const p = per.tag, mine = S.tx.filter(x => x.tagIds.includes(t.id)), l = inRange(range(p), mine);
    const ins = l.filter(x => x.type === 'in'), outs = l.filter(x => x.type === 'out'), got = sum(ins, x => x.cents), spent = sum(outs, x => x.cents);
    let chart = ''; const allIn = mine.filter(x => x.type === 'in');
    const mk = (id, label, name, act) => ({ id, label, name, act, vals: [{ n: 'guadagnato', cls: 'in', v: sum(allIn.filter(x => x.date.startsWith(id)), x => x.cents) }] });
    if (p.kind === 'year' && got) chart = columns(MONTHS(p.anchor.slice(0, 4)).map(m => mk(m, dMon(m + '-01')[0].toUpperCase(), dMonth(m + '-01'), 'toMonth')));
    if (p.kind === 'all' && got) { const ys = allIn.map(x => +x.date.slice(0, 4)), a = Math.min(...ys), b = Math.max(...ys); if (b > a) chart = columns(Array.from({ length: b - a + 1 }, (_, i) => mk(String(a + i), a + i, a + i, 'toYear'))); }
    const byYear = p.kind === 'all', byMonth = p.kind === 'year' || p.kind === 'custom';
    const body = !l.length ? empty('Nessun movimento in questo periodo.') : byYear ? grouped(l, x => x.date.slice(0, 7), dMonth, { date: true })
      : byMonth ? grouped(l, x => x.date.slice(0, 7), dMonth, { date: true }) : `<div class="group">${l.map(x => row(x, { date: true })).join('')}</div>`;
    return head(t.name, `<button class="ib" data-act="tagEdit" data-id="${esc(t.id)}" aria-label="Modifica tag">${icon('gear')}</button>`)
      + `<div class="card flat">${periodBar('tag', ['day', 'week', 'month', 'year', 'custom', 'all'])}<div class="hero"><small>Guadagnato</small><strong>${euro(got)}</strong><small>${ins.length === 1 ? '1 entrata' : ins.length + ' entrate'}${spent ? ` · Spese ${euro(spent)} · Netto ${euro(got - spent)}` : ''}</small></div>${chart}</div>
      ${openDues().some(d => d.tagIds.includes(t.id)) ? `<section class="group"><h3><span>In sospeso</span></h3>${openDues().filter(d => d.tagIds.includes(t.id)).map(dueRow).join('')}</section>` : ''}
      ${S.tx.some(x => x.type === 'in' && !x.tagIds.length) ? `<div class="pad"><button class="btn ghost" data-act="go" data-p="assign" data-id="${esc(t.id)}">Assegna entrate già registrate</button></div>` : ''}${body}`;
  },
  assign() {
    const t = by('tags', route.id); if (!t) return head('Tag') + empty('Questo tag non esiste più.');
    const l = S.tx.filter(x => x.type === 'in' && !x.tagIds.length && !x.catId.startsWith('conguaglio-'));
    return head('Assegna a ' + t.name) + (l.length ? `<p class="sub">Entrate senza tag: tocca quelle di ${esc(t.name)}</p>`
      + grouped(l, x => x.date.slice(0, 7), dMonth, { date: true, sel: true })
      + `<div class="submit"><button class="btn primary" data-act="assignSave">Assegna${sel.size ? ` ${sel.size} · ${euro(sum(l.filter(x => sel.has(x.id)), x => x.cents))}` : ''}</button></div>` : empty('Tutte le entrate hanno già un tag.'));
  },
  dues() {
    const o = openDues(), c = S.dues.filter(d => !left(d)), k = (type, w) => { const l = o.filter(d => d.type === type); return l.length ? `<section class="group"><h3><span>${w}</span><span>${euro(sum(l, left))}</span></h3>${l.map(dueRow).join('')}</section>` : ''; };
    return head('In sospeso', `<button class="ib" data-act="add" data-due="1" aria-label="Nuovo pagamento in sospeso">${icon('plus')}</button>`)
      + (o.length ? k('in', 'Da ricevere') + k('out', 'Da pagare') : empty('Nessun pagamento in sospeso.', 'Quando ricevi solo una parte, per esempio 200 € di 800 €, aggiungilo con il + in alto.'))
      + (c.length ? `<h3 class="sec">Saldati</h3><div class="rows">${c.map(dueRow).join('')}</div>` : '');
  },
  due() {
    const d = by('dues', route.id); if (!d) return head('Pagamento') + empty('Questo pagamento non esiste più.');
    const l = left(d), p = S.tx.filter(t => t.dueId === d.id);
    return head(dueName(d), `<button class="ib" data-act="dueEdit" data-id="${esc(d.id)}" aria-label="Modifica">${icon('gear')}</button>`)
      + `<div class="card flat"><div class="hero"><small>${l ? (d.type === 'in' ? 'Da ricevere' : 'Da pagare') : 'Saldato'}</small><strong>${euro(l || d.total)}</strong><small>${verb(d)} ${euro(paid(d))} di ${euro(d.total)}</small></div><span class="prog big"><i style="width:${Math.min(100, paid(d) / d.total * 100)}%"></i></span></div>
      ${l ? `<div class="pad"><button class="btn primary" data-act="duePay" data-id="${esc(d.id)}">Aggiungi pagamento</button></div>` : ''}
      ${p.length ? `<section class="group"><h3><span>Pagamenti</span></h3>${p.map(t => row(t, { date: true })).join('')}</section>` : empty('Ancora nessun pagamento.')}`;
  },
  accounts() {
    return head('Conti', `<button class="ib" data-act="accEdit" aria-label="Nuovo conto">${icon('plus')}</button>`)
      + `<button class="saldo big" data-act="reveal">${mask()}${shown ? '' : icon('face')}</button><p class="sub">${shown ? 'Tocca per nascondere' : 'Tocca per mostrare con Face ID'}</p>
      ${S.accounts.map(a => `<div class="box"><button class="row" data-act="accEdit" data-id="${esc(a.id)}"><span class="ini">${icon('wallet')}</span><span class="grow"><b>${esc(a.name)}</b><small>Modifica nome e saldo iniziale</small></span><span class="amt">${mask(a.id)}</span></button><button class="btn ghost" data-act="adjust" data-id="${esc(a.id)}">Fai il conguaglio</button></div>`).join('')}
      <p class="note">Il conguaglio serve quando i soldi che hai davvero non coincidono con l'app: scrivi quanto hai e la differenza viene registrata da sola.</p>`;
  },
  categories() {
    const l = S.categories.filter(c => c.type === tab);
    return head('Categorie', `<button class="ib" data-act="catEdit" aria-label="Nuova categoria">${icon('plus')}</button>`) + `${typeTabs(tab)}<div class="rows">${l.map(c => `<button class="row" data-act="catEdit" data-id="${esc(c.id)}">${dot(c)}<span class="grow"><b>${esc(c.name)}</b>${c.archived ? '<small>nascosta</small>' : ''}</span>${icon('next')}</button>`).join('')}</div>`;
  },
  charts() {
    const y = per.charts.anchor.slice(0, 4), l = S.tx.filter(t => t.date.startsWith(y) && (!acc || t.accountId === acc)), s = (pre, type) => sum(l.filter(t => t.type === type && t.date.startsWith(pre)), t => t.cents);
    const ms = MONTHS(y).map(m => ({ m, i: s(m, 'in'), o: s(m, 'out') })), ti = s(y, 'in'), to = s(y, 'out');
    const sel = pick?.startsWith(y) ? ms.find(x => x.m === pick) : null, v = sel || { i: ti, o: to };
    return head('Grafici') + `<div class="card flat">${periodBar('charts', ['year']).replace(/<div class="kinds"[\s\S]*?<\/div>/, '')}
      <p class="sub">${sel ? dMonth(sel.m + '-01') : 'Tutto l\'anno'}${acc ? ' · ' + esc(by('accounts', acc).name) : ''}</p>
      <div class="trio"><div><small><i class="key in"></i>Entrate</small><b>${euro(v.i)}</b></div><div><small><i class="key out"></i>Spese</small><b>${euro(v.o)}</b></div><div><small>Differenza</small><b>${euro(v.i - v.o)}</b></div></div>
      ${ti + to ? columns(ms.map(x => ({ id: x.m, on: pick === x.m, label: dMon(x.m + '-01')[0].toUpperCase(), name: dMonth(x.m + '-01'), act: 'pickMonth', vals: [{ n: 'entrate', cls: 'in', v: x.i }, { n: 'spese', cls: 'out', v: x.o }] }))) : empty('Nessun movimento in questo anno.')}</div>
      ${ti + to ? `<table><thead><tr><th>Mese</th><th>Entrate</th><th>Spese</th><th>Differenza</th></tr></thead><tbody>${ms.filter(x => x.i || x.o).map(x => `<tr><td>${dMon(x.m + '-01')}</td><td>${euro(x.i)}</td><td>${euro(x.o)}</td><td>${euro(x.i - x.o)}</td></tr>`).join('')}</tbody></table>` : ''}`;
  },
  recurring() {
    const f = { week: 'Ogni settimana', month: 'Ogni mese', year: 'Ogni anno' };
    return head('Pagamenti regolari', `<button class="ib" data-act="add" data-repeat="month" aria-label="Nuovo pagamento regolare">${icon('plus')}</button>`)
      + (S.recurring.length ? `<div class="rows">${S.recurring.map(r => { const c = by('categories', r.catId); return `<button class="row" data-act="recEdit" data-id="${esc(r.id)}">${dot(c)}<span class="grow"><b>${esc(r.note || c?.name)}</b><small>${f[r.freq]} · prossimo ${dDay(occurrence(r, r.n))}</small></span><span class="amt ${r.type}">${r.type === 'in' ? '+' : '−'}${euro(r.cents)}</span></button>`; }).join('')}</div>` : empty('Affitto, abbonamenti, stipendio: aggiungili una volta sola.', 'Si registrano quando apri l\'app, con la data giusta.'));
  },
  settings() {
    const c = cfg();
    return head('Backup e Face ID') + `<h3 class="sec">Backup</h3><div class="rows">
      <button class="row" data-act="exportAll"><span class="ini">${icon('save')}</span><span class="grow"><b>Salva un backup</b><small>${c.backup ? 'Ultimo: ' + dLong(c.backup) : 'Mai fatto'}</small></span></button>
      <label class="row"><span class="ini">${icon('repeat')}</span><span class="grow"><b>Ripristina da un backup</b><small>Sostituisce tutto quello che c'è ora</small></span><input id="restore" type="file" accept=".json,application/json" class="hide"></label></div>
      <p class="note">I dati sono solo su questo dispositivo. Se cancelli l'app o cambi telefono, il backup è l'unico modo per riaverli. Il file non è cifrato: tienilo in un posto sicuro.</p>
      <h3 class="sec">Face ID</h3><div class="rows"><button class="row" data-act="lockSetup"><span class="ini">${icon('face')}</span><span class="grow"><b>${c.cred ? 'Riconfigura Face ID' : 'Attiva Face ID per il saldo'}</b><small>${c.cred ? 'Attivo' : 'Non ancora attivo'}</small></span></button></div>
      <p class="note">Face ID copre il saldo sullo schermo. Movimenti e totali di periodo restano visibili a chi apre l'app.</p>`;
  },
  form() { return formPage(); }
};
const results = l => l.length ? grouped(l, t => t.date, dLong) : empty(q ? 'Nessun risultato.' : 'Ancora nessun movimento.');
function backupHint() {
  const c = cfg(), last = c.backup || c.created;
  return S.tx.length >= 5 && last && last < addDays(today(), -30) ? `<button class="hint" data-act="go" data-p="settings">È da un po' che non salvi un backup. <b>Fallo ora</b></button>` : '';
}
// Sospesi aperti dello stesso tipo che condividono un tag con il movimento in compilazione
const candidates = () => D.dueId || D.part ? [] : openDues().filter(d => d.type === D.type && d.tagIds.some(i => D.tagIds.includes(i)));
function formPage() {
  const cats = S.categories.filter(c => c.type === D.type && (!c.archived || c.id === D.catId));
  const few = D.allCats || cats.length <= 8 ? cats : cats.slice(0, 7);
  const cur = cats.find(c => c.id === D.catId); if (cur && !few.includes(cur)) few[few.length - 1] = cur;
  const due = D.dueId && by('dues', D.dueId), inn = D.type === 'in', cand = candidates();
  if (D.link && !cand.some(d => d.id === D.link)) D.link = undefined;
  const last = S.tx.reduce((a, t) => !a || t.created > a.created ? t : a, null)?.date;
  const days = [[today(), 'oggi'], [addDays(today(), -1), 'ieri']]; if (last && !days.some(x => x[0] === last)) days.push([last, 'ultimo']);
  if (!days.some(x => x[0] === D.date)) days[2] = [D.date, 'scelta'];
  const tags = S.tags.filter(t => !t.archived || D.tagIds.includes(t.id)).filter(t => !D.tagQ || t.name.toLowerCase().includes(D.tagQ.toLowerCase()));
  const chip = (act, k, on, l, more = '') => `<button data-act="${act}" data-v="${esc(k)}" data-id="${esc(k)}" aria-pressed="${on}">${more}${esc(l)}</button>`;
  return `${head(D.id ? 'Modifica' : 'Nuovo movimento', D.id ? '<button class="ib txt" data-act="delTx">Elimina</button>' : '')}${due ? '' : typeTabs(D.type)}<div class="form">
    <div class="amount"><input id="amount" inputmode="decimal" autocomplete="off" placeholder="0" value="${esc(D.amount)}" aria-label="Importo in euro"><span>€</span></div>
    <div class="under">${due ? `<p class="sub">Parte di ${euro(due.total)} · ${esc(dueName(due))}</p>` : D.part || D.link ? '' : `<button class="link" data-act="part">È solo una parte</button>`}<button class="link" data-act="calc">Calcolatrice</button></div>
    ${D.part ? `<div class="part"><label class="field"><span>Totale concordato</span><input id="total" inputmode="decimal" autocomplete="off" placeholder="Per esempio 800" value="${esc(D.total)}"></label><p class="note">Sopra scrivi quanto hai ${inn ? 'ricevuto' : 'pagato'} finora, anche 0. Il resto va tra i sospesi.</p><button class="link" data-act="part">Annulla, è l'importo intero</button></div>` : ''}
    <h3>Categoria</h3><div class="chips">${few.map(c => chip('cat', c.id, D.catId === c.id, c.name, `<span style="--c:${c.color}">${icon(c.icon)}</span>`)).join('')}${few.length < cats.length ? '<button class="new" data-act="allCats">Altre</button>' : '<button class="new" data-act="catEdit" data-form="1">Nuova</button>'}</div>
    <h3>${inn ? 'Fotografo' : 'Tag'}</h3>${S.tags.length > 8 ? `<label class="search">${icon('search')}<input id="tagq" type="search" placeholder="Cerca" value="${esc(D.tagQ || '')}" aria-label="Cerca tag"></label>` : ''}
    <div class="chips">${tags.map(t => chip('tag', t.id, D.tagIds.includes(t.id), t.name)).join('')}<button class="new" data-act="tagNew" data-form="1">Nuovo</button></div>
    ${cand.length ? `<h3>A quale sospeso la colleghi?</h3><div class="rows opts">${cand.map(d => `<button class="row" data-act="link" data-id="${esc(d.id)}" aria-pressed="${D.link === d.id}"><span class="tick">${icon('check')}</span><span class="grow"><b>${esc(dueName(d))}</b><small>${euro(d.total)} in totale, mancano ${euro(left(d))}</small></span></button>`).join('')}<button class="row" data-act="link" data-id="" aria-pressed="${D.link === ''}"><span class="tick">${icon('check')}</span><span class="grow"><b>Nessuno</b><small>È un lavoro nuovo</small></span></button></div>` : ''}
    <h3>Data</h3><div class="chips">${days.map(([d, l]) => chip('date', d, D.date === d, l === 'oggi' ? 'Oggi' : l === 'ieri' ? 'Ieri' : dDay(d))).join('')}<label class="new cal">Altra data<input id="date" type="date" value="${D.date}" aria-label="Scegli data"></label></div>
    ${S.accounts.length > 1 ? `<h3>Conto</h3><button class="link" data-act="formAcc">${esc(by('accounts', D.accountId)?.name)}</button>` : ''}
    <label><h3>Commento</h3><input id="note" class="line" maxlength="300" placeholder="Facoltativo" value="${esc(D.note)}"></label>
    ${D.id || D.part || D.link ? '' : `<h3>Ripeti</h3><div class="chips">${[['', 'Mai'], ['week', 'Ogni settimana'], ['month', 'Ogni mese'], ['year', 'Ogni anno']].map(([k, l]) => chip('repeat', k, D.repeat === k, l)).join('')}</div>`}
    <h3>Foto</h3><div class="photos">${D.photos.map((p, i) => `<button data-act="photo" data-v="${i}"><img src="${esc(p.data)}" alt="Foto ${i + 1}"></button>`).join('')}${D.photos.length < 3 ? `<label aria-label="Aggiungi foto">${icon('camera')}<input id="photo" type="file" accept="image/*" class="hide"></label>` : ''}</div>
    </div><div class="submit"><button class="btn primary" data-act="saveTx">${D.id ? 'Salva' : 'Aggiungi'}</button></div>`;
}
function render(top = false) {
  if (route.p === 'form' && !D) route = { p: 'home' };
  const y = scrollY;
  app.className = 'p-' + route.p;
  app.innerHTML = (PAGES[route.p] || PAGES.home)() + nav();
  scrollTo(0, top ? 0 : y);
}

/* ---------- azioni ---------- */
async function setupLock() {
  if (!await lock.available()) { toast('Face ID non è disponibile in questo browser.'); return false; }
  if (!await sheet(`${title('Proteggi il saldo con Face ID')}<p>L'iPhone ti chiederà di salvare una passkey per questa app: serve solo a riconoscerti qui e non viene inviata a nessuno.</p>${okBtn('Continua')}${cancelBtn}`)) return false;
  try { const cred = await lock.register(); await setCfg({ cred }); return true; }
  catch (e) { console.warn(e); toast('Face ID non attivato. Il saldo resta nascosto.'); return false; }
}
async function unlock() {
  if (shown) return true;
  let ok = false;
  if (!cfg().cred) ok = await setupLock();
  else try { ok = await lock.verify(cfg().cred); if (!ok) toast('Non riconosciuto.'); }
    catch (e) { console.warn(e); toast('Face ID annullato. Il saldo resta nascosto.'); }
  shown = ok; return ok;
}
const nameTaken = (s, n, id, f = () => true) => S[s].some(x => x.id !== id && f(x) && x.name.toLowerCase() === n.toLowerCase());
async function shrink(file) {
  const img = await createImageBitmap(file), k = Math.min(1, 1400 / Math.max(img.width, img.height));
  const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.75);
}
async function removeOrHide(store, x, used, what) {
  if (x.archived) return save([['put', store, { ...x, archived: false }]]);
  if (used) return save([['put', store, { ...x, archived: true }]]);
  return await confirmBox(`Eliminare ${x.name}?`, `${what} non è usato in nessun movimento.`, 'Elimina') && save([['del', store, x.id]]);
}
const hideBtn = (x, used) => `<button class="btn ghost" value="hide" formnovalidate>${x.archived ? 'Mostra di nuovo' : used ? 'Nascondi dalle scelte' : 'Elimina'}</button>`;

const A = {
  back, closeSheet: () => dlg.close(''),
  go(el) { q = ''; sel = new Set(); const { p, id, cat } = el.dataset; if (p === 'tag') per.tag = { kind: 'year', anchor: today() }; if (p !== route.p || id) TOP.includes(p) && TOP.includes(route.p) ? reset({ p }) : go({ p, id, cat }); },
  async reveal() { if (shown) shown = false; else await unlock(); render(); },
  type(el) {
    if (route.p === 'form') { if (D.type !== el.dataset.v) { D.type = el.dataset.v; D.catId = ''; D.allCats = false; } } else tab = el.dataset.v;
    render();
  },
  async chooseAcc() {
    const r = await sheet(`${title('Quale conto?')}${[{ id: 'all', name: 'Totale' }, ...S.accounts].map(a => `<button class="btn opt" value="${esc(a.id)}">${esc(a.name)}</button>`).join('')}${cancelBtn}`);
    if (r) { acc = r.v === 'all' ? '' : r.v; render(); }
  },
  async formAcc() { const r = await sheet(`${title('Conto')}${S.accounts.map(a => `<button class="btn opt" value="${esc(a.id)}">${esc(a.name)}</button>`).join('')}${cancelBtn}`); if (r) { D.accountId = r.v; render(); } },
  async kind(el) {
    const { k, v } = el.dataset, old = per[k];
    if (v === 'custom') { const [f, t] = old.kind === 'all' ? [addMonths(today(), -1), today()] : range(old); per[k] = { kind: 'custom', anchor: today(), from: f, to: t }; if (!await A.pickDate(el)) per[k] = old; }
    else { const [f, t] = range(old); per[k] = { kind: v, anchor: old.kind === 'all' || old.kind === 'custom' || (f <= today() && today() <= t) ? today() : f }; }
    render();
  },
  shift(el) { const { k, v } = el.dataset; per[k] = shift(per[k], +v); pick = null; render(); },
  async pickDate(el) {
    const k = el.dataset.k, p = per[k];
    if (p.kind === 'custom') {
      const r = await sheet(`${title('Scegli il periodo')}${field('Dal', `type="date" name="f" required value="${p.from}"`)}${field('Al', `type="date" name="t" required value="${p.to}"`)}${okBtn('Mostra')}${cancelBtn}`);
      if (!r) return false; const [f, t] = [r.f, r.t].sort(); per[k] = { ...p, from: f, to: t };
    } else { const r = await sheet(`${title('Vai a una data')}${field('Data', `type="date" name="d" required value="${p.anchor}"`)}${okBtn('Vai')}${cancelBtn}`); if (!r) return false; per[k] = { ...p, anchor: r.d }; }
    render(); return true;
  },
  toMonth(el) { per.tag = { kind: 'month', anchor: el.dataset.v + '-01' }; render(); },
  toYear(el) { per.tag = { kind: 'year', anchor: el.dataset.v + '-01-01' }; render(); },
  pickMonth(el) { pick = pick === el.dataset.v ? null : el.dataset.v; render(); },

  add(el) { D = { part: !!el.dataset.due, total: '', type: el.dataset.due ? 'in' : tab, amount: '', accountId: acc || S.accounts[0].id, catId: '', date: today(), tagIds: [], note: '', photos: [], repeat: el.dataset.repeat || '' }; go({ p: 'form' }); },
  async edit(el) {
    const t = by('tx', el.dataset.id); if (!t) return;
    const ph = (await Promise.all(t.photoIds.map(i => db.get('photos', i)))).filter(Boolean);
    D = { ...t, tagIds: [...t.tagIds], amount: plain(t.cents), photos: ph, repeat: '', part: false, total: '' }; go({ p: 'form' });
  },
  link(el) {
    D.link = el.dataset.id; const d = by('dues', D.link);
    if (d) { D.repeat = ''; if (!D.amount.trim()) D.amount = plain(left(d)); if (!D.catId) D.catId = d.catId; if (!D.note.trim()) D.note = d.note; }
    render();
  },
  part() { D.part = !D.part; D.total = ''; D.repeat = ''; render(); },
  cat(el) { D.catId = el.dataset.id; render(); }, allCats() { D.allCats = true; render(); },
  date(el) { D.date = el.dataset.v; render(); }, repeat(el) { D.repeat = el.dataset.v; render(); },
  tag(el) { const i = el.dataset.id; D.tagIds = D.tagIds.includes(i) ? D.tagIds.filter(x => x !== i) : [...D.tagIds, i]; render(); },
  async photo(el) { const i = +el.dataset.v, r = await sheet(`<img class="full" src="${esc(D.photos[i].data)}" alt="Foto ingrandita"><button type="button" class="btn primary" data-act="closeSheet">Chiudi</button><button class="btn ghost" value="del">Togli foto</button>`); if (r) { D.photos.splice(i, 1); render(); } },
  async calc() {
    const keys = ['7', '8', '9', '÷', '4', '5', '6', '×', '1', '2', '3', '−', ',', '0', '⌫', '+'];
    const r = await sheet(`${title('Calcolatrice')}<input name="x" id="cx" class="cx" readonly value="${esc(D.amount.replace(/\./g, ''))}" aria-label="Operazione"><output id="cr"></output><div class="keys">${keys.map(k => `<button type="button" data-act="key" data-v="${k}" ${k === '⌫' ? 'aria-label="Cancella"' : ''}>${k}</button>`).join('')}</div>${okBtn('Usa il risultato')}${cancelBtn}`);
    if (r) { const c = calc(r.x); if (c > 0) { D.amount = plain(c); render(); } else toast('Il risultato deve essere maggiore di zero.'); }
  },
  key(el) { const x = $('#cx'), k = el.dataset.v; x.value = k === '⌫' ? x.value.slice(0, -1) : /[+−×÷]/.test(k) ? x.value.replace(/[+−×÷]$/, '') + (x.value ? k : '') : x.value + k; const c = calc(x.value); $('#cr').textContent = c === null ? '' : '= ' + euro(c); },
  async saveTx() {
    if (D.busy) return;
    const total = D.part ? parseAmount(D.total) : null, cents = D.part && !D.id && !D.amount.trim() ? 0 : parseAmount(D.amount);
    if (D.part && !(total > 0)) return toast('Scrivi il totale concordato.');
    if (!(cents > 0) && !(D.part && !D.id && cents === 0)) return toast('Scrivi un importo maggiore di zero.');
    if (D.part && total <= cents) return toast('Il totale deve essere più alto di quanto già dato.');
    if (!D.catId) return toast('Scegli una categoria.');
    if (candidates().length && D.link === undefined) return toast('Scegli a quale sospeso collegarla, oppure Nessuno.');
    const target = by('dues', D.link || D.dueId);
    if (target) { const max = target.total - paid(target) + (D.dueId ? by('tx', D.id).cents : 0); if (cents > max) return toast(`Per questo sospeso mancano solo ${euro(Math.max(0, max))}.`); }
    const old = D.id && by('tx', D.id), ops = [];
    const base = { type: D.type, cents, accountId: D.accountId, catId: D.catId, tagIds: D.tagIds, note: D.note.trim() };
    const t = { ...base, id: D.id || uid(), date: D.date, photoIds: D.photos.map(p => p.id), created: old ? old.created : Date.now() };
    if (D.repeat) { const s = uid(); t.id = `r_${s}_0`; ops.push(['put', 'recurring', { ...base, id: uid(), series: s, freq: D.repeat, start: D.date, n: 1 }]); }
    if (D.dueId) { t.dueId = D.dueId; const d = by('dues', D.dueId); if (d) ops.push(['put', 'dues', { ...d, tagIds: t.tagIds }]); }
    if (D.link) t.dueId = D.link;
    if (D.part) { const { cents: _, ...b } = base; t.dueId = uid(); ops.push(['put', 'dues', { ...b, id: t.dueId, total, created: Date.now() }]); }
    if (cents) ops.push(['put', 'tx', t], ...D.photos.map(p => ['put', 'photos', p]));
    if (old) ops.push(...old.photoIds.filter(i => !t.photoIds.includes(i)).map(i => ['del', 'photos', i]));
    D.busy = true;
    if (await save(ops)) { if (D.repeat) await runRecurring(); D = null; toast(old ? 'Salvato' : 'Aggiunto'); back(); } else D.busy = false;
  },
  async delTx() { const t = by('tx', D.id); if (await confirmBox('Eliminare il movimento?', `${euro(t.cents)} del ${dLong(t.date)}. Non si può annullare.`, 'Elimina') && await save([['del', 'tx', t.id], ...t.photoIds.map(i => ['del', 'photos', i])])) { D = null; toast('Eliminato'); back(); } },

  pickTx(el) { const i = el.dataset.id; sel.has(i) ? sel.delete(i) : sel.add(i); render(); },
  async assignSave() {
    if (!sel.size) return toast('Tocca almeno un\'entrata.');
    const l = S.tx.filter(t => sel.has(t.id)), n = l.length;
    if (await save([...l.map(t => ['put', 'tx', { ...t, tagIds: [route.id] }]), ...S.dues.filter(d => !d.tagIds.length && l.some(t => t.dueId === d.id)).map(d => ['put', 'dues', { ...d, tagIds: [route.id] }])])) { sel = new Set(); toast(n === 1 ? 'Assegnata 1 entrata' : `Assegnate ${n} entrate`); back(); }
  },
  async duePay(el) {
    const d = by('dues', el.dataset.id), l = left(d), a0 = by('accounts', d.accountId) || S.accounts[0];
    const r = await sheet(`${title('Aggiungi pagamento')}<p>${esc(dueName(d))}: mancano <b>${euro(l)}</b>.</p>${field('Importo', `name="amount" required inputmode="decimal" autocomplete="off" value="${plain(l)}"`)}${field('Data', `type="date" name="date" required value="${today()}"`)}
      ${S.accounts.length > 1 ? `<label class="field"><span>Conto</span><select name="account">${S.accounts.map(a => `<option value="${esc(a.id)}" ${a === a0 ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></label>` : ''}${okBtn('Registra')}${cancelBtn}`);
    if (!r) return; const cents = parseAmount(r.amount);
    if (!(cents > 0)) return toast('Scrivi un importo maggiore di zero.');
    if (cents > l) return toast(`Supera i ${euro(l)} che mancano. Se il totale è cambiato, modificalo prima.`);
    if (await save([['put', 'tx', { id: uid(), type: d.type, cents, accountId: r.account || a0.id, catId: d.catId, tagIds: d.tagIds, note: d.note, date: r.date, photoIds: [], dueId: d.id, created: Date.now() }]])) { toast(cents === l ? 'Saldato' : `Registrato. Mancano ${euro(l - cents)}`); render(); }
  },
  async dueEdit(el) {
    const d = by('dues', el.dataset.id), r = await sheet(`${title('Modifica')}${field('Descrizione', `name="note" maxlength="300" value="${esc(d.note)}" placeholder="${esc(dueName(d))}"`)}${field('Totale concordato', `name="total" required inputmode="decimal" autocomplete="off" value="${plain(d.total)}"`)}${okBtn()}<button class="btn ghost" value="del" formnovalidate>Elimina il sospeso</button>${cancelBtn}`);
    if (!r) return;
    if (r.v === 'del') { if (await confirmBox('Eliminare il sospeso?', 'I pagamenti già registrati restano tra i movimenti.', 'Elimina') && await save([['del', 'dues', d.id], ...S.tx.filter(t => t.dueId === d.id).map(({ dueId, ...t }) => ['put', 'tx', t])])) back(); return; }
    const total = parseAmount(r.total); if (!(total > 0) || total < paid(d)) return toast(`Il totale non può essere meno di ${euro(Math.max(paid(d), 1))}.`);
    await save([['put', 'dues', { ...d, note: r.note.trim(), total }]]); render();
  },

  async tagNew(el) {
    const r = await sheet(`${title('Nuovo tag')}${field('Nome', 'name="name" required maxlength="40" autocomplete="off" placeholder="Per esempio, il fotografo"')}${okBtn('Aggiungi')}${cancelBtn}`), name = r?.name.trim();
    if (!name) return; if (nameTaken('tags', name)) return toast('Esiste già un tag con questo nome.');
    const t = { id: uid(), name }; if (await save([['put', 'tags', t]])) { if (el.dataset.form) D.tagIds.push(t.id); render(); }
  },
  async tagEdit(el) {
    const t = by('tags', el.dataset.id), used = S.tx.some(x => x.tagIds.includes(t.id)) || S.dues.some(x => x.tagIds.includes(t.id)) || S.recurring.some(x => x.tagIds.includes(t.id));
    const r = await sheet(`${title('Modifica tag')}${field('Nome', `name="name" required maxlength="40" value="${esc(t.name)}"`)}${okBtn()}${hideBtn(t, used)}${cancelBtn}`); if (!r) return;
    if (r.v === 'hide') { if (await removeOrHide('tags', t, used, 'Questo tag') && !by('tags', t.id)) return back(); return render(); }
    const name = r.name.trim(); if (!name) return; if (nameTaken('tags', name, t.id)) return toast('Esiste già un tag con questo nome.');
    await save([['put', 'tags', { ...t, name }]]); render();
  },
  async catEdit(el) {
    const c = by('categories', el.dataset.id), type = c?.type || (el.dataset.form ? D.type : tab), used = c && (S.tx.some(x => x.catId === c.id) || S.dues.some(x => x.catId === c.id) || S.recurring.some(x => x.catId === c.id));
    const r = await sheet(`${title(c ? 'Modifica categoria' : 'Nuova categoria')}${field('Nome', `name="name" required maxlength="24" value="${esc(c?.name)}"`)}
      <fieldset class="pick"><legend>Colore</legend>${COLORS.map((x, i) => `<label style="--c:${x}"><input type="radio" name="color" value="${x}" aria-label="Colore ${i + 1}" ${(c?.color || COLORS[0]) === x ? 'checked' : ''}><span></span></label>`).join('')}</fieldset>
      <fieldset class="pick ic"><legend>Icona</legend>${CAT_ICONS.map(x => `<label><input type="radio" name="icon" value="${x}" aria-label="${x}" ${(c?.icon || 'star') === x ? 'checked' : ''}><span>${icon(x)}</span></label>`).join('')}</fieldset>${okBtn()}${c && !c.id.startsWith('conguaglio-') ? hideBtn(c, used) : ''}${cancelBtn}`);
    if (!r) return; if (r.v === 'hide') { await removeOrHide('categories', c, used, 'Questa categoria'); return render(); }
    const name = r.name.trim(); if (!name) return; if (nameTaken('categories', name, c?.id, x => x.type === type)) return toast('Esiste già una categoria con questo nome.');
    const n = { ...(c || { id: uid(), type, order: Date.now() }), name, color: r.color || COLORS[0], icon: r.icon || 'star' };
    if (await save([['put', 'categories', n]])) { if (el.dataset.form) { D.catId = n.id; D.allCats = true; } render(); }
  },
  async accEdit(el) {
    const a = by('accounts', el.dataset.id), can = a && S.accounts.length > 1 && !S.tx.some(t => t.accountId === a.id) && !S.recurring.some(t => t.accountId === a.id);
    const r = await sheet(`${title(a ? 'Modifica conto' : 'Nuovo conto')}${field('Nome', `name="name" required maxlength="30" value="${esc(a?.name)}"`)}${field('Saldo iniziale (prima del primo movimento)', `name="init" inputmode="text" autocomplete="off" value="${a ? plain(a.initial) : '0'}"`)}${okBtn()}${can ? '<button class="btn ghost" value="del" formnovalidate>Elimina conto</button>' : ''}${cancelBtn}`);
    if (!r) return;
    if (r.v === 'del') { if (await confirmBox(`Eliminare ${a.name}?`, 'Il conto non ha movimenti.', 'Elimina')) { await save([['del', 'accounts', a.id]]); render(); } return; }
    const name = r.name.trim(), initial = parseAmount(r.init || '0'); if (!name) return; if (initial === null) return toast('Il saldo iniziale non è un numero valido.');
    if (nameTaken('accounts', name, a?.id)) return toast('Esiste già un conto con questo nome.');
    await save([['put', 'accounts', { ...(a || { id: uid() }), name, initial }]]); render();
  },
  async adjust(el) {
    const a = by('accounts', el.dataset.id); if (!await unlock()) return render(); render();
    const b = balance(a.id), r = await sheet(`${title('Conguaglio: ' + a.name)}<p>Secondo l'app hai <b>${euro(b)}</b>.</p>${field('Quanto hai davvero?', 'name="real" required inputmode="decimal" autocomplete="off" placeholder="0"')}${okBtn('Continua')}${cancelBtn}`);
    if (!r) return; const real = parseAmount(r.real); if (real === null) return toast('L\'importo non è un numero valido.');
    const diff = real - b; if (!diff) return toast('I conti tornano: non serve nessun conguaglio.');
    const type = diff > 0 ? 'in' : 'out';
    if (!await confirmBox('Registro il conguaglio?', `${diff > 0 ? 'Entrata' : 'Spesa'} di ${euro(Math.abs(diff))} con la data di oggi. Il saldo diventa ${euro(real)}.`, 'Registra', false)) return;
    if (await save([['put', 'tx', { id: uid(), type, cents: Math.abs(diff), accountId: a.id, catId: 'conguaglio-' + type, date: today(), tagIds: [], note: '', photoIds: [], created: Date.now() }]])) { toast('Conguaglio registrato'); render(); }
  },
  async recEdit(el) {
    const r0 = by('recurring', el.dataset.id), next = occurrence(r0, r0.n);
    const r = await sheet(`${title(r0.note || by('categories', r0.catId)?.name || 'Pagamento')}${field('Importo', `name="amount" required inputmode="decimal" value="${plain(r0.cents)}"`)}${field('Prossima data', `type="date" name="next" required value="${next}"`)}<label class="field"><span>Ripeti</span><select name="freq">${[['week', 'Ogni settimana'], ['month', 'Ogni mese'], ['year', 'Ogni anno']].map(([k, l]) => `<option value="${k}" ${r0.freq === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>${okBtn()}<button class="btn ghost" value="del" formnovalidate>Interrompi</button>${cancelBtn}`);
    if (!r) return;
    if (r.v === 'del') { if (await confirmBox('Interrompere il pagamento?', 'I movimenti già registrati restano.', 'Interrompi')) await save([['del', 'recurring', r0.id]]); return render(); }
    const cents = parseAmount(r.amount); if (!(cents > 0)) return toast('Scrivi un importo maggiore di zero.');
    const n = { ...r0, cents }; if (r.next !== next || r.freq !== r0.freq) Object.assign(n, { series: uid(), start: r.next, freq: r.freq, n: 0 });
    if (await save([['put', 'recurring', n]])) { await runRecurring(); render(); }
  },

  async lockSetup() { if (await setupLock()) { shown = true; toast('Face ID attivo'); } render(); },
  async exportAll() {
    const out = { app: 'conti-miei', version: 1, date: today() };
    for (const s of db.STORES) if (s !== 'meta') out[s] = await db.all(s);
    const f = new File([JSON.stringify(out)], `conti-miei-${today()}.json`, { type: 'application/json' });
    try {
      if (navigator.canShare?.({ files: [f] })) await navigator.share({ files: [f] });
      else { const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
    } catch (e) { if (e.name !== 'AbortError') toast('Non sono riuscito a creare il backup.'); return; }
    await setCfg({ backup: today() }); render();
  }
};

/* ---------- ripristino: accetta solo dati ben formati ---------- */
function clean(j) {
  const need = (ok, w) => { if (!ok) throw new Error(w); }, str = (x, n = 300) => typeof x === 'string' && x.length <= n, int = Number.isSafeInteger;
  const dt = x => str(x, 10) && /^\d{4}-\d{2}-\d{2}$/.test(x) && !isNaN(day(x)), ids = a => Array.isArray(a) && a.every(i => str(i, 80));
  need(j?.app === 'conti-miei' && j.version === 1, 'formato');
  for (const s of db.STORES) if (s !== 'meta') { need(Array.isArray(j[s]), s); need(j[s].every(x => str(x?.id, 80) && x.id), s); }
  const has = (s) => { const m = new Set(j[s].map(x => x.id)); return i => m.has(i); }, A1 = has('accounts'), C1 = has('categories');
  need(j.accounts.length && j.accounts.every(a => str(a.name) && int(a.initial)), 'conti');
  need(j.categories.every(c => str(c.name) && ['in', 'out'].includes(c.type) && str(c.icon) && /^#[0-9a-f]{6}$/i.test(c.color)), 'categorie');
  need(j.tags.every(t => str(t.name)), 'tag'); need(j.photos.every(p => /^data:image\/(jpeg|png|webp);base64,/.test(p.data)), 'foto');
  const mov = t => ['in', 'out'].includes(t.type) && int(t.cents) && t.cents > 0 && A1(t.accountId) && C1(t.catId) && ids(t.tagIds) && str(t.note);
  need(j.tx.every(t => mov(t) && dt(t.date) && ids(t.photoIds) && Number.isFinite(t.created)), 'movimenti');
  need(j.tx.every(t => t.dueId === undefined || str(t.dueId, 80)), 'collegamenti');
  need(j.dues.every(d => ['in', 'out'].includes(d.type) && int(d.total) && d.total > 0 && C1(d.catId) && ids(d.tagIds) && str(d.note) && str(d.accountId) && Number.isFinite(d.created)), 'sospesi');
  need(j.recurring.every(r => mov(r) && dt(r.start) && ['week', 'month', 'year'].includes(r.freq) && int(r.n) && r.n >= 0 && str(r.series)), 'regolari');
  return j;
}
async function restore(file) {
  let j; try { j = clean(JSON.parse(await file.text())); } catch (e) { console.warn(e); return toast('Questo file non è un backup valido. Non ho cambiato nulla.'); }
  if (!await confirmBox('Ripristinare il backup?', `Contiene ${j.tx.length} movimenti. ${S.tx.length ? `Sostituisce i ${S.tx.length} movimenti che hai ora: non si può annullare.` : 'Ora non hai movimenti salvati.'}`, 'Sostituisci')) return;
  const ops = []; for (const s of db.STORES) if (s !== 'meta') ops.push(['clear', s], ...j[s].map(x => ['put', s, x]));
  for (const o of SEED()) if (o[1] === 'categories' && o[2].id.startsWith('conguaglio-') && !j.categories.some(c => c.id === o[2].id)) ops.push(o);
  if (await save(ops)) { acc = ''; await runRecurring(); toast('Backup ripristinato'); reset({ p: 'home' }); }
}

/* ---------- eventi ---------- */
document.addEventListener('click', e => {
  if (e.target === dlg) { const r = dlg.getBoundingClientRect(); if (e.clientY && (e.clientY < r.top || e.clientX < r.left || e.clientX > r.right)) dlg.close(''); return; }
  const el = e.target.closest('[data-act]'); if (el) A[el.dataset.act]?.(el);
});
document.addEventListener('contextmenu', e => { if (e.target.closest('.saldo')) e.preventDefault(); });
document.addEventListener('input', e => {
  const { id, value } = e.target;
  if (id === 'amount') D.amount = value; else if (id === 'total') D.total = value; else if (id === 'note') D.note = value;
  else if (id === 'q' || id === 'tagq') { const at = e.target.selectionStart; id === 'q' ? q = value : D.tagQ = value; render(); const n = $('#' + id); n.focus(); n.setSelectionRange(at, at); }
});
document.addEventListener('change', async e => {
  const { id, files, value } = e.target;
  if (id === 'date' && value) { D.date = value; render(); }
  if (id === 'photo' && files[0]) { try { D.photos.push({ id: uid(), data: await shrink(files[0]) }); render(); } catch { toast('Non riesco a leggere questa foto.'); } }
  if (id === 'restore' && files[0]) { await restore(files[0]); e.target.value = ''; }
});
// Uscendo dall'app il saldo si richiude da solo; rientrando si controllano le scadenze
document.addEventListener('visibilitychange', async () => {
  if (document.hidden) { shown = false; if (route.p !== 'form' && !dlg.open) render(); }
  else if (S.recurring?.length) { await runRecurring(); if (route.p !== 'form' && !dlg.open) render(); }
});

try {
  await db.open();
  if (!(await db.get('meta', 'settings'))) await db.write(SEED());
  await load(); history.replaceState(route, ''); await runRecurring(); render(true);
  navigator.storage?.persist?.().catch(() => {});
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(console.warn);
} catch (e) { console.error(e); app.innerHTML = empty('Non riesco ad aprire l\'archivio.', 'Chiudi e riapri l\'app. Se usi la navigazione privata, disattivala.'); }
