# What is settled about SpaceWastNoMore

What SpaceWastNoMore is and does, by topic, with the reason where there is one. A decision that changes is
rewritten in place. What is built but unproven in use is listed at the end.

## Use and trust

- An occasional run, started by hand and on purpose. No nags, no background process, no autorun, no
  scheduler.
- SpaceWastNoMore shows, the person using it decides everything. Duplicates are the delicate part; temp files
  are easier.
- Removal goes to the Recycle Bin by default. Permanent delete is a deliberate choice and always
  asks once more, because it can't be undone.
- SpaceWastNoMore remembers the keep-list, the scan history, a log of what was removed, and the choices per
  folder. It copes with very many files.

## Shape

- One desktop app with a window that saves its state. The app is called SpaceWastNoMore,
  the repository SiftNoMore. It was called Sift before. The identifier `nl.corvuno.sift`, `sift.db`
  and the `sift.cols.` keys keep that name, because saved jobs, results and column widths are found
  by them. The installer removes an installed Sift (`app/nsis-hooks.nsh`).
- Built with Rust, Tauri and SQLite.
- Order of the work: old downloads and duplicates together, because they go hand in hand; then
  Windows cleaning, which is separate from the jobs.
- It is a tool: a logical way to move around it comes before looking fancy, and a little polish is
  welcome. The interface stays clean and non-intrusive.
- Every option that can be a slider is a slider.

## What comes from DupeNoMore

- Its interface is the base for the layout, because it has proven useful: what works there is learned
  from, and its picture areas become lists of files. Its functions, options and logic are taken
  where they help with files.
- The app has a light and a dark look.
- Taken as ideas: accept exact duplicates in one click; auto-select keep largest, newest or
  shortest-named; path wildcards; an ignore list; a dry run; an undo log; name search; size and type
  filters; Shift-click multi-select; and all its actions on files, because they work well there.

## How a run goes

The menu follows the order of a run, so nothing that belongs to a step sits outside it (a Scan
button apart from the folders and filters made no sense): folders, then what to find and how fine,
then scan, then results, and back up to change the settings when the results aren't right.

- **Folders.** One or more per scan. Every folder ever added stays available; the active ones are
  ticked and dragged into order. Each job has its own order.
- **Folder order** decides which copy is kept: "keep in order of folders", on by default. When files
  are identical the copy in the top folder stays; when they are not, the order decides nothing.
  Filters still work on top.
- **Jobs.** Several jobs exist side by side, for different folders and settings. Two or three can
  run at once and be looked at later. Each sets what it finds: old downloads, duplicates or both.
- **Presets** make it easy to start with the same settings again: built-in ones (quick scan,
  thorough clean, easy duplicates, advanced duplicates, installer leftovers, old archives) plus
  presets people save themselves. A new job starts on thorough clean, so a first scan shows what
  there is.
- **Results are always saved**, with what was selected and reviewed. Files removed since are gone
  from them on return. SpaceWastNoMore reopens with the last job.
- **A drive that isn't connected loses nothing.** When a scanned folder can't be found, its files and
  their marks stay in the results. Groups with such a file are left alone, because the copy out of
  reach may no longer exist, and a scan doesn't start until the folder is back or unticked.
- **Program folders are not skipped** by default; the Folder filter and the skip list cover them.

## What counts as old

Every signal together (see `vision.md`).

## What a duplicate is

A job compares in one of two ways:

- **Easy:** the same file twice. The same bytes are the same file, whatever the names; found by
  MD5 and then compared byte for byte. Nothing else is shown.
- **Advanced:** Easy, plus variants of one thing: other versions (installers, zips, mods), builds
  and formats, the same name with other content, other word order, and names that are alike. The
  name always has to point to the same thing first. A like size and the same download site make a
  match stronger; alone they never match, because thousands of unrelated files share a site.

**The slider also works on the results.** An Advanced scan looks at the loosest step once and saves
every file that can match; moving the slider, or switching off a check (alike names, versions, size,
download site), matches those again without a scan. Selections and marks on groups that drop out of
sight are kept. Which installer is replaced by a newer one goes by the scan, not by the slider.

**What files are to each other is said once.** "Not related" keeps two files out of one group of
variants at every step; "variants" marks a group as known until a new file or a second copy joins it.
It goes by what is in the files, so it holds after a move or a new name, and in every job. Files not
read before are read in full once, when they are marked. The last thing said counts.

