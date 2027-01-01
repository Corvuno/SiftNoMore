//! SpaceWastNoMore's core: walking folders, telling what is old, finding duplicates. No window and no
//! Windows-only parts live here, so all of it can be tested anywhere.

pub mod dupes;
pub mod keep;
pub mod marks;
pub mod model;
pub mod names;
pub mod old;
pub mod plan;
pub mod presets;
pub mod scan;

use model::{FileEntry, ScanResult};
use rayon::prelude::*;
use std::collections::{HashMap, HashSet};
use std::sync::atomic::AtomicBool;

/// Everything a scan is asked to do.
#[derive(Debug, Clone, Default)]
pub struct ScanRequest {
    /// In the job's order.
    pub folders: Vec<scan::ScanFolder>,
    pub skip: Vec<String>,
    /// Paths on the keep-list.
    pub keep: Vec<String>,
    /// Display names of installed programs.
    pub installed: Vec<String>,
    pub find_old: bool,
    pub find_dupes: bool,
    pub settings: presets::JobSettings,
    /// What the user said files are to each other, oldest first.
    pub marks: Vec<marks::Mark>,
    /// `seen` of the job's scan before this one, when there was one.
    pub seen: Option<Vec<u64>>,
    pub now: i64,
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(tag = "phase", rename_all = "camelCase")]
pub enum Progress {
    Looking { files: u64 },
    Comparing { done: u64, total: u64 },
    Checking,
}

/// A short fingerprint of a file as a scan finds it: another place, name, size or date is another.
pub fn seen_key(path: &str, size: u64, modified: i64) -> u64 {
    use md5::{Digest, Md5};
    let text = format!("{}|{size}|{modified}", scan::norm_path(path));
    let d = Md5::digest(text.as_bytes());
    u64::from_le_bytes(d[..8].try_into().unwrap())
}

