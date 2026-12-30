//! Who can ask for a path of aula-cloud.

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
    /// The roles that an admin gives. Only a transfer gives the role of the owner.
    pub const GIVEN: [Self; 3] = [Self::Reader, Self::Writer, Self::Admin];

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
    ReadAllNarration: "see the narration of each person",
    ChangeRoles: "see the people and change a role",
    ChangeOrgSettings: "change the settings of the organization",
    RenameOrg: "rename the organization",
    TransferOrg: "transfer the organization",
}

impl Right {
    /// The first role that has the right. Only this says what a role can do.
    const fn role(self) -> Role {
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
            | Self::ReadAllNarration
            | Self::ChangeRoles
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
            Role::Reader | Role::Writer | Role::Admin => {
                "An admin of the organization can give it."
            }
        };
        format!("The role {} is necessary to {}. {who}", role.name(), self.does())
    }
}

/// What gives access to an endpoint that checks it itself.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Credential {
    /// The cookie of a sign-in in the web app.
    Session,
    /// The link id of a published video, in the path.
    LinkId,
    /// The token of a card, in the path.
    CardToken,
    /// The token of the download of an MP4 file, in the path.
    DownloadToken,
    /// The token of a narration URL, in the path.
    NarrationUrl,
    /// The access token of an MCP client.
    Bearer,
    /// The id and the secret of an MCP client.
    ClientSecret,
    /// The token of a clone.
    GitToken,
}

/// Who can ask for a path: a type for each case. The server has the guard of each one (`Lets`), and a handler
/// gets what the guard gives. At a path with `{org}`, a person is a member of that organization, and each other person gets
/// what a stranger gets. A closed page gives a stranger the sign-in, and 404 to a person who is signed in.
pub mod who {
    use super::{Credential, Right};

    /// Anyone. The handler does not learn who asks.
    pub struct Anyone;
    /// Anyone, at a path of no organization. The handler gets who signed in, if someone did.
    pub struct SignedInOrStranger;
    /// Each person who signed in, at a path of no organization.
    pub struct SignedIn;
    /// An admin of the installation, at a path of the admin panel. The right opens only this panel.
    pub struct InstallationAdmin;
    /// Anyone. The handler gets a person, or a stranger, and answers both.
    pub struct PersonOrStranger;
    /// A person, or anyone when the project of `{address}` is listed and not archived (ADR 25). The handler gets a
    /// person, or a stranger with the project. Each other request with no sign-in goes to the sign-in.
    pub struct PersonOrStrangerIfListed;
    /// A person with each role, for a page. With no sign-in, the browser signs in and comes back.
    pub struct Person;
    /// A person with each role, a reader too, for an action.
    pub struct EachRole;
    /// A person with this right.
    pub struct With(pub Right);
    /// A person, or anyone when the `{linkId}` opens its video with no sign-in (ADR 25). The handler gets a person, or a
    /// stranger with the video. Each other request with no sign-in goes to the sign-in: the answer is the same for a
    /// private video and for a link id of no video.
    pub struct PersonOrStrangerIfPublic;
    /// The handler checks this credential, and gives the refusal of its protocol.
    pub struct CredentialHolder(pub Credential);
    /// The same at a path with `{org}`. The handler gets the organization.
    pub struct CredentialHolderInOrg(pub Credential);
}

/// Who can ask for a path, as data.
#[derive(Clone, Copy, Debug)]
pub enum Who {
    Anyone,
    SignedInOrStranger,
    SignedIn,
    InstallationAdmin,
    PersonOrStranger,
    PersonOrStrangerIfListed,
    Person,
    EachRole,
    With(Right),
    PersonOrStrangerIfPublic,
    CredentialHolder(Credential),
    CredentialHolderInOrg(Credential),
}

impl Who {
    /// Whether the answer needs no sign-in, so it is the same for each person who has the URL.
    pub(crate) const fn needs_no_sign_in(&self) -> bool {
        matches!(self, Self::Anyone | Self::CredentialHolderInOrg(Credential::LinkId))
    }
}
