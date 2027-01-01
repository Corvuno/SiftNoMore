// The logic of choosing: marks, keep rules, lock, undo, filters, folder pairs. No page code, so it
// runs in the window (a script tag) and under `node --test` alike.
'use strict';

const Select = (() => {
  const UNDO_STEPS = 40;

  // ---------- Marks ----------

  // One mark per file ('keep', 'remove' or none), which of them were set by hand, and which are
  // locked. `flags.fixed(id)` says a file is kept or protected, `flags.away(id)` that its drive
  // is not there. Neither can ever be marked remove, and away files are not changed at all.
  // Optional: `stuck(id)`, the plan would leave it alone (see `stuckFiles`); `copies(id)`, the
  // groups of identical files it is in, as lists of ids; `onChange()`, after marks changed.
  function createMarks(flags) {
    const mark = new Map();
    const own = new Set();
    const locked = new Set();
    let past = [];
    let step = null; // the changes of the action under way: id -> how the file was

    const stuck = (id) => !!flags.stuck?.(id);
    // A remove mark on a stuck file is not shown or acted on, but kept for when it is free again.
    const get = (id) => { const m = mark.get(id) || ''; return m === 'remove' && stuck(id) ? '' : m; };
    const was = (id) => [mark.get(id) || '', own.has(id), locked.has(id)];
    const put = (id, [m, o, l]) => {
      m ? mark.set(id, m) : mark.delete(id);
      o ? own.add(id) : own.delete(id);
      l ? locked.add(id) : locked.delete(id);
    };
    const set = (id, m, o, l) => {
      const before = was(id);
      if (before[0] === m && before[1] === o && before[2] === l) return false;
      if (!step.has(id)) step.set(id, before);
      put(id, [m, o, l]);
      return true;
    };
    // Runs one action as one step of undo. `also` takes back whatever else the action did.
    const action = (fn, also) => {
      step = new Map();
      const out = fn();
      out.changed = step.size;
      if (step.size) {
        past.push({ files: step, also });
        if (past.length > UNDO_STEPS) past.shift();
      }
      const changed = step.size;
      step = null;
      if (changed) flags.onChange?.();
      return out;
    };

    const canRemove = (id) => !flags.fixed(id) && !flags.away(id) && !stuck(id) && !locked.has(id);
    // Whether removing it would leave a group of identical files with none that surely stays.
    const lastCopy = (id) => (flags.copies?.(id) || []).some((ids) => ids.every((o) => o === id || flags.away(o) || mark.get(o) === 'remove'));

    // A choice made by hand: 'keep', 'remove', 'off' (no mark), 'invert', 'lock' or 'unlock'.
    function handOne(id, verb) {
      if (flags.away(id)) return false;
      const l = locked.has(id);
      const m = get(id);
      if (verb === 'unlock') { if (l) set(id, m, true, false); return true; }
      if (l) return false;
      if (verb === 'lock') set(id, 'keep', true, true);
      else if (verb === 'off') set(id, '', false, false);
      else {
        const next = verb !== 'invert' ? verb : m === 'keep' ? 'remove' : m === 'remove' ? 'keep' : '';
        if (next === 'remove' && (flags.fixed(id) || stuck(id))) return false;
        if (next) set(id, next, true, false);
      }
      return true;
    }

    return {
      get,
      isOwn: (id) => own.has(id),
      isLocked: (id) => locked.has(id),
      canRemove,
      get depth() { return past.length; },
      lockedIds: () => [...locked],
      ids: (m) => [...mark.keys()].filter((id) => get(id) === m),

      hand(ids, verb, also) {
        return action(() => {
          let skipped = 0;
          for (const id of ids) if (!handOne(id, verb)) skipped++;
          return { skipped };
        }, also);
      },

      // Several choices by hand in one step: [[id, verb], …].
      choose(pairs, also) {
        return action(() => {
          let skipped = 0;
          for (const [id, verb] of pairs) if (!handOne(id, verb)) skipped++;
          return { skipped };
        }, also);
      },

      // A keep rule over groups, each {ids, pick(candidates) -> id or null, away, reach}. It looks
      // at all of `ids`, but removes only what `reach(id)` says it may (all, when left out). It never
      // changes a file marked by hand or locked, removes nothing from a group with an `away` file,
      // and never removes the last copy of identical files. `left` counts the groups the rule
      // could not decide.
      rule(groups, also) {
        return action(() => {
          let left = 0;
          // Across groups that share a file: what one group keeps, a later one does not remove.
          const stays = new Set();
          const goes = new Set();
          const free = (id) => !own.has(id) && !locked.has(id);
          for (const g of groups) {
            const usable = g.ids.filter((id) => !flags.away(id));
            // A kept or protected file is the one that stays.
            let keeper = null;
            const fixed = usable.filter(flags.fixed);
            if (!fixed.length) {
              const candidates = usable.filter((id) => !(own.has(id) && mark.get(id) === 'remove') && !goes.has(id));
              if (!candidates.length) continue;
              keeper = g.pick(candidates);
              if (keeper === null || keeper === undefined) { left++; continue; }
              if (free(keeper)) set(keeper, 'keep', false, false);
              stays.add(keeper);
            }
            for (const id of usable) {
              if (g.away || id === keeper || (g.reach && !g.reach(id)) || !free(id) || flags.fixed(id) || stuck(id) || stays.has(id) || lastCopy(id)) continue;
              set(id, 'remove', false, false);
              goes.add(id);
            }
          }
          return { left };
        }, also);
      },

      undo() {
        const s = past.pop();
        if (!s) return false;
        for (const [id, [m, o, l]] of s.files) {
          if (flags.away(id)) continue;
          // Kept or protected since that step: the remove mark stays off.
          put(id, [m === 'remove' && flags.fixed(id) ? '' : m, o, l]);
        }
        if (s.also) s.also();
        flags.onChange?.();
        return true;
      },
      forgetPast() { past = []; },
      // Carries the undo steps over to marks read again from the same result.
      takePast(other) { past = other.past(); },
      past: () => past,

      // Drops remove marks from files that became kept or protected.
      sanitize() {
        for (const [id, m] of mark) if (m === 'remove' && flags.fixed(id)) mark.delete(id);
      },

      // What was saved, by path. `idOf(path)` gives a file's id or undefined.
      load(state, idOf) {
        mark.clear(); own.clear(); locked.clear(); past = [];
        const ids = (paths) => (paths || []).map(idOf).filter((id) => id !== undefined);
        for (const id of ids(state.keep)) mark.set(id, 'keep');
        // A tick in either of the two old lists loads as remove.
        for (const id of ids([...(state.selOld || []), ...(state.selDupes || [])])) if (!flags.fixed(id)) mark.set(id, 'remove');
        // Saved before hand choices were told apart (no `own`, or no `view`, which the app writes
        // empty for those): every mark there is was set by hand.
        for (const id of !state.own || !state.view ? [...mark.keys()] : ids(state.own)) own.add(id);
        for (const id of ids(state.locked)) { locked.add(id); mark.set(id, 'keep'); }
      },

      // The marks as they are saved. A removed file is listed in every list it is in.
      save(pathOf, oldIds, groupIds) {
        const paths = (ids) => ids.map(pathOf).filter(Boolean);
        const removed = [...mark.keys()].filter((id) => mark.get(id) === 'remove');
        return {
          selOld: paths(removed.filter((id) => oldIds.has(id))),
          // A file in no list for now (a tighter slider) keeps its mark here.
          selDupes: paths(removed.filter((id) => groupIds.has(id) || !oldIds.has(id))),
          keep: paths(this.ids('keep')),
          own: paths([...own]),
          locked: paths([...locked]),
        };
      },
    };
  }

  // ---------- Keep rules ----------

  const normDir = (p) => p.replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();
  const inFolder = (f, folder) => normDir(f.path).startsWith(normDir(folder) + '\\');
  const COPY_MARK = /(\s*[([]\d{1,3}[)\]]|[\s_-]*[([]?(copy|kopie|kopia|copie|copia|kopio|kopya)[)\]]?(\s*[([]?\d{1,3}[)\]]?)?)$/i;
  const hasCopyMark = (name) => {
    const stem = name.replace(/\.[^.]+$/, '');
    return COPY_MARK.test(stem) || /^(copy of|kopie van|copie de|kopie von|copia de)\s/i.test(stem);
  };

  // Each rule scores a file; higher means "rather keep this one". A chain is tried in order,
  // the next rule only deciding between files the earlier ones found equal.
  const CHAIN_RULES = {
    folderOrder: { label: 'In the folder higher in this job’s list (identical copies only)', score: (f, g) => (g.folderPick === f.id ? 1 : 0) },
    notRemoveFirst: { label: 'Not in a “remove from here first” folder', score: (f, g, env) => (env.removeFirst.some((p) => inFolder(f, p)) ? 0 : 1) },
    nomark: { label: 'No copy mark in the name, like (1) or - Copy', score: (f) => (hasCopyMark(f.name) ? 0 : 1) },
    suggested: { label: 'Suggested', score: (f, g) => (f.id === g.suggested ? 1 : 0) },
    newest: { label: 'Newest', score: (f, g) => (g.newestFirst && g.newestFirst.length ? -g.newestFirst.indexOf(f.id) : f.modified) },
    oldest: { label: 'Oldest', score: (f, g) => (g.newestFirst && g.newestFirst.length ? g.newestFirst.indexOf(f.id) : -f.modified) },
    largest: { label: 'Largest', score: (f) => f.size },
    smallest: { label: 'Smallest', score: (f) => -f.size },
    shortest: { label: 'Shortest name', score: (f) => -f.name.length },
    shortpath: { label: 'Shortest path', score: (f) => -f.path.length },
    origin: { label: 'Has a known download origin', score: (f) => (f.origin ? 1 : 0) },
  };
  const DEFAULT_CHAIN = ['folderOrder', 'notRemoveFirst', 'nomark', 'suggested'];
  const chainOf = (saved) => (saved || DEFAULT_CHAIN).map((k) => (k === 'preferred' ? 'folderOrder' : k)).filter((k, i, a) => CHAIN_RULES[k] && a.indexOf(k) === i);

  // The nine rules of the Select pane, in their order.
  const QUICK = [
    ['best', 'Best', ['suggested']],
    ['newest', 'Newest', ['newest']],
    ['oldest', 'Oldest', ['oldest']],
    ['largest', 'Largest file', ['largest']],
    ['shortest', 'Shortest name', ['shortest', 'suggested']],
    ['shortpath', 'Shortest path', ['shortpath', 'suggested']],
    ['folderOrder', 'Folder order', null],
    ['mine', 'My rules', null],
    ['smallest', 'Smallest file', ['smallest']],
  ];

  function pickByChain(g, chain, ids, env) {
    let best = ids[0];
    for (const id of ids.slice(1)) {
      for (const k of chain) {
        const a = CHAIN_RULES[k].score(env.file(id), g, env);
        const b = CHAIN_RULES[k].score(env.file(best), g, env);
        if (a !== b) { if (a > b) best = id; break; }
      }
    }
    return best;
  }

  // The file a rule keeps among `ids` of group `g`, or null when the rule does not decide.
  // `env`: {file(id), chain, removeFirst}.
  function pick(rule, g, ids, env) {
    if (rule === 'folderOrder') return ids.includes(g.folderPick) ? g.folderPick : null;
    const chain = rule === 'mine' ? env.chain : QUICK.find((q) => q[0] === rule)[2];
    return pickByChain(g, chain, ids, env);
  }

  // ---------- Protected paths ----------

  const escapeRe = (c) => (c === '*' ? '.*' : c === '?' ? '.' : c.replace(/[.+^${}()|[\]\\]/g, '\\$&'));
  function patternRegex(p) {
    const norm = p.trim().replace(/\//g, '\\');
    if (!norm) return null;
    const body = norm.split('').map(escapeRe).join('');
    // A pattern without wildcards matches anywhere in the path.
    return new RegExp(/[*?]/.test(norm) ? '^' + body + '$' : body, 'i');
  }

  // Whether a file is protected: by a pattern, by lying outside the only folders that may be
  // cleaned, or by being larger than a size.
  function protectTest({ patterns = [], only = [], above = 0 }) {
    const res = patterns.map(patternRegex).filter(Boolean);
    return (f) => res.some((re) => re.test(f.path)) || (only.length > 0 && !only.some((p) => inFolder(f, p))) || (above > 0 && f.size > above);
  }

  // "Name or folder": plain text matches anywhere in the path; * and ? work as wildcards.
  function textTest(q) {
    q = (q || '').trim().toLowerCase();
    if (!q) return null;
    if (/[*?]/.test(q)) {
      const re = new RegExp(q.split('').map(escapeRe).join(''), 'i');
      return (p) => re.test(p);
    }
    return (p) => p.toLowerCase().includes(q);
  }

  // ---------- Filters ----------

  const DAY = 86400;
  const bucket = (size) => Math.max(0, Math.min(23, Math.floor(Math.log2(Math.max(size, 1) / 1024))));
  const extOf = (f) => (f.ext ? '.' + f.ext : '(no extension)');
  const originOf = (f) => f.origin || '(not known)';

  const newFilter = () => ({ kinds: [], why: [], types: [], state: '', text: '', exts: [], dirs: [], origins: [], lo: null, hi: null, from: '', to: '', used: 0, picked: false, every: false, many: '', fresh: false, known: false });
  // Filters read back from what was saved: anything missing or odd is left at its start.
  function filterFrom(saved) {
    const F = newFilter();
    for (const k of Object.keys(F)) {
      const v = saved && saved[k];
      if (v === undefined || v === null) continue;
      if (Array.isArray(F[k]) ? Array.isArray(v) : F[k] === null ? typeof v === 'number' : typeof v === typeof F[k]) F[k] = v;
    }
    return F;
  }

  const BIT = { why: 1, types: 2, size: 4, text: 8, exts: 16, dirs: 32, origins: 64, date: 128, used: 256, picked: 512, fresh: 1024 };
  const dayStart = (s, end) => (s ? Math.floor(new Date(s + (end ? 'T23:59:59' : 'T00:00:00')).getTime() / 1000) : null);

  // Which filters a file fails, as bits.
  function failTest(F, env) {
    const set = (a) => (a.length ? new Set(a) : null);
    const why = set(F.why), types = set(F.types), exts = set(F.exts), dirs = set(F.dirs), origins = set(F.origins);
    const text = textTest(F.text);
    const from = dayStart(F.from), to = dayStart(F.to, true);
    const usedBefore = F.used ? env.now - F.used * 30.4 * DAY : null;
    return (f, o) => {
      let m = 0;
      if (why && !(o && o.signals.some((s) => why.has(s.type)))) m |= BIT.why;
      if (types && !types.has(f.kind)) m |= BIT.types;
      if (F.lo !== null) { const b = bucket(f.size); if (b < F.lo || b > F.hi) m |= BIT.size; }
      if (text && !text(f.path)) m |= BIT.text;
      if (exts && !exts.has(extOf(f))) m |= BIT.exts;
      if (dirs && !dirs.has(f.dir)) m |= BIT.dirs;
      if (origins && !origins.has(originOf(f))) m |= BIT.origins;
      if ((from !== null && f.modified < from) || (to !== null && f.modified > to)) m |= BIT.date;
      // "Last used" speaks about old downloads only.
      if (usedBefore !== null && o && f.touched > usedBefore) m |= BIT.used;
      if (F.picked && !env.picked.has(f.id)) m |= BIT.picked;
      if (F.fresh && !f.new) m |= BIT.fresh;
      return m;
    };
  }

  const STATES = ['none', 'some', 'multi', 'nokeep', 'unseen'];
  // Which of the "Selection" states a group is in. `ids` are its shown files, `all` all of them.
  function groupStates(ids, all, marks, reviewed) {
    const marked = ids.filter((id) => marks.get(id)).length;
    const stay = ids.filter((id) => marks.get(id) !== 'remove').length;
    return {
      none: !marked,
      some: marked > 0,
      multi: marked > 0 && stay >= 2,
      nokeep: all.every((id) => marks.get(id) === 'remove'),
      unseen: !reviewed,
    };
  }

  // ---------- Folders on and off ----------

  // `switches` maps folders to on (true) or off (false). The nearest one above a folder decides,
  // so subfolders follow and can still be switched on their own. Gives a test for a folder.
  function folderTest(switches) {
    const at = new Map(Object.entries(switches || {}).map(([p, on]) => [normDir(p), !!on]));
    if (!at.size) return () => true;
    const known = new Map();
    return (dir) => {
      let on = known.get(dir);
      if (on === undefined) {
        on = true;
        for (let d = normDir(dir); d; d = d.includes('\\') ? d.slice(0, d.lastIndexOf('\\')) : '') {
          if (at.has(d)) { on = at.get(d); break; }
        }
        known.set(dir, on);
      }
      return on;
    };
  }
  // The switches after one is pressed: what was set below it follows it again, and a switch that
  // says what the folder above it says already is not kept.
  function switchFolder(switches, path, on) {
    const me = normDir(path);
    const out = Object.fromEntries(Object.entries(switches).filter(([p]) => normDir(p) !== me && !normDir(p).startsWith(me + '\\')));
    if (folderTest(out)(path) !== on) out[path] = on;
    return out;
  }
  // The folders of the files, as a tree with counts: [{path, name, files, kids}]. A folder that
  // holds nothing but one other folder is written as one line with it, unless it was scanned.
  function folderTree(dirs, roots) {
    const top = { path: '', kids: new Map(), files: 0 };
    const starts = roots.map(normDir);
    for (const [dir, n] of dirs) {
      // A network folder starts with two strokes: those belong to its first part.
      const lead = dir.match(/^\\*/)[0];
      const parts = dir.slice(lead.length).replace(/\\+$/, '').split('\\');
      parts[0] = lead + parts[0];
      let at = top;
      let path = '';
      for (const part of parts) {
        path = path ? path + '\\' + part : part;
        const key = part.toLowerCase();
        if (!at.kids.has(key)) at.kids.set(key, { path, name: part, files: 0, own: 0, kids: new Map() });
        at = at.kids.get(key);
        at.files += n;
      }
      at.own = (at.own || 0) + n;
    }
    const tidy = (node) => {
      let x = node;
      while (!x.own && x.kids.size === 1 && !starts.includes(normDir(x.path))) {
        const kid = [...x.kids.values()][0];
        x = { ...kid, name: x.name + '\\' + kid.name };
      }
      return { path: x.path, name: x.name, files: x.files, kids: [...x.kids.values()].map(tidy).sort((p, q) => p.name.localeCompare(q.name)) };
    };
    return [...top.kids.values()].map(tidy).sort((p, q) => p.name.localeCompare(q.name));
  }

  // ---------- What is shown ----------

  const MANY = { 2: (n) => n === 2, 3: (n) => n >= 3 && n <= 5, 6: (n) => n >= 6 };
  const manyOf = (n) => (n === 2 ? '2' : n <= 5 ? '3' : '6');

  // What the filters show, and what each choice would leave, counted over the other filters.
  // A group shows whole when one of its files fits; `fit` has the files that do. Counts are of
  // groups and old downloads; the sizes are of files.
  // `data`: {files: Map, old: [{file, signals}], groups}.
  // `env`: {marks, ignored: Set, reviewed: Set, picked: Set, now, on: folder -> whether it is on}.
  function visible(data, F, env) {
    const fails = failTest(F, env);
    const on = env.on || (() => true);
    const oldOf = new Map(data.old.map((o) => [o.file, o]));
    const masks = new Map();
    const maskOf = (id) => {
      let m = masks.get(id);
      if (m === undefined) { m = fails(data.files.get(id), oldOf.get(id)); masks.set(id, m); }
      return m;
    };
    const out = { groups: [], old: [], totalGroups: 0, known: 0, fresh: 0, fit: new Set(), dirs: new Map(), counts: { kinds: {}, why: {}, types: {}, state: {}, many: {}, size: new Array(24).fill(0), exts: new Map(), dirs: new Map(), origins: new Map() } };
    const c = out.counts;
    const inc = (o, k) => (o[k] = (o[k] || 0) + 1);
    const incMap = (m, k) => m.set(k, (m.get(k) || 0) + 1);
    const wantKind = (k) => !F.kinds.length || F.kinds.includes(k);
    const sized = new Set(); // files the size bars count, each once
    const inDirs = new Set();
    const countDir = (f) => { if (!inDirs.has(f.id)) { inDirs.add(f.id); incMap(out.dirs, f.dir); } };
    const valuesOf = (f, o) => [
      ['types', BIT.types, f.kind], ['exts', BIT.exts, extOf(f)], ['dirs', BIT.dirs, f.dir], ['origins', BIT.origins, originOf(f)],
      ...(o ? o.signals.map((s) => ['why', BIT.why, s.type]) : []),
    ];
    const add = (what, v) => (c[what] instanceof Map ? incMap(c[what], v) : inc(c[what], v));
    const count = (id) => { if (!sized.has(id)) { sized.add(id); c.size[bucket(data.files.get(id).size)]++; } };
    // With "every file", type and size have to fit all files of a group.
    const everyBits = F.every ? BIT.types | BIT.size : 0;
    // The files of a group that fit when one filter is left out; none when the group does not.
    // "Last used" is about old downloads, so it never leaves out a file of a group.
    const fitting = (ids, without) => {
      const must = everyBits & ~without;
      if (must && ids.some((id) => maskOf(id) & must)) return [];
      return ids.filter((id) => !(maskOf(id) & ~(BIT.used | without)));
    };

    for (const g of data.groups) {
      if (env.ignored.has(g.key)) continue;
      const there = g.files.filter((id) => data.files.has(id));
      if (there.length < 2) continue;
      for (const id of there) countDir(data.files.get(id));
      // A folder that is off counts as not scanned.
      const ids = there.filter((id) => on(data.files.get(id).dir));
      if (ids.length < 2) continue;
      if (g.known) { out.known++; if (!F.known) continue; }
      out.totalGroups++;
      if (ids.some((id) => data.files.get(id).new)) out.fresh++;
      const fit = fitting(ids, 0);
      const states = groupStates(ids, there, env.marks, env.reviewed.has(g.key));
      const stateOk = !F.state || states[F.state];
      const manyOk = !F.many || MANY[F.many](ids.length);
      if (fit.length && stateOk && manyOk) inc(c.kinds, g.kind);
      if (!wantKind(g.kind)) continue;
      if (fit.length && manyOk) for (const s of STATES) if (states[s]) inc(c.state, s);
      if (fit.length && stateOk) inc(c.many, manyOf(ids.length));
      if (!stateOk || !manyOk) continue;
      // What each choice would leave: every value once per group.
      const values = new Map();
      for (const id of ids) {
        for (const [what, bit, v] of valuesOf(data.files.get(id), oldOf.get(id))) {
          if (!values.has(what)) values.set(what, { fit: new Set(fitting(ids, bit)), seen: new Set(), all: new Set(), bit });
          const x = values.get(what);
          x.all.add(v);
          if (x.fit.has(id)) x.seen.add(v);
        }
      }
      for (const [what, x] of values) if (!(everyBits & x.bit) || x.all.size === 1) for (const v of x.seen) add(what, v);
      for (const id of fitting(ids, BIT.size)) count(id);
      if (!fit.length) continue;
      out.groups.push({ g, ids });
      for (const id of fit) out.fit.add(id);
    }

    for (const o of data.old) {
      const f = data.files.get(o.file);
      if (!f || f.kept) continue;
      countDir(f);
      if (!on(f.dir)) continue;
      if (f.new) out.fresh++;
      if (F.many) continue;
      const m = env.marks.get(f.id);
      const mask = maskOf(f.id);
      const states = { none: !m, some: !!m, nokeep: m === 'remove' };
      const stateOk = !F.state || !!states[F.state];
      if (!mask && stateOk) inc(c.kinds, 'old');
      if (!wantKind('old')) continue;
      if (!mask) for (const s of Object.keys(states)) if (states[s]) inc(c.state, s);
      if (!stateOk) continue;
      for (const [what, bit, v] of valuesOf(f, o)) if (!(mask & ~bit)) add(what, v);
      if (!(mask & ~BIT.size)) count(f.id);
      if (!mask) { out.old.push(o); out.fit.add(f.id); }
    }

    out.ids = new Set();
    for (const { ids } of out.groups) for (const id of ids) out.ids.add(id);
    for (const o of out.old) out.ids.add(o.file);
    return out;
  }

  // How many files marked remove a run would not touch because they are not shown.
  const outside = (marks, shownIds, has) => marks.ids('remove').filter((id) => has(id) && !shownIds.has(id)).length;

  // The files that are somewhere to be seen: in the old list, or in a group that is not ignored.
  // A file in neither (a tighter slider), or in a folder that is off, keeps its mark but is
  // counted nowhere. `on(id)` says its folder is on.
  function listed(data, ignored, on = () => true) {
    const out = new Set(data.old.map((o) => o.file));
    for (const g of data.groups) if (!ignored.has(g.key)) for (const id of g.files) out.add(id);
    return new Set([...out].filter(on));
  }

  // Files the plan leaves alone because every group they are in holds a file on a drive that is
  // not there. An old download still goes as one (core/src/plan.rs), so those are not stuck.
  function stuckFiles(data) {
    const old = new Set(data.old.map((o) => o.file));
    const free = new Set();
    const held = new Set();
    for (const g of data.groups) {
      const away = g.files.some((id) => data.files.get(id)?.away);
      for (const id of g.files) (away ? held : free).add(id);
    }
    return new Set([...held].filter((id) => !free.has(id) && !old.has(id)));
  }

  // ---------- The request for a run ----------

  // What the app is asked to plan or do: only what is shown and still in this result.
  // `protect(file)` says a pattern protects it; `scope` is {groups: [{g, ids}], old: [{file}]}.
  function actRequest({ result, files, marks, protect, run, scope }) {
    const groups = new Map(result.groups.map((g) => [g.key, g]));
    const old = new Set(result.old.map((o) => o.file));
    const shownGroups = scope.groups.flatMap(({ g, ids }) => {
      const now = groups.get(g.key);
      const have = now ? ids.filter((id) => files.has(id) && now.files.includes(id)) : [];
      return have.length ? [{ key: g.key, files: have }] : [];
    });
    const shownOld = [...new Set(scope.old.map((o) => o.file))].filter((id) => old.has(id) && files.has(id));
    // Kept, protected, locked and unreachable files never move or go.
    const locked = [...files.values()].filter((f) => f.kept || f.away || protect(f) || marks.isLocked(f.id)).map((f) => f.id);
    const held = new Set(locked);
    const removed = new Set(marks.ids('remove').filter((id) => !held.has(id)));
    return {
      result: result.finishedAt,
      sure: 'selected',
      notSure: 'selected',
      old: 'selected',
      removal: run.removal === 'move' ? { type: 'move', to: run.moveTo, keepStructure: run.keepStructure } : { type: run.removal },
      moveKept: run.moveKept ? run.moveKeptTo : null,
      renameKept: run.renameKept,
      betterNames: Object.fromEntries(Object.entries(run.betterNames || {}).filter(([id]) => files.has(Number(id)))),
      shownGroups,
      shownOld,
      selectedDupes: [...new Set(shownGroups.flatMap((x) => x.files))].filter((id) => removed.has(id)),
      selectedOld: shownOld.filter((id) => removed.has(id)),
      locked,
    };
  }

  // Everything a run would do, in words, from the plan's totals.
  function runWords(run, t) {
    const n = (count, what) => `${new Intl.NumberFormat('en').format(count)} ${what}${count === 1 ? '' : 's'}`;
    const parts = [];
    if (t.go) parts.push(run.removal === 'recycle' ? `move ${n(t.go, 'file')} to the Recycle Bin` : run.removal === 'move' ? `move ${n(t.go, 'file')} to ${run.moveTo}` : `delete ${n(t.go, 'file')} for good`);
    if (t.keptMoved) parts.push(`move ${n(t.keptMoved, 'kept file')} to ${run.moveKeptTo}`);
    if (t.renamed) parts.push(`rename ${n(t.renamed, 'kept file')}`);
    const words = parts.length > 1 ? parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1] : parts[0] || 'nothing to run';
    return words[0].toUpperCase() + words.slice(1);
  }

  // Groups of copies that hold exactly one shown file each in the same two folders, when there
  // are at least `min` of them: one sheet instead of many.
  function folderPairs(shown, fileOf, min = 5) {
    const by = new Map();
    for (const item of shown) {
      if (item.g.kind !== 'copies' || item.ids.length !== 2) continue;
      const [a, b] = item.ids.map(fileOf);
      if (a.dir === b.dir) continue;
      const dirs = [a.dir, b.dir].sort();
      const key = dirs.join('\n');
      if (!by.has(key)) by.set(key, { key, dirs, groups: [], sides: [[], []] });
      const p = by.get(key);
      p.groups.push(item);
      const first = a.dir === dirs[0] ? 0 : 1;
      p.sides[0].push(item.ids[first]);
      p.sides[1].push(item.ids[1 - first]);
    }
    return [...by.values()].filter((p) => p.groups.length >= min);
  }

  return { createMarks, CHAIN_RULES, DEFAULT_CHAIN, QUICK, chainOf, pick, hasCopyMark, patternRegex, protectTest, folderTest, switchFolder, folderTree, textTest, bucket, extOf, originOf, newFilter, filterFrom, visible, groupStates, outside, listed, stuckFiles, actRequest, runWords, folderPairs };
})();

if (typeof module !== 'undefined') module.exports = Select;
