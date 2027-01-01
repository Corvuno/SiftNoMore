//! A job's settings, and the presets that fill them in. A preset holds what to find and how
//! (never folders); the user can also save their own, which the app keeps.

use crate::dupes::{Alike, DupeSettings};
use crate::model::GroupKind;
use crate::old::OldSettings;
use crate::scan::{DateBy, Filters};
use serde::{Deserialize, Serialize};

/// Which kinds of duplicate groups to look for.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct DupeKinds {
    pub copies: bool,
    pub versions: bool,
    pub same_name: bool,
    pub similar_name: bool,
}

impl Default for DupeKinds {
    fn default() -> Self {
        DupeKinds {
            copies: true,
            versions: true,
            same_name: true,
            similar_name: true,
        }
    }
}

impl DupeKinds {
    pub fn wants(&self, k: GroupKind) -> bool {
        match k {
            GroupKind::Copies => self.copies,
            GroupKind::Versions => self.versions,
            GroupKind::SameName => self.same_name,
            GroupKind::SimilarName => self.similar_name,
        }
    }
}

/// How duplicates are compared. Easy: only the same file twice. Advanced: also variants.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Compare {
    Easy,
    #[default]
    Advanced,
}

/// What may tie variants together, each on or off. All on is how a job starts.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Checks {
    /// Names that are only alike. Off leaves the same name and the same thing.
    pub name: bool,
    /// Other versions of one thing.
    pub version: bool,
    /// A like size, as support for a name that says little.
    pub size: bool,
    /// The same download site, as the same kind of support.
    pub site: bool,
}

impl Default for Checks {
    fn default() -> Self {
        Checks {
            name: true,
            version: true,
            size: true,
            site: true,
        }
    }
}

/// Every setting of a job. Sizes are bytes, dates seconds since 1970.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct JobSettings {
    pub untouched_months: u32,
    pub archive_months: u32,
    /// Duplicates: files smaller than this are left out.
    pub min_size: u64,
    /// Files larger than this are left out; 0 means no limit.
    pub max_size: u64,
    /// How freely variants are matched: 1 is tightest, 5 loosest. See `dupes`.
    pub looseness: u8,
    pub checks: Checks,
    pub date_by: DateBy,
    pub date_from: Option<i64>,
    pub date_to: Option<i64>,
    /// Only these extensions; empty means all.
    pub extensions: Vec<String>,
    pub skip_system: bool,
    pub compare: Compare,
    pub kinds: DupeKinds,
}

impl Default for JobSettings {
    fn default() -> Self {
        JobSettings {
            untouched_months: 6,
            archive_months: 3,
            min_size: 1024,
            max_size: 0,
            looseness: 3,
            checks: Checks::default(),
            date_by: DateBy::Modified,
            date_from: None,
            date_to: None,
            extensions: Vec::new(),
            skip_system: false,
            compare: Compare::default(),
            kinds: DupeKinds::default(),
        }
    }
}

impl JobSettings {
    pub fn old(&self) -> OldSettings {
        OldSettings {
            untouched_months: self.untouched_months,
            archive_months: self.archive_months,
        }
    }

    /// Whether groups of this kind are to be shown. Easy wants copies and nothing else.
    pub fn wants(&self, k: GroupKind) -> bool {
        match self.compare {
            Compare::Easy => k == GroupKind::Copies,
            Compare::Advanced => self.kinds.wants(k),
        }
    }

    /// `content`: whether file contents are read (copies need it).
    pub fn dupes(&self, content: bool) -> DupeSettings {
        // Each step finds everything the step before it finds, and more:
        // 1 the same thing by name, with a version, size or site behind it; 2 by name alone;
        // 3 also names a typing slip apart, 4 also names with one word more, both with a like size
        // or the same site behind them; 5 also names with one other word, without.
        let alike = match self.looseness {
            0..=2 => Alike::Off,
            3 => Alike::Slip,
            4 => Alike::ExtraWord,
            _ => Alike::OtherWord,
        };
        DupeSettings {
            min_size: self.min_size,
            alike: if self.checks.name && self.wants(GroupKind::SimilarName) {
                alike
            } else {
                Alike::Off
            },
            strong_only: self.looseness <= 1,
            read_content: content,
            variants: true,
            checks: self.checks,
        }
    }

    pub fn filters(&self) -> Filters {
        Filters {
            max_size: self.max_size,
            extensions: self.extensions.clone(),
            date_by: self.date_by,
            date_from: self.date_from,
            date_to: self.date_to,
            skip_system: self.skip_system,
        }
    }
}

/// What a preset sets: the two "what to find" switches and every setting.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PresetValues {
    pub find_old: bool,
    pub find_dupes: bool,
    pub settings: JobSettings,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Preset {
    pub id: String,
    pub name: String,
    pub description: String,
    #[serde(flatten)]
    pub values: PresetValues,
}

const MB: u64 = 1 << 20;

fn preset(
    id: &str,
    name: &str,
    description: &str,
    find_old: bool,
    find_dupes: bool,
    settings: JobSettings,
) -> Preset {
    Preset {
        id: id.into(),
        name: name.into(),
        description: description.into(),
        values: PresetValues {
            find_old,
            find_dupes,
            settings,
        },
    }
}

