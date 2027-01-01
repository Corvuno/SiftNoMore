// The logic of choosing (ui/select.js), tested without a window.
import test from 'node:test';
import assert from 'node:assert/strict';
import Select from '../ui/select.js';

const NOW = 1_800_000_000;
const file = (id, dir, name, extra = {}) => ({ id, dir, name, path: dir + '\\' + name, ext: name.split('.').pop(), kind: 'document', size: 1000 + id, modified: NOW - id * 100, created: NOW, touched: NOW - id * 100, ...extra });
const marksFor = (fixed = [], away = []) => Select.createMarks({ fixed: (id) => fixed.includes(id), away: (id) => away.includes(id) });
const first = (ids) => ids[0];

test('a hand choice marks and owns; unselect takes both off', () => {
  const m = marksFor();
  m.hand([1, 2], 'remove');
  assert.equal(m.get(1), 'remove');
  assert.ok(m.isOwn(2));
  m.hand([1], 'off');
  assert.equal(m.get(1), '');
  assert.ok(!m.isOwn(1));
});

test('invert swaps keep and remove and leaves the undecided', () => {
  const m = marksFor();
  m.choose([[1, 'keep'], [2, 'remove']]);
  m.hand([1, 2, 3], 'invert');
  assert.deepEqual([m.get(1), m.get(2), m.get(3)], ['remove', 'keep', '']);
});

test('a rule leaves a choice made by hand standing and keeps both', () => {
  const m = marksFor();
  m.hand([2], 'keep');
  m.rule([{ ids: [1, 2, 3], pick: first }]);
  assert.deepEqual([m.get(1), m.get(2), m.get(3)], ['keep', 'keep', 'remove']);
  assert.ok(!m.isOwn(1));
});

test('a rule takes the next best when its pick was removed by hand, and none when all were', () => {
  const m = marksFor();
  m.hand([1], 'remove');
  m.rule([{ ids: [1, 2, 3], pick: first }]);
  assert.deepEqual([m.get(1), m.get(2), m.get(3)], ['remove', 'keep', 'remove']);
  const all = marksFor();
  all.hand([1, 2], 'remove');
  assert.equal(all.rule([{ ids: [1, 2], pick: first }]).changed, 0);
});

test('a rule never changes a locked file, and a rule that cannot decide says so', () => {
  const m = marksFor();
  m.hand([2], 'lock');
  m.rule([{ ids: [1, 2], pick: first }]);
  assert.equal(m.get(2), 'keep');
  assert.ok(m.isLocked(2));
  assert.equal(m.rule([{ ids: [3, 4], pick: () => null }]).left, 1);
  assert.equal(m.get(3), '');
});

test('two groups that share a file never lose both', () => {
  const m = marksFor();
  m.rule([{ ids: [1, 2], pick: first }, { ids: [2, 1], pick: first }]);
  assert.deepEqual([m.get(1), m.get(2)], ['keep', 'remove']);
});

test('kept, protected and away files are never marked remove', () => {
  const m = marksFor([1], [2]);
  assert.equal(m.hand([1, 2, 3], 'remove').skipped, 2);
  assert.deepEqual([m.get(1), m.get(2), m.get(3)], ['', '', 'remove']);
  m.rule([{ ids: [1, 2, 4], pick: first }]);
  assert.deepEqual([m.get(1), m.get(2), m.get(4)], ['', '', 'remove']);
});

test('an away file keeps its mark and is never the one a rule counts on', () => {
  const away = [];
  const m = marksFor([], away);
  m.hand([2], 'remove');
  away.push(1, 2);
  m.hand([2], 'off');
  assert.equal(m.get(2), 'remove');
  m.rule([{ ids: [1, 3, 4], pick: first }]);
  assert.deepEqual([m.get(1), m.get(3), m.get(4)], ['', 'keep', 'remove']);
});

