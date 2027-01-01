// New scan: the folders of the job, what to find, and the bar that starts it.
'use strict';

let ruleOpen = false;

const deepEq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const clone = (x) => JSON.parse(JSON.stringify(x));
const allPresets = () => [...S.overview.presets, ...S.overview.userPresets];
const valuesOf = (j) => ({ findOld: j.findOld, findDupes: j.findDupes, settings: j.settings });

function presetStatus(j) {
  const p = allPresets().find((x) => x.id === j.preset);
  if (!p) return { p: null, changed: false };
  return { p, changed: !deepEq(valuesOf(j), { findOld: p.findOld, findDupes: p.findDupes, settings: p.settings }) };
}

const MIN_STEPS = [0, 1024, 10240, 102400, 1 << 20, 10 << 20, 100 << 20];
const MAX_STEPS = [0, 1 << 20, 10 << 20, 100 << 20, 1 << 30, 10 * 2 ** 30];
const nearest = (steps, v) => steps.reduce((bi, s, i) => (Math.abs(s - v) < Math.abs(steps[bi] - v) ? i : bi), 0);
const monthsText = (v) => `${v} month${v === 1 ? '' : 's'}`;
const LOOSENESS = ['Tightest', 'Tight', 'Normal', 'Loose', 'Loosest'];

// The sliders. `toUi` and `fromUi` map the setting to the slider position and back.
const SLIDERS = {
  untouchedMonths: { title: 'Unused for', tip: 'A file nobody opened or changed for this long counts as old.', min: 1, max: 36, toUi: (v) => v, fromUi: (u) => u, label: monthsText },
  archiveMonths: { title: 'Archives of', tip: 'Zip, 7z and rar files older than this count as old, even if opened lately.', min: 1, max: 36, toUi: (v) => v, fromUi: (u) => u, label: monthsText },
  looseness: { title: 'How loosely', tip: 'How loosely to match. Tight shows only variants that are nearly certain. Loose shows more, with more wrong matches between them.', min: 1, max: 5, toUi: (v) => v, fromUi: (u) => u, label: (v) => LOOSENESS[v - 1] },
  minSize: { title: 'Smallest', tip: 'Duplicates: leave out files smaller than this.', min: 0, max: MIN_STEPS.length - 1, toUi: (v) => nearest(MIN_STEPS, v), fromUi: (u) => MIN_STEPS[u], label: (v) => (v ? size(v) : 'Include all') },
  maxSize: { title: 'Largest', tip: 'Leave out files larger than this, like disk images.', min: 0, max: MAX_STEPS.length - 1, toUi: (v) => nearest(MAX_STEPS, v), fromUi: (u) => MAX_STEPS[u], label: (v) => (v ? size(v) : 'No limit') },
};
const slider = (key, v) => {
  const it = SLIDERS[key];
  const ui = it.toUi(v);
  return `<div class="field" title="${it.tip}"><span>${it.title}</span><div class="sl"><input type="range" data-key="${key}" min="${it.min}" max="${it.max}" value="${ui}" style="--at:${(ui - it.min) / (it.max - it.min)}" aria-label="${it.title}"><b>${it.label(v)}</b></div></div>`;
};

const toDateStr = (secs) => (secs ? dayFmt.format(secs * 1000) : '');
const fromDateStr = (s, end) => (s ? Math.floor(new Date(s + (end ? 'T23:59:59' : 'T00:00:00')).getTime() / 1000) : null);

// The rule in one sentence.
function ruleWords(j) {
  const st = j.settings;
  const find = [j.findOld && 'old downloads', j.findDupes && 'the same file twice', j.findDupes && st.compare !== 'easy' && 'variants'].filter(Boolean);
  let words = find.length > 1 ? find.slice(0, -1).join(', ') + ' and ' + find[find.length - 1] : find[0] || 'nothing yet';
  words = words[0].toUpperCase() + words.slice(1) + '.';
  if (j.findOld) words += ` Old is unused for ${monthsText(st.untouchedMonths)}, or an archive of ${monthsText(st.archiveMonths)}.`;
  if (j.findDupes && st.minSize) words += ` Duplicates from ${size(st.minSize)}.`;
  if (st.maxSize) words += ` Nothing over ${size(st.maxSize)}.`;
  if (st.extensions.length) words += ` Only ${st.extensions.join(', ')}.`;
  return words;
}

