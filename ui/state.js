// What the window knows: the jobs, each job's result with its marks and filters, and what is saved.
'use strict';

const S = {
  page: 'review', // review, scan, goes, exceptions, history, settings
  overview: null,
  jobs: [], // every job's settings, as saved
  jobId: null,
};
const RT = new Map(); // job id -> what this run of the window knows about the job

// What was chosen on the page before Run. Delete for good is never remembered past that page.
const newRun = () => ({ removal: 'recycle', moveTo: '', keepStructure: true, moveKept: false, moveKeptTo: '', renameKept: false, betterNames: {} });

function rtOf(id) {
  let r = RT.get(id);
  if (!r) {
    r = {
      id, result: null, files: new Map(), oldOf: new Map(), groupsOf: new Map(), away: [], dropped: 0,
      reviewed: new Set(), ignored: new Set(), picked: new Set(),
      F: Select.newFilter(), folders: {}, sort: { key: 'size', asc: false }, gsort: 'space', groupBy: 'why',
      folded: new Set(), openPairs: new Set(), view: null, cur: null, anchor: null, only: null,
      run: newRun(), lastRun: null, loaded: false, scanning: false, progress: null, done: false, saved: '',
      gen: 0, stuck: new Set(), copiesOf: new Map(),
    };
    r.marks = Select.createMarks({
      fixed: (fid) => { const f = r.files.get(fid); return !f || f.kept || isProtected(f); },
      away: (fid) => !!r.files.get(fid)?.away,
      stuck: (fid) => r.stuck.has(fid),
      copies: (fid) => r.copiesOf.get(fid),
      onChange: () => { if (r.id === S.jobId) dropUndo(); },
    });
    RT.set(id, r);
  }
  return r;
}
const R = () => rtOf(S.jobId);
const jobById = (id) => S.jobs.find((j) => j.id === id);
const job = () => jobById(S.jobId);

// ---------- Settings kept between runs ----------

function pref(key, fallback) {
  try {
    const v = S.overview && S.overview.settings[key];
    return v === undefined ? fallback : JSON.parse(v);
  } catch (e) { return fallback; }
}
async function savePref(key, value) {
  const v = JSON.stringify(value);
  S.overview.settings[key] = v;
  protectCache = null;
  await invoke('set_setting', { key, value: v }).catch(fail);
}

// Protected files can never be marked remove: a safety net next to the keep-list.
let protectCache = null;
function isProtected(f) {
  if (!protectCache) protectCache = Select.protectTest({ patterns: pref('protect', []), only: pref('onlyClean', []), above: pref('protectAbove', 0) });
  return protectCache(f);
}
// A protect rule changed: what it covers loses its remove mark in every job.
async function saveProtect(key, value) {
  await savePref(key, value);
  for (const r of RT.values()) { r.marks.sanitize(); r.view = null; }
  queueSave();
}
async function addProtect(pattern) {
  const list = pref('protect', []);
  if (!list.includes(pattern)) list.push(pattern);
  await saveProtect('protect', list);
}

// ---------- Opening and saving ----------

async function loadOverview(withJobs) {
  S.overview = await invoke('overview');
  protectCache = null;
  if (withJobs) S.jobs = S.overview.jobs;
}

