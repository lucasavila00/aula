//! The admins of the installation, and what the admin panel lists: the organizations, the people, and what the admins did
//! (`docs/adr/65-the-roles-in-an-organization.md`). Each read takes the proof that the person is an admin.
//!
//! The right opens the panel and nothing else. A [`Person`] does not have it, so no other code can read it.

use aula_cloud_contract::{
    ActivityRow, InstallationOrgRow, InstallationPersonRow, Page, PageAfter, Platform,
};
use aula_cloud_store::installation_activity::InstallationAction;
use aula_cloud_store::iso;
use aula_cloud_store::orgs::OrgAddress;
use aula_inertia::{Reply, failure};
use axum::http::StatusCode;
use sqlx::types::Json;

use crate::answer::Failure;
use crate::pages::view::home;
use crate::paging::{Asked, asked, page, page_after};
use crate::server::Server;
use crate::sign_in::Person;

/// The most rows that a page shows at a time.
const ROWS_OF_PAGE: usize = 10;

/// An admin of the installation, for one request of the admin panel: the proof of the check. Only [`InstallationAdmin::check`]
/// makes it, for the guard of the panel (`routes.rs`).
pub struct InstallationAdmin {
    pub person: Person,
    /// Private, so that no other file makes the proof.
    _checked: (),
}

impl InstallationAdmin {
    /// `Err` is the answer 403.
    pub fn check(server: &Server, person: Person) -> Result<Self, Reply> {
        if !server.opens_panel(&person) {
            let why = "Only an admin of the installation can open this.";
            return Err(failure(StatusCode::FORBIDDEN, why));
        }
        Ok(Self { person, _checked: () })
    }
}

/// A query of the organizations that have the words `$1`.
macro_rules! orgs {
    ($what:literal, $end:literal, $($value:expr),*) => {
        sqlx::query!(
            $what
                + " FROM orgs JOIN org_addresses ON org_addresses.org = orgs.id AND main
                   WHERE has_words($1, name, address)"
                + $end,
            $($value),*
        )
    };
}

/// A query of the people who have the words `$1`. `names` has the names of the organizations of each one.
macro_rules! people {
    ($what:literal, $end:literal, $($value:expr),*) => {
        sqlx::query!(
            $what
                + " FROM people CROSS JOIN LATERAL (SELECT ARRAY(
                     SELECT name FROM members JOIN orgs ON orgs.id = org WHERE person = people.id ORDER BY name, org
                   ) AS names) AS of_person
                   WHERE has_words($1, email, array_to_string(names, ' '))"
                + $end,
            $($value),*
        )
    };
}

impl Server {
    /// Whether the config names the person as an admin of the installation. Only the guard of the panel, and the link to it in
    /// the menu of the profile, ask this.
    pub fn opens_panel(&self, person: &Person) -> bool {
        self.config.installation_admins.contains(&person.email)
    }