function presetsHtml(j) {
  const { p, changed } = presetStatus(j);
  const own = j.preset && S.overview.userPresets.some((x) => x.id === j.preset);
  return `<div class="presets"><span>Start from</span><div class="opts">${allPresets().map((x) => `<button data-pre="${esc(x.id)}" class="${x.id === j.preset ? 'on' : ''}" aria-pressed="${x.id === j.preset}" title="${esc(x.description || 'Your own preset')}">${esc(x.name)}</button>`).join('')}</div>
    ${p && changed ? '<span class="tag warn">changed</span><button class="link" data-back>Back to preset</button>' : ''}
    <span class="own">${own ? '<button data-pr="rename">Rename preset</button> <button data-pr="delete">Delete preset</button> ' : ''}<button data-pr="save">Save as preset…</button></span></div>`;
}

function rulesHtml(j) {
  const st = j.settings;
  const advanced = st.compare !== 'easy';
  const toggle = (attr, on, label, title = '') => `<button ${attr} class="${on ? 'on' : ''}" aria-pressed="${on}" ${title ? `title="${esc(title)}"` : ''}>${label}</button>`;
  const left = `<div><div class="field"><span>What to find</span><div class="opts">${toggle('data-find="findOld"', j.findOld, 'Old downloads', 'Unused, installed already, unpacked, replaced by a newer version')}${toggle('data-find="findDupes"', j.findDupes, 'Duplicates', 'The same file twice, and variants of one thing')}</div></div>
    ${j.findDupes ? `<div class="field"><span>Compare</span><div class="opts">${toggle('data-compare="easy"', !advanced, 'Easy', 'The same file twice, checked by MD5, whatever the name.')}${toggle('data-compare="advanced"', advanced, 'Advanced', 'Easy, plus variants: other versions, formats and builds, and names that are alike.')}</div></div>
      ${advanced ? slider('looseness', st.looseness) + `<div class="field"><span>Kinds</span><div class="opts">${Object.entries(GROUP).map(([k, g]) => toggle(`data-kind="${k}"`, st.kinds[k], k === 'copies' ? 'Same file' : g.chip, g.tip)).join('')}</div></div>` : ''}
      ${slider('minSize', st.minSize)}` : ''}
    ${slider('maxSize', st.maxSize)}</div>`;
  const right = `<div>${j.findOld ? slider('untouchedMonths', st.untouchedMonths) + slider('archiveMonths', st.archiveMonths) : ''}
    <div class="field" title="Only files dated between these. Leave empty for any date."><span>Dates</span><div><select data-set="dateBy" aria-label="Date to use"><option value="modified" ${st.dateBy === 'modified' ? 'selected' : ''}>Modified</option><option value="created" ${st.dateBy === 'created' ? 'selected' : ''}>Created</option></select><input type="date" data-date="dateFrom" value="${toDateStr(st.dateFrom)}" aria-label="From"><span>to</span><input type="date" data-date="dateTo" value="${toDateStr(st.dateTo)}" aria-label="To"></div></div>
    <div class="field" title="Like zip, 7z, exe. Empty means all files."><span>Extensions</span><input type="text" id="exts" placeholder="all, or for example exe, zip, pdf" value="${esc(st.extensions.join(', '))}" aria-label="Only these extensions"></div>
    <div class="field" title="Leaves out Windows, Program Files, ProgramData and the Recycle Bin at a drive root."><span>System</span><div><button class="sw" role="switch" data-skipsystem aria-checked="${st.skipSystem}"><i></i>Skip Windows system folders</button></div></div>
    <div class="field"><span>Skip list</span><div><button class="link" data-go="exceptions">${many(S.overview.skip.length, 'folder or pattern', 'folders and patterns')} never looked in</button></div></div></div>`;
  return `<div class="rules">${left}${right}</div>`;
}

// ---------- Folders ----------

const KIND_ORDER = (kinds) => Object.entries(kinds).sort((a, b) => b[1] - a[1]);
// What is in a folder, as far as the last scan says.
function folderFacts(j, path) {
  const folders = R().result?.stats.folders;
  return folders?.find((x) => x.path.toLowerCase() === path.toLowerCase());
}
function contentBar(facts) {
  const list = KIND_ORDER(facts.kinds || {}).map(([k, v]) => [k, typeof v === 'number' ? v : v.bytes]).filter(([, v]) => v > 0);
  const total = list.reduce((a, [, v]) => a + v, 0);
  if (!total) return '';
  // Five colours, then the rest as one.
  const top = list.slice(0, 5);
  const rest = list.slice(5).reduce((a, [, v]) => a + v, 0);
  if (rest) top.push(['other', rest]);
  return `<div class="kb">${top.map(([k, v], i) => `<i class="k${i}" style="flex:${Math.max(v / total, 0.012)}" title="${esc(KIND_LABEL[k] || k)}, ${size(v)}"></i>`).join('')}</div>
    <div class="kl">${top.slice(0, 4).map(([k, v], i) => `<span><i class="k${i}"></i>${esc(KIND_LABEL[k] || k)} <b>${size(v)}</b></span>`).join('')}</div>`;
}

