// The left panel of Review: what is shown, how to choose, and the foot with what would go.
'use strict';

// Open panes, the one opened last at the end. When they do not fit, the earlier ones close.
let panes = ['show', 'select'];
let openDirs = new Set(); // folders opened in the Folders pane
let where = ''; // the "In" field: which files the choice buttons reach

const SIZE_AT = (k) => size(1024 * 2 ** k);
const STATE_LABEL = { none: 'None', some: 'Any', multi: 'Several kept', nokeep: 'No file kept', unseen: 'Not looked at' };
const USED_LABEL = { 0: 'Any', 6: '6 months ago', 12: '1 year ago', 24: '2 years ago' };
const MANY_LABEL = { 2: '2 files', 3: '3 to 5', 6: '6 or more' };
const CHECKS = {
  name: ['Alike names', 'Names that are only alike. Off leaves the same name and the same thing.'],
  version: ['Versions', 'Other versions of one thing'],
  size: ['Size', 'A similar size, as support for a name that says little'],
  site: ['Site', 'The same download site, as support for a name that says little'],
};
const LISTS = { exts: { label: 'Extension', show: (v) => v }, dirs: { label: 'Folder', show: (v) => v }, origins: { label: 'From', show: (v) => v } };

const paneHead = (id, name, cls = '') => `<button class="pane-h ${cls}" data-pane="${id}" aria-controls="p-${id}">${icon('right')}<b>${name}</b><span></span></button>`;

// Changes the filters and draws what they now show.
function setFilter(change, top = true) {
  const r = R();
  change(r.F);
  r.view = null;
  r.only = null;
  queueSave();
  drawWall(top);
  drawReview();
}