// Takes what the app says about a job (its result and what was saved with it) into its runtime.
// `scanned` says the result is from a scan that just ended: every id in it is new. Returns what
// had to be closed because of that.
function applyOpened(id, p, scanned = false) {
  const r = rtOf(id);
  const res = p.result;
  // Once the window has a result, its own marks are the newest: one made a moment ago may not have
  // reached the app when it read what was saved. They are carried over by path.
  const mine = !!(r.loaded && r.result && res);
  const state = mine ? stateOf(r) : p.state || {};
  const fresh = !!(r.result && res) && (scanned || r.result.finishedAt !== res.finishedAt);
  const oldPast = mine && !fresh ? r.marks.past() : null;
  const picked = [...r.picked].map((fid) => r.files.get(fid)?.path.toLowerCase());
  const closed = fresh ? dropIds(r) : [];
  r.result = res;
  r.files = new Map(res ? res.files.map((f) => [f.id, f]) : []);
  r.oldOf = new Map(res ? res.old.map((o) => [o.file, o]) : []);
  indexGroups(r);
  const byPath = new Map([...r.files.values()].map((f) => [f.path.toLowerCase(), f.id]));
  r.marks.load(state, (path) => byPath.get(path.toLowerCase()));
  if (oldPast) r.marks.takePast({ past: () => oldPast });
  r.reviewed = new Set(state.reviewed || []);
  r.ignored = new Set(state.ignored || []);
  const v = state.view || {};
  r.F = Select.filterFrom(v.filters);
  r.folders = v.folders && typeof v.folders === 'object' ? { ...v.folders } : {};
  if (v.sort && typeof v.sort.key === 'string') r.sort = { key: v.sort.key, asc: !!v.sort.asc };
  if (GSORTS[v.gsort]) r.gsort = v.gsort;
  if (GROUPINGS[v.groupBy]) r.groupBy = v.groupBy;
  r.away = p.away || [];
  r.dropped = p.dropped || 0;
  r.picked = new Set(picked.map((path) => byPath.get(path)).filter((fid) => fid !== undefined));
  r.view = null;
  r.only = null;
  r.loaded = true;
  r.saved = mine ? '' : JSON.stringify(stateOf(r));
  if (mine) saveState(id);
  return closed;
}

// Which groups each file is in. To be made again whenever the groups change.
function indexGroups(r) {
  const res = r.result;
  r.groupsOf = new Map();
  r.copiesOf = new Map();
  for (const g of res ? res.groups : []) for (const fid of g.files) {
    if (!r.groupsOf.has(fid)) r.groupsOf.set(fid, []);
    r.groupsOf.get(fid).push(g);
    if (g.kind !== 'copies') continue;
    if (!r.copiesOf.has(fid)) r.copiesOf.set(fid, []);
    r.copiesOf.get(fid).push(g.files);
  }
  r.stuck = res ? Select.stuckFiles({ files: r.files, old: res.old, groups: res.groups }) : new Set();
}

// ---------- Matching again on the results ----------

// The same files in other groups: the marks, which are per file, stay.
function takeGroups(r, groups) {
  r.result.groups = groups;
  indexGroups(r);
  r.view = r.only = r.goesOnly = r.cur = r.anchor = null;
  if (r.id === S.jobId && S.page === 'review') { renderBar(); drawWall(); drawReview(); }
}

// The slider and its checks: the app matches the files it saved again, without a scan. One at a
// time per job; moved on meanwhile, only the last position is asked for.
const matching = new Map(); // job id -> the next position wanted, or null
async function matchAgain(looseness, checks) {
  const r = R();
  const at = r.result.finishedAt;
  const settings = r.result.matched.settings;
  let done = { looseness: settings.looseness, checks: settings.checks };
  Object.assign(settings, { looseness, checks });
  drawMatch();
  if (matching.has(r.id)) { matching.set(r.id, { looseness, checks }); return; }
  let want = { looseness, checks };
  const same = () => r.result?.finishedAt === at;
  try {
    while (want && same()) {
      matching.set(r.id, null);
      const groups = await invoke('job_match', { id: r.id, ...want });
      done = want;
      // The next scan goes by it too, so the window's own copy of the job has to know.
      const j = jobById(r.id);
      if (j) Object.assign(j.settings, want);
      want = matching.get(r.id);
      if (!same()) break;
      const d = groups.length - r.result.groups.length;
      takeGroups(r, groups);
      if (!want && r.id === S.jobId) toast(d ? `${many(Math.abs(d), 'group')} ${d > 0 ? 'more' : 'fewer'}.` : 'The same number of groups.');
    }
  } catch (e) {
    if (same()) { Object.assign(r.result.matched.settings, done); if (r.id === S.jobId) drawMatch(); }
    fail(e);
  }
  matching.delete(r.id);
}

