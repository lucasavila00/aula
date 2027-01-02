//! Why the server does not do what a person, or their agent, asked.

use std::fmt::{self, Display, Formatter};

use aula_cloud_rules::drafts::NO_DRAFT;
use aula_cloud_rules::{CopyHost, InstallSetting, Right, Role};
use aula_contract::Dollars;
use aula_diagnostic::plural;
use serde::Serialize;
use ts_rs::TS;

use crate::PlanPeriod;

/// Why the server refused a request. The web app has the text of each code, in each language. The text here is for an agent and for
/// a request that shows no page.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase", tag = "code")]
pub enum Refusal {
    /// There is nothing at the path, or the person cannot read it.
    NotFound,
    /// No page of the web app sends such a request.
    WrongRequest,
    /// Another change came at the same time.
    Overtaken,
    /// An error that no handler knows: the log of the server has it.
    Failed,
    /// The git + build server gives no answer.
    GitIsDown,
    /// The sign-in service gives no answer.
    SignInIsDown {
        issuer: String,
    },
    /// The sign-in service let nobody in. `cause` is for the install admin, in English.
    SignInFailed {
        issuer: String,
        cause: String,
    },
    /// The sign-in of an MCP client took too long, or came from another browser.
    SignInLate,
    /// The sign-in of an MCP client was used already.
    SignInUsed,
    /// An MCP client sent a wrong sign-in. `cause` is for its author, in English.
    WrongClient {
        cause: String,
    },
    /// The person does not have the right `right`, which the role `role` has.
    NoRight {
        right: Right,
        role: Role,
    },
    /// Only an install admin opens the Install Admin Panel.
    NotInstallAdmin,
    /// A name of the path or of the body is that of nobody.
    NoPerson,
    /// Only the owner and an install admin change the owner.
    OnlyOwner,
    OwnerCannotLeave,
    /// A person leaves on the page Settings, and does not remove themselves.
    RemovesThemselves,
    /// The person with this email is a member already.
    IsMember {
        email: String,
    },
    /// Nobody with the email signed in.
    NoAccount,
    /// The install lets nobody make an organization.
    NoNewOrg,
    /// The install lets no organization add everyone who signs in.
    NoAutoJoin,
    NoProject {
        address: String,
    },
    /// The project `project`, with its organization, is archived: it takes no new work.
    Archived {
        project: String,
    },
    NoDraft,
    NoRevision {
        number: i64,
    },
    NoVersion {
        address: String,
        number: i64,
    },
    /// The project has no version, so nobody can copy it to GitHub or GitLab yet.
    NoVersionToCopy,
    /// The name of a repository does not have the form of its host.
    WrongRepository {
        host: CopyHost,
    },
    /// Another project copies to the repository.
    RepositoryTaken,
    NoCommit,
    NoFile,
    NoRun {
        run: i64,
    },
    NothingToRetry,
    NoVideo,
    NoSentence,
    /// The changes show when the videos are ready.
    ChangesNotReady,
    /// The build of the video runs.
    VideoIsPrepared,
    /// The build of the video waits for its turn.
    VideoWaits,
    /// The build of the video ended with no video.
    VideoFailed,
    /// The video has no build, and the server starts none.
    VideoNotReady,
    NoDownload,
    DownloadNotReady,
    DownloadExpired,
    /// The link of an agent worked before.
    DownloadLinkEnded,
    /// The link of an agent has a wrong part.
    DownloadLinkWrong,
    NoText,
    TextTooLong {
        most: usize,
    },
    /// The draft is published: nobody writes on it.
    DraftPublished,
    /// The draft is closed: nobody writes on it.
    DraftClosed,
    NoComment {
        comment: String,
    },
    /// The agent that wrote the comment took it back.
    CommentTakenBack,
    CommentIsOpen,
    CommentIsClosed,
    /// The person started as many builds as one person can in an hour.
    BuildLimit {
        most: u32,
        email: String,
        /// The time when they can start one: `2026-12-18T14:05:00.000Z`.
        again: String,
        setting: InstallSetting,
    },
    /// The agents of the person called as many tools as they can in an hour.
    ToolCallLimit {
        most: u32,
        email: String,
        /// The time when they can call one: `2026-12-18T14:05:00.000Z`.
        again: String,
        setting: InstallSetting,
    },
    /// The narration URLs of the person gave as many sentences as they can in an hour.
    SentenceLimit {
        most: u32,
        email: String,
        /// The time when they can give one: `2026-12-18T14:05:00.000Z`.
        again: String,
        setting: InstallSetting,
    },
    /// The agents of the person made as many write tokens as they can in an hour.
    TokenLimit {
        most: u32,
        email: String,
        /// The time when they can make one: `2026-12-18T14:05:00.000Z`.
        again: String,
        setting: InstallSetting,
    },
    /// The person used as much speech as one person can in the period.
    SpeechLimit {
        most: Dollars,
        used: Dollars,
        period: PlanPeriod,
        email: String,
        /// The time when they can use more: `2026-12-18T14:05:00.000Z`.
        again: String,
        setting: InstallSetting,
    },
}