    /// The page at `cursor` of the organizations whose name or address has `words`, in the order of the names, or why there
    /// is none.
    pub async fn installation_orgs(
        &self,
        by: &InstallationAdmin,
        words: &[String],
        cursor: Option<&str>,
    ) -> Result<Result<Page<InstallationOrgRow>, String>, Failure> {
        let database = &self.store.database;
        let all = orgs!(r#"SELECT count(*) AS "count!""#, "", words).fetch_one(database).await?;
        let page = match page(cursor, ROWS_OF_PAGE, all.count.try_into()?, |_| Vec::<()>::new()) {
            Ok(page) => page,
            Err(why) => return Ok(Err(why)),
        };
        let rows = orgs!(
            r#"SELECT name, address AS "address: OrgAddress",
                 (SELECT count(*) FROM members WHERE members.org = orgs.id) AS "members!",
                 (SELECT count(*) FROM projects WHERE projects.org = orgs.id AND archived_at IS NULL) AS "projects!",
                 EXISTS (SELECT FROM members WHERE members.org = orgs.id AND person = $2) AS "is_member!""#,
            " ORDER BY name, address LIMIT $3 OFFSET $4",
            words,
            by.person.id.key(),
            i64::try_from(ROWS_OF_PAGE)?,
            i64::try_from(page.start)?
        )
        .fetch_all(database)
        .await?;
        let mut items = Vec::new();
        for row in rows {
            items.push(InstallationOrgRow {
                href: row.is_member.then(|| home(&row.address)),
                name: row.name,
                address: row.address.to_string(),
                members: row.members.try_into()?,
                projects: row.projects.try_into()?,
            });
        }
        Ok(Ok(page.map(|_| items)))
    }

    /// The page at `cursor` of the people whose email or organizations have `words`, in the order of the emails, or why there
    /// is none.
    pub async fn installation_people(
        &self,
        _: &InstallationAdmin,
        words: &[String],
        cursor: Option<&str>,
    ) -> Result<Result<Page<InstallationPersonRow>, String>, Failure> {
        let database = &self.store.database;
        let all = people!(r#"SELECT count(*) AS "count!""#, "", words).fetch_one(database).await?;
        let page = match page(cursor, ROWS_OF_PAGE, all.count.try_into()?, |_| Vec::<()>::new()) {
            Ok(page) => page,
            Err(why) => return Ok(Err(why)),
        };
        let rows = people!(
            r#"SELECT id, email, signed_in_at, names AS "names!""#,
            " ORDER BY email, id LIMIT $2 OFFSET $3",
            words,
            i64::try_from(ROWS_OF_PAGE)?,
            i64::try_from(page.start)?
        )
        .fetch_all(database)
        .await?;
        let items = rows.into_iter().map(|row| InstallationPersonRow {
            id: row.id,
            email: row.email,
            orgs: row.names,
            last_sign_in: row.signed_in_at.map(iso),
        });
        Ok(Ok(page.map(|_| items.collect())))
    }

    /// The page at `cursor` of what the admins of the installation did, newest first, or why there is none.
    pub async fn installation_activity(
        &self,
        _: &InstallationAdmin,
        cursor: Option<&str>,
    ) -> Result<Result<PageAfter<ActivityRow>, String>, Failure> {
        let after = match asked::<i64>(cursor) {
            Ok(Asked::First) => None,
            Ok(Asked::After(row)) => Some(row),
            // The row that is right before that page. `None`: it is the first page.
            Ok(Asked::Before(row)) => sqlx::query_scalar!(
                "SELECT id FROM installation_activity WHERE id > $1 ORDER BY id LIMIT 1 OFFSET $2",
                row,
                i64::try_from(ROWS_OF_PAGE)?,
            )
            .fetch_optional(&self.store.database)
            .await?,
            Err(why) => return Ok(Err(why)),
        };
        let rows = sqlx::query!(
            r#"SELECT installation_activity.id, at, email, action AS "action: Json<InstallationAction>"
               FROM installation_activity JOIN people ON people.id = person
               WHERE $1::BIGINT IS NULL OR installation_activity.id < $1
               ORDER BY installation_activity.id DESC LIMIT $2"#,
            after,
            i64::try_from(ROWS_OF_PAGE + 1)?,
        )
        .fetch_all(&self.store.database)
        .await?;
        let page = page_after(rows, ROWS_OF_PAGE, after.as_ref(), |row| row.id);
        let items = page.items.into_iter().map(|row| ActivityRow {
            person: row.email,
            platform: Platform::Web,
            text: text(row.action.0),
            times: 1,
            href: None,
            time: iso(row.at),
        });
        Ok(Ok(PageAfter {
            items: items.collect(),
            previous_cursor: page.previous_cursor,
            next_cursor: page.next_cursor,
        }))
    }
}

/// What the page shows after the person.
fn text(action: InstallationAction) -> String {
    match action {
        InstallationAction::SettingChanged { setting, was, became } => {
            format!("changed the setting \u{201c}{setting}\u{201d} from {was} to {became}")
        }
    }
}