// Says what files are to each other, for every job from now on.
async function sayRelation(ids, relation) {
  const r = R();
  if (!r.result.matched) return toast('Scan once more with Advanced first. These results are from before this was possible.');
  const at = r.result.finishedAt;
  toast('Reading the files once, to know them again anywhere…');
  try {
    const { mark, groups } = await invoke('mark_files', { id: r.id, files: ids, relation });
    otherJobsReload(r);
    if (r.result?.finishedAt === at) takeGroups(r, groups);
    toast(relation === 'unrelated' ? 'Not related: never in one group again, in any job.' : 'Known variants: out of sight until a new file joins them.', { label: 'Undo', run: () => takeBackRelation(mark) });
  } catch (e) { fail(e); }
}
async function takeBackRelation(mark) {
  const r = R();
  try {
    await invoke('unmark', { mark });
    otherJobsReload(r);
    const at = r.result?.finishedAt;
    if (r.result?.matched) {
      const { looseness, checks } = r.result.matched.settings;
      const groups = await invoke('job_match', { id: r.id, looseness, checks });
      if (r.result?.finishedAt === at) takeGroups(r, groups);
    }
    return true;
  } catch (e) { fail(e); return false; }
}
// Other jobs read their groups again when they are opened.
const otherJobsReload = (r) => { for (const other of RT.values()) if (other !== r && !other.scanning) other.loaded = false; };

// Lets go of everything that points at files by the ids of the result that is being replaced.
function dropIds(r) {
  r.gen++;
  r.cur = r.anchor = r.flipped = r.lastRule = r.goesOnly = null;
  r.run.removal = r.run.removal === 'delete' ? 'recycle' : r.run.removal;
  r.run.betterNames = {};
  if (r.id !== S.jobId) return [];
  const closed = [];
  clearTimeout(nameTimer);
  closeMenu();
  dropUndo();
  if (cmp) { closeCompare(true); closed.push('Compare was closed.'); }
  if (runQuestion === r.id) { $('#ask').close(); closed.push('Nothing was run: look over the list again.'); }
  return closed;
}

async function reloadJob(id) {
  const p = JSON.parse(await invoke('job_open', { id }));
  applyOpened(id, p);
  if (p.dropped) toast(`${many(p.dropped, 'file was', 'files were')} gone or changed since the scan and left out.`);
  return p;
}

// What is remembered about a job's result: marks by path, reviewed and ignored by group key.
function stateOf(r) {
  const old = new Set(r.oldOf.keys());
  const grouped = new Set(r.groupsOf.keys());
  return {
    ...r.marks.save((fid) => r.files.get(fid)?.path, old, grouped),
    reviewed: [...r.reviewed],
    ignored: [...r.ignored],
    view: { filters: r.F, folders: r.folders, sort: r.sort, gsort: r.gsort, groupBy: r.groupBy },
  };
}

let saveTimer = null;
let savingId = null;
async function saveState(id) {
  const r = RT.get(id);
  if (!r || !r.loaded || !r.result) return;
  const state = stateOf(r);
  const json = JSON.stringify(state);
  if (json === r.saved) return;
  r.saved = json;
  await invoke('job_state_save', { id, state }).catch(() => { r.saved = ''; });
}
function queueSave() {
  clearTimeout(saveTimer);
  savingId = S.jobId;
  if (savingId != null) saveTimer = setTimeout(() => saveState(savingId), 400);
}
async function flushState() {
  clearTimeout(saveTimer);
  if (S.jobId != null) await saveState(S.jobId);
}

async function saveJob(j) {
  await invoke('job_save', { job: j }).catch(fail);
}

// ---------- What is shown ----------

const GSORTS = { space: 'Most space first', name: 'By name', files: 'Most files first', kind: 'By kind' };
const GROUPINGS = {
  why: 'Why', dir: 'Folder', origin: 'From', kind: 'Type', ext: 'Extension', none: 'Nothing',
};

