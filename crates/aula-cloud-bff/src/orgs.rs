//! The organizations of the install, and who is in each one: `docs/adr/77-organizations-own-the-projects.md`.
//! `aula_cloud_store::orgs` has the rows.
//!
//! [`Server::memberships`] is the one place that says if a person is a member, and [`Server::level_of`] with which level.
//! [`join`] is the one place that writes who is in an organization. `people.rs` changes the level of a member.

use aula_cloud_contract::Level;
use aula_cloud_store::Store;
use aula_cloud_store::orgs::{Org, OrgAddress, OrgId, make_org};
use aula_cloud_store::people::PersonId;
use sqlx::{PgConnection, Result};

use crate::answer::Failure;
use crate::config::Seed;
use crate::levels::{Allowed, Member, column};
use crate::server::Server;
use crate::sign_in::Person;

/// The organization of `seedOrg`. It is made when no organization has its address, or had it. The config gives it its name
/// at each start.
pub async fn seed_org(store: &Store, Seed { address, name, .. }: &Seed) -> Result<OrgId, Failure> {
    let mut change = store.database.begin().await?;
    if make_org(&mut change, address, name).await?.is_some() {
        change.commit().await?;
    }
    let org = store.org(address.as_str()).await?;
    let org = org.ok_or("the database does not have the organization of seedOrg")?;
    sqlx::query!("UPDATE orgs SET name = $1 WHERE id = $2", name, org.id.key())
        .execute(&store.database)
        .await?;
    Ok(org.id)
}

/// Puts a person in an organization with this level. A person who is there already keeps theirs.
async fn join(
    change: &mut PgConnection,
    org: &OrgId,
    person: &PersonId,
    level: Level,
) -> Result<()> {
    sqlx::query!(
        "INSERT INTO members (org, person, level) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING",
        org.key(),
        person.key(),
        column(level),
    )
    .execute(change)
    .await?;
    Ok(())
}

impl Server {
    /// Puts a person who signs in, with `email`, in the organizations of the settings.
    pub async fn join_set_orgs(
        &self,
        change: &mut PgConnection,
        person: &PersonId,
        email: &str,
    ) -> Result<()> {
        if self.is_forced_admin(&self.seed_org, email) {
            // `level_of` makes this person an admin while the config names the email.
            join(change, &self.seed_org, person, Level::Write).await?;
        }
        if let Some(org) = &self.store.settings.now().auto_join_org {
            join(change, org, person, Level::Write).await?;
        }
        Ok(())
    }

    /// Whether the person with `email` is always an admin of `org`: then nobody can change the level.
    pub fn is_forced_admin(&self, org: &OrgId, email: &str) -> bool {
        self.seed_org == *org && self.config.seed_org.org_admin_email == email
    }

    /// Whether the person with `email` is always an admin of the installation: then nobody can remove them.
    pub fn is_forced_installation_admin(&self, email: &str) -> bool {
        self.config.seed_org.installation_admin_email == email
    }

    /// The level of the member with `email` in `org`. `kept` is the column `level` of the member.
    pub fn level_of(&self, org: &OrgId, email: &str, kept: &str) -> Level {
        let is_admin = self.is_forced_admin(org, email) || kept == column(Level::Admin);
        if is_admin { Level::Admin } else { Level::Write }
    }

    /// The person in each of their organizations, in the order of the names.
    pub async fn memberships(&self, person: &Person) -> Result<Vec<Member>> {
        let rows = sqlx::query!(
            r#"SELECT orgs.id AS "id: OrgId", address AS "address: OrgAddress", name, level
               FROM members JOIN orgs ON orgs.id = members.org
                 JOIN org_addresses ON org_addresses.org = orgs.id AND main
               WHERE person = $1 ORDER BY name, address"#,
            person.id.key(),
        )
        .fetch_all(&self.store.database)
        .await?;
        Ok(rows
            .into_iter()
            .map(|row| {
                let level = self.level_of(&row.id, &person.email, &row.level);
                let in_seed_org = self.seed_org == row.id;
                let org = Org { id: row.id, address: row.address, name: row.name };
                Member { person: person.clone(), org, level, in_seed_org }
            })
            .collect())
    }

    /// The person in `org`, or `None` when they are not a member.
    pub async fn member(&self, org: &Org, person: &Person) -> Result<Option<Member>> {
        let memberships = self.memberships(person).await?;
        Ok(memberships.into_iter().find(|member| member.org.id == org.id))
    }

    /// Each organization of the install, in the order of the names.
    pub async fn all_orgs(&self) -> Result<Vec<Org>> {
        sqlx::query_as!(
            Org,
            r#"SELECT orgs.id AS "id: OrgId", address AS "address: OrgAddress", name
               FROM orgs JOIN org_addresses ON org_addresses.org = orgs.id AND main ORDER BY name, address"#,
        )
        .fetch_all(&self.store.database)
        .await
    }

    /// Makes an organization with `person` as its admin. `false` when an organization has `address`, or had it.
    pub async fn create_org(
        &self,
        address: &OrgAddress,
        name: &str,
        person: &PersonId,
    ) -> Result<bool> {
        let mut change = self.store.database.begin().await?;
        let Some(org) = make_org(&mut change, address, name).await? else { return Ok(false) };
        join(&mut change, &org, person, Level::Admin).await?;
        change.commit().await?;
        Ok(true)
    }

    /// Gives an organization the name `name` and the main address `address`. Its other addresses stay. `false` when
    /// `address` is of another organization: nothing changes then.
    pub async fn rename_org(
        &self,
        Allowed { org, .. }: &Allowed,
        name: &str,
        address: &OrgAddress,
    ) -> Result<bool> {
        let mut change = self.store.database.begin().await?;
        // The first write waits for another rename of the organization.
        sqlx::query!("UPDATE orgs SET name = $1 WHERE id = $2", name, org.id.key())
            .execute(&mut *change)
            .await?;
        sqlx::query!(
            "INSERT INTO org_addresses (address, org, main) VALUES ($1, $2, FALSE) ON CONFLICT DO NOTHING",
            address.as_str(),
            org.id.key(),
        )
        .execute(&mut *change)
        .await?;
        sqlx::query!("UPDATE org_addresses SET main = FALSE WHERE org = $1 AND main", org.id.key())
            .execute(&mut *change)
            .await?;
        let main = sqlx::query!(
            "UPDATE org_addresses SET main = TRUE WHERE address = $1 AND org = $2",
            address.as_str(),
            org.id.key(),
        )
        .execute(&mut *change)
        .await?;
        if main.rows_affected() == 0 {
            return Ok(false);
        }
        change.commit().await?;
        Ok(true)
    }
}

#[cfg(test)]
pub mod tests;