test('every change can be undone, forty steps back', () => {
  const m = marksFor();
  m.hand([1], 'keep');
  m.hand([1], 'lock');
  m.rule([{ ids: [1, 2], pick: first }]);
  m.undo();
  assert.equal(m.get(2), '');
  m.undo();
  assert.ok(!m.isLocked(1));
  assert.equal(m.get(1), 'keep');
  m.undo();
  assert.equal(m.get(1), '');
  assert.ok(!m.isOwn(1));
  assert.equal(m.undo(), false);
  for (let i = 0; i < 50; i++) m.hand([i], 'keep');
  assert.equal(m.depth, 40);
});

test('saved marks come back; a tick in either old list is a remove', () => {
  const paths = ['a', 'b', 'c', 'd'];
  const idOf = (p) => (paths.includes(p) ? paths.indexOf(p) : undefined);
  const m = marksFor();
  m.load({ selOld: ['a'], selDupes: ['b', 'gone'], own: [], view: {} }, idOf);
  assert.deepEqual([m.get(0), m.get(1)], ['remove', 'remove']);
  assert.ok(!m.isOwn(0));
  m.hand([2], 'lock');
  const s = m.save((id) => paths[id], new Set([0, 1]), new Set([1, 2]));
  assert.deepEqual(s, { selOld: ['a', 'b'], selDupes: ['b'], keep: ['c'], own: ['c'], locked: ['c'] });
  const again = marksFor();
  again.load(s, idOf);
  assert.ok(again.isLocked(2) && again.isOwn(2));
  assert.equal(again.get(1), 'remove');
});

const data = () => {
  const files = new Map([
    file(0, 'C:\\Down', 'a.pdf'), file(1, 'D:\\Docs', 'a.pdf'), file(2, 'C:\\Down', 'old.zip', { kind: 'archive' }), file(3, 'C:\\Down', 'b.exe', { kind: 'installer', size: 5e6 }),
  ].map((f) => [f.id, f]));
  return {
    files,
    old: [{ file: 0, signals: [{ type: 'untouched' }] }, { file: 2, signals: [{ type: 'unpacked' }] }, { file: 3, signals: [{ type: 'installed' }] }],
    groups: [{ key: 'g', kind: 'copies', files: [0, 1] }],
  };
};
const env = (marks, extra = {}) => ({ marks, ignored: new Set(), reviewed: new Set(), picked: new Set(), now: NOW, ...extra });

test('a filter never changes a mark, and counts what is marked outside it', () => {
  const d = data();
  const m = marksFor();
  m.hand([0, 3], 'remove');
  const F = { ...Select.newFilter(), types: ['archive'] };
  const v = Select.visible(d, F, env(m));
  assert.deepEqual([...v.ids], [2]);
  assert.equal(Select.outside(m, v.ids, (id) => d.files.has(id)), 2);
  assert.deepEqual([m.get(0), m.get(3)], ['remove', 'remove']);
  assert.equal(Select.visible(d, Select.newFilter(), env(m)).ids.size, 4);
});

test('each count is over the other filters', () => {
  const d = data();
  const v = Select.visible(d, { ...Select.newFilter(), types: ['archive'] }, env(marksFor()));
  assert.equal(v.counts.types.installer, 1);
  assert.equal(v.counts.why.unpacked, 1);
  assert.equal(v.counts.why.installed, undefined);
});

test('a group shows whole when one file fits, and the files that fit are told apart', () => {
  const d = data();
  const m = marksFor();
  for (const change of [{ text: 'd:\\docs' }, { dirs: ['D:\\Docs'] }]) {
    const v = Select.visible(d, { ...Select.newFilter(), ...change }, env(m));
    assert.deepEqual(v.groups[0].ids, [0, 1]);
    assert.deepEqual([...v.fit], [1]);
  }
});

