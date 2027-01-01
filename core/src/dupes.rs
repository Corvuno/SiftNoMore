//! Finding duplicates. Copies are byte for byte the same, whatever the name. Variants are one
//! thing in different shapes: the same name with other content, other versions, formats, builds
//! or wording, and names that are nearly the same.

use crate::marks::Marks;
use crate::model::{FileEntry, Group, GroupKind, Why};
use crate::names::{self, CopyMark, Family, Identity, NameParts};
use crate::presets::Checks;
use md5::{Digest, Md5};
use rayon::prelude::*;
use std::collections::HashMap;
use std::io::Read;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};

/// How far apart two names may be and still be alike. Each step includes the ones before it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Alike {
    Off,
    /// One word with a typing slip in it.
    Slip,
    /// One word more.
    ExtraWord,
    /// One other word; the only step that needs no like size or shared site.
    OtherWord,
}

#[derive(Debug, Clone)]
pub struct DupeSettings {
    /// Files smaller than this are left out of duplicates.
    pub min_size: u64,
    /// How far apart names may be and still count as alike.
    pub alike: Alike,
    /// Only variants with a version, size or download site behind the name.
    pub strong_only: bool,
    /// Read file contents to find copies. Off when only names are needed (versions of
    /// installers).
    pub read_content: bool,
    /// Look for variants too.
    pub variants: bool,
    /// What may tie variants together.
    pub checks: Checks,
}

impl Default for DupeSettings {
    fn default() -> Self {
        DupeSettings {
            min_size: 1024,
            alike: Alike::Slip,
            strong_only: false,
            read_content: true,
            variants: true,
            checks: Checks::default(),
        }
    }
}

/// A file's content fingerprint remembered from an earlier scan, valid while size and modified
/// time stay the same. Saves reading big files again.
#[derive(Debug, Clone, PartialEq)]
pub struct Cached {
    pub size: u64,
    pub modified: i64,
    pub md5: String,
}

pub type HashCache = HashMap<String, Cached>;

const PARTIAL: usize = 64 * 1024;

fn md5_of(
    path: &str,
    limit: Option<usize>,
    cancel: &AtomicBool,
    read: &AtomicU64,
) -> Option<String> {
    let mut f = std::fs::File::open(path).ok()?;
    let mut h = Md5::new();
    let mut buf = vec![0u8; 256 * 1024];
    let mut total = 0usize;
    loop {
        if cancel.load(Ordering::Relaxed) {
            return None;
        }
        let want = match limit {
            Some(l) if l - total < buf.len() => l - total,
            _ => buf.len(),
        };
        if want == 0 {
            break;
        }
        let n = f.read(&mut buf[..want]).ok()?;
        if n == 0 {
            break;
        }
        h.update(&buf[..n]);
        total += n;
        read.fetch_add(n as u64, Ordering::Relaxed);
    }
    Some(format!("{:x}", h.finalize()))
}

pub struct Hashing<'a> {
    pub cancel: &'a AtomicBool,
    /// Called with (bytes read so far, bytes that may need reading).
    pub progress: &'a (dyn Fn(u64, u64) + Sync),
    /// Fingerprints worked out or changed in this run, so the caller can write just those down.
    pub fresh: Option<&'a std::sync::Mutex<Vec<(String, Cached)>>>,
}

/// Byte-for-byte duplicates. Files are first grouped by size, then by a fingerprint of their
/// start, and only then read in full, so most files are never read at all.
fn same_content(
    files: &[FileEntry],
    min_size: u64,
    cache: &mut HashCache,
    h: &Hashing,
) -> (Vec<(Vec<u32>, String)>, u64) {
    let mut by_size: HashMap<u64, Vec<u32>> = HashMap::new();
    for f in files {
        if f.size >= min_size.max(1) {
            by_size.entry(f.size).or_default().push(f.id);
        }
    }
    let candidates: Vec<u32> = by_size
        .values()
        .filter(|v| v.len() > 1)
        .flatten()
        .copied()
        .collect();
    let total: u64 = candidates.iter().map(|&i| files[i as usize].size).sum();
    let read = AtomicU64::new(0);
    let report = || (h.progress)(read.load(Ordering::Relaxed), total);

    // Stage 1: a full fingerprint from the cache, or a quick one of the first part.
    let stage1: Vec<(u32, Option<String>, bool)> = candidates
        .par_iter()
        .map(|&id| {
            let f = &files[id as usize];
            if let Some(c) = cache.get(&f.path) {
                if c.size == f.size && c.modified == f.modified {
                    read.fetch_add(f.size, Ordering::Relaxed);
                    return (id, Some(c.md5.clone()), true);
                }
            }
            if f.size as usize <= PARTIAL {
                let r = md5_of(&f.path, None, h.cancel, &read);
                return (id, r, true);
            }
            let r = md5_of(&f.path, Some(PARTIAL), h.cancel, &read);
            (id, r, false)
        })
        .collect();
    report();

    let mut full: HashMap<u32, String> = HashMap::new();
    let mut need_full: HashMap<(u64, String), Vec<u32>> = HashMap::new();
    for (id, hash, is_full) in stage1 {
        let Some(hash) = hash else { continue };
        if is_full {
            full.insert(id, hash);
        } else {
            need_full
                .entry((files[id as usize].size, hash))
                .or_default()
                .push(id);
        }
    }
    // A file whose quick fingerprint matches only cached full ones still needs its full one.
    let mut by_full_size: HashMap<u64, usize> = HashMap::new();
    for id in full.keys() {
        *by_full_size.entry(files[*id as usize].size).or_default() += 1;
    }
    let to_read: Vec<u32> = need_full
        .iter()
        .filter(|((size, _), ids)| {
            ids.len() > 1 || by_full_size.get(size).copied().unwrap_or(0) > 0
        })
        .flat_map(|(_, ids)| ids.iter().copied())
        .collect();
    let stage2: Vec<(u32, Option<String>)> = to_read
        .par_iter()
        .map(|&id| {
            let f = &files[id as usize];
            let r = md5_of(&f.path, None, h.cancel, &read);
            report();
            (id, r)
        })
        .collect();
    for (id, hash) in stage2 {
        if let Some(hash) = hash {
            full.insert(id, hash);
        }
    }
    report();

    let mut groups: HashMap<(u64, String), Vec<u32>> = HashMap::new();
    for (id, hash) in &full {
        let f = &files[*id as usize];
        let entry = Cached {
            size: f.size,
            modified: f.modified,
            md5: hash.clone(),
        };
        if cache.get(&f.path) != Some(&entry) {
            if let Some(fresh) = h.fresh {
                fresh.lock().unwrap().push((f.path.clone(), entry.clone()));
            }
            cache.insert(f.path.clone(), entry);
        }
        groups.entry((f.size, hash.clone())).or_default().push(*id);
    }
    // Fingerprints matching is near-certain; comparing the bytes makes it certain. Every file in
    // a group is compared with the first, and any that differ split off into their own group.
    let candidates: Vec<((u64, String), Vec<u32>)> =
        groups.into_iter().filter(|(_, g)| g.len() > 1).collect();
    let mut out: Vec<(Vec<u32>, String)> = candidates
        .into_par_iter()
        .flat_map_iter(|((_, md5), mut ids)| {
            ids.sort();
            let mut verified = Vec::new();
            while ids.len() > 1 {
                let first = ids[0];
                let (same, rest): (Vec<u32>, Vec<u32>) = ids.iter().partition(|&&i| {
                    i == first
                        || same_bytes(
                            &files[first as usize].path,
                            &files[i as usize].path,
                            h.cancel,
                        )
                });
                if same.len() > 1 {
                    verified.push((same, md5.clone()));
                }
                ids = rest;
            }
            verified
        })
        .collect();
    out.sort();
    (out, read.load(Ordering::Relaxed))
}

