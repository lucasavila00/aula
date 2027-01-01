//! A database and a bucket that do not open, or not yet.

use std::pin::pin;
use std::time::Duration;

use crate::bucket::{Bucket, BucketKey, BucketPlace};
use crate::config::Secrets;
use crate::database::open;
use crate::settings::Settings;
use crate::shared_config::SharedConfig;
use crate::start::Refused;
use crate::stored::SITES;
use crate::{Failure, LONGEST, Store, open_database};
use aula_cloud_rules::sites::ChangeCounts;
use aula_cloud_rules::{Action, AgentSetup, InstallAction};
use serde_json::{Value, json};
use sqlx::types::Json;
use sqlx::{AssertSqlSafe, Connection as _, PgConnection};
use tokio::time::{sleep, timeout};
use url::Url;

use crate::test_support::bucket::{TestBucket, key, place};
use crate::test_support::database::{Databases, password, postgres};

#[tokio::test]
async fn a_database_with_the_tables_of_another_version_says_to_write_new_names() {
    let databases = Databases::new().await;
    let (url, password) = (databases.url("054"), password());
    open(&url, &password).await.unwrap().close().await;
    // The same text.
    let database = open(&url, &password).await.unwrap();
    // Another text of the file.
    sqlx::raw_sql(r"UPDATE _sqlx_migrations SET checksum = '\x00'")
        .execute(&database)
        .await
        .unwrap();
    database.close().await;
    let error = wrong(open(&url, &password).await);
    assert!(error.contains("write a new name of a database in `databaseUrl`"), "{error}");
}

/// The rows of a database that only the first file made: three drafts, of which one is published and one is closed. The
/// open one has two pushes and a comment, and the head of the closed one has no build.
const OLD_ROWS: &str = "
    INSERT INTO people (id, email) VALUES ('ana', 'ana@example.com');
    INSERT INTO orgs (id, name) VALUES ('acme', 'Acme');
    INSERT INTO projects (id, org, name) VALUES ('p', 'acme', 'Finance');
    INSERT INTO drafts (project, branch, name, head, pushed_by, pushed_at, closed_at) VALUES
      ('p', 'published', 'Bonds', 'b1', 'ana', '2026-12-01', NULL),
      ('p', 'open', 'Loans', 'o2', 'ana', '2026-12-03', NULL),
      ('p', 'closed', 'Shares', 'c1', NULL, '2026-12-04', '2026-12-05');
    INSERT INTO versions (project, number, commit, draft, source, title, published_by, published_at, summary)
      VALUES ('p', 1, 'm1', 'published', 'b1', 'Bonds', 'ana', '2026-12-02', '1 video: 1 new.');
    INSERT INTO tasks (project, kind, key) VALUES ('p', 'build', 'b1'), ('p', 'build', 'o1'), ('p', 'build', 'o2');
    INSERT INTO builds (task, branch, commit, subject, site) VALUES
      (1, 'published', 'b1', 'Add bonds', 'site'), (2, 'open', 'o1', 'Add loans', 'site'), (3, 'open', 'o2', 'Fix loans', NULL);
    INSERT INTO runs (task, asked_by, platform, state, created_at, ended_at) VALUES
      (1, 'ana', 'mcp', 'passed', '2026-12-01', '2026-12-01'), (2, 'ana', 'mcp', 'failed', '2026-12-02', '2026-12-02'),
      (2, 'ana', 'web', 'passed', '2026-12-04', '2026-12-04'), (3, 'ana', 'mcp', 'failed', '2026-12-03', '2026-12-03');
    INSERT INTO draft_threads (id, project, branch, open) VALUES ('t', 'p', 'open', TRUE);
    INSERT INTO draft_messages (thread, person, platform, at, text, commit, did)
      VALUES ('t', 'ana', 'web', '2026-12-02', 'Slower.', 'o1', 'open');
";