const mixed = () => {
  const list = [
    file(0, 'C:\\a', 'x.pdf', { kind: 'document', size: 100 }), file(1, 'C:\\a\\b', 'x.zip', { kind: 'archive', size: 5e6, new: true }),
    file(2, 'D:\\c', 'y.pdf', { kind: 'document' }), file(3, 'D:\\c', 'z.pdf', { kind: 'document' }), file(4, 'C:\\a', 'w.pdf', { kind: 'document' }),
  ];
  return { files: new Map(list.map((f) => [f.id, f])), old: [{ file: 4, signals: [{ type: 'untouched' }] }], groups: [{ key: 'm', kind: 'similarName', files: [0, 1] }, { key: 'd', kind: 'copies', files: [2, 3, 4] }] };
};
const keysOf = (v) => v.groups.map((x) => x.g.key);

test('type and size can have to fit one file or every file of a group', () => {
  const d = mixed(), m = marksFor();
  const F = { ...Select.newFilter(), types: ['document'] };
  assert.deepEqual(keysOf(Select.visible(d, F, env(m))), ['m', 'd']);
  const v = Select.visible(d, { ...F, every: true }, env(m));
  assert.deepEqual(keysOf(v), ['d']);
  // No group is all archives, so that choice would leave none.
  assert.deepEqual([v.counts.types.document, v.counts.types.archive], [2, undefined]);
});

test('files per group, only new and known variants', () => {
  const d = mixed(), m = marksFor();
  const show = (x) => Select.visible(d, { ...Select.newFilter(), ...x }, env(m));
  assert.deepEqual(show({}).counts.many, { 2: 1, 3: 1 });
  assert.deepEqual([keysOf(show({ many: '3' })), show({ many: '3' }).old.length], [['d'], 0]);
  assert.deepEqual([keysOf(show({ fresh: true })), show({}).fresh], [['m'], 1]);
  d.groups[0].known = true;
  assert.deepEqual([keysOf(show({})), show({}).known, keysOf(show({ known: true }))], [['d'], 1, ['m', 'd']]);
});

test('a folder that is off counts as not scanned, subfolders follow or go their own way', () => {
  const d = mixed(), m = marksFor();
  const show = (s) => Select.visible(d, Select.newFilter(), env(m, { on: Select.folderTest(s) }));
  let s = Select.switchFolder({}, 'C:\\a', false);
  let v = show(s);
  assert.deepEqual([keysOf(v), v.groups[0].ids, v.old.length], [['d'], [2, 3], 0]);
  assert.deepEqual([...v.dirs], [['C:\\a', 2], ['C:\\a\\b', 1], ['D:\\c', 2]]);
  s = Select.switchFolder(s, 'C:\\a\\b', true);
  assert.deepEqual(['C:\\a', 'C:\\A\\B\\x', 'C:\\ab'].map(Select.folderTest(s)), [false, true, true]);
  // The folder above takes its subfolders along, and needless switches are not kept.
  assert.deepEqual(Select.switchFolder(s, 'C:\\a', true), {});
});

test('a rule weighs the whole group but removes only what it may reach', () => {
  const m = marksFor();
  const reach = (id) => id === 2;
  m.rule([{ ids: [1, 2, 3], pick: first, reach }]);
  assert.deepEqual([m.get(1), m.get(2), m.get(3)], ['keep', 'remove', '']);
  const n = marksFor();
  n.rule([{ ids: [2, 1], pick: first, reach }]);
  assert.deepEqual([n.get(2), n.get(1)], ['keep', '']);
});

test('a network folder can be switched off', () => {
  const dir = '\\\\nas\\share\\Down';
  const [t] = Select.folderTree(new Map([[dir, 1]]), [dir]);
  assert.equal(t.path, dir);
  assert.ok(!Select.folderTest(Select.switchFolder({}, t.path, false))(dir));
});

test('the folder tree counts up and joins empty steps', () => {
  const dirs = new Map([['C:\\Users\\S\\Down', 2], ['C:\\Users\\S\\Down\\old', 3], ['D:\\x', 1]]);
  const t = Select.folderTree(dirs, []);
  assert.deepEqual(t.map((n) => [n.name, n.path, n.files]), [['C:\\Users\\S\\Down', 'C:\\Users\\S\\Down', 5], ['D:\\x', 'D:\\x', 1]]);
  assert.deepEqual(t[0].kids.map((n) => [n.name, n.files]), [['old', 3]]);
});

