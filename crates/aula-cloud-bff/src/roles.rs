//! What the role of a member lets them do in their organization: `docs/adr/65-the-roles-in-an-organization.md`. `Right::role` of
//! `aula_cloud_rules` says which role has a right, and `orgs.rs` who is a member.
//!
//! An [`Allowed`] is the proof of a right, and only [`Member::allow`] makes one. The guard calls it with the right of the row
//! (`routes.rs`), so the handler of an action that a reader cannot do starts after the check. Each MCP tool and the push of git
//! call it with their own right. Some functions below them take only who did the action, for the activity: they trust their
//! caller. The tests ask for each route and each tool with each role.
//!
//! A read takes a [`Reader`]: only a [`Member`] makes one, so the read of a project cannot forget who asks, and in which organization.

use aula_cloud_contract::Refusal;
use aula_cloud_rules::{Right, Role};
use aula_cloud_store::activity::Actor;
use aula_cloud_store::orgs::{Org, OrgId};
use serde::Deserialize as _;
use serde::de::value::{self, StrDeserializer};
use sqlx::error::BoxDynError;
use sqlx::postgres::{PgTypeInfo, PgValueRef};
use sqlx::{Decode, Postgres, Type};

use crate::sign_in::Person;

/// A person in an organization, for one request. Only `Server::memberships` makes it.
pub struct Member {
    pub person: Person,
    pub org: Org,
    pub role: Role,
}

/// The proof of a check. Only [`Member::allow`] makes it.
pub struct Allowed {
    pub person: Person,
    /// The right is only in this organization.
    pub org: Org,
    /// Private, so that no other file makes the proof.
    _checked: (),
}

impl Allowed {
    /// The person in the web app, for the activity.
    pub fn in_web_app(&self) -> Actor<'_> {
        Actor::web(&self.person.id)
    }

    /// The agent of the person, for the activity.
    pub fn through_agent(&self) -> Actor<'_> {
        Actor::agent(&self.person.id)
    }
}

/// What a person can read in an organization. The role is that of this request: a person who is no longer an organization admin reads no
/// archived project at the next one.
pub struct Reader {
    org: OrgId,
    archived: bool,
}

impl Reader {
    /// The organization.
    pub const fn org(&self) -> &OrgId {
        &self.org
    }

    /// Whether the person can read an archived project.
    pub const fn reads_archived(&self) -> bool {
        self.archived
    }
}

impl Member {
    /// What the person reads, in the web app and through an agent.
    pub fn reader(&self) -> Reader {
        Reader { org: self.org.id.clone(), archived: self.role.has(Right::ReadArchived) }
    }

    /// The proof that the person has the right, or why not.
    pub fn allow(&self, right: Right) -> Result<Allowed, Refusal> {
        if !self.role.has(right) {
            return Err(right.into());
        }
        Ok(Allowed { person: self.person.clone(), org: self.org.clone(), _checked: () })
    }
}

/// The text of the column `role`.
pub const fn column(role: Role) -> &'static str {
    match role {
        Role::Reader => "reader",
        Role::Writer => "writer",
        Role::Admin => "admin",
        Role::Owner => "owner",
    }
}

/// The column `role` of `members`, and `auto_join` of `orgs`: the text of a [`Role`].
#[derive(Debug)]
pub struct RoleColumn(pub Role);

impl Type<Postgres> for RoleColumn {
    fn type_info() -> PgTypeInfo {
        <str as Type<Postgres>>::type_info()
    }
}

impl<'r> Decode<'r, Postgres> for RoleColumn {
    fn decode(value: PgValueRef<'r>) -> Result<Self, BoxDynError> {
        let text = <&str as Decode<Postgres>>::decode(value)?;
        Ok(Self(Role::deserialize::<StrDeserializer<value::Error>>(StrDeserializer::new(text))?))
    }
}