function buildPanel() {
  $('#filters').innerHTML = `<section id="match"></section><section>${paneHead('show', 'Show')}<div id="p-show">
      <div class="opts" id="f-kinds" role="group" aria-label="Kind"></div>
      <div class="ruler"><div class="row"><span>Size</span><span class="nums" id="size-say"></span></div>
        <div id="bars" tabindex="0" role="group" aria-label="Files by size. Drag, or use the arrow keys, to choose a range."></div>
        <div class="scale"><span style="left:0">1 KB</span><span style="left:41.7%">1 MB</span><span style="left:83.3%">1 GB</span></div></div>
      <div class="line"><span>Why old</span><div class="opts" id="f-why"></div></div>
      <div class="line"><span>Type</span><div class="opts" id="f-types"></div></div>
      <div class="line"><span>Selection</span><div class="opts" id="f-state"></div></div>
      <div class="line"><span>Per group</span><div class="opts" id="f-many"></div></div>
      <label class="tick" id="l-fresh"><input type="checkbox" id="f-fresh"><span>Only what is new since the scan before</span><em></em></label>
      <div class="line wide"><span>Name or folder</span><input type="text" id="f-text" placeholder="* and ? work" spellcheck="false" aria-label="Name or folder"></div>
      ${paneHead('more', 'More', 'small')}<div id="p-more">
        <div class="lists" id="f-lists"></div>
        <div class="line"><span>Modified</span><div class="dates"><input type="date" id="f-from" aria-label="Modified from"><span>to</span><input type="date" id="f-to" aria-label="Modified to"></div></div>
        <div class="line"><span>Last used</span><div class="seg" id="f-used">${Object.entries(USED_LABEL).sort((a, b) => a[0] - b[0]).map(([v, t]) => `<button data-used="${v}" title="${v === '0' ? 'Any time' : 'Old downloads not used since ' + t}">${v === '0' ? 'Any' : t.replace(' ago', '')}</button>`).join('')}</div></div>
        <label class="tick"><input type="checkbox" id="f-picked">Only files picked</label>
        <label class="tick" title="A group shows when one of its files fits. With this on, every file in it has to."><input type="checkbox" id="f-every">Type and size have to fit every file of a group</label>
        <label class="tick" id="l-known"><input type="checkbox" id="f-known"><span>Show known variants too</span><em></em></label>
      </div></div></section>
    <section>${paneHead('dirs', 'Folders')}<div id="p-dirs"></div></section>
    <section>${paneHead('select', 'Select')}<div id="p-select">
      <p class="say">Keep one per group</p>
      <div class="grid3" id="rules">${Select.QUICK.map(([k, label]) => `<button data-rule="${k}">${label}</button>`).join('')}</div>
      <button class="wide-btn plain" id="edit-rules">Change my rules…</button>
      <div class="where"><span>In</span><input type="text" id="s-where" spellcheck="false" aria-label="Which files: a folder, or a name with * and ?"><button class="icon" id="s-folders" aria-label="Choose a folder" title="Choose a folder">${icon('folder')}</button></div>
      <div class="grid3" id="verbs"><button data-v="keep">${icon('tick')}Keep</button><button data-v="remove">${icon('cross')}Remove</button><button data-v="off">${icon('off')}Unselect</button><button data-v="invert">Invert</button><button data-v="lock">${icon('lock')}Lock</button><button data-v="unlock">Unlock</button></div>
      <button class="wide-btn" id="recheck" title="Look at the files on disk again and drop what is gone or changed">Check files on disk</button>
    </div></section>`;

  const box = $('#filters');
  box.onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.pane) {
      // A pane the fitting closed counts as closed, whatever the order says.
      togglePane(b.dataset.pane, $('#p-' + b.dataset.pane).hidden);
      return fitPanes();
    }
    if (b.dataset.pick) {
      const [what, v] = b.dataset.pick.split(':');
      return setFilter((F) => {
        if (what === 'state' || what === 'many') F[what] = F[what] === v ? '' : v;
        else F[what] = F[what].includes(v) ? F[what].filter((x) => x !== v) : [...F[what], v];
      });
    }
    if (b.dataset.check) { const s = R().result.matched.settings; return matchAgain(s.looseness, { ...s.checks, [b.dataset.check]: !s.checks[b.dataset.check] }); }
    if (b.dataset.dir !== undefined) return setFolder(b.dataset.dir, b.getAttribute('aria-checked') !== 'true');
    if (b.dataset.unfold !== undefined) { const p = b.dataset.unfold; openDirs.has(p) ? openDirs.delete(p) : openDirs.add(p); drawDirs(); return; }
    if (b.dataset.alldirs !== undefined) return allFoldersOn();
    if (b.dataset.used !== undefined) return setFilter((F) => { F.used = Number(b.dataset.used); });
    if (b.dataset.list) return openList(b, b.dataset.list);
    if (b.dataset.rule) return ruleOverShown(b.dataset.rule);
    if (b.dataset.v) return verb(b.dataset.v);
    if (b.id === 'edit-rules') return openRules();
    if (b.id === 's-folders') return openWhere(b);
    if (b.id === 'recheck') return recheckFiles();
  };
  $('#f-text').oninput = (e) => setFilter((F) => { F.text = e.target.value; });
  $('#f-from').onchange = (e) => setFilter((F) => { F.from = e.target.value; });
  $('#f-to').onchange = (e) => setFilter((F) => { F.to = e.target.value; });
  $('#f-picked').onchange = (e) => setFilter((F) => { F.picked = e.target.checked; });
  for (const k of ['every', 'known', 'fresh']) $('#f-' + k).onchange = (e) => setFilter((F) => { F[k] = e.target.checked; });
  $('#s-where').oninput = (e) => { where = e.target.value; drawSelect(); };
  wireBars($('#bars'));
}

// The size histogram: drag over it to choose a range; press the same bar again to clear.
function wireBars(bars) {
  let from = null;
  const at = (e) => {
    const b = bars.getBoundingClientRect();
    return Math.max(0, Math.min(23, Math.floor(((e.clientX - b.left) / b.width) * 24)));
  };
  const range = (a, b) => setFilter((F) => { F.lo = Math.min(a, b); F.hi = Math.max(a, b); });
  bars.onpointerdown = (e) => {
    bars.setPointerCapture(e.pointerId);
    from = at(e);
    const F = R().F;
    if (F.lo === from && F.hi === from) { from = null; return setFilter((x) => { x.lo = x.hi = null; }); }
    range(from, from);
  };
  bars.onpointermove = (e) => { if (from !== null) range(from, at(e)); };
  bars.onpointerup = () => { from = null; };
  // Left and right move the start of the range, with Shift its end.
  bars.onkeydown = (e) => {
    const d = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    if (!d) return;
    e.preventDefault();
    e.stopPropagation();
    const F = R().F;
    let lo = F.lo ?? 0, hi = F.hi ?? 23;
    if (e.shiftKey) hi = Math.max(lo, Math.min(23, hi + d)); else lo = Math.max(0, Math.min(hi, lo + d));
    setFilter((x) => { const all = lo === 0 && hi === 23; x.lo = all ? null : lo; x.hi = all ? null : hi; });
  };
}

