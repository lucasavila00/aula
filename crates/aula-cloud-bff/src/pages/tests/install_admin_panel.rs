//! The Install Admin Panel: the settings of the install, its organizations, its people and its activity
//! (`docs/adr/65-the-roles-in-an-organization.md`). The config file names Maria and Carl. Ana owns `acme`, and Bruno is a member.

use std::future::pending;
use std::time::Duration;

use aula_cloud_git_build::serve_until;
use aula_cloud_rules::s2s::{CONTRACT, READ_FILE};
use tokio::io::AsyncWriteExt as _;
use tokio::net::TcpStream;
use tokio::time::{sleep, timeout};

use super::*;
use crate::orgs::tests::{MARIA, address};

const SETTINGS: &str = "/-/install-admin-panel";
const ORGS: &str = "/-/install-admin-panel/organizations";
const PEOPLE: &str = "/-/install-admin-panel/people";
const ACTIVITY: &str = "/-/install-admin-panel/activity";
const SAVE: &str = "/-/install-admin-panel/actions/settings/save";
const SET_OWNER: &str = "/-/install-admin-panel/actions/organizations/owner";

/// The install, with Ana, Bruno and Maria.
async fn install() -> Install {
    let install = Install::new().await;
    for name in ["bruno", "maria"] {
        install.sign_in(name).await;
    }
    install
}

impl Install {
    /// The answer to **Save** of the settings, for the person with the cookie `session`.
    async fn save(&self, session: &str, form: &Value) -> (StatusCode, Value) {
        self.panel_action(session, SAVE, form).await
    }

    /// The answer to the action at `path` of the panel, for the person with the cookie `session`.
    async fn panel_action(&self, session: &str, path: &str, form: &Value) -> (StatusCode, Value) {
        let request = Request::post(path)
            .header(header::HOST, "app.test")
            .header(header::ORIGIN, "http://app.test")
            .header(header::COOKIE, format!("aula-session={session}"))
            .header(header::CONTENT_TYPE, "application/json")
            .header("x-inertia", "true")
            .body(Body::from(form.to_string()))
            .unwrap();
        let answer = router(&self.server).oneshot(request).await.unwrap();
        let status = answer.status();
        if let Some(link) = answer.headers().get(header::LOCATION) {
            return (status, json!(link.to_str().unwrap()));
        }
        let body = to_bytes(answer.into_body(), usize::MAX).await.unwrap();
        (status, serde_json::from_slice(&body).unwrap())
    }

    /// The form that Maria sees.
    async fn form(&self) -> Value {
        self.page_of("maria", SETTINGS).await.1["settings"].take()
    }

    /// Each row of the activity of the install: the person and the text.
    async fn log_rows(&self) -> Vec<(String, String)> {
        let (_, props) = self.page_of("maria", ACTIVITY).await;
        let rows = props["activity"]["items"].as_array().unwrap();
        let text = |row: &Value, field: &str| row[field].as_str().unwrap().to_owned();
        rows.iter().map(|row| (text(row, "person"), text_of_action(row))).collect()
    }
}

/// The form `form` with other values.
fn with(form: &Value, values: &Value) -> Value {
    let mut form = form.clone();
    for (name, value) in values.as_object().unwrap() {
        assert!(form.get(name).is_some(), "{name}");
        form[name] = value.clone();
    }
    form
}

