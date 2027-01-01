// Compare: two or three files side by side, with the facts the app has about them.
'use strict';

// {key: the group compared (null for picked files), ids, side: the files on screen, want, trail}
let cmp = null;
let onlyDiff = false;
let wantSides = 2;

const compareGroups = () => sheets(R()).flatMap((s) => (s.pair ? s.pair.groups : [s.item]));
const cmpItem = () => (cmp.key === null ? null : compareGroups().find((x) => x.g.key === cmp.key));

function openCompare(key, ids) {
  const back = document.activeElement;
  cmp = { key, ids: ids || null, side: [], trail: [], back };
  if (!ids) {
    const item = cmpItem();
    if (!item) return;
    cmp.ids = item.ids;
  }
  if (cmp.ids.length < 2) { cmp = null; return toast('Only one file of this group is shown.'); }
  startSides();
  $('#toast').hidden = true;
  $('#compare').hidden = false;
  drawCompare();
  $('#c-stage').focus();
}
function startSides() {
  const m = R().marks;
  const sorted = [...cmp.ids].sort((a, b) => (m.get(b) === 'keep') - (m.get(a) === 'keep'));
  cmp.side = sorted.slice(0, Math.min(Math.max(2, wantSides), 3));
}
function closeCompare(quiet) {
  if (!cmp) return;
  const first = cmp.side[0];
  cmp = null;
  $('#compare').hidden = true;
  $('#compare').innerHTML = '';
  if (quiet || S.page !== 'review' || !wallList) return;
  const r = R();
  const i = wallList.pieces.findIndex((p) => p.id === first);
  if (i >= 0) { r.cur = wallList.pieces[i].key; wallList.reveal(i, true); }
  $('#wall').focus({ preventScroll: true });
  drawReview();
}

function stepGroup(d) {
  const all = compareGroups();
  const i = all.findIndex((x) => x.g.key === cmp.key);
  let j = i + d;
  while (j >= 0 && j < all.length && all[j].ids.length < 2) j += d;
  if (j < 0) return;
  if (j >= all.length) { closeCompare(); toast('That was the last group.'); return; }
  cmp.key = all[j].g.key;
  cmp.ids = all[j].ids;
  startSides();
  drawCompare();
}

const snapshot = () => cmp.trail.push({ key: cmp.key, ids: cmp.ids, side: [...cmp.side] });

// "Left is better" and "Keep both": the chosen side is kept, the other shown ones go.
function judge(k) {
  snapshot();
  const before = R().marks.depth;
  chooseByHand(cmp.side.map((id, i) => [id, k === 'all' || i === k ? 'keep' : 'remove']));
  cmp.trail[cmp.trail.length - 1].marked = R().marks.depth > before;
  const m = R().marks;
  const rest = cmp.ids.filter((id) => !m.get(id) && !cmp.side.includes(id) && m.canRemove(id));
  if (k !== 'all' && rest.length) {
    cmp.side = [cmp.side[k], ...rest].slice(0, cmp.side.length);
    return drawCompare();
  }
  if (cmp.key === null) return drawCompare();
  stepGroup(1);
}
function flipSideMark(i) {
  const id = cmp.side[i];
  const r = R();
  const st = stateOfFile(r, r.files.get(id));
  const next = r.marks.get(id) === 'keep' ? 'remove' : 'keep';
  if (r.marks.isLocked(id) || r.files.get(id).away || (st.cant && next === 'remove')) return toast(st.cant);
  snapshot();
  chooseByHand([[id, next]]);
  cmp.trail[cmp.trail.length - 1].marked = true;
  drawCompare();
}
function compareUndo() {
  const s = cmp.trail.pop();
  if (!s) return;
  if (s.marked) undoStep();
  Object.assign(cmp, { key: s.key, ids: s.ids, side: s.side });
  drawCompare();
}

const versionOf = (name) => (name.match(/\d+(?:\.\d+)+/) || name.match(/(?<![a-z\d])v?\d{3,4}(?=[-_ ][a-z]|\.[a-z])/i) || [''])[0];