function togglePane(id, open = !panes.includes(id)) {
  panes = panes.filter((x) => x !== id);
  if (open) panes.push(id);
}
function fitPanes() {
  const box = $('#filters');
  const on = new Set(panes);
  const lay = () => {
    for (const id of ['show', 'more', 'dirs', 'select']) {
      $('#p-' + id).hidden = !on.has(id);
      $(`[data-pane=${id}]`).setAttribute('aria-expanded', on.has(id));
    }
  };
  lay();
  for (const id of panes.slice(0, -1)) {
    if (box.scrollHeight <= box.clientHeight + 1) break;
    // "More" lies inside "Show": that one stays while More is the one just opened.
    if (id === 'show' && panes[panes.length - 1] === 'more') continue;
    on.delete(id);
    lay();
  }
}

// A list of choices with counts and a find box.
function openList(from, key) {
  const r = R();
  const counts = visibleNow(r).counts[key];
  for (const v of r.F[key]) if (!counts.has(v)) counts.set(v, 0);
  const all = [...counts].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])));
  popup(from, (m) => {
    m.innerHTML = `<input type="text" class="find" placeholder="Find ${LISTS[key].label.toLowerCase()}" aria-label="Find"><div></div>`;
    const list = m.lastElementChild;
    const draw = () => {
      const q = $('.find', m).value.trim().toLowerCase();
      const found = all.filter(([v]) => !q || v.toLowerCase().includes(q));
      list.innerHTML = found.slice(0, 300).map(([v, n]) => `<label title="${esc(v)}"><input type="checkbox" data-v="${esc(v)}" ${r.F[key].includes(v) ? 'checked' : ''}><span>${esc(v)}</span><em>${nf.format(n)}</em></label>`).join('')
        || '<h4>Nothing found.</h4>';
      if (found.length > 300) list.insertAdjacentHTML('beforeend', `<h4>and ${nf.format(found.length - 300)} more: type to find them</h4>`);
    };
    $('.find', m).oninput = draw;
    list.onchange = (e) => {
      const v = e.target.dataset.v;
      setFilter((F) => { F[key] = e.target.checked ? [...F[key], v] : F[key].filter((x) => x !== v); });
    };
    draw();
  });
}

// ---------- The choice buttons ----------

// The files the choice buttons reach: those that fit the filters, and the "In" field. The other
// files of their groups are only shown to compare with.
function targets() {
  const r = R();
  const ids = [...fittingIds(r)];
  const w = where.trim().toLowerCase();
  if (!w) return ids;
  const test = Select.textTest(w);
  return ids.filter((id) => { const f = r.files.get(id); return f.dir.toLowerCase() === w || test(f.path); });
}
function openWhere(from) {
  const r = R();
  const dirs = new Map();
  for (const id of fittingIds(r)) { const d = r.files.get(id).dir; dirs.set(d, (dirs.get(d) || 0) + 1); }
  const set = (v) => { where = v; drawSelect(); };
  menu(from, ['Which files', ['Every folder', () => set(''), { on: !where }],
    ...[...dirs].sort((a, b) => b[1] - a[1]).slice(0, 200).map(([d, n]) => [d, () => set(d), { note: nf.format(n), on: where === d }])]);
}

const VERB_SAID = { keep: 'Keep', remove: 'Remove', off: 'Unselected', invert: 'Inverted', lock: 'Kept and locked', unlock: 'Unlocked' };
function verb(v) {
  const r = R();
  let ids = targets();
  if (!ids.length) return toast(where ? `No file here fits ${where}.` : 'No file is shown.');
  // Lock without a field filled in locks what you already chose to keep.
  if (v === 'lock' && !where.trim()) {
    ids = ids.filter((id) => r.marks.get(id) === 'keep');
    if (!ids.length) return toast('Nothing kept to lock yet. Keep some files first.');
  }
  if (v === 'unlock') ids = ids.filter((id) => r.marks.isLocked(id));
  const res = r.marks.hand(ids, v);
  changed(res.changed ? `${VERB_SAID[v]}: ${many(ids.length - res.skipped, 'file')}${res.skipped ? `, ${nf.format(res.skipped)} could not change` : ''}` : 'Nothing changed');
}