const filtersActive = (F) => JSON.stringify(F) !== JSON.stringify(Select.newFilter());

const visibleNow = (r, F = r.F) => Select.visible(
  { files: r.files, old: r.result.old, groups: r.result.groups }, F,
  { marks: r.marks, ignored: r.ignored, reviewed: r.reviewed, picked: r.picked, now: Date.now() / 1000, on: Select.folderTest(r.folders) },
);
// The view is worked out when the filters change, not when a mark does: what you are looking at
// stays where it is while you choose.
function viewOf(r = R()) {
  if (!r.view) r.view = visibleNow(r);
  return r.view;
}
function shownIds(r = R()) {
  const v = viewOf(r);
  if (!r.only) return v.ids;
  return new Set(r.only.ids);
}
const shownGroups = (r = R()) => (r.only ? [r.only] : viewOf(r).groups);
const shownOld = (r = R()) => (r.only ? [] : viewOf(r).old);

// The shown files that fit the filters: what Keep, Remove and the like reach, and what a run may
// take. The rest of a group is shown with them, to compare with.
const fittingIds = (r = R()) => (r.only ? new Set(r.only.ids) : viewOf(r).fit);
// Files marked remove that a run leaves alone because the filters hide them.
function markedOutside(r, shown) {
  const on = Select.folderTest(r.folders);
  const listed = Select.listed(r.result, r.ignored, (id) => r.files.has(id) && on(r.files.get(id).dir));
  return Select.outside(r.marks, shown, (id) => listed.has(id) && !r.files.get(id).away);
}

// Groups in which every file is marked remove.
const wipedGroups = (r, groups) => groups.filter(({ g }) => {
  const all = g.files.filter((id) => r.files.has(id));
  return all.length >= 2 && all.every((id) => r.marks.get(id) === 'remove');
});

// ---------- Keep rules ----------

const ruleEnv = (r) => ({ file: (id) => r.files.get(id), chain: Select.chainOf(pref('keepChain')), removeFirst: pref('removeFirst', []) });
// Runs one keep rule over groups ({g, ids}); copies first, so variants never take what they keep.
function runRule(r, rule, groups) {
  const env = ruleEnv(r);
  const fit = fittingIds(r);
  const list = [...groups].sort((a, b) => (a.g.kind !== 'copies') - (b.g.kind !== 'copies'));
  return r.marks.rule(list.map(({ g, ids }) => ({ ids, reach: (id) => fit.has(id), away: g.files.some((id) => r.files.get(id)?.away), pick: (c) => Select.pick(rule, g, c, env) })));
}

// ---------- Jobs ----------

const pctOf = (p) => (p && p.phase === 'comparing' ? (p.total ? Math.min(100, Math.round((p.done / p.total) * 100)) : 100) : null);
function progressText(p) {
  if (!p) return 'Starting…';
  if (p.phase === 'looking') return `Looking, ${many(p.files, 'file')}`;
  if (p.phase === 'comparing') return `Comparing contents, ${pctOf(p)}%`;
  return 'Checking what is old';
}

// Old files plus groups of duplicates not looked at yet: what is left to go through.
function jobLeft(j) {
  const r = RT.get(j.id);
  let old, groups, reviewed;
  if (r && r.loaded) {
    if (!r.result) return 0;
    old = r.result.old.length;
    groups = r.result.groups.length;
    reviewed = r.result.groups.filter((g) => r.reviewed.has(g.key)).length;
  } else {
    const c = S.overview && S.overview.counts[j.id];
    if (!c) return 0;
    old = c.old; groups = c.groups; reviewed = c.reviewed;
  }
  return (j.findOld ? old : 0) + (j.findDupes ? Math.max(0, groups - reviewed) : 0);
}
function lastScanned(j) {
  const r = RT.get(j.id);
  const at = r && r.loaded ? r.result?.finishedAt : S.overview.counts[j.id]?.finishedAt;
  return at ? 'scanned ' + ago(at) : 'not scanned yet';
}