// [label, value to compare (undefined: nothing known), what is written, what is said beside it]
function facts(r, item) {
  const g = item?.g;
  const signals = (f) => (r.oldOf.has(f.id) ? byStrength(r.oldOf.get(f.id).signals).map((s) => REASON[s.type].text(s)).join(', ') : undefined);
  return [
    g?.kind === 'versions' && ['Version', (f) => versionOf(f.name) || undefined, null, (f) => (g.newestFirst?.[0] === f.id ? 'newest' : '')],
    ['Size', (f) => f.size, (f) => size(f.size), (f, fs) => { const lo = Math.min(...fs.map((x) => x.size)); return f.size > lo ? size(f.size - lo) + ' larger' : ''; }],
    ['Modified', (f) => f.modified || undefined, (f) => day(f.modified), (f, fs) => (f.modified === Math.max(...fs.map((x) => x.modified)) ? 'latest' : '')],
    ['Created', (f) => f.created || undefined, (f) => day(f.created)],
    ['Last used', (f) => f.touched || undefined, (f) => ago(f.touched)],
    ['Folder', (f) => f.dir],
    ['Type', (f) => f.ext || undefined, (f) => `${f.ext}, ${KIND_ONE[f.kind] || f.kind}`],
    ['From', (f) => f.origin || undefined],
    g?.kind === 'copies' && g.fingerprint && ['Content', () => g.fingerprint, () => `MD5 ${g.fingerprint.slice(0, 8)}…${g.fingerprint.slice(-4)}`],
    ['Why old', signals],
  ].filter(Boolean);
}

