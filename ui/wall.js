// The list of Review: sheets for groups, then the old downloads, as one long list of pieces.
'use strict';

let wallList = null;
let panelOpen = true;
let narrow = false; // leaves the less used group buttons to the menu
let tight = false; // and more of them, with shorter words

const ROW_H = { 1: [27, 38], 2: [34, 52], 3: [54, 74] }; // without and with Details, gap included
const density = () => pref('rowHeight', 2);
const details = () => pref('details', false);

// ---------- Columns ----------

// Widths are remembered under the old key prefix; the widths of the old two tables are taken over.
const COLS = [
  { key: 'mark', label: 'Mark', w: '84px', fixed: true },
  { key: 'nm', label: 'Name', w: 'minmax(0,1.5fr)', sort: 'name', px: 240 },
  { key: 'dir', label: 'Folder', w: 'minmax(0,1.05fr)', sort: 'dir', px: 220 },
  { key: 'sz', label: 'Size', w: '62px', sort: 'size', px: 62, num: true },
  { key: 'mo', label: 'Modified', w: '82px', sort: 'modified', px: 82 },
  { key: 'ty', label: 'Type', w: '40px', sort: 'kind', px: 40 },
  { key: 'fr', label: 'From', w: 'minmax(0,.75fr)', sort: 'origin', px: 110 },
  { key: 'wy', label: 'Why', w: 'minmax(0,1fr)', sort: 'why', px: 180 },
  { key: 'tick', label: '', w: '20px', fixed: true },
];
const COLS_KEY = 'sift.cols.review';
function savedWidths() {
  try {
    const own = JSON.parse(localStorage.getItem(COLS_KEY));
    if (own) return own;
    const old = JSON.parse(localStorage.getItem('sift.cols.dupes') || localStorage.getItem('sift.cols.old'));
    if (Array.isArray(old) && old.length === 9) return { nm: old[1], dir: old[2], sz: old[3], mo: old[4], ty: old[6], fr: old[7], wy: old[8] };
  } catch (e) { /* start from the usual widths */ }
  return null;
}
const keepWidths = (w) => { try { w ? localStorage.setItem(COLS_KEY, JSON.stringify(w)) : localStorage.removeItem(COLS_KEY); } catch (e) { /* not kept */ } };

function hiddenCols(width) {
  return [width < 961 && 'ty', width < 690 && 'fr', width < 600 && 'mo'].filter(Boolean);
}
function applyCols() {
  const wrap = $('#wall-wrap');
  const hidden = hiddenCols(wrap.clientWidth);
  const widths = savedWidths();
  const shown = COLS.filter((c) => !hidden.includes(c.key));
  wrap.style.setProperty('--cols', shown.map((c) => {
    // With little room the name, which tells the files apart, gets the most.
    if (!widths?.[c.key] && wrap.clientWidth < 690 && (c.key === 'dir' || c.key === 'wy')) return 'minmax(0,.6fr)';
    if (c.fixed || !widths || !widths[c.key]) return c.w;
    return c.key === 'wy' ? 'minmax(60px,1fr)' : `minmax(0,${Math.round(widths[c.key])}px)`;
  }).join(' '));
  for (const k of ['ty', 'fr', 'mo']) wrap.classList.toggle('no-' + k, hidden.includes(k));
  narrow = wrap.clientWidth < 961;
  tight = wrap.clientWidth < 820;
}

function drawColhead() {
  const r = R();
  const head = $('#colhead');
  head.innerHTML = COLS.map((c, i) => {
    const sorted = c.sort && r.sort.key === c.sort;
    const label = c.sort ? `<button data-sort="${c.sort}" title="Sort the old downloads">${c.label}${sorted ? (r.sort.asc ? ' ↑' : ' ↓') : ''}</button>` : `<span>${c.label}</span>`;
    const grip = !c.fixed && c.key !== 'wy' ? `<span class="grip" data-col="${i}" title="Drag to resize, double-click to reset"></span>` : '';
    return `<div class="th c-${c.key} ${c.num ? 'num' : ''} ${sorted ? 'sorted' : ''}">${label}${grip}</div>`;
  }).join('');
  head.onclick = (e) => {
    const b = e.target.closest('[data-sort]');
    if (!b) return;
    const k = b.dataset.sort;
    r.sort = r.sort.key === k ? { key: k, asc: !r.sort.asc } : { key: k, asc: ['name', 'dir', 'origin', 'kind'].includes(k) };
    queueSave();
    drawColhead();
    drawWall();
  };
  $$('.grip', head).forEach((g) => {
    g.ondblclick = () => { keepWidths(null); applyCols(); };
    g.onpointerdown = (e) => {
      e.preventDefault();
      g.setPointerCapture(e.pointerId);
      // What is on screen now becomes the start of every width.
      const widths = {};
      $$('.th', head).forEach((th, i) => { if (!COLS[i].fixed && th.offsetWidth) widths[COLS[i].key] = th.offsetWidth; });
      const col = COLS[g.dataset.col].key;
      const x = e.clientX, w = widths[col];
      document.body.classList.add('resizing');
      g.onpointermove = (m) => { widths[col] = Math.max(40, w + m.clientX - x); keepWidths({ ...savedWidths(), ...widths }); applyCols(); };
      g.onpointerup = () => { g.onpointermove = null; document.body.classList.remove('resizing'); };
    };
  });
}

// ---------- The page ----------

function renderReview(main) {
  const r = R();
  main.innerHTML = `<div id="review" class="${panelOpen ? '' : 'closed'}">
      <aside id="panel" aria-label="Filters and selection"><div id="filters"></div><div id="foot"></div></aside>
      <section id="wall-wrap"><div id="wall-head"></div><div id="notices"></div><div id="colhead"></div>
        <div id="wall" tabindex="0" aria-label="Files"></div><div id="pickbar" hidden></div></section></div>`;
  wallList = null;
  if (!r.result) {
    $('#review').classList.add('closed');
    $('#colhead').hidden = true;
    $('#wall-head').innerHTML = jobPickerButton();
    $('#wall').innerHTML = '<div class="empty"><h1>Nothing scanned yet</h1><p>Choose the folders and what to find, then start a scan.</p><button class="go" data-go="scan">Go to New scan</button></div>';
    return;
  }
  buildPanel();
  wallList = vlist($('#wall'));
  wireWall($('#wall'));
  layoutWall();
  drawReview();
}

