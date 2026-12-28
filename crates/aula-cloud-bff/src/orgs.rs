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
use crate::levels::{Allowed, Member, column};
use crate::server::Server;
use crate::settings::{Seed, Settings};
use crate::sign_in::Person;

/// The organizations that the settings file names.
pub struct SetOrgs {
    /// That of `seedOrg`.
    pub seed: Option<OrgId>,
    /// That of `autoJoinOrg`.
    pub auto_join: Option<OrgId>,
}

impl SetOrgs {
    /// Finds the organizations of `settings`. That of `seedOrg` is made when no organization has its address, or had it.
    /// The settings give it its name at each start.
    pub async fn open(store: &Store, settings: &Settings) -> Result<Self, Failure> {
        let seed = match &settings.seed_org {
            None => None,
            Some(Seed { address, name, .. }) => {
                let mut change = store.database.begin().await?;
                if make_org(&mut change, address, name).await?.is_some() {
                    change.commit().await?;
                }
                let org = store.org(address.as_str()).await?;
                if let Some(org) = &org {
                    sqlx::query!("UPDATE orgs SET name = $1 WHERE id = $2", name, org.id.key())
                        .execute(&store.database)
                        .await?;
                }
                org.map(|org| org.id)
            }
        };
        let auto_join = match &settings.auto_join_org {
            None => None,
            Some(address) => {
                let org = store.org(address.as_str()).await?;
                let org = org.ok_or_else(|| {
                    format!("autoJoinOrg of the settings file: there is no organization {address}")
                })?;
                Some(org.id)
            }
        };
        Ok(Self { seed, auto_join })
    }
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
    /// Puts a person who signs in, with `email`, in the organizations of the settings file.
    pub async fn join_set_orgs(
        &self,
        change: &mut PgConnection,
        person: &PersonId,
        email: &str,
    ) -> Result<()> {
        let SetOrgs { seed, auto_join } = &self.orgs;
        if let Some(seed) = seed.as_ref().filter(|seed| self.is_forced_admin(seed, email)) {
            // `level_of` makes this person an admin while the settings file names the email.
            join(change, seed, person, Level::Write).await?;
        }
        if let Some(org) = auto_join {
            join(change, org, person, Level::Write).await?;
        }
        Ok(())
    }

    /// Whether the person with `email` is always an admin of `org`: then nobody can change the level.
    pub fn is_forced_admin(&self, org: &OrgId, email: &str) -> bool {
        self.orgs.seed.as_ref() == Some(org)
            && self.settings.seed_org.as_ref().is_some_and(|seed| seed.admin_email == email)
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
                let in_seed_org = self.orgs.seed.as_ref() == Some(&row.id);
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
