//! Who can ask for a path of aula-cloud.

/// What not each person can do: `docs/adr/65-two-access-levels.md`.
#[derive(Clone, Copy, Debug)]
pub enum Right {
    ArchiveProject,
    ChangeVisibility,
    ChangeLevels,
    /// To change the name and the address of the organization. Nobody has it in the organization of `seedOrg`.
    RenameOrg,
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
    /// An admin of the installation, at a path of no organization. This gives no right in an organization.
    pub struct InstallationAdmin;
    /// Anyone. The handler gets a person, or a stranger, and answers both.
    pub struct PersonOrStranger;
    /// A person, or anyone when the project of `{address}` is listed and not archived (ADR 25). The handler gets a
    /// person, or a stranger with the project. Each other request with no sign-in goes to the sign-in.
    pub struct PersonOrStrangerIfListed;
    /// A person. With no sign-in, the browser signs in and comes back.
    pub struct Person;
    /// A person with this right.
    pub struct Admin(pub Right);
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
    Admin(Right),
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
