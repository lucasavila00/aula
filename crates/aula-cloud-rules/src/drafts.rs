//! The rules of a draft (`docs/adr/31-cloud-git-owns-the-work.md`), and what both servers tell the agent that pushed one.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::git::CommitId;

/// The state of a draft: open, or ended by a Publish or a Close. A push of new commits opens
/// a closed draft again. A published draft takes no more commits.
#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum DraftState {
    Open,
    Published,
    Closed,
}

impl DraftState {
    /// The state of a draft from its two facts: it is a version, and a person closed it at its head. A closed draft that is a
    /// version is published.
    #[must_use]
    pub const fn of(is_version: bool, is_closed: bool) -> Self {
        match (is_version, is_closed) {
            (true, _) => Self::Published,
            (false, true) => Self::Closed,
            (false, false) => Self::Open,
        }
    }
}

/// Whether `branch` is a draft: each branch is one, but not `main`, which has the published versions.
#[must_use]
pub fn is_draft(branch: &str) -> bool {
    branch != "main"
}

/// Whether a draft does not have the newest version. `newest` is that version, and `base` the newest version in the history of
/// the draft, or `None` when its history has no version. Each is a commit of `main`.
#[must_use]
pub fn is_behind(newest: &CommitId, base: Option<&CommitId>) -> bool {
    base != Some(newest)
}

/// What the first build of the newest revision of a draft does.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum FirstBuild {
    /// The git + build server starts it by itself.
    Starts,
    /// It waits: the revision has no person, so no run can have one ([`NO_PERSON`]).
    NeedsPerson,
}

/// What the first build of the newest revision of a draft does. `None`: there is no first build, because the draft is not open
/// or the revision has a build.
#[must_use]
pub fn first_build(draft: DraftState, has_build: bool, has_person: bool) -> Option<FirstBuild> {
    if draft != DraftState::Open || has_build {
        return None;
    }
    Some(if has_person { FirstBuild::Starts } else { FirstBuild::NeedsPerson })
}

/// What a person or an agent reads when the project has no draft with the branch that they gave.
pub const NO_DRAFT: &str = "the project has no such draft";

/// What an agent reads for [`FirstBuild::NeedsPerson`].
pub const NO_PERSON: &str = "The build waits: nobody has the email of the person who pushed. That person must sign in first";

/// The tool that gives the result of the build of the newest revision of the draft `branch`. `project` is the organization and
/// the address: `acme/finance`.
#[must_use]
pub fn call_draft(project: &str, branch: &str) -> String {
    format!("For the videos or the errors, call draft with {project} and {branch}.")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_version_is_published_also_when_it_was_closed() {
        let state = DraftState::of;
        assert_eq!(state(false, false), DraftState::Open);
        assert_eq!(state(false, true), DraftState::Closed);
        assert_eq!(state(true, false), DraftState::Published);
        assert_eq!(state(true, true), DraftState::Published);
    }

    #[test]
    fn only_an_open_draft_with_no_build_gets_a_first_build() {
        use DraftState::{Closed, Open, Published};
        assert_eq!(first_build(Open, false, true), Some(FirstBuild::Starts));
        assert_eq!(first_build(Open, false, false), Some(FirstBuild::NeedsPerson));
        assert_eq!(first_build(Open, true, true), None);
        assert_eq!(first_build(Open, true, false), None);
        assert_eq!(first_build(Closed, false, true), None);
        assert_eq!(first_build(Published, false, true), None);
    }
}