// After a change of width.
function layoutWall() {
  if (!wallList) return;
  applyCols();
  drawColhead();
  drawWall();
}

// Everything around the list; `drawWall` and `wallList.draw` take care of the list.
function drawReview() {
  if (!wallList) return;
  const now = visibleNow(R());
  drawHead();
  drawNotices();
  drawPanel(now);
  drawFoot(now);
  fitPanes();
  drawPick();
}

// A mark, own or lock changed.
// `rule` is the keep rule that did it; any other change takes its highlight off.
function changed(words, rule = null) {
  R().lastRule = rule;
  queueSave();
  if (wallList) { wallList.draw(); drawReview(); }
  if (words) toast(words + (words.endsWith('.') ? '' : '.'), words.startsWith('Nothing') ? null : { label: 'Undo', run: undoStep });
}
function undoStep() {
  const r = R();
  if (!r.marks.undo()) return toast('Nothing to undo.');
  r.lastRule = null;
  queueSave();
  if (S.page === 'goes') render();
  else if (wallList) { wallList.draw(); drawReview(); }
}

function drawHead() {
  const r = R();
  const groups = shownGroups(r).length;
  const focus = document.activeElement?.closest('#wall-head')?.id === 'wall-head' ? document.activeElement.dataset.h : null;
  $('#wall-head').innerHTML = `<button data-h="panel" title="Filters open or shut (F)">${icon('panel')}${panelOpen ? 'Hide' : 'Filters'}</button>
    ${r.only ? `<button data-h="back" class="on">${icon('left')}Back to all groups</button>` : jobPickerButton()}
    <span id="wh-count">${r.only ? 'Only this group' : many(groups, 'group') + (r.result.old.length ? `, ${many(shownOld(r).length, 'old download')}` : '')}</span><span class="grow"></span>
    <button data-h="sort" aria-haspopup="true" title="Sort groups">${GSORTS[r.gsort]} ${icon('down')}</button>
    <span class="seg" role="group" aria-label="Row height">${[[1, 'one', 'Small rows'], [2, 'mid', 'Medium rows'], [3, 'big', 'Two lines, tools always in view']].map(([v, i, t]) => `<button data-h="d${v}" class="${density() === v ? 'on' : ''}" aria-pressed="${density() === v}" title="${t}" aria-label="${t}">${icon(i)}</button>`).join('')}</span>
    <button data-h="details" class="${details() ? 'on' : ''}" aria-pressed="${details()}">Details</button>
    <button data-h="keys" aria-haspopup="true">Shortcuts</button>`;
  if (focus) $(`#wall-head [data-h="${focus}"]`)?.focus();
  $('#wall-head').onclick = async (e) => {
    const b = e.target.closest('[data-h]');
    if (!b) return;
    const h = b.dataset.h;
    if (h === 'panel') togglePanel();
    else if (h === 'back') { r.only = null; drawWall(true); drawReview(); }
    else if (h === 'sort') menu(b, ['Sort groups', ...Object.entries(GSORTS).map(([v, w]) => [w, () => { r.gsort = v; queueSave(); drawWall(true); drawHead(); }, { on: r.gsort === v }])]);
    else if (h === 'details') { await savePref('details', !details()); drawWall(); drawHead(); }
    else if (h === 'keys') showKeys(b);
    else { await savePref('rowHeight', Number(h.slice(1))); drawWall(); drawHead(); }
  };
}
function togglePanel() {
  panelOpen = !panelOpen;
  $('#review').classList.toggle('closed', !panelOpen);
  layoutWall();
  drawHead();
}

const KEYS = [['Up, Down', 'Move'], ['Space', 'Keep or remove'], ['Enter', 'Compare'], ['X', 'Pick'], ['L', 'Lock'], ['Z or Ctrl+Z', 'Undo'], ['J, K', 'Next or previous group'], ['N', 'Next group not looked at'], ['R', 'Looked at'], ['1 to 9', 'Keep that one'], ['A', 'Keep by my rules'], ['U', 'Keep all'], ['I', 'Ignore group'], ['Shift+click', 'A range'], ['Ctrl+A', 'Pick all shown'], ['Ctrl+F', 'Name or folder'], ['F', 'Panel'], ['Delete', 'To what goes'], ['Esc', 'Close what is open']];
function showKeys(from) {
  popup(from, (m) => { m.innerHTML = `<h4>Shortcuts</h4><dl class="keys">${KEYS.map(([k, w]) => `<dt>${k}</dt><dd>${w}</dd>`).join('')}</dl>`; });
}

function drawNotices() {
  const r = R();
  const lines = [];
  if (r.away.length) lines.push(`Not reachable now: ${r.away.map((a) => `${a.path} (${many(a.files, 'file')})`).join(', ')}. Their marks stay as they were.`);
  if (r.dropped) lines.push(`${many(r.dropped, 'file was', 'files were')} gone or changed since the scan and left out.`);
  $('#notices').innerHTML = lines.map((l) => `<div class="notice">${esc(l)}</div>`).join('');
}

// ---------- Building the pieces ----------

const extraOf = (r, ids) => {
  let sum = 0, max = 0;
  for (const id of ids) { const s = r.files.get(id).size; sum += s; if (s > max) max = s; }
  return sum - max;
};

