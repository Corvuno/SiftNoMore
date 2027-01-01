// Small things every part of the window uses: escaping, formats, icons, menus, questions, messages.
'use strict';

const T = window.__TAURI__;
const invoke = (cmd, args) => T.core.invoke(cmd, args);

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
// Names, folders and origins come from the disk and are not trusted: always escape them.
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const nf = new Intl.NumberFormat('en');
const many = (n, word, plural) => `${nf.format(n)} ${n === 1 ? word : plural || word + 's'}`;

function size(n) {
  if (n < 1024) return n + ' B';
  const u = ['KB', 'MB', 'GB', 'TB'];
  let i = -1;
  do { n /= 1024; i++; } while (n >= 1024 && i < u.length - 1);
  return (n >= 100 ? n.toFixed(0) : n.toFixed(1)) + ' ' + u[i];
}
function ago(secs) {
  if (!secs) return 'never';
  const d = Date.now() / 1000 - secs;
  if (d < 60) return 'just now';
  if (d < 3600) return Math.floor(d / 60) + ' min ago';
  if (d < 86400) return Math.floor(d / 3600) + ' h ago';
  const days = Math.floor(d / 86400);
  if (days < 31) return days === 1 ? 'yesterday' : days + ' days ago';
  const months = Math.floor(days / 30.4);
  if (months < 12) return months <= 1 ? '1 month ago' : months + ' months ago';
  const y = Math.floor(months / 12);
  return y === 1 ? '1 year ago' : y + ' years ago';
}
const dayFmt = new Intl.DateTimeFormat('sv-SE');
const day = (secs) => (secs ? dayFmt.format(secs * 1000) : 'unknown');
const fullDate = (secs) => (secs ? new Date(secs * 1000).toLocaleString() : '');
const baseName = (p) => p.split(/[\\/]/).pop();
const dirName = (p) => p.slice(0, Math.max(p.lastIndexOf('\\'), p.lastIndexOf('/')));

const KIND_LABEL = { installer: 'Installers', archive: 'Archives', document: 'Documents', disk: 'Disk images', image: 'Pictures', video: 'Video', audio: 'Audio', torrent: 'Torrents', other: 'Other' };
const KIND_ONE = { installer: 'installer', archive: 'archive', document: 'document', disk: 'disk image', image: 'picture', video: 'video', audio: 'audio', torrent: 'torrent', other: 'other' };
// Copies are duplicates: the same bytes, whatever the name. The other kinds are variants.
const GROUP = {
  copies: { chip: 'Same file', how: 'The same file, every byte', tip: 'Byte for byte the same, whatever the names' },
  versions: { chip: 'Other versions', how: 'Other version', tip: 'Different versions of one program or file' },
  sameName: { chip: 'Same name', how: 'Same name, other content', tip: 'The same name (copy marks aside), but the content differs' },
  similarName: { chip: 'Similar names', how: 'Names that are alike', tip: 'Another format, build or wording of one thing, or names that are nearly the same' },
};
const WHY_GROUP = { sameName: 'same name', version: 'other version', build: 'other build', format: 'other format', wording: 'other wording', alike: 'alike names', size: 'similar size', site: 'same site' };
const LOOSENESS = ['Tightest', 'Tight', 'Normal', 'Loose', 'Loosest'];
const REASON = {
  superseded: { chip: 'Newer here', head: 'A newer version is here', text: (s) => `${s.newer} is here` },
  installed: { chip: 'Installed', head: 'The program is installed', text: (s) => `${s.program} installed` },
  unpacked: { chip: 'Unpacked', head: 'Already unpacked', text: (s) => `unpacked in ${baseName(s.folder.replace(/[\\/]+$/, '')) || s.folder}` },
  oldArchive: { chip: 'Old archive', head: 'Old archive', text: (s) => `archive, ${s.months} months` },
  untouched: { chip: 'Not used', head: 'Not used for a long time', text: (s) => `unused ${s.months} months` },
};
const REASONS = Object.keys(REASON);
// The strongest reason first.
const byStrength = (signals) => [...signals].sort((a, b) => REASONS.indexOf(a.type) - REASONS.indexOf(b.type));

