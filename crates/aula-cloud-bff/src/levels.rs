//! What the level of a member lets them do in their organization: `docs/adr/65-two-access-levels.md`. `orgs.rs` says who is
//! a member, and makes each [`Member`].
//!
//! An action that needs a right takes an [`Allowed`], not a member. Only [`Member::allow`] makes one, so the
//! action cannot run without the check. The guard calls it with the right of the row (`routes.rs`).
//!
//! A read takes a [`Reader`]: only a [`Member`] makes one, so the read of a project cannot forget who asks, and in which organization.

pub use aula_cloud_contract::Level;
use aula_cloud_contract::Right;
use aula_cloud_store::orgs::{Org, OrgId};
use aula_cloud_store::people::PersonId;
use aula_inertia::{Reply, failure};
use axum::http::StatusCode;

use crate::sign_in::Person;

/// A person in an organization, for one request. Only `Server::memberships` makes it.
pub struct Member {
    pub person: Person,
    pub org: Org,
    pub level: Level,
    /// Whether `org` is the organization of `seedOrg`.
    pub in_seed_org: bool,
}

/// The proof of a check. Only [`Member::allow`] makes it.
pub struct Allowed {
    pub person: PersonId,
    /// The right is only in this organization.
    pub org: Org,
    /// Private, so that no other file makes the proof.
    _checked: (),
}

/// What a person can read in an organization. The level is that of this request: a person who is no longer an admin reads no archived
/// project at the next one.
pub struct Reader {
    org: OrgId,
    archived: bool,
}

impl Reader {
    /// The organization.
    pub const fn org(&self) -> &OrgId {
        &self.org
    }

    /// Whether the person can read an archived project.
    pub const fn reads_archived(&self) -> bool {
        self.archived
    }
}

impl Member {
    /// The person in the web app: an admin reads the archived projects while **Show archived projects** is on.
    pub fn in_web_app(&self) -> Reader {
        let archived = self.level == Level::Admin && self.person.show_archived;
        Reader { org: self.org.id.clone(), archived }
    }

    /// The agent of the person, and the cards in its chat: an admin always reads the archived projects.
    pub fn in_chat(&self) -> Reader {
        Reader { org: self.org.id.clone(), archived: self.level == Level::Admin }
    }

    /// Whether the person has the right in the organization.
    pub fn has(&self, right: Right) -> bool {
        self.level == Level::Admin
            && match right {
                Right::NarrationUrls => self.in_seed_org,
                Right::RenameOrg => !self.in_seed_org,
                Right::ArchiveProject
                | Right::ChangeVisibility
                | Right::ChangeLevels
                | Right::ShowArchived => true,
            }
    }

    /// `Err` is the answer 403, with a text for the right.
    pub fn allow(&self, right: Right) -> Result<Allowed, Reply> {
        let refusal = match right {
            Right::ArchiveProject => "Only an admin can archive a project.",
            Right::ChangeVisibility => "Only an admin can change who watches a project.",
            Right::ChangeLevels => "Only an admin can change the level of a person.",
            Right::ShowArchived => "Only an admin can see the archived projects.",
            Right::RenameOrg if self.in_seed_org => {
                "The settings of the server give this organization its name and its address."
            }
            Right::RenameOrg => "Only an admin can rename the organization.",
            Right::NarrationUrls => "Only an admin can see the narration URLs.",
        };
        if !self.has(right) {
            return Err(failure(StatusCode::FORBIDDEN, refusal));
        }
        Ok(Allowed { person: self.person.id.clone(), org: self.org.clone(), _checked: () })
    }
}

/// The text of the column `level`.
pub const fn column(level: Level) -> &'static str {
    match level {
        Level::Write => "write",
        Level::Admin => "admin",
    }
}