// The sheets of the groups, in order: folder pairs and single groups.
function sheets(r) {
  const groups = shownGroups(r);
  const fit = fittingIds(r);
  // One choice for two folders only where it reaches every file.
  const pairs = r.only ? [] : Select.folderPairs(groups.filter((x) => x.ids.every((id) => fit.has(id))), (id) => r.files.get(id));
  const paired = new Set(pairs.flatMap((p) => p.groups));
  const list = [
    ...pairs.map((pair) => ({ pair, space: pair.groups.reduce((a, x) => a + extraOf(r, x.ids), 0), name: pair.dirs[0], files: pair.groups.length * 2, order: 0 })),
    ...groups.map((item, i) => ({ item, space: extraOf(r, item.ids), name: item.g.label, files: item.ids.length, order: i + 1 })).filter((s) => !paired.has(s.item)),
  ];
  const by = {
    space: (a, b) => b.space - a.space || a.order - b.order,
    name: (a, b) => a.name.localeCompare(b.name),
    files: (a, b) => b.files - a.files || a.order - b.order,
    kind: (a, b) => a.order - b.order,
  };
  return list.sort(by[r.gsort]);
}

const groupKeyOf = {
  why: (r, o) => byStrength(o.signals)[0].type,
  dir: (r, o) => r.files.get(o.file).dir,
  origin: (r, o) => Select.originOf(r.files.get(o.file)),
  kind: (r, o) => KIND_LABEL[r.files.get(o.file).kind] || r.files.get(o.file).kind,
  ext: (r, o) => Select.extOf(r.files.get(o.file)),
  none: () => '',
};
const groupHead = (r, key) => (r.groupBy === 'why' ? REASON[key].head : r.groupBy === 'none' ? 'All old downloads' : key);

// The old downloads shown, sorted, in their groups.
function oldGroups(r) {
  const k = r.sort.key;
  const val = (o) => {
    const f = r.files.get(o.file);
    return k === 'name' ? f.name.toLowerCase() : k === 'dir' ? f.dir.toLowerCase() : k === 'modified' ? f.modified : k === 'kind' ? f.ext
      : k === 'origin' ? f.origin || '￿' : k === 'why' ? REASONS.indexOf(byStrength(o.signals)[0].type) : f.size;
  };
  const dir = r.sort.asc ? 1 : -1;
  const sorted = shownOld(r).map((o) => [val(o), o]).sort((a, b) => (a[0] < b[0] ? -dir : a[0] > b[0] ? dir : 0));
  const groups = new Map();
  if (r.groupBy === 'why') for (const t of REASONS) groups.set(t, []);
  for (const [, o] of sorted) {
    const key = groupKeyOf[r.groupBy](r, o);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(o);
  }
  const out = [...groups].filter(([, items]) => items.length).map(([key, items]) => ({ key, items, bytes: items.reduce((a, o) => a + r.files.get(o.file).size, 0) }));
  if (r.groupBy !== 'why') out.sort((a, b) => b.bytes - a.bytes);
  return out;
}

const gapPiece = () => ({ h: 16, html: () => '<div class="foot in" style="height:6px"></div>' });

function pieces() {
  const r = R();
  const h = ROW_H[density()][details() ? 1 : 0];
  const out = [];
  const fileRow = (id, item, extra) => {
    const key = `f:${id}:${item ? item.g.key : 'old'}`;
    out.push({ h, cls: 'in', key, id, item, group: item ? item.g.key : 'old:' + extra, html: () => rowHtml(id, item, key, extra) });
  };
  for (const s of sheets(r)) {
    if (s.pair) {
      const p = s.pair;
      const open = r.openPairs.has(p.key);
      out.push({ h: 36, cls: 'head in', pair: p, html: () => pairHead(p, open, s.space) });
      for (const side of [0, 1]) out.push({ h: ROW_H[2][0], cls: 'in', key: `d:${p.key}:${side}`, group: p.key, pair: p, side, html: () => dirRow(p, side) });
      out.push({ h: 40, cls: 'both in', pair: p, html: () => bothHtml(p) });
      if (open) for (const item of p.groups) {
        out.push({ h: 7, cls: 'in' });
        for (const id of item.ids) fileRow(id, item);
      }
    } else {
      out.push({ h: 36, cls: 'head in', item: s.item, html: () => sheetHead(s.item) });
      for (const id of s.item.ids) fileRow(id, s.item);
    }
    out.push(gapPiece());
  }
  const olds = oldGroups(r);
  if (olds.length) {
    const n = olds.reduce((a, g) => a + g.items.length, 0);
    const bytes = olds.reduce((a, g) => a + g.bytes, 0);
    out.push({ h: 42, cls: 'title', html: () => `<b>Old downloads</b><span>${many(n, 'file')}, ${size(bytes)}</span><span>By</span><span class="seg">${Object.entries(GROUPINGS).map(([k, l]) => `<button data-by="${k}" class="${r.groupBy === k ? 'on' : ''}" aria-pressed="${r.groupBy === k}">${l}</button>`).join('')}</span>` });
    for (const g of olds) {
      const folded = r.folded.has(g.key);
      out.push({ h: 36, cls: 'head in', old: g, html: () => oldHead(g, folded) });
      if (!folded) for (const o of g.items) fileRow(o.file, null, g.key);
      out.push(gapPiece());
    }
  }
  return out;
}

function drawWall(top) {
  if (!wallList) return;
  const r = R();
  const wall = $('#wall');
  wall.className = `d${density()}${details() ? ' det' : ''}`;
  if (top) wall.scrollTop = 0;
  const list = pieces();
  wallList.set(list);
  $('#colhead').hidden = !list.length;
  $('#wall .empty')?.remove();
  if (!list.length) {
    wall.insertAdjacentHTML('beforeend', `<div class="empty"><h2>Nothing here</h2><p>${filtersActive(r.F) ? 'No file matches these filters.' : foldersOff(r) ? 'The folders that are on have nothing to go through.' : 'Nothing is left to go through.'}</p>${filtersActive(r.F) ? '<button class="go" data-clear-all>Show all</button>' : foldersOff(r) ? '<button class="go" data-dirs-on>Turn all folders on</button>' : ''}</div>`);
  }
}

// ---------- The html of the pieces ----------