pub fn run(
    req: &ScanRequest,
    cache: &mut dupes::HashCache,
    cancel: &AtomicBool,
    progress: &(dyn Fn(Progress) + Sync),
    fresh: Option<&std::sync::Mutex<Vec<(String, dupes::Cached)>>>,
) -> ScanResult {
    let skip = scan::skip_matcher(&req.skip);
    let walked = scan::walk(&req.folders, &skip, &req.settings.filters(), cancel, |n| {
        progress(Progress::Looking { files: n })
    });
    let mut files = walked.files;
    let keep: HashSet<String> = req.keep.iter().map(|p| scan::norm_path(p)).collect();
    for f in &mut files {
        f.kept = keep.contains(&scan::norm_path(&f.path));
    }
    let keys: Vec<u64> = files
        .par_iter()
        .map(|f| seen_key(&f.path, f.size, f.modified))
        .collect();
    if let Some(before) = &req.seen {
        for (f, k) in files.iter_mut().zip(&keys) {
            f.is_new = before.binary_search(k).is_err();
        }
    }
    let mut seen = keys;
    seen.sort_unstable();
    let mut result = ScanResult {
        started_at: req.now,
        folders: req.folders.iter().map(|f| f.path.clone()).collect(),
        stats: walked.stats,
        seen,
        ..Default::default()
    };
    if cancel.load(std::sync::atomic::Ordering::Relaxed) {
        result.cancelled = true;
        return result;
    }

    // Duplicates are looked for when asked. Installer versions are needed for old downloads too
    // ("a newer version is here"), so names are compared for that as well; contents only for
    // duplicates.
    let settings = &req.settings;
    let mut dupe_settings = settings.dupes(req.find_dupes);
    if !req.find_dupes {
        dupe_settings.alike = dupes::Alike::Off;
    }
    dupe_settings.variants =
        req.find_old || (req.find_dupes && settings.compare == presets::Compare::Advanced);
    // Variants are looked for once at the loosest. What the result shows is then matched among
    // those files only, the same way as when the user moves the slider afterwards.
    let can_regroup = req.find_dupes && settings.compare == presets::Compare::Advanced;
    if can_regroup {
        dupe_settings.alike = dupes::Alike::OtherWord;
        dupe_settings.strong_only = false;
    }
    // The checks are about the groups shown. Without those, variants only tell which installers
    // are replaced by a newer one.
    dupe_settings.checks = presets::Checks::default();
    let hashing = dupes::Hashing {
        cancel,
        progress: &|done, total| progress(Progress::Comparing { done, total }),
        fresh,
    };
    let origin = |f: &FileEntry| scan::read_origin(&f.path).map(|(_, detail)| detail);
    let (mut groups, hashed) = dupes::find(&files, &dupe_settings, cache, &hashing, &origin);
    result.stats.hashed_bytes = hashed;
    if cancel.load(std::sync::atomic::Ordering::Relaxed) {
        result.cancelled = true;
        return result;
    }
    progress(Progress::Checking);
    // A group made only of kept files has nothing to decide.
    groups.retain(|g| g.files.iter().any(|&i| !files[i as usize].kept));
    for g in groups.iter().filter(|g| g.fingerprint.is_some()) {
        for &i in &g.files {
            files[i as usize].md5 = g.fingerprint.clone();
        }
    }
    // A marked file is known by its content, wherever it is now, so the few files with the size of
    // one are read.
    let marks = marks::Marks::new(&req.marks);
    if can_regroup {
        let ids: HashSet<u32> = groups.iter().flat_map(|g| g.files.clone()).collect();
        let pool: Vec<&FileEntry> = ids.iter().map(|&i| &files[i as usize]).collect();
        for (i, md5) in read_marked(&pool, &marks, cache, &hashing) {
            files[i as usize].md5 = Some(md5);
        }
    }
    // Which installer is the newest goes by the job's own setting: the loosest also ties
    // together what has little to do with each other.
    let mut pool: Vec<u32> = groups.iter().flat_map(|g| g.files.clone()).collect();
    pool.sort_unstable();
    pool.dedup();
    let versions = if can_regroup && req.find_old {
        let pool: Vec<FileEntry> = pool
            .par_iter()
            .map(|&i| {
                let f = files[i as usize].clone();
                let origin_detail = origin(&f);
                FileEntry { origin_detail, ..f }
            })
            .collect();
        let mut s = settings.dupes(false);
        s.checks.version = true;
        Some(dupes::variants_of(&pool, &s, &marks))
    } else {
        None
    };
    let installed = old::Installed::new(&req.installed);
    let old_items = if req.find_old {
        old::find(
            &files,
            &walked.dirs,
            &installed,
            versions.as_ref().unwrap_or(&groups),
            &req.settings.old(),
            req.now,
        )
    } else {
        Vec::new()
    };
    if !req.find_dupes {
        groups.clear();
    } else if !can_regroup {
        groups.retain(|g| settings.wants(g.kind));
    }

    // Keep only the files something points at, and say where each came from.
    let mut used: Vec<u32> = old_items.iter().map(|o| o.file).collect();
    used.extend(groups.iter().flat_map(|g| g.files.iter().copied()));
    used.sort();
    used.dedup();
    let origins: HashMap<u32, Option<(String, String)>> = used
        .par_iter()
        .map(|&id| (id, scan::read_origin(&files[id as usize].path)))
        .collect();
    let mut shown: Vec<FileEntry> = Vec::with_capacity(used.len());
    for id in used {
        let mut f = std::mem::replace(
            &mut files[id as usize],
            FileEntry {
                id,
                path: String::new(),
                dir: String::new(),
                name: String::new(),
                ext: String::new(),
                kind: model::Kind::Other,
                size: 0,
                modified: 0,
                created: 0,
                touched: 0,
                origin: None,
                origin_detail: None,
                kept: false,
                away: false,
                md5: None,
                is_new: false,
            },
        );
        if let Some(Some((host, detail))) = origins.get(&id).cloned() {
            f.origin = Some(host);
            f.origin_detail = Some(detail);
        }
        shown.push(f);
    }
    result.files = shown;
    result.old = old_items;
    result.groups = groups;
    if can_regroup {
        result.groups.retain(|g| settings.wants(g.kind));
        result.matched = Some(model::Matched {
            settings: settings.clone(),
            files: pool,
        });
        regroup(&mut result, settings.looseness, settings.checks, &marks);
    }
    result.fill_keys();
    result
}

/// The fingerprints, by id, of the files that may be in a mark and were not read yet.
pub fn read_marked(
    files: &[&FileEntry],
    marks: &marks::Marks,
    cache: &dupes::HashCache,
    h: &dupes::Hashing,
) -> Vec<(u32, String)> {
    files
        .par_iter()
        .filter(|f| f.md5.is_none() && !f.away && marks.may_have(f.size))
        .filter_map(|f| Some((f.id, dupes::fingerprint(f, cache, h)?)))
        .collect()
}

