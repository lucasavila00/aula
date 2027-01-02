//! What a row of the activity says: the actions of persons and agents, and those of the install admins.

use std::fmt::{self, Display, Formatter};

use aula_contract::Dollars;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::git::CommitId;
use crate::{AgentSetup, CopyHost, DownloadCaptions, InstallSetting, Role, Visibility};

/// One action, as the column `action` of `activity` has it in JSON. It has the names of the time of the
/// action. The column `project` of `activity` is its field `project`. An action with no such field is of the
/// organization.
///
/// Rows have each variant and its fields: none is removed, and a new name of one needs a migration of the rows. An action that needs
/// other data gets a new variant, such as `ProjectRenamedV2`.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum Action {
    /// A new project.
    ProjectCreated {
        /// The id of the project.
        project: String,
        /// The name of the project.
        name: String,
    },
    /// A new name of a project.
    ProjectRenamed {
        /// The id of the project.
        project: String,
        /// The old value.
        was: String,
        /// The new value.
        became: String,
    },
    /// A new main address of a project.
    ProjectAddressChanged {
        /// The id of the project.
        project: String,
        /// The name of the project.
        name: String,
        /// The old value.
        was: String,
        /// The new value.
        became: String,
    },
    /// The end of a project.
    ProjectArchived {
        /// The id of the project.
        project: String,
        /// The name of the project.
        name: String,
    },
    /// Who can watch the published videos of a project.
    ProjectVisibilityChanged {
        /// The id of the project.
        project: String,
        /// The name of the project.
        name: String,
        /// The new value.
        visibility: Visibility,
    },
    /// A new copy of the repository of a project on GitHub or GitLab.
    CopyMade(OnCopy),
    /// A copy that a person removed. The repository on the host stays.
    CopyRemoved(OnCopy),
    /// The first push of a draft.
    DraftCreated(Draft),
    /// A later push of a draft.
    DraftPushed(Draft),
    /// A new name of a draft.
    DraftRenamed {
        /// The id of the project.
        project: String,
        /// The name of the project.
        project_name: String,
        /// The branch of the draft.
        branch: String,
        /// The old value.
        was: String,
        /// The new value.
        became: String,
    },
    /// A new version.
    DraftPublished(Draft),
    /// A draft that nobody publishes.
    DraftClosed(Draft),
    /// A build or a download that got a new run.
    TaskRetried(OnTask),
    /// A run that a person stopped.
    RunStopped(OnRun),
    /// A run that is now the first of the queue.
    RunMovedToTop(OnRun),
    /// A person wants the MP4 file of a video.
    DownloadRequested(OnTask),
    /// A person downloads the MP4 file.
    FileDownloaded {
        /// The download.
        #[serde(flatten)]
        on: OnTask,
        /// The size of the file in MB, rounded for a person.
        megabytes: f64,
    },
    /// A new issue on a video.
    IssueCreated(OnVideo),
    /// An issue that a person closed.
    IssueClosed {
        /// The issue.
        #[serde(flatten)]
        on: OnVideo,
        /// Why the person closed it.
        closed_text: String,
    },
    /// An issue that its agent took back.
    IssueArchived(OnVideo),
    /// A new comment on a draft.
    CommentStarted(OnDraft),
    /// The end of a comment.
    CommentClosed(OnDraft),
    /// A closed comment that is open again.
    CommentReopened(OnDraft),
    /// A comment that its agent took back.
    CommentArchived(OnDraft),
    /// A new name of the organization.
    OrgRenamed {
        /// The old value.
        was: String,
        /// The new value.
        became: String,
    },
    /// A new main address of the organization.
    OrgAddressChanged {
        /// The name of the organization.
        name: String,
        /// The old value.
        was: String,
        /// The new value.
        became: String,
    },
    /// A new member: an organization admin added them.
    MemberAdded {
        /// The email of the person.
        email: String,
        /// The role that the person got.
        role: Role,
    },
    /// A person who is no longer a member: an organization admin removed them.
    MemberRemoved {
        /// The email of the person.
        email: String,
    },
    /// The person of the row is no longer a member: they left.
    MemberLeft,
    /// A new narration URL. Only an old row has this and the next one.
    NarrationUrlMade(OnNarrationUrl),
    /// A narration URL that an organization admin expired.
    NarrationUrlExpired(OnNarrationUrl),
}

/// The copy of an action. Its fields are fields of the variant, with the same rule.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct OnCopy {
    /// The id of the project.
    pub project: String,
    /// The name of the project.
    pub project_name: String,
    /// Where the copy is.
    pub host: CopyHost,
    /// The name of the repository there: `acme/finance`.
    pub repository: String,
}