const toolBtn = (d, label, title = '') => `<button data-g="${d}" tabindex="-1" ${title ? `title="${title}"` : ''}>${label}</button>`;

function sheetHead(item) {
  const r = R();
  const { g, ids } = item;
  const variant = g.kind !== 'copies';
  const why = variant && g.why?.length ? ': ' + g.why.map((w) => WHY_GROUP[w] || w).join(', ') : '';
  const weak = variant && g.why?.length && !g.strong ? (narrow ? ', weak' : ', a weak match') : '';
  const tip = (g.fingerprint ? `Compared byte for byte: identical. Fingerprint (MD5): ${g.fingerprint}` : GROUP[g.kind].tip) + why;
  const wiped = wipedGroups(r, [item]).length;
  const total = g.files.filter((id) => r.files.has(id)).length;
  const looked = r.reviewed.has(g.key) ? `<em class="looked" title="You looked at this group">${narrow ? icon('tick') : 'looked at'}</em>` : '';
  // The name gives way when there is little room; what comes after it does not.
  return `<span class="how" title="${esc(g.label + '\n' + tip)}"><b>${esc(g.label)}</b><em>${narrow ? GROUP[g.kind].chip : GROUP[g.kind].how}${weak}</em><em>${size(extraOf(r, ids))} extra</em>${ids.length < total ? `<em>${ids.length} of ${total}${tight ? '' : ' files'}</em>` : ''}${wiped ? `<em class="nokeep" title="No file is kept">${icon('warn')}${tight ? 'None kept' : 'No file is kept'}</em>` : ''}${looked}</span>
    <span class="tools">${toolBtn('compare', 'Compare')}${narrow ? '' : toolBtn('best', 'Best')}${tight ? '' : toolBtn('off', 'Unselect')}${variant && !narrow ? toolBtn('unrelated', 'Not related', 'These files have nothing to do with each other: never in one group again, in any job') : ''}${toolBtn('ignore', tight ? 'Ignore' : 'Ignore group', 'Hide this group. Bring it back under Exceptions')}${narrow || r.only ? '' : toolBtn('only', 'View group')}<button class="icon" data-g="more" tabindex="-1" aria-label="More for this group" title="More" aria-haspopup="true">${icon('dots')}</button></span>`;
}

function pairHead(p, open, extra) {
  const n = nf.format(p.groups.length);
  const openWords = tight ? (open ? 'Close pairs' : 'Open pairs') : `${open ? 'Close' : 'Open'} the ${n} pairs`;
  return `<span class="how" title="${n} files are in both folders, the same files, every byte"><b>${n} files ${tight ? 'twice' : 'are in both folders'}</b><em>${narrow ? 'Same files' : 'The same files, every byte'}</em><em>${size(extra)} extra</em></span>
    <span class="tools">${toolBtn('pair-open', openWords)}${narrow ? '' : toolBtn('pair-best', 'Best')}${tight ? '' : toolBtn('pair-off', 'Unselect')}${toolBtn('pair-ignore', 'Ignore', 'Hide these groups')}${narrow ? `<button class="icon" data-g="pair-more" tabindex="-1" aria-label="More for these groups" title="More" aria-haspopup="true">${icon('dots')}</button>` : ''}</span>`;
}
const sideMark = (r, ids) => {
  const marks = new Set(ids.map((id) => r.marks.get(id)));
  return marks.size === 1 ? [...marks][0] : 'mixed';
};
function dirRow(p, side) {
  const r = R();
  const ids = p.sides[side];
  const m = sideMark(r, ids);
  const files = ids.map((id) => r.files.get(id));
  const exts = new Set(files.map((f) => f.ext));
  const newest = Math.max(...files.map((f) => f.modified));
  const key = `d:${p.key}:${side}`;
  const label = m === 'mixed' ? 'Mixed' : m === 'keep' ? 'Keep' : m === 'remove' ? 'Remove' : 'Undecided';
  return `<div class="frow ${m === 'mixed' ? '' : m} ${r.cur === key ? 'cur' : ''}" data-side="${side}" data-k="${esc(key)}">
    <button class="mk" data-do="side" tabindex="-1">${icon(m === 'keep' ? 'tick' : m === 'remove' ? 'cross' : 'off')}<span>${label}</span></button>
    <span class="c-nm" title="${esc(p.dirs[side])}">${esc(p.dirs[side])}</span><span class="c-dir"><bdi>${many(ids.length, 'file')}</bdi></span>
    <span class="c-sz">${size(files.reduce((a, f) => a + f.size, 0))}</span><span class="c-mo">${day(newest)}</span><span class="c-ty">${exts.size === 1 ? esc([...exts][0]) : ''}</span><span class="c-fr"></span>
    <span class="c-wy">${files.some((f) => f.away) ? 'drive not there' : p.dirs[0].slice(0, 2).toLowerCase() !== p.dirs[1].slice(0, 2).toLowerCase() && side ? 'on another drive' : ''}</span></div>`;
}
function bothHtml(p) {
  const r = R();
  const [a, b] = [sideMark(r, p.sides[0]), sideMark(r, p.sides[1])];
  const btn = (d, label, on) => `<button data-g="${d}" tabindex="-1" class="${on ? 'on' : ''}" aria-pressed="${on}" title="${esc(label)}"><span>${esc(label)}</span></button>`;
  const say = a === 'keep' && b === 'keep' ? 'Nothing goes. Both folders stay as they are.' : a === 'mixed' ? 'You chose per pair.' : a === 'remove' && b === 'remove' ? 'Both go. No copy stays.' : a && b ? 'The copies in the other folder go.' : 'The other folder’s copies go. Keep both if it is a backup.';
  return `${btn('side-a', 'Keep ' + p.dirs[0], a === 'keep' && b === 'remove')}${btn('side-b', 'Keep ' + p.dirs[1], b === 'keep' && a === 'remove')}${btn('side-both', 'Keep both', a === 'keep' && b === 'keep')}<span>${say}</span>`;
}
function oldHead(g, folded) {
  const r = R();
  const going = g.items.filter((o) => r.marks.get(o.file) === 'remove').length;
  const title = groupHead(r, g.key);
  return `<button class="icon plain" data-g="fold" tabindex="-1" aria-expanded="${!folded}" aria-label="${folded ? 'Unfold' : 'Fold'}" title="${folded ? 'Unfold' : 'Fold'}">${icon(folded ? 'right' : 'down')}</button>
    <span class="how" title="${esc(title)}"><b>${esc(title)}</b><em>${many(g.items.length, 'file')}, ${size(g.bytes)}</em>${going ? `<em>${nf.format(going)} to remove</em>` : ''}</span>
    <span class="tools">${toolBtn('old-remove', 'Remove all')}${toolBtn('old-keep', 'Keep all')}${toolBtn('old-off', 'Unselect')}</span>`;
}

