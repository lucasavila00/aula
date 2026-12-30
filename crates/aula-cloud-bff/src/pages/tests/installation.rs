//! The settings of the installation, its admins and its activity (`docs/adr/65-two-access-levels.md`). Maria is the admin of
//! the config file. Ana is an admin of `acme`, and Bruno is a member.

use std::future::pending;
use std::time::Duration;

use aula_cloud_git_build::serve_until;
use aula_cloud_s2s_contract::{CONTRACT, READ_FILE};
use tokio::io::AsyncWriteExt as _;
use tokio::net::TcpStream;
use tokio::time::{sleep, timeout};

use super::*;
use crate::orgs::tests::{MARIA, address};

const SETTINGS: &str = "/-/settings";
const ADMINS: &str = "/-/settings/admins";
const ACTIVITY: &str = "/-/settings/activity";

/// The install, with the four people.
async fn install() -> Install {
    let install = Install::new().await;
    for name in ["bruno", "maria"] {
        install.sign_in(name).await;
    }
    install
}

impl Install {
    /// The answer to the action `path` of the installation, for the person with the cookie `session`.
    async fn installation_act(
        &self,
        session: &str,
        path: &str,
        body: &Value,
    ) -> (StatusCode, Value) {
        let request = Request::post(format!("/-/actions/{path}"))
            .header(header::HOST, "app.test")
            .header(header::ORIGIN, "http://app.test")
            .header(header::COOKIE, format!("aula-session={session}"))
            .header(header::CONTENT_TYPE, "application/json")
            .header("x-inertia", "true")
            .body(Body::from(body.to_string()))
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

    /// Each row of the activity of the installation: the person and the text.
    async fn log_rows(&self) -> Vec<(String, String)> {
        let (_, props) = self.page_of("maria", ACTIVITY).await;
        let rows = props["activity"]["items"].as_array().unwrap();
        let text = |row: &Value, field: &str| row[field].as_str().unwrap().to_owned();
        rows.iter().map(|row| (text(row, "person"), text(row, "text"))).collect()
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
    assert_eq!(component, "InstallationSettings");
    assert_eq!(props["bar"]["installationAdmin"], true);
    let form = &props["settings"];
    assert_eq!(
        (&form["buildsPerPersonPerHour"], &form["canCreateOrgs"]),
        (&json!("10"), &json!(false))
    );
    let acme = form["autoJoinOrg"].clone();
    assert_eq!(props["orgs"], json!([{ "id": acme, "name": "ACME", "address": "acme" }]));
    let before = install.server.store.settings.now();
    assert_eq!(before, kept.now());

    let changed = with(
        form,
        &json!({
            "speechDollarsPerPersonPerDay": " 12.50 ", "mcpToolCallsPerPersonPerHour": "2",
            "canCreateOrgs": true, "agentSetups": ["claudeTeam"], "autoJoinOrg": null,
        }),
    );
    let saved = install.installation_act("maria", "settings/save", &changed).await;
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
            of_maria("changed the setting “New people join” from ACME (acme) to No organization"),
            of_maria("changed the setting “People can make organizations” from off to on"),
            of_maria("changed the setting “Tool calls per hour” from 1 to 2"),
            of_maria("changed the setting “Speech per day” from $10 to $12.5"),
        ]
    );
    install.installation_act("maria", "settings/save", &form).await;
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
        ("autoJoinOrg", json!("nothing"), "There is no such organization."),
        ("agentSetups", json!([]), setups),
        ("agentSetups", json!(["claude", "claude"]), setups),
    ] {
        // Another field with a good new value does not change.
        let wrong = with(&form, &json!({ "canCreateOrgs": true }));
        let wrong = with(&wrong, &json!({ field: value }));
        let (status, page) = install.installation_act("maria", "settings/save", &wrong).await;
        assert_eq!((status, &page["url"]), (StatusCode::OK, &json!(SETTINGS)), "{page}");
        assert_eq!(page["props"]["errors"], json!({ field: why }));
    }
    // Two wrong fields have the two errors.
    let wrong = json!({ "maxFileMegabytes": "x", "speechDollarsPerPersonPerDay": "x" });
    let (_, page) = install.installation_act("maria", "settings/save", &with(&form, &wrong)).await;
    let errors = json!({ "maxFileMegabytes": count, "speechDollarsPerPersonPerDay": dollars });
    assert_eq!(page["props"]["errors"], errors);
    assert_eq!(install.server.store.settings.now(), before);
    assert_eq!(install.form().await, form);
    assert_eq!(install.log_rows().await, []);
}

