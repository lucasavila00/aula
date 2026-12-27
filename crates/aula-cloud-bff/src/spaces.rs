//! Authorization: which spaces the install has, and what an account is in each one
//! (`docs/adr/77-a-space-names-its-provider.md`). It knows no cookie, no token and no request. Only the guard asks it, after
//! a yes of the provider of the space (`levels.rs`).

use std::sync::Arc;

use aula_cloud_store::Store;
use aula_cloud_store::spaces::{SpaceAddress, SpaceId};
use sqlx::PgPool;

use crate::answer::Failure;
use crate::levels::{Level, column};
use crate::settings::SpaceSettings;
use crate::sign_in::{Person, Provider};

/// A space: its projects, its people, and how they sign in.
#[derive(Clone)]
pub struct Space {
    pub id: SpaceId,
    pub address: SpaceAddress,
    /// What people read.
    pub name: String,
    pub provider: Arc<Provider>,
}

/// Where the spaces come from, and who is in each one.
pub trait SpaceManager {
    /// The space at `address`.
    fn space(&self, address: &str) -> impl Future<Output = Result<Option<Space>, Failure>> + Send;

    /// Each space.
    fn spaces(&self) -> impl Future<Output = Result<Vec<Space>, Failure>> + Send;

    /// The level of `person`, who has a good sign-in with the provider of `space`. `None`: the person is not a member.
    fn level(
        &self,
        space: &Space,
        person: &Person,
    ) -> impl Future<Output = Result<Option<Level>, Failure>> + Send;

    /// Whether the person with `email` is always an admin of `space`: then nobody can change the level.
    fn is_forced_admin(&self, space: &SpaceId, email: &str) -> bool;
}

/// The spaces of the settings file. Each person who signs in with the provider of a space is a member of it.
pub struct StaticSpaceManager {
    database: PgPool,
    spaces: Vec<Static>,
}

/// A space, and what only this manager knows of it.
struct Static {
    space: Space,
    /// In lower case.
    forced_admin: String,
}

impl StaticSpaceManager {
    /// The spaces `spaces` of the settings file. A new one gets its row.
    pub async fn open(store: &Store, spaces: &[SpaceSettings]) -> Result<Self, Failure> {
        let mut open = Vec::new();
        for SpaceSettings { address, name, provider, forced_admin } in spaces {
            let (address, name, provider) = (address.clone(), name.clone(), provider.clone());
            let id = store.space(&address).await?;
            let space = Space { id, address, name, provider };
            open.push(Static { space, forced_admin: forced_admin.clone() });
        }
        Ok(Self { database: store.database.clone(), spaces: open })
    }
}

impl SpaceManager for StaticSpaceManager {
    async fn space(&self, address: &str) -> Result<Option<Space>, Failure> {
        let mut spaces = self.spaces.iter().map(|known| &known.space);
        Ok(spaces.find(|space| space.address.as_str() == address).cloned())
    }

    async fn spaces(&self) -> Result<Vec<Space>, Failure> {
        Ok(self.spaces.iter().map(|known| known.space.clone()).collect())
    }

    async fn level(&self, space: &Space, person: &Person) -> Result<Option<Level>, Failure> {
        // The first request in the space makes the row. The second read has the row of another request too.
        let of_row = async || {
            sqlx::query_scalar!(
                "SELECT level FROM members WHERE space = $1 AND person = $2",
                space.id.key(),
                person.id.key(),
            )
            .fetch_optional(&self.database)
            .await
        };
        let mut level = of_row().await?;
        if level.is_none() {
            sqlx::query!(
                "INSERT INTO members (space, person) VALUES ($1, $2) ON CONFLICT DO NOTHING",
                space.id.key(),
                person.id.key(),
            )
            .execute(&self.database)
            .await?;
            level = of_row().await?;
        }
        let is_admin = self.is_forced_admin(&space.id, &person.email)
            || level.as_deref() == Some(column(Level::Admin));
        Ok(Some(if is_admin { Level::Admin } else { Level::Write }))
    }

    fn is_forced_admin(&self, space: &SpaceId, email: &str) -> bool {
        self.spaces.iter().any(|known| known.space.id == *space && known.forced_admin == email)
    }
}

#[cfg(test)]
pub mod tests;