fn exts(list: &[&str]) -> Vec<String> {
    list.iter().map(|e| e.to_string()).collect()
}

/// The presets that come with SpaceWastNoMore. They cannot be changed or deleted.
pub fn builtin() -> Vec<Preset> {
    let base = JobSettings::default;
    vec![
        preset(
            "quick",
            "Quick scan",
            "Old files and copies, big files only. Fast: names and sizes first.",
            true,
            true,
            JobSettings {
                untouched_months: 12,
                archive_months: 6,
                min_size: MB,
                compare: Compare::Easy,
                ..base()
            },
        ),
        preset(
            "thorough",
            "Thorough clean",
            "Everything SpaceWastNoMore can tell, small files too, and names that are only alike.",
            true,
            true,
            JobSettings {
                untouched_months: 6,
                archive_months: 3,
                ..base()
            },
        ),
        preset(
            "easy",
            "Easy duplicates",
            "The same file twice, checked by MD5, whatever the name.",
            false,
            true,
            JobSettings {
                compare: Compare::Easy,
                ..base()
            },
        ),
        preset(
            "advanced",
            "Advanced duplicates",
            "Also variants: other versions, formats and builds, and names that are alike.",
            false,
            true,
            JobSettings { ..base() },
        ),
        preset(
            "installers",
            "Installer leftovers",
            "Installers that are installed already, replaced by a newer version, or just old.",
            true,
            false,
            JobSettings {
                untouched_months: 3,
                archive_months: 3,
                extensions: exts(&["exe", "msi", "msix", "msixbundle", "appx", "appxbundle"]),
                ..base()
            },
        ),
        preset(
            "archives",
            "Old archives",
            "Zip, 7z, rar and the like that are old or already unpacked.",
            true,
            false,
            JobSettings {
                untouched_months: 12,
                archive_months: 6,
                extensions: exts(&[
                    "zip", "7z", "rar", "tar", "gz", "tgz", "bz2", "xz", "zst", "cab",
                ]),
                ..base()
            },
        ),
    ]
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;

    #[test]
    fn builtin_presets_are_sound() {
        let all = builtin();
        assert_eq!(all.len(), 6);
        let ids: HashSet<&str> = all.iter().map(|p| p.id.as_str()).collect();
        assert_eq!(ids.len(), all.len());
        for p in &all {
            assert!(!p.name.is_empty() && !p.description.is_empty());
            assert!(p.values.find_old || p.values.find_dupes, "{}", p.id);
            // Program folders are not skipped by any preset.
            assert!(!p.values.settings.skip_system, "{}", p.id);
            let k = &p.values.settings.kinds;
            if p.values.find_dupes {
                assert!(k.copies || k.versions || k.same_name || k.similar_name);
            }
        }
        let find = |id: &str| all.iter().find(|p| p.id == id).unwrap().values.clone();
        assert!(find("installers").find_old && !find("installers").find_dupes);
        assert!(!find("easy").find_old && find("easy").find_dupes);
        assert_eq!(find("easy").settings.compare, Compare::Easy);
        assert_eq!(find("quick").settings.compare, Compare::Easy);
        assert_eq!(find("advanced").settings.compare, Compare::Advanced);
        assert_eq!(find("thorough").settings.compare, Compare::Advanced);
        assert_eq!(find("advanced").settings.looseness, 3);
        assert_eq!(find("thorough").settings.min_size, 1024);
        assert!(find("quick").find_old && find("quick").find_dupes);
    }

    #[test]
    fn settings_round_trip_and_fill_gaps() {
        let s = JobSettings {
            max_size: 5,
            date_from: Some(10),
            ..Default::default()
        };
        let json = serde_json::to_string(&s).unwrap();
        assert!(json.contains("\"untouchedMonths\":6"));
        let back: JobSettings = serde_json::from_str(&json).unwrap();
        assert_eq!(back, s);
        // Older saved jobs lack newer settings: they get the defaults.
        let partial: JobSettings = serde_json::from_str("{\"maxSize\":7}").unwrap();
        assert_eq!(partial.max_size, 7);
        assert_eq!(partial.looseness, 3);
    }

    #[test]
    fn kinds_switch_similar_off() {
        let mut s = JobSettings::default();
        s.kinds.similar_name = false;
        assert_eq!(s.dupes(true).alike, Alike::Off);
        assert!(s.kinds.wants(GroupKind::Copies));
        s.kinds.copies = false;
        assert!(!s.wants(GroupKind::Copies));
    }

    #[test]
    fn easy_wants_copies_and_nothing_else() {
        let mut s = JobSettings {
            compare: Compare::Easy,
            ..Default::default()
        };
        s.kinds.copies = false;
        assert!(s.wants(GroupKind::Copies));
        for k in [
            GroupKind::Versions,
            GroupKind::SameName,
            GroupKind::SimilarName,
        ] {
            assert!(!s.wants(k));
        }
        assert_eq!(s.dupes(true).alike, Alike::Off);
    }
}