/// True when both files hold exactly the same bytes.
fn same_bytes(a: &str, b: &str, cancel: &AtomicBool) -> bool {
    let (Ok(mut fa), Ok(mut fb)) = (std::fs::File::open(a), std::fs::File::open(b)) else {
        return false;
    };
    let mut ba = vec![0u8; 256 * 1024];
    let mut bb = vec![0u8; 256 * 1024];
    loop {
        if cancel.load(Ordering::Relaxed) {
            return false;
        }
        let na = match read_full(&mut fa, &mut ba) {
            Some(n) => n,
            None => return false,
        };
        let nb = match read_full(&mut fb, &mut bb) {
            Some(n) => n,
            None => return false,
        };
        if na != nb || ba[..na] != bb[..nb] {
            return false;
        }
        if na == 0 {
            return true;
        }
    }
}

fn read_full(f: &mut std::fs::File, buf: &mut [u8]) -> Option<usize> {
    let mut n = 0;
    while n < buf.len() {
        match f.read(&mut buf[n..]) {
            Ok(0) => break,
            Ok(k) => n += k,
            Err(_) => return None,
        }
    }
    Some(n)
}

/// Names so common that the same name in two folders means nothing.
const COMMON_NAMES: &[&str] = &[
    "desktop.ini",
    "thumbs.db",
    "readme",
    "readme.txt",
    "readme.md",
    "license",
    "license.txt",
    "license.md",
    "index.html",
    "index.js",
    "setup.exe",
    "install.exe",
    "uninstall.exe",
    "unins000.exe",
    "unins000.dat",
    ".ds_store",
    "icon.ico",
    "folder.jpg",
    "cover.jpg",
    "changelog.txt",
    "changelog.md",
    "manifest.json",
    "package.json",
    "config.json",
    "settings.json",
    "data.json",
    "image.png",
    "image.jpg",
    "untitled.png",
    "document.pdf",
];

/// Words that say so little that two files named only by them need more to be variants.
const GENERIC: &[&str] = &[
    "update", "patch", "client", "driver", "image", "document", "download", "file", "data", "test",
    "scan", "app", "game", "launcher",
];

/// Download places shared by everyone: there the host alone says nothing.
const SHARED_HOSTS: &[&str] = &[
    "github.com",
    "githubusercontent.com",
    "gitlab.com",
    "sourceforge.net",
    "nexusmods.com",
    "drive.google.com",
    "googleusercontent.com",
    "mediafire.com",
    "mega.nz",
    "dropbox.com",
    "discordapp.com",
    "discordapp.net",
    "archive.org",
];

/// The places a file was downloaded from, out of the addresses Windows recorded
/// ("Page: https://..." and "File: https://..."): the host, or on a shared host the host and
/// the first two parts of the path.
fn places_of(detail: &str) -> Vec<String> {
    let mut out = Vec::new();
    for line in detail.lines() {
        let Some((_, url)) = line.split_once("://") else {
            continue;
        };
        let url = url.split(['?', '#']).next().unwrap_or("").to_lowercase();
        let mut parts = url.split('/');
        let host = parts.next().unwrap_or("").rsplit('@').next().unwrap_or("");
        let host = host.split(':').next().unwrap_or("");
        let host = host.strip_prefix("www.").unwrap_or(host);
        if host.is_empty() {
            continue;
        }
        let shared = SHARED_HOSTS.iter().any(|h| {
            host.strip_suffix(h)
                .is_some_and(|sub| sub.is_empty() || sub.ends_with('.'))
        });
        if !shared {
            out.push(host.to_string());
            continue;
        }
        let path: Vec<&str> = parts.filter(|p| !p.is_empty()).take(2).collect();
        if path.len() == 2 {
            out.push(format!("{host}/{}", path.join("/")));
        }
    }
    out.sort();
    out.dedup();
    out
}

/// Download places, read only for the files that are asked about, once each.
struct Places<'a> {
    files: &'a [FileEntry],
    origin: &'a dyn Fn(&FileEntry) -> Option<String>,
    checks: Checks,
    read: HashMap<u32, Vec<String>>,
}

impl Places<'_> {
    fn of(&mut self, id: u32) -> &[String] {
        let (files, origin, on) = (self.files, self.origin, self.checks.site);
        self.read.entry(id).or_insert_with(|| {
            if !on {
                return Vec::new();
            }
            origin(&files[id as usize])
                .map(|d| places_of(&d))
                .unwrap_or_default()
        })
    }

    /// The files by download place.
    fn by_place(&mut self, ids: &[u32]) -> HashMap<String, Vec<u32>> {
        let mut out: HashMap<String, Vec<u32>> = HashMap::new();
        for &id in ids {
            for p in self.of(id) {
                out.entry(p.clone()).or_default().push(id);
            }
        }
        out
    }

    /// The smaller file is at least three quarters of the larger.
    fn like_size(&self, a: u64, b: u64) -> bool {
        self.checks.size && a.min(b) as u128 * 4 >= a.max(b) as u128 * 3
    }
}

/// How two files came to be linked.
const SAME_NAME: u8 = 1;
const SAME_THING: u8 = 2;
const ALIKE: u8 = 4;

/// Names that are only alike never make a cluster of more files than this.
const MAX_ALIKE: u32 = 12;

/// Union-find over the files: each ends up in at most one cluster of variants.
struct Clusters {
    parent: Vec<u32>,
    size: Vec<u32>,
    how: Vec<u8>,
}

impl Clusters {
    fn new(n: usize) -> Self {
        Clusters {
            parent: (0..n as u32).collect(),
            size: vec![1; n],
            how: vec![0; n],
        }
    }

    fn root(&mut self, mut i: u32) -> u32 {
        while self.parent[i as usize] != i {
            self.parent[i as usize] = self.parent[self.parent[i as usize] as usize];
            i = self.parent[i as usize];
        }
        i
    }

    fn size_of(&mut self, i: u32) -> u32 {
        let root = self.root(i);
        self.size[root as usize]
    }

    fn link(&mut self, a: u32, b: u32, how: u8) {
        self.how[a as usize] |= how;
        self.how[b as usize] |= how;
        let (ra, rb) = (self.root(a), self.root(b));
        if ra != rb {
            self.parent[ra as usize] = rb;
            self.size[rb as usize] += self.size[ra as usize];
        }
    }

    fn link_all(&mut self, ids: &[u32], how: u8) {
        for w in ids.windows(2) {
            self.link(w[0], w[1], how);
        }
    }

    /// Links the files of one bucket that have a like size or a shared download place.
    fn link_supported(&mut self, ids: &[u32], places: &mut Places, how: u8) {
        let files = places.files;
        let mut by_size = ids.to_vec();
        by_size.sort_by_key(|&i| files[i as usize].size);
        for w in by_size.windows(2) {
            if places.like_size(files[w[0] as usize].size, files[w[1] as usize].size) {
                self.link(w[0], w[1], how);
            }
        }
        for same in places.by_place(ids).values() {
            self.link_all(same, how);
        }
    }

