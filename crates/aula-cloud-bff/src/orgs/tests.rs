//! What the tests know of an organization.

use std::sync::Arc;

use aula_cloud_store::settings::Settings;

use super::*;
use crate::session::id_of;
use crate::sign_in::Renewed;

/// The admin of `seed`.
pub const ANA: &str = "ana@example.com";

pub fn address(text: &str) -> OrgAddress {
    OrgAddress::parse(text).unwrap()
}

/// The admin of the installation.
pub const MARIA: &str = "maria@example.com";
/// Another admin of the installation, who is in no organization of the tests.
pub const CARL: &str = "carl@example.com";

/// The organization of most tests, `acme`.
pub fn seed() -> Seed {
    Seed { address: address("acme"), name: "ACME".to_owned(), org_admin_email: ANA.to_owned() }
}

impl Server {
    /// Changes the settings in the database and in the memory of this server.
    pub async fn sets(&self, change: impl FnOnce(&mut Settings)) {
        let mut settings = (*self.store.settings.now()).clone();
        change(&mut settings);
        let mut database = self.store.database.acquire().await.unwrap();
        settings.write(&mut database).await.unwrap();
        self.store.settings.set(settings);
    }

    /// Gives a new install the settings of a test: each person joins the organization of `seedOrg`.
    pub async fn starts_with(&self, change: impl FnOnce(&mut Settings)) {
        self.sets(|settings| {
            settings.auto_join_org = Some(self.seed_org.clone());
            change(settings);
        })
        .await;
    }

    pub async fn org(&self, address: &str) -> Org {
        self.store.org(address).await.unwrap().unwrap()
    }

    /// The id of `acme`.
    pub async fn acme(&self) -> OrgId {
        self.org("acme").await.id
    }

    /// The person of a sign-in.
    pub async fn person_of(self: &Arc<Self>, sign_in: i64) -> Person {
        match self.renew(sign_in).await.unwrap() {
            Renewed::Signed(person) => person,
            Renewed::Ended | Renewed::Unavailable => panic!("no sign-in"),
        }
    }

    /// The member of `acme` with a sign-in.
    pub async fn member_of(self: &Arc<Self>, sign_in: i64) -> Member {
        let person = self.person_of(sign_in).await;
        self.member(&self.org("acme").await, &person).await.unwrap().unwrap()
    }

    /// Makes the account `name`, whose name is also the subject at the issuer. As at a sign-in, the person joins the
    /// organizations of the settings. A person who is there stays.
    pub async fn add_person(&self, name: &str, email: &str) {
        let issuer = &self.config.oidc_issuer_url;
        let rows = format!(
            "INSERT INTO people (id, email) VALUES ('{name}', '{email}') ON CONFLICT DO NOTHING;
             INSERT INTO identities (issuer, subject, person) VALUES ('{issuer}', '{name}', '{name}') ON CONFLICT DO NOTHING;"
        );
        let mut database = self.store.database.acquire().await.unwrap();
        let rows = sqlx::raw_sql(sqlx::AssertSqlSafe(rows));
        rows.execute(&mut *database).await.unwrap();
        self.join_set_orgs(&mut database, &PersonId::of(name.to_owned()), email).await.unwrap();
    }

    /// Signs in the person `name` of `add_person`. `cookie` is the value of the cookie. The issuer said yes at a later time
    /// than the test: nobody asks it.
    pub async fn add_sign_in(&self, name: &str, cookie: Option<&str>) -> i64 {
        sqlx::query_scalar(
            "INSERT INTO sign_ins (issuer, subject, upstream, confirmed_at, cookie)
             VALUES ($1, $2, '', '2255-01-01', $3) RETURNING id",
        )
        .bind(&self.config.oidc_issuer_url)
        .bind(name)
        .bind(cookie.map(id_of))
        .fetch_one(&self.store.database)
        .await
        .unwrap()
    }

    /// Signs in the MCP client of the person `name`, with the access token `token`.
    pub async fn add_agent(&self, name: &str, token: &str) -> i64 {
        let sign_in = self.add_sign_in(name, None).await;
        let rows = format!(
            r#"INSERT INTO oauth_grants (id, client, redirect_uri, scope, code_challenge, code, code_used, code_ends)
                 VALUES ({sign_in}, 'chat', '', '', '', '{token}', TRUE, 'epoch');
               INSERT INTO oauth_tokens (id, "grant", expires_at) VALUES ('{id}', {sign_in}, '2255-01-01');"#,
            id = id_of(token),
        );
        let rows = sqlx::raw_sql(sqlx::AssertSqlSafe(rows));
        rows.execute(&self.store.database).await.unwrap();
        sign_in
    }
}
