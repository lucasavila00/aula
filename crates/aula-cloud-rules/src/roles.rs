//! The roles of an organization, and the one table of what each role can do.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// What a member can do in an organization: `docs/adr/65-the-roles-in-an-organization.md`. Each role can also do what the one
/// before it can.
#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq, PartialOrd, Ord, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum Role {
    /// Watches the videos and the drafts, and writes issues and comments.
    Reader,
    /// Changes the projects.
    Writer,
    /// Changes the people and the settings.
    Admin,
    /// The one person who can rename the organization and transfer it.
    Owner,
}

impl Role {
    /// The name that people read.
    #[must_use]
    pub const fn name(self) -> &'static str {
        match self {
            Self::Reader => "Reader",
            Self::Writer => "Writer",
            Self::Admin => "Admin",
            Self::Owner => "Owner",
        }
    }

    /// Whether a person with the role has `right`.
    #[must_use]
    pub fn has(self, right: Right) -> bool {
        self >= right.role()
    }

    /// The rights of a person with the role.
    #[must_use]
    pub fn rights(self) -> Vec<Right> {
        Right::ALL.into_iter().filter(|right| self.has(*right)).collect()
    }
}

/// Makes the rights: what each one is for, in the words of a refusal: "The role Writer is necessary to publish a draft."
macro_rules! rights {
    ($($right:ident: $does:literal,)*) => {
        /// What a reader cannot do.
        #[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
        #[serde(rename_all = "camelCase")]
        pub enum Right { $(#[doc = concat!("To ", $does, ".")] $right,)* }

        impl Right {
            const ALL: [Self; [$($does),*].len()] = [$(Self::$right),*];

            const fn does(self) -> &'static str {
                match self { $(Self::$right => $does,)* }
            }
        }
    };
}

rights! {
    MakeProject: "make a project",
    RenameProject: "change the name or the address of a project",
    Push: "push to a project",
    RenameDraft: "rename a draft",
    PublishDraft: "publish a draft",
    CloseDraft: "close a draft",
    SetFixes: "set the issues that a draft fixes",
    CloseIssue: "close an issue",
    CloseComment: "close a comment or open it again",
    RetryRun: "retry a run",
    StopRun: "stop a run",
    MoveRun: "move a run to the top of the queue",
    Export: "ask for an MP4 file",
    UseNarrationUrl: "use a narration URL",
    ReadArchived: "read an archived project",
    ArchiveProject: "archive a project",
    ChangeVisibility: "change who watches a project",
    ChangeCopies: "change the copies of a project on GitHub and GitLab",
    ReadAllNarration: "see the narration of each person",
    ChangeRoles: "see the people and change a role",
    AddMember: "add a person",
    RemoveMember: "remove a person from the organization",
    ChangeOrgSettings: "change the settings of the organization",
    RenameOrg: "rename the organization",
    TransferOrg: "transfer the organization",
}

impl Right {
    /// The first role that has the right. Only this says what a role can do.
    #[must_use]
    pub const fn role(self) -> Role {
        match self {
            Self::MakeProject
            | Self::RenameProject
            | Self::Push
            | Self::RenameDraft
            | Self::PublishDraft
            | Self::CloseDraft
            | Self::SetFixes
            | Self::CloseIssue
            | Self::CloseComment
            | Self::RetryRun
            | Self::StopRun
            | Self::MoveRun
            | Self::Export
            | Self::UseNarrationUrl => Role::Writer,
            Self::ReadArchived
            | Self::ArchiveProject
            | Self::ChangeVisibility
            | Self::ChangeCopies
            | Self::ReadAllNarration
            | Self::ChangeRoles
            | Self::AddMember
            | Self::RemoveMember
            | Self::ChangeOrgSettings => Role::Admin,
            Self::RenameOrg | Self::TransferOrg => Role::Owner,
        }
    }

    /// What a person, or their agent, reads when their role does not have the right.
    #[must_use]
    pub fn refusal(self) -> String {
        let role = self.role();
        let who = match role {
            Role::Owner => "The owner of the organization can transfer it.",
            Role::Reader | Role::Writer | Role::Admin => "An organization admin can give it.",
        };
        format!("The role {} is necessary to {}. {who}", role.name(), self.does())
    }
}