    /// The same between two buckets: only pairs with one file from each.
    fn link_across(&mut self, a: &[u32], b: &[u32], places: &mut Places, how: u8) {
        let files = places.files;
        let size = |i: u32| files[i as usize].size;
        let mut all: Vec<(u32, usize)> = a
            .iter()
            .map(|&i| (i, 0))
            .chain(b.iter().map(|&i| (i, 1)))
            .collect();
        all.sort_by_key(|&(i, _)| size(i));
        // Each file is tied to the nearest smaller and nearest larger one of the other bucket,
        // so every file with a partner of a like size is linked without trying every pair.
        for _ in 0..2 {
            let mut last: [Option<u32>; 2] = [None, None];
            for &(i, side) in &all {
                if let Some(j) = last[1 - side] {
                    if places.like_size(size(i), size(j)) {
                        self.link(i, j, how);
                    }
                }
                last[side] = Some(i);
            }
            all.reverse();
        }
        let mine: HashMap<String, Vec<u32>> = places.by_place(a);
        for (place, theirs) in places.by_place(b) {
            if let Some(mine) = mine.get(&place) {
                self.link_all(mine, how);
                self.link_all(&theirs, how);
                self.link(mine[0], theirs[0], how);
            }
        }
    }
}

/// Words that set files of a series apart: "Payslip January", "Payslip February".
const SERIES_WORDS: &[&str] = &[
    "january",
    "february",
    "march",
    "april",
    "june",
    "july",
    "august",
    "september",
    "october",
    "november",
    "december",
    "januari",
    "februari",
    "maart",
    "juni",
    "juli",
    "augustus",
    "oktober",
    "monday",
    "tuesday",
    "wednesday",
    "thursday",
    "friday",
    "saturday",
    "sunday",
    "maandag",
    "dinsdag",
    "woensdag",
    "donderdag",
    "vrijdag",
    "zaterdag",
    "zondag",
];

/// Names Windows and phones number by themselves: "Screenshot (12)" is no copy of (13).
const NUMBERED_NAMES: &[&str] = &[
    "screenshot",
    "schermafbeelding",
    "schermopname",
    "screen recording",
    "scan",
    "image",
    "afbeelding",
    "photo",
    "foto",
    "img",
    "picture",
    "untitled",
    "naamloos",
    "unnamed",
];

/// How far apart two names are, or None when they are not alike at all. Their numbers must be
/// the same: other numbers make a series (Chapter 2, Chapter 3), not variants.
fn how_alike(a: &str, b: &str) -> Option<Alike> {
    let numbers = |s: &str| -> Vec<String> {
        s.split(|c: char| !c.is_ascii_digit())
            .filter(|n| !n.is_empty())
            .map(String::from)
            .collect()
    };
    let (na, nb) = (numbers(a), numbers(b));
    if na != nb {
        // One year more is a word more: "CV", "CV 2024".
        let (short, long) = if na.len() < nb.len() { (a, b) } else { (b, a) };
        let rest = long
            .strip_prefix(short)
            .map(|r| r.trim_matches([' ', '-', '_', '.', '(', ')']));
        let year = rest.is_some_and(|r| r.len() == 4 && matches!(r.get(..2), Some("19" | "20")));
        return (year && na.len().abs_diff(nb.len()) == 1).then_some(Alike::ExtraWord);
    }
    let words = |s: &str| -> Vec<String> {
        s.split(|c: char| !c.is_alphanumeric())
            .filter(|w| !w.is_empty())
            .map(String::from)
            .collect()
    };
    let (mut left, mut right) = (words(a), words(b));
    left.retain(|w| match right.iter().position(|x| x == w) {
        Some(i) => {
            right.remove(i);
            false
        }
        None => true,
    });
    let telling = |w: &String| w.chars().count() >= 3 && !SERIES_WORDS.contains(&w.as_str());
    match (left.as_slice(), right.as_slice()) {
        ([], []) => Some(Alike::Slip),
        ([w], []) | ([], [w]) if telling(w) => Some(Alike::ExtraWord),
        ([v], [w]) if telling(v) && telling(w) => {
            let long = v.chars().count().min(w.chars().count()) >= 5;
            // Two slips when the word at least starts the same: "italy", "italia".
            let allowed = if v.chars().take(3).eq(w.chars().take(3)) {
                2
            } else {
                1
            };
            if long && strsim::damerau_levenshtein(v, w) <= allowed {
                Some(Alike::Slip)
            } else if words(a).len() > 2 {
                Some(Alike::OtherWord)
            } else {
                None
            }
        }
        _ => None,
    }
}

pub fn find(
    files: &[FileEntry],
    settings: &DupeSettings,
    cache: &mut HashCache,
    h: &Hashing,
    origin: &dyn Fn(&FileEntry) -> Option<String>,
) -> (Vec<Group>, u64) {
    let parts: Vec<NameParts> = files.par_iter().map(|f| names::parse(&f.name)).collect();
    let mut groups: Vec<Group> = Vec::new();

    let (exact, hashed) = if settings.read_content {
        same_content(files, settings.min_size, cache, h)
    } else {
        (Vec::new(), 0)
    };
    let mut content_of: HashMap<u32, usize> = HashMap::new();
    for (gi, (g, md5)) in exact.iter().enumerate() {
        for &id in g {
            content_of.insert(id, gi);
        }
        // The one to keep: not on the way out, without a copy mark, the oldest original.
        let suggested = *g
            .iter()
            .min_by_key(|&&i| {
                let f = &files[i as usize];
                (
                    !f.kept,
                    parts[i as usize].mark != CopyMark::None,
                    f.modified,
                    f.path.len(),
                )
            })
            .unwrap();
        let mut group = Group::new(
            GroupKind::Copies,
            g.clone(),
            suggested,
            files[suggested as usize].name.clone(),
        );
        group.fingerprint = Some(md5.clone());
        groups.push(group);
    }

    if settings.variants && !h.cancel.load(Ordering::Relaxed) {
        groups.extend(variants(
            files,
            &parts,
            settings,
            &content_of,
            origin,
            &Marks::default(),
        ));
    }

    sort(&mut groups);
    (groups, hashed)
}

/// The fingerprint of a file's whole content, from the cache when the file is as it was.
pub fn fingerprint(f: &FileEntry, cache: &HashCache, h: &Hashing) -> Option<String> {
    if let Some(c) = cache.get(&f.path) {
        if c.size == f.size && c.modified == f.modified {
            return Some(c.md5.clone());
        }
    }
    let md5 = md5_of(&f.path, None, h.cancel, &AtomicU64::new(0))?;
    if let Some(fresh) = h.fresh {
        let entry = Cached {
            size: f.size,
            modified: f.modified,
            md5: md5.clone(),
        };
        fresh.lock().unwrap().push((f.path.clone(), entry));
    }
    Some(md5)
}