/// The draft of an action. Its fields are fields of the variant, with the same rule.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Draft {
    /// The id of the project.
    pub project: String,
    /// The name of the project.
    pub project_name: String,
    /// Its branch.
    pub branch: String,
    /// The name of the draft.
    pub draft_name: String,
}

/// The issue of an action, and its video. Its fields are fields of the variant, with the same rule.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct OnVideo {
    /// The id of the project.
    pub project: String,
    /// The name of the project.
    pub project_name: String,
    /// The title of the video.
    pub video_title: String,
    /// The id of the issue.
    pub issue: String,
}

/// The build or the download of an action. Its fields are fields of the variant, with the same rule.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct OnTask {
    /// The id of the project.
    pub project: String,
    /// The name of the project.
    pub project_name: String,
    /// The number of the build or the download.
    pub task: i64,
    /// What it makes.
    pub makes: Makes,
}

/// The run of an action. Its fields are fields of the variant, with the same rule.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
pub struct OnRun {
    /// The number of the run.
    pub run: i64,
    /// What it makes.
    #[serde(flatten)]
    pub of: OnTask,
}

/// The comment of an action, and its draft. Its fields are fields of the variant, with the same rule.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
pub struct OnDraft {
    /// The draft.
    #[serde(flatten)]
    pub draft: Draft,
    /// The id of the comment.
    pub comment: String,
}

/// The narration URL of an action, with no secret. Its fields are fields of the variant, with the same rule.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct OnNarrationUrl {
    /// The id of the URL.
    narration_url: i64,
    /// The name of the URL.
    name: String,
}

/// What a run makes, with its names of the time of the row.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum Makes {
    /// The site of a commit.
    Build {
        /// The commit.
        commit: CommitId,
    },
    /// The MP4 file of a video.
    Download(FileOf),
}

/// An MP4 file, for a person.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct FileOf {
    /// The title of the video.
    pub title: String,
    /// `v12`, or the name of the draft.
    pub version: String,
    /// The options that the person chose.
    pub options: FileOptions,
}

/// The options of an MP4 file, for a person.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct FileOptions {
    /// The name of the voice: `George`.
    pub voice: String,
    /// The lines of the picture.
    pub height: i64,
    /// The frames of a second.
    pub fps: i64,
    /// Where the captions are.
    pub captions: DownloadCaptions,
}

/// One action of an install admin, as the column `action` of `install_activity` has it in JSON. It has the names of the time of the
/// action.
///
/// Rows have each variant and its fields, with the rule of [`Action`].
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum InstallAction {
    /// A new value of a setting.
    SettingChanged {
        /// The setting.
        setting: InstallSetting,
        /// The old value.
        was: SettingValue,
        /// The new value.
        became: SettingValue,
    },
    /// A new owner of an organization.
    OwnerChanged {
        /// The name of the organization.
        org: String,
        /// The email of the old owner. `None`: it had none.
        was: Option<String>,
        /// The email of the new owner.
        became: String,
    },
    /// A new organization of the people who sign in. Only an old row has this: each organization has its own setting now.
    AutoJoinOrgChanged {
        /// The name and the address of the old organization. `None`: there was none.
        was: Option<String>,
        /// The new one.
        became: Option<String>,
    },
    /// A new install admin. Only an old row has this and the next one: the config names the admins.
    AdminAdded {
        /// The email of the person.
        email: String,
    },
    /// A person who is no longer an install admin.
    AdminRemoved {
        /// The email of the person.
        email: String,
    },
}

/// The value of a setting of the install.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(tag = "kind", content = "value", rename_all = "camelCase")]
pub enum SettingValue {
    /// A whole number.
    Count(u32),
    /// A size in megabytes.
    Megabytes(u32),
    /// An amount of money.
    Dollars(Dollars),
    /// On or off.
    Switch(bool),
    /// The ways to connect an agent, in their order.
    Setups(Vec<AgentSetup>),
}

/// `Bonds, v12, George, 1080p, 60 fps`, for an agent.
impl Display for FileOf {
    fn fmt(&self, text: &mut Formatter<'_>) -> fmt::Result {
        write!(text, "{}, {}, {}", self.title, self.version, self.options)
    }
}

/// `George, 1080p, 60 fps`, for an agent.
impl Display for FileOptions {
    fn fmt(&self, text: &mut Formatter<'_>) -> fmt::Result {
        let Self { voice, height, fps, captions } = self;
        let captions = match captions {
            DownloadCaptions::Track => "",
            DownloadCaptions::Picture => ", captions in the picture",
            DownloadCaptions::Off => ", no captions",
        };
        write!(text, "{voice}, {height}p, {fps} fps{captions}")
    }
}