function folderHtml(j) {
  return j.folders.map((f, i) => {
    const facts = folderFacts(j, f.path);
    return `<li draggable="true" data-i="${i}" class="${f.active ? '' : 'off'}">
      <span class="grab" title="Drag to change the order" aria-hidden="true">${icon('grip')}</span>
      <div class="f-t"><b title="${esc(f.path)}">${esc(f.path)}</b><em>${facts ? `${many(facts.files, 'file')}, ${size(facts.bytes)}` : f.active ? 'not scanned yet' : 'not active'}</em></div>
      <div class="f-bar">${facts && f.active ? contentBar(facts) : ''}</div>
      <div class="f-btns"><button class="sw" role="switch" data-rec aria-checked="${f.recursive}" title="Also look in the folders inside it"><i></i>Subfolders</button><button class="sw" role="switch" data-act aria-checked="${f.active}" title="Look in this folder"><i></i>Active</button>
        <button class="icon" data-up ${i ? '' : 'disabled'} title="Move up" aria-label="Move ${esc(f.path)} up">${icon('up')}</button><button class="icon" data-down ${i < j.folders.length - 1 ? '' : 'disabled'} title="Move down" aria-label="Move ${esc(f.path)} down">${icon('down')}</button>
        <button class="icon" data-show title="Show this folder" aria-label="Show ${esc(f.path)}">${icon('folder')}</button><button class="icon" data-rm title="Remove from the list, in every job" aria-label="Remove ${esc(f.path)}">${icon('cross')}</button></div></li>`;
  }).join('');
}

function scanBarHtml(j) {
  const r = R();
  const active = j.folders.filter((f) => f.active);
  if (r.scanning) {
    const pct = pctOf(r.progress);
    return `<div class="progress"><div aria-live="polite">${esc(progressText(r.progress))}</div><div class="bar ${pct == null ? 'busy' : ''}"><i style="width:${pct == null ? '' : pct + '%'}"></i></div></div><button data-stop>Stop</button>`;
  }
  const facts = active.map((f) => folderFacts(j, f.path)).filter(Boolean);
  const total = active.length ? many(active.length, 'folder') + (facts.length ? `, ${many(facts.reduce((a, x) => a + x.files, 0), 'file')}, ${size(facts.reduce((a, x) => a + x.bytes, 0))}` : '') : 'No active folders';
  const res = r.result;
  return `<span title="${res ? esc(fullDate(res.finishedAt)) : ''}">${res ? `Last scan ${ago(res.finishedAt)}` : 'Not scanned yet'}</span><span class="total">${total}</span>
    <button class="go" data-scan ${active.length ? '' : 'disabled'}>${res ? 'Scan again' : 'Start scan'}</button>`;
}
function updateScanBar() {
  const el = $('#scanbar');
  if (!el) return;
  const r = R();
  // While scanning only the text and bar move, so the Stop button keeps its hover.
  const bar = $('.bar', el);
  if (r.scanning && bar) {
    const pct = pctOf(r.progress);
    $('.progress > div', el).textContent = progressText(r.progress);
    bar.classList.toggle('busy', pct == null);
    bar.firstElementChild.style.width = pct == null ? '' : pct + '%';
    return;
  }
  // Start becomes Stop and back: the keyboard stays on whichever is there.
  const focused = el.contains(document.activeElement);
  el.innerHTML = scanBarHtml(job());
  if (focused) $('button', el)?.focus({ preventScroll: true });
}

async function refreshPicks() {
  const r = R();
  const result = r.result;
  if (!result) return;
  try {
    const picks = await invoke('job_picks', { id: r.id });
    // By index, so only for the result that was asked about.
    if (r.result !== result) return;
    result.groups.forEach((g, i) => { g.folderPick = picks[i] ?? null; });
  } catch (e) { /* the picks stay as they were */ }
}
async function reloadFolders() {
  await loadOverview(true);
  render();
  refreshPicks();
}