// The job picker: one function, so tabs could take its place.
function jobPickerButton() {
  const j = job();
  const others = S.jobs.filter((x) => x.id !== S.jobId).map((x) => [x, RT.get(x.id)]);
  const busy = others.find(([, r]) => r?.scanning);
  const done = others.find(([, r]) => r?.done);
  const mine = R();
  const note = mine.scanning ? `${ring(pctOf(mine.progress))}<span>scanning</span>`
    : busy ? `${ring(pctOf(busy[1].progress))}<span>${esc(busy[0].name)} ${pctOf(busy[1].progress) == null ? 'scanning' : pctOf(busy[1].progress) + '%'}</span>`
      : done ? `<span>${esc(done[0].name)} scan done</span>` : '';
  return `<button class="jobpick" data-job-picker aria-haspopup="true" title="Jobs"><span class="nm">${esc(j.name)}</span>${note ? `<span class="other">${note}</span>` : ''}${icon('down')}</button>`;
}
function openJobPicker(from) {
  popup(from, (m) => {
    m.innerHTML = `<ul class="picker">${S.jobs.map((j) => {
      const r = RT.get(j.id);
      const left = jobLeft(j);
      const state = r?.scanning ? progressText(r.progress) : `${lastScanned(j)}${left ? `, ${nf.format(left)} left` : ''}`;
      return `<li><button class="${j.id === S.jobId ? 'on' : ''}" data-open="${j.id}"><span><b>${esc(j.name)}</b><em>${esc(state)}</em></span>${r?.scanning ? ring(pctOf(r.progress)) + `<em>${pctOf(r.progress) == null ? '' : pctOf(r.progress) + '%'}</em>` : ''}</button></li>`;
    }).join('')}</ul><div class="picker-acts"><button data-j="new">New job</button><button data-j="rename">Rename</button><button data-j="duplicate">Duplicate</button><button data-j="delete">Delete</button></div>`;
    m.onclick = (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      closeMenu();
      if (b.dataset.open) openJob(Number(b.dataset.open));
      else ({ new: newJob, rename: renameJob, duplicate: duplicateJob, delete: deleteJob })[b.dataset.j]();
    };
  });
}

async function openJob(id, page) {
  await flushState();
  closeMenu();
  if (id !== S.jobId) dropUndo();
  leaveGoes();
  S.jobId = id;
  const r = rtOf(id);
  r.done = false;
  if (!r.loaded) {
    try { await reloadJob(id); } catch (e) { fail(e); }
  }
  invoke('set_setting', { key: 'activeJob', value: String(id) }).catch(() => {});
  S.page = page || { setup: 'scan', results: 'review', act: 'goes' }[job().step] || 'scan';
  render();
}
async function newJob() {
  try {
    const j = await invoke('job_create');
    S.jobs.push(j);
    await openJob(j.id, 'scan');
  } catch (e) { fail(e); }
}
async function renameJob() {
  const j = job();
  const name = await askText('Rename job', 'Name', j.name, 'Rename');
  if (!name) return;
  j.name = name;
  await saveJob(j);
  render();
}
async function duplicateJob() {
  try {
    const j = await invoke('job_duplicate', { id: S.jobId });
    S.jobs.push(j);
    await openJob(j.id, 'scan');
  } catch (e) { fail(e); }
}
async function deleteJob() {
  const j = job();
  if (!await askOnce(`Delete “${j.name}”?`, 'Its folder choice, settings and saved results go. The files themselves are not touched.', 'Delete job')) return;
  await invoke('job_delete', { id: j.id }).catch(fail);
  RT.delete(j.id);
  S.jobs = S.jobs.filter((x) => x.id !== j.id);
  if (!S.jobs.length) S.jobs.push(await invoke('job_create'));
  S.jobId = S.jobs[0].id;
  await openJob(S.jobs[0].id);
}

// ---------- Scanning ----------

