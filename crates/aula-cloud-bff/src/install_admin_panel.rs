//! The install admins, and what the Install Admin Panel lists: the organizations, the people, and what the install admins did
//! (`docs/adr/65-the-roles-in-an-organization.md`). Each read takes the proof that the person is an admin.
//!
//! The right opens the panel and nothing else. A [`Person`] does not have it, so no other code can read it.

use aula_cloud_contract::{
    ActivityRow, ActivityText, InstallOrgRow, InstallPersonRow, PageAfter, PageOf, PersonChoice,
};
use aula_cloud_rules::Platform;
use aula_cloud_store::install_activity::{InstallAction, record};
use aula_cloud_store::iso;
use aula_cloud_store::orgs::{OrgAddress, OrgId};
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

/// An install admin, for one request of the Install Admin Panel: the proof of the check. Only [`InstallAdmin::check`]
/// makes it, for the guard of the panel (`routes.rs`).
pub struct InstallAdmin {
    pub person: Person,
    /// Private, so that no other file makes the proof.
    _checked: (),
}

impl InstallAdmin {
    /// `Err` is the answer 403.
    pub fn check(server: &Server, person: Person) -> Result<Self, Reply> {
        if !server.opens_install_admin_panel(&person) {
            let why = "Only an install admin can open the Install Admin Panel.";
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
                     LEFT JOIN members ON members.org = orgs.id AND role = 'owner'
                     LEFT JOIN people owner ON owner.id = members.person
                   WHERE has_words($1, name, address, owner.email)"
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
    /// Whether the config names the person as an install admin. Only the guard of the panel, and the link to it in
    /// the menu of the profile, ask this.
    pub fn opens_install_admin_panel(&self, person: &Person) -> bool {
        self.config.install_admins.contains(&person.email)
    }

    /// The page at `cursor` of the organizations whose name, address or owner has `words`, in the order of the names, or why there
    /// is none.
    pub async fn install_orgs(
        &self,
        by: &InstallAdmin,
        words: &[String],
        cursor: Option<&str>,
    ) -> Result<Result<PageOf<InstallOrgRow>, String>, Failure> {
        let database = &self.store.database;
        let all = orgs!(r#"SELECT count(*) AS "count!""#, "", words).fetch_one(database).await?;
        let page = match page(cursor, ROWS_OF_PAGE, all.count.try_into()?, |_| Vec::<()>::new()) {
            Ok(page) => page,
            Err(why) => return Ok(Err(why)),
        };
        let rows = orgs!(
            r#"SELECT name, address AS "address: OrgAddress", owner.id AS "owner_id?", owner.email AS "owner_email?",
                 (SELECT count(*) FROM members all_members WHERE all_members.org = orgs.id) AS "members!",
                 (SELECT count(*) FROM projects WHERE projects.org = orgs.id AND archived_at IS NULL) AS "projects!",
                 EXISTS (SELECT FROM members mine WHERE mine.org = orgs.id AND mine.person = $2) AS "is_member!""#,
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
            items.push(InstallOrgRow {
                href: row.is_member.then(|| home(&row.address)),
                name: row.name,
                address: row.address.to_string(),
                owner: row
                    .owner_id
                    .zip(row.owner_email)
                    .map(|(id, email)| PersonChoice { id, email }),
                members: row.members.try_into()?,
                projects: row.projects.try_into()?,
            });
        }
        Ok(Ok(page.map(|_| items)))
    }

    /// Each person who can be the owner of an organization, in the order of the emails.
    pub async fn choices_of_owner(&self, _: &InstallAdmin) -> Result<Vec<PersonChoice>, Failure> {
        let people =
            sqlx::query_as!(PersonChoice, "SELECT id, email FROM people ORDER BY email, id");
        Ok(people.fetch_all(&self.store.database).await?)
    }

    /// Makes the person with the id `to` the owner of the organization at `address`, and the old owner an admin. A person who
    /// is not a member joins. `false`: there is no such organization or person, and nothing changes.
    pub async fn set_owner(
        &self,
        by: &InstallAdmin,
        address: &str,
        to: &str,
    ) -> Result<bool, Failure> {
        let mut change = self.store.database.begin().await?;
        // Another change of an install admin waits here. The index `members_owner` refuses a transfer at the same time.
        let found = sqlx::query!(
            r#"SELECT orgs.id AS "id: OrgId", name, email
               FROM orgs JOIN org_addresses ON org_addresses.org = orgs.id JOIN people ON people.id = $2
               WHERE address = $1 FOR UPDATE OF orgs"#,
            address,
            to,
        )
        .fetch_optional(&mut *change)
        .await?;
        let Some(found) = found else { return Ok(false) };
        let (org, admin) = (found.id.key(), by.person.id.key());
        // The old owner first: the organization never has two.
        let was = sqlx::query_scalar!(
            "UPDATE members SET role = 'admin', role_by = $2, role_at = now() FROM people
             WHERE org = $1 AND role = 'owner' AND person <> $3 AND people.id = person RETURNING email",
            org,
            admin,
            to,
        )
        .fetch_optional(&mut *change)
        .await?;
        let new = sqlx::query!(
            "INSERT INTO members (org, person, role, role_by, role_at) VALUES ($1, $3, 'owner', $2, now())
             ON CONFLICT (org, person) DO UPDATE
             SET role = excluded.role, role_by = excluded.role_by, role_at = excluded.role_at
             WHERE members.role <> 'owner'",
            org,
            admin,
            to,
        )
        .execute(&mut *change)
        .await?;
        // Zero: the person is the owner.
        if new.rows_affected() > 0 {
            let action = InstallAction::OwnerChanged { org: found.name, was, became: found.email };
            record(&mut change, &by.person.id, &action).await?;
            change.commit().await?;
        }
        Ok(true)
    }

    /// The page at `cursor` of the people whose email or organizations have `words`, in the order of the emails, or why there
    /// is none.
    pub async fn install_people(
        &self,
        _: &InstallAdmin,
        words: &[String],
        cursor: Option<&str>,
    ) -> Result<Result<PageOf<InstallPersonRow>, String>, Failure> {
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
        let items = rows.into_iter().map(|row| InstallPersonRow {
            id: row.id,
            email: row.email,
            orgs: row.names,
            last_sign_in: row.signed_in_at.map(iso),
        });
        Ok(Ok(page.map(|_| items.collect())))
    }

    /// The page at `cursor` of what the install admins did, newest first, or why there is none.
    pub async fn install_activity(
        &self,
        _: &InstallAdmin,
        cursor: Option<&str>,
    ) -> Result<Result<PageAfter<ActivityRow>, String>, Failure> {
        let after =
            match asked::<i64>(cursor) {
                Ok(Asked::First) => None,
                Ok(Asked::After(row)) => Some(row),
                // The row that is right before that page. `None`: it is the first page.
                Ok(Asked::Before(row)) => sqlx::query_scalar!(
                    "SELECT id FROM install_activity WHERE id > $1 ORDER BY id LIMIT 1 OFFSET $2",
                    row,
                    i64::try_from(ROWS_OF_PAGE)?,
                )
                .fetch_optional(&self.store.database)
                .await?,
                Err(why) => return Ok(Err(why)),
            };
        let rows = sqlx::query!(
            r#"SELECT install_activity.id, at, email, action AS "action: Json<InstallAction>"
               FROM install_activity JOIN people ON people.id = person
               WHERE $1::BIGINT IS NULL OR install_activity.id < $1
               ORDER BY install_activity.id DESC LIMIT $2"#,
            after,
            i64::try_from(ROWS_OF_PAGE + 1)?,
        )
        .fetch_all(&self.store.database)
        .await?;
        let page = page_after(rows, ROWS_OF_PAGE, after.as_ref(), |row| row.id);
        let items = page.items.into_iter().map(|row| ActivityRow {
            person: row.email,
            platform: Platform::Web,
            text: ActivityText { before: text(row.action.0), link: None, after: String::new() },
            times: 1,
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
fn text(action: InstallAction) -> String {
    match action {
        InstallAction::SettingChanged { setting, was, became } => {
            format!("changed the setting \u{201c}{setting}\u{201d} from {was} to {became}")
        }
        InstallAction::OwnerChanged { org, was: Some(was), became } => {
            format!("changed the owner of {org} from {was} to {became}")
        }
        InstallAction::OwnerChanged { org, was: None, became } => {
            format!("made {became} the owner of {org}")
        }
    }
}
