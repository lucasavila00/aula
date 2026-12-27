//! What the tests know of a space.

use std::sync::Arc;

use aula_cloud_store::spaces::SpaceAddress;

use super::*;
use crate::levels::{Entered, Member};
use crate::server::Server;

/// The forced admin of `acme`.
pub const ANA: &str = "ana@example.com";

/// The space at `address` of the settings of a test, with the client `client` of the issuer `issuer`.
pub fn space(address: &str, issuer: &str, client: &str) -> SpaceSettings {
    SpaceSettings {
        address: SpaceAddress::parse(address).unwrap(),
        name: address.to_uppercase(),
        provider: Arc::new(Provider {
            issuer: issuer.to_owned(),
            client: client.to_owned(),
            secret: "secret".to_owned(),
        }),
        forced_admin: ANA.to_owned(),
    }
}

/// The one space of most tests: `acme`.
pub fn acme(issuer: &str) -> SpaceSettings {
    space("acme", issuer, "aula")
}

impl Server {
    pub async fn space(&self, address: &str) -> Space {
        self.spaces.space(address).await.unwrap().unwrap()
    }

    /// The id of `acme`.
    pub async fn acme(&self) -> SpaceId {
        self.space("acme").await.id
    }

    /// The member of `acme` with a sign-in.
    pub async fn member(&self, sign_in: i64) -> Box<Member> {
        match self.enter(self.space("acme").await, sign_in).await.unwrap() {
            Entered::Member(member) => member,
            _ => panic!("no member"),
        }
    }

    /// Makes the account `name`, a member of the space at `address`, whose name is also the subject at the issuer. A person
    /// who is there stays.
    pub async fn add_person(&self, address: &str, name: &str, email: &str) {
        let space = self.space(address).await;
        let rows = format!(
            "INSERT INTO people (id, email) VALUES ('{name}', '{email}') ON CONFLICT DO NOTHING;
             INSERT INTO identities (issuer, subject, person) VALUES ('{issuer}', '{name}', '{name}') ON CONFLICT DO NOTHING;
             INSERT INTO members (space, person) VALUES ('{space}', '{name}') ON CONFLICT DO NOTHING;",
            issuer = space.provider.issuer,
            space = space.id.key(),
        );
        let rows = sqlx::raw_sql(sqlx::AssertSqlSafe(rows));
        rows.execute(&self.store.database).await.unwrap();
    }

    /// Signs in the person `name` of `add_person` with the provider of `acme`: the sign-in `id`, or a new one. `cookie` is
    /// the value of the cookie. The issuer said yes at a later time than the test: nobody asks it.
    pub async fn add_sign_in(&self, address: &str, name: &str, cookie: Option<&str>) -> i64 {
        let provider = self.space(address).await.provider;
        sqlx::query_scalar(
            "INSERT INTO sign_ins (issuer, client, subject, upstream, confirmed_at, cookie)
             VALUES ($1, $2, $3, '', '2255-01-01', $4) RETURNING id",
        )
        .bind(&provider.issuer)
        .bind(&provider.client)
        .bind(name)
        .bind(cookie.map(crate::session::id_of))
        .fetch_one(&self.store.database)
        .await
        .unwrap()
    }

    /// Signs in the MCP client of the person `name` to the space at `address`, with the access token `token`.
    pub async fn add_agent(&self, address: &str, name: &str, token: &str) -> i64 {
        let sign_in = self.add_sign_in(address, name, None).await;
        let rows = format!(
            r#"INSERT INTO oauth_grants (id, space, client, redirect_uri, scope, code_challenge, code, code_used, code_ends)
                 VALUES ({sign_in}, '{space}', 'chat', '', '', '', '{address} {token}', TRUE, 'epoch');
               INSERT INTO oauth_tokens (id, "grant", expires_at) VALUES ('{id}', {sign_in}, '2255-01-01');"#,
            space = self.space(address).await.id.key(),
            id = crate::session::id_of(token),
        );
        let rows = sqlx::raw_sql(sqlx::AssertSqlSafe(rows));
        rows.execute(&self.store.database).await.unwrap();
        sign_in
    }
}