async function scanJob(id) {
  const j = jobById(id);
  const r = rtOf(id);
  if (r.scanning) return;
  if (!j.folders.some((f) => f.active)) { toast('Make at least one folder active first.'); return; }
  if (id === S.jobId) await flushState();
  r.scanning = true;
  r.done = false;
  r.progress = null;
  scanChanged();
  let closed = null; // set when a new result came in
  let said = '';
  try {
    const p = JSON.parse(await invoke('scan', { jobId: id }));
    if (p.result) {
      const onlyCopies = !!r.goesOnly;
      closed = applyOpened(id, { ...p, away: p.away || [] }, true);
      // The page that showed only the identical copies has nothing left to go by.
      if (onlyCopies && S.jobId === id && S.page === 'goes') S.page = 'review';
      said = [`${j.name}: looked at ${many(p.result.stats.filesSeen, 'file')} (${size(p.result.stats.bytesSeen)}).`, ...closed].join(' ');
    } else {
      said = 'Scan stopped. The earlier results are still here.';
    }
  } catch (e) {
    said = typeof e === 'string' ? e : e?.message || 'Something went wrong.';
  }
  r.scanning = false;
  r.progress = null;
  await loadOverview();
  toast(said);
  if (S.jobId !== id) {
    // Another job's page is left as it is, where it is.
    if (closed) r.done = true;
    scanChanged();
    if (S.page === 'history') redraw();
  } else if (closed && S.page === 'scan') await goTo('review');
  else redraw();
}
const stopScan = (id) => invoke('cancel_scan', { jobId: id });

// Looks at the files on disk again; what is gone or changed drops out.
async function recheckFiles() {
  const id = S.jobId;
  await flushState();
  try {
    const p = await invoke('job_open', { id }).then(JSON.parse);
    applyOpened(id, p);
    await loadOverview();
    redraw();
    toast(p.dropped ? `${many(p.dropped, 'file was', 'files were')} gone or changed since the scan and left out.` : 'Every file is still there, as scanned.');
  } catch (e) { fail(e); }
}

// ---------- Keeping and undoing ----------

// "Never suggest again": the keep command, with undo.
async function keepFiles(ids) {
  const r = R();
  const paths = ids.map((id) => r.files.get(id).path);
  const before = ids.map((id) => [r.files.get(id).path, r.marks.get(id)]);
  // Found again by path: a scan may end while the app is being asked.
  const idsNow = () => new Map([...r.files.values()].map((f) => [f.path, f.id]));
  try {
    await invoke('keep', { paths });
    const at = idsNow();
    const now = paths.map((p) => at.get(p)).filter((id) => id !== undefined);
    for (const id of now) r.files.get(id).kept = true;
    r.marks.sanitize();
    if (r.result) r.result.old = r.result.old.filter((o) => !now.includes(o.file));
    for (const id of now) r.oldOf.delete(id);
    r.view = null;
    await loadOverview();
    queueSave();
    redraw();
    toast(`${ids.length === 1 ? 'Kept: it' : many(ids.length, 'file') + ' kept: they'} won't be suggested again.`, {
      label: 'Undo',
      run: async () => {
        await invoke('unkeep', { paths }).catch(fail);
        await flushState();
        await reloadJob(r.id).catch(fail);
        const back = idsNow();
        r.marks.choose(before.filter(([p, m]) => m && back.has(p)).map(([p, m]) => [back.get(p), m]));
        await loadOverview();
        await saveState(r.id);
        redraw();
      },
    });
  } catch (e) { fail(e); }
}

// Undoes History entries, the newest first (a rename before the move it followed).
async function undoEntries(ids) {
  let ok = 0;
  const bad = [];
  for (const id of [...ids].sort((a, b) => b - a)) {
    try { await invoke('undo', { id }); ok++; } catch (e) { bad.push(String(e)); }
  }
  await loadOverview();
  for (const r of RT.values()) r.lastRun = null;
  redraw();
  toast(`${nf.format(ok)} undone.` + (bad.length ? ` ${bad.length} could not: ${bad[0]}` : '') + (ok ? ' Scan again to see the files in the lists.' : ''));
}