// What differs between the names of a group stands out.
const tokens = (x) => x.match(/\d+|[a-z]+|[^a-z\d]/gi) || [];
function nameHtml(name, names) {
  if (!names || names.length < 2 || new Set(names).size < 2) return esc(name);
  const all = names.map(tokens);
  const v = tokens(name);
  let hit;
  if (new Set(all.map((t) => t.length)).size === 1) hit = v.map((t, k) => all.some((x) => x[k] !== t));
  else {
    let s = 0;
    while (all.every((t) => t[s] !== undefined && t[s] === all[0][s])) s++;
    let e = 0;
    while (all.every((t) => t.length - e > s && t[t.length - 1 - e] === all[0][all[0].length - 1 - e])) e++;
    hit = v.map((t, k) => k >= s && k < v.length - e);
  }
  if (hit.filter(Boolean).length / v.length > 0.6) return esc(name);
  return v.map((t, k) => (hit[k] ? `<strong>${esc(t)}</strong>` : esc(t))).join('').replace(/<\/strong><strong>/g, '');
}

// Why a file is where it is.
function whyOf(r, f, item) {
  const signals = r.oldOf.has(f.id) ? byStrength(r.oldOf.get(f.id).signals).map((s) => REASON[s.type].text(s)) : [];
  if (!item) return signals.join(', ');
  const g = item.g;
  const said = [];
  if (g.kind === 'versions' && g.newestFirst?.length) said.push(g.newestFirst[0] === f.id ? 'newest' : 'older');
  if (Select.hasCopyMark(f.name)) said.push('copy mark in the name');
  return [...said, ...signals].join(', ');
}

// What the mark button says, and why a file cannot change.
function stateOfFile(r, f) {
  if (r.marks.isLocked(f.id)) return { icon: 'lock', label: 'Keep', cant: 'This file is locked.' };
  if (f.away) return { cant: 'This file is on a drive that is not there.' };
  if (r.stuck.has(f.id)) return { cant: 'A file in its group is on a drive that is not there, so the group is left alone.' };
  if (f.kept) return { icon: 'lock', label: 'Kept', cant: 'This file is on your kept list (see Exceptions).' };
  if (isProtected(f)) return { icon: 'lock', label: 'Protected', cant: 'This file is protected (see Exceptions).' };
  return {};
}

function rowHtml(id, item, key, oldKey) {
  const r = R();
  const f = r.files.get(id);
  const m = r.marks.get(id);
  const st = stateOfFile(r, f);
  const lock = st.label && st.icon === 'lock';
  const label = lock ? st.label : m === 'keep' ? 'Keep' : m === 'remove' ? 'Remove' : 'Undecided';
  const mates = item ? item.ids.map((x) => r.files.get(x)) : null;
  const differs = (get) => (mates && new Set(mates.map(get)).size > 1 ? 'more' : '');
  const most = (get) => (differs(get) && get(f) === Math.max(...mates.map(get)) ? 'more' : '');
  const picked = r.picked.has(id);
  const why = whyOf(r, f, item);
  const dense3 = density() === 3;
  const act = (d, i, t) => `<button data-do="${d}" tabindex="-1" title="${t}" aria-label="${t}">${icon(i)}</button>`;
  const more = details() ? `<span class="c-dt">Created ${day(f.created)}, last used ${day(f.touched)}${item?.g.fingerprint ? ', MD5 ' + item.g.fingerprint : ''}</span>` : '';
  const aside = item && !fittingIds(r).has(id);
  return `<div class="frow file ${m} ${aside ? 'aside' : ''} ${picked ? 'picked' : ''} ${r.cur === key ? 'cur' : ''}" data-f="${id}" data-k="${esc(key)}">
    <button class="mk ${m || lock ? '' : 'blank'}" data-do="mark" tabindex="-1" aria-label="${label}, ${esc(f.name)}" ${st.cant ? `title="${esc(st.cant)}"` : ''}>${icon(lock ? 'lock' : m === 'keep' ? 'tick' : m === 'remove' ? 'cross' : 'off')}<span>${label}</span></button>
    <span class="c-nm" title="${esc(f.path)}"><span ${item ? 'data-do="name"' : ''}>${nameHtml(f.name, mates?.map((x) => x.name))}</span>${f.away ? '<span class="tag warn">drive not there</span>' : ''}${isProtected(f) ? '<span class="tag">protected</span>' : ''}${f.new ? '<span class="tag" title="Not there at the scan before">new</span>' : ''}</span>
    <span class="c-dir ${differs((x) => x.dir)}" title="${esc(f.dir)}"><bdi>${esc(f.dir)}</bdi></span>
    <span class="c-sz ${most((x) => x.size)}">${size(f.size)}</span><span class="c-mo ${most((x) => x.modified)}" title="${esc(fullDate(f.modified))}">${day(f.modified)}</span>
    <span class="c-ty ${differs((x) => x.ext)}" title="${esc(KIND_LABEL[f.kind] || f.kind)}">${esc(f.ext)}</span>
    <span class="c-fr ${f.origin ? differs((x) => x.origin) : 'nil'}" title="${esc(f.originDetail || (f.origin ? f.origin : 'Windows kept no download mark for this file'))}">${esc(f.origin || 'unknown')}</span>
    <span class="c-wy" title="${esc(why)}">${esc(why)}</span>${more}
    <span class="acts">${act('lock', 'lock', r.marks.isLocked(id) ? 'Unlock' : 'Keep and lock')}${item ? act('compare', 'compare', 'Compare') : ''}${act('open', 'open', 'Open')}${act('folder', 'folder', 'Show in Explorer')}${dense3 ? '' : act('off', 'off', 'Unselect')}${act('menu', 'dots', 'More for this file')}</span>
    <button class="pbox" data-do="pick" tabindex="-1" role="checkbox" aria-checked="${picked}" title="Pick" aria-label="Pick ${esc(f.name)}">${icon('tick')}</button></div>`;
}

