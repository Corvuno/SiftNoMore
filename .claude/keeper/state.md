# Where the product stands

The overview every conversation starts from. One screen; what is no longer true is removed.

## Strong

- The idea and its limits are clear and written down (`vision.md`, `settled.md`).
- Building started 2026-11-25. First version of old downloads and duplicates is built: scan,
  every "old" signal, exact, copy-mark, version, same-name and similar-name duplicates, keep-list,
  skip list, Recycle Bin with put back, history, sliders. It is downloaded from the "newest"
  release on GitHub.

- Jobs as tabs with Set up › Results › Act, presets, folders per job, several scans at once,
  a wide results table with a top bar, and acting per certainty level (move, rename, permanent
  delete, dry run, History per kind) landed 2026-11-26 (#2, #3).

- Easy and Advanced compare with one tight-to-loose slider (#4). Before it, a new job hid nearly
  everything: 1 MB minimum, versions for installers only, and the rest behind a filter.

## Weak

- Nothing since the first try on Windows (2026-11-25) has been proven in use. That try showed
  duplicates matched far too loosely, fixed columns, no way to choose what stays in every group at
  once, and too few filters; all four were addressed the same day.

## What comes next, most important first

1. A second try of old downloads and duplicates on a real, full PC, to see what is still off.
2. Windows cleaning (startup programs, temp files), as a later page under "Clean up".

## Open questions

- The layout on DupeNoMore's base is drawn, not built. Until it is agreed, `settled.md` under
  "Layout" says what the app has now. Open in it: whether several jobs need tabs, or a list to
  pick a scan from is enough, and whether the one list of everything that goes is missed.
- Do the layout and the slider defaults hold up in use? They are starting points.

## Noticed, not yet raised or settled

- Act doesn't look whether the file that stays is still on disk. If it was deleted by hand after the job
  was opened, removing the others takes the last copy (to the Recycle Bin, by default).
- With "As I selected", a group can lose every copy: SpaceWastNoMore warns in the confirmation but does not
  block it (the user decides every removal).
- Old downloads on the Act step start at "Leave alone", so old files selected on Results do
  nothing until that level is switched to "As I selected".

- "Unused" leans on Windows' last-opened date, which Windows doesn't always keep up to date;
  if files show as unused that were opened lately, that is why.
- The app is not code-signed, so Windows warns the first time it runs.
- Remembered results are kept as one block of text; fine for now, may need splitting if a scan
  ever holds hundreds of thousands of findings.