#[tokio::test]
async fn a_database_of_the_first_file_keeps_its_rows() {
    let databases = Databases::new().await;
    let (url, password) = (databases.url("055"), password());
    let mut old = empty_database(&url).await;
    sqlx::migrate!().run_to(1, &mut old).await.unwrap();
    sqlx::raw_sql(OLD_ROWS).execute(&mut old).await.unwrap();
    let rows = "SELECT concat_ws(' ', (SELECT count(*) FROM people), (SELECT count(*) FROM projects),
        (SELECT count(*) FROM drafts), (SELECT count(*) FROM versions), (SELECT count(*) FROM builds),
        (SELECT count(*) FROM runs))";
    let before: String = sqlx::query_scalar(rows).fetch_one(&mut old).await.unwrap();
    assert_eq!(before, "1 1 3 1 3 4");
    old.close().await.unwrap();

    let database = open(&url, &password).await.unwrap();
    let after: String = sqlx::query_scalar(rows).fetch_one(&database).await.unwrap();
    assert_eq!(after, before);
    let revisions = "SELECT concat_ws(' ', branch, number, commit, pushed_by, to_char(pushed_at, 'DD'), subject)
        FROM revisions ORDER BY branch, number";
    let revisions: Vec<String> = sqlx::query_scalar(revisions).fetch_all(&database).await.unwrap();
    assert_eq!(
        revisions,
        [
            "closed 1 c1 04 Shares",
            "open 1 o1 ana 02 Add loans",
            "open 2 o2 ana 03 Fix loans",
            "published 1 b1 ana 01 Add bonds"
        ]
    );
    // Each build has a draft after the file `0016_drafts_share_a_build.sql` too.
    let names = r#"SELECT concat_ws(' ', "commit", branch) FROM build_names JOIN builds ON task = build ORDER BY "commit""#;
    let names: Vec<String> = sqlx::query_scalar(names).fetch_all(&database).await.unwrap();
    assert_eq!(names, ["b1 published", "o1 open", "o2 open"]);
}

/// Comments of the form before the file `0011_comments.sql`: one with an answer and a push after it, one that is closed and open
/// again, and one that its agent took back.
const OLD_COMMENTS: &str = "
    INSERT INTO people (id, email) VALUES ('ana', 'ana@example.com');
    INSERT INTO orgs (id, name) VALUES ('acme', 'Acme');
    INSERT INTO projects (id, org, name) VALUES ('p', 'acme', 'Finance');
    INSERT INTO drafts (project, branch, name) VALUES ('p', 'loans', 'Loans');
    INSERT INTO revisions (project, branch, number, commit, subject, pushed_at) VALUES
      ('p', 'loans', 1, 'o1', 'Add loans', '2026-12-01'), ('p', 'loans', 2, 'o2', 'Fix loans', '2026-12-03');
    INSERT INTO draft_threads (id, project, branch, open, archived_at) VALUES
      ('answered', 'p', 'loans', TRUE, NULL), ('closed', 'p', 'loans', FALSE, NULL),
      ('taken back', 'p', 'loans', TRUE, '2026-12-05');
    INSERT INTO draft_messages (thread, person, platform, at, text, commit, did) VALUES
      ('answered', 'ana', 'web', '2026-12-02', E'Video \"Loans\", chapter \"One\": \"Hello.\"\nSlower.', 'o1', 'open'),
      ('closed', 'ana', 'web', '2026-12-02', 'Louder.', 'o1', 'open'),
      ('taken back', 'ana', 'mcp', '2026-12-04', 'Hello.', 'o2', 'open'),
      ('answered', 'ana', 'mcp', '2026-12-04', 'How slow?', 'o2', NULL),
      ('closed', 'ana', 'mcp', '2026-12-04', 'Done.', 'o2', 'close'),
      ('closed', 'ana', 'web', '2026-12-04', 'Not yet.', 'o2', 'open'),
      ('closed', 'ana', 'web', '2026-12-04', 'Yes.', 'o2', 'close');
    INSERT INTO activity (org, at, person, platform, action)
      SELECT 'acme', '2026-12-04', 'ana', 'web', jsonb_build_object('kind', kind, 'project', 'p',
        'projectName', 'Finance', 'branch', 'loans', 'draftName', 'Fix the thread', 'thread', 'closed')
      FROM (VALUES ('threadStarted'), ('threadClosed'), ('threadReopened'), ('threadArchived')) AS new (kind);
    INSERT INTO activity (org, at, person, platform, action) VALUES ('acme', '2026-12-04', 'ana', 'web',
      '{\"kind\":\"draftPushed\",\"project\":\"p\",\"projectName\":\"Finance\",\"branch\":\"loans\",\"draftName\":\"Loans\"}');
";

