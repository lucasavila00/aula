//! When a person can publish a draft, and what they read when they cannot.

use std::fmt::{self, Display, Formatter};

use aula_diagnostic::plural;

use crate::RunState;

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

/// Why nobody can publish a draft. Its text is for a person.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum NotPublishable {
    /// It is this version.
    Published(i64),
    /// It is closed.
    Closed,
    /// Its build waits or runs, or the server starts it by itself.
    NotReady,
    /// Its build stopped.
    NotBuilt,
    /// Its build failed.
    Failed,
    /// It does not have this version, the newest one.
    Missing(i64),
    /// It has this number of open comments.
    OpenComments(usize),
}

/// Why a draft cannot be published, or `None` when it can: it is open, its build passed, it has the newest version, and it
/// has no open comment. The first reason in the order of [`NotPublishable`] is the answer. The build comes before the newest
/// version: only after the build it is known that aula-cloud does not add the version.
#[must_use]
pub fn not_publishable(draft: &PublishFacts) -> Option<NotPublishable> {
    let PublishFacts { version, is_closed, build, missing, open_comments } = *draft;
    if let Some(version) = version {
        return Some(NotPublishable::Published(version));
    }
    if is_closed {
        return Some(NotPublishable::Closed);
    }
    match build {
        None | Some(RunState::Queued | RunState::Running) => Some(NotPublishable::NotReady),
        Some(RunState::Stopped) => Some(NotPublishable::NotBuilt),
        Some(RunState::Failed) => Some(NotPublishable::Failed),
        Some(RunState::Passed) => match missing {
            Some(version) => Some(NotPublishable::Missing(version)),
            None => (open_comments > 0).then_some(NotPublishable::OpenComments(open_comments)),
        },
    }
}

impl Display for NotPublishable {
    fn fmt(&self, text: &mut Formatter<'_>) -> fmt::Result {
        match self {
            Self::Published(version) => write!(text, "the draft is published as version {version}"),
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
            Self::Missing(version) => write!(
                text,
                "version {version} is not in this draft: ask your agent to update the draft, then review its changes again"
            ),
            Self::OpenComments(count) => {
                let count = plural(*count, "open comment", "open comments");
                write!(text, "the draft has {count}: close each one, then publish")
            }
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
        assert_eq!(not_publishable(&draft), Some(NotPublishable::Published(3)));
        draft.version = None;
        assert_eq!(not_publishable(&draft), Some(NotPublishable::Closed));
        draft.is_closed = false;
        for (build, why) in [
            (None, NotPublishable::NotReady),
            (Some(RunState::Queued), NotPublishable::NotReady),
            (Some(RunState::Running), NotPublishable::NotReady),
            (Some(RunState::Stopped), NotPublishable::NotBuilt),
            (Some(RunState::Failed), NotPublishable::Failed),
            (Some(RunState::Passed), NotPublishable::Missing(4)),
        ] {
            draft.build = build;
            assert_eq!(not_publishable(&draft), Some(why));
        }
        draft.missing = None;
        assert_eq!(not_publishable(&draft), Some(NotPublishable::OpenComments(2)));
        draft.open_comments = 0;
        assert_eq!(not_publishable(&draft), None);
    }
}