/// The variants among files of which the contents (`md5`) and origins are known already, as in a
/// scan's result. Unlike in `find`, a file's id need not be its place in the list.
pub fn variants_of(files: &[FileEntry], settings: &DupeSettings, marks: &Marks) -> Vec<Group> {
    let mut contents: HashMap<(u64, &str), usize> = HashMap::new();
    let mut content_of: HashMap<u32, usize> = HashMap::new();
    let mut placed: Vec<FileEntry> = Vec::with_capacity(files.len());
    for (i, f) in files.iter().enumerate() {
        if let Some(md5) = &f.md5 {
            let n = contents.len();
            content_of.insert(i as u32, *contents.entry((f.size, md5)).or_insert(n));
        }
        placed.push(FileEntry {
            id: i as u32,
            ..f.clone()
        });
    }
    let parts: Vec<NameParts> = placed.par_iter().map(|f| names::parse(&f.name)).collect();
    let origin = |f: &FileEntry| f.origin_detail.clone();
    let mut groups = variants(&placed, &parts, settings, &content_of, &origin, marks);
    let id = |i: &mut u32| *i = files[*i as usize].id;
    for g in &mut groups {
        g.files.iter_mut().for_each(id);
        g.newest_first.iter_mut().for_each(id);
        id(&mut g.suggested);
    }
    groups
}

/// Copies first, then the variants with the most behind them.
pub fn sort(groups: &mut [Group]) {
    groups.sort_by(|a, b| {
        (
            a.kind != GroupKind::Copies,
            !a.strong,
            a.kind,
            &a.label,
            &a.files,
        )
            .cmp(&(
                b.kind != GroupKind::Copies,
                !b.strong,
                b.kind,
                &b.label,
                &b.files,
            ))
    });
}

fn variants(
    files: &[FileEntry],
    parts: &[NameParts],
    settings: &DupeSettings,
    content_of: &HashMap<u32, usize>,
    origin: &dyn Fn(&FileEntry) -> Option<String>,
    marks: &Marks,
) -> Vec<Group> {
    let ids: Vec<Identity> = files.par_iter().map(|f| names::identity(&f.name)).collect();
    let mark = |i: u32| parts[i as usize].mark;
    let base_key = |i: u32| {
        let p = &parts[i as usize];
        (p.base.as_str(), p.ext.as_str())
    };
    let common = |i: u32| {
        let (base, ext) = base_key(i);
        COMMON_NAMES.iter().any(|c| {
            if ext.is_empty() {
                *c == base
            } else {
                c.strip_suffix(ext).and_then(|c| c.strip_suffix('.')) == Some(base)
            }
        })
    };
    let mut places = Places {
        files,
        origin,
        checks: settings.checks,
        read: HashMap::new(),
    };
    let mut clusters = Clusters::new(files.len());
    let big_enough = || files.iter().filter(|f| f.size >= settings.min_size);

    // A. The same name (copy marks aside): "report.docx" here and there, or "report (1).docx"
    //    that was changed later.
    let mut by_base: HashMap<(&str, &str), Vec<u32>> = HashMap::new();
    for f in big_enough() {
        if parts[f.id as usize].base.chars().count() >= 2 {
            by_base.entry(base_key(f.id)).or_default().push(f.id);
        }
    }
    // A bare trailing number ("report 2") only counts as a copy mark when the unnumbered name is
    // there too; otherwise "Chapter 2" and "Chapter 3" would be one name.
    for members in by_base.values_mut() {
        let has_original = members.iter().any(|&i| mark(i) == CopyMark::None);
        members.retain(|&i| mark(i) != CopyMark::Weak || has_original);
    }
    for members in by_base.values() {
        if members.len() < 2 {
            continue;
        }
        let dir = |i: u32| files[i as usize].dir.to_lowercase();
        let first = dir(members[0]);
        if members
            .iter()
            .all(|&i| mark(i) == CopyMark::None && dir(i) == first)
        {
            continue;
        }
        if NUMBERED_NAMES.contains(&base_key(members[0]).0)
            && members.iter().all(|&i| mark(i) != CopyMark::None)
        {
            continue;
        }
        if common(members[0]) {
            // "setup.exe" says nothing, unless both came from the same place.
            for same in places.by_place(members).values() {
                clusters.link_all(same, SAME_NAME);
            }
        } else {
            clusters.link_all(members, SAME_NAME);
        }
    }

    // B. The same thing under another name: other version, format, build or wording.
    //    With versions off, each version is a thing of its own.
    type Version<'a> = Option<&'a Vec<u64>>;
    let mut by_identity: HashMap<(&Family, &str, Version), Vec<u32>> = HashMap::new();
    for f in big_enough() {
        let i = &ids[f.id as usize];
        let version = i.version.as_ref().filter(|_| !settings.checks.version);
        if !i.key.is_empty() && !common(f.id) {
            by_identity
                .entry((&i.family, i.key.as_str(), version))
                .or_default()
                .push(f.id);
        }
    }
    for ((_, key, _), members) in &by_identity {
        if members.iter().all(|&i| base_key(i) == base_key(members[0])) {
            continue;
        }
        if key.split(' ').all(|w| GENERIC.contains(&w)) {
            clusters.link_supported(members, &mut places, SAME_THING);
        } else {
            clusters.link_all(members, SAME_THING);
        }
    }

    // C. Nearly the same name. Names are sorted so alike ones sit close together, and each is
    //    compared with a few neighbours only: that keeps it fast with very many files.
    if settings.alike > Alike::Off {
        let mut bases: Vec<(&str, &str)> = by_base
            .iter()
            .filter(|((b, _), m)| b.chars().count() >= 4 && !m.is_empty() && !common(m[0]))
            .map(|(k, _)| *k)
            .collect();
        bases.sort_by(|a, b| a.1.cmp(b.1).then(a.0.cmp(b.0)));
        const WINDOW: usize = 12;
        let mut pairs: Vec<(Alike, usize, usize)> = (0..bases.len())
            .into_par_iter()
            .flat_map_iter(|i| {
                let bases = &bases;
                ((i + 1)..bases.len().min(i + 1 + WINDOW))
                    .take_while(move |&j| bases[i].1 == bases[j].1)
                    .filter_map(move |j| Some((how_alike(bases[i].0, bases[j].0)?, i, j)))
            })
            .filter(|(alike, _, _)| *alike <= settings.alike)
            .collect();
        // Closest first, so a looser setting only ever adds to what a tighter one finds.
        pairs.sort_unstable();
        // The loosest step goes over them once more, without asking for a size or site.
        let loosest = settings.alike == Alike::OtherWord;
        let supported = pairs.iter().filter(|p| p.0 < Alike::OtherWord);
        let rest = pairs.iter().filter(|_| loosest);
        let passes = supported.map(|p| (p, true)).chain(rest.map(|p| (p, false)));
        for (&(_, i, j), needs_support) in passes {
            let (left, right) = (&by_base[&bases[i]], &by_base[&bases[j]]);
            // Alike to alike to alike could tie half a folder together; past this it stops.
            if clusters.size_of(left[0]) + clusters.size_of(right[0]) > MAX_ALIKE {
                continue;
            }
            if needs_support {
                clusters.link_across(left, right, &mut places, ALIKE);
            } else {
                clusters.link_all(&[left[0], right[0]], ALIKE);
            }
        }
    }

    let mut members: HashMap<u32, Vec<u32>> = HashMap::new();
    for i in 0..files.len() as u32 {
        if clusters.how[i as usize] != 0 {
            members.entry(clusters.root(i)).or_default().push(i);
        }
    }
    let mut out = Vec::new();
    let clusters_apart = members.into_values().flat_map(|g| marks.divide(files, g));
    for group in clusters_apart {
        let how = group
            .iter()
            .fold(0, |all, &i| all | clusters.how[i as usize]);
        let content = content_of.get(&group[0]);
        if group.len() < 2
            || content.is_some() && group.iter().all(|i| content_of.get(i) == content)
        {
            continue;
        }
        // Dozens of like-named pictures or unknown files are a program's own, not variants.
        if how == SAME_NAME
            && group.len() > 12
            && matches!(
                ids[group[0] as usize].family,
                Family::Image | Family::Other(_)
            )
        {
            continue;
        }
        let mut found = describe(files, parts, &ids, group, how, &mut places);
        found.known = marks.all_known(files, &found.files);
        if found.strong || !settings.strong_only {
            out.push(found);
        }
    }
    out
}

