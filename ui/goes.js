// The page before Run: every file that would go, from the app's own plan, and what happens to it.
'use strict';

let goesSeq = 0;
const fine = new Set(); // groups where "That is fine" was said
const openLines = new Set(); // folder pairs opened on this page

// What a run may touch: the files that fit the filters, or only the groups it was opened with.
function runScope(r) {
  if (r.goesOnly) return { groups: r.goesOnly.groups, old: [] };
  const fit = fittingIds(r);
  return { groups: shownGroups(r).map(({ g, ids }) => ({ g, ids: ids.filter((id) => fit.has(id)) })), old: shownOld(r) };
}
const scopeIds = (scope) => new Set([...scope.groups.flatMap((x) => x.ids), ...scope.old.map((o) => o.file)]);

const actRequest = (r, scope) => Select.actRequest({ result: r.result, files: r.files, marks: r.marks, protect: isProtected, run: r.run, scope });
let runQuestion = null; // the job a "for good?" question is open for

// Choices that are missing something say so before anything is asked of the app.
function runProblem(A) {
  if (A.removal === 'move' && !A.moveTo) return 'Choose the folder the files that go are moved to.';
  if (A.moveKept && !A.moveKeptTo) return 'Choose the folder the files that stay are moved to.';
  return null;
}

function renderGoes(main) {
  const r = R();
  if (!r.result) {
    main.innerHTML = '<div class="empty"><h1>Nothing scanned yet</h1><p>There is nothing to look over.</p><button class="go" data-go="scan">Go to New scan</button></div>';
    return;
  }
  const A = r.run;
  const seg = (v, label) => `<button data-to="${v}" class="${A.removal === v ? 'on' : ''}" aria-pressed="${A.removal === v}">${label}</button>`;
  main.innerHTML = `<div class="goes"><header><h1 id="g-title" aria-live="polite">Working it out…</h1><p>Nothing has happened yet. This is every file that would go.</p></header>
    <div class="g-top"><div class="g-opts">
      <div class="g-line"><span>They go to</span><span class="seg" role="group" aria-label="They go to">${seg('recycle', 'Recycle Bin')}${seg('move', 'A folder…')}${seg('delete', 'Delete for good')}</span>
        ${A.removal === 'move' ? `<span class="path" title="${esc(A.moveTo)}">${esc(A.moveTo || 'No folder chosen')}</span><button data-folder="moveTo">Choose…</button><label><input type="checkbox" data-opt="keepStructure" ${A.keepStructure ? 'checked' : ''}>Keep the folder structure</label>` : ''}
        ${A.removal === 'delete' ? '<span class="bad">They can’t be put back.</span>' : ''}</div>
      <div class="g-line"><span>Files that stay</span><label><input type="checkbox" data-opt="moveKept" ${A.moveKept ? 'checked' : ''}>Move to a folder…</label>
        ${A.moveKept ? `<span class="path" title="${esc(A.moveKeptTo)}">${esc(A.moveKeptTo || 'No folder chosen')}</span><button data-folder="moveKeptTo">Choose…</button>` : ''}
        <label title="Drops “(1)”, “ - Copy” or a trailing number from the name, when no file with the clean name is in that folder"><input type="checkbox" data-opt="renameKept" ${A.renameKept ? 'checked' : ''}>Clean up the name</label></div></div>
      <button id="g-run" class="go" disabled><span>Working it out…</span></button></div>
    <div id="g-notes"></div><div class="g-list" id="g-list" tabindex="0" aria-label="What goes"></div></div>`;

  const page = $('.goes', main);
  const list = vlist($('#g-list', main));
  page.dataset.scanning = String(r.scanning);
  let plan = null;
  let asked = null; // the request the plan on screen was made from, and the result it was made of
  let lines = [];

  const pickFolder = async (key) => {
    const p = await invoke('pick_folder').catch(fail);
    if (p) { A[key] = p; if (S.page === 'goes') redraw(); }
    return p;
  };

  const replan = async () => {
    const mine = ++goesSeq;
    const scope = runScope(r);
    // Until the new plan is there, the old one is not to be run.
    plan = null;
    $('#g-run', page).disabled = true;
    const problem = runProblem(A);
    if (problem) {
      $('#g-title', page).textContent = 'What goes';
      $('#g-notes', page).innerHTML = `<div class="g-warn">${problem}</div>`;
      list.set([]);
      $('#g-run span', page).textContent = 'Nothing to run';
      return;
    }
    let p;
    const made = { req: actRequest(r, scope), gen: r.gen };
    try { p = await invoke('plan_act', { jobId: r.id, req: made.req }); } catch (e) { if (page.isConnected) { fail(e); $('#g-title', page).textContent = 'Could not work it out'; } return; }
    if (mine !== goesSeq || !page.isConnected) return;
    plan = p;
    asked = made;
    show(scope);
  };

  // A choice made on this page: then the plan is made again.
  const decide = (pairs, words) => {
    const res = chooseByHand(pairs);
    toast(res.changed ? words : 'Nothing changed.', res.changed ? { label: 'Undo', run: undoStep } : null);
    replan().then(settleFocus);
  };

  const show = (scope) => {
    const t = plan.totals;
    $('#g-title', page).textContent = t.go ? `${many(t.go, 'file goes', 'files go')}, ${size(t.goBytes)}` : 'No file goes';
    const run = $('#g-run', page);
    const label = Select.runWords(A, t);
    run.innerHTML = `<span>${esc(label)}</span>`;
    run.title = label;
    run.disabled = !plan.ops.length || r.scanning;
    run.className = run.disabled ? '' : A.removal === 'delete' && t.go ? 'danger' : 'go';

    const going = new Set(plan.items.filter((x) => x.fate !== 'stays').map((x) => x.id));
    const wiped = r.result.groups.filter((g) => g.files.length >= 2 && g.files.every((id) => going.has(id)) && !fine.has(g.key));
    const ids = scopeIds(scope);
    const hidden = r.goesOnly ? 0 : markedOutside(r, ids);
    const notes = [];
    if (r.scanning) notes.push('<div class="g-warn"><div>This job is being scanned, so nothing can be run. Wait for the scan to end, or stop it on New scan.</div></div>');
    // Three by name, so the box never has to scroll; the next ones follow as these are answered.
    if (wiped.length) notes.push(`<div class="g-warn">${wiped.length > 1 ? `<div><span><b>${many(wiped.length, 'group')} with no file kept.</b></span><button class="link" data-best="all">Keep the best of each</button><button class="link" data-fine="all">That is fine for all</button></div>` : ''}${wiped.slice(0, 3).map((g, i) => `<div><span><b>No file of ${esc(g.label)} stays.</b> Every file in the group is set to go.</span><button class="link" data-best="${i}">Keep the best</button><button class="link" data-fine="${i}">That is fine</button></div>`).join('')}</div>`);
    if (hidden) notes.push(`<div class="g-note">${many(hidden, 'marked file does', 'marked files do')} not fit the filters and stay. <button class="link" data-showall>Show all</button></div>`);
    if (r.goesOnly) notes.push('<div class="g-note">Only the identical copies. <button class="link" data-showall>Everything marked</button></div>');
    if (plan.away) notes.push(`<div class="g-note">${many(plan.away, 'group is', 'groups are')} left alone: a file in ${plan.away === 1 ? 'it' : 'them'} is on a drive that is not there.</div>`);
    if (plan.undecided) notes.push(`<div class="g-note">${many(plan.undecided, 'group')} left alone.</div>`);
    $('#g-notes', page).innerHTML = notes.join('');
    $('#g-notes', page).wiped = wiped;
    build(scope);
  };

  const build = (scope) => {
    const staysOf = (g) => g.files.filter((id) => r.files.has(id) && !plan.going.has(id));
    plan.going = new Set(plan.items.filter((x) => x.fate !== 'stays').map((x) => x.id));
    const groupOf = new Map();
    for (const x of scope.groups) for (const id of x.ids) if (!groupOf.has(id) || x.g.kind === 'copies') groupOf.set(id, x.g);
    lines = [];
    const part = (title, items, extra = '') => {
      const bytes = items.reduce((a, it) => a + r.files.get(it.id).size, 0);
      lines.push({ h: 34, html: () => `<div class="g-part"><b>${title}</b><span>${many(items.length, 'file')}${extra ? '' : ', ' + size(bytes)}</span></div>` });
    };
    const fateNote = (it) => (it.fate === 'move' ? `moved to ${it.movedTo}` : '');
    const goLine = (it, sub) => {
      const f = r.files.get(it.id);
      const g = it.level === 'old' ? null : groupOf.get(it.id);
      let beside = '';
      if (g) {
        const stays = staysOf(g);
        beside = !stays.length ? 'no file stays' : stays.length === 1 ? `${r.files.get(stays[0]).name} stays` : `${stays.length} files stay`;
      }
      lines.push({ h: 34, html: () => `<div class="g-row ${sub ? 'sub' : ''}"><span class="a" title="${esc(f.path + '\n' + beside)}"><b>${esc(f.name)}</b><em>${esc([beside, fateNote(it)].filter(Boolean).join(', '))}</em></span><span class="b" title="${esc(f.dir)}"><bdi>${esc(f.dir)}</bdi></span><span class="c">${size(f.size)}</span><span class="d"><button data-keep="${it.id}">Keep it after all</button></span></div>` });
    };
    const levels = [['sure', 'The same file twice'], ['notSure', 'Variants'], ['old', 'Old downloads']];
    // Names are only changed after a yes, one by one or all at once.
    if (plan.better.length) {
      const all = plan.better.every((x) => A.betterNames[x.id]);
      lines.push({ h: 34, html: () => `<div class="g-part"><b>Better names</b><span>${many(plan.better.length, 'file')} could take the name of a copy that goes</span><button data-names="all">${all ? 'Use none' : 'Use all'}</button></div>` });
      for (const x of plan.better) {
        const now = A.betterNames[x.id];
        const word = now || x.names[0];
        lines.push({ h: 34, html: () => `<div class="g-row"><span class="a" title="${esc(x.path)}"><b>${esc(baseName(x.path))}</b><em>becomes ${esc(word)}</em></span><span class="b"><bdi>${esc(dirName(x.path))}</bdi></span><span class="c"></span><span class="d">${x.names.length > 1 ? `<button data-other="${x.id}" aria-haspopup="true">Other name ${icon('down')}</button>` : ''}<button data-name="${x.id}" class="${now ? 'on' : ''}" aria-pressed="${!!now}">${now ? 'Used' : 'Use'}</button></span></div>` });
      }
    }
    const pairs = Select.folderPairs(scope.groups, (id) => r.files.get(id));
    for (const [level, title] of levels) {
      let items = plan.items.filter((x) => x.fate !== 'stays' && x.level === level);
      if (!items.length) continue;
      part(title, items);
      if (level === 'sure') for (const p of pairs) for (const side of [0, 1]) {
        const from = new Set(p.sides[side].filter((id) => plan.going.has(id) && !plan.going.has(p.sides[1 - side][p.sides[side].indexOf(id)])));
        if (from.size < 5) continue;
        const sub = items.filter((x) => from.has(x.id));
        items = items.filter((x) => !from.has(x.id));
        const key = p.key + side;
        const open = openLines.has(key);
        const bytes = sub.reduce((a, x) => a + r.files.get(x.id).size, 0);
        lines.push({ h: 48, html: () => `<div class="g-row"><span class="a" title="${esc(p.dirs[side])}"><b>${nf.format(sub.length)} files from ${esc(p.dirs[side])}</b><br><em style="margin:0">Their copies in ${esc(p.dirs[1 - side])} stay</em></span><span class="b"><bdi>${esc(p.dirs[side])}</bdi></span><span class="c">${size(bytes)}</span><span class="d"><button data-open="${esc(key)}" aria-expanded="${open}">${open ? 'Close' : 'Open'} the ${nf.format(sub.length)} ${icon(open ? 'up' : 'down')}</button><button data-both="${esc(key)}">Keep both</button></span></div>`, key, keepBoth: sub.map((x) => x.id) });
        if (open) for (const it of sub) goLine(it, true);
      }
      for (const it of items) goLine(it);
    }
    if (A.moveKept || A.renameKept || Object.keys(A.betterNames).length) {
      const skips = new Map(plan.skipped.map((s) => [s.id, s.reason]));
      const stays = plan.items.filter((x) => x.fate === 'stays');
      if (stays.length) part('Files that stay', stays, 'count');
      for (const it of stays) {
        const f = r.files.get(it.id);
        const what = ['stays'];
        if (it.movedTo) what.push(`moved to ${dirName(it.movedTo)}`);
        if (it.renamedTo) what.push(`renamed to ${baseName(it.renamedTo)}`);
        if (skips.has(it.id)) what.push(`not renamed: ${skips.get(it.id)}`);
        const words = what.join(', ');
        lines.push({ h: 34, html: () => `<div class="g-row stay"><span class="a" title="${esc(f.path)}"><b>${esc(f.name)}</b></span><span class="b" title="${esc(words)}">${esc(words)}</span></div>` });
      }
    }
    const top = $('#g-list', main).scrollTop;
    list.set(lines);
    $('#g-list', main).scrollTop = top;
    if (!lines.length) $('#g-list', main).insertAdjacentHTML('beforeend', '<div class="empty"><h2>Nothing would happen</h2><p>No file that is shown is marked to remove.</p><button data-go="review">Back to Review</button></div>');
    else $('#g-list .empty', main)?.remove();
  };

  page.onchange = async (e) => {
    const opt = e.target.dataset.opt;
    if (!opt) return;
    A[opt] = e.target.checked;
    redraw();
    const folder = { moveKept: 'moveKeptTo' }[opt];
    if (folder && e.target.checked && !A[folder]) await pickFolder(folder);
  };
  page.onclick = async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const d = b.dataset;
    if (d.to) {
      const before = A.removal;
      A.removal = d.to;
      redraw();
      if (d.to === 'move' && !A.moveTo && !await pickFolder('moveTo')) { A.removal = before; redraw(); }
    } else if (d.names) {
      const all = plan.better.every((x) => A.betterNames[x.id]);
      A.betterNames = all ? {} : Object.fromEntries(plan.better.map((x) => [x.id, A.betterNames[x.id] || x.names[0]]));
      replan().then(settleFocus);
    } else if (d.name) {
      const x = plan.better.find((y) => y.id === Number(d.name));
      if (A.betterNames[x.id]) delete A.betterNames[x.id]; else A.betterNames[x.id] = x.names[0];
      replan().then(settleFocus);
    } else if (d.other) {
      const x = plan.better.find((y) => y.id === Number(d.other));
      menu(b, ['The name to take', ...x.names.map((n) => [n, () => { A.betterNames[x.id] = n; replan().then(settleFocus); }, { on: A.betterNames[x.id] === n }])]);
    } else if (d.folder) pickFolder(d.folder);
    else if (d.keep) decide([[Number(d.keep), 'keep']], `${r.files.get(Number(d.keep)).name} stays.`);
    else if (d.open) { openLines.has(d.open) ? openLines.delete(d.open) : openLines.add(d.open); build(runScope(r)); }
    else if (d.both) { const line = lines.find((l) => l.key === d.both); decide(line.keepBoth.map((id) => [id, 'keep']), `Both kept: ${many(line.keepBoth.length, 'file')} stay.`); }
    else if (d.best !== undefined || d.fine !== undefined) {
      const wiped = $('#g-notes', page).wiped;
      const which = d.best ?? d.fine;
      const groups = which === 'all' ? wiped : [wiped[Number(which)]];
      if (d.fine !== undefined) { groups.forEach((g) => fine.add(g.key)); replan(); }
      else {
        const env = ruleEnv(r);
        const pairs = groups.map((g) => {
          const ids = g.files.filter((id) => r.files.has(id) && !r.files.get(id).away);
          return ids.length ? [Select.pick('best', g, ids, env), 'keep'] : null;
        }).filter(Boolean);
        decide(pairs, `The best file stays in ${many(pairs.length, 'group')}.`);
      }
    } else if (d.showall !== undefined) {
      r.goesOnly = null;
      Object.assign(r.F, Select.newFilter());
      r.view = null;
      r.only = null;
      queueSave();
      render();
    } else if (b.id === 'g-run' && plan) runIt(r, plan, asked);
  };
  replan();
}