// ---------- Choosing ----------

// A choice by hand in a group means you looked at it.
function lookAt(r, ids) {
  const added = [];
  for (const id of ids) for (const g of r.groupsOf.get(id) || []) {
    if (!r.reviewed.has(g.key)) { r.reviewed.add(g.key); added.push(g.key); }
  }
  return added;
}
// [[id, verb], …] chosen by hand in a group or a row.
function chooseByHand(pairs, words) {
  const r = R();
  const added = lookAt(r, pairs.map((p) => p[0]));
  const res = r.marks.choose(pairs, () => added.forEach((k) => r.reviewed.delete(k)));
  // Nothing changed means nothing to undo.
  changed(words && !res.changed ? 'Nothing changed' : words);
  return res;
}

const filePieces = () => wallList.pieces.filter((p) => p.id !== undefined);

// Keep or Remove, whichever the file is not. With Shift: the same for everything since the last one.
function flip(id, item, key, range) {
  const r = R();
  const f = r.files.get(id);
  const st = stateOfFile(r, f);
  const m = r.marks.get(id);
  const next = m === 'keep' ? 'remove' : m === 'remove' ? 'keep' : item || r.groupsOf.has(id) ? 'keep' : 'remove';
  if (r.marks.isLocked(id) || f.away || (st.cant && next === 'remove')) return toast(st.cant);
  let ids = [id];
  if (range && r.anchor) {
    const rows = filePieces();
    const a = rows.findIndex((p) => p.key === r.anchor), b = rows.findIndex((p) => p.key === key);
    if (a >= 0 && b >= 0) ids = rows.slice(Math.min(a, b), Math.max(a, b) + 1).map((p) => p.id);
  }
  // A range takes the mark the clicked row gets.
  r.anchor = key;
  chooseByHand(ids.map((x) => [x, next]));
}

function pick(id, key, range) {
  const r = R();
  const on = !r.picked.has(id);
  let ids = [id];
  if (range && r.anchor) {
    const rows = filePieces();
    const a = rows.findIndex((p) => p.key === r.anchor), b = rows.findIndex((p) => p.key === key);
    if (a >= 0 && b >= 0) ids = rows.slice(Math.min(a, b), Math.max(a, b) + 1).map((p) => p.id);
  }
  for (const x of ids) on ? r.picked.add(x) : r.picked.delete(x);
  r.anchor = key;
  wallList.draw();
  drawPick();
}

const toggleLock = (id) => {
  const r = R();
  chooseByHand([[id, r.marks.isLocked(id) ? 'unlock' : 'lock']], r.marks.isLocked(id) ? 'Unlocked' : 'Kept and locked');
};
const openFile = (id) => invoke('open_file', { path: R().files.get(id).path }).catch(fail);
const showFile = (id) => invoke('show_in_folder', { path: R().files.get(id).path }).catch(fail);

function fileMenu(from, id, item) {
  const r = R();
  const f = r.files.get(id);
  menu(from, [
    ['Open', () => openFile(id)],
    ['Show in Explorer', () => showFile(id)],
    ['Compare', () => openCompare(item.g.key), { disabled: !item }],
    [r.marks.isLocked(id) ? 'Unlock' : 'Keep and lock', () => toggleLock(id), { disabled: !!f.away }],
    ['Unselect', () => chooseByHand([[id, 'off']], 'Unselected')],
    null,
    ['Never suggest this file again', () => keepFiles([id]), { disabled: f.kept }],
    ['Turn this folder off', () => { setFolder(f.dir, false); toast(`${f.dir} is off: it counts as not scanned.`, { label: 'Turn on', run: () => setFolder(f.dir, true) }); }],
    ['Protect this folder', async () => {
      await addProtect(f.dir + '\\*');
      render();
      toast(`Protected: nothing in ${f.dir} can be removed. See Exceptions.`);
    }],
  ]);
}

function ignoreGroups(items) {
  const r = R();
  const keys = items.map((x) => x.g.key).filter((k) => !r.ignored.has(k));
  if (!keys.length) return;
  for (const k of keys) r.ignored.add(k);
  // Marks of files that are now out of sight altogether go with them.
  const gone = items.flatMap((x) => x.ids).filter((id) => !r.oldOf.has(id) && (r.groupsOf.get(id) || []).every((g) => r.ignored.has(g.key)) && !r.marks.isLocked(id));
  const res = r.marks.hand(gone, 'off');
  const redo = () => { r.view = null; r.only = null; queueSave(); drawWall(); drawReview(); };
  redo();
  toast(`${many(keys.length, 'group')} ignored for this job.`, {
    label: 'Undo',
    run: () => { for (const k of keys) r.ignored.delete(k); if (res.changed) r.marks.undo(); redo(); },
  });
}

