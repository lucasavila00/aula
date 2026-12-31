//! The organizations of the install, and who is in each one: `docs/adr/77-organizations-own-the-projects.md`.
//! `aula_cloud_store::orgs` has the rows.
//!
//! [`Server::memberships`] is the one place that says if a person is a member, and with which role. This file writes who is in an
//! organization, and who owns it. `people.rs` invites, removes, and changes the other roles.

use aula_cloud_contract::{PersonChoice, is_reserved};
use aula_cloud_rules::Role;
use aula_cloud_store::activity::{Action, Actor, record_of_org};
use aula_cloud_store::orgs::{Org, OrgAddress, OrgId, make_org};
use aula_cloud_store::people::PersonId;
use sqlx::{PgConnection, Result};

use crate::answer::Failure;
use crate::projects::no_address;
use crate::roles::{Allowed, Member, RoleColumn, column};
use crate::server::Server;
use crate::sign_in::Person;

/// Makes each other change of the account or the invitations of `email` wait until the end of the transaction. So an invitation
/// and a new account with its email find each other.
pub async fn lock_email(change: &mut PgConnection, email: &str) -> Result<()> {
    sqlx::query!("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", email)
        .execute(change)
        .await?;
    Ok(())
}

/// Makes the person with `email` a member of each organization that invited it, with the role of the invitation. The caller has
/// the lock of the email.
pub async fn join_invited(change: &mut PgConnection, person: &PersonId, email: &str) -> Result<()> {
    sqlx::query!(
        "WITH invited AS (DELETE FROM invitations WHERE email = $2 RETURNING *)
         INSERT INTO members (org, person, role, role_by, role_at)
         SELECT org, $1, role, invited_by, invited_at FROM invited ON CONFLICT DO NOTHING",
        person.key(),
        email,
    )
    .execute(change)
    .await?;
    Ok(())
}

/// Takes the person `person` out of `org`. `false`: they are not a member, or they are the owner. Nothing changes then.
pub async fn end_membership(change: &mut PgConnection, org: &OrgId, person: &str) -> Result<bool> {
    let ended = sqlx::query!(
        "WITH ended AS (
           DELETE FROM members WHERE org = $1 AND person = $2 AND role <> 'owner' RETURNING org, person
         ), kept AS (INSERT INTO left_members (org, person) SELECT org, person FROM ended ON CONFLICT DO NOTHING)
         SELECT person FROM ended",
        org.key(),
        person,
    )
    .fetch_optional(change)
    .await?;
    Ok(ended.is_some())
}

/// The address `text` for an organization, or why it cannot be one: a sentence for a person. The paths of the app and those of the
/// organizations start at the same place, so an address cannot be the first part of a path of the app.
pub fn new_address(text: &str) -> Result<OrgAddress, String> {
    let address = OrgAddress::parse(text).map_err(no_address)?;
    if is_reserved(address.as_str()) {
        return Err(format!("The app uses the address {address} itself. Change it."));
    }
    Ok(address)
}

impl Server {
    /// Puts a person who signs in, in each organization that adds everyone. A member keeps their role. A person who left an
    /// organization, or was removed, comes back only with an invitation.
    pub async fn join_at_sign_in(
        &self,
        change: &mut PgConnection,
        person: &PersonId,
    ) -> Result<()> {
        if !self.store.settings.now().can_auto_join {
            return Ok(());
        }
        sqlx::query!(
            "INSERT INTO members (org, person, role)
             SELECT id, $1, auto_join FROM orgs
             WHERE auto_join IS NOT NULL AND NOT EXISTS (SELECT FROM left_members WHERE org = orgs.id AND person = $1)
             ON CONFLICT DO NOTHING",
            person.key(),
        )
        .execute(change)
        .await?;
        Ok(())
    }

    /// The person in each of their organizations, in the order of the names.
    pub async fn memberships(&self, person: &Person) -> Result<Vec<Member>> {
        let rows = sqlx::query!(
            r#"SELECT orgs.id AS "id: OrgId", address AS "address: OrgAddress", name, role AS "role: RoleColumn"
               FROM members JOIN orgs ON orgs.id = members.org
                 JOIN org_addresses ON org_addresses.org = orgs.id AND main
               WHERE person = $1 ORDER BY name, address"#,
            person.id.key(),
        )
        .fetch_all(&self.store.database)
        .await?;
        Ok(rows
            .into_iter()
            .map(|row| Member {
                person: person.clone(),
                org: Org { id: row.id, address: row.address, name: row.name },
                role: row.role.0,
            })
            .collect())
    }

    /// The person in `org`, or `None` when they are not a member.
    pub async fn member(&self, org: &Org, person: &Person) -> Result<Option<Member>> {
        let memberships = self.memberships(person).await?;
        Ok(memberships.into_iter().find(|member| member.org.id == org.id))
    }

    /// Makes an organization with `person` as its owner. `false` when an organization has `address`, or had it.
    pub async fn create_org(
        &self,
        address: &OrgAddress,
        name: &str,
        person: &PersonId,
    ) -> Result<bool> {
        let mut change = self.store.database.begin().await?;
        let Some(org) = make_org(&mut change, address, name).await? else { return Ok(false) };
        sqlx::query!(
            "INSERT INTO members (org, person, role) VALUES ($1, $2, 'owner')",
            org.key(),
            person.key(),
        )
        .execute(&mut *change)
        .await?;
        change.commit().await?;
        Ok(true)
    }

