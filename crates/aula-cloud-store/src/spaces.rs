//! The spaces: each one has its projects and its people (`docs/adr/77-a-space-names-its-provider.md`).

use aula_cloud_s2s_contract::is_name;
use sqlx::Result;
use uuid::Uuid;

use crate::Store;

/// The id of a space: a UUID. It never changes, and it is in no URL.
#[derive(Clone, Debug, PartialEq, Eq, sqlx::Type)]
#[sqlx(transparent)]
pub struct SpaceId(String);

impl SpaceId {
    /// The id as the database has it.
    pub fn key(&self) -> &str {
        &self.0
    }
}

/// The address of a space: the first part of each of its paths. It has the characters of an address of a project.
#[derive(Clone, Debug, PartialEq, Eq, sqlx::Type)]
#[sqlx(transparent)]
pub struct SpaceAddress(String);

impl SpaceAddress {
    /// The address, or `None` when `text` cannot be one.
    pub fn parse(text: &str) -> Option<Self> {
        (is_name(text) && !text.bytes().any(|byte| byte.is_ascii_uppercase()))
            .then(|| Self(text.to_owned()))
    }

    /// The address as text.
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl std::fmt::Display for SpaceAddress {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

impl Store {
    /// The id of the space at `address`. It adds the row of a new one.
    pub async fn space(&self, address: &SpaceAddress) -> Result<SpaceId> {
        // Two servers can start at the same time.
        sqlx::query!(
            "INSERT INTO spaces (id, address) VALUES ($1, $2) ON CONFLICT (address) DO NOTHING",
            Uuid::new_v4().to_string(),
            address.as_str(),
        )
        .execute(&self.database)
        .await?;
        sqlx::query_scalar!(
            r#"SELECT id AS "id: SpaceId" FROM spaces WHERE address = $1"#,
            address.as_str(),
        )
        .fetch_one(&self.database)
        .await
    }
}
