//! Who can watch a project.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// Who can watch the published videos of a project.
#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "kebab-case")]
pub enum Visibility {
    /// Only a member of the organization.
    Private,
    /// Anyone with the link of a video, with no sign-in. Nothing lists the videos for them.
    PublicUnlisted,
    /// Anyone, with no sign-in. The page of the project lists the videos for them.
    PublicListed,
}