#[tokio::test(flavor = "multi_thread")]
async fn an_admin_changes_the_settings_and_each_server_uses_them_with_no_restart() {
    let install = install().await;
    // Another frontend server of the install.
    let other = web_app(install.folder.path(), OF_AULA);
    let other = Server::open(install.config(), other).await.unwrap();
    let kept = &other.store.settings;
    let follows =
        kept.follow(&other.store.database, Duration::from_millis(20), other.stopping.subscribe());

    let (component, props) = install.page_of("maria", SETTINGS).await;
    assert_eq!(component, "InstallSettings");
    assert_eq!(props["bar"]["installAdmin"], true);
    let form = &props["settings"];
    assert_eq!(
        (&form["buildsPerPersonPerHour"], &form["canCreateOrgs"]),
        (&json!("10"), &json!(false))
    );
    let before = install.server.store.settings.now();
    assert_eq!(before, kept.now());

    let changed = with(
        form,
        &json!({
            "speechDollarsPerPersonPerDay": " 12.50 ", "mcpToolCallsPerPersonPerHour": "2",
            "canCreateOrgs": true, "agentSetups": ["claudeTeam"], "canAutoJoin": false,
        }),
    );
    let saved = install.save("maria", &changed).await;
    assert_eq!(saved, (StatusCode::SEE_OTHER, json!(SETTINGS)));
    // The page of a project, the tools and the actions of this server use them at once.
    let form = install.form().await;
    assert_eq!(form["speechDollarsPerPersonPerDay"], "12.5");
    assert_eq!(install.page("/acme").await.1["agentSetups"], json!(["claudeTeam"]));
    install.agent().await;
    let mut calls = Vec::new();
    for _ in 0..3 {
        calls.push(install.tool("list", json!({})).await["isError"] == json!(true));
    }
    assert_eq!(calls, [false, false, true]);
    install.sign_in("dora").await;
    let dora = "SELECT COUNT(*) FROM members WHERE person = 'dora'";
    let database = &install.server.store.database;
    assert_eq!(sqlx::query_scalar::<_, i64>(dora).fetch_one(database).await.unwrap(), 0);
    assert_eq!(install.page("/").await.1["canCreate"], true);
    // The other server reads them by itself.
    let same = async {
        while *kept.now() != *install.server.store.settings.now() {
            sleep(Duration::from_millis(5)).await;
        }
    };
    timeout(Duration::from_secs(5), same).await.unwrap();
    assert_ne!(before, kept.now());
    other.stopping.send_replace(true);
    follows.await.unwrap();

    // Each change has a row, and what stays has none.
    let of_maria = |text: &str| (MARIA.to_owned(), text.to_owned());
    assert_eq!(
        install.log_rows().await,
        [
            of_maria(
                "changed the setting “Ways to connect” from Claude, then Claude Team to Claude Team"
            ),
            of_maria(
                "changed the setting “Organizations can add everyone who signs in” from on to off"
            ),
            of_maria("changed the setting “People can make organizations” from off to on"),
            of_maria("changed the setting “Tool calls per hour” from 1 to 2"),
            of_maria("changed the setting “Speech per day” from $10 to $12.5"),
        ]
    );
    install.save("maria", &form).await;
    assert_eq!(install.log_rows().await.len(), 5);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_wrong_value_is_refused_at_its_field_and_no_setting_changes() {
    let install = install().await;
    let before = install.server.store.settings.now();
    let form = install.form().await;
    let count = "Type a whole number from 1 to 1,000,000.";
    let dollars = "Type an amount from 0.01 to 1,000,000.";
    let setups = "Choose each way one time, and one or more.";
    for (field, value, why) in [
        ("buildsPerPersonPerHour", json!("0"), count),
        ("gitTokensPerPersonPerHour", json!("-1"), count),
        ("mcpToolCallsPerPersonPerHour", json!("1.5"), count),
        ("speechCallsPerPersonPerHour", json!("many"), count),
        ("maxFileMegabytes", json!("1000001"), count),
        ("maxProjectMediaMegabytes", json!(""), count),
        ("speechDollarsPerPersonPerHour", json!("0"), dollars),
        ("speechDollarsPerPersonPerDay", json!("1e3"), dollars),
        ("speechDollarsPerPersonPerWeek", json!("1000001"), dollars),
        ("agentSetups", json!([]), setups),
        ("agentSetups", json!(["claude", "claude"]), setups),
    ] {
        // Another field with a good new value does not change.
        let wrong = with(&form, &json!({ "canCreateOrgs": true }));
        let wrong = with(&wrong, &json!({ field: value }));
        let (status, page) = install.save("maria", &wrong).await;
        assert_eq!((status, &page["url"]), (StatusCode::OK, &json!(SETTINGS)), "{page}");
        assert_eq!(page["props"]["errors"], json!({ field: why }));
    }
    // Two wrong fields have the two errors.
    let wrong = json!({ "maxFileMegabytes": "x", "speechDollarsPerPersonPerDay": "x" });
    let (_, page) = install.save("maria", &with(&form, &wrong)).await;
    let errors = json!({ "maxFileMegabytes": count, "speechDollarsPerPersonPerDay": dollars });
    assert_eq!(page["props"]["errors"], errors);
    assert_eq!(install.server.store.settings.now(), before);
    assert_eq!(install.form().await, form);
    assert_eq!(install.log_rows().await, []);
}

#[tokio::test(flavor = "multi_thread")]
async fn only_the_people_of_the_config_file_open_the_admin_panel() {
    let install = install().await;
    let form = install.form().await;
    // Ana is the owner of an organization.
    for person in ["ana", "bruno"] {
        for path in [SETTINGS, ORGS, PEOPLE, ACTIVITY] {
            let (component, props) = install.page_of(person, path).await;
            assert_eq!(component, "Error", "{person} {path}");
            assert_eq!(props["message"], "Only an install admin can open the Install Admin Panel.");
        }
        let (status, _) = install.save(person, &form).await;
        assert_eq!(status, StatusCode::FORBIDDEN, "{person}");
        assert_eq!(install.page_of(person, "/acme").await.1["bar"]["installAdmin"], false);
    }
    assert_eq!(install.log_rows().await, []);

    // Each person of the list opens the panel. In an organization, they have only the role of a member.
    install.sign_in("carl").await;
    for person in ["maria", "carl"] {
        assert_eq!(install.page_of(person, SETTINGS).await.0, "InstallSettings");
        assert_eq!(install.page_of(person, "/acme").await.1["bar"]["installAdmin"], true);
        assert_eq!(install.page_of(person, "/acme/people").await.0, "Error");
    }
}

/// The cells of the rows of `list` of a page.
fn cells(props: &Value, list: &str, names: &[&str]) -> Vec<Value> {
    let rows = props[list]["items"].as_array().unwrap();
    rows.iter().map(|row| names.iter().map(|name| row[name].clone()).collect()).collect()
}

#[tokio::test(flavor = "multi_thread")]
async fn the_admin_panel_lists_each_organization_and_each_person() {
    let install = install().await;
    let server = &install.server;
    let named = |name: &str| Address::parse(name).unwrap();
    for (at, name) in [("beta", "Beta"), ("cafe", "Café")] {
        assert!(server.create_org(&address(at), name, &ana()).await.unwrap());
    }
    let beta = server.org("beta").await.id;
    for name in ["secret", "old"] {
        let made =
            server.create_project(&beta, &named(name), "Secret plan", Actor::web(&ana())).await;
        assert!(made.unwrap());
    }
    install
        .sql(
            "UPDATE projects SET archived_by = 'ana', archived_at = now()
               WHERE id = (SELECT project FROM project_addresses WHERE address = 'old');
             UPDATE people SET signed_in_at = '2026-12-18T14:05:00Z' WHERE id = 'ana'",
        )
        .await;

    let (component, props) = install.page_of("maria", ORGS).await;
    assert_eq!(component, "InstallOrgs");
    let orgs =
        |props: &Value| cells(props, "orgs", &["name", "address", "members", "projects", "href"]);
    let acme = json!(["ACME", "acme", 3, 0, "/acme"]);
    // Maria is not a member of these: no link. The archived project does not count.
    let (beta, cafe) = (json!(["Beta", "beta", 1, 1, null]), json!(["Café", "cafe", 1, 0, null]));
    assert_eq!(orgs(&props), [acme, beta, cafe.clone()]);
    assert!(!props.to_string().to_lowercase().contains("secret"), "{props}");

    let (component, props) = install.page_of("maria", PEOPLE).await;
    assert_eq!(component, "InstallPeople");
    let people = |props: &Value| cells(props, "people", &["email", "orgs", "lastSignIn"]);
    let bruno = json!(["bruno@example.com", ["ACME"], null]);
    let of_ana = json!([ANA, ["ACME", "Beta", "Café"], "2026-12-18T14:05:00.000Z"]);
    assert_eq!(people(&props), [of_ana.clone(), bruno, json!([MARIA, ["ACME"], null])]);

    // The search reads what a row shows, with no accents and no capital letters.
    assert_eq!(orgs(&install.page_of("maria", &format!("{ORGS}?q=CAFE")).await.1), [cafe]);
    assert_eq!(
        people(&install.page_of("maria", &format!("{PEOPLE}?q=ana+beta")).await.1),
        [of_ana]
    );
    for (path, list) in [(ORGS, "orgs"), (PEOPLE, "people")] {
        let (_, props) = install.page_of("maria", &format!("{path}?q=nobody")).await;
        assert_eq!((&props[list]["items"], &props[list]["total"]), (&json!([]), &json!(0)));
    }

    // The lists have pages.
    install
        .sql(
            "INSERT INTO people (id, email) SELECT 'p' || at, 'p' || at || '@example.com' FROM generate_series(10, 20) AS at;
             INSERT INTO orgs (id, name) SELECT 'o' || at, 'Org ' || at FROM generate_series(10, 20) AS at;
             INSERT INTO org_addresses (address, org, main) SELECT 'o' || at, 'o' || at, TRUE FROM generate_series(10, 20) AS at",
        )
        .await;
    let last_orgs = ["Org 17", "Org 18", "Org 19", "Org 20"];
    let last_people = ["p17@example.com", "p18@example.com", "p19@example.com", "p20@example.com"];
    for (path, list, name, last) in
        [(ORGS, "orgs", "name", last_orgs), (PEOPLE, "people", "email", last_people)]
    {
        let (_, first) = install.page_of("maria", path).await;
        assert_eq!((cells(&first, list, &[name]).len(), &first[list]["total"]), (10, &json!(14)));
        let next = first[list]["nextCursor"].as_str().unwrap();
        let (_, second) = install.page_of("maria", &format!("{path}?cursor={next}")).await;
        assert_eq!(cells(&second, list, &[name]), last.map(|name| json!([name])));
        // A cursor that is not of the list goes to the first page.
        let (url, _) = install.visit("maria", &format!("{path}?cursor=7&q=1")).await;
        assert_eq!(url, format!("{path}?q=1"));
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn an_install_admin_changes_the_owner_of_an_organization() {
    let install = install().await;
    // Dora is in no organization, and an organization has no member.
    install.sign_in("dora").await;
    install
        .sql(
            "DELETE FROM members WHERE person = 'dora';
             INSERT INTO orgs (id, name) VALUES ('empty', 'Empty');
             INSERT INTO org_addresses (address, org, main) VALUES ('empty', 'empty', TRUE)",
        )
        .await;
    let person = |name: &str| json!({ "id": name, "email": format!("{name}@example.com") });
    let set = async |by: &str, org: &str, to: &str| {
        let back = format!("{ORGS}?q=e");
        let form = json!({ "org": org, "person": to, "back": back });
        install.panel_action(by, SET_OWNER, &form).await
    };
    let owners = async || -> Vec<Value> {
        let (_, props) = install.page_of("maria", ORGS).await;
        cells(&props, "orgs", &["name", "owner"])
    };
    let roles = async || -> Vec<(String, String, String, Option<String>)> {
        let rows = "SELECT org_addresses.address, person, role, role_by
                    FROM members JOIN org_addresses USING (org) ORDER BY address, person";
        sqlx::query_as(rows).fetch_all(&install.server.store.database).await.unwrap()
    };
    let row = |org: &str, person: &str, role: &str, by: Option<&str>| {
        (org.to_owned(), person.to_owned(), role.to_owned(), by.map(str::to_owned))
    };

    let before = [json!(["ACME", person("ana")]), json!(["Empty", null])];
    assert_eq!(owners().await, before);
    let (_, props) = install.page_of("maria", ORGS).await;
    assert_eq!(props["people"], json!(["ana", "bruno", "dora", "maria"].map(person)));
    // The search finds the owner.
    let (_, props) = install.page_of("maria", &format!("{ORGS}?q=ana@example")).await;
    assert_eq!(cells(&props, "orgs", &["name"]), [json!(["ACME"])]);

    // Not by the owner, and not for a person or an organization that does not exist.
    assert_eq!(set("ana", "acme", "bruno").await.0, StatusCode::FORBIDDEN);
    assert_eq!(set("maria", "acme", "nobody").await.0, StatusCode::NOT_FOUND);
    assert_eq!(set("maria", "nothing", "bruno").await.0, StatusCode::NOT_FOUND);
    // The owner stays the owner.
    let back = (StatusCode::SEE_OTHER, json!(format!("{ORGS}?q=e")));
    assert_eq!(set("maria", "acme", "ana").await, back);
    assert_eq!(owners().await, before);
    assert_eq!(install.log_rows().await, []);

    // A member, then a person who joins, and then the first owner of an organization.
    assert_eq!(set("maria", "acme", "bruno").await, back);
    assert_eq!(set("maria", "acme", "dora").await, back);
    assert_eq!(set("maria", "empty", "dora").await, back);
    assert_eq!(owners().await, [json!(["ACME", person("dora")]), json!(["Empty", person("dora")])]);
    let of_acme: Vec<_> = roles().await.into_iter().filter(|row| row.1 != "maria").collect();
    assert_eq!(
        of_acme,
        [
            row("acme", "ana", "admin", Some("maria")),
            row("acme", "bruno", "admin", Some("maria")),
            row("acme", "dora", "owner", Some("maria")),
            row("empty", "dora", "owner", Some("maria")),
        ]
    );
    let of_maria = |text: &str| (MARIA.to_owned(), text.to_owned());
    assert_eq!(
        install.log_rows().await,
        [
            of_maria("made dora@example.com the owner of Empty"),
            of_maria("changed the owner of ACME from bruno@example.com to dora@example.com"),
            of_maria("changed the owner of ACME from ana@example.com to bruno@example.com"),
        ]
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn another_list_in_the_config_file_names_other_admins() {
    let install = install().await;
    let mut config = install.config();
    config.install_admins = vec![ANA.to_owned()];
    let next = web_app(install.folder.path(), OF_AULA);
    let next = Server::open(config, next).await.unwrap();
    let opens = async |person: &str| {
        let request = Request::get(SETTINGS)
            .header(header::HOST, "app.test")
            .header(header::COOKIE, format!("aula-session={person}"))
            .body(Body::empty())
            .unwrap();
        router(&next).oneshot(request).await.unwrap().status()
    };
    assert_eq!(opens("ana").await, StatusCode::OK);
    assert_eq!(opens("maria").await, StatusCode::FORBIDDEN);
}

#[tokio::test(flavor = "multi_thread")]
async fn the_activity_of_the_install_is_in_pages() {
    let install = install().await;
    let form = install.form().await;
    for builds in 11..23 {
        let form = with(&form, &json!({ "buildsPerPersonPerHour": builds.to_string() }));
        install.save("maria", &form).await;
    }
    let texts = |props: &Value| {
        let rows = props["activity"]["items"].as_array().unwrap();
        rows.iter().map(text_of_action).collect::<Vec<_>>()
    };
    let (_, first) = install.page_of("maria", ACTIVITY).await;
    assert_eq!(texts(&first).len(), 10);
    let next = first["activity"]["nextCursor"].as_str().unwrap();
    let (_, last) = install.page_of("maria", &format!("{ACTIVITY}?cursor={next}")).await;
    let changed =
        |from: u32| format!("changed the setting “Builds per hour” from {from} to {}", from + 1);
    assert_eq!(texts(&last), [changed(11), changed(10)]);
}

/// The other bucket of the config does not exist.
#[tokio::test(flavor = "multi_thread")]
async fn a_frontend_server_that_does_not_start_changes_no_config_of_the_git_and_build_server() {
    let install = install().await;
    let mut config = install.config();
    config.s3.bucket_name = "not-there".to_owned();
    let next = Server::open(config, web_app(install.folder.path(), OF_AULA));
    assert!(timeout(Duration::from_secs(1), next).await.is_err());
    let bucket = "SELECT s3_bucket_name FROM shared_config";
    let database = &install.server.store.database;
    let bucket: String = sqlx::query_scalar(bucket).fetch_one(database).await.unwrap();
    assert_eq!(bucket, install.server.config.s3.bucket_name);
}

/// The request sends no body, so it never ends.
#[tokio::test(flavor = "multi_thread")]
async fn a_slow_request_does_not_keep_a_git_and_build_server_with_an_old_config() {
    let install = install().await;
    let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
    let address = listener.local_addr().unwrap();
    let git = install.git_build.clone();
    let checked = git.follow_git(None).await.unwrap();
    let longest_stop = Duration::from_millis(500);
    let mut runs = tokio::spawn(async move {
        let every = Duration::from_millis(20);
        let ended = serve_until(pending(), &git, checked, listener, every, longest_stop).await;
        ended.map_err(|error| error.to_string())
    });
    let mut slow = TcpStream::connect(address).await.unwrap();
    let (token, contract) = (&install.server.git.token, &install.server.git.contract);
    let request = format!(
        "POST {READ_FILE} HTTP/1.1\r\nHost: git\r\nAuthorization: Bearer {token}\r\n{CONTRACT}: {contract}\r\n\
         Content-Type: application/json\r\nContent-Length: 9\r\n\r\n"
    );
    slow.write_all(request.as_bytes()).await.unwrap();
    // It runs while the config is the same.
    assert!(timeout(Duration::from_millis(200), &mut runs).await.is_err());

    let mut config = install.config();
    config.app_url = origin("http://films.test");
    config.shared().write(&install.server.store.database).await.unwrap();
    // It waits for the request, but not longer than `longest_stop`.
    assert!(timeout(Duration::from_millis(300), &mut runs).await.is_err());
    let ended = timeout(Duration::from_secs(5), runs).await.unwrap().unwrap();
    assert!(ended.unwrap_err().starts_with("aula-cloud-bff has other values of appUrl"));
}
