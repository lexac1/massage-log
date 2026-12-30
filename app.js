// Entries live in a private GitHub repo. This device keeps `base` (the last copy read from
// GitHub) plus `pending` (changes not sent yet); what you see is always base + pending.
const REPO = 'lexac1/massage-log-data';
const API = `https://api.github.com/repos/${REPO}/contents/entries.json`;
const KEY_PAGE = 'https://github.com/settings/personal-access-tokens/new?' + new URLSearchParams({
  name: 'Massage log', description: 'Lets the massage log page save entries', target_name: 'lexac1', expires_in: 'none', contents: 'write' });
const GOAL = 500;
const $ = id => document.getElementById(id);

const load = (k, fallback) => { try { return JSON.parse(localStorage.getItem('massage-log:' + k)) ?? fallback; } catch { return fallback; } };
const store = (k, v) => { try { localStorage.setItem('massage-log:' + k, JSON.stringify(v)); return true; } catch { return false; } };

const iso = d => [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
const today = () => iso(new Date());
const fmt = (s, o) => new Date(s + 'T12:00').toLocaleDateString('en-US', o);
const long = s => fmt(s, { weekday: 'short', month: 'short', day: 'numeric' });
const num = n => n.toLocaleString('en-US');
const hrs = rows => rows.reduce((s, x) => s + x.m, 0) / 60;

const valid = x => x && typeof x.id === 'string' && /^[\w-]{1,64}$/.test(x.id) && /^\d{4}-\d\d-\d\d$/.test(x.d) && (x.m === 60 || x.m === 90);
const apply = (rows, ops) => {
  const map = new Map(rows.map(x => [x.id, x]));
  for (const o of ops) o.row ? map.set(o.id, o.row) : map.delete(o.id);
  return [...map.values()].sort((a, b) => a.d < b.d ? -1 : a.d > b.d ? 1 : 0);
};

let base = load('base', []).filter(valid), key = load('key', '');
let pending = load('pending', []).filter(o => o && /^[\w-]{1,64}$/.test(o.id) && (!o.row || valid(o.row)));
let rows = apply(base, pending), picked = false, last = null, edit = null, len = 60;
let day = today(), month = day.slice(0, 7), view = 'cal'; // what the history screen is showing
let syncing = false, again = false, problem = '', timer;

// ---------- saving ----------
const change = op => {
  pending = [...pending, op];
  const kept = store('pending', pending);
  rows = apply(base, pending);
  draw(); sync();
  return kept;
};

const call = async (method, body) => {
  const r = await fetch(API, { method, cache: 'no-store', body: body && JSON.stringify(body),
    headers: { Authorization: 'Bearer ' + key, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' } });
  if (r.ok) return r.json();
  throw Object.assign(new Error('GitHub ' + r.status), { status: r.status });
};
const read = async () => {
  const f = await call('GET');
  const list = JSON.parse(atob(f.content.replace(/\s/g, '')));
  if (!Array.isArray(list) || !list.every(valid)) throw new Error('unreadable');
  return { sha: f.sha, list };
};
const encode = list => btoa('[\n' + list.map(x => JSON.stringify({ id: x.id, d: x.d, m: x.m })).join(',\n') + '\n]\n');

const explain = e =>
  e.status === 401 ? 'This key isn\'t accepted. Check that all of it was pasted.' :
  e.status === 403 || e.status === 404 ? 'This key can\'t save to massage-log-data. Check its repository access and that Contents is Read and write.' :
  e.message === 'unreadable' ? 'The saved file has something unexpected in it, so nothing was changed.' :
  e.status ? `GitHub had a problem (${e.status}). It will try again.` : 'offline';

async function sync() {
  if (!key) return status();
  if (syncing) { again = true; return; }
  syncing = true; status();
  try {
    for (let attempt = 0; ; attempt++) {
      const { sha, list } = await read();
      const sent = pending.length, next = apply(list, pending);
      if (sent) {
        try { await call('PUT', { message: 'Update log', content: encode(next), sha }); }
        catch (e) { // another device saved first: read again and reapply
          if ((e.status === 409 || e.status === 422) && attempt < 4) { await new Promise(r => setTimeout(r, 300 * (attempt + 1))); continue; }
          throw e;
        }
      }
      base = next; pending = pending.slice(sent);
      store('base', base); store('pending', pending);
      break;
    }
    problem = '';
  } catch (e) { problem = explain(e); }
  syncing = false; rows = apply(base, pending); draw();
  if (again) { again = false; if (!problem) return sync(); }
  clearTimeout(timer);
  if (key && pending.length && (problem === 'offline' || problem.endsWith('try again.'))) timer = setTimeout(sync, 30000);
}

// ---------- drawing ----------
function status() {
  const s = $('status'), n = pending.length, off = problem === 'offline';
  s.textContent = !key ? 'Set up sync' : syncing ? 'Saving…' : off ? 'Offline' : problem ? 'Sync problem' : 'Synced';
  s.className = 'text' + (problem && !off && !syncing ? ' bad' : '');
  $('state').textContent = !key ? 'Paste the access key once on each phone or computer. Until then, entries stay on this device only.'
    : syncing ? 'Talking to GitHub…'
    : off ? `No connection. ${n ? n + (n === 1 ? ' change is' : ' changes are') + ' saved here and will be sent later.' : 'Nothing is waiting to be sent.'}`
    : problem || 'Everything is saved online, with a full copy on this device.';
  $('setup').hidden = !!key; $('linked').hidden = !key; $('now').disabled = syncing;
}
function eta() {
  const go = GOAL - hrs(rows); if (go <= 0) return 'Done';
  if (!rows.length) return '–';
  const age = Math.round((new Date(today() + 'T12:00') - new Date(rows[0].d + 'T12:00')) / 864e5) + 1;
  if (age < 7) return '–';
  const span = Math.min(28, age), from = new Date(); from.setDate(from.getDate() - span);
  const pace = hrs(rows.filter(x => x.d > iso(from))); if (!pace) return '–';
  const end = new Date(); end.setDate(end.getDate() + Math.ceil(go / pace * span));
  return end.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
}
function draw() {
  const n = hrs(rows);
  $('count').textContent = num(n); $('left').textContent = num(Math.max(0, GOAL - n)) + ' h';
  $('num').textContent = num(rows.length); $('eta').textContent = eta();
  $('fill').style.strokeDasharray = Math.min(n, GOAL) + ' 1000'; $('fill').style.opacity = n ? 1 : 0;
  $('gauge').setAttribute('aria-valuenow', Math.min(n, GOAL));
  $('recent').textContent = total(rows.filter(x => x.d.startsWith(today().slice(0, 7)))) + ' this month';
  const months = {};
  for (let i = rows.length - 1; i >= 0; i--) { const x = rows[i]; ((months[x.d.slice(0, 7)] ??= {})[x.d] ??= []).unshift(x); }
  // Every value put in markup below passed valid(), so ids, dates and lengths are safe.
  $('all').innerHTML = Object.entries(months).map(([k, days]) => `<section><h3>${monthName(k)}<span>${total(Object.values(days).flat())}</span></h3>` +
    Object.entries(days).map(([d, xs]) => `<div class="row"><span>${long(d)}</span>${chips(xs)}</div>`).join('') + '</section>').join('') || '<p class="soft">Your massages will show here by date.</p>';
  calendar(months[month] ?? {});
  status();
}
const total = list => { const n = hrs(list); return num(n) + (n === 1 ? ' hour' : ' hours'); };
const monthName = k => fmt(k + '-01', { month: 'long', year: 'numeric' });
const chips = xs => `<div class="chips">${xs.map(x => `<button data-id="${x.id}" class="${x.id === last ? 'n' : ''}" aria-label="Edit ${x.m} minutes, ${long(x.d)}">${x.m}</button>`).join('')}</div>`;

// One month as a grid, with the chosen day's entries and add buttons under it.
function calendar(days) {
  const now = today(), [y, m] = month.split('-').map(Number), list = Object.values(days).flat();
  $('mname').textContent = monthName(month); $('mtotal').textContent = `${total(list)}, ${list.length} massage${list.length === 1 ? '' : 's'}`;
  $('next').disabled = month >= now.slice(0, 7);
  $('grid').innerHTML = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map(d => `<span>${d}</span>`).join('') + '<i></i>'.repeat(new Date(y, m - 1, 1).getDay()) +
    Array.from({ length: new Date(y, m, 0).getDate() }, (_, i) => {
      const d = `${month}-${String(i + 1).padStart(2, '0')}`, xs = days[d];
      return `<button data-d="${d}" class="${xs ? 'has' : ''}${d === now ? ' today' : ''}" aria-pressed="${d === day}" aria-label="${long(d)}${xs ? ', ' + total(xs) : ''}"${d > now ? ' disabled' : ''}>${i + 1}<small>${xs ? num(hrs(xs)) + 'h' : ''}</small></button>`;
    }).join('');
  const xs = days[day] ?? [];
  $('day').innerHTML = `<div class="top"><h3>${long(day)}</h3><span class="soft">${xs.length ? total(xs) : 'Nothing logged'}</span></div>${xs.length ? chips(xs) : ''}<div class="pair"><button data-add="60">Add 60 min</button><button data-add="90">Add 90 min</button></div>`;
}
const go = step => { // move the calendar by whole months and choose a day worth showing
  const [y, m] = month.split('-').map(Number); month = iso(new Date(y, m - 1 + step, 1)).slice(0, 7);
  day = month === today().slice(0, 7) ? today() : rows.filter(x => x.d.startsWith(month)).at(-1)?.d ?? month + '-01'; draw();
};
const show = v => { view = v; for (const b of $('tabs').children) b.setAttribute('aria-pressed', b.dataset.v === v); $('cal').hidden = v !== 'cal'; $('all').hidden = v !== 'all'; };
const route = () => document.body.classList.toggle('past', location.hash === '#history');
const say = (t, undo) => { $('note').textContent = t; $('undo').hidden = !undo; };
const reset = () => { picked = false; $('when').value = $('when').max = today(); };

// ---------- controls ----------
const add = (m, on) => {
  const d = on ?? (picked && $('when').value ? $('when').value : today());
  if (d > today()) return say('Pick today or an earlier date.');
  last = crypto.randomUUID();
  const kept = change({ id: last, row: { id: last, d, m } });
  say(kept || key ? `Added ${m} min, ${long(d)}` : 'This browser is blocking storage, so this entry won\'t last.', true); reset();
};
const pick = m => { len = m; $('e60').setAttribute('aria-pressed', m === 60); $('e90').setAttribute('aria-pressed', m === 90); };
$('when').oninput = () => picked = true;
$('b60').onclick = () => add(60); $('b90').onclick = () => add(90);
$('undo').onclick = () => { const id = last; last = null; change({ id }); say('Removed.'); };
$('open').onclick = () => { day = today(); month = day.slice(0, 7); draw(); location.hash = 'history'; };
$('back').onclick = () => { location.hash = ''; };
addEventListener('hashchange', route);
$('tabs').onclick = e => { if (e.target.dataset.v) show(e.target.dataset.v); };
$('prev').onclick = () => go(-1); $('next').onclick = () => go(1);
$('grid').onclick = e => { const b = e.target.closest('[data-d]'); if (b) { day = b.dataset.d; draw(); } };
$('history').onclick = e => {
  const m = e.target.dataset.add; if (m) return add(+m, day);
  const b = e.target.closest('[data-id]'); if (!b) return;
  edit = rows.find(x => x.id === b.dataset.id); $('ed').max = today(); $('ed').value = edit.d; pick(edit.m); $('dlg').showModal();
};
$('e60').onclick = () => pick(60); $('e90').onclick = () => pick(90); $('cancel').onclick = () => $('dlg').close();
$('save').onclick = () => {
  const d = $('ed').value; if (!d || d > today()) return $('ed').focus();
  change({ id: edit.id, row: { id: edit.id, d, m: len } }); say(`Changed to ${len} min, ${long(d)}`); $('dlg').close();
};
$('del').onclick = () => { change({ id: edit.id }); say('Deleted.'); $('dlg').close(); };

const themes = () => { for (const b of $('themes').children) b.setAttribute('aria-pressed', b.dataset.t === theme); };
$('themes').onclick = e => {
  const t = e.target.dataset.t; if (!t) return;
  theme = document.documentElement.dataset.theme = t; try { localStorage.setItem('massage-log:theme', t); } catch {} themes();
};
$('keylink').href = KEY_PAGE;
$('status').onclick = () => { $('keyerr').textContent = ''; $('set').showModal(); };
$('close').onclick = () => $('set').close();
$('connect').onclick = async () => {
  const k = $('key').value.trim(); if (!k) return $('key').focus();
  $('connect').disabled = true; $('connect').textContent = 'Connecting…'; $('keyerr').textContent = ''; key = k;
  await sync();
  $('connect').disabled = false; $('connect').textContent = 'Connect';
  if (problem) { $('keyerr').textContent = problem === 'offline' ? 'Couldn\'t reach GitHub. Try again when you\'re online.' : problem; key = ''; problem = ''; status(); return; }
  $('key').value = '';
  if (!store('key', key)) $('keyerr').textContent = 'Connected, but this browser won\'t remember the key.';
};
$('copy').onclick = async () => {
  const name = `massage-log-${today()}.csv`, text = 'date,minutes\n' + rows.map(x => x.d + ',' + x.m).join('\n') + '\n';
  const file = new File([text], name, { type: 'text/csv' });
  // A phone gets its share sheet (Save to Files); a computer gets a normal download.
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) return navigator.share({ files: [file] }).catch(() => {});
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: name });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
};
$('now').onclick = () => sync();
$('forget').onclick = () => {
  if (pending.length) { $('keyerr').textContent = 'Some changes haven\'t been sent yet. Sync first.'; return; }
  key = ''; problem = ''; try { localStorage.removeItem('massage-log:key'); } catch {} status();
};

$('ticks').setAttribute('d', Array.from({ length: 11 }, (_, i) => {
  const a = Math.PI * (1 - i / 10), p = r => (150 + r * Math.cos(a)).toFixed(1) + ' ' + (150 - r * Math.sin(a)).toFixed(1);
  return `M${p(108)}L${p(i % 5 ? 103 : 98)}`;
}).join(''));
// ---------- updates ----------
// A home-screen app is often resumed from memory without reloading. GitHub Pages stamps every file
// with the deploy time, so a newer stamp than the one this page loaded with means a new version.
const loaded = Date.parse(document.lastModified);
async function update() {
  if (document.querySelector('dialog[open]') || picked || syncing) return; // never interrupt; the next check gets it
  try {
    const r = await fetch('./?check=' + Date.now(), { method: 'HEAD', cache: 'no-store' });
    const newest = Date.parse(r.headers.get('last-modified'));
    if (!r.ok || !(newest > loaded)) return;
    // If the reload still brings the old copy, wait five minutes before trying again.
    if (Date.now() - load('reloaded', 0) < 300000 || !store('reloaded', Date.now())) return;
    if (document.querySelector('dialog[open]') || picked || syncing) return;
    location.reload();
  } catch {} // offline: keep the version we have
}
setInterval(() => { if (!document.hidden) update(); }, 3600000);
document.addEventListener('visibilitychange', () => { if (document.hidden) return; if (!picked) reset(); sync().then(update); });
addEventListener('online', () => sync());
reset(); themes(); show(view); route(); draw(); sync();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
