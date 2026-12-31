//! The people of an organization: the tables `members` and `invitations`, and the page that lists them. `orgs.rs` writes a row
//! when a person joins or leaves.

use aula_cloud_contract::{Page, PersonRow};
use aula_cloud_rules::Role;
use aula_cloud_store::activity::{Action, record_of_org};
use aula_cloud_store::people::PersonId;
use aula_cloud_store::projects::done_by;
use aula_inertia::{Reply, failure};
use axum::http::StatusCode;
use sqlx::Result;

use crate::answer::Failure;
use crate::orgs::{end_membership, join_invited, lock_email};
use crate::paging::{cursor_of, page};
use crate::roles::{Allowed, RoleColumn, column};
use crate::server::Server;

/// The most rows that the page shows at a time.
const ROWS_OF_PAGE: usize = 10;
/// The most emails that the dialog of an invitation suggests.
const SUGGESTED: i64 = 8;

/// The answer to a change that only the owner and an install admin can do.
fn of_owner() -> Reply {
    failure(StatusCode::FORBIDDEN, "Only the owner and an install admin can change the owner.")
}

/// The answer when the organization has no such person.
fn no_person() -> Reply {
    failure(StatusCode::NOT_FOUND, "there is no such person")
}

impl Server {
    /// The members of the organization of `by` and the people it invited whose email has `words`, in the order of their emails.
    async fn rows_of_people(&self, by: &Allowed, words: &[String]) -> Result<Vec<PersonRow>> {
        let rows = sqlx::query!(
            r#"SELECT id AS "id?", email AS "email!", role AS "role!: RoleColumn", set_at,
                 (SELECT setters.email FROM people setters WHERE setters.id = set_by) AS set_by
               FROM (
                 SELECT id, email, role, role_by AS set_by, role_at AS set_at
                 FROM members JOIN people ON people.id = person WHERE org = $1
                 UNION ALL SELECT NULL, email, role, invited_by, invited_at FROM invitations WHERE org = $1
               ) all_people
               WHERE has_words($2, email) ORDER BY email, id"#,
            by.org.id.key(),
            words,
        )
        .fetch_all(&self.store.database)
        .await?;
        let rows = rows.into_iter().map(|row| PersonRow {
            removable: row.role.0 != Role::Owner
                && row.id.as_deref().is_some_and(|id| id != by.person.id.key()),
            id: row.id,
            email: row.email,
            role: row.role.0,
            role_set: done_by(row.set_by, row.set_at),
        });
        Ok(rows.collect())
    }

    /// The page at `cursor` of these people, or why there is none.
    pub async fn people(
        &self,
        by: &Allowed,
        words: &[String],
        cursor: Option<&str>,
    ) -> Result<Result<Page<PersonRow>, String>, Failure> {
        let rows = self.rows_of_people(by, words).await?;
        Ok(page(cursor, ROWS_OF_PAGE, rows.len(), |range| {
            rows.into_iter().skip(range.start).take(range.len()).collect()
        }))
    }

    /// The cursor of the page of [`Server::people`] with the first row that `is` finds. `None`: the first page.
    pub async fn page_with(
        &self,
        by: &Allowed,
        words: &[String],
        is: impl Fn(&PersonRow) -> bool,
    ) -> Result<Option<String>> {
        let index = self.rows_of_people(by, words).await?.iter().position(is);
        Ok(index.filter(|index| *index >= ROWS_OF_PAGE).map(|index| cursor_of(index, ROWS_OF_PAGE)))
    }

    /// Gives the person `id` a role. It never gives the role of the owner, or takes it.
    pub async fn set_role(&self, by: &Allowed, id: &str, role: Role) -> Result<(), Reply> {
        let was = sqlx::query_scalar!(
            r#"SELECT role AS "role: RoleColumn" FROM members WHERE org = $1 AND person = $2"#,
            by.org.id.key(),
            id,
        )
        .fetch_optional(&self.store.database)
        .await
        .map_err(Failure::from)?;
        if role == Role::Owner || was.as_ref().is_some_and(|was| was.0 == Role::Owner) {
            return Err(of_owner());
        }
        was.ok_or_else(no_person)?;
        // The person can become the owner after the read.
        sqlx::query!(
            "UPDATE members SET role = $1, role_by = $3, role_at = now()
             WHERE org = $4 AND person = $2 AND role NOT IN ($1, 'owner')",
            column(role),
            id,
            by.person.id.key(),
            by.org.id.key(),
        )
        .execute(&self.store.database)
        .await
        .map_err(Failure::from)?;
        Ok(())
    }

