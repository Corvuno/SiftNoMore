// Exceptions, History and Settings.
'use strict';

const listHtml = (rows, none) => `<ul class="list">${rows.length ? rows.join('') : `<li class="none">${none}</li>`}</ul>`;

function renderExceptions(main) {
  const o = S.overview;
  const r = R();
  const ignored = r.result ? r.result.groups.filter((g) => r.ignored.has(g.key)) : [];
  const protect = pref('protect', []);
  const only = pref('onlyClean', []);
  const above = pref('protectAbove', 0);
  main.innerHTML = `<div class="page"><header><h1>Exceptions</h1><p class="muted">What SpaceWastNoMore leaves alone.</p></header>
    <section class="card"><h2>Kept files</h2><p>Files you chose to keep. They are never suggested for removal.</p>
      ${listHtml(o.kept.slice(0, 500).map((k, i) => `<li><span class="p" title="${esc(k.path)}">${esc(k.path)}</span><span class="m">${ago(k.at)}</span><button data-unkeep="${i}">Stop keeping</button></li>`), 'None yet. Use “Never suggest this file again” on a file in Review.')}
      ${o.kept.length > 500 ? `<p class="hint">and ${nf.format(o.kept.length - 500)} more</p>` : ''}</section>
    <section class="card"><h2>Protected</h2><p>Files whose path matches one of these can never be removed. Use * for anything, like <b>*\\Photos\\*</b>.</p>
      ${listHtml(protect.map((p, i) => `<li><span class="p" title="${esc(p)}">${esc(p)}</span><button data-unprotect="${i}">Remove</button></li>`), 'Nothing protected.')}
      <form class="addrow" data-add="protect"><input type="text" placeholder="A path or a pattern" aria-label="A path or a pattern to protect"><button>Add</button></form>
      <h3>Only remove from these folders</h3><p>With a folder here, everything outside it is protected.</p>
      ${listHtml(only.map((p, i) => `<li><span class="p" title="${esc(p)}">${esc(p)}</span><button data-unonly="${i}">Remove</button></li>`), 'Every folder may be cleaned.')}
      <div class="addrow"><button data-only>Add a folder…</button></div>
      <h3>Large files</h3><div class="addrow"><label>Never remove a file larger than <select data-above>${[0, 1, 5, 10, 50, 100].map((g) => `<option value="${g * 2 ** 30}" ${g * 2 ** 30 === above ? 'selected' : ''}>${g ? g + ' GB' : 'no limit'}</option>`).join('')}</select></label></div></section>
    <section class="card"><h2>What files are to each other</h2><p>What you said once, for every job. It goes by what is in the files, so it holds after a move or a new name.</p>
      <div id="marks"></div></section>
    <section class="card"><h2>Ignored groups in ${esc(job().name)}</h2><p>Groups you told this job to leave alone.</p>
      ${listHtml(ignored.slice(0, 300).map((g, i) => `<li><span class="p" title="${esc(g.label)}">${GROUP[g.kind].chip}: ${esc(g.label)}</span><button data-unignore="${i}">Bring back</button></li>`), 'None.')}
      ${ignored.length ? `<div class="addrow"><button data-unignore="all">Bring all ${nf.format(ignored.length)} back</button></div>` : ''}</section>
    <section class="card"><h2>Skip list</h2><p>Folders and patterns that are never looked in, for every job. Use * for anything, like <b>*\\Steam\\*</b> or <b>*.tmp</b>.</p>
      ${listHtml(o.skip.map((p, i) => `<li><span class="p" title="${esc(p)}">${esc(p)}</span><button data-unskip="${i}">Remove</button></li>`), 'Nothing skipped.')}
      <form class="addrow" data-add="skip"><input type="text" placeholder="A folder path or a pattern" aria-label="A folder or pattern to skip"><button>Add</button></form></section></div>`;

  const page = $('.page', main);
  const redraw = () => { const top = page.scrollTop; render(); $('.page').scrollTop = top; };
  page.onclick = async (e) => {
    const d = e.target.closest('button')?.dataset;
    if (!d) return;
    if (d.unkeep !== undefined) {
      await invoke('unkeep', { paths: [o.kept[d.unkeep].path] }).catch(fail);
      await flushState();
      await reloadJob(r.id).catch(fail);
      for (const other of RT.values()) if (other !== r) other.loaded = false;
      await loadOverview();
      redraw();
    } else if (d.unprotect !== undefined) {
      await saveProtect('protect', protect.filter((_, i) => i !== Number(d.unprotect)));
      redraw();
    } else if (d.unonly !== undefined) {
      await saveProtect('onlyClean', only.filter((_, i) => i !== Number(d.unonly)));
      redraw();
    } else if (d.only !== undefined) {
      const p = await invoke('pick_folder').catch(fail);
      if (!p || only.includes(p)) return;
      await saveProtect('onlyClean', [...only, p]);
      redraw();
    } else if (d.unmark !== undefined) {
      if (await takeBackRelation(Number(d.unmark))) redraw();
    } else if (d.unskip !== undefined) {
      await invoke('remove_skip', { pattern: o.skip[d.unskip] }).catch(fail);
      await loadOverview();
      redraw();
    } else if (d.unignore !== undefined) {
      for (const g of d.unignore === 'all' ? ignored : [ignored[Number(d.unignore)]]) r.ignored.delete(g.key);
      r.view = null;
      queueSave();
      redraw();
    }
  };
  $('[data-above]', page).onchange = (e) => saveProtect('protectAbove', Number(e.target.value));
  invoke('marks').then((marks) => {
    if (!page.isConnected) return;
    $('#marks', page).innerHTML = listHtml(marks.reverse().slice(0, 300).map((m) => `<li><span class="tag">${m.relation === 'unrelated' ? 'Not related' : 'Variants'}</span><span class="p" title="${esc(m.label)}">${esc(m.label)}</span><span class="m">${ago(m.at)}</span><button data-unmark="${m.id}">Take back</button></li>`), 'Nothing yet. Use “Not related” on a group in Review.')
      + (marks.length > 300 ? `<p class="hint">and ${nf.format(marks.length - 300)} more</p>` : '');
  }).catch(fail);
  page.onsubmit = async (e) => {
    e.preventDefault();
    const v = $('input', e.target).value.trim();
    if (!v) return;
    if (e.target.dataset.add === 'protect') {
      await addProtect(v);
      toast(`Protected: files matching ${v} can’t be removed.`);
    } else {
      await invoke('add_skip', { pattern: v }).catch(fail);
      await loadOverview();
    }
    redraw();
  };
}