function ruleOverShown(rule) {
  const r = R();
  const res = runRule(r, rule, shownGroups(r));
  const label = Select.QUICK.find((q) => q[0] === rule)[1];
  changed(res.left ? `${label} kept. ${many(res.left, 'group')} left alone: the folder order does not decide there.`
    : res.changed ? `${label} kept` : 'Nothing changed', rule);
}

function openRules() {
  const draw = () => {
    const on = Select.chainOf(pref('keepChain'));
    const off = Object.keys(Select.CHAIN_RULES).filter((k) => !on.includes(k));
    const first = pref('removeFirst', []);
    const label = (k) => esc(Select.CHAIN_RULES[k].label);
    const d = dialog(`<h2>My keep rules</h2><p>Which file stays in a group. The rules are tried from the top; the next one only decides when the ones above find files equal. Kept and protected files always stay.</p>
      <ul class="rules-list">${on.map((k, i) => `<li><input type="checkbox" checked data-off="${k}" aria-label="${label(k)}"><span>${i + 1}. ${label(k)}</span><button data-up="${i}" ${i ? '' : 'disabled'} aria-label="Move up">${icon('up')}</button><button data-down="${i}" ${i < on.length - 1 ? '' : 'disabled'} aria-label="Move down">${icon('down')}</button></li>`).join('')}
        ${off.map((k) => `<li><input type="checkbox" data-on="${k}" aria-label="${label(k)}"><span class="muted">${label(k)}</span></li>`).join('')}
        <li><span><b>Remove from here first</b><br><span class="muted">Copies in these folders are the first to go, like a Downloads or Temp folder.</span></span><button data-add>Add a folder…</button></li>
        ${first.map((p, i) => `<li><span>${i + 1}. ${esc(p)}</span><button data-fup="${i}" ${i ? '' : 'disabled'} aria-label="Move up">${icon('up')}</button><button data-fdel="${i}">Remove</button></li>`).join('')}</ul>
      <div class="ask-end"><button class="first" data-reset>Back to the start</button><button data-close>Close</button>${S.page === 'review' && R().result ? '<button class="go" data-apply>Keep by these rules in every group shown</button>' : ''}</div>`);
    const save = async (key, v) => { await savePref(key, v); draw(); };
    d.onchange = (e) => {
      if (e.target.dataset.off) save('keepChain', on.filter((k) => k !== e.target.dataset.off));
      if (e.target.dataset.on) save('keepChain', [...on, e.target.dataset.on]);
    };
    d.onclick = async (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      const swap = (l, a, c) => { const x = [...l]; [x[a], x[c]] = [x[c], x[a]]; return x; };
      if (b.dataset.up !== undefined) save('keepChain', swap(on, +b.dataset.up, +b.dataset.up - 1));
      else if (b.dataset.down !== undefined) save('keepChain', swap(on, +b.dataset.down, +b.dataset.down + 1));
      else if (b.dataset.fup !== undefined) save('removeFirst', swap(first, +b.dataset.fup, +b.dataset.fup - 1));
      else if (b.dataset.fdel !== undefined) save('removeFirst', first.filter((_, i) => i !== +b.dataset.fdel));
      else if (b.dataset.add !== undefined) {
        const p = await invoke('pick_folder').catch(fail);
        if (p && !first.includes(p)) save('removeFirst', [...first, p]);
      } else if (b.dataset.reset !== undefined) save('keepChain', Select.DEFAULT_CHAIN);
      else if (b.dataset.close !== undefined) d.close();
      else if (b.dataset.apply !== undefined) { d.close(); ruleOverShown('mine'); }
    };
    d.onclose = () => { d.onclick = d.onchange = null; };
  };
  draw();
}

// ---------- Drawing ----------

