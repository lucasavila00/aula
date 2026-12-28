//! The organizations: each one has its projects and its people (`docs/adr/77-organizations-own-the-projects.md`).

use aula_cloud_contract::is_reserved;
use serde::Deserialize;
use sqlx::{PgConnection, Result};
use uuid::Uuid;

use crate::Store;
use crate::projects::Address;

/// The id of an organization: a UUID. It never changes, and it is in no URL.
#[derive(Clone, Debug, PartialEq, Eq, sqlx::Type)]
#[sqlx(transparent)]
pub struct OrgId(String);

impl OrgId {
    /// The id as the database has it.
    pub fn key(&self) -> &str {
        &self.0
    }
}

/// An address of an organization: the first part of its paths. It has the characters of an address of a project.
#[derive(Clone, Debug, PartialEq, Eq, Deserialize, sqlx::Type)]
#[serde(try_from = "String")]
#[sqlx(transparent)]
pub struct OrgAddress(String);

impl OrgAddress {
    /// The address, or why `text` cannot be one: a sentence for a person.
    pub fn parse(text: &str) -> Result<Self, String> {
        let address = Address::parse(text)?;
        if is_reserved(address.as_str()) {
            return Err(format!("The app uses the address {address} itself. Change it."));
        }
        Ok(Self(address.to_string()))
    }

    /// The address as text.
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl TryFrom<String> for OrgAddress {
    type Error = String;

    fn try_from(text: String) -> Result<Self, String> {
        Self::parse(&text)
    }
}

impl std::fmt::Display for OrgAddress {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

/// An organization.
#[derive(Clone)]
pub struct Org {
    /// Its id.
    pub id: OrgId,
    /// The main address: the app writes its links with it.
    pub address: OrgAddress,
    /// What people read.
    pub name: String,
}

/// Makes an organization with no person, in the transaction `change`. `None` when an organization has `address`, or had it.
pub async fn make_org(
    change: &mut PgConnection,
    address: &OrgAddress,
    name: &str,
) -> Result<Option<OrgId>> {
    let id = OrgId(Uuid::new_v4().to_string());
    sqlx::query!("INSERT INTO orgs (id, name) VALUES ($1, $2)", id.key(), name)
        .execute(&mut *change)
        .await?;
    // Another organization with this address waits here for the end of the transaction.
    let added = sqlx::query!(
        "INSERT INTO org_addresses (address, org, main) VALUES ($1, $2, TRUE) ON CONFLICT DO NOTHING",
        address.as_str(),
        id.key(),
    )
    .execute(change)
    .await?;
    Ok((added.rows_affected() == 1).then_some(id))
}

impl Store {
    /// The organization that `address` opens. `address` is a text from outside: it can be one that is not the main one.
    pub async fn org(&self, address: &str) -> Result<Option<Org>> {
        sqlx::query_as!(
            Org,
            r#"SELECT orgs.id AS "id: OrgId", main.address AS "address: OrgAddress", name
               FROM org_addresses asked JOIN orgs ON orgs.id = asked.org
                 JOIN org_addresses main ON main.org = orgs.id AND main.main
               WHERE asked.address = $1"#,
            address,
        )
        .fetch_optional(&self.database)
        .await
    }
}
