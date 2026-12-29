//! The id of a person, and the person with an email.

use sqlx::{PgExecutor, Result};
use uuid::Uuid;

use crate::projects::ProjectId;

/// The id of a person: a UUID. It never changes. Each table but `people` names a person by it.
#[derive(Clone, Debug, PartialEq, Eq, sqlx::Type)]
#[sqlx(transparent)]
pub struct PersonId(String);

impl PersonId {
    /// A new id.
    #[expect(clippy::new_without_default, reason = "each one is another id")]
    pub fn new() -> Self {
        Self(Uuid::new_v4().to_string())
    }

    /// The person of a push: what the check of its token gave.
    pub const fn of(id: String) -> Self {
        Self(id)
    }

    /// The id as the database has it.
    pub fn key(&self) -> &str {
        &self.0
    }
}

/// The member of the organization of `project` with `email`: the newest account, when more than one has it.
pub async fn person_with(
    database: impl PgExecutor<'_>,
    project: &ProjectId,
    email: Option<&str>,
) -> Result<Option<PersonId>> {
    sqlx::query_scalar!(
        r#"SELECT people.id AS "id: PersonId"
           FROM projects JOIN members USING (org) JOIN people ON people.id = members.person
           WHERE projects.id = $1 AND email = $2 ORDER BY people.created_at DESC LIMIT 1"#,
        project.key(),
        email,
    )
    .fetch_optional(database)
    .await
}