const ICON = {
  tick: '<path d="M3 8.5 6.5 12 13 4.5"/>', cross: '<path d="m4 4 8 8M12 4l-8 8"/>', down: '<path d="m4 6 4 4 4-4"/>', up: '<path d="m4 10 4-4 4 4"/>', left: '<path d="m10 3-5 5 5 5"/>', right: '<path d="m6 3 5 5-5 5"/>',
  dots: '<circle cx="3.5" cy="8" r=".8"/><circle cx="8" cy="8" r=".8"/><circle cx="12.5" cy="8" r=".8"/>',
  lock: '<rect x="3.5" y="7" width="9" height="6.5"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2"/>',
  undo: '<path d="M6 3.5 3 6.5l3 3"/><path d="M3 6.5h6a3.5 3.5 0 0 1 0 7H6"/>', panel: '<rect x="2" y="3" width="12" height="10"/><path d="M6 3v10"/>',
  theme: '<circle cx="8" cy="8" r="5.5"/><path d="M8 2.5v11a5.5 5.5 0 0 0 0-11z" fill="currentColor"/>',
  grip: '<path d="M3 5h10M3 8h10M3 11h10"/>', compare: '<rect x="2" y="3.5" width="5" height="9"/><rect x="9" y="3.5" width="5" height="9"/>',
  open: '<path d="M9.5 2.5h4v4M13.5 2.5 8.5 7.5M12 9.5v4H2.5V4h4"/>', folder: '<path d="M2 12.5v-9h4l1.5 2H14v7z"/>', off: '<circle cx="8" cy="8" r="5.5" stroke-dasharray="2.4 2.2"/>',
  plus: '<path d="M8 3v10M3 8h10"/>', warn: '<path d="M8 2.5 14 13H2z"/><path d="M8 6.5v3M8 11.2v.1"/>',
  one: '<path d="M2.5 4.5h11M2.5 7h11M2.5 9.5h11M2.5 12h11"/>', mid: '<path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h11"/>', big: '<path d="M2.5 4h11M2.5 6.5h6M2.5 10.5h11M2.5 13h6"/>',
  file: '<path d="M4 1.5h5.5L13 5v9.5H4z"/><path d="M9.5 1.5V5H13"/>',
};
const icon = (n) => `<svg class="i" viewBox="0 0 16 16" aria-hidden="true">${ICON[n]}</svg>`;

const ring = (pct) => {
  const c = 2 * Math.PI * 7;
  const arc = pct == null ? c * 0.3 : (c * pct) / 100;
  return `<svg class="ring ${pct == null ? 'spin' : ''}" viewBox="0 0 18 18" aria-hidden="true"><circle class="track" cx="9" cy="9" r="7"/><circle class="arc" cx="9" cy="9" r="7" stroke-dasharray="${arc.toFixed(1)} ${c.toFixed(1)}"/></svg>`;
};

// ---------- Messages ----------

let toastTimer = null;
let toastUndoes = false; // the message on screen offers to undo what it says
// An offer to undo goes away once something else changed: it would undo the wrong thing.
function dropUndo() {
  if (toastUndoes) $('#toast').hidden = true;
  toastUndoes = false;
}
function toast(words, action) {
  toastUndoes = !!action;
  const t = $('#toast');
  t.innerHTML = `<span>${esc(words)}</span>` + (action ? `<button>${esc(action.label)}</button>` : '');
  t.hidden = false;
  if (action) $('button', t).onclick = () => { t.hidden = true; action.run(); };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), action ? 9000 : 4500);
}
function fail(e) {
  toast(typeof e === 'string' ? e : (e && e.message) || 'Something went wrong.');
}