// What the buttons on a group do, also from the keys.
function groupAct(item, what, from) {
  const r = R();
  const { g, ids } = item;
  const rule = (name) => {
    const added = lookAt(r, ids);
    const res = runRule(r, name, [item]);
    changed(res.left ? 'Nothing changed: the folder order does not decide here' : res.changed ? `${Select.QUICK.find((q) => q[0] === name)[1]} kept` : 'Nothing changed: choices made by hand stay');
    if (!res.changed && added.length) wallList.draw();
  };
  const all = (v, words) => chooseByHand(ids.filter((id) => fittingIds(r).has(id)).map((id) => [id, v]), words);
  if (what === 'compare') openCompare(g.key);
  else if (what === 'best') rule('best');
  else if (what === 'mine') rule('mine');
  else if (what === 'off') all('off', 'Unselected');
  else if (what === 'keepall') all('keep', 'All kept');
  else if (what === 'ignore') ignoreGroups([item]);
  else if (what === 'unrelated') sayRelation(ids, 'unrelated');
  else if (what === 'only') { r.only = item; drawWall(true); drawReview(); }
  else if (what === 'more') {
    menu(from, ['Keep one', ...Select.QUICK.map(([k, label]) => [label, () => rule(k)]), null,
      ['Keep all', () => all('keep', 'All kept')], ['Remove all', () => all('remove', 'All marked remove'), { danger: true }], null,
      ['Unselect', () => all('off', 'Unselected')], ['View group', () => groupAct(item, 'only'), { disabled: !!r.only }],
      ...(g.kind === 'copies' ? [] : [null, 'These files are, in every job', ['Not related', () => sayRelation(ids, 'unrelated')], ['Known variants', () => sayRelation(ids, 'variants')], null]),
      [r.reviewed.has(g.key) ? 'Mark as not looked at' : 'Mark as looked at', () => toggleLooked(g)]]);
  }
}
function toggleLooked(g) {
  const r = R();
  r.reviewed.has(g.key) ? r.reviewed.delete(g.key) : r.reviewed.add(g.key);
  queueSave();
  wallList.draw();
  drawReview();
}

const chooseSides = (p, a, b, words) => chooseByHand([...p.sides[0].map((id) => [id, a]), ...p.sides[1].map((id) => [id, b])], words);
function flipSide(p, side) {
  const next = sideMark(R(), p.sides[side]) === 'keep' ? 'remove' : 'keep';
  chooseByHand(p.sides[side].map((id) => [id, next]), `${p.dirs[side]}: ${next}`);
}

function sheetClick(piece, what, from) {
  const r = R();
  if (piece.pair) {
    const p = piece.pair;
    if (what === 'pair-open') { r.openPairs.has(p.key) ? r.openPairs.delete(p.key) : r.openPairs.add(p.key); drawWall(); }
    else if (what === 'pair-best') { lookAt(r, p.sides.flat()); const res = runRule(r, 'best', p.groups); changed(res.changed ? 'Best kept' : 'Nothing changed'); }
    else if (what === 'pair-more') menu(from, [['Best', () => sheetClick(piece, 'pair-best')], ['Unselect', () => sheetClick(piece, 'pair-off')]]);
    else if (what === 'pair-off') chooseSides(p, 'off', 'off', 'Unselected');
    else if (what === 'pair-ignore') ignoreGroups(p.groups);
    else if (what === 'side-a') chooseSides(p, 'keep', 'remove', `Kept ${p.dirs[0]}`);
    else if (what === 'side-b') chooseSides(p, 'remove', 'keep', `Kept ${p.dirs[1]}`);
    else if (what === 'side-both') chooseSides(p, 'keep', 'keep', 'Both kept');
  } else if (piece.old) {
    const g = piece.old;
    if (what === 'fold') { r.folded.has(g.key) ? r.folded.delete(g.key) : r.folded.add(g.key); drawWall(); return; }
    const v = what.slice(4);
    const res = r.marks.hand(g.items.map((o) => o.file), v);
    changed(res.changed ? `${VERB_SAID[v]}: ${many(g.items.length - res.skipped, 'file')}` : 'Nothing changed');
  } else groupAct(piece.item, what, from);
}

// ---------- Mouse ----------

let nameTimer = null;
function wireWall(wall) {
  const pieceOf = (el) => wallList.piece(Number(el.closest('.pc').dataset.p));
  wall.addEventListener('click', (e) => {
    if (e.target.closest('[data-clear-all]')) return clearFilters();
    if (e.target.closest('[data-dirs-on]')) return allFoldersOn();
    if (!e.target.closest('.pc')) return;
    const r = R();
    const piece = pieceOf(e.target);
    const by = e.target.closest('[data-by]');
    if (by) { r.groupBy = by.dataset.by; r.folded.clear(); queueSave(); drawWall(); return; }
    const g = e.target.closest('[data-g]');
    if (g) return sheetClick(piece, g.dataset.g, g);
    const row = e.target.closest('.frow');
    if (!row) return;
    wall.focus({ preventScroll: true });
    r.cur = piece.key;
    const what = e.target.closest('[data-do]')?.dataset.do;
    if (piece.side !== undefined) return flipSide(piece.pair, piece.side);
    const id = piece.id;
    if (what === 'pick') return pick(id, piece.key, e.shiftKey);
    if (what === 'menu') return fileMenu(e.target.closest('button'), id, piece.item);
    if (what === 'lock') return toggleLock(id);
    if (what === 'open') return openFile(id);
    if (what === 'folder') return showFile(id);
    if (what === 'off') return chooseByHand([[id, 'off']], 'Unselected');
    if (what === 'compare') return openCompare(piece.item.g.key);
    // The second click of a double-click is not a choice.
    if (e.detail > 1) return;
    // A click on the name compares, unless a second click makes it a double-click.
    if (what === 'name' && !e.shiftKey) {
      wallList.draw();
      clearTimeout(nameTimer);
      nameTimer = setTimeout(() => openCompare(piece.item.g.key), 260);
      return;
    }
    r.flipped = stateOfFile(r, r.files.get(id)).cant ? null : r.marks.depth;
    flip(id, piece.item, piece.key, e.shiftKey);
  });
  wall.addEventListener('dblclick', (e) => {
    const row = e.target.closest('.frow.file');
    if (!row || e.target.closest('button')) return;
    clearTimeout(nameTimer);
    const r = R();
    // The first click flipped the mark: take that back.
    if (e.target.closest('[data-do=name]') === null && r.flipped !== null && r.marks.depth > 0) { r.marks.undo(); changed(); }
    openFile(Number(row.dataset.f));
  });
  wall.addEventListener('contextmenu', (e) => {
    const row = e.target.closest('.frow.file');
    if (!row) return;
    e.preventDefault();
    const piece = pieceOf(row);
    R().cur = piece.key;
    wallList.draw();
    fileMenu({ x: e.clientX, y: e.clientY }, piece.id, piece.item);
  });
}

