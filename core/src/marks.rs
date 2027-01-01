//! What the user said files are to each other: not related, or known variants. It goes by what is
//! in a file, so it holds after a move or a new name, and for every job.

use crate::model::FileEntry;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Relation {
    /// Never in one group of variants again.
    Unrelated,
    /// Known to be variants of each other: nothing new to decide.
    Variants,
}

/// A file's content: its size and MD5 fingerprint.
pub type Content = (u64, String);

/// One thing the user said about a set of files.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Mark {
    pub relation: Relation,
    pub contents: Vec<Content>,
}

/// Every mark, to look up what two files are to each other.
#[derive(Debug, Default)]
pub struct Marks {
    relations: Vec<Relation>,
    /// The marks each content is in, oldest first.
    of: HashMap<Content, Vec<usize>>,
    sizes: HashSet<u64>,
}

impl Marks {
    /// `marks`: oldest first.
    pub fn new(marks: &[Mark]) -> Self {
        let mut out = Marks::default();
        for (n, m) in marks.iter().enumerate() {
            out.relations.push(m.relation);
            for c in &m.contents {
                out.sizes.insert(c.0);
                out.of.entry(c.clone()).or_default().push(n);
            }
        }
        out
    }

    /// Whether a file of this size can be in a mark, so its content has to be known.
    pub fn may_have(&self, size: u64) -> bool {
        self.sizes.contains(&size)
    }

    fn marks_of(&self, f: &FileEntry) -> &[usize] {
        let md5 = f.md5.as_ref().filter(|_| self.may_have(f.size));
        md5.and_then(|m| self.of.get(&(f.size, m.clone())))
            .map_or(&[], |v| v)
    }

    /// What was said last about these two files together.
    fn between(&self, a: &[usize], b: &[usize]) -> Option<Relation> {
        let last = a.iter().rev().find(|n| b.contains(n));
        last.map(|&n| self.relations[n])
    }

    /// Divides files so that no two that are not related are together. Each joins the first part
    /// it may be in.
    pub fn divide(&self, files: &[FileEntry], group: Vec<u32>) -> Vec<Vec<u32>> {
        let marks = |i: u32| self.marks_of(&files[i as usize]);
        if group.iter().filter(|&&i| !marks(i).is_empty()).count() < 2 {
            return vec![group];
        }
        let mut parts: Vec<Vec<u32>> = Vec::new();
        for i in group {
            let content = |i: u32| (files[i as usize].size, &files[i as usize].md5);
            // A mark is about different contents: copies of one stay together.
            let apart = |&j: &u32| {
                content(i) != content(j)
                    && self.between(marks(i), marks(j)) == Some(Relation::Unrelated)
            };
            match parts.iter_mut().find(|p| !p.iter().any(apart)) {
                Some(p) => p.push(i),
                None => parts.push(vec![i]),
            }
        }
        parts
    }

    /// True when every two of these files are known variants, each content once. A new file or a
    /// second copy makes it false: then there is something to decide again.
    pub fn all_known(&self, files: &[FileEntry], group: &[u32]) -> bool {
        let file = |i: u32| &files[i as usize];
        group.iter().enumerate().all(|(n, &i)| {
            let mine = self.marks_of(file(i));
            !mine.is_empty()
                && group[..n].iter().all(|&j| {
                    (file(i).size, &file(i).md5) != (file(j).size, &file(j).md5)
                        && self.between(mine, self.marks_of(file(j))) == Some(Relation::Variants)
                })
        })
    }
}