**New files** are those the job's scan before this one did not see, or that changed since. What the app itself
moved or renamed is not new.

**Better names** are only offered for identical files: a file that stays under a code, a number or a
name like "download" can take the name of a copy that goes, after the user approves it.

One slider, "How loosely to match" (Tightest to Loosest), sets how freely Advanced matches. Each
step finds what the tighter one finds and more. Numbered and dated series (chapters, episodes,
invoices, screenshots) are never variants, and names that are only alike never tie more than a
dozen files together: one wrong group of hundreds makes every other result hard to trust.

Variants are shown after the copies, each group saying why it matched. Nothing in them is picked
beforehand: which one stays differs per case (the newest, the largest, a certain one, or several
that serve different purposes). "Newest" goes by version number for software, by date otherwise.

Same-content groups show their fingerprint on hover. Unpacked archives say where their contents are
("Unpacked in <folder>"). "From" shows the full recorded addresses on hover, so a wrong origin can
be spotted.

## Results: finding, selecting, bulk

Most of the time in SpaceWastNoMore goes into going through the results, so finding and choosing takes few
clicks and works in bulk.

- **Table:** wide, a row per file, grouped: name, folder, size, dates, type, origin and reason.
  Columns can be resized and remember their width. The file that stays in a group is green.
- **Filters:** type, extension, folder and origin (lists with counts), size range, date range, search,
  files per group, and only what is new. Each choice shows how many groups it would leave.
- **Filters go by whole groups.** A group shows when one of its files fits, with its other files greyed to
  compare with. Selecting and a run reach only the files that fit; a keep rule weighs the whole group, so
  it may keep a greyed file, but never removes one.
  On request, type and size have to fit every file. (This replaces showing only the files that fit.)
- **Folders on and off** on the results: a folder that is off counts as not scanned, without a new scan.
  Subfolders follow and can go their own way. Marks in it are kept but do nothing; the job remembers it.
- **Only what is visible is touched.** Files hidden by a filter are never selected or changed by a
  selection action, because nobody has seen them.
- **Keep rules for every group in one click:** a chain in a set order (folder order first, then
  "remove from here first" folders, no copy mark, the suggested file, newest and so on), and single rules
  for newest, oldest, largest, smallest, shortest name and shortest path.
- **One mark per file** (keep, remove, undecided), the same wherever the file shows. Filters never change a
  mark. A rule never changes what was set by hand or locked. Every change to marks can be undone.
- **A folder pair** (five or more files twice in the same two folders) is one choice.
- **More selecting:** protect by path pattern, by size, or everything outside chosen folders; invert; only selected, undecided or with a selection;
  hide a group as "not duplicates" (remembered); sort groups; old downloads grouped by folder,
  origin, type, extension or reason with one checkbox per group; keyboard review (J/K, 1-9, A, U, N).

## Acting

- Everything that goes is listed on one page ("What goes") before anything happens, from the plan that
  is then run. Where files go (Recycle Bin, a folder, for good) and what happens to the files that stay
  (move, clean up the name) is chosen only there. Delete for good is never remembered.
- A run only touches files the filters show, and only for the result the list was made from: a scan
  numbers files anew, so after one the list has to be looked at again.
- **Better names** are offered there when a copy that goes says more than the one that stays. A name only
  changes after the user picks it.
- Two levels together never remove both copies of a file one of them keeps.
- Reviewed marks are kept with the saved results.

## Layout

Built on DupeNoMore's interface, after [a clickable sketch](https://claude.ai/artifact/MeepNe4PWSBXJNiXiq9W1C):
Review (filters and selecting on the left, one list of groups and old downloads), New scan, Compare, What goes,
and Exceptions, History and Settings at the right of the top bar. It replaced job tabs with the steps Set up,
Results and Act. Assumed from Kuno's yes to the whole, not said one by one: the sketch's colours (all in one block
at the top of `ui/style.css`) and jobs picked from a list (one function, `ui/wall.js` and `ui/scan.js` use it).

## Built, not yet proven in use

Starting points that use may overturn:

- The values behind the sliders and built-in presets (unused 6 months, archives 3 months, duplicates
  from 1 KB, matching on Normal).
- The look: calm neutral surfaces, one teal accent, light, dark or as Windows, Albert Sans and Archivo.