// ---------- Menus ----------

let menuFrom = null;
function closeMenu(focusBack) {
  const m = $('#menu');
  if (m.hidden) return;
  m.hidden = true;
  m.innerHTML = '';
  if (menuFrom) {
    menuFrom.setAttribute('aria-expanded', 'false');
    if (focusBack && menuFrom.isConnected) menuFrom.focus({ preventScroll: true });
  }
  menuFrom = null;
}
// A panel at a button (or at a point). `fill(menu)` puts its contents in; `place` is called again
// when they change size.
function popup(from, fill) {
  const m = $('#menu');
  if (menuFrom && menuFrom === from && !m.hidden) { closeMenu(); return null; }
  closeMenu();
  menuFrom = from.getBoundingClientRect ? from : null;
  if (menuFrom) menuFrom.setAttribute('aria-expanded', 'true');
  m.onclick = null;
  fill(m);
  m.hidden = false;
  const r = menuFrom ? from.getBoundingClientRect() : { left: from.x, right: from.x, top: from.y, bottom: from.y };
  const w = m.offsetWidth, h = m.offsetHeight;
  m.style.left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8)) + 'px';
  m.style.top = (r.bottom + 4 + h < window.innerHeight - 8 ? r.bottom + 4 : Math.max(8, r.top - 4 - h)) + 'px';
  const first = $('input, button:not(:disabled)', m);
  if (first) first.focus({ preventScroll: true });
  return m;
}
// Rows: [label, run, {on, danger, note, disabled}], a string for a heading, null for a line.
function menu(from, rows) {
  popup(from, (m) => {
    m.innerHTML = rows.map((r, k) => (r === null ? '<hr>' : typeof r === 'string' ? `<h4>${esc(r)}</h4>`
      : `<button data-i="${k}" class="${r[2]?.on ? 'on' : ''}${r[2]?.danger ? ' danger' : ''}" ${r[2]?.disabled ? 'disabled' : ''}><span>${esc(r[0])}</span>${r[2]?.note ? `<em>${esc(r[2].note)}</em>` : r[2]?.on ? icon('tick') : ''}</button>`)).join('');
    m.onclick = (e) => {
      const b = e.target.closest('button[data-i]');
      if (b) { closeMenu(true); rows[b.dataset.i][1](); }
    };
  });
}

// ---------- Questions ----------

function dialog(html) {
  closeMenu();
  const d = $('#ask');
  d.onclose = null;
  d.innerHTML = html;
  if (!d.open) d.showModal();
  return d;
}
// A question asked once. Resolves true when confirmed.
function askOnce(title, text, okLabel, danger = true) {
  return new Promise((resolve) => {
    const d = dialog(`<h2>${esc(title)}</h2><p>${esc(text)}</p><div class="ask-end"><button data-no>Cancel</button><button class="${danger ? 'danger' : 'go'}" data-yes>${esc(okLabel)}</button></div>`);
    d.onclose = () => resolve(false);
    $('[data-no]', d).onclick = () => d.close();
    $('[data-yes]', d).onclick = () => { d.onclose = null; d.close(); resolve(true); };
    $('[data-no]', d).focus();
  });
}
// Asks for a line of text. Resolves with it, or null.
function askText(title, label, value, okLabel) {
  return new Promise((resolve) => {
    const d = dialog(`<h2>${esc(title)}</h2><label>${esc(label)}<input type="text" value="${esc(value)}" maxlength="60"></label><div class="ask-end"><button data-no>Cancel</button><button class="go" data-yes>${esc(okLabel)}</button></div>`);
    const input = $('input', d);
    d.onclose = () => resolve(null);
    const done = () => { const v = input.value.trim(); if (!v) return; d.onclose = null; d.close(); resolve(v); };
    $('[data-no]', d).onclick = () => d.close();
    $('[data-yes]', d).onclick = done;
    input.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); done(); } };
    input.select();
  });
}