test('files are protected by pattern, by lying outside the folders to clean, and by size', () => {
  const at = (rules, f) => Select.protectTest(rules)(f);
  const f = file(1, 'D:\\Docs', 'a.pdf', { size: 50 });
  assert.ok(!at({}, f));
  assert.ok(at({ patterns: ['*.pdf'] }, f));
  assert.ok(at({ only: ['C:\\Down'] }, f) && !at({ only: ['d:\\docs'] }, f));
  assert.ok(at({ above: 49 }, f) && !at({ above: 50 }, f));
});

test('no file kept and not looked at can be filtered on', () => {
  const d = data();
  const m = marksFor();
  assert.equal(Select.visible(d, { ...Select.newFilter(), state: 'nokeep', kinds: ['copies'] }, env(m)).groups.length, 0);
  m.hand([0, 1], 'remove');
  assert.equal(Select.visible(d, { ...Select.newFilter(), state: 'nokeep' }, env(m)).groups.length, 1);
  assert.equal(Select.visible(d, { ...Select.newFilter(), state: 'unseen' }, env(m, { reviewed: new Set(['g']) })).groups.length, 0);
});

test('saved filters with odd or missing values start clean', () => {
  const F = Select.filterFrom({ kinds: 'x', text: 'abc', lo: 3, hi: 5, extra: 1 });
  assert.deepEqual([F.kinds, F.text, F.lo, F.hi, F.extra], [[], 'abc', 3, 5, undefined]);
});

test('folder pairs need five groups with one file each in the same two folders', () => {
  const files = [];
  const shown = [];
  for (let i = 0; i < 5; i++) {
    files.push(file(files.length, 'E:\\B', i + '.mkv'), file(files.length + 1, 'D:\\A', i + '.mkv'));
    shown.push({ g: { kind: 'copies' }, ids: [files.length - 2, files.length - 1] });
  }
  const of = (id) => files[id];
  assert.equal(Select.folderPairs(shown.slice(1), of).length, 0);
  const [p] = Select.folderPairs(shown, of);
  assert.deepEqual(p.dirs, ['D:\\A', 'E:\\B']);
  assert.deepEqual(p.sides[0], [1, 3, 5, 7, 9]);
});

test('the rules pick as they are named', () => {
  const files = [file(0, 'C:\\a', 'report (1).pdf'), file(1, 'C:\\Downloads\\x', 'report.pdf', { size: 5 })];
  const e = { file: (id) => files[id], chain: Select.chainOf(), removeFirst: [] };
  const g = { suggested: 0, folderPick: null };
  assert.equal(Select.pick('best', g, [0, 1], e), 0);
  assert.equal(Select.pick('mine', g, [0, 1], e), 1);
  assert.equal(Select.pick('mine', g, [0, 1], { ...e, removeFirst: ['C:\\Downloads'] }), 0);
  assert.equal(Select.pick('largest', g, [0, 1], e), 0);
  assert.equal(Select.pick('shortest', g, [0, 1], e), 1);
  assert.equal(Select.pick('folderOrder', g, [0, 1], e), null);
});

test('a file marked remove that is in no list for now keeps its mark', () => {
  const m = Select.createMarks({ fixed: () => false, away: () => false });
  const paths = { 5: 'C:\\hidden.exe' };
  m.load({ selDupes: [paths[5]] }, () => 5);
  assert.deepEqual(m.save((id) => paths[id], new Set(), new Set()).selDupes, [paths[5]]);
});

// ---------- The request for a run ----------