// ---------- The pick bar ----------

function drawPick() {
  const r = R();
  const bar = $('#pickbar');
  const ids = [...r.picked].filter((id) => r.files.has(id) && shownIds(r).has(id));
  bar.hidden = !ids.length;
  if (!ids.length) return;
  bar.innerHTML = `<b>${nf.format(ids.length)} picked</b><button data-b="compare" ${ids.length > 1 ? '' : 'disabled'}>Compare</button><button data-b="keep">Keep</button><button data-b="remove">Remove</button><button data-b="off">Unselect</button><button data-b="lock">Lock</button><button data-b="unrelated" ${ids.length > 1 ? '' : 'disabled'} title="The picked files have nothing to do with each other: never in one group again, in any job">Not related</button><span class="ps">${size(ids.reduce((a, id) => a + r.files.get(id).size, 0))}</span><button class="icon" data-b="clear" aria-label="Clear picked" title="Clear (Esc)">${icon('cross')}</button>`;
  bar.onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const what = b.dataset.b;
    if (what === 'clear') return clearPicks();
    if (what === 'compare') return openCompare(null, ids);
    if (what === 'unrelated') return sayRelation(ids, 'unrelated');
    chooseByHand(ids.map((id) => [id, what]), `${VERB_SAID[what]}: ${many(ids.length, 'picked file')}`);
  };
}
function clearPicks() {
  R().picked.clear();
  if (R().F.picked) return setFilter(() => {});
  wallList.draw();
  drawPick();
}

// ---------- Keys ----------

function focusNameFilter() {
  if (!wallList) return;
  if (!panelOpen) togglePanel();
  togglePane('show', true);
  fitPanes();
  $('#f-text').focus();
  $('#f-text').select();
}

// Moves to the next row `ok` accepts, going `d` (1 or -1) from the current one.
function moveTo(ok, d, wrap) {
  const r = R();
  const list = wallList.pieces;
  const from = list.findIndex((p) => p.key === r.cur);
  for (let k = 1; k <= list.length; k++) {
    let i = from < 0 ? (d > 0 ? k - 1 : list.length - k) : from + d * k;
    if (i < 0 || i >= list.length) { if (!wrap) return false; i = (i + list.length) % list.length; }
    if (list[i].key && ok(list[i], list[from])) {
      r.cur = list[i].key;
      wallList.reveal(i);
      return true;
    }
  }
  return false;
}
// The first row of the next or previous group.
function jumpGroup(d, ok = () => true) {
  const groupOf = (p) => p?.group;
  const firstOfGroup = (p) => {
    const list = wallList.pieces;
    const i = list.indexOf(p);
    for (let k = i - 1; k >= 0; k--) if (list[k].key) return groupOf(list[k]) !== groupOf(p);
    return true;
  };
  return moveTo((p, cur) => (!cur || groupOf(p) !== groupOf(cur)) && firstOfGroup(p) && ok(p), d, true);
}

function reviewKey(e) {
  if (!wallList) return;
  const r = R();
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  const done = () => e.preventDefault();
  if (e.ctrlKey || e.metaKey) {
    if (k === 'z') { done(); undoStep(); }
    else if (k === 'a') { done(); for (const id of fittingIds(r)) r.picked.add(id); wallList.draw(); drawPick(); }
    return;
  }
  if (e.altKey) return;
  const onButton = e.target.matches('button');
  const cur = wallList.pieces.find((p) => p.key === r.cur);
  const item = cur?.item;
  if (k === 'ArrowDown' || k === 'ArrowUp') { done(); moveTo(() => true, k === 'ArrowDown' ? 1 : -1); $('#wall').focus({ preventScroll: true }); }
  else if (k === ' ' && !onButton && cur) { done(); cur.side !== undefined ? flipSide(cur.pair, cur.side) : flip(cur.id, item, cur.key); }
  else if (k === 'Enter' && !onButton && cur) { done(); if (item) openCompare(item.g.key); else if (cur.pair) openCompare(cur.pair.groups[0].g.key); else openFile(cur.id); }
  else if (k === 'x' && cur?.id !== undefined) pick(cur.id, cur.key);
  else if (k === 'l' && cur?.id !== undefined) toggleLock(cur.id);
  else if (k === 'z') undoStep();
  else if (k === 'j') { jumpGroup(1); }
  else if (k === 'k') { jumpGroup(-1); }
  else if (k === 'n') { if (!jumpGroup(1, (p) => p.item && !r.reviewed.has(p.item.g.key))) toast('Every group shown has been looked at.'); }
  else if (k === 'r' && item) toggleLooked(item.g);
  else if (/^[1-9]$/.test(k) && item) {
    const target = item.ids[Number(k) - 1];
    if (target === undefined) return;
    chooseByHand(item.ids.filter((id) => id === target || fittingIds(r).has(id)).map((id) => [id, id === target ? 'keep' : 'remove']), `Kept ${r.files.get(target).name}`);
  } else if (k === 'a' && item) groupAct(item, 'mine');
  else if (k === 'u' && item) groupAct(item, 'keepall');
  else if (k === 'i' && item) groupAct(item, 'ignore');
  else if (k === 'f') togglePanel();
  else if (k === 'Delete') { done(); goTo('goes'); }
  else if (k === 'Escape') {
    if (r.picked.size) clearPicks();
    else if (r.only) { r.only = null; drawWall(true); drawReview(); }
  }
}