const chip = (what, v, label, n, on) => `<button data-pick="${what}:${v}" class="${on ? 'on' : ''}" aria-pressed="${!!on}" ${n || on ? '' : 'data-zero'}>${label} <b>${nf.format(n)}</b></button>`;

// The filters in use, each with what clears it.
function activeFilters(F) {
  const out = [];
  const add = (words, clear) => out.push([words, clear]);
  const list = (a, f) => a.map(f).join(', ');
  if (F.kinds.length) add(list(F.kinds, (k) => (k === 'old' ? 'Old downloads' : GROUP[k]?.chip || k)), (x) => { x.kinds = []; });
  if (F.why.length) add(list(F.why, (k) => REASON[k]?.chip || k), (x) => { x.why = []; });
  if (F.types.length) add(list(F.types, (k) => KIND_LABEL[k] || k), (x) => { x.types = []; });
  if (F.lo !== null) add(`${SIZE_AT(F.lo)} to ${SIZE_AT(F.hi + 1)}`, (x) => { x.lo = x.hi = null; });
  if (F.state) add(`Selection: ${STATE_LABEL[F.state].toLowerCase()}`, (x) => { x.state = ''; });
  if (F.text) add(F.text, (x) => { x.text = ''; });
  for (const k of Object.keys(LISTS)) if (F[k].length) add(F[k].length > 2 ? `${LISTS[k].label}: ${F[k].length} chosen` : list(F[k], (v) => v), (x) => { x[k] = []; });
  if (F.from) add('Modified from ' + F.from, (x) => { x.from = ''; });
  if (F.to) add('Modified to ' + F.to, (x) => { x.to = ''; });
  if (F.used) add('Last used over ' + USED_LABEL[F.used], (x) => { x.used = 0; });
  if (F.picked) add('Only picked', (x) => { x.picked = false; });
  if (F.many) add(`${MANY_LABEL[F.many]} per group`, (x) => { x.many = ''; });
  if (F.fresh) add('Only new', (x) => { x.fresh = false; });
  if (F.every && (F.types.length || F.lo !== null)) add('Every file fits', (x) => { x.every = false; });
  if (F.known) add('Known variants too', (x) => { x.known = false; });
  return out;
}
const clearFilters = () => setFilter((F) => Object.assign(F, Select.newFilter()));

// The slider on top: how loosely the variants are matched. Only with results that can.
function drawMatch() {
  const r = R();
  const box = $('#match');
  const s = r.result.matched?.settings;
  const can = !!s;
  // Nothing to say for Easy or for old downloads alone; results from before get one line.
  const old = !can && r.result.groups.some((g) => g.kind !== 'copies');
  box.hidden = !can && !old;
  if (!can) { box.innerHTML = old ? '<p class="hint">Scan this job once more to match looser or tighter here.</p>' : ''; return; }
  if (!$('#m-loose')) {
    box.innerHTML = `<div class="m-row" title="Tight shows only variants that are nearly certain. Loose shows more, with more wrong matches between them. No new scan is needed."><label for="m-loose">How loosely</label><input type="range" id="m-loose" min="1" max="5" step="1"><b id="m-say"></b></div>
      <div class="opts" id="m-checks" role="group" aria-label="What may tie variants together"></div>`;
    const range = $('#m-loose');
    range.oninput = () => { range.style.setProperty('--at', (range.value - 1) / 4); $('#m-say').textContent = LOOSENESS[range.value - 1]; };
    range.onchange = () => matchAgain(Number(range.value), R().result.matched.settings.checks);
  }
  const range = $('#m-loose');
  range.value = s.looseness;
  range.setAttribute('aria-valuetext', LOOSENESS[s.looseness - 1]);
  range.oninput();
  $('#m-checks').innerHTML = Object.entries(CHECKS).map(([k, [label, tip]]) => `<button data-check="${k}" class="${s.checks[k] ? 'on' : ''}" aria-pressed="${s.checks[k]}" title="${tip}">${label}</button>`).join('');
}

// ---------- Folders on and off ----------

