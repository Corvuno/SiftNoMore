// The frame: the bar, the pages, light and dark, and the keys that work everywhere.
'use strict';

const PAGES = {
  review: () => renderReview, scan: () => renderScan, goes: () => renderGoes,
  exceptions: () => renderExceptions, history: () => renderHistory, settings: () => renderSettings,
};
// The page is remembered with the job the way the old window saved its step.
const STEP_OF = { review: 'results', scan: 'setup', goes: 'act' };

function renderBar() {
  const r = S.jobId == null ? null : R();
  let label = 'Review';
  if (r?.result) {
    const groups = r.result.groups.length;
    label = groups ? `Review ${many(groups, 'group')}` : `Review ${many(r.result.old.length, 'file')}`;
  }
  const b = (page, text) => `<button class="${S.page === page ? 'on' : ''}" data-go="${page}" ${S.page === page ? 'aria-current="page"' : ''}>${text}</button>`;
  const focus = document.activeElement?.closest('#bar') ? document.activeElement.dataset.go : null;
  $('#bar').innerHTML = `<button class="brand" data-go="review">SpaceWastNoMore</button><nav aria-label="Places">${b('review', esc(label))}${b('scan', 'New scan')}</nav>
    <nav aria-label="More places">${b('exceptions', 'Exceptions')}${b('history', 'History')}${b('settings', 'Settings')}<button class="icon" id="theme" aria-label="Light or dark" title="Light or dark">${icon('theme')}</button></nav>`;
  if (focus) $(`#bar nav [data-go="${focus}"]`)?.focus();
}

function leaveGoes() {
  const r = RT.get(S.jobId);
  if (r && r.run.removal === 'delete') r.run.removal = 'recycle';
  if (r) r.goesOnly = null;
}

async function goTo(page) {
  closeMenu();
  closeCompare(true);
  await flushState();
  if (S.page === 'goes' && page !== 'goes') leaveGoes();
  S.page = page;
  const j = job();
  if (j && STEP_OF[page] && j.step !== STEP_OF[page]) {
    j.step = STEP_OF[page];
    saveJob(j);
  }
  render();
  settleFocus();
}

function render() {
  renderBar();
  closeMenu();
  const main = $('#main');
  main.innerHTML = '';
  if (job()) PAGES[S.page]()(main);
}

// ---------- Drawing again without losing your place ----------

// How to find the focused control again after the page is drawn anew.
function focusKey(el) {
  if (!el || el === document.body || !el.closest('#main')) return null;
  if (el.id) return '#' + el.id;
  const data = [...el.attributes].filter((a) => a.name.startsWith('data-')).map((a) => `[${a.name}="${CSS.escape(a.value)}"]`).join('');
  const row = el.closest('li[data-i]');
  return data ? (row && row !== el ? `li[data-i="${row.dataset.i}"] ` : '') + el.tagName.toLowerCase() + data : null;
}
// Focus that fell to the page body goes to what the page is about.
function settleFocus() {
  if ($('#ask').open || (document.activeElement && document.activeElement !== document.body)) return;
  const main = $('#main');
  main.tabIndex = -1;
  const to = ['#wall', '#g-list', '[data-stop]', '[data-scan]:not(:disabled)', '[data-back]'].map((s) => $(s, main)).find(Boolean) || main;
  to.focus({ preventScroll: true });
}
function redraw() {
  const el = document.activeElement;
  const key = focusKey(el);
  const typed = key && el.matches('input[type=text], textarea') ? [el.value, el.selectionStart, el.selectionEnd] : null;
  const scrolled = ['#wall', '#filters', '.newp', '.page'].map((s) => [s, $(s)?.scrollTop || 0]);
  render();
  for (const [s, top] of scrolled) if (top && $(s)) $(s).scrollTop = top;
  if (wallList) wallList.draw();
  const now = key && $(key);
  if (now && !now.disabled && !$('#ask').open) {
    if (typed) { now.value = typed[0]; now.setSelectionRange(typed[1], typed[2]); }
    now.focus({ preventScroll: true });
  }
  settleFocus();
}

// A scan started, moved or ended: only what shows it is drawn again.
function scanChanged() {
  const pick = $('[data-job-picker]');
  if (pick) {
    const focused = document.activeElement === pick;
    pick.outerHTML = jobPickerButton();
    if (focused) $('[data-job-picker]').focus({ preventScroll: true });
  }
  if (S.page === 'scan') updateScanBar();
  // What goes has its button off while its job scans.
  const goes = $('.goes');
  if (goes && S.page === 'goes' && goes.dataset.scanning !== String(R().scanning)) redraw();
}

// ---------- Light and dark ----------

const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
function applyLook() {
  const look = pref('look', 'system');
  document.documentElement.dataset.theme = look === 'system' ? (darkQuery.matches ? 'dark' : 'light') : look;
}
async function setLook(look) {
  await savePref('look', look);
  applyLook();
}

// ---------- Keys ----------

function onKey(e) {
  if ($('#ask').open) return;
  if (!$('#menu').hidden) {
    if (e.key === 'Escape') { e.preventDefault(); closeMenu(true); }
    return;
  }
  if (!$('#compare').hidden) return compareKey(e);
  const typing = e.target.matches('input:not([type=checkbox]):not([type=range]), textarea, select');
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
    e.preventDefault();
    if (S.page === 'review') focusNameFilter();
    else if (R().result) goTo('review').then(focusNameFilter);
    return;
  }
  if (typing) {
    if (e.key === 'Escape') e.target.blur();
    return;
  }
  if (S.page === 'review') reviewKey(e);
  else if (e.key === 'Escape' && S.page === 'goes') goTo('review');
}

// ---------- Start ----------

async function start() {
  document.addEventListener('keydown', onKey);
  document.addEventListener('pointerdown', (e) => {
    if (menuFrom && !e.target.closest('#menu') && !menuFrom.contains(e.target)) closeMenu();
    else if (!menuFrom && !e.target.closest('#menu')) closeMenu();
  });
  document.addEventListener('click', (e) => {
    const go = e.target.closest('[data-go]');
    if (go) { $('#toast').hidden = true; return goTo(go.dataset.go); }
    const pick = e.target.closest('[data-job-picker]');
    if (pick) return openJobPicker(pick);
    if (e.target.closest('#theme')) setLook(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
  });
  darkQuery.addEventListener('change', applyLook);
  window.addEventListener('resize', () => { closeMenu(); if (S.page === 'review') layoutWall(); else if (S.page === 'goes') render(); });
  applyLook();
  await T.event.listen('scan-progress', (ev) => {
    const p = ev.payload;
    rtOf(p.jobId).progress = p;
    scanChanged();
  });
  try {
    await loadOverview(true);
    applyLook();
    if (!S.jobs.length) S.jobs.push(await invoke('job_create'));
    const wanted = jobById(Number(S.overview.settings.activeJob)) || S.jobs[0];
    await openJob(wanted.id);
  } catch (e) { fail(e); }
}

start();