    /// The emails with `words` of the people of the install, and of those that an organization invited, in their order. Those of
    /// the organization of `by` are not there.
    pub async fn known_emails(&self, by: &Allowed, words: &[String]) -> Result<Vec<String>> {
        sqlx::query_scalar!(
            r#"SELECT email AS "email!" FROM (SELECT email FROM people UNION SELECT email FROM invitations) known
               WHERE has_words($2, email) AND email NOT IN (
                 SELECT email FROM members JOIN people ON people.id = person WHERE org = $1
                 UNION ALL SELECT email FROM invitations WHERE org = $1
               ) ORDER BY email LIMIT $3"#,
            by.org.id.key(),
            words,
            SUGGESTED,
        )
        .fetch_all(&self.store.database)
        .await
    }

    /// Invites `email`, which is in lower case, or gives its invitation a new role. When a person has the email, they are a member
    /// at once: the newest account, when more than one has it. `false`: this person is a member, and nothing changes.
    pub async fn invite(&self, by: &Allowed, email: &str, role: Role) -> Result<bool, Failure> {
        let (org, inviter) = (&by.org.id, by.person.id.key());
        let mut change = self.store.database.begin().await?;
        lock_email(&mut change, email).await?;
        let person = sqlx::query!(
            r#"SELECT id AS "id: PersonId", EXISTS (SELECT FROM members WHERE org = $1 AND person = id) AS "is_member!"
               FROM people WHERE email = $2 ORDER BY created_at DESC LIMIT 1"#,
            org.key(),
            email,
        )
        .fetch_optional(&mut *change)
        .await?;
        if person.as_ref().is_some_and(|person| person.is_member) {
            return Ok(false);
        }
        sqlx::query!(
            "INSERT INTO invitations (org, email, role, invited_by, invited_at) VALUES ($1, $2, $3, $4, now())
             ON CONFLICT (org, email) DO UPDATE
             SET role = excluded.role, invited_by = excluded.invited_by, invited_at = excluded.invited_at",
            org.key(),
            email,
            column(role),
            inviter,
        )
        .execute(&mut *change)
        .await?;
        if let Some(person) = person {
            join_invited(&mut change, &person.id, email).await?;
        }
        let action = Action::PersonInvited { email: email.to_owned(), role };
        record_of_org(&mut change, by.in_web_app(), org, &action).await?;
        change.commit().await?;
        Ok(true)
    }

    /// Takes the invitation of `email` back. `false`: there is none.
    pub async fn cancel_invitation(&self, by: &Allowed, email: &str) -> Result<bool, Failure> {
        let org = &by.org.id;
        let mut change = self.store.database.begin().await?;
        let cancelled = sqlx::query!(
            "DELETE FROM invitations WHERE org = $1 AND email = $2",
            org.key(),
            email,
        )
        .execute(&mut *change)
        .await?;
        if cancelled.rows_affected() == 0 {
            return Ok(false);
        }
        let action = Action::InvitationCancelled { email: email.to_owned() };
        record_of_org(&mut change, by.in_web_app(), org, &action).await?;
        change.commit().await?;
        Ok(true)
    }

    /// Takes the person `id` out of the organization. It does not end the owner, and a person leaves with
    /// [`Server::leave`].
    pub async fn remove_member(&self, by: &Allowed, id: &str) -> Result<(), Reply> {
        if id == by.person.id.key() {
            let why = "You cannot remove yourself: leave on the page Settings.";
            return Err(failure(StatusCode::FORBIDDEN, why));
        }
        let member = sqlx::query!(
            r#"SELECT email, role AS "role: RoleColumn" FROM members JOIN people ON people.id = person
               WHERE org = $1 AND person = $2"#,
            by.org.id.key(),
            id,
        )
        .fetch_optional(&self.store.database)
        .await
        .map_err(Failure::from)?;
        let member = member.ok_or_else(no_person)?;
        if !self.end_member(by, id, member.email).await? {
            return Err(if member.role.0 == Role::Owner { of_owner() } else { no_person() });
        }
        Ok(())
    }

    async fn end_member(&self, by: &Allowed, id: &str, email: String) -> Result<bool, Failure> {
        let org = &by.org.id;
        let mut change = self.store.database.begin().await?;
        if !end_membership(&mut change, org, id).await? {
            return Ok(false);
        }
        let action = Action::MemberRemoved { email };
        record_of_org(&mut change, by.in_web_app(), org, &action).await?;
        change.commit().await?;
        Ok(true)
    }

    /// Turns the code mode of a person on or off.
    pub async fn set_code_mode(&self, person: &PersonId, on: bool) -> Result<()> {
        sqlx::query!("UPDATE people SET code_mode = $1 WHERE id = $2", on, person.key())
            .execute(&self.store.database)
            .await?;
        Ok(())
    }
}