function drawCompare() {
  const r = R();
  const item = cmpItem();
  const all = compareGroups();
  const index = item ? all.findIndex((x) => x.g.key === cmp.key) : -1;
  const files = cmp.side.map((id) => r.files.get(id));
  const n = files.length;
  const three = n === 3;
  const names = three ? ['Left', 'Middle', 'Right'] : ['Left', 'Right'];
  const rows = facts(r, item).map(([label, value, write, beside]) => {
    const values = files.map(value);
    if (values.every((v) => v === undefined || v === '')) return null;
    const differs = new Set(values).size > 1;
    return differs || !onlyDiff ? { label, values, write, beside, differs } : null;
  }).filter(Boolean);
  const differences = rows.filter((x) => x.differs).length + (new Set(files.map((f) => f.name)).size > 1 ? 1 : 0);
  const labelOf = (id) => { const st = stateOfFile(r, r.files.get(id)); return st.icon === 'lock' ? st.label : { keep: 'Keep', remove: 'Remove', '': 'Undecided' }[r.marks.get(id)]; };
  const say = (k) => `<button class="go" data-c="judge" data-s="${k}">${three ? names[k] + ' is best' : k ? 'Right is better <kbd>→</kbd>' : '<kbd>←</kbd> Left is better'}</button>`;
  const both = `<button data-c="all"><kbd>↑</kbd> Keep ${three ? 'all three' : 'both'}</button>`;
  const cap = (k) => {
    const f = files[k];
    const m = r.marks.get(f.id);
    return `<div class="c-cap ${m}"><button class="mk" data-c="flip" data-s="${k}" title="Switch keep and remove">${icon(m === 'keep' ? 'tick' : m === 'remove' ? 'cross' : 'off')}${labelOf(f.id)}</button><div title="${esc(f.path)}"><div>${esc(f.name)}</div><p>${size(f.size)}, ${day(f.modified)}</p></div>${three ? say(k) : ''}</div>`;
  };
  const span = `style="grid-row:1/span ${rows.length + 1}"`;
  $('#compare').innerHTML = `<header><button data-c="close">${icon('left')}Back</button><b>${item ? `Group ${nf.format(index + 1)} of ${nf.format(all.length)}` : many(cmp.ids.length, 'picked file')}</b><span>${item ? GROUP[item.g.kind].how : ''}</span>
      <div class="c-tools">${three ? both : ''}<button data-c="undo" ${cmp.trail.length ? '' : 'disabled'}>${icon('undo')}Undo</button><span class="seg"><button data-c="two" class="${wantSides === 2 ? 'on' : ''}" aria-pressed="${wantSides === 2}">Two</button><button data-c="three" class="${wantSides === 3 ? 'on' : ''}" aria-pressed="${wantSides === 3}">Three</button></span><button data-c="swap">Swap</button><button data-c="diff" class="${onlyDiff ? 'on' : ''}" aria-pressed="${onlyDiff}">Only differences</button></div></header>
    <div id="c-stage" tabindex="0"><div class="facts" style="--n:${n}"><div class="f-l" ${span}><i>${many(differences, 'difference')}</i>${rows.map((x) => `<span class="${x.differs ? 'df' : ''}">${x.label}</span>`).join('')}</div>
      ${files.map((f, k) => `<div class="f-c ${r.marks.get(f.id)}" ${span}><h2>${icon('file')}<span>${nameHtml(f.name, files.map((x) => x.name))}</span></h2>${rows.map((x) => {
        const words = x.values[k] === undefined || x.values[k] === '' ? 'none' : x.write ? x.write(f) : x.values[k];
        const note = x.differs && x.beside ? x.beside(f, files) : '';
        return `<span class="${x.differs ? 'df' : ''}" title="${esc(words)}"><b>${esc(words)}</b>${note ? `<em>${esc(note)}</em>` : ''}</span>`;
      }).join('')}</div>`).join('')}</div></div>
    <div class="c-caps">${three ? [0, 1, 2].map(cap).join('') : cap(0) + say(0) + both + say(1) + cap(1)}</div>
    <footer><button data-c="prev" ${index > 0 ? '' : 'disabled'}>${icon('left')}Previous group</button><div class="c-strip">${cmp.ids.slice(0, 40).map((id) => {
      const f = r.files.get(id);
      const at = cmp.side.indexOf(id);
      return `<button data-i="${id}" class="${r.marks.get(id)} ${at >= 0 ? 'on' : ''}" title="${esc(f.path)}"><s><b>${esc(f.name)}</b><em>${size(f.size)}, ${day(f.modified)}</em></s><span>${at >= 0 ? names[at] : '&nbsp;'}</span></button>`;
    }).join('')}</div><button data-c="next" ${item ? '' : 'disabled'}>Next group${icon('right')}</button></footer>`;

  $('#compare').onclick = (e) => {
    const strip = e.target.closest('[data-i]');
    if (strip) {
      const id = Number(strip.dataset.i);
      if (!cmp.side.includes(id)) { cmp.side[cmp.side.length - 1] = id; drawCompare(); }
      return;
    }
    const b = e.target.closest('[data-c]');
    if (!b) return;
    const what = b.dataset.c;
    ({
      close: () => closeCompare(),
      undo: compareUndo,
      two: () => { wantSides = 2; startSides(); drawCompare(); },
      three: () => { wantSides = 3; startSides(); drawCompare(); if (cmp.ids.length < 3) toast('This group has two files. Three from the next group that has them.'); },
      swap: () => { cmp.side.push(cmp.side.shift()); drawCompare(); },
      diff: () => { onlyDiff = !onlyDiff; drawCompare(); },
      prev: () => stepGroup(-1),
      next: () => stepGroup(1),
      judge: () => judge(Number(b.dataset.s)),
      all: () => judge('all'),
      flip: () => flipSideMark(Number(b.dataset.s)),
    })[what]?.();
  };
}

function compareKey(e) {
  const k = e.key;
  const side = { ArrowLeft: 0, ArrowRight: cmp.side.length - 1, ArrowUp: 'all' }[k];
  if (side !== undefined) { e.preventDefault(); judge(side); }
  else if (k === 'Escape') closeCompare();
  else if (k === 'Enter' && !e.target.matches('button')) stepGroup(1);
  else if (k.toLowerCase() === 'z') { e.preventDefault(); compareUndo(); }
}