/// Matches the variants of a result again, looser or tighter, without looking at the disk. Copies
/// and old files stay as they are. False when the result can't do this: it needs a new scan.
pub fn regroup(
    result: &mut ScanResult,
    looseness: u8,
    checks: presets::Checks,
    marks: &marks::Marks,
) -> bool {
    let Some(matched) = result.matched.as_mut() else {
        return false;
    };
    let settings = &mut matched.settings;
    settings.looseness = looseness;
    settings.checks = checks;
    let ids: HashSet<u32> = matched.files.iter().copied().collect();
    let files = result.files.iter().filter(|f| ids.contains(&f.id));
    let files: Vec<FileEntry> = files.cloned().collect();
    let mut found = dupes::variants_of(&files, &settings.dupes(false), marks);
    found.retain(|g| settings.wants(g.kind));
    let kept: HashSet<u32> = result
        .files
        .iter()
        .filter(|f| f.kept)
        .map(|f| f.id)
        .collect();
    // A group made only of kept files has nothing to decide.
    found.retain(|g| !g.files.iter().all(|i| kept.contains(i)));
    result.groups.retain(|g| g.kind == model::GroupKind::Copies);
    result.groups.extend(found);
    dupes::sort(&mut result.groups);
    result.fill_keys();
    true
}

/// A scanned folder that can't be found now, and how many files of a result are in it.
#[derive(Debug, Clone, PartialEq, serde::Serialize)]
pub struct AwayFolder {
    pub path: String,
    pub files: usize,
}

/// Marks the files whose scanned folder can't be found: its drive is not connected, so nobody can
/// tell whether they are still there. Gives the folders it is about.
pub fn mark_away(result: &mut ScanResult) -> Vec<AwayFolder> {
    let there: Vec<bool> = result
        .folders
        .iter()
        .map(|f| std::path::Path::new(f).is_dir())
        .collect();
    let mut count = vec![0; there.len()];
    let shown = result.shown();
    for f in &mut result.files {
        f.away = false;
        if there.iter().all(|t| *t) {
            continue;
        }
        // Scanned folders can overlap: a file is only out of reach when all of its folders are.
        let mut home = None;
        for (i, folder) in result.folders.iter().enumerate() {
            if keep::is_inside(&f.path, folder) {
                home = Some(i);
                if there[i] {
                    break;
                }
            }
        }
        if let Some(i) = home.filter(|&i| !there[i]) {
            f.away = true;
            count[i] += usize::from(shown.contains(&f.id));
        }
    }
    let folders = result.folders.iter().zip(count);
    folders
        .filter(|(_, n)| *n > 0)
        .map(|(path, files)| AwayFolder {
            path: path.clone(),
            files,
        })
        .collect()
}

/// Looks at the files of a saved result on disk and drops every one that is gone or no longer
/// has the size and modified time the scan saw. Returns how many shown files were dropped. Files that
/// are `away` are left as they are, so mark those first.
pub fn recheck(result: &mut ScanResult) -> usize {
    let gone: HashSet<u32> = result
        .files
        .par_iter()
        .filter(|f| !f.away)
        .filter(|f| match std::fs::metadata(&f.path) {
            Ok(m) => !m.is_file() || m.len() != f.size || scan::secs(m.modified()) != f.modified,
            Err(_) => true,
        })
        .map(|f| f.id)
        .collect();
    let dropped = gone.intersection(&result.shown()).count();
    result.remove_files(&gone);
    dropped
}

#[cfg(test)]
mod tests {
    use super::*;
    use presets::JobSettings;

    fn request(dir: &std::path::Path, find_old: bool, find_dupes: bool) -> ScanRequest {
        ScanRequest {
            folders: vec![scan::ScanFolder {
                path: dir.to_string_lossy().to_string(),
                recursive: true,
            }],
            find_old,
            find_dupes,
            settings: JobSettings {
                min_size: 1,
                ..Default::default()
            },
            now: 4_000_000_000,
            ..Default::default()
        }
    }

    fn go(req: &ScanRequest) -> ScanResult {
        run(
            req,
            &mut dupes::HashCache::new(),
            &AtomicBool::new(false),
            &|_| {},
            None,
        )
    }