function renderScan(main) {
  const j = job();
  const active = j.folders.filter((f) => f.active).length;
  main.innerHTML = `<div class="newp-wrap"><div class="newp">
    <div class="jobline">${jobPickerButton()}<label class="muted" for="jobName">Job name</label><input type="text" id="jobName" value="${esc(j.name)}" maxlength="60"></div>
    <header class="f-head"><h1>Folders</h1><span>${active} of ${j.folders.length} active</span><button data-all="1" ${active === j.folders.length ? 'disabled' : ''}>All on</button><button data-all="" ${active ? '' : 'disabled'}>All off</button></header>
    <ol class="folders">${folderHtml(j)}<li class="add-f"><form>${icon('plus')}<textarea id="add-folder" rows="1" placeholder="Add a folder, or several separated by ; or on their own lines" spellcheck="false" aria-label="Add a folder"></textarea><button>Add</button><button type="button" data-browse>Browse…</button></form></li></ol>
    <p class="hint">Of identical files, the one from the folder highest in this list is kept. Drag to reorder.</p>
    <section class="rule"><button class="rule-h" data-rule aria-expanded="${ruleOpen}">${icon(ruleOpen ? 'down' : 'right')}<span>${esc(ruleWords(j))}</span><em>${ruleOpen ? 'Close' : 'Change'}</em></button>
      ${presetsHtml(j)}${ruleOpen ? rulesHtml(j) : ''}</section>
    </div><div class="end"><div id="scanbar">${scanBarHtml(j)}</div></div></div>`;
  wireScan(main, j);
}

// Draws the page again where it was.
function redrawScan(focus) {
  const top = $('.newp')?.scrollTop || 0;
  render();
  const page = $('.newp');
  if (page) page.scrollTop = top;
  if (focus) $(focus)?.focus({ preventScroll: true });
}