// Does what the page lists, from the very request that list was made with. Delete for good always
// asks first.
async function runIt(r, shown, { req, gen }) {
  const A = r.run;
  // Ids belong to one result: after another scan they can stand for other files.
  const stale = () => (r.scanning ? 'Nothing was run: this job is being scanned.' : r.gen !== gen || r.result.finishedAt !== req.result ? 'Nothing was run: this job was scanned again. Look over the list again.' : null);
  const refused = () => {
    const why = stale();
    if (why) { toast(why); if (r.id === S.jobId && S.page === 'goes') redraw(); }
    return !!why;
  };
  if (refused()) return;
  const words = Select.runWords(A, shown.totals);
  let confirmed = false;
  if (A.removal === 'delete' && shown.totals.go > 0) {
    runQuestion = r.id;
    const yes = await askOnce(`${words}?`, 'Deleting for good can’t be undone. The deleted files will not go to the Recycle Bin, and SpaceWastNoMore cannot put them back.', 'Delete for good');
    runQuestion = null;
    if (!yes) return;
    confirmed = true;
  }
  const button = $('#g-run');
  button.disabled = true;
  button.innerHTML = '<span>Working…</span>';
  try {
    await flushState();
    if (refused()) return;
    const before = Math.max(0, ...S.overview.removals.map((x) => x.id));
    const took = new Set(req.selectedDupes);
    const kinds = [...new Set(r.result.groups.filter((g) => g.files.some((id) => took.has(id))).map((g) => g.kind)), ...(req.selectedOld.length ? ['old'] : [])];
    const out = await invoke('act', { jobId: r.id, req, confirmedDelete: confirmed });
    r.marks.forgetPast();
    A.betterNames = {};
    await reloadJob(r.id);
    await loadOverview();
    const done = S.overview.removals.filter((x) => x.id > before);
    const undoable = done.filter((x) => !x.restoredAt && x.kind !== 'deleted' && (x.kind !== 'recycled' || S.overview.canPutBack));
    r.lastRun = { ids: undoable.map((x) => x.id), kinds };
    await goTo('review');
    const did = [['recycled', out.recycled], ['moved', out.moved], ['renamed', out.renamed], ['deleted', out.deleted]].filter(([, n]) => n).map(([w, n]) => `${nf.format(n)} ${w}`);
    toast((did.join(', ') || 'Nothing done') + '.' + (out.failed.length ? ` ${out.failed.length} could not be done: ${out.failed[0].error}` : ''),
      undoable.length ? { label: 'Undo', run: () => undoEntries(undoable.map((x) => x.id)) } : null);
  } catch (e) {
    fail(e);
    if (S.page === 'goes') redraw();
  }
}
