//! What the tests know of an organization.

use std::sync::Arc;

use aula_cloud_rules::Right;
use aula_cloud_store::settings::Settings;

use super::*;
use crate::session::id_of;
use crate::sign_in::Renewed;

pub fn address(text: &str) -> OrgAddress {
    OrgAddress::parse(text).unwrap()
}

/// The install admin.
pub const MARIA: &str = "maria@example.com";
/// Another install admin, who is in no organization of the tests.
pub const CARL: &str = "carl@example.com";

impl Server {
    /// Changes the settings in the database and in the memory of this server.
    pub async fn sets(&self, change: impl FnOnce(&mut Settings)) {
        let mut settings = (*self.store.settings.now()).clone();
        change(&mut settings);
        let mut database = self.store.database.acquire().await.unwrap();
        settings.write(&mut database).await.unwrap();
        self.store.settings.set(settings);
    }

    /// Makes `acme`, the organization of most tests. Ana owns it, with the email `ana`. Each other person joins it as a writer.
    pub async fn add_acme(&self, ana: &str) {
        self.sets(|settings| settings.can_auto_join = true).await;
        self.add_person("ana", ana).await;
        let owner = PersonId::of("ana".to_owned());
        assert!(self.create_org(&address("acme"), "ACME", &owner).await.unwrap());
        sqlx::raw_sql("UPDATE orgs SET auto_join = 'writer'")
            .execute(&self.store.database)
            .await
            .unwrap();
    }

    /// Gives the person `name` a role in `acme`. When it is that of the owner, the old one becomes an admin.
    pub async fn gives(&self, name: &str, role: Role) {
        if role == Role::Owner {
            sqlx::raw_sql("UPDATE members SET role = 'admin' WHERE role = 'owner'")
                .execute(&self.store.database)
                .await
                .unwrap();
        }
        sqlx::query("UPDATE members SET role = $1 WHERE person = $2 AND org = $3")
            .bind(column(role))
            .bind(name)
            .bind(self.acme().await.key())
            .execute(&self.store.database)
            .await
            .unwrap();
    }

    /// The proof that the person of a sign-in has `right` in `acme`.
    pub async fn allowed(self: &Arc<Self>, sign_in: i64, right: Right) -> Allowed {
        self.member_of(sign_in).await.allow(right).unwrap()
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
    /// organizations that add everyone. A person who is there stays.
    pub async fn add_person(&self, name: &str, email: &str) {
        let issuer = &self.config.oidc_issuer_url;
        let rows = format!(
            "INSERT INTO people (id, email) VALUES ('{name}', '{email}') ON CONFLICT DO NOTHING;
             INSERT INTO person_settings (person, language) VALUES ('{name}', 'en') ON CONFLICT DO NOTHING;
             INSERT INTO identities (issuer, subject, person) VALUES ('{issuer}', '{name}', '{name}') ON CONFLICT DO NOTHING;"
        );
        let mut database = self.store.database.acquire().await.unwrap();
        let rows = sqlx::raw_sql(sqlx::AssertSqlSafe(rows));
        rows.execute(&mut *database).await.unwrap();
        self.join_at_sign_in(&mut database, &PersonId::of(name.to_owned())).await.unwrap();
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