const runOf = (extra = {}) => ({ removal: 'recycle', moveTo: '', keepStructure: true, moveKept: false, moveKeptTo: '', renameKept: false, ...extra });
const world = () => {
  const list = [
    file(0, 'C:\\d', 'a.txt'), file(1, 'C:\\d', 'b.txt'), file(2, 'C:\\d', 'kept.txt', { kept: true }), file(3, 'E:\\x', 'away.txt', { away: true }),
    file(4, 'C:\\d', 'locked.txt'), file(5, 'C:\\d', 'orphan.txt'), file(6, 'C:\\d', 'old.txt'), file(7, 'C:\\p', 'protected.txt'),
  ];
  const result = { finishedAt: 500, old: [{ file: 6 }, { file: 2 }], groups: [{ key: 'g', kind: 'copies', files: [0, 1, 2, 3, 4, 7] }] };
  return { result, files: new Map(list.map((f) => [f.id, f])) };
};
const request = (w, marks, scope) => Select.actRequest({ ...w, marks, protect: (f) => f.dir === 'C:\\p', run: runOf(), scope });
const everything = (w) => ({ groups: w.result.groups.map((g) => ({ g, ids: g.files })), old: w.result.old });

test('a request names only marked files that are shown, and carries the result it was made from', () => {
  const w = world();
  const m = marksFor();
  m.choose([[1, 'remove'], [6, 'remove']]);
  m.hand([4], 'lock');
  const req = request(w, m, everything(w));
  assert.equal(req.result, 500);
  assert.deepEqual([req.selectedDupes, req.selectedOld], [[1], [6]]);
  assert.deepEqual(req.locked, [2, 3, 4, 7]);
});

test('kept, protected, locked and away files never get into a request as going', () => {
  const w = world();
  // Marks that should not exist, as if they slipped through.
  const m = { ids: () => [2, 3, 4, 7, 1], isLocked: (id) => id === 4 };
  assert.deepEqual(request(w, m, everything(w)).selectedDupes, [1]);
});

test('a better name goes along only for a file of this result', () => {
  const w = world();
  const req = Select.actRequest({ ...w, marks: marksFor(), protect: () => false, run: runOf({ betterNames: { 0: 'good.txt', 99: 'x' } }), scope: everything(w) });
  assert.deepEqual(req.betterNames, { 0: 'good.txt' });
});

test('a file in no group and no old list is not in a request', () => {
  const w = world();
  const m = marksFor();
  m.hand([5], 'remove');
  const req = request(w, m, { groups: [{ g: w.result.groups[0], ids: [0, 1, 5] }], old: [{ file: 5 }] });
  assert.deepEqual([req.shownGroups[0].files, req.shownOld, req.selectedDupes, req.selectedOld], [[0, 1], [], [], []]);
});

test('ids and groups of another result are left out', () => {
  const w = world();
  const m = marksFor();
  m.choose([[1, 'remove'], [99, 'remove']]);
  const req = request(w, m, { groups: [{ g: { key: 'gone' }, ids: [0, 1] }, { g: w.result.groups[0], ids: [99] }], old: [{ file: 99 }, { file: 1 }] });
  assert.deepEqual([req.shownGroups, req.shownOld, req.selectedDupes, req.selectedOld], [[], [], [], []]);
});

test('a run is told in full, kept files moved and renamed included', () => {
  assert.equal(Select.runWords(runOf(), { go: 1 }), 'Move 1 file to the Recycle Bin');
  assert.equal(Select.runWords(runOf({ removal: 'delete', moveKeptTo: 'D:\\k' }), { go: 3, keptMoved: 2, renamed: 1 }), 'Delete 3 files for good, move 2 kept files to D:\\k and rename 1 kept file');
  assert.equal(Select.runWords(runOf(), { go: 0, renamed: 2 }), 'Rename 2 kept files');
});

// ---------- Undo, and what is counted ----------

test('undo does not bring a remove mark back on a kept file, or change an away file', () => {
  const fixed = [], away = [];
  const m = Select.createMarks({ fixed: (id) => fixed.includes(id), away: (id) => away.includes(id) });
  m.choose([[1, 'remove'], [2, 'remove']]);
  m.choose([[1, 'keep'], [2, 'keep']]);
  fixed.push(1);
  away.push(2);
  m.undo();
  assert.deepEqual([m.get(1), m.get(2)], ['', 'keep']);
});