#[tokio::test]
async fn each_old_comment_keeps_its_texts_and_gets_its_revision() {
    let databases = Databases::new().await;
    let url = databases.url("057");
    let mut old = empty_database(&url).await;
    sqlx::migrate!().run_to(10, &mut old).await.unwrap();
    sqlx::raw_sql(OLD_COMMENTS).execute(&mut old).await.unwrap();
    let messages = async |database: &mut PgConnection, query: &'static str| -> Vec<String> {
        sqlx::query_scalar(query).fetch_all(database).await.unwrap()
    };
    let before = "SELECT ROW (id, thread, person, platform, at, text, commit, did)::TEXT FROM draft_messages ORDER BY id";
    let before = messages(&mut old, before).await;
    assert_eq!(before.len(), 7);
    old.close().await.unwrap();

    let database = open(&url, &password()).await.unwrap();
    let mut now = database.acquire().await.unwrap();
    let after = "SELECT ROW (id, comment, person, platform, at, text, commit, did)::TEXT FROM draft_comment_messages ORDER BY id";
    assert_eq!(messages(&mut now, after).await, before);
    let comments = "SELECT concat_ws(' ', id, open, commit, archived_at IS NOT NULL,
        num_nulls(link_id, chapter, number, paragraph)) FROM draft_comments ORDER BY id";
    assert_eq!(
        messages(&mut now, comments).await,
        ["answered t o1 f 4", "closed f o1 f 4", "taken back t o2 t 4"]
    );
    // No table, index, sequence or constraint has an old name.
    let names = "SELECT name FROM (SELECT relname::TEXT AS name FROM pg_class UNION ALL SELECT conname::TEXT FROM pg_constraint)
        WHERE name LIKE '%thread%' OR name LIKE '%draft_messages%'";
    assert_eq!(messages(&mut now, names).await, Vec::<String>::new());
    // The server reads each action.
    let actions: Vec<Json<Action>> = sqlx::query_scalar("SELECT action FROM activity ORDER BY id")
        .fetch_all(&mut *now)
        .await
        .unwrap();
    let on = |action: &Action| match action {
        Action::CommentStarted(on)
        | Action::CommentClosed(on)
        | Action::CommentReopened(on)
        | Action::CommentArchived(on) => format!("{} {}", on.draft.draft_name, on.comment),
        _ => "another".to_owned(),
    };
    let on: Vec<_> = actions.iter().map(|action| on(&action.0)).collect();
    let comment = "Fix the thread closed";
    assert_eq!(on, [comment, comment, comment, comment, "another"]);
}

/// Versions with what each one changed as a text.
const OLD_VERSIONS: &str = "
    INSERT INTO people (id, email) VALUES ('ana', 'ana@example.com');
    INSERT INTO orgs (id, name) VALUES ('acme', 'Acme');
    INSERT INTO projects (id, org, name) VALUES ('p', 'acme', 'Finance');
    INSERT INTO drafts (project, branch, name) SELECT 'p', 'd' || number, 'Bonds' FROM generate_series(1, 4) AS number;
    INSERT INTO versions (project, number, commit, draft, source, title, published_by, published_at, summary)
      SELECT 'p', number, 'm' || number, 'd' || number, 'b' || number, 'Bonds', 'ana', '2026-12-02', summary
      FROM (VALUES (1, 'The first version.'), (2, '3 videos: 1 new, 2 unchanged.'),
        (3, '1 video added, 2 removed, 3 changed, 14 unchanged. The project changed.'), (4, 'No video changed.'))
        AS new (number, summary);
";

#[tokio::test]
async fn an_old_version_keeps_what_it_changed() {
    let databases = Databases::new().await;
    let (url, password) = (databases.url("055"), password());
    let mut old = empty_database(&url).await;
    sqlx::migrate!().run_to(19, &mut old).await.unwrap();
    sqlx::raw_sql(OLD_VERSIONS).execute(&mut old).await.unwrap();
    old.close().await.unwrap();

    let database = open(&url, &password).await.unwrap();
    let changes: Vec<Option<Json<ChangeCounts>>> =
        sqlx::query_scalar("SELECT changes FROM versions ORDER BY number")
            .fetch_all(&database)
            .await
            .unwrap();
    let changes: Vec<_> = changes.into_iter().map(|one| one.map(|Json(counts)| counts)).collect();
    let second = ChangeCounts { added: 1, same: 2, ..ChangeCounts::default() };
    let third = ChangeCounts { added: 1, removed: 2, changed: 3, same: 14, project: true };
    assert_eq!(changes, [None, Some(second), Some(third), Some(ChangeCounts::default())]);
}

/// Issues with the id of their video, on the commit of `main` of version 1, or on a commit with another build.
const OLD_ISSUES: &str = "
    INSERT INTO people (id, email) VALUES ('ana', 'ana@example.com');
    INSERT INTO orgs (id, name) VALUES ('acme', 'Acme');
    INSERT INTO projects (id, org, name) VALUES ('p', 'acme', 'Finance');
    INSERT INTO drafts (project, branch, name) VALUES ('p', 'published', 'Bonds');
    INSERT INTO versions (project, number, commit, draft, source, title, published_by, published_at, summary)
      VALUES ('p', 1, 'm1', 'published', 'b1', 'Bonds', 'ana', '2026-12-02', 'The first version.');
    INSERT INTO tasks (project, kind, key) VALUES ('p', 'build', 'p@b1'), ('p', 'build', 'p@lost'), ('p', 'build', 'p@old');
    INSERT INTO builds (task, branch, commit, subject, site) VALUES
      (1, 'published', 'b1', 'Add bonds', '{site}'), (2, 'published', 'lost', 'Add bonds', 'lost'),
      (3, 'published', 'old', 'Add bonds', '{old}');
    INSERT INTO issues (id, project, video, chapter, number, paragraph, commit, text, created_by, platform, created_at)
      SELECT id, 'p', video, 'one', 1, 'Hello.', commit, 'Slower.', 'ana', 'web', '2026-12-03'
      FROM (VALUES ('1 main', 'bonds', 'm1'), ('2 draft', 'loans', 'b1'), ('3 no build', 'bonds', 'none'),
        ('4 no file', 'bonds', 'lost'), ('5 other file', 'bonds', 'old'), ('6 no video', 'swaps', 'm1'))
        AS new (id, video, commit);
