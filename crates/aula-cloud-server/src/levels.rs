//! What the level of a person lets them do: `docs/adr/65-two-access-levels.md`.
//!
//! An action that needs a right takes an [`Allowed`], not a person. Only [`Person::allow`] makes one, so the
//! action cannot run without the check.

pub use aula_cloud_contract::Level;
use aula_inertia::{Reply, failure};
use axum::http::StatusCode;

use crate::people::PersonId;
use crate::settings::Settings;
use crate::sign_in::Person;

/// What not each person can do.
#[derive(Clone, Copy)]
pub enum Right {
    ArchiveProject,
    ChangeVisibility,
    ChangeLevels,
}

/// The proof of a check. Only [`Person::allow`] makes it.
pub struct Allowed {
    pub person: PersonId,
    /// Private, so that no other file makes the proof.
    _checked: (),
}

impl Person {
    /// `Err` is the answer 403, with a text for the right.
    pub fn allow(&self, right: Right) -> Result<Allowed, Reply> {
        let refusal = match right {
            Right::ArchiveProject => "Only an admin can archive a project.",
            Right::ChangeVisibility => "Only an admin can change who watches a project.",
            Right::ChangeLevels => "Only an admin can change the level of a person.",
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