function setFolder(path, on) {
  const r = R();
  r.folders = Select.switchFolder(r.folders, path, on);
  foldersChanged();
}
function allFoldersOn() {
  R().folders = {};
  foldersChanged();
}
function foldersChanged() {
  const r = R();
  r.view = r.only = null;
  // What was picked in a folder that is off now is out of sight, so it is not picked any more.
  const on = Select.folderTest(r.folders);
  for (const id of r.picked) if (!on(r.files.get(id).dir)) r.picked.delete(id);
  queueSave();
  drawWall(true);
  drawReview();
}
const foldersOff = (r) => Object.values(r.folders).filter((on) => !on).length;

function drawDirs(now = visibleNow(R())) {
  const r = R();
  const on = Select.folderTest(r.folders);
  const off = foldersOff(r);
  $('[data-pane=dirs] span').textContent = off ? `${nf.format(off)} off` : 'all on';
  const rows = [];
  const walk = (nodes, depth) => {
    for (const n of nodes) {
      const open = openDirs.has(n.path);
      rows.push({ n, depth, open });
      if (open && n.kids.length) walk(n.kids, depth + 1);
    }
  };
  walk(Select.folderTree(now.dirs, r.result.folders), 0);
  const offs = Object.keys(r.folders).filter((p) => !r.folders[p]).map((p) => p.toLowerCase());
  const partly = (n) => on(n.path) && offs.some((p) => p.startsWith(n.path.toLowerCase() + '\\'));
  const shown = rows.slice(0, 400);
  $('#p-dirs').innerHTML = `<p class="say">Off counts as not scanned. Subfolders follow.</p><ul class="dirs">${shown.map(({ n, depth, open }) => `<li style="--d:${Math.min(depth, 8)}">${n.kids.length ? `<button class="icon plain" data-unfold="${esc(n.path)}" aria-expanded="${open}" aria-label="${open ? 'Close' : 'Open'} ${esc(n.name)}">${icon(open ? 'down' : 'right')}</button>` : '<i></i>'}<button class="sw" role="switch" data-dir="${esc(n.path)}" aria-checked="${on(n.path)}" title="${esc(n.path)}"><i></i><span>${esc(n.name)}</span><em>${partly(n) ? 'partly, ' : ''}${nf.format(n.files)}</em></button></li>`).join('')}</ul>
    ${rows.length > shown.length ? `<p class="hint">and ${nf.format(rows.length - shown.length)} more: close a folder to see them</p>` : ''}${off ? '<button class="wide-btn" data-alldirs>Turn all on</button>' : ''}`;
}

function drawPanel(now) {
  const r = R();
  const F = r.F;
  const c = now.counts;
  drawMatch();
  drawDirs(now);
  const kinds = ['copies', 'versions', 'sameName', 'similarName', 'old'];
  $('#f-kinds').innerHTML = kinds.map((k) => chip('kinds', k, k === 'old' ? 'Old downloads' : GROUP[k].chip, c.kinds[k] || 0, F.kinds.includes(k))).join('');
  $('#f-why').innerHTML = REASONS.filter((k) => c.why[k] || F.why.includes(k)).map((k) => chip('why', k, REASON[k].chip, c.why[k] || 0, F.why.includes(k))).join('') || '<span class="hint">nothing old here</span>';
  const types = Object.keys(KIND_LABEL).filter((k) => c.types[k] || F.types.includes(k));
  $('#f-types').innerHTML = types.map((k) => chip('types', k, KIND_LABEL[k], c.types[k] || 0, F.types.includes(k))).join('');
  $('#f-state').innerHTML = Object.keys(STATE_LABEL).map((k) => chip('state', k, STATE_LABEL[k], c.state[k] || 0, F.state === k)).join('');
  $('#f-many').innerHTML = Object.keys(MANY_LABEL).map((k) => chip('many', k, MANY_LABEL[k], c.many[k] || 0, F.many === k)).join('');
  $('#l-fresh').hidden = !now.fresh && !F.fresh;
  $('#l-fresh em').textContent = nf.format(now.fresh);
  $('#l-known').hidden = !now.known && !F.known;
  $('#l-known em').textContent = nf.format(now.known);
  const top = Math.max(1, ...c.size);
  $('#bars').innerHTML = c.size.map((v, i) => `<i class="${F.lo !== null && (i < F.lo || i > F.hi) ? 'off' : ''}" style="--h:${v ? Math.max(0.14, Math.sqrt(v / top)) : 0}" title="${SIZE_AT(i)} to ${SIZE_AT(i + 1)}: ${many(v, 'file')}"></i>`).join('');
  $('#size-say').textContent = F.lo === null ? 'any, drag to choose' : `${SIZE_AT(F.lo)} to ${SIZE_AT(F.hi + 1)}`;
  if (document.activeElement !== $('#f-text')) $('#f-text').value = F.text;
  $('#f-lists').innerHTML = Object.entries(LISTS).map(([k, l]) => `<button data-list="${k}" class="${F[k].length ? 'on' : ''}" aria-haspopup="true">${l.label}${F[k].length ? ' ' + F[k].length : ''} ${icon('down')}</button>`).join('');
  $('#f-from').value = F.from;
  $('#f-to').value = F.to;
  $$('#f-used button').forEach((b) => b.classList.toggle('on', Number(b.dataset.used) === F.used));
  $('#f-picked').checked = F.picked;
  for (const k of ['every', 'known', 'fresh']) $('#f-' + k).checked = F[k];
  const on = activeFilters(F);
  $('[data-pane=show] span').textContent = on.length ? on.map((x) => x[0]).join(', ') : 'everything';
  const more = ['exts', 'dirs', 'origins'].filter((k) => F[k].length).length + [F.from, F.to, F.used, F.picked, F.every, F.known].filter(Boolean).length;
  $('[data-pane=more] span').textContent = more ? `${more} on` : 'extension, folder, date, from';
  drawSelect();
}

