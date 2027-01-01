// Stands in for the Rust side so the window can be tried in a browser. Made-up files only.
// ?big: 20,000 old files and 5,000 groups. ?away: the E: drive is not plugged in.
(function () {
  const now = Math.floor(Date.now() / 1000), M = 30 * 86400;
  const query = new URLSearchParams(location.search);
  const big = query.has('big'), away = query.has('away');
  // The same made-up files on every load, so saved marks and screenshots stay put.
  let seed = 7;
  const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const D = 'C:\\Users\\Sam\\Downloads';
  const files = [];
  const add = (name, dir, size, ageM, kind, origin, ext) => {
    const id = files.length;
    files.push({ id, path: dir + '\\' + name, dir, name, ext: ext || name.split('.').pop().toLowerCase(), kind, size, modified: now - ageM * M, created: now - (ageM + 1) * M, touched: now - ageM * M, origin, kept: false });
    return id;
  };
  const old = [], groups = [];
  // The newer version has the older date: "keep newest" still means 3.0.20.
  const a = add('vlc-3.0.9-win64.exe', D, 42e6, 3, 'installer', 'videolan.org');
  const b = add('vlc-3.0.20-win64.exe', D, 43e6, 14, 'installer', 'videolan.org');
  const c = add('ChromeSetup.exe', D, 1.3e6, 20, 'installer', 'google.com');
  const d = add('holiday-photos.zip', D, 840e6, 5, 'archive', 'drive.google.com');
  const e = add('Firefox Setup 120.0.exe', D, 56e6, 11, 'installer', 'mozilla.org');
  const f = add('setup (1).exe', D, 5e6, 2, 'installer', 'github.com');
  const g = add('setup.exe', D, 5e6, 2, 'installer', 'github.com');
  const h = add('Belastingaangifte 2022.pdf', D, 2.1e6, 30, 'document');
  const i = add('Belastingaangifte 2022 - Kopie.pdf', 'C:\\Users\\Sam\\Documents', 2.1e6, 30, 'document');
  const j = add('ubuntu-24.04-desktop-amd64.iso', D, 6.1e9, 9, 'disk', 'ubuntu.com');
  files[j].originDetail = 'Page: https://ubuntu.com/download/desktop\nFile: https://releases.ubuntu.com/24.04/ubuntu-24.04-desktop-amd64.iso';
  old.push({ file: a, signals: [{ type: 'superseded', newer: 'vlc-3.0.20-win64.exe' }, { type: 'installed', program: 'VLC media player' }] });
  old.push({ file: b, signals: [{ type: 'untouched', months: 14 }, { type: 'installed', program: 'VLC media player' }] });
  old.push({ file: c, signals: [{ type: 'untouched', months: 20 }, { type: 'installed', program: 'Google Chrome' }] });
  old.push({ file: d, signals: [{ type: 'unpacked', folder: D + '\\holiday-photos' }, { type: 'oldArchive', months: 5 }] });
  old.push({ file: e, signals: [{ type: 'untouched', months: 11 }, { type: 'installed', program: 'Mozilla Firefox (x64 en-US)' }] });
  old.push({ file: h, signals: [{ type: 'untouched', months: 30 }] });
  old.push({ file: j, signals: [{ type: 'untouched', months: 9 }] });
  for (let n = 0; n < (big ? 19993 : 4000); n++) {
    const ext = ['pdf', 'zip', 'exe', 'jpg', 'docx', 'mp4'][n % 6];
    const kind = { pdf: 'document', zip: 'archive', exe: 'installer', jpg: 'image', docx: 'document', mp4: 'video' }[ext];
    const id = add(`file-${n}.${ext}`, D + (n % 3 ? '\\Old stuff' : ''), Math.round(rnd() * 3e8), 6 + (n % 40), kind, n % 4 ? 'example.com' : undefined);
    old.push({ file: id, signals: [{ type: 'untouched', months: 6 + (n % 40) }] });
  }
  groups.push({ kind: 'copies', files: [g, f], suggested: g, label: 'setup.exe', fingerprint: '9e107d9d372bb6826bd81d3542a419d6' });
  groups.push({ kind: 'copies', files: [h, i], suggested: h, label: 'Belastingaangifte 2022.pdf', fingerprint: 'e4d909c290d0fb1ca068ffaddf22cbd0' });
  const w1 = add('WindowsClient.zip', D, 6.4e6, 60, 'archive', 'github.com');
  const w2 = add('0.9.5 ValheimPlus Windows Client-4-0-9-5-1-1615635599.zip', D, 6.4e6, 60, 'archive', 'nexusmods.com');
  groups.push({ kind: 'copies', files: [w2, w1], suggested: w2, label: '0.9.5 ValheimPlus Windows Client-4-0-9-5-1-1615635599.zip', fingerprint: 'd41d8cd98f00b204e9800998ecf8427e' });
  groups.push({ kind: 'versions', files: [a, b], suggested: b, newestFirst: [b, a], label: 'vlc', why: ['version', 'size', 'site'], strong: true });
  const z1 = add('7z2301-x64.exe', D, 1.5e6, 12, 'installer', '7-zip.org');
  const z2 = add('7z2408-x64.msi', D, 1.9e6, 4, 'installer', '7-zip.org');
  groups.push({ kind: 'versions', files: [z1, z2], suggested: z2, newestFirst: [z2, z1], label: '7z', why: ['version', 'format', 'size', 'site'], strong: true });
  const t1 = add('Thesis.docx', D, 240e3, 6, 'document');
  const t2 = add('Thesis final.docx', 'C:\\Users\\Sam\\Documents', 260e3, 2, 'document');
  groups.push({ kind: 'similarName', files: [t1, t2], suggested: t2, label: 'Thesis final.docx', why: ['wording', 'size'], strong: true });
  const m1 = add('report.docx', D, 120e3, 4, 'document');
  const m2 = add('report (1).docx', D, 131e3, 3, 'document');
  const m3 = add('report (2).docx', D, 133e3, 2, 'document');
  groups.push({ kind: 'sameName', files: [m1, m2, m3], suggested: m3, label: 'report.docx', why: ['sameName', 'size'], strong: true });
  const s1 = add('invoice-march.pdf', D, 80e3, 4, 'document');
  const s2 = add('invoice-march.pdf', 'C:\\Users\\Sam\\Desktop', 81e3, 3, 'document');
  const q1 = add('report.pdf', D, 310e3, 6, 'document');
  const q2 = add('report (1).pdf', D, 310e3, 5, 'document');
  groups.push({ kind: 'copies', files: [q1, q2], suggested: q1, label: 'report.pdf', fingerprint: '5d41402abc4b2a76b9719d911017c592' });
  groups.push({ kind: 'sameName', files: [s1, s2], suggested: s2, label: 'invoice-march.pdf', why: ['sameName', 'size'], strong: true });
  const p1 = add('holiday-pictures-italy.zip', D, 90e6, 8, 'archive');
  const p2 = add('holiday-pictures-italia.zip', D, 310e6, 7, 'archive');
  groups.push({ kind: 'similarName', files: [p1, p2], suggested: p2, label: 'holiday-pictures-italia.zip', why: ['alike'], strong: false });
  for (let n = 0; n < 300; n++) {
    const x = add(`movie-${n}.mkv`, 'D:\\Films', 1.4e9, 12, 'video');
    const y = add(`movie-${n}.mkv`, 'E:\\Backup\\Films', 1.4e9, 30, 'video');
    groups.push({ kind: 'copies', files: [x, y], suggested: y, label: `movie-${n}.mkv` });
  }
  // Up to 5,000 groups for the speed line: pairs in folders of their own, so they stay sheets.
  if (big) for (let n = 0; groups.length < 5000; n++) {
    const size = 1000 + Math.round(rnd() * 4e7);
    const x = add(`photo-${n}.jpg`, `C:\\Users\\Sam\\Pictures\\${n}`, size, 20, 'image');
    const y = add(`photo-${n} (1).jpg`, D, size, 20, 'image');
    groups.push({ kind: 'copies', files: [x, y], suggested: x, label: `photo-${n}.jpg`, fingerprint: n.toString(16).padStart(32, '0') });
  }
  // Files the scan before did not see, and groups that only a looser match finds.
  for (const id of [w1, t2, m3, 20, 21]) files[id].new = true;
  const loose = (names, from) => { const ids = names.map((n) => add(n, D, 3e6, 4, 'document')); groups.push({ kind: 'similarName', files: ids, suggested: ids[0], label: names[0], why: ['alike'], strong: false, from }); };
  loose(['budget 2023.xlsx', 'budget 2024.xlsx'], 4);
  loose(['notes-monday.txt', 'notes-tuesday.txt', 'notes-friday.txt'], 5);
  const place = (g) => (g.kind === 'copies' ? 0 : g.strong ? 1 : 2);
  groups.sort((x, y) => place(x) - place(y));
  // ---- Jobs, presets and results ----
  const gkey = (g, byId = files) => g.kind + ':' + g.files.map((id) => (byId.get ? byId.get(id) : byId[id]).path.toLowerCase()).sort().join('|');
  for (const g of groups) { g.key = gkey(g); g.folderPick = null; }
  const byIdOf = (r) => new Map(r.files.map((f) => [f.id, f]));
  // A new scan numbers the files anew, as the app does: each id now stands for the next file.
  let scans = 0;
  const renumber = (r) => {
    const ids = r.files.map((f) => f.id);
    const to = new Map(ids.map((id, i) => [id, ids[(i + scans) % ids.length]]));
    const at = (id) => to.get(id);
    return { ...r,
      files: r.files.map((f) => ({ ...f, id: at(f.id) })).sort((a, b) => a.id - b.id),
      old: r.old.map((o) => ({ ...o, file: at(o.file) })),
      groups: r.groups.map((g) => ({ ...g, files: g.files.map(at), suggested: at(g.suggested), newestFirst: g.newestFirst?.map(at) })) };
  };
  const used = (gs, os) => { const ids = new Set(os.map((o) => o.file)); for (const g of gs) for (const id of g.files) ids.add(id); return files.filter((f) => ids.has(f.id)); };
  const within = (path, folder) => path.toLowerCase().startsWith(folder.toLowerCase().replace(/\\+$/, '') + '\\');
  // What the last scan saw in each folder, by kind.
  const folderStats = (list, paths, extra) => paths.map((path) => {
    const kinds = {};
    let n = 0, bytes = 0;
    for (const f of list) if (within(f.path, path)) { n++; bytes += f.size; kinds[f.kind] = (kinds[f.kind] || 0) + f.size; }
    for (const [k, v] of Object.entries(extra[path] || {})) { kinds[k] = (kinds[k] || 0) + v; bytes += v; n += 40; }
    return { path, files: n, bytes, kinds };
  });
  const fullResult = () => ({ startedAt: now - 7300, finishedAt: now - 7200, folders: [D], files: used(groups, old), old, groups: groups.filter((g) => !(g.from > 3)), matched: { settings: baseSettings() }, stats: { filesSeen: 48211, bytesSeen: 312e9, foldersSeen: 3100, unreadable: 0, hashedBytes: 9e9, folders: folderStats(used(groups, old), [D, 'D:\\Films', 'E:\\Backup'], { [D]: { document: 9e9, video: 14e9, image: 2e9, other: 1e9 } }) }, cancelled: false });
  const filmGroups = groups.filter((g) => g.label.startsWith('movie-'));
  const filmsResult = () => ({ startedAt: now - 100, finishedAt: now - 60, folders: ['D:\\Films'], files: used(filmGroups, []), old: [], groups: filmGroups, stats: { filesSeen: 1800, bytesSeen: 900e9, foldersSeen: 40, unreadable: 0, hashedBytes: 3e9, folders: folderStats(used(filmGroups, []), ['D:\\Films', 'E:\\Backup'], {}) }, cancelled: false });

  const BUILTIN = [
    ['quick', 'Quick scan', 'Old files and copies, big files only. Fast: names and sizes first.', true, true, { untouchedMonths: 12, archiveMonths: 6, minSize: 1 << 20, compare: 'easy' }],
    ['thorough', 'Thorough clean', 'Everything SpaceWastNoMore can tell, small files too, and names that are only alike.', true, true, {}],
    ['easy', 'Easy duplicates', 'The same file twice, checked by MD5, whatever the name.', false, true, { compare: 'easy' }],
    ['advanced', 'Advanced duplicates', 'Also variants: other versions, formats and builds, and names that are alike.', false, true, {}],
    ['installers', 'Installer leftovers', 'Installers that are installed already, replaced by a newer version, or just old.', true, false, { untouchedMonths: 3, extensions: ['exe', 'msi', 'msix', 'msixbundle', 'appx', 'appxbundle'] }],
    ['archives', 'Old archives', 'Zip, 7z, rar and the like that are old or already unpacked.', true, false, { untouchedMonths: 12, archiveMonths: 6, extensions: ['zip', '7z', 'rar', 'tar', 'gz', 'tgz', 'bz2', 'xz', 'zst', 'cab'] }],
  ].map(([id, name, description, findOld, findDupes, o]) => ({ id, name, description, findOld, findDupes, settings: baseSettings(o) }));
  function baseSettings(o = {}) {
    return { untouchedMonths: 6, archiveMonths: 3, minSize: 1024, maxSize: 0, looseness: 3, checks: { name: true, version: true, size: true, site: true }, dateBy: 'modified', dateFrom: null, dateTo: null, extensions: [], skipSystem: false, compare: 'advanced', kinds: { copies: true, versions: true, sameName: true, similarName: true }, ...o };
  }
  const userPresets = [];
  const pool = [D, 'D:\\Films', 'E:\\Backup'];
  const jobs = [
    { id: 1, name: 'Downloads', folders: [{ path: D, active: true, recursive: true }, { path: 'D:\\Films', active: false, recursive: true }, { path: 'E:\\Backup', active: false, recursive: true }], findOld: true, findDupes: true, preset: null, settings: baseSettings(), step: 'results', list: 'old' },
    { id: 2, name: 'Films', folders: [{ path: D, active: false, recursive: true }, { path: 'D:\\Films', active: true, recursive: true }, { path: 'E:\\Backup', active: true, recursive: false }], findOld: false, findDupes: true, preset: 'easy', settings: baseSettings({ compare: 'easy' }), step: 'setup', list: 'dupes' },
  ];
  const results = { 1: location.hash === '#empty' ? null : fullResult(), 2: null };
  const states = { 1: { selOld: [], selDupes: [], reviewed: [], ignored: [] }, 2: { selOld: [], selDupes: [], reviewed: [], ignored: [] } };
  let nextJob = 3, droppedOnce = location.hash === '#dropped' ? 3 : 0;
  const ov = {
    skip: ['*\\$RECYCLE.BIN', '*\\.git', '*\\node_modules', '*\\System Volume Information'],
    kept: [], settings: { activeJob: '1' }, removals: [], canPutBack: true,
    scans: [{ id: 1, startedAt: now - 7300, finishedAt: now - 7200, folders: D, filesSeen: 48211, bytesSeen: 312e9, oldCount: old.length, groupCount: groups.length, cancelled: false }],
  };
  const norm = (p) => p.replace(/\\/g, '/').toLowerCase();
  const rankOf = (path, order) => { let best = -1, len = -1; order.forEach((f, i) => { const n = norm(f).replace(/\/$/, ''); if (norm(path).startsWith(n + '/') && n.length > len) { len = n.length; best = i; } }); return best < 0 ? null : best; };
  const picks = (r, job) => {
    const byId = byIdOf(r);
    const order = job.folders.filter((f) => f.active).map((f) => f.path);
    return r.groups.map((g) => {
      if (g.kind !== 'copies') return null;
      let best = null, tied = false;
      for (const id of g.files) { const rk = rankOf(byId.get(id).path, order); if (rk === null) continue; if (best === null || rk < best.rk) { best = { rk, id }; tied = false; } else if (rk === best.rk) tied = true; }
      return tied || !best ? null : best.id;
    });
  };
  const withPicks = (r, job) => { if (r) picks(r, job).forEach((p, i) => { r.groups[i].folderPick = p; }); return r; };
  const counts = () => { const c = {}; for (const j of jobs) { const r = results[j.id]; if (r) c[j.id] = { old: r.old.length, groups: r.groups.length, finishedAt: r.finishedAt, reviewed: states[j.id].reviewed.length }; } return c; };
  const jobOf = (id) => jobs.find((j) => j.id === id);
  const running = new Map();
  // With ?away the files on E: are marked, and named above the list.
  const unplugged = (result) => {
    if (!away || !result) return [];
    let n = 0;
    for (const f of result.files) if (f.path.startsWith('E:\\')) { f.away = true; n++; }
    return n ? [{ path: 'E:\\Backup', files: n }] : [];
  };
  let histId = 0;
  const disk = new Set(files.map((f) => f.path.toLowerCase()));
  // A small copy of what core/src/plan.rs does, so the Act step can be tried in a browser.
  const baseOf = (p) => p.split('\\').pop();
  const dirOf = (p) => p.slice(0, p.lastIndexOf('\\'));
  const cleanOf = (name) => { const m = name.match(/^(.+?)(?:\s*\(\d{1,3}\)|\s*-\s*(?:copy|kopie)(?:\s*\(\d+\))?|\s\d{1,2})(\.[A-Za-z0-9]+)?$/i); return m ? m[1] + (m[2] || '') : null; };
  const numberedName = (name, n) => name.replace(/(\.[^.]*)?$/, ` (${n})$1`);
  const joinPath = (a, b) => a.replace(/\\+$/, '') + (b ? '\\' + b : '\\');
  // The app refuses a request made from another result than the one it holds.
  const sameResult = (r, req) => { if (req.result !== r.finishedAt) throw 'This job was scanned again. Look over the list again.'; };
  const buildPlan = (r, req, job) => {
    sameResult(r, req);
    const gone = (f) => away && f.path.startsWith('E:\\');
    const unreachable = new Set(r.files.filter(gone).map((f) => f.id));
    const outOfReach = (g) => g.files.some((id) => unreachable.has(id));
    let awayGroups = 0;
    const order = job.folders.filter((f) => f.active).map((f) => f.path);
    const byId = new Map(r.files.map((f) => [f.id, f]));
    const locked = new Set([...req.locked, ...r.files.filter((f) => f.kept || gone(f)).map((f) => f.id)]);
    const selD = new Set(req.selectedDupes), selO = new Set(req.selectedOld);
    const goes = [], goSet = new Set(), stays = [], acted = [];
    let undecided = 0;
    for (const sg of req.shownGroups) {
      const g = r.groups.find((x) => x.key === sg.key);
      if (!g) continue;
      const level = g.kind === 'copies' ? 'sure' : 'notSure';
      const strat = level === 'sure' ? req.sure : req.notSure;
      if (strat === 'leave') continue;
      if (outOfReach(g)) { awayGroups++; continue; }
      const ids = sg.files.filter((id) => g.files.includes(id) && byId.has(id));
      let remove, keepers;
      if (strat === 'selected') {
        remove = ids.filter((id) => selD.has(id) && !locked.has(id));
        keepers = ids.filter((id) => !remove.includes(id) && !locked.has(id));
      } else {
        if (ids.length < 2) continue;
        let keep = null;
        const fs = ids.map((id) => byId.get(id));
        if (!ids.some((id) => locked.has(id))) {
          if (strat === 'folderOrder') {
            let best = null, tied = false;
            if (g.kind === 'copies') for (const f of fs) { const rk = rankOf(f.path, order); if (rk === null) continue; if (best === null || rk < best.rk) { best = { rk, id: f.id }; tied = false; } else if (rk === best.rk) tied = true; }
            if (!best || tied) { undecided++; continue; }
            keep = best.id;
          } else {
            const key = (f) => (strat === 'newest' ? f.modified : strat === 'oldest' ? -f.modified : f.size);
            keep = fs.slice().sort((a, b) => key(b) - key(a) || a.id - b.id)[0].id;
            if (strat === 'newest') keep = (g.newestFirst || []).find((id) => ids.includes(id)) ?? keep;
          }
        }
        remove = ids.filter((id) => id !== keep && !locked.has(id));
        keepers = keep === null ? [] : [keep];
      }
      if (!remove.length) continue;
      acted.push(g);
      for (const id of remove) if (!goSet.has(id)) { goSet.add(id); goes.push([id, level, g]); }
      for (const id of keepers) stays.push([id, level, g]);
    }
    if (req.old === 'selected') for (const id of req.shownOld) if (selO.has(id) && !locked.has(id) && byId.has(id) && !goSet.has(id)) { goSet.add(id); goes.push([id, 'old', null]); }
    const seen = new Set();
    const stay2 = stays.filter(([id]) => !goSet.has(id) && !seen.has(id) && seen.add(id));
    const wiped = r.groups.filter((g) => g.files.length >= 2 && g.files.every((id) => goSet.has(id))).map((g) => g.label);
    const taken = new Set(), vacated = new Set();
    const busy = (p) => taken.has(p.toLowerCase()) || (disk.has(p.toLowerCase()) && !vacated.has(p.toLowerCase()));
    const free = (dir, name) => { let p = joinPath(dir, name), n = 1; while (busy(p)) { n++; p = joinPath(dir, numberedName(name, n)); } taken.add(p.toLowerCase()); return p; };
    const plan = { items: [], better: [], ops: [], skipped: [], undecided, away: awayGroups, wiped, totals: { go: 0, goBytes: 0, stay: 0, keptMoved: 0, renamed: 0 } };
    for (const [id, level, g] of goes) {
      const f = byId.get(id);
      let fate = 'recycle', kind = 'recycle', to = null;
      if (req.removal.type === 'delete') { fate = 'delete'; kind = 'delete'; }
      if (req.removal.type === 'move') {
        const roots = order.filter((o) => norm(f.dir) === norm(o) || norm(f.dir).startsWith(norm(o).replace(/\/$/, '') + '/')).sort((a, b) => b.length - a.length);
        const rel = req.removal.keepStructure && roots.length ? f.dir.slice(roots[0].length).replace(/^\\+/, '') : '';
        to = free(joinPath(req.removal.to, rel).replace(/\\$/, ''), f.name); fate = 'move'; kind = 'move';
      }
      vacated.add(f.path.toLowerCase());
      plan.ops.push({ id, kind, from: f.path, to, reason: g ? 'Duplicate: ' + g.label : 'Old download' });
      plan.items.push({ id, path: f.path, level, group: g ? g.label : null, fate, movedTo: to, renamedTo: null });
      plan.totals.go++; plan.totals.goBytes += f.size;
    }
    const renames = [];
    for (const [id, level, g] of stay2) {
      const f = byId.get(id);
      const item = { id, path: f.path, level, group: g.label, fate: 'stays', movedTo: null, renamedTo: null };
      let here = f.path;
      if (req.moveKept) { const to = free(req.moveKept, f.name); vacated.add(f.path.toLowerCase()); plan.ops.push({ id, kind: 'move', from: f.path, to, reason: 'Kept file of ' + g.label }); plan.totals.keptMoved++; item.movedTo = to; here = to; }
      // A kept file whose name says little, next to a copy that goes and says more.
      const names = [...new Set(goes.filter((x) => x[2] && x[2] === g && g.kind === 'copies').map((x) => cleanOf(byId.get(x[0]).name) || byId.get(x[0]).name))].filter((n) => /^(setup|windowsclient)/i.test(f.name) && n.length > f.name.length);
      if (names.length) plan.better.push({ id, path: f.path, names });
      const wanted = names.includes(req.betterNames?.[id]) ? req.betterNames[id] : null;
      if (req.renameKept || wanted) {
        const clean = wanted || cleanOf(baseOf(here));
        if (clean) {
          const target = joinPath(dirOf(here), clean).replace(/\\$/, '');
          if (busy(target)) plan.skipped.push({ id, path: f.path, reason: `“${clean}” is already in that folder` });
          else { taken.add(target.toLowerCase()); vacated.add(here.toLowerCase()); renames.push({ id, kind: 'rename', from: here, to: target, reason: 'Renamed to its clean name' }); plan.totals.renamed++; item.renamedTo = target; }
        }
      }
      plan.totals.stay++;
      plan.items.push(item);
    }
    plan.ops.push(...renames);
    return plan;
  };
  // The app matches the saved files again; here the made-up groups are only sifted.
  const marks = [];
  const regroup = (id) => {
    const r = results[id];
    if (running.has(id)) throw 'This job is scanning. Wait until it is done.';
    if (!r?.matched) throw "These results can't be matched again. Scan with Advanced first.";
    const { looseness, checks } = r.matched.settings;
    const off = { alike: 'name', version: 'version' };
    const byPath = new Map(r.files.map((f) => [f.path, f]));
    const all = groups.map((g) => ({ ...g, files: g.files.map((x) => byPath.get(files[x].path)?.id).filter((x) => x !== undefined), suggested: byPath.get(files[g.suggested].path)?.id, newestFirst: g.newestFirst?.map((x) => byPath.get(files[x].path)?.id) }));
    const byId = byIdOf(r);
    r.groups = all.filter((g) => g.files.length > 1 && (g.kind === 'copies' || ((g.from || (g.strong ? 1 : 3)) <= looseness && !(g.why || []).some((w) => off[w] && !checks[off[w]])))).map((g) => {
      const m = marks.filter((x) => g.files.filter((f) => x.paths.includes(byId.get(f).path)).length > 1).pop();
      return m?.relation === 'unrelated' ? null : m ? { ...g, known: true } : g;
    }).filter(Boolean);
    return JSON.parse(JSON.stringify(withPicks(r, jobOf(id)).groups));
  };
  const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
  const handlers = {
    job_match: async ({ id, looseness, checks }) => { await wait(120); if (results[id]?.matched) Object.assign(results[id].matched.settings, { looseness, checks }); Object.assign(jobOf(id).settings, { looseness, checks }); return regroup(id); },
    mark_files: async ({ id, files: ids, relation }) => {
      await wait(200);
      const byId = byIdOf(results[id]);
      const fs = ids.map((x) => byId.get(x));
      if (fs.length < 2) throw 'Choose at least two files that differ.';
      const mark = (marks[marks.length - 1]?.id || 0) + 1;
      marks.push({ id: mark, at: now, label: fs.map((f) => f.name).join(', '), relation, contents: [], paths: fs.map((f) => f.path) });
      return { mark, groups: regroup(id) };
    },
    marks: () => JSON.parse(JSON.stringify(marks)),
    unmark: ({ mark }) => { marks.splice(marks.findIndex((m) => m.id === mark), 1); },
    overview: () => JSON.parse(JSON.stringify({ ...ov, jobs, counts: counts(), presets: BUILTIN, userPresets })),
    job_create: () => { const q = BUILTIN[1]; let n = 1; while (jobs.some((j) => j.name.toLowerCase() === 'job ' + n)) n++; const j = { id: nextJob++, name: 'Job ' + n, folders: pool.map((path) => ({ path, active: false, recursive: true })), findOld: q.findOld, findDupes: q.findDupes, preset: q.id, settings: JSON.parse(JSON.stringify(q.settings)), step: 'setup', list: 'old' }; jobs.push(j); states[j.id] = { selOld: [], selDupes: [], reviewed: [], ignored: [] }; results[j.id] = null; return JSON.parse(JSON.stringify(j)); },
    job_duplicate: ({ id }) => { const j = JSON.parse(JSON.stringify(jobOf(id))); j.id = nextJob++; j.name += ' copy'; j.step = 'setup'; jobs.push(j); states[j.id] = { selOld: [], selDupes: [], reviewed: [], ignored: [] }; results[j.id] = null; return j; },
    job_save: ({ job }) => { if (!job.findOld && !job.findDupes) throw 'A job has to look for at least one thing.'; Object.assign(jobOf(job.id), JSON.parse(JSON.stringify(job))); },
    job_delete: ({ id }) => { jobs.splice(jobs.findIndex((j) => j.id === id), 1); delete results[id]; },
    job_open: ({ id }) => {
      const r = results[id];
      const d = id === 1 && r ? droppedOnce : 0;
      droppedOnce = 0;
      const copy = withPicks(r && JSON.parse(JSON.stringify(r)), jobOf(id));
      return JSON.stringify({ result: copy, state: states[id], dropped: d, away: unplugged(copy) });
    },
    job_state_save: ({ id, state }) => { states[id] = state; },
    job_picks: ({ id }) => (results[id] ? picks(results[id], jobOf(id)) : []),
    preset_save: ({ name, values }) => { const id = 'u' + (userPresets.length + 1); userPresets.push({ id, name, ...JSON.parse(JSON.stringify(values)) }); return id; },
    preset_rename: ({ id, name }) => { userPresets.find((p) => p.id === id).name = name; },
    preset_delete: ({ id }) => { userPresets.splice(userPresets.findIndex((p) => p.id === id), 1); jobs.forEach((j) => { if (j.preset === id) j.preset = null; }); },
    keep: ({ paths }) => { for (const p of paths) { ov.kept.unshift({ path: p, at: now }); for (const fl of [...files, ...Object.values(results).flatMap((r) => r?.files || [])]) if (fl.path === p) fl.kept = true; } for (const r of Object.values(results)) if (r) { const byId = byIdOf(r); r.old = r.old.filter((o) => !byId.get(o.file).kept); } },
    unkeep: ({ paths }) => { ov.kept = ov.kept.filter((k) => !paths.includes(k.path)); for (const fl of [...files, ...Object.values(results).flatMap((r) => r?.files || [])]) if (paths.includes(fl.path)) fl.kept = false; },
    set_setting: ({ key, value }) => { ov.settings[key] = value; },
    plan_act: ({ jobId, req }) => buildPlan(results[jobId], req, jobOf(jobId)),
    act: ({ jobId, req, confirmedDelete }) => {
      if (req.removal.type === 'delete' && !confirmedDelete) throw 'Deleting for good has to be confirmed first.';
      const plan = buildPlan(results[jobId], req, jobOf(jobId));
      const out = { recycled: 0, moved: 0, renamed: 0, deleted: 0, failed: [] };
      const word = { recycle: 'recycled', move: 'moved', rename: 'renamed', delete: 'deleted' };
      const changed = new Set();
      const byId = byIdOf(results[jobId]);
      const gonePaths = new Set();
      for (const op of plan.ops) {
        const f = byId.get(op.id);
        if (op.kind === 'move') { let to = op.to, n = 1; while (disk.has(to.toLowerCase())) { n++; to = joinPath(dirOf(op.to), numberedName(baseOf(op.from), n)); } op.to = to; disk.add(to.toLowerCase()); }
        if (op.kind === 'rename') disk.add(op.to.toLowerCase());
        disk.delete(op.from.toLowerCase());
        ov.removals.unshift({ id: ++histId, at: now, kind: word[op.kind], path: op.from, to: op.to || null, size: f.size, reason: op.reason, restoredAt: null });
        out[word[op.kind]]++;
        changed.add(op.id);
        gonePaths.add(f.path);
      }
      for (const [k, r] of Object.entries(results)) {
        if (!r) continue;
        const here = byIdOf(r);
        const left = new Set(r.files.filter((f) => !gonePaths.has(f.path)).map((f) => f.id));
        const groups2 = r.groups.map((g) => ({ ...g, files: g.files.filter((i) => left.has(i)) })).filter((g) => g.files.length > 1);
        groups2.forEach((g) => { g.key = gkey(g, here); });
        results[k] = { ...r, files: r.files.filter((f) => left.has(f.id)), old: r.old.filter((o) => left.has(o.file)), groups: groups2 };
      }
      return out;
    },
    undo: ({ id }) => {
      const x = ov.removals.find((r) => r.id === id);
      if (x.kind === 'deleted') throw "A permanent delete can't be undone.";
      x.restoredAt = now;
    },
    scan: ({ jobId }) => new Promise((res, rej) => {
      if (running.has(jobId)) return rej('This job is already scanning.');
      if (running.size >= 3) return rej('Three scans are running; wait or stop one.');
      const job = jobOf(jobId);
      if (!job.folders.some((f) => f.active)) return rej('Tick at least one folder to look in first.');
      running.set(jobId, { stop: false });
      let n = 0;
      const t = setInterval(() => {
        n += 5000;
        listeners['scan-progress']?.({ payload: n < 30000 ? { jobId, phase: 'looking', files: n } : { jobId, phase: 'comparing', done: n - 30000, total: 20000 } });
        const stop = running.get(jobId).stop;
        if (stop || n >= 50000) {
          clearInterval(t);
          running.delete(jobId);
          if (stop) return res(JSON.stringify({ result: null, state: states[jobId], dropped: 0 }));
          const before = results[jobId]?.finishedAt || 0;
          results[jobId] = jobId === 1 ? fullResult() : filmsResult();
          results[jobId].finishedAt = Math.max(before + 1, Math.floor(Date.now() / 1000));
          if (job.findOld === false) results[jobId].old = [];
          if (job.settings.compare === 'easy') results[jobId].groups = results[jobId].groups.filter((g) => g.kind === 'copies');
          scans++;
          results[jobId] = renumber(results[jobId]);
          const copy = withPicks(JSON.parse(JSON.stringify(results[jobId])), job);
          res(JSON.stringify({ result: copy, state: states[jobId], dropped: 0, away: unplugged(copy) }));
        }
      }, 150);
    }),
    cancel_scan: ({ jobId }) => { if (running.has(jobId)) running.get(jobId).stop = true; },
    pick_folder: () => 'C:\\Users\\Sam\\Desktop',
    add_folders: ({ jobId, paths }) => { for (const path of paths) { if (!pool.some((p) => p.toLowerCase() === path.toLowerCase())) pool.push(path); for (const j of jobs) { const f = j.folders.find((x) => x.path.toLowerCase() === path.toLowerCase()); if (f) { if (j.id === jobId) f.active = true; } else j.folders.push({ path, active: j.id === jobId, recursive: true }); } } },
    remove_folder: ({ path }) => { pool.splice(pool.indexOf(path), 1); jobs.forEach((j) => { j.folders = j.folders.filter((f) => f.path !== path); }); },
    add_skip: ({ pattern }) => ov.skip.push(pattern), remove_skip: ({ pattern }) => { ov.skip = ov.skip.filter((p) => p !== pattern); },
    show_in_folder: () => {}, open_file: () => {},
  };
  const listeners = {};
  // For looking at what was asked of the app.
  window.mock = { ov, states, jobs };
  window.__TAURI__ = {
    core: { invoke: async (cmd, args) => { if (!handlers[cmd]) throw new Error('mock: ' + cmd); return handlers[cmd](args || {}); } },
    event: { listen: async (name, cb) => { listeners[name] = cb; return () => {}; } },
  };
})();