test('a file in no list is not counted outside the filters, and an ignored group does not list', () => {
  const m = marksFor();
  m.choose([[1, 'remove'], [2, 'remove'], [3, 'remove']]);
  const listed = Select.listed({ old: [{ file: 1 }], groups: [{ key: 'i', files: [3] }] }, new Set(['i']));
  assert.equal(Select.outside(m, new Set(), (id) => listed.has(id)), 1);
});

test('marks saved without hand choices told apart load as set by hand', () => {
  const idOf = (p) => ['a', 'b'].indexOf(p);
  for (const state of [{ selDupes: ['a'] }, { selDupes: ['a'], keep: [], own: [], view: null }]) {
    const m = marksFor();
    m.load(state, idOf);
    assert.ok(m.isOwn(0));
    m.rule([{ ids: [0, 1], pick: first }]);
    assert.equal(m.get(0), 'remove');
  }
  const fresh = marksFor();
  fresh.load({ selDupes: ['a'], keep: ['b'], own: [], view: { gsort: 'space' } }, idOf);
  assert.ok(!fresh.isOwn(0) && !fresh.isOwn(1));
});

// ---------- Groups the plan leaves alone ----------

test('a file whose groups all hold an away file cannot be marked remove, unless it is an old download', () => {
  const files = new Map([[0, {}], [1, { away: true }], [2, {}], [3, {}]]);
  const stuck = Select.stuckFiles({ files, old: [{ file: 2 }], groups: [{ files: [0, 1, 2, 3] }, { files: [3, 4] }] });
  assert.deepEqual([...stuck], [0, 1]);
  const m = Select.createMarks({ fixed: () => false, away: (id) => id === 1, stuck: (id) => stuck.has(id) });
  assert.equal(m.hand([0], 'remove').skipped, 1);
  m.hand([0], 'keep');
  assert.equal(m.hand([0], 'invert').skipped, 1);
  assert.ok(!m.canRemove(0));
});

test('a mark saved before a file got stuck is not shown or run, and is still saved', () => {
  let stuck = false;
  const m = Select.createMarks({ fixed: () => false, away: () => false, stuck: () => stuck });
  m.hand([0], 'remove');
  stuck = true;
  assert.deepEqual([m.get(0), m.ids('remove')], ['', []]);
  assert.deepEqual(m.save(() => 'a', new Set(), new Set([0])).selDupes, ['a']);
});

test('a rule removes nothing from a group with an away file', () => {
  const m = marksFor([], [3]);
  m.rule([{ ids: [1, 2, 3], away: true, pick: first }]);
  assert.deepEqual([m.get(1), m.get(2)], ['keep', '']);
});

// ---------- Two levels ----------

const twins = (away = []) => {
  const copies = [1, 2];
  return Select.createMarks({ fixed: () => false, away: (id) => away.includes(id), copies: (id) => (copies.includes(id) ? [copies] : []) });
};

test('Best on a variants group does not remove the file a copies group keeps', () => {
  const m = twins();
  m.rule([{ ids: [1, 2], pick: first }]);
  m.rule([{ ids: [1, 3], pick: () => 3 }]);
  assert.deepEqual([m.get(1), m.get(2), m.get(3)], ['keep', 'remove', 'keep']);
});

test('a rule never removes the last copy that surely stays', () => {
  const byHand = twins();
  byHand.hand([2], 'remove');
  byHand.rule([{ ids: [1, 3], pick: () => 3 }]);
  assert.equal(byHand.get(1), '');
  const away = twins([2]);
  away.rule([{ ids: [1, 3], pick: () => 3 }]);
  assert.equal(away.get(1), '');
  // With its twin staying, the file may go.
  const free = twins();
  free.rule([{ ids: [1, 3], pick: () => 3 }]);
  assert.equal(free.get(1), 'remove');
});

test('a change of marks is told, so an offer to undo can be withdrawn', () => {
  let told = 0;
  const m = Select.createMarks({ fixed: () => false, away: () => false, onChange: () => told++ });
  m.hand([1], 'keep');
  m.hand([1], 'keep');
  m.undo();
  assert.equal(told, 2);
});