function drawSelect() {
  const r = R();
  const t = targets();
  const input = $('#s-where');
  if (input !== document.activeElement) input.value = where;
  input.placeholder = `${t.length < shownIds(r).size ? 'the' : 'all'} ${many(t.length, 'file')}${t.length < shownIds(r).size ? ' that fit' : ''}, or folder / name`;
  $('.where > span').textContent = where ? nf.format(t.length) : 'In';
  $('.where').classList.toggle('set', !!where);
  $$('#rules button').forEach((b) => {
    b.classList.toggle('on', r.lastRule === b.dataset.rule);
    b.disabled = !shownGroups(r).length;
  });
  const locked = t.filter((id) => r.marks.isLocked(id)).length;
  const u = $('[data-v=unlock]');
  u.disabled = !locked;
  u.textContent = locked ? `Unlock ${nf.format(locked)}` : 'Unlock';
  const marked = [...fittingIds(r)].filter((id) => r.marks.get(id)).length;
  $('[data-pane=select] span').textContent = (marked ? `${nf.format(marked)} selected` : 'nothing selected') + (locked ? `, ${nf.format(locked)} locked` : '');
}

// ---------- The foot ----------

function drawFoot(now) {
  const r = R();
  const ids = shownIds(r);
  const fit = fittingIds(r);
  const groups = shownGroups(r);
  const remove = [], keep = [];
  for (const id of fit) {
    const m = r.marks.get(id);
    if (m === 'remove') { if (!r.files.get(id).away) remove.push(id); } else if (m === 'keep') keep.push(id);
  }
  const bytes = remove.reduce((a, id) => a + r.files.get(id).size, 0);
  const on = activeFilters(r.F);
  const total = now.totalGroups;
  const head = r.only ? many(ids.size, 'file') : !groups.length ? many(ids.size, 'file')
    : groups.length === total ? many(total, 'group') : `${nf.format(groups.length)} of ${many(total, 'group')}`;
  const sub = r.only ? 'viewed separately' : !groups.length ? size([...ids].reduce((a, id) => a + r.files.get(id).size, 0)) : many(ids.size, 'file');
  const outside = markedOutside(r, fit);
  const off = foldersOff(r);
  const next = r.lastRun ? nextPortion(r, now) : null;
  const wiped = wipedGroups(r, r.result.groups.filter((g) => !r.ignored.has(g.key)).map((g) => ({ g }))).length;
  const copies = groups.filter(({ g }) => g.kind === 'copies');
  const spare = copies.reduce((a, x) => a + Math.min(x.ids.length - 1, x.ids.filter((id) => fit.has(id)).length), 0);
  const undoable = r.lastRun ? S.overview.removals.filter((x) => r.lastRun.ids.includes(x.id) && !x.restoredAt) : [];

  $('#foot').innerHTML = `<div class="count"><h2>${head}</h2><span>${sub}</span><div class="count-b"><button data-do="groups" aria-haspopup="true">Groups ${icon('down')}</button></div></div>
    <div class="chips">${on.length ? on.map(([w], i) => `<button data-clear="${i}" title="Clear this filter: ${esc(w)}"><span>${esc(w)}</span>${icon('cross')}</button>`).join('') : off ? '' : '<span>No filters</span>'}${off ? `<button data-do="dirson" title="Turn all folders on again"><span>${many(off, 'folder')} off</span>${icon('cross')}</button>` : ''}${on.length ? '<button data-do="all"><span>Show all</span></button>' : ''}</div>
    <div class="deed"><div class="d-remove ${remove.length ? '' : 'zero'}"><b>${nf.format(remove.length)}</b><span>to remove</span><em>${remove.length ? size(bytes) : ''}</em></div>
      <div class="d-keep"><b>${nf.format(keep.length)}</b><span>kept in place</span></div></div>
    <div class="note">${outside ? `<div>${many(outside, 'marked file')} outside the filters, left alone</div>` : ''}${wiped ? `<button class="link" data-do="wiped">${many(wiped, 'group')} with no file kept. Show</button>` : ''}</div>
    <button id="run" class="${remove.length ? 'go' : ''}" ${remove.length ? '' : 'disabled'}>${remove.length ? `Look over ${remove.length === 1 ? 'the file that goes' : `the ${nf.format(remove.length)} files that go`}` : 'Nothing to remove yet'}</button>
    ${next ? `<button class="wide-btn" data-do="next">Next: ${esc(next.label)}, ${nf.format(next.n)}</button>` : ''}
    <div class="after">${undoable.length ? `<button data-do="undorun">${icon('undo')}Undo run</button><span>${many(undoable.length, 'step')} in History</span>`
    : spare ? `<span>${many(spare, 'identical copy', 'identical copies')}</span><button data-do="same" title="Select them by Best and look them over before they go">Look over</button>` : ''}</div>`;

  $('#foot').onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.clear !== undefined) return setFilter(on[b.dataset.clear][1]);
    if (b.id === 'run') { $('#toast').hidden = true; return goTo('goes'); }
    const what = b.dataset.do;
    if (what === 'all') clearFilters();
    else if (what === 'dirson') allFoldersOn();
    else if (what === 'next') setFilter((F) => { Object.assign(F, Select.newFilter()); F.kinds = [next.kind]; });
    else if (what === 'wiped') setFilter((F) => { Object.assign(F, Select.newFilter()); F.state = 'nokeep'; });
    else if (what === 'undorun') undoEntries(undoable.map((x) => x.id));
    else if (what === 'same') identicalCopies(copies);
    else if (what === 'groups') menu(b, ['The groups shown',
      ['Ignore these groups', () => ignoreGroups(shownGroups()), { disabled: !shownGroups().length }],
      ['Unselect all', () => { const res = R().marks.hand([...fittingIds()], 'off'); changed(res.changed ? 'Unselected' : 'Nothing was selected'); }]]);
  };
}

// After a run: the kind that comes next, the surest first, that still has something to go through.
const PORTIONS = ['copies', 'versions', 'sameName', 'similarName', 'old'];
function nextPortion(r, now) {
  const at = Math.max(-1, ...(r.F.kinds.length ? r.F.kinds : r.lastRun.kinds).map((k) => PORTIONS.indexOf(k)));
  const counts = r.F.kinds.length ? visibleNow(r, Select.newFilter()).counts.kinds : now.counts.kinds;
  const kind = PORTIONS.slice(at + 1).find((k) => counts[k]);
  return kind ? { kind, n: counts[kind], label: kind === 'old' ? 'Old downloads' : GROUP[kind].chip } : null;
}

// Marks the copies by Best and opens the page before Run with only those.
function identicalCopies(copies) {
  const r = R();
  const res = runRule(r, 'best', copies);
  const fit = fittingIds(r);
  r.goesOnly = { groups: copies.map(({ g, ids }) => ({ g, ids: ids.filter((id) => fit.has(id)) })) };
  changed(res.changed ? 'Best kept in the copies' : '');
  goTo('goes');
}