#[tokio::test(flavor = "multi_thread")]
async fn only_an_admin_of_the_installation_opens_its_pages_and_adds_or_removes_an_admin() {
    let install = install().await;
    let form = install.form().await;
    let bruno = json!({ "email": " Bruno@example.com" });
    let remove = |person: &str| json!({ "person": person });
    // Ana is an admin of the organization of `seedOrg`.
    let refused = async |person: &str| {
        for path in [SETTINGS, ADMINS, ACTIVITY] {
            let (component, props) = install.page_of(person, path).await;
            assert_eq!(component, "Error", "{person} {path}");
            assert_eq!(props["message"], "Only an admin of the installation can open this.");
        }
        for (path, body) in
            [("settings/save", &form), ("admins/add", &bruno), ("admins/remove", &remove("maria"))]
        {
            let (status, _) = install.installation_act(person, path, body).await;
            assert_eq!(status, StatusCode::FORBIDDEN, "{person} {path}");
        }
        assert_eq!(install.page_of(person, "/acme").await.1["bar"]["installationAdmin"], false);
    };
    refused("ana").await;
    refused("bruno").await;

    let admins = async |person: &str| -> Vec<(String, bool)> {
        let (_, props) = install.page_of(person, ADMINS).await;
        let row = |row: &Value| {
            (row["email"].as_str().unwrap().to_owned(), row["forced"].as_bool().unwrap())
        };
        props["admins"].as_array().unwrap().iter().map(row).collect()
    };
    let maria = (MARIA.to_owned(), true);
    assert_eq!(admins("maria").await, std::slice::from_ref(&maria));
    let errors = async |body: Value| {
        let (status, mut page) = install.installation_act("maria", "admins/add", &body).await;
        assert_eq!((status, &page["url"]), (StatusCode::OK, &json!(ADMINS)));
        page["props"]["errors"]["email"].take()
    };
    assert_eq!(
        errors(json!({ "email": "eva@acme.com" })).await,
        "Nobody with this email signed in."
    );
    assert_eq!(errors(json!({ "email": MARIA })).await, "This person is an admin already.");
    let to_admins = (StatusCode::SEE_OTHER, json!(ADMINS));
    assert_eq!(install.installation_act("maria", "admins/add", &bruno).await, to_admins);
    assert_eq!(errors(bruno.clone()).await, "This person is an admin already.");
    let of_bruno = ("bruno@example.com".to_owned(), false);
    assert_eq!(admins("bruno").await, [of_bruno, maria.clone()]);
    assert_eq!(install.page_of("bruno", "/acme").await.1["bar"]["installationAdmin"], true);
    // It gives him nothing in the organization.
    assert_eq!(install.page_of("bruno", "/acme/people").await.0, "Error");

    // Nobody removes the admin of the config file, and a person can remove themselves.
    let (status, page) = install.installation_act("bruno", "admins/remove", &remove("maria")).await;
    let why = "The config of the server names this admin (installationAdminEmail).";
    assert_eq!((status, &page["props"]["message"]), (StatusCode::FORBIDDEN, &json!(why)));
    let nobody = install.installation_act("bruno", "admins/remove", &remove("nobody")).await;
    assert_eq!(nobody.0, StatusCode::NOT_FOUND);
    // Ana is no admin of the installation: nothing changes, and the activity has no row.
    let ana = install.installation_act("bruno", "admins/remove", &remove("ana")).await;
    assert_eq!(ana.0, StatusCode::NOT_FOUND);
    assert_eq!(admins("maria").await.len(), 2);
    let home = (StatusCode::SEE_OTHER, json!("/"));
    assert_eq!(install.installation_act("bruno", "admins/remove", &remove("bruno")).await, home);
    refused("bruno").await;
    assert_eq!(admins("maria").await, [maria]);

    let row = |person: &str, text: &str| (person.to_owned(), text.to_owned());
    assert_eq!(
        install.log_rows().await,
        [
            row(
                "bruno@example.com",
                "removed bruno@example.com from the admins of the installation"
            ),
            row(MARIA, "made bruno@example.com an admin of the installation"),
        ]
    );
    // The log of the organization has none of it.
    let (_, activity) = install.page("/acme/activity?view=all").await;
    assert!(!activity.to_string().contains("installation\u{201d}"), "{activity}");
    assert!(!activity["activity"].to_string().contains("of the installation"), "{activity}");
}

/// The emails of the config file count at each start, and the migration makes nobody else an admin.
#[tokio::test(flavor = "multi_thread")]
async fn another_email_in_the_config_file_names_another_admin() {
    let install = install().await;
    let mut config = install.config();
    config.seed_org.installation_admin_email = ANA.to_owned();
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
async fn the_activity_of_the_installation_is_in_pages() {
    let install = install().await;
    let form = install.form().await;
    for builds in 11..23 {
        let form = with(&form, &json!({ "buildsPerPersonPerHour": builds.to_string() }));
        install.installation_act("maria", "settings/save", &form).await;
    }
    let texts = |props: &Value| {
        let rows = props["activity"]["items"].as_array().unwrap();
        rows.iter().map(|row| row["text"].as_str().unwrap().to_owned()).collect::<Vec<_>>()
    };
    let (_, first) = install.page_of("maria", ACTIVITY).await;
    assert_eq!(texts(&first).len(), 10);
    let next = first["activity"]["nextCursor"].as_str().unwrap();
    let (_, last) = install.page_of("maria", &format!("{ACTIVITY}?cursor={next}")).await;
    let changed =
        |from: u32| format!("changed the setting “Builds per hour” from {from} to {}", from + 1);
    assert_eq!(texts(&last), [changed(11), changed(10)]);
}

#[tokio::test(flavor = "multi_thread")]
async fn the_activity_says_which_of_two_organizations_with_one_name_new_people_join() {
    let install = install().await;
    assert!(install.server.create_org(&address("other"), "ACME", &ana()).await.unwrap());
    let (_, props) = install.page_of("maria", SETTINGS).await;
    let orgs = props["orgs"].as_array().unwrap();
    let id = &orgs.iter().find(|org| org["address"] == "other").unwrap()["id"];
    let form = with(&props["settings"], &json!({ "autoJoinOrg": id }));
    install.installation_act("maria", "settings/save", &form).await;
    let text = "changed the setting “New people join” from ACME (acme) to ACME (other)";
    assert_eq!(install.log_rows().await, [(MARIA.to_owned(), text.to_owned())]);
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