    /// Gives an organization the name `name` and the main address `address`. Its other addresses stay. `false` when
    /// `address` is of another organization: nothing changes then.
    pub async fn rename_org(
        &self,
        by: &Allowed,
        name: &str,
        address: &OrgAddress,
    ) -> Result<bool, Failure> {
        let org = &by.org.id;
        let mut change = self.store.database.begin().await?;
        // The first write waits for another rename of the organization, and gives the name that it wrote.
        let was = sqlx::query_scalar!(
            r#"UPDATE orgs SET name = $1 WHERE id = $2 RETURNING old.name AS "name!""#,
            name,
            org.key(),
        )
        .fetch_one(&mut *change)
        .await?;
        sqlx::query!(
            "INSERT INTO org_addresses (address, org, main) VALUES ($1, $2, FALSE) ON CONFLICT DO NOTHING",
            address.as_str(),
            org.key(),
        )
        .execute(&mut *change)
        .await?;
        let was_at = sqlx::query_scalar!(
            "UPDATE org_addresses SET main = FALSE WHERE org = $1 AND main RETURNING address",
            org.key(),
        )
        .fetch_one(&mut *change)
        .await?;
        let main = sqlx::query!(
            "UPDATE org_addresses SET main = TRUE WHERE address = $1 AND org = $2",
            address.as_str(),
            org.key(),
        )
        .execute(&mut *change)
        .await?;
        if main.rows_affected() == 0 {
            return Ok(false);
        }
        if was != name {
            let action = Action::OrgRenamed { was, became: name.to_owned() };
            record_of_org(&mut change, by.in_web_app(), org, &action).await?;
        }
        if was_at != address.as_str() {
            let action = Action::OrgAddressChanged {
                name: name.to_owned(),
                was: was_at,
                became: address.to_string(),
            };
            record_of_org(&mut change, by.in_web_app(), org, &action).await?;
        }
        change.commit().await?;
        Ok(true)
    }

    /// The setting **Everyone who signs in joins** of `org`: the role that they get. `None`: it is off.
    pub async fn auto_join_role(&self, org: &OrgId) -> Result<Option<Role>> {
        let role = sqlx::query_scalar!(
            r#"SELECT auto_join AS "role: RoleColumn" FROM orgs WHERE id = $1"#,
            org.key(),
        )
        .fetch_one(&self.store.database)
        .await?;
        Ok(role.map(|column| column.0))
    }

    /// Sets the setting of [`Server::auto_join_role`].
    pub async fn set_auto_join(&self, by: &Allowed, role: Option<Role>) -> Result<()> {
        sqlx::query!(
            "UPDATE orgs SET auto_join = $1 WHERE id = $2",
            role.map(column),
            by.org.id.key(),
        )
        .execute(&self.store.database)
        .await?;
        Ok(())
    }

    /// The members who can become the owner, in the order of their emails.
    pub async fn members_but_owner(&self, org: &OrgId) -> Result<Vec<PersonChoice>> {
        sqlx::query_as!(
            PersonChoice,
            "SELECT id, email FROM members JOIN people ON people.id = person
             WHERE org = $1 AND role <> 'owner' ORDER BY email, id",
            org.key(),
        )
        .fetch_all(&self.store.database)
        .await
    }

    /// Makes the member with the id `to` the owner, and the owner an admin. `false`: `to` is not another member, or `by` is no
    /// longer the owner. Nothing changes then.
    pub async fn transfer_org(&self, by: &Allowed, to: &str) -> Result<bool> {
        let (org, owner) = (by.org.id.key(), by.person.id.key());
        let mut change = self.store.database.begin().await?;
        // The old owner first: the organization never has two. Another transfer waits here, and then finds no owner to change.
        let old = sqlx::query!(
            "UPDATE members SET role = 'admin', role_by = $2, role_at = now()
             WHERE org = $1 AND person = $2 AND person <> $3 AND role = 'owner'",
            org,
            owner,
            to,
        )
        .execute(&mut *change)
        .await?;
        let new = sqlx::query!(
            "UPDATE members SET role = 'owner', role_by = $2, role_at = now() WHERE org = $1 AND person = $3",
            org,
            owner,
            to,
        )
        .execute(&mut *change)
        .await?;
        if old.rows_affected() == 0 || new.rows_affected() == 0 {
            return Ok(false);
        }
        change.commit().await?;
        Ok(true)
    }

    /// Takes `member` out of their organization. `false`: they are the owner.
    pub async fn leave(&self, member: &Member) -> Result<bool, Failure> {
        let (org, person) = (&member.org.id, &member.person.id);
        let mut change = self.store.database.begin().await?;
        if !end_membership(&mut change, org, person.key()).await? {
            return Ok(false);
        }
        record_of_org(&mut change, Actor::web(person), org, &Action::MemberLeft).await?;
        change.commit().await?;
        Ok(true)
    }
}

#[cfg(test)]
pub mod tests;