    #[test]
    fn what_to_find_is_respected() {
        let d = tempfile::tempdir().unwrap();
        std::fs::write(d.path().join("a.pdf"), b"same bytes").unwrap();
        std::fs::write(d.path().join("a (1).pdf"), b"same bytes").unwrap();
        let both = go(&request(d.path(), true, true));
        assert_eq!(both.groups.len(), 1);
        assert!(!both.groups[0].key.is_empty());
        assert!(!both.old.is_empty());
        let dupes_only = go(&request(d.path(), false, true));
        assert_eq!(dupes_only.groups.len(), 1);
        assert!(dupes_only.old.is_empty());
        let old_only = go(&request(d.path(), true, false));
        assert!(old_only.groups.is_empty());
        assert_eq!(old_only.old.len(), 2);
        // Leaving a kind out drops those groups.
        let mut req = request(d.path(), false, true);
        req.settings.kinds.copies = false;
        assert!(go(&req).groups.is_empty());
    }

    #[test]
    fn recheck_drops_what_is_gone_or_changed() {
        let d = tempfile::tempdir().unwrap();
        for n in ["a.pdf", "b.pdf", "c.pdf"] {
            std::fs::write(d.path().join(n), b"same bytes").unwrap();
        }
        let mut r = go(&request(d.path(), true, true));
        assert_eq!(r.groups[0].files.len(), 3);
        assert_eq!(recheck(&mut r), 0);
        std::fs::remove_file(d.path().join("b.pdf")).unwrap();
        assert_eq!(recheck(&mut r), 1);
        assert_eq!(r.groups[0].files.len(), 2);
        assert!(r.old.iter().all(|o| r.files.iter().any(|f| f.id == o.file)));
        // Changing a file's size drops it too, and a group left with one file goes.
        std::fs::write(d.path().join("c.pdf"), b"other bytes now").unwrap();
        assert_eq!(recheck(&mut r), 1);
        assert!(r.groups.is_empty());
    }