impl From<Right> for Refusal {
    fn from(right: Right) -> Self {
        Self::NoRight { right, role: right.role() }
    }
}

impl Display for Refusal {
    fn fmt(&self, text: &mut Formatter<'_>) -> fmt::Result {
        text.write_str(match self {
            Self::NotFound => "not found",
            Self::WrongRequest => "the request is wrong: load the page again",
            Self::Overtaken => {
                "another change came at the same time, and nothing of this one is kept: try again"
            }
            Self::Failed => "aula-cloud failed: its log has the error",
            Self::GitIsDown => "Try again after 30 seconds.",
            Self::SignInIsDown { issuer } => return write!(text, "{issuer} is down: try again"),
            Self::SignInFailed { issuer, cause } => {
                return write!(text, "the sign-in at {issuer} failed: {cause}");
            }
            Self::SignInLate => {
                "The sign-in took more than 10 minutes, or it started in another browser. Start it again."
            }
            Self::SignInUsed => {
                "This authorization expired or was already used: start the sign-in again in the MCP client"
            }
            Self::WrongClient { cause } => {
                return write!(text, "{cause}: start the sign-in again in the MCP client");
            }
            Self::NoRight { right, .. } => return text.write_str(&right.refusal()),
            Self::NotInstallAdmin => "Only an install admin can open the Install Admin Panel.",
            Self::NoPerson => "there is no such person",
            Self::OnlyOwner => "Only the owner and an install admin can change the owner.",
            Self::OwnerCannotLeave => "The owner cannot leave. Transfer the organization first.",
            Self::RemovesThemselves => "You cannot remove yourself: leave on the page Settings.",
            Self::IsMember { email } => {
                return write!(text, "{email} is a member. Change the role in the list.");
            }
            Self::NoAccount => {
                "Nobody with this email has signed in. Ask them to sign in first, then add them."
            }
            Self::NoNewOrg => "Nobody can make an organization here.",
            Self::NoAutoJoin => {
                "The settings of this install do not let an organization add everyone who signs in."
            }
            Self::NoProject { address } => return write!(text, "there is no project {address}"),
            Self::Archived { project } => return write!(text, "the project {project} is archived"),
            Self::NoDraft => NO_DRAFT,
            Self::NoRevision { number } => {
                return write!(text, "No revision {number} in this draft.");
            }
            Self::NoVersion { address, number } => {
                return write!(text, "{address} has no version {number}");
            }
            Self::NoVersionToCopy => "Publish a version first.",
            Self::WrongRepository { host: CopyHost::Github } => {
                "Write the repository as owner/name, for example acme/finance."
            }
            Self::WrongRepository { host: CopyHost::Gitlab } => {
                "Write the repository as group/name, for example acme/videos/finance."
            }
            Self::RepositoryTaken => "Another project copies to this repository.",
            Self::NoCommit => "no commit at this link",
            Self::NoFile => "no file at this link",
            Self::NoRun { run } => {
                return write!(text, "there is no run {run} in the projects that you can read");
            }
            Self::NothingToRetry => {
                "there is nothing to retry: load the page again to see what is ready"
            }
            Self::NoVideo => "no video at this link",
            Self::NoSentence => "the video has no such sentence",
            Self::ChangesNotReady => "the changes show when the videos are ready",
            Self::VideoIsPrepared => {
                "the video is being prepared: open this link again in a few minutes"
            }
            Self::VideoWaits => {
                "the video waits for its turn: open this link again in a few minutes"
            }
            Self::VideoFailed => {
                "the video could not be prepared: the page of its draft says what to do"
            }
            Self::VideoNotReady => "the video is not ready: ask your agent to look at its draft",
            Self::NoDownload => "the project has no such file",
            Self::DownloadNotReady => "this file is not ready",
            Self::DownloadExpired => {
                "this file is expired: ask your agent to export the video again"
            }
            Self::DownloadLinkEnded => {
                "This link is no longer valid. Ask for a new one in the chat."
            }
            Self::DownloadLinkWrong => "This link is not valid. Ask for a new one in the chat.",
            Self::NoText => "write a text",
            Self::TextTooLong { most } => {
                let most = plural(*most, "character", "characters");
                return write!(text, "the text has more than {most}");
            }
            Self::DraftPublished => "the draft is published: nobody writes on it",
            Self::DraftClosed => {
                "the draft is closed: nobody writes on it. A change opens the draft again"
            }
            Self::NoComment { comment } => {
                return write!(
                    text,
                    "the draft has no comment {comment}: give an id that comments gives"
                );
            }
            Self::CommentTakenBack => "its agent took it back: nobody writes in it",
            Self::CommentIsOpen => "it is open",
            Self::CommentIsClosed => {
                "it is closed: a person opens it again on the page of the draft"
            }
            Self::BuildLimit { most, email, again, setting } => {
                let builds = plural(*most as usize, "build", "builds");
                let reached = format_args!("Build limit reached: {builds} in one hour for {email}");
                return limit(text, reached, again, *setting);
            }
            Self::ToolCallLimit { most, email, again, setting } => {
                let calls = plural(*most as usize, "MCP tool call", "MCP tool calls");
                let reached =
                    format_args!("Tool call limit reached: {calls} in one hour for {email}");
                return limit(text, reached, again, *setting);
            }
            Self::SentenceLimit { most, email, again, setting } => {
                let sentences = plural(*most as usize, "sentence", "sentences");
                let reached =
                    format_args!("Sentence limit reached: {sentences} in one hour for {email}");
                return limit(text, reached, again, *setting);
            }
            Self::TokenLimit { most, email, again, setting } => {
                let tokens = plural(*most as usize, "write token", "write tokens");
                let reached = format_args!("Token limit reached: {tokens} in one hour for {email}");
                return limit(text, reached, again, *setting);
            }
            Self::SpeechLimit { most, used, period, email, again, setting } => {
                let period = match period {
                    PlanPeriod::Hour => "one hour",
                    PlanPeriod::Day => "one day",
                    PlanPeriod::Week => "one week",
                };
                let (most, used) = (most.for_person(), used.for_person());
                let reached =
                    format_args!("Speech limit reached: {most} in {period}. {email} used {used}");
                return limit(text, reached, again, *setting);
            }
        })
    }
}

/// Writes that a limit is reached, when the person can try again, and the setting of the limit.
fn limit(
    text: &mut Formatter<'_>,
    reached: fmt::Arguments<'_>,
    again: &str,
    setting: InstallSetting,
) -> fmt::Result {
    write!(text, "{reached}. Try again after {}. {}", minute(again), setting.place())
}

/// The time `time` (ISO 8601) in each text for an agent: `2026-12-18 14:05 UTC`.
#[must_use]
pub fn minute(time: &str) -> String {
    format!("{} UTC", time.get(..16).unwrap_or(time).replace('T', " "))
}
