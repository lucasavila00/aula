//! The members of a space, and what their level lets them do: `docs/adr/65-two-access-levels.md`.
//!
//! [`Server::enter`] is the one way into a space. It asks two parts of the code, in this order: authentication
//! (`sign_in.rs`) says if the person has a good sign-in with the provider of the space, and authorization (`spaces.rs`) says
//! what the person is there. Only it makes a [`Member`], which each handler takes.
//!
//! An action that needs a right takes an [`Allowed`], not a member. Only [`Member::allow`] makes one, so the
//! action cannot run without the check. The guard calls it with the right of the row (`routes.rs`).
//!
//! A read takes a [`Reader`]: only a [`Member`] makes one, so the read of a project cannot forget who asks, and in which space.

pub use aula_cloud_contract::Level;
use aula_cloud_contract::Right;
use aula_cloud_store::people::PersonId;
use aula_cloud_store::spaces::SpaceId;
use aula_inertia::{Reply, failure};
use axum::http::StatusCode;

use crate::answer::Failure;
use crate::server::Server;
use crate::sign_in::{Person, Renewed};
use crate::spaces::{Space, SpaceManager as _};

/// A person in a space, for one request. Only [`Server::enter`] makes it.
pub struct Member {
    pub person: Person,
    pub space: Space,
    pub level: Level,
    /// Private, so that no other file makes a member.
    _checked: (),
}

/// What a sign-in gives in a space.
pub enum Entered {
    Member(Box<Member>),
    /// There is no such sign-in with the provider of the space.
    Ended,
    /// The person signed in, and is not in the space.
    NotMember,
    /// The issuer of the space is down: `Provider::try_again` is the text for the person.
    Unavailable,
}

impl Server {
    /// Who the sign-in `sign_in` is in `space`.
    pub async fn enter(&self, space: Space, sign_in: i64) -> Result<Entered, Failure> {
        let person = match self.authentication.renew(&space.provider, sign_in).await? {
            Renewed::Signed(person) => person,
            Renewed::Ended => return Ok(Entered::Ended),
            Renewed::Unavailable => return Ok(Entered::Unavailable),
        };
        Ok(match self.spaces.level(&space, &person).await? {
            Some(level) => Entered::Member(Box::new(Member { person, space, level, _checked: () })),
            None => Entered::NotMember,
        })
    }
}

/// The proof of a check. Only [`Member::allow`] makes it.
pub struct Allowed {
    pub person: PersonId,
    /// The right is only in this space.
    pub space: SpaceId,
    /// Private, so that no other file makes the proof.
    _checked: (),
}

/// What a person can read in a space. The level is that of this request: a person who is no longer an admin reads no archived
/// project at the next one.
pub struct Reader {
    space: SpaceId,
    archived: bool,
}

impl Reader {
    /// The space.
    pub const fn space(&self) -> &SpaceId {
        &self.space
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
        Reader { space: self.space.id.clone(), archived }
    }

    /// The agent of the person, and the cards in its chat: an admin always reads the archived projects.
    pub fn in_chat(&self) -> Reader {
        Reader { space: self.space.id.clone(), archived: self.level == Level::Admin }
    }

    /// `Err` is the answer 403, with a text for the right.
    pub fn allow(&self, right: Right) -> Result<Allowed, Reply> {
        let refusal = match right {
            Right::ArchiveProject => "Only an admin can archive a project.",
            Right::ChangeVisibility => "Only an admin can change who watches a project.",
            Right::ChangeLevels => "Only an admin can change the level of a person.",
            Right::ShowArchived => "Only an admin can see the archived projects.",
            Right::NarrationUrls => "Only an admin can see the narration URLs.",
        };
        match self.level {
            Level::Admin => {
                let (person, space) = (self.person.id.clone(), self.space.id.clone());
                Ok(Allowed { person, space, _checked: () })
            }
            Level::Write => Err(failure(StatusCode::FORBIDDEN, refusal)),
        }
    }
}

/// The text of the column `level`.
pub const fn column(level: Level) -> &'static str {
    match level {
        Level::Write => "write",
        Level::Admin => "admin",
    }
}