    #[test]
    fn a_folder_that_is_away_keeps_its_files() {
        let d = tempfile::tempdir().unwrap();
        let (here, usb) = (d.path().join("here"), d.path().join("usb"));
        for dir in [&here, &usb] {
            std::fs::create_dir(dir).unwrap();
            std::fs::write(dir.join("a.pdf"), b"same bytes").unwrap();
        }
        std::fs::write(here.join("b.pdf"), b"same bytes").unwrap();
        let mut req = request(&here, false, true);
        req.folders.push(scan::ScanFolder {
            path: usb.to_string_lossy().to_string(),
            recursive: true,
        });
        let mut r = go(&req);
        assert_eq!(r.groups[0].files.len(), 3);
        assert!(mark_away(&mut r).is_empty());
        // The scan says what each folder holds, and that survives being saved.
        let text = serde_json::to_string(&r).unwrap();
        assert!(text.contains(r#""kinds":{"document":20}"#));
        let saved: ScanResult = serde_json::from_str(&text).unwrap();
        let files: Vec<u64> = saved.stats.folders.iter().map(|t| t.files).collect();
        assert_eq!(files, [2, 1]);

        // The drive is pulled out, and a file elsewhere is really deleted.
        let off = d.path().join("unplugged");
        std::fs::rename(&usb, &off).unwrap();
        std::fs::remove_file(here.join("b.pdf")).unwrap();
        let away = mark_away(&mut r);
        assert_eq!(away.len(), 1);
        assert_eq!(
            (away[0].path.as_str(), away[0].files),
            (req.folders[1].path.as_str(), 1)
        );
        assert_eq!(recheck(&mut r), 1);
        assert_eq!(r.groups[0].files.len(), 2);

        // It is back: everything is as it was.
        std::fs::rename(&off, &usb).unwrap();
        assert!(mark_away(&mut r).is_empty());
        assert!(r.files.iter().all(|f| !f.away));
        assert_eq!(recheck(&mut r), 0);

        // A scanned subfolder that was deleted is not away: the folder around it is there.
        r.folders = vec![
            d.path().to_string_lossy().to_string(),
            usb.to_string_lossy().to_string(),
        ];
        std::fs::remove_dir_all(&usb).unwrap();
        assert!(mark_away(&mut r).is_empty());
        assert_eq!(recheck(&mut r), 1);
    }

    #[test]
    fn the_slider_matches_again_without_a_scan() {
        let d = tempfile::tempdir().unwrap();
        for (n, c) in [
            ("vlc-3.0.9-setup.exe", "old"),
            ("vlc-3.0.20-setup.exe", "newer"),
            ("holiday italy.pdf", "one content"),
            ("holiday itlay.pdf", "two content"),
            ("Offer kitchen red.pdf", "a"),
            ("Offer kitchen blue.pdf", "a much longer text"),
            ("same.zip", "copy"),
            ("other.zip", "copy"),
            ("alone.txt", "nothing like it"),
        ] {
            std::fs::write(d.path().join(n), c).unwrap();
        }
        let names = |r: &ScanResult| -> Vec<Vec<String>> {
            let name = |i: &u32| r.files.iter().find(|f| f.id == *i).unwrap().name.clone();
            r.groups
                .iter()
                .map(|g| g.files.iter().map(name).collect())
                .collect()
        };
        let mut req = request(d.path(), true, true);
        req.settings.looseness = 1;
        let mut r = go(&req);
        assert_eq!(r.groups.len(), 2, "{:?}", names(&r));
        let all = presets::Checks::default();
        let none = marks::Marks::default();
        for (step, groups) in [(1, 2), (2, 2), (3, 3), (4, 3), (5, 4), (1, 2)] {
            // Saved and opened again in between, as the app does.
            r = serde_json::from_str(&serde_json::to_string(&r).unwrap()).unwrap();
            assert!(regroup(&mut r, step, all, &none));
            assert_eq!(r.groups.len(), groups, "step {step}: {:?}", names(&r));
            // A new scan at that step says the same.
            req.settings.looseness = step;
            assert_eq!(names(&go(&req)), names(&r), "step {step}");
        }
        // A file nothing is like is not kept, one that only the slider brings in is.
        req.find_old = false;
        req.settings.looseness = 1;
        let mut r = go(&req);
        assert_eq!((r.shown().len(), r.files.len()), (4, 8));
        // What goes outside the shown groups is not reported as gone.
        std::fs::remove_file(d.path().join("Offer kitchen red.pdf")).unwrap();
        assert_eq!(recheck(&mut r), 0);
        assert!(regroup(&mut r, 5, all, &none));
        assert_eq!(r.groups.len(), 3);

        // Each check can be off on its own; copies stay whatever is off.
        let count = |r: &mut ScanResult, checks| {
            assert!(regroup(r, 3, checks, &none));
            r.groups.len()
        };
        assert_eq!(count(&mut r, all), 3);
        assert_eq!(count(&mut r, presets::Checks { name: false, ..all }), 2);
        assert_eq!(
            count(
                &mut r,
                presets::Checks {
                    version: false,
                    ..all
                }
            ),
            2
        );
        assert_eq!(count(&mut r, presets::Checks { size: false, ..all }), 2);

        // Easy never looked for variants, so it can't bring them in.
        req.settings.compare = presets::Compare::Easy;
        assert!(!regroup(&mut go(&req), 5, all, &none));
    }

    #[test]
    fn marks_hold_after_a_move_and_at_every_step() {
        use marks::{Mark, Marks, Relation};
        let d = tempfile::tempdir().unwrap();
        let all = ["Thesis v1.docx", "Thesis v2.docx", "Thesis v3.docx"];
        for n in all {
            std::fs::write(d.path().join(n), format!("{n} text")).unwrap();
        }
        let mut req = request(d.path(), false, true);
        let names = |r: &ScanResult, g: &model::Group| -> Vec<String> {
            let name = |i: &u32| r.files.iter().find(|f| f.id == *i).unwrap().name.clone();
            let mut v: Vec<String> = g.files.iter().map(name).collect();
            v.sort();
            v
        };
        let r = go(&req);
        assert_eq!(names(&r, &r.groups[0]), all);
        let content = |n: &str| {
            let f = r.files.iter().find(|f| f.name == n).unwrap();
            let cancel = AtomicBool::new(false);
            let h = dupes::Hashing {
                cancel: &cancel,
                progress: &|_, _| {},
                fresh: None,
            };
            let md5 = dupes::fingerprint(f, &Default::default(), &h).unwrap();
            (f.size, md5)
        };
        let mark = |relation, names: &[&str]| Mark {
            relation,
            contents: names.iter().map(|n| content(n)).collect(),
        };

        // Not related: apart at every step, also after a move and a new name.
        let apart = mark(Relation::Unrelated, &[all[0], all[1]]);
        let known = mark(Relation::Variants, &all);
        req.marks = vec![apart.clone()];
        std::fs::create_dir(d.path().join("sub")).unwrap();
        std::fs::rename(d.path().join(all[1]), d.path().join("sub/Thesis v4.docx")).unwrap();
        for step in 1..=5 {
            req.settings.looseness = step;
            let r = go(&req);
            assert_eq!(r.groups.len(), 1);
            let n = names(&r, &r.groups[0]);
            assert_eq!(n.len(), 2);
            assert!(!(n.contains(&all[0].into()) && n.contains(&"Thesis v4.docx".into())));
            // A copy stays with its like: a mark is about different contents.
            let copy = d.path().join("Thesis v1 (1).docx");
            std::fs::copy(d.path().join(all[0]), &copy).unwrap();
            let r = go(&req);
            let has = |g: &&model::Group| g.kind != model::GroupKind::Copies;
            let n = names(&r, r.groups.iter().find(has).unwrap());
            assert_eq!(
                n.contains(&all[0].into()),
                n.contains(&"Thesis v1 (1).docx".into())
            );
            std::fs::remove_file(copy).unwrap();
        }

        // Known variants: said of the whole group, until another file joins it. The last mark wins.
        req.marks = vec![apart, known.clone()];
        let mut r = go(&req);
        assert_eq!(r.groups[0].files.len(), 3);
        assert!(r.groups[0].known);
        assert!(regroup(&mut r, 5, Default::default(), &Marks::default()));
        assert!(!r.groups[0].known);
        assert!(regroup(
            &mut r,
            5,
            Default::default(),
            &Marks::new(&[known])
        ));
        assert!(r.groups[0].known);
        std::fs::write(d.path().join("Thesis v5.docx"), "more").unwrap();
        assert!(!go(&req).groups[0].known);
    }

    #[test]
    fn new_files_are_those_the_last_scan_did_not_see() {
        let d = tempfile::tempdir().unwrap();
        for n in ["a.pdf", "b.pdf"] {
            std::fs::write(d.path().join(n), "same bytes").unwrap();
        }
        let mut req = request(d.path(), false, true);
        let new = |r: &ScanResult| -> Vec<String> {
            let new = r.files.iter().filter(|f| f.is_new);
            new.map(|f| f.name.clone()).collect()
        };
        // Without a scan before it nothing is called new.
        let first = go(&req);
        assert!(new(&first).is_empty());
        req.seen = Some(first.seen);
        assert!(new(&go(&req)).is_empty());
        std::fs::write(d.path().join("c.pdf"), "same bytes").unwrap();
        assert_eq!(new(&go(&req)), ["c.pdf"]);
    }

    #[test]
    fn looking_for_old_files_does_not_change_the_groups() {
        let d = tempfile::tempdir().unwrap();
        for n in ["budget report.pdf", "budget annual report.pdf"] {
            for dir in ["a", "b"] {
                std::fs::create_dir_all(d.path().join(dir)).unwrap();
                std::fs::write(d.path().join(dir).join(n), n.repeat(40)).unwrap();
            }
        }
        for c in 'a'..='n' {
            let n = format!("budget m{c}.pdf");
            std::fs::write(d.path().join(&n), &n).unwrap();
        }
        let mut with = request(d.path(), true, true);
        let mut without = request(d.path(), false, true);
        for step in 1..=5 {
            with.settings.looseness = step;
            without.settings.looseness = step;
            let keys =
                |r: ScanResult| -> Vec<String> { r.groups.into_iter().map(|g| g.key).collect() };
            assert_eq!(keys(go(&with)), keys(go(&without)), "step {step}");
        }
    }

    #[test]
    fn a_newer_version_is_not_guessed_from_loose_names() {
        let d = tempfile::tempdir().unwrap();
        for n in ["Offer tool red 1.0.exe", "Offer tool blue 2.0.exe"] {
            std::fs::write(d.path().join(n), n).unwrap();
        }
        let mut req = request(d.path(), true, true);
        req.settings.checks.version = false;
        let replaced = |r: &ScanResult| {
            let all = r.old.iter().flat_map(|o| &o.signals);
            all.filter(|s| matches!(s, model::Signal::Superseded { .. }))
                .count()
        };
        assert_eq!(replaced(&go(&req)), 0);
        // With the check for versions off, a real older version is still an old file.
        for n in ["vlc-3.0.9.exe", "vlc-3.0.20.exe"] {
            std::fs::write(d.path().join(n), n).unwrap();
        }
        let r = go(&req);
        assert_eq!((replaced(&r), r.groups.len()), (1, 0));
        // Also where there are no groups of variants at all.
        req.settings.compare = presets::Compare::Easy;
        assert_eq!(replaced(&go(&req)), 1);
        req.find_dupes = false;
        assert_eq!(replaced(&go(&req)), 1);
    }

    #[test]
    fn easy_shows_identical_files_under_any_name_and_nothing_else() {
        let d = tempfile::tempdir().unwrap();
        for (n, c) in [
            ("WindowsClient.zip", "one content"),
            ("renamed mirror.zip", "one content"),
            ("holiday.jpg", "another one"),
            ("IMG_7.png", "another one"),
            ("vlc-3.0.9.exe", "old"),
            ("vlc-3.0.20.exe", "newer"),
            ("Thesis.docx", "draft"),
            ("Thesis final.docx", "final text"),
        ] {
            std::fs::write(d.path().join(n), c).unwrap();
        }
        let mut req = request(d.path(), false, true);
        req.settings.compare = presets::Compare::Easy;
        let r = go(&req);
        assert_eq!(r.groups.len(), 2);
        assert!(r.groups.iter().all(|g| g.kind == model::GroupKind::Copies));
        assert_eq!(r.files.len(), 4);
        req.settings.compare = presets::Compare::Advanced;
        assert_eq!(go(&req).groups.len(), 4);
    }

    #[test]
    fn newer_versions_are_seen_when_only_old_downloads_are_searched() {
        let d = tempfile::tempdir().unwrap();
        std::fs::write(d.path().join("vlc-3.0.9.exe"), b"old").unwrap();
        std::fs::write(d.path().join("vlc-3.0.20.exe"), b"newer").unwrap();
        for compare in [presets::Compare::Easy, presets::Compare::Advanced] {
            let mut req = request(d.path(), true, false);
            req.settings.compare = compare;
            let r = go(&req);
            assert!(r.groups.is_empty());
            assert!(r.old.iter().any(|o| o.signals.iter().any(
                |s| matches!(s, model::Signal::Superseded { newer } if newer == "vlc-3.0.20.exe")
            )));
        }
    }

    #[test]
    fn a_result_saved_by_an_older_version_opens() {
        // As the 26 November version wrote it: no why, strong or newestFirst, and the same
        // content listed by name and again with every name.
        let file = |id: u32, name: &str| {
            format!(
                r#"{{"id":{id},"path":"C:/d/{name}","dir":"C:/d","name":"{name}","ext":"zip","kind":"archive","size":5,"modified":1,"touched":1}}"#
            )
        };
        let group = |kind: &str, files: &str, key: &str| {
            format!(
                r#"{{"kind":"{kind}","files":{files},"suggested":0,"label":"a.zip","fingerprint":"f","key":"{key}","folderPick":null}}"#
            )
        };
        let json = format!(
            r#"{{"startedAt":1,"finishedAt":2,"folders":[],"files":[{},{},{}],"old":[],"groups":[{},{}],"stats":{{"filesSeen":3,"bytesSeen":15,"foldersSeen":1,"unreadable":0,"hashedBytes":0}},"cancelled":false}}"#,
            file(0, "a.zip"),
            file(1, "a (1).zip"),
            file(2, "b.zip"),
            group("copies", "[0,1]", "k1"),
            group("sameContent", "[0,1,2]", "k2"),
        );
        let mut r: ScanResult = serde_json::from_str(&json).unwrap();
        let moved = r.upgrade();
        assert_eq!(r.groups.len(), 1);
        assert_eq!(r.groups[0].kind, model::GroupKind::Copies);
        assert_eq!(r.groups[0].files, vec![0, 1, 2]);
        assert_eq!(moved.get("k2"), Some(&r.groups[0].key));
    }

    #[test]
    fn group_keys_follow_the_files() {
        let a = model::group_key(model::GroupKind::Copies, &["C:/B.pdf", "c:/a.pdf"]);
        let b = model::group_key(model::GroupKind::Copies, &["c:/a.pdf", "C:/b.PDF"]);
        assert_eq!(a, b);
        assert_ne!(
            a,
            model::group_key(model::GroupKind::SameName, &["c:/a.pdf", "c:/b.pdf"])
        );
        assert_ne!(a, model::group_key(model::GroupKind::Copies, &["c:/a.pdf"]));
    }
}