";

/// Two servers start at the same time after the update, and then one starts again.
#[tokio::test]
async fn the_first_start_gives_each_old_issue_the_link_id_of_its_video() {
    let (databases, bucket) = (Databases::new().await, TestBucket::new().await);
    let (url, place, secrets) = (databases.url("055"), place(&bucket.0), secrets());
    let mut old = empty_database(&url).await;
    sqlx::migrate!().run_to(8, &mut old).await.unwrap();
    let files = Bucket::open(&place, &key()).await.unwrap();
    let video = |id: &str, link_id: &str| {
        json!({
            "id": id, "linkId": link_id, "title": id, "seconds": 1, "narrator": "nova", "voices": [],
            "picture": "p", "chapters": [], "text": "t", "play": "p",
        })
    };
    let site = json!({ "project": "p", "aula": "1.9.0", "playlists": [],
        "videos": [video("bonds", "link of bonds"), video("loans", "link of loans")] });
    let site = files.keep(SITES, site.to_string().into()).await.unwrap();
    let other = files.keep(SITES, "{}".into()).await.unwrap();
    let rows = OLD_ISSUES.replace("{site}", &site).replace("{old}", &other);
    sqlx::raw_sql(AssertSqlSafe(rows)).execute(&mut old).await.unwrap();
    old.close().await.unwrap();

    let open = || open_store(&url, &place, &secrets);
    let (one, two) = tokio::join!(open(), open());
    one.and(two).unwrap();
    let database = open().await.unwrap().database;
    let issues = "SELECT concat_ws(': ', id, link_id) FROM issues ORDER BY id";
    let issues: Vec<String> = sqlx::query_scalar(issues).fetch_all(&database).await.unwrap();
    assert_eq!(
        issues,
        [
            "1 main: link of bonds",
            "2 draft: link of loans",
            // The video is gone: no video has the id as its link id.
            "3 no build: bonds",
            "4 no file: bonds",
            "5 other file: bonds",
            "6 no video: swaps",
        ]
    );
    let left = sqlx::query_scalar::<_, i64>("SELECT count(*) FROM issues_with_id");
    assert_eq!(left.fetch_one(&database).await.unwrap(), 0);
}

/// Opens the database and the bucket, as a server does.
async fn open_store(url: &Url, place: &BucketPlace, secrets: &Secrets) -> Result<Store, Failure> {
    let database = open_database(url, &secrets.password).await?;
    Store::open(database, place, &secrets.key, LONGEST).await
}