const KIND_TEXT = { recycled: 'Recycle Bin', moved: 'Moved', renamed: 'Renamed', deleted: 'Deleted for good' };
const UNDO_TEXT = { recycled: 'Put back', moved: 'Move back', renamed: 'Rename back' };

function renderHistory(main) {
  const o = S.overview;
  const rem = o.removals;
  const freed = rem.filter((x) => !x.restoredAt && (x.kind === 'recycled' || x.kind === 'deleted')).reduce((a, x) => a + x.size, 0);
  const entry = (x) => {
    const where = x.to ? ` → ${x.to}` : '';
    const undo = x.restoredAt ? '<span class="tag">undone</span>'
      : x.kind === 'deleted' ? '<span class="tag warn" title="Deleted for good: SpaceWastNoMore cannot bring it back">can’t be undone</span>'
        : x.kind === 'recycled' && !o.canPutBack ? '' : `<button data-back="${x.id}">${UNDO_TEXT[x.kind]}</button>`;
    return `<li><span class="tag ${x.kind === 'deleted' ? 'warn' : ''}">${KIND_TEXT[x.kind] || esc(x.kind)}</span>
      <span class="p" title="${esc(x.path + where)}\n${esc(x.reason)}">${esc(x.path + where)}</span>
      <span class="m" title="${esc(fullDate(x.at))}">${size(x.size)}, ${ago(x.at)}</span>${undo}</li>`;
  };
  main.innerHTML = `<div class="page"><header><h1>History</h1><p class="muted">${many(rem.length, 'step')}, ${size(freed)} taken off the disk.</p></header>
    <section class="card"><h2>What SpaceWastNoMore did to files</h2><p>Newest first. Put back, move back and rename back undo a step as long as the file is still where SpaceWastNoMore left it. A permanent delete can’t be undone.</p>
      ${listHtml(rem.slice(0, 1000).map(entry), 'Nothing done yet.')}</section>
    <section class="card"><h2>Scans</h2>${listHtml(o.scans.map((s) => `<li><span class="p" title="${esc(s.folders)}">${esc(fullDate(s.startedAt))}${s.cancelled ? ' <span class="tag">stopped</span>' : ''}</span><span class="m">${nf.format(s.filesSeen)} files, ${size(s.bytesSeen)}, ${nf.format(s.oldCount)} old, ${nf.format(s.groupCount)} duplicate groups</span></li>`), 'No scans yet.')}</section></div>`;
  $('.page', main).onclick = (e) => {
    const b = e.target.closest('[data-back]');
    if (b) undoEntries([Number(b.dataset.back)]);
  };
}

function renderSettings(main) {
  const look = pref('look', 'system');
  const seg = (attr, value, current, label) => `<button ${attr}="${value}" class="${value === current ? 'on' : ''}" aria-pressed="${value === current}">${label}</button>`;
  main.innerHTML = `<div class="page"><header><h1>Settings</h1></header>
    <section class="card setting"><div><h2>Look</h2><p class="muted">Light, dark, or as Windows is set.</p></div><span class="seg">${[['system', 'As Windows'], ['light', 'Light'], ['dark', 'Dark']].map(([v, l]) => seg('data-look', v, look, l)).join('')}</span></section>
    <section class="card setting"><div><h2>My keep rules</h2><p class="muted">Which file stays in a group when you choose “My rules”.</p></div><button data-rules>Change…</button></section>
    <section class="card setting"><div><h2>Row height</h2><p class="muted">How tall the rows in Review are.</p></div><span class="seg">${[[1, 'Small'], [2, 'Medium'], [3, 'Two lines']].map(([v, l]) => seg('data-rows', v, density(), l)).join('')}</span></section></div>`;
  $('.page', main).onclick = async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.look) { await setLook(b.dataset.look); render(); }
    else if (b.dataset.rows) { await savePref('rowHeight', Number(b.dataset.rows)); render(); }
    else if (b.dataset.rules !== undefined) openRules();
  };
}