/// Says of a cluster what kind it is, why its files belong together and which one to suggest.
fn describe(
    files: &[FileEntry],
    parts: &[NameParts],
    ids: &[Identity],
    group: Vec<u32>,
    how: u8,
    places: &mut Places,
) -> Group {
    let file = |i: u32| &files[i as usize];
    let id = |i: u32| &ids[i as usize];
    let first = group[0];
    let differs = |same: &dyn Fn(u32) -> bool| group.iter().any(|&i| !same(i));

    let versions: Vec<&Vec<u64>> = group
        .iter()
        .filter_map(|&i| id(i).version.as_ref())
        .collect();
    let versioned = versions
        .iter()
        .any(|v| names::cmp_version(v, versions[0]) != std::cmp::Ordering::Equal);
    let one_name = !differs(&|i| {
        parts[i as usize].base == parts[first as usize].base
            && parts[i as usize].ext == parts[first as usize].ext
    });
    let kind = if versioned {
        GroupKind::Versions
    } else if one_name {
        GroupKind::SameName
    } else {
        GroupKind::SimilarName
    };

    let mut sizes: Vec<u64> = group.iter().map(|&i| file(i).size).collect();
    sizes.sort_unstable();
    let some_size = sizes.windows(2).any(|w| places.like_size(w[0], w[1]));
    let every_size = places.like_size(sizes[0], sizes[sizes.len() - 1]);
    let by_place = places.by_place(&group);
    let some_place = by_place.values().any(|v| v.len() > 1);
    let every_place = by_place.values().any(|v| v.len() == group.len());

    // One identity worded in two ways: word order, or "final" and the like.
    let mut wording: HashMap<&str, &str> = HashMap::new();
    let reworded = group
        .iter()
        .any(|&i| *wording.entry(&id(i).key).or_insert(&id(i).wording) != id(i).wording.as_str());

    let why = [
        (how & SAME_NAME != 0, Why::SameName),
        (versioned, Why::Version),
        (differs(&|i| id(i).build == id(first).build), Why::Build),
        (
            differs(&|i| file(i).ext.eq_ignore_ascii_case(&file(first).ext)),
            Why::Format,
        ),
        (how & SAME_THING != 0 && reworded, Why::Wording),
        (how & ALIKE != 0, Why::Alike),
        (every_size, Why::Size),
        (every_place, Why::Site),
    ]
    .into_iter()
    .filter_map(|(yes, why)| yes.then_some(why))
    .collect();

    // Highest version, else newest.
    // For documents and the like the date says more: "Thesis final" comes after "Thesis v3".
    let by_number = id(first).family == Family::Software;
    let rank = |a: &u32, b: &u32| {
        let by_version = match (&id(*a).version, &id(*b).version) {
            (Some(x), Some(y)) if by_number => names::cmp_version(x, y),
            _ if !by_number => std::cmp::Ordering::Equal,
            (x, y) => x.is_some().cmp(&y.is_some()),
        };
        by_version
            .then(file(*a).modified.cmp(&file(*b).modified))
            .then(parts[*b as usize].mark.cmp(&parts[*a as usize].mark))
            .then(file(*b).path.len().cmp(&file(*a).path.len()))
    };
    let mut newest_first = group.clone();
    if versioned {
        newest_first.sort_by(|a, b| rank(b, a));
    }
    let suggested = if versioned {
        newest_first[0]
    } else {
        *group
            .iter()
            .max_by_key(|&&i| (file(i).modified, std::cmp::Reverse(file(i).path.len())))
            .unwrap()
    };
    let label = if versioned && !id(suggested).words.is_empty() {
        id(suggested).words.clone()
    } else {
        file(suggested).name.clone()
    };

    let mut out = Group::new(kind, group, suggested, label);
    out.why = why;
    out.strong = how & (SAME_NAME | SAME_THING) != 0 && (some_size || some_place || versioned);
    if versioned {
        out.newest_first = newest_first;
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::Kind;

    struct Fixture {
        _dir: tempfile::TempDir,
        files: Vec<FileEntry>,
    }

    /// (relative path, content, modified)
    fn fixture(spec: &[(&str, &[u8], i64)]) -> Fixture {
        let d = tempfile::tempdir().unwrap();
        let mut files = Vec::new();
        for (i, (rel, content, modified)) in spec.iter().enumerate() {
            let p = d.path().join(rel);
            std::fs::create_dir_all(p.parent().unwrap()).unwrap();
            std::fs::write(&p, content).unwrap();
            let name = p.file_name().unwrap().to_string_lossy().to_string();
            let (_, ext) = names::split_ext(&name);
            files.push(FileEntry {
                id: i as u32,
                path: p.to_string_lossy().to_string(),
                dir: p.parent().unwrap().to_string_lossy().to_string(),
                kind: Kind::of_ext(&ext),
                name,
                ext,
                size: content.len() as u64,
                modified: *modified,
                created: 0,
                touched: *modified,
                origin: None,
                origin_detail: None,
                kept: false,
                away: false,
                md5: None,
                is_new: false,
            });
        }
        Fixture { _dir: d, files }
    }

    fn run(f: &Fixture, s: DupeSettings) -> Vec<Group> {
        let cancel = AtomicBool::new(false);
        let h = Hashing {
            cancel: &cancel,
            progress: &|_, _| {},
            fresh: None,
        };
        find(&f.files, &s, &mut HashCache::new(), &h, &no_origin).0
    }

    fn no_origin(_: &FileEntry) -> Option<String> {
        None
    }

    fn names_of(f: &Fixture, g: &Group) -> Vec<String> {
        g.files
            .iter()
            .map(|&i| f.files[i as usize].name.clone())
            .collect()
    }

    const S: DupeSettings = DupeSettings {
        min_size: 1,
        alike: Alike::Slip,
        strong_only: false,
        read_content: true,
        variants: true,
        checks: Checks {
            name: true,
            version: true,
            size: true,
            site: true,
        },
    };

    #[test]
    fn exact_duplicates_and_suggestion() {
        let big = vec![7u8; 200_000];
        let mut other = big.clone();
        other[150_000] = 8; // same start, same size, different further on
        let f = fixture(&[
            ("a/movie.mkv", &big, 100),
            ("b/movie (1).mkv", &big, 50),
            ("c/film.mkv", &other, 10),
            ("d/notes.txt", b"hello", 10),
            ("e/notes2.txt", b"hello", 20),
        ]);
        let g = run(&f, S);
        // Same bytes: a duplicate, whatever the names.
        let copies: Vec<&Group> = g.iter().filter(|g| g.kind == GroupKind::Copies).collect();
        assert_eq!(copies.len(), 2);
        let movie = copies.iter().find(|g| g.files.contains(&0)).unwrap();
        assert_eq!(movie.files, vec![0, 1]);
        assert!(movie.fingerprint.is_some());
        // The one without "(1)" is kept, even though it is newer.
        assert_eq!(movie.suggested, 0);
        let notes = copies.iter().find(|g| g.files.contains(&3)).unwrap();
        assert_eq!(names_of(&f, notes), vec!["notes.txt", "notes2.txt"]);
        // film.mkv differs further on: in no content group.
        assert!(!g
            .iter()
            .any(|g| g.files.contains(&2) && g.fingerprint.is_some()));
    }

    #[test]
    fn mixed_names_with_same_content() {
        // A GitHub download and a renamed mirror copy of it, plus a "(1)" copy.
        let f = fixture(&[
            ("WindowsClient.zip", b"same-bytes", 1),
            ("WindowsClient (1).zip", b"same-bytes", 2),
            ("0.9.5 ValheimPlus Windows Client-4.zip", b"same-bytes", 3),
        ]);
        let g = run(&f, S);
        assert_eq!(g.len(), 1, "{g:?}");
        assert_eq!(g[0].kind, GroupKind::Copies);
        assert_eq!(g[0].files, vec![0, 1, 2]);
    }

    #[test]
    fn cache_is_used_and_filled() {
        let f = fixture(&[("a/x.bin", b"same-same", 5), ("b/y.bin", b"same-same", 5)]);
        let cancel = AtomicBool::new(false);
        let h = Hashing {
            cancel: &cancel,
            progress: &|_, _| {},
            fresh: None,
        };
        let mut cache = HashCache::new();
        let (g, _) = find(&f.files, &S, &mut cache, &h, &no_origin);
        assert_eq!(g.len(), 1);
        assert_eq!(cache.len(), 2);
        // A cached fingerprint that says they differ wins over reading again.
        cache.get_mut(&f.files[1].path).unwrap().md5 = "different".into();
        let (g, _) = find(&f.files, &S, &mut cache, &h, &no_origin);
        assert!(g.iter().all(|g| g.kind != GroupKind::Copies));
    }

    #[test]
    fn only_new_fingerprints_are_reported() {
        let f = fixture(&[("a/x.bin", b"same-same", 5), ("b/y.bin", b"same-same", 5)]);
        let cancel = AtomicBool::new(false);
        let fresh = std::sync::Mutex::new(Vec::new());
        let h = Hashing {
            cancel: &cancel,
            progress: &|_, _| {},
            fresh: Some(&fresh),
        };
        let mut cache = HashCache::new();
        find(&f.files, &S, &mut cache, &h, &no_origin);
        assert_eq!(fresh.lock().unwrap().len(), 2);
        // A second run finds both in the cache: nothing new to write down.
        fresh.lock().unwrap().clear();
        find(&f.files, &S, &mut cache, &h, &no_origin);
        assert!(fresh.lock().unwrap().is_empty());
    }

    #[test]
    fn copies_by_name() {
        let f = fixture(&[
            ("tool.exe", b"v1", 1),
            ("tool (1).exe", b"v2-different", 2),
            ("Report.pdf", b"aaa", 1),
            ("Report - Copy.pdf", b"bbbb", 2),
            ("Chapter 2.pdf", b"c2", 1),
            ("Chapter 3.pdf", b"c3x", 1),
            ("photo 1.jpg", b"p1", 1),
            ("photo.jpg", b"p0x", 1),
            ("pack (1).zip", b"x1", 1),
            ("pack (2).zip", b"x2x", 1),
        ]);
        let g = run(&f, S);
        // Different content: never a duplicate, only "same name" in the not-sure part.
        assert!(!g.iter().any(|g| g.kind == GroupKind::Copies));
        let copies: Vec<Vec<String>> = g
            .iter()
            .filter(|g| g.kind == GroupKind::SameName)
            .map(|g| names_of(&f, g))
            .collect();
        assert!(copies.contains(&vec!["tool.exe".into(), "tool (1).exe".into()]));
        assert!(copies.contains(&vec!["Report.pdf".into(), "Report - Copy.pdf".into()]));
        assert!(copies.contains(&vec!["photo 1.jpg".into(), "photo.jpg".into()]));
        assert!(copies.contains(&vec!["pack (1).zip".into(), "pack (2).zip".into()]));
        // "Chapter 2" and "Chapter 3" are a series, not copies, and not "similar" either.
        assert!(!g
            .iter()
            .any(|g| names_of(&f, g).contains(&"Chapter 2.pdf".to_string())));
        let setup = g
            .iter()
            .find(|g| g.kind == GroupKind::SameName && g.files.contains(&0))
            .unwrap();
        assert_eq!(setup.files, vec![0, 1]);
    }

    /// Variant groups of files of the given names and sizes, each in a folder of its own, with
    /// the download address of each (or "").
    fn variants_of(spec: &[(&str, u64, &str)]) -> Vec<Vec<String>> {
        let files = entries(spec);
        find_in(&files)
            .iter()
            .map(|g| {
                g.files
                    .iter()
                    .map(|&i| files[i as usize].name.clone())
                    .collect()
            })
            .collect()
    }

    fn entries(spec: &[(&str, u64, &str)]) -> Vec<FileEntry> {
        spec.iter()
            .enumerate()
            .map(|(i, (name, size, url))| {
                let (_, ext) = names::split_ext(name);
                FileEntry {
                    id: i as u32,
                    path: format!("C:/{i}/{name}"),
                    dir: format!("C:/{i}"),
                    name: name.to_string(),
                    kind: Kind::of_ext(&ext),
                    ext,
                    size: *size,
                    modified: i as i64,
                    created: 0,
                    touched: 0,
                    origin: None,
                    origin_detail: (!url.is_empty()).then(|| format!("File: {url}")),
                    kept: false,
                    away: false,
                    md5: None,
                    is_new: false,
                }
            })
            .collect()
    }

    fn find_in(files: &[FileEntry]) -> Vec<Group> {
        let s = DupeSettings {
            read_content: false,
            alike: Alike::Slip,
            ..S
        };
        find_with(files, &s)
    }

    fn find_with(files: &[FileEntry], s: &DupeSettings) -> Vec<Group> {
        let cancel = AtomicBool::new(false);
        let h = Hashing {
            cancel: &cancel,
            progress: &|_, _| {},
            fresh: None,
        };
        find(files, s, &mut HashCache::new(), &h, &|f: &FileEntry| {
            f.origin_detail.clone()
        })
        .0
    }

    const MB: u64 = 1 << 20;

    #[test]
    fn series_and_look_alikes_stay_apart() {
        let mut names: Vec<String> = Vec::new();
        for m in ["January", "February", "June", "July"] {
            names.push(format!("Payslip {m} 2024.pdf"));
            names.push(format!("Bank statement {m}.pdf"));
        }
        for n in 1..10 {
            names.push(format!("Breaking.Bad.S01E0{n}.720p.en.srt"));
            names.push(format!("Breaking.Bad.S01E0{n}.720p.nl.srt"));
            names.push(format!("Screenshot_20240101-10101{n}_Chrome.png"));
            names.push(format!("Screenshot ({n}).png"));
        }
        for n in [
            "Contract John Smith.pdf",
            "Contract Jane Smith.pdf",
            "Contract Joan Smith.pdf",
        ] {
            names.push(n.into());
        }
        for n in [
            "Appendix A.pdf",
            "Appendix B.pdf",
            "Holiday Italy 2023.zip",
            "Holiday Spain 2023.zip",
        ] {
            names.push(n.into());
        }
        let spec: Vec<(&str, u64, &str)> = names.iter().map(|n| (n.as_str(), MB, "")).collect();
        assert_eq!(variants_of(&spec), Vec::<Vec<String>>::new());
    }

    #[test]
    fn alike_names_never_tie_a_whole_folder_together() {
        let names: Vec<String> = (0..26)
            .map(|i| {
                let c = (b'a' + i) as char;
                format!("Contract of sale {c}{c}{c}{c}.pdf")
            })
            .collect();
        let spec: Vec<(&str, u64, &str)> = names.iter().map(|n| (n.as_str(), MB, "")).collect();
        let s = DupeSettings {
            read_content: false,
            alike: Alike::OtherWord,
            ..S
        };
        let found = find_with(&entries(&spec), &s);
        assert!(!found.is_empty());
        assert!(found.iter().all(|g| g.files.len() <= MAX_ALIKE as usize));
    }

    #[test]
    fn alike_steps() {
        assert_eq!(how_alike("cv sam", "cv sam 2024"), Some(Alike::ExtraWord));
        assert_eq!(how_alike("cv 2023", "cv 2024"), None);
        assert_eq!(how_alike("chapter", "chapter 2"), None);
        assert_eq!(how_alike("payslip january", "payslip february"), None);
        assert_eq!(
            how_alike("holiday italy", "holiday itlay"),
            Some(Alike::Slip)
        );
    }

    #[test]
    fn looser_finds_all_that_tighter_finds_and_more() {
        let names = [
            ("vlc-3.0.18.exe", 40 * MB),
            ("vlc-3.0.20.exe", 41 * MB),
            ("Thesis.docx", MB),
            ("Thesis final.docx", 9 * MB),
            ("holiday-pictures-italy.zip", 50 * MB),
            ("holiday-pictures-itlay.zip", 51 * MB),
            ("windows-driver-audio.zip", 3 * MB),
            ("windows-driver-video.zip", 90 * MB),
            ("Chapter 2.pdf", MB),
            ("Chapter 3.pdf", MB),
            ("garden plan.pdf", MB),
            ("garden plan terrace.pdf", MB),
        ];
        let spec: Vec<(&str, u64, &str)> = names.iter().map(|&(n, s)| (n, s, "")).collect();
        let files = entries(&spec);
        let at = |looseness: u8| {
            let s = crate::presets::JobSettings {
                looseness,
                ..Default::default()
            }
            .dupes(false);
            let mut found = find_with(&files, &s)
                .into_iter()
                .map(|g| g.files)
                .collect::<Vec<_>>();
            found.sort();
            found
        };
        assert_eq!(at(1), vec![vec![0, 1]]);
        assert_eq!(at(2), vec![vec![0, 1], vec![2, 3]]);
        assert_eq!(at(3), vec![vec![0, 1], vec![2, 3], vec![4, 5]]);
        assert_eq!(
            at(4),
            vec![vec![0, 1], vec![2, 3], vec![4, 5], vec![10, 11]]
        );
        assert_eq!(
            at(5),
            vec![vec![0, 1], vec![2, 3], vec![4, 5], vec![6, 7], vec![10, 11]]
        );
    }

    #[test]
    fn these_are_variants() {
        for (a, b) in [
            ("ValheimPlus-0.9.5.zip", "ValheimPlus-0.9.9.zip"),
            ("7z2301-x64.exe", "7z2408-x64.msi"),
            ("vlc-3.0.20-win64.exe", "vlc-setup.exe"),
            ("tool-1.2-x64.exe", "tool-1.2-x86.exe"),
            ("Invoice March 2024.pdf", "March 2024 Invoice.pdf"),
            ("Thesis.docx", "Thesis final.docx"),
            ("Holiday Italy.mp4", "Holiday Italy.mkv"),
            ("Dune.2021.1080p.BluRay.x264.mkv", "Dune (2021).mp4"),
            ("The.Office.S02E01.720p.mkv", "The.Office.S02E01.1080p.mkv"),
            ("winrar-x64-624.exe", "winrar-x64-700.exe"),
            (
                "jdk-17_windows-x64_bin.exe",
                "jdk-17.0.10_windows-x64_bin.msi",
            ),
            (
                "amd-software-adrenalin-edition-23.12.1-minimalsetup-231211_web.exe",
                "amd-software-adrenalin-edition-24.3.1-minimalsetup-240320_web.exe",
            ),
            (
                "Better Carts-123-1-0-1615635599.zip",
                "Better Carts-123-1-2-1625635599.zip",
            ),
        ] {
            // Sizes far apart and no download mark: the names alone say it.
            let got = variants_of(&[(a, MB, ""), (b, 9 * MB, "")]);
            assert_eq!(got, vec![vec![a.to_string(), b.to_string()]], "{a} {b}");
        }
        let many: Vec<(&str, u64, &str)> = (0..20).map(|i| ("backup.zip", MB + i, "")).collect();
        let got = variants_of(&many);
        assert_eq!((got.len(), got[0].len()), (1, 20));
    }

    #[test]
    fn these_are_not_variants() {
        for (a, x, b, y) in [
            (
                "windows-driver-audio.zip",
                3 * MB,
                "windows-driver-video.zip",
                90 * MB,
            ),
            ("Chapter 2.pdf", MB, "Chapter 3.pdf", MB),
            ("Invoice 2024-03.pdf", MB, "Invoice 2024-04.pdf", MB),
            ("IMG_0001.jpg", MB, "IMG_0002.jpg", MB),
            ("game.part1.rar", MB, "game.part2.rar", MB),
            ("readme.txt", MB, "readme.md", MB),
        ] {
            assert!(variants_of(&[(a, x, ""), (b, y, "")]).is_empty(), "{a} {b}");
        }
        // Two unrelated files from GitHub with the same size.
        assert!(variants_of(&[
            ("ripgrep.zip", MB, "https://github.com/a/ripgrep/releases/x"),
            ("fonts.zip", MB, "https://github.com/b/fonts/releases/y"),
        ])
        .is_empty());
    }

    #[test]
    fn size_or_site_support_weak_names() {
        let gh = "https://github.com/a/b/x";
        // Generic words alone need more.
        assert!(variants_of(&[("update.zip", MB, ""), ("update.exe", 9 * MB, "")]).is_empty());
        assert_eq!(
            variants_of(&[("update.zip", MB, ""), ("update.exe", MB, "")]).len(),
            1
        );
        assert_eq!(
            variants_of(&[("update.zip", MB, gh), ("update.exe", 9 * MB, gh)]).len(),
            1
        );
        // Alike names need more too; the shared host alone is not it.
        let alike = |a: &str, b: &str, y: u64| {
            variants_of(&[
                ("holiday-pictures-italy.zip", MB, a),
                ("holiday-pictures-italia.zip", y, b),
            ])
            .len()
        };
        assert_eq!(alike("", "", 9 * MB), 0);
        assert_eq!(alike("", "", MB), 1);
        assert_eq!(alike(gh, "https://github.com/c/d/x", 9 * MB), 0);
        assert_eq!(alike(gh, gh, 9 * MB), 1);
        assert_eq!(
            alike("https://acme.com/1", "https://www.acme.com/2/3", 9 * MB),
            1
        );
        // A name every program uses links only from the same place.
        let common = |a, b| variants_of(&[("setup.exe", MB, a), ("setup.exe", MB, b)]).len();
        assert_eq!(common("", ""), 0);
        assert_eq!(common("https://acme.com/a", "https://acme.com/b"), 1);
    }

    #[test]
    fn a_group_says_why_and_how_sure() {
        let files = |spec: &[(&str, u64, i64)]| -> Vec<FileEntry> {
            spec.iter()
                .enumerate()
                .map(|(i, (name, size, modified))| {
                    let (_, ext) = names::split_ext(name);
                    FileEntry {
                        id: i as u32,
                        path: format!("C:/{name}"),
                        dir: "C:".into(),
                        name: name.to_string(),
                        kind: Kind::of_ext(&ext),
                        ext,
                        size: *size,
                        modified: *modified,
                        created: 0,
                        touched: 0,
                        origin: None,
                        origin_detail: Some("File: https://videolan.org/x".into()),
                        kept: false,
                        away: false,
                        md5: None,
                        is_new: false,
                    }
                })
                .collect()
        };
        // The newer version has the older date.
        let g = find_in(&files(&[
            ("vlc-3.0.20.exe", 100, 1),
            ("vlc-3.0.9.exe", 99, 9),
        ]));
        assert_eq!(g[0].kind, GroupKind::Versions);
        assert_eq!(g[0].why, vec![Why::Version, Why::Size, Why::Site]);
        assert!(g[0].strong);
        assert_eq!((g[0].suggested, g[0].newest_first.clone()), (0, vec![0, 1]));
        let g = find_in(&files(&[
            ("holiday-pictures-italy.zip", 100, 1),
            ("holiday-pictures-italia.zip", 99, 9),
        ]));
        assert_eq!(g[0].kind, GroupKind::SimilarName);
        assert!(g[0].why.contains(&Why::Alike) && !g[0].strong);
        assert!(g[0].newest_first.is_empty());
    }

    #[test]
    fn dozens_of_like_named_pictures_are_left_alone() {
        let many: Vec<(&str, u64, &str)> = (0..20).map(|i| ("tile.png", MB + i, "")).collect();
        assert!(variants_of(&many).is_empty());
    }

    #[test]
    fn very_many_files_compare_in_seconds() {
        let spec: Vec<(String, u64)> = (0..200_000u64)
            .map(|i| {
                let name = match i % 5 {
                    0 => format!("tool{}-1.{}.zip", i / 50, i % 50),
                    1 => "report.docx".to_string(),
                    2 => format!("IMG_{i:06}.jpg"),
                    3 => format!("holiday pictures {}.mp4", i / 10),
                    _ => format!("setup-{i}.exe"),
                };
                (name, 1000 + i % 977)
            })
            .collect();
        let spec: Vec<(&str, u64, &str)> = spec.iter().map(|(n, s)| (n.as_str(), *s, "")).collect();
        let start = std::time::Instant::now();
        assert!(!variants_of(&spec).is_empty());
        println!("200,000 files in {:?}", start.elapsed());
        assert!(start.elapsed().as_secs() < 120);
    }

    #[test]
    fn versions() {
        let f = fixture(&[
            ("vlc-3.0.18-win64.exe", b"a", 1),
            ("vlc-3.0.20-win64.exe", b"bb", 2),
            ("vlc-3.0.9-win64.exe", b"ccc", 3),
            ("7z2301-x64.exe", b"dddd", 1),
            ("7z2408-x64.exe", b"eeeee", 1),
        ]);
        let g = run(&f, S);
        let vlc = g
            .iter()
            .find(|g| g.kind == GroupKind::Versions && g.label == "vlc")
            .unwrap();
        assert_eq!(vlc.files.len(), 3);
        assert_eq!(f.files[vlc.suggested as usize].name, "vlc-3.0.20-win64.exe");
        let sz = g
            .iter()
            .find(|g| g.kind == GroupKind::Versions && g.label == "7z")
            .unwrap();
        assert_eq!(f.files[sz.suggested as usize].name, "7z2408-x64.exe");
    }

    #[test]
    fn same_name_and_similar() {
        let f = fixture(&[
            ("a/invoice-march.pdf", b"1", 1),
            ("b/invoice-march.pdf", b"22", 2),
            ("a/holiday-pictures-italy.zip", b"333", 1),
            ("b/holiday-pictures-itaIy.zip", b"4444", 1),
            ("a/desktop.ini", b"x", 1),
            ("b/desktop.ini", b"yy", 1),
            ("IMG_0001.jpg", b"i1", 1),
            ("IMG_0002.jpg", b"i22", 1),
        ]);
        let g = run(&f, S);
        let same = g.iter().find(|g| g.kind == GroupKind::SameName).unwrap();
        assert_eq!(
            names_of(&f, same),
            vec!["invoice-march.pdf", "invoice-march.pdf"]
        );
        assert_eq!(same.suggested, 1);
        assert!(!g.iter().any(|g| g.label == "desktop.ini"));
        let sim: Vec<_> = g
            .iter()
            .filter(|g| g.kind == GroupKind::SimilarName)
            .collect();
        assert_eq!(sim.len(), 1, "{:?}", sim);
        assert!(names_of(&f, sim[0])
            .iter()
            .all(|n| n.starts_with("holiday")));
        // Off means off.
        let g = run(
            &f,
            DupeSettings {
                min_size: 1,
                alike: Alike::Off,
                ..S
            },
        );
        assert!(!g.iter().any(|g| g.kind == GroupKind::SimilarName));
    }

    #[test]
    fn same_size_and_extension_is_not_enough() {
        // Like a program's preset files: same size, same extension, different bytes.
        let mut a = vec![1u8; 45_000];
        let mut b = a.clone();
        b[44_999] = 2;
        let mut c = vec![1u8; 70_000]; // past the quick-fingerprint length
        let mut d = c.clone();
        d[69_999] = 9;
        a[0] = 5;
        b[0] = 5;
        c[0] = 5;
        d[0] = 5;
        let f = fixture(&[
            ("1008543.fpmcp", &a, 1),
            ("1097040.fpmcp", &b, 1),
            ("1040667.fpmcp", &c, 1),
            ("1229421.fpmcp", &d, 1),
        ]);
        assert!(run(&f, S).iter().all(|g| g.fingerprint.is_none()));
    }

    #[test]
    fn bytes_are_compared_even_when_fingerprints_agree() {
        let f = fixture(&[("a/x.bin", b"aaaa-1", 5), ("b/y.bin", b"aaaa-2", 5)]);
        let cancel = AtomicBool::new(false);
        let h = Hashing {
            cancel: &cancel,
            progress: &|_, _| {},
            fresh: None,
        };
        let mut cache = HashCache::new();
        for file in &f.files {
            let c = Cached {
                size: file.size,
                modified: file.modified,
                md5: "same".into(),
            };
            cache.insert(file.path.clone(), c);
        }
        let (g, _) = find(&f.files, &S, &mut cache, &h, &no_origin);
        assert!(g.iter().all(|g| g.fingerprint.is_none()));
    }

    #[test]
    fn small_files_left_out() {
        let f = fixture(&[("a.txt", b"hi", 1), ("b.txt", b"hi", 1)]);
        assert!(run(
            &f,
            DupeSettings {
                min_size: 1024,
                alike: Alike::Off,
                ..S
            }
        )
        .is_empty());
    }
}
