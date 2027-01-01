//! When a person can publish a draft, and why they cannot.

use std::fmt::{self, Display, Formatter};

use aula_diagnostic::plural;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::RunState;
use crate::drafts::NO_DRAFT;

/// The facts of a draft that decide if a person can publish it.
#[derive(Clone, Copy, Debug)]
pub struct PublishFacts {
    /// The number of the version that the draft is. `None`: it is not published.
    pub version: Option<i64>,
    /// Whether a person closed it at its head.
    pub is_closed: bool,
    /// The state of the build that its head shows: the newest one that passed, or else the newest one. `None`: its head has no
    /// build.
    pub build: Option<RunState>,
    /// The number of the newest version, when the draft does not have it.
    pub missing: Option<i64>,
    /// The number of its open comments.
    pub open_comments: usize,
}

/// Why nobody can publish a draft, or close it. A page has its own text for each code.
#[derive(Clone, Debug, Deserialize, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase", tag = "code")]
pub enum DraftRefusal {
    /// It is this version.
    Published { version: i64 },
    /// It is closed.
    Closed,
    /// Its build waits or runs, or the server starts it by itself.
    NotReady,
    /// Its build stopped.
    NotBuilt,
    /// Its build failed.
    Failed,
    /// It does not have this version, the newest one.
    Missing { version: i64 },
    /// It has this number of open comments.
    OpenComments { count: usize },
    /// The project has no such draft.
    NoDraft,
    /// A push came after the page of the person: its head is another commit.
    Moved,
    /// It has no commit after this version.
    NoChange { version: i64 },
    /// Another project has a link id of one of its videos. The errors are those of a build, in English.
    LinkIdTaken { errors: String },
}

/// Why a draft cannot be published, or `None` when it can: it is open, its build passed, it has the newest version, and it
/// has no open comment. The first reason in the order of [`DraftRefusal`] is the answer. The build comes before the newest
/// version: only after the build it is known that aula-cloud does not add the version.
#[must_use]
pub fn not_publishable(draft: &PublishFacts) -> Option<DraftRefusal> {
    let PublishFacts { version, is_closed, build, missing, open_comments } = *draft;
    if let Some(version) = version {
        return Some(DraftRefusal::Published { version });
    }
    if is_closed {
        return Some(DraftRefusal::Closed);
    }
    match build {
        None | Some(RunState::Queued | RunState::Running) => Some(DraftRefusal::NotReady),
        Some(RunState::Stopped) => Some(DraftRefusal::NotBuilt),
        Some(RunState::Failed) => Some(DraftRefusal::Failed),
        Some(RunState::Passed) => match missing {
            Some(version) => Some(DraftRefusal::Missing { version }),
            None => {
                (open_comments > 0).then_some(DraftRefusal::OpenComments { count: open_comments })
            }
        },
    }
}

impl Display for DraftRefusal {
    fn fmt(&self, text: &mut Formatter<'_>) -> fmt::Result {
        match self {
            Self::Published { version } => write!(text, "the draft is published as version {version}"),
            Self::Closed => {
                text.write_str("the draft is closed: it opens again when your agent changes it")
            }
            Self::NotReady => text.write_str(
                "the videos of the draft are not ready yet: publish the draft when they are",
            ),
            Self::NotBuilt => text.write_str(
                "the videos of the draft are not ready: press Retry, and publish the draft when they are",
            ),
            Self::Failed => text.write_str(
                "the videos of the draft could not be prepared: ask your agent to correct the draft, then publish it",
            ),
            Self::Missing { version } => write!(
                text,
                "version {version} is not in this draft: ask your agent to update the draft, then review its changes again"
            ),
            Self::OpenComments { count } => {
                let count = plural(*count, "open comment", "open comments");
                write!(text, "the draft has {count}: close each one, then publish")
            }
            Self::NoDraft => text.write_str(NO_DRAFT),
            Self::Moved => text.write_str("the draft has a new revision: load its page again"),
            Self::NoChange { version } => write!(
                text,
                "the draft has no change since version {version}: ask your agent to change it, then publish it"
            ),
            Self::LinkIdTaken { errors } => text.write_str(errors),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Starts with a draft that has each reason, and takes the first one away until none is left.
    #[test]
    fn the_first_reason_is_the_answer() {
        let mut draft = PublishFacts {
            version: Some(3),
            is_closed: true,
            build: None,
            missing: Some(4),
            open_comments: 2,
        };
        assert_eq!(not_publishable(&draft), Some(DraftRefusal::Published { version: 3 }));
        draft.version = None;
        assert_eq!(not_publishable(&draft), Some(DraftRefusal::Closed));
        draft.is_closed = false;
        for (build, why) in [
            (None, DraftRefusal::NotReady),
            (Some(RunState::Queued), DraftRefusal::NotReady),
            (Some(RunState::Running), DraftRefusal::NotReady),
            (Some(RunState::Stopped), DraftRefusal::NotBuilt),
            (Some(RunState::Failed), DraftRefusal::Failed),
            (Some(RunState::Passed), DraftRefusal::Missing { version: 4 }),
        ] {
            draft.build = build;
            assert_eq!(not_publishable(&draft), Some(why));
        }
        draft.missing = None;
        assert_eq!(not_publishable(&draft), Some(DraftRefusal::OpenComments { count: 2 }));
        draft.open_comments = 0;
        assert_eq!(not_publishable(&draft), None);
    }
}