/// Makes the database `url` with no table.
async fn empty_database(url: &Url) -> PgConnection {
    let mut old = postgres();
    let make = AssertSqlSafe(format!(r#"CREATE DATABASE "{}""#, &url.path()[1..]));
    let mut server = PgConnection::connect(old.as_str()).await.unwrap();
    sqlx::raw_sql(make).execute(&mut server).await.unwrap();
    old.set_path(url.path());
    PgConnection::connect(old.as_str()).await.unwrap()
}

#[tokio::test]
async fn a_postgres_that_does_not_answer_can_come_later() {
    let url = Url::parse("postgres://aula@127.0.0.1:1/aula-cloud").unwrap();
    assert!(not_yet(open(&url, "secret").await).contains("refused"));
}

#[tokio::test]
async fn a_wrong_password_is_wrong() {
    let url = Databases::new().await.url("054");
    let error = wrong(open(&url, "secret").await);
    assert!(error.contains(url.as_str()) && !error.contains("secret"), "{error}");
}

#[tokio::test]
async fn a_server_waits_for_a_database_that_its_user_cannot_make() {
    let databases = Databases::new().await;
    let mut url = databases.url("054");
    let user = databases.url("user").path()[1..].to_owned();
    let name = url.path()[1..].to_owned();
    let mut postgres = PgConnection::connect(postgres().as_str()).await.unwrap();
    let make = format!(r#"CREATE ROLE "{user}" LOGIN PASSWORD '{}'"#, password());
    sqlx::raw_sql(AssertSqlSafe(make)).execute(&mut postgres).await.unwrap();
    url.set_username(&user).unwrap();

    let says = format!(
        "the database \"{name}\" does not exist, and the user \"{user}\" cannot make it (permission denied to create \
         database). Make the database \"{name}\" with the owner \"{user}\", or give the user the right to make it: \
         ALTER ROLE \"{user}\" CREATEDB"
    );
    assert_eq!(not_yet(open(&url, &password()).await), says);

    let bucket = TestBucket::new().await;
    let (place, secrets) = (place(&bucket.0), secrets());
    let make = async {
        sleep(Duration::from_secs(1)).await;
        let make = AssertSqlSafe(format!(r#"CREATE DATABASE "{name}" OWNER "{user}""#));
        sqlx::raw_sql(make).execute(&mut postgres).await.unwrap();
    };
    let (store, ()) = tokio::join!(open_store(&url, &place, &secrets), make);
    store.unwrap().s2s_token().await.unwrap();
}

#[tokio::test]
async fn two_servers_make_a_new_database_at_the_same_time() {
    let (databases, bucket) = (Databases::new().await, TestBucket::new().await);
    let (url, place, secrets) = (databases.url("054"), place(&bucket.0), secrets());
    let open = || open_store(&url, &place, &secrets);
    let (one, two) = tokio::join!(open(), open());
    assert_eq!(one.unwrap().s2s_token().await.unwrap(), two.unwrap().s2s_token().await.unwrap());
}

#[tokio::test]
async fn a_bucket_that_does_not_open_says_why() {
    let bucket = TestBucket::new().await;
    assert!(Bucket::open(&place(&bucket.0), &key()).await.is_ok());
    let missing = Bucket::open(&place("not-there"), &key()).await;
    assert_eq!(not_yet(missing), "the bucket does not exist. Make it");
    let nobody =
        BucketPlace { endpoint_url: Url::parse("http://127.0.0.1:1").unwrap(), ..place("none") };
    assert!(not_yet(Bucket::open(&nobody, &key()).await).contains("refused"));
    let key = BucketKey { secret: "wrong".to_owned(), ..key() };
    let error = wrong(Bucket::open(&place(&bucket.0), &key).await);
    assert!(error.contains("HTTP 403") && !error.contains("wrong"), "{error}");
}

/// The reason of a try that can open later.
fn not_yet<T>(tried: Result<T, Refused>) -> String {
    match tried {
        Err(Refused::NotYet(reason)) => reason,
        Err(Refused::Wrong(error)) => panic!("it is wrong: {error}"),
        Ok(_) => panic!("it opens"),
    }
}

/// The error of a try that a wait does not help.
fn wrong<T>(tried: Result<T, Refused>) -> String {
    match tried {
        Err(Refused::Wrong(error)) => error.to_string(),
        Err(Refused::NotYet(reason)) => panic!("it can open later: {reason}"),
        Ok(_) => panic!("it opens"),
    }
}

/// The secrets of the Postgres and the S3 server of the tests.
fn secrets() -> Secrets {
    Secrets { password: password(), key: key() }
}

/// A changed setting, and an admin that another one added and removed.
#[tokio::test]
async fn the_activity_of_the_install_keeps_the_admins_that_it_named() {
    let databases = Databases::new().await;
    let url = databases.url("059");
    let mut old = empty_database(&url).await;
    sqlx::migrate!().run_to(12, &mut old).await.unwrap();
    let rows = r#"
        INSERT INTO people (id, email, installation_admin) VALUES ('ana', 'ana@example.com', TRUE);
        INSERT INTO installation_activity (at, person, action) VALUES
          ('2026-12-28', 'ana', '{"kind":"settingChanged","setting":"Builds per hour","was":"30","became":"40"}'),
          ('2026-12-29', 'ana', '{"kind":"adminAdded","email":"bruno@example.com"}'),
          ('2026-12-30', 'ana', '{"kind":"adminRemoved","email":"bruno@example.com"}');
    "#;
    sqlx::raw_sql(rows).execute(&mut old).await.unwrap();
    old.close().await.unwrap();

    let database = open(&url, &password()).await.unwrap();
    let actions = "SELECT action FROM install_activity ORDER BY id";
    let actions: Vec<Json<InstallAction>> =
        sqlx::query_scalar(actions).fetch_all(&database).await.unwrap();
    let count = |value: u32| json!({ "kind": "count", "value": value });
    assert_eq!(
        json!(actions.iter().map(|Json(action)| action).collect::<Vec<_>>()),
        json!([
            { "kind": "settingChanged", "setting": "buildsPerPersonPerHour", "was": count(30), "became": count(40) },
            { "kind": "adminAdded", "email": "bruno@example.com" },
            { "kind": "adminRemoved", "email": "bruno@example.com" },
        ])
    );
    // Nobody knows when Ana signed in.
    let known = "SELECT count(signed_in_at) FROM people";
    let known: i64 = sqlx::query_scalar(known).fetch_one(&database).await.unwrap();
    assert_eq!(known, 0);
}

/// Each organization gets one owner, and the one of the setting **New people join** keeps to add everyone who signs in.
#[tokio::test]
async fn the_migration_gives_each_organization_one_owner() {
    let databases = Databases::new().await;
    let url = databases.url("060");
    let mut old = empty_database(&url).await;
    sqlx::migrate!().run_to(13, &mut old).await.unwrap();
    // The account of Ana is the oldest one, and that of Dora is the newest one.
    let rows = "
        INSERT INTO people (id, email, created_at) VALUES
          ('ana', 'ana@example.com', '2026-01-01'), ('bruno', 'bruno@example.com', '2026-01-02'),
          ('carl', 'carl@example.com', '2026-01-03'), ('dora', 'dora@example.com', '2026-01-04');
        INSERT INTO orgs (id, name) VALUES ('1', 'made'), ('2', 'set'), ('3', 'config'), ('4', 'empty');
        INSERT INTO members (org, person, level, level_by, level_at)
        SELECT orgs.id, person, level, level_by, CASE WHEN level_by IS NOT NULL THEN now() END
        FROM orgs JOIN (VALUES
          ('made', 'ana', 'write', NULL), ('made', 'bruno', 'admin', 'dora'), ('made', 'dora', 'admin', NULL),
          ('set', 'ana', 'write', 'carl'), ('set', 'carl', 'admin', 'dora'), ('set', 'dora', 'admin', 'carl'),
          ('config', 'bruno', 'write', NULL), ('config', 'carl', 'write', NULL)
        ) AS rows (name, person, level, level_by) ON rows.name = orgs.name;
        UPDATE settings SET auto_join_org = (SELECT id FROM orgs WHERE name = 'set');
    ";
    sqlx::raw_sql(rows).execute(&mut old).await.unwrap();
    old.close().await.unwrap();

    let database = open(&url, &password()).await.unwrap();
    let roles =
        "SELECT name || ': ' || person || ' ' || role FROM members JOIN orgs ON orgs.id = org
                 ORDER BY orgs.id, person";
    let roles: Vec<String> = sqlx::query_scalar(roles).fetch_all(&database).await.unwrap();
    assert_eq!(
        roles,
        [
            // Dora made it: nobody set her role.
            "made: ana writer",
            "made: bruno admin",
            "made: dora owner",
            // Nobody knows who made it: the admin with the oldest account.
            "set: ana writer",
            "set: carl owner",
            "set: dora admin",
            // Only the config file named an admin: the member with the oldest account.
            "config: bruno owner",
            "config: carl writer",
        ]
    );
    let joins = "SELECT name, auto_join FROM orgs WHERE auto_join IS NOT NULL";
    let joins: Vec<(String, String)> = sqlx::query_as(joins).fetch_all(&database).await.unwrap();
    assert_eq!(joins, [("set".to_owned(), "writer".to_owned())]);
    let can = "SELECT can_auto_join FROM settings";
    assert!(sqlx::query_scalar::<_, bool>(can).fetch_one(&database).await.unwrap());
}

/// The invitations of the people who joined become added members. The others go away.
#[tokio::test]
async fn the_migration_keeps_the_people_who_joined_with_an_invitation() {
    let databases = Databases::new().await;
    let url = databases.url("061");
    let mut old = empty_database(&url).await;
    sqlx::migrate!().run_to(15, &mut old).await.unwrap();
    // Bruno is a member, and Carl left. Dora signed in after an admin cancelled her invitation, and is a member now. Eve never
    // signed in, and Zoe is only in another organization.
    let rows = r#"
        INSERT INTO people (id, email) SELECT name, name || '@example.com' FROM unnest(ARRAY['ana', 'bruno', 'carl', 'dora', 'zoe']) name;
        INSERT INTO orgs (id, name) VALUES ('1', 'Acme'), ('2', 'Beta');
        INSERT INTO members (org, person, role) VALUES
          ('1', 'ana', 'owner'), ('1', 'bruno', 'writer'), ('1', 'dora', 'reader'), ('2', 'zoe', 'owner');
        INSERT INTO left_members (org, person) VALUES ('1', 'carl');
        INSERT INTO invitations (org, email, role, invited_by, invited_at) VALUES ('1', 'eve@example.com', 'reader', 'ana', now());
        INSERT INTO activity (org, at, person, platform, action)
        SELECT '1', now(), 'ana', 'web', jsonb_build_object('kind', kind, 'email', name || '@example.com') ||
          CASE kind WHEN 'personInvited' THEN '{"role": "writer"}' ELSE '{}' END::JSONB
        FROM (VALUES (1, 'personInvited', 'bruno'), (2, 'personInvited', 'carl'), (3, 'memberRemoved', 'carl'),
          (4, 'personInvited', 'dora'), (5, 'invitationCancelled', 'dora'), (6, 'personInvited', 'eve'),
          (7, 'personInvited', 'zoe')) AS new (at, kind, name) ORDER BY at;
    "#;
    sqlx::raw_sql(rows).execute(&mut old).await.unwrap();
    old.close().await.unwrap();

    let database = open(&url, &password()).await.unwrap();
    let actions = "SELECT action FROM activity ORDER BY id";
    let actions: Vec<Json<Action>> =
        sqlx::query_scalar(actions).fetch_all(&database).await.unwrap();
    let text = |Json(action): &Json<Action>| match action {
        Action::MemberAdded { email, role } => format!("added {email} as {}", role.name()),
        Action::MemberRemoved { email } => format!("removed {email}"),
        _ => panic!("{action:?}"),
    };
    assert_eq!(
        actions.iter().map(text).collect::<Vec<_>>(),
        [
            "added bruno@example.com as Writer",
            "added carl@example.com as Writer",
            "removed carl@example.com",
        ]
    );
    let members = "SELECT count(*) FROM members";
    assert_eq!(sqlx::query_scalar::<_, i64>(members).fetch_one(&database).await.unwrap(), 4);
}

/// Each person keeps their code mode, and has English.
#[tokio::test]
async fn the_migration_gives_each_person_their_settings() {
    let databases = Databases::new().await;
    let url = databases.url("062");
    let mut old = empty_database(&url).await;
    sqlx::migrate!().run_to(18, &mut old).await.unwrap();
    let rows = "
        INSERT INTO people (id, email, code_mode) VALUES
          ('ana', 'ana@example.com', TRUE), ('bruno', 'bruno@example.com', FALSE);
    ";
    sqlx::raw_sql(rows).execute(&mut old).await.unwrap();
    old.close().await.unwrap();

    let database = open(&url, &password()).await.unwrap();
    let settings = "SELECT person, language, code_mode FROM person_settings ORDER BY person";
    let settings: Vec<(String, String, bool)> =
        sqlx::query_as(settings).fetch_all(&database).await.unwrap();
    let settings: Vec<_> =
        settings.iter().map(|(person, language, on)| (&**person, &**language, *on)).collect();
    assert_eq!(settings, [("ana", "en", true), ("bruno", "en", false)]);
}

/// The values of the migration: those of the example files of the release before.
#[tokio::test]
async fn an_install_starts_with_the_settings_of_the_migration() {
    let databases = Databases::new().await;
    let bucket = TestBucket::new().await;
    let store = open_store(&databases.url("054"), &place(&bucket.0), &secrets()).await.unwrap();
    let count = |number: u32| number.try_into().unwrap();
    let dollars = |amount: f64| amount.try_into().unwrap();
    let first = Settings {
        builds_per_person_per_hour: count(30),
        git_tokens_per_person_per_hour: count(30),
        mcp_tool_calls_per_person_per_hour: count(600),
        speech_calls_per_person_per_hour: count(3000),
        speech_dollars_per_person_per_hour: dollars(4.0),
        speech_dollars_per_person_per_day: dollars(10.0),
        speech_dollars_per_person_per_week: dollars(30.0),
        max_file_megabytes: count(50),
        max_project_media_megabytes: count(500),
        can_create_orgs: false,
        can_auto_join: false,
        agent_setups: vec![AgentSetup::Claude],
    };
    assert_eq!(*store.settings.now(), first);
}

#[tokio::test]
async fn the_git_build_server_waits_for_the_config_of_the_frontend_server() {
    let databases = Databases::new().await;
    let database = open(&databases.url("054"), &password()).await.unwrap();
    let config = |url: &str| SharedConfig {
        app_url: Url::parse(url).unwrap().try_into().unwrap(),
        s3: place("aula-cloud"),
    };
    let first = config("https://videos.example.com");
    let mut waits = pin!(SharedConfig::wait(&database));
    assert!(timeout(Duration::from_millis(200), &mut waits).await.is_err());
    first.write(&database).await.unwrap();
    let read = timeout(Duration::from_secs(5), waits).await.unwrap().unwrap();
    assert!(read == first);

    // It sees another config, and not another start with the same one.
    let mut changed = pin!(read.changed(&database, Duration::from_millis(10)));
    first.write(&database).await.unwrap();
    assert!(timeout(Duration::from_millis(200), &mut changed).await.is_err());
    config("https://films.example.com").write(&database).await.unwrap();
    timeout(Duration::from_secs(5), changed).await.unwrap();
}

/// The rows before the file `0021_activity_as_data.sql`.
#[tokio::test]
async fn the_activity_becomes_data_and_keeps_its_rows() {
    let databases = Databases::new().await;
    let url = databases.url("063");
    let mut old = empty_database(&url).await;
    sqlx::migrate!().run_to(20, &mut old).await.unwrap();
    let commit = "3f2a9c1".to_owned() + &"0".repeat(33);
    let rows = r#"
        INSERT INTO people (id, email) VALUES ('ana', 'ana@example.com');
        INSERT INTO orgs (id, name) VALUES ('acme', 'Acme');
        INSERT INTO projects (id, org, name) VALUES ('p', 'acme', 'Finance');
        INSERT INTO tasks (id, project, kind, key) OVERRIDING SYSTEM VALUE VALUES (122, 'p', 'build', 'b'), (123, 'p', 'download', 'd');
        INSERT INTO builds (task, commit, subject) VALUES (122, '$COMMIT', 'Add loans');
        INSERT INTO downloads (task, build, local_id, title, narrator, height, fps, captions)
          VALUES (123, 122, 'bonds', 'Bonds, and loans', 'george', 1080, 60, 'off');
        INSERT INTO activity (org, at, person, platform, action) VALUES
          ('acme', now(), 'ana', 'web', '{"kind":"projectCreated","project":"p","name":"Finance"}'),
          ('acme', now(), 'ana', 'web', '{"kind":"runStopped","run":456,"project":"p","projectName":"Finance","task":122,"title":"build 122 (commit 3f2a9c1)"}'),
          ('acme', now(), 'ana', 'web', '{"kind":"fileDownloaded","project":"p","projectName":"Finance","task":123,"size":84000000,"title":"download 123 (MP4 of Bonds, and loans, Fix, again, George, 1080p, 60 fps, no captions)"}');
        INSERT INTO install_activity (at, person, action) VALUES
          (now(), 'ana', '{"kind":"settingChanged","setting":"Speech per day","was":"$10","became":"$12.5"}'),
          (now(), 'ana', '{"kind":"settingChanged","setting":"Largest file in a push","was":"25 MB","became":"50 MB"}'),
          (now(), 'ana', '{"kind":"settingChanged","setting":"People can make organizations","was":"off","became":"on"}'),
          (now(), 'ana', '{"kind":"settingChanged","setting":"Ways to connect","was":"Claude, then Claude Team","became":"Claude Team"}'),
          (now(), 'ana', '{"kind":"settingChanged","setting":"New people join","was":"Acme (acme)","became":"No organization"}'),
          (now(), 'ana', '{"kind":"ownerChanged","org":"Acme","was":null,"became":"ana@example.com"}');
    "#;
    sqlx::raw_sql(AssertSqlSafe(rows.replace("$COMMIT", &commit))).execute(&mut old).await.unwrap();
    old.close().await.unwrap();

    let database = open(&url, &password()).await.unwrap();
    let actions = "SELECT action FROM activity ORDER BY id";
    let actions: Vec<Json<Action>> =
        sqlx::query_scalar(actions).fetch_all(&database).await.unwrap();
    let options = json!({ "voice": "George", "height": 1080, "fps": 60, "captions": "off" });
    assert_eq!(
        json!(actions.iter().map(|Json(action)| action).collect::<Vec<_>>()),
        json!([
            { "kind": "projectCreated", "project": "p", "name": "Finance" },
            { "kind": "runStopped", "run": 456, "project": "p", "projectName": "Finance", "task": 122,
              "makes": { "kind": "build", "commit": commit } },
            { "kind": "fileDownloaded", "project": "p", "projectName": "Finance", "task": 123, "size": 84_000_000,
              "makes": { "kind": "download", "title": "Bonds, and loans", "version": "Fix, again", "options": options } },
        ])
    );
    let actions = "SELECT action FROM install_activity ORDER BY id";
    let actions: Vec<Json<InstallAction>> =
        sqlx::query_scalar(actions).fetch_all(&database).await.unwrap();
    let changed = |setting: &str, kind: &str, was: Value, became: Value| {
        let [was, became] = [was, became].map(|value| json!({ "kind": kind, "value": value }));
        json!({ "kind": "settingChanged", "setting": setting, "was": was, "became": became })
    };
    assert_eq!(
        json!(actions.iter().map(|Json(action)| action).collect::<Vec<_>>()),
        json!([
            changed("speechDollarsPerPersonPerDay", "dollars", json!(10.0), json!(12.5)),
            changed("maxFileMegabytes", "megabytes", json!(25), json!(50)),
            changed("canCreateOrgs", "switch", json!(false), json!(true)),
            changed("agentSetups", "setups", json!(["claude", "claudeTeam"]), json!(["claudeTeam"])),
            { "kind": "autoJoinOrgChanged", "was": "Acme (acme)", "became": null },
            { "kind": "ownerChanged", "org": "Acme", "was": null, "became": "ana@example.com" },
        ])
    );
}
