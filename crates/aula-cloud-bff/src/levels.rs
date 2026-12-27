//! What the level of a person lets them do: `docs/adr/65-two-access-levels.md`.
//!
//! An action that needs a right takes an [`Allowed`], not a person. Only [`Person::allow`] makes one, so the
//! action cannot run without the check. The guard calls it with the right of the row (`routes.rs`).
//!
//! A read takes a [`Reader`]: only a [`Person`] makes one, so the read of a project cannot forget who asks.

pub use aula_cloud_contract::Level;
use aula_cloud_contract::Right;
use aula_cloud_store::people::PersonId;
use aula_inertia::{Reply, failure};
use axum::http::StatusCode;

use crate::settings::Settings;
use crate::sign_in::Person;

/// The proof of a check. Only [`Person::allow`] makes it.
pub struct Allowed {
    pub person: PersonId,
    /// Private, so that no other file makes the proof.
    _checked: (),
}

/// What a person can read. The level is that of this request: a person who is no longer an admin reads no archived
/// project at the next one.
#[derive(Clone, Copy)]
pub struct Reader {
    archived: bool,
}

impl Reader {
    /// Whether the person can read an archived project.
    pub const fn reads_archived(self) -> bool {
        self.archived
    }
}

impl Person {
    /// The person in the web app: an admin reads the archived projects while **Show archived projects** is on.
    pub fn in_web_app(&self) -> Reader {
        Reader { archived: self.level == Level::Admin && self.show_archived }
    }

    /// The agent of the person, and the cards in its chat: an admin always reads the archived projects.
    pub fn in_chat(&self) -> Reader {
        Reader { archived: self.level == Level::Admin }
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
            Level::Admin => Ok(Allowed { person: self.id.clone(), _checked: () }),
            Level::Write => Err(failure(StatusCode::FORBIDDEN, refusal)),
        }
    }
}

/// The level of the person with this email. `stored` is the column `level`, which does not count for the forced
/// admin.
pub fn level_of(settings: &Settings, email: &str, stored: &str) -> Level {
    if email == settings.forced_admin || stored == column(Level::Admin) {
        Level::Admin
    } else {
        Level::Write
    }
}

/// The text of the column `level`.
pub const fn column(level: Level) -> &'static str {
    match level {
        Level::Write => "write",
        Level::Admin => "admin",
    }
}