function wireScan(main, j) {
  const page = $('.newp-wrap', main);
  const save = (focus) => { saveJob(j); redrawScan(focus); };
  const move = (from, to, focus) => {
    if (from === to || to < 0 || to >= j.folders.length) return;
    j.folders.splice(to, 0, j.folders.splice(from, 1)[0]);
    saveJob(j).then(refreshPicks);
    redrawScan(focus);
  };
  const add = async (paths) => {
    if (!paths.length) return;
    try {
      await invoke('add_folders', { jobId: j.id, paths });
      await reloadFolders();
      toast(`${many(paths.length, 'folder')} added.`);
    } catch (e) { fail(e); }
  };

  page.onclick = async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const d = b.dataset;
    const i = Number(b.closest('li')?.dataset.i);
    const f = j.folders[i];
    if (d.all !== undefined) { j.folders.forEach((x) => { x.active = !!d.all; }); saveJob(j).then(refreshPicks); redrawScan(); }
    else if (d.rec !== undefined) { f.recursive = !f.recursive; save(`.folders li[data-i="${i}"] [data-rec]`); }
    else if (d.act !== undefined) { f.active = !f.active; saveJob(j).then(refreshPicks); redrawScan(`.folders li[data-i="${i}"] [data-act]`); }
    else if (d.up !== undefined) move(i, i - 1, `.folders li[data-i="${i - 1}"] [data-up]`);
    else if (d.down !== undefined) move(i, i + 1, `.folders li[data-i="${i + 1}"] [data-down]`);
    else if (d.show !== undefined) invoke('open_file', { path: f.path }).catch(fail);
    else if (d.rm !== undefined) {
      if (!await askOnce('Remove this folder?', `${f.path} is taken out of SpaceWastNoMore’s folders and out of every job. The folder itself is not touched.`, 'Remove folder')) return;
      await invoke('remove_folder', { path: f.path }).catch(fail);
      await reloadFolders();
    } else if (d.browse !== undefined) {
      const p = await invoke('pick_folder').catch(fail);
      if (p) add([p]);
    } else if (d.rule !== undefined) { ruleOpen = !ruleOpen; redrawScan('[data-rule]'); }
    else if (d.pre !== undefined) applyPreset(j, allPresets().find((x) => x.id === d.pre));
    else if (d.back !== undefined) applyPreset(j, presetStatus(j).p);
    else if (d.pr) presetAction(j, d.pr);
    else if (d.find) {
      j[d.find] = !j[d.find];
      if (!j.findOld && !j.findDupes) { j[d.find] = true; return toast('A job has to look for at least one thing.'); }
      save(`[data-find="${d.find}"]`);
    } else if (d.compare) { j.settings.compare = d.compare; save(`[data-compare="${d.compare}"]`); }
    else if (d.kind) {
      j.settings.kinds[d.kind] = !j.settings.kinds[d.kind];
      if (!Object.keys(GROUP).some((k) => j.settings.kinds[k])) { j.settings.kinds[d.kind] = true; return toast('Pick at least one kind of duplicate.'); }
      save(`[data-kind="${d.kind}"]`);
    } else if (d.skipsystem !== undefined) { j.settings.skipSystem = !j.settings.skipSystem; save('[data-skipsystem]'); }
    else if (d.scan !== undefined) scanJob(j.id);
    else if (d.stop !== undefined) stopScan(j.id);
  };
  page.oninput = (e) => {
    const it = SLIDERS[e.target.dataset.key];
    if (!it) return;
    e.target.style.setProperty('--at', (e.target.value - it.min) / (it.max - it.min));
    e.target.nextElementSibling.textContent = it.label(it.fromUi(Number(e.target.value)));
  };
  page.onchange = (e) => {
    const t = e.target;
    if (t.id === 'jobName') { j.name = t.value.trim() || j.name; save(); }
    else if (t.dataset.key) { j.settings[t.dataset.key] = SLIDERS[t.dataset.key].fromUi(Number(t.value)); save(`[data-key="${t.dataset.key}"]`); }
    else if (t.dataset.set) { j.settings[t.dataset.set] = t.value; save('[data-set]'); }
    else if (t.dataset.date) { j.settings[t.dataset.date] = fromDateStr(t.value, t.dataset.date === 'dateTo'); save(); }
    else if (t.id === 'exts') { j.settings.extensions = t.value.split(/[,;\s]+/).map((x) => x.trim().replace(/^\*?\./, '').toLowerCase()).filter(Boolean); save(); }
  };

  const form = $('form', page);
  const input = $('#add-folder', page);
  form.onsubmit = (e) => {
    e.preventDefault();
    add(input.value.split(/[;\n]+/).map((p) => p.trim().replace(/^"(.*)"$/, '$1')).filter(Boolean));
  };
  input.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); } };
  // A pasted list of lines grows the box so you can see it.
  input.oninput = () => { input.style.height = Math.min(120, 22 + input.value.split('\n').length * 20) + 'px'; };

  const list = $('.folders', page);
  let dragFrom = -1;
  list.ondragstart = (e) => {
    const li = e.target.closest('li[data-i]');
    if (!li) return;
    dragFrom = Number(li.dataset.i);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(dragFrom));
  };
  list.ondragover = (e) => {
    const li = e.target.closest('li[data-i]');
    if (!li || dragFrom < 0) return;
    e.preventDefault();
    $$('.over', list).forEach((x) => x.classList.remove('over'));
    li.classList.add('over');
  };
  list.ondrop = (e) => {
    const li = e.target.closest('li[data-i]');
    if (!li || dragFrom < 0) return;
    e.preventDefault();
    const from = dragFrom;
    dragFrom = -1;
    move(from, Number(li.dataset.i));
  };
  list.ondragend = () => { dragFrom = -1; $$('.over', list).forEach((x) => x.classList.remove('over')); };
}

function applyPreset(j, p) {
  j.findOld = p.findOld;
  j.findDupes = p.findDupes;
  j.settings = clone(p.settings);
  j.preset = p.id;
  saveJob(j);
  redrawScan(`[data-pre="${p.id}"]`);
}
async function presetAction(j, what) {
  const { p } = presetStatus(j);
  if (what === 'save') {
    const name = await askText('Save as preset', 'Name', p ? p.name + ' (mine)' : 'My preset', 'Save');
    if (!name) return;
    try {
      j.preset = await invoke('preset_save', { name, values: valuesOf(j) });
      await saveJob(j);
      await loadOverview();
      redrawScan();
      toast(`Saved as “${name}”. It is in the list for every job.`);
    } catch (e) { fail(e); }
  } else if (what === 'rename') {
    const name = await askText('Rename preset', 'Name', p.name, 'Rename');
    if (!name) return;
    await invoke('preset_rename', { id: j.preset, name }).catch(fail);
    await loadOverview();
    redrawScan();
  } else {
    if (!await askOnce(`Delete the preset “${p.name}”?`, 'Jobs keep their settings; only the preset goes.', 'Delete preset')) return;
    await invoke('preset_delete', { id: j.preset }).catch(fail);
    j.preset = null;
    await loadOverview();
    redrawScan();
  }
}
