//! Two organizations of one install (`docs/adr/77-organizations-own-the-projects.md`): a person of one of them gets nothing of the
//! other, through each row of the table of the routes, each action and each tool.

use std::collections::BTreeSet;
use std::time::Duration;

use aula_cloud_contract::{Name, ROUTES};
use aula_cloud_rules::Role;
use axum::http::Method;

use super::downloads::Film;
use super::routes::Examples;
use super::strangers::{Answer, Finance, actions};
use super::*;
use crate::oauth::authorize::tests::count;
use crate::orgs::tests::address;
use crate::sign_in::write_email;

const DRAFT: &str = "ana/more-bonds";
/// What only a person of `acme` can read.
const SECRETS: [&str; 7] = [
    ANA,
    "Money course",
    "Too fast.",
    "Say who speaks.",
    "The interest is on 100.",
    "The coupon is 5.",
    "acme/coupon",
];

/// The project `finance` of `acme`, and `beta`, an organization that Carl made. Carl is also an install admin. `beta` has a project `finance` too, with
/// nothing in it.
struct Two {
    finance: Finance,
    link_id: String,
    film: Film,
    /// The run of the build of the draft.
    build: i64,
    issue: String,
    comment: String,
}

impl Two {
    async fn new() -> Self {
        let finance = Finance::new().await;
        let install = &finance.install;
        install.has_cdn_file().await;
        install.agent().await;
        let rename = json!({
            "address": "finance", "name": "Money course", "newAddress": "finance", "back": "/acme",
        });
        assert_eq!(install.act("project/rename", rename).await.0, StatusCode::SEE_OTHER);
        let film = finance.film().await;
        let build = install.run("finance", &finance.draft).await;
        install.spoke("ana", Some(build), "acme/coupon", "The coupon is 5.", 4100).await;
        let link_id = finance.link_id("bonds").await;
        let database = &install.server.store.database;
        let one = async |query: &'static str| {
            sqlx::query_scalar::<_, String>(query).fetch_one(database).await.unwrap()
        };
        let issue = one("SELECT id FROM issues").await;
        let comment = one("SELECT id FROM draft_comments").await;

        let server = &install.server;
        let carl = PersonId::of("carl".to_owned());
        server.add_person("carl", "carl@example.com").await;
        // Each new person joins `acme`.
        install.sql("DELETE FROM members WHERE person = 'carl'").await;
        server.add_sign_in("carl", Some("carl")).await;
        server.add_agent("carl", "carl").await;
        // Dora is as Carl, but the config does not name her: only Carl is an install admin.
        server.add_person("dora", "dora@example.com").await;
        install.sql("DELETE FROM members WHERE person = 'dora'").await;
        server.add_sign_in("dora", Some("dora")).await;
        assert!(server.create_org(&address("beta"), "Beta", &carl).await.unwrap());
        let beta = server.org("beta").await.id;
        let address = Address::parse("finance").unwrap();
        assert!(server.create_project(&beta, &address, "Empty", Actor::web(&carl)).await.unwrap());
        Self { finance, link_id, film, build, issue, comment }
    }

    /// Each id of a thing of `acme`, and an id of the same form that nothing has.
    fn ids(&self) -> Vec<(String, String)> {
        let finance = &self.finance;
        let ids = [
            &finance.main,
            &finance.draft,
            &finance.site,
            &finance.draft_site,
            &self.link_id,
            &self.issue,
            &self.comment,
        ];
        let none = |id: &String| {
            let first = if id.starts_with('0') { "1" } else { "0" };
            (id.clone(), format!("{first}{}", &id[1..]))
        };
        let person = |id: &str| format!(r#""person":"{id}""#);
        ids.into_iter()
            .map(none)
            .chain([
                (DRAFT.to_owned(), "ana/none-bonds".to_owned()),
                (person("ana"), person("eve")),
                (self.film.run.to_string(), "999999998".to_owned()),
                (self.film.id.to_string(), "999999996".to_owned()),
                (self.build.to_string(), "999999997".to_owned()),
            ])
            .collect()
    }

    /// `text` with the ids of `ids` that nothing has.
    fn with_no_ids(&self, text: &str) -> String {
        // The address of the page Narration repeats the person of the question.
        let text = text.replace("person=ana", "person=eve");
        self.ids().iter().fold(text, |text, (id, none)| text.replace(id, none))
    }

    /// The answer to `asked`, a question to `beta`, has nothing of `acme` but what the question has.
    fn has_nothing(&self, asked: &str, answer: &str) {
        let ids = self.ids();
        // The page Narration gives back the person of its query.
        let asked = &asked.replace("person=ana", r#""person":"ana""#);
        // The two have these words of a project with nothing.
        let ids = ids.iter().map(|(id, _)| &**id).filter(|id| !asked.contains(id));
        for secret in SECRETS.into_iter().chain(ids) {
            assert!(!answer.contains(secret), "{asked} gives {secret}: {answer}");
        }
    }

    /// Each row of `acme`: those with its id, with the id of its project, of a thing of it or of Ana.
    async fn rows(&self) -> Vec<String> {
        let database = &self.finance.install.server.store.database;
        let acme = self.finance.install.server.acme().await;
        let tables = "SELECT tablename::TEXT FROM pg_tables WHERE schemaname = 'public' ORDER BY 1";
        let tables: Vec<String> = sqlx::query_scalar(tables).fetch_all(database).await.unwrap();
        let mut rows = Vec::new();
        for table in tables {
            let of_table = format!(r#"SELECT to_json(t)::TEXT FROM "{table}" t ORDER BY 1"#);
            let of_table = sqlx::query_scalar(sqlx::AssertSqlSafe(of_table));
            let of_table: Vec<String> = of_table.fetch_all(database).await.unwrap();
            let of_acme = of_table.into_iter().filter(|row| {
                let ids = [acme.key(), self.finance.project.as_str(), &self.issue, &self.comment];
                ids.iter().any(|id| row.contains(id)) || row.contains(r#":"ana""#)
            });
            rows.extend(of_acme.map(|row| format!("{table} {row}")));
        }
        assert!(rows.len() > 20, "{rows:?}");
        rows
    }

    /// The answer to a request with the cookies `cookies` and the bearer token `token`.
    async fn ask(
        &self,
        method: &Method,
        path: &str,
        cookies: &str,
        token: Option<&str>,
        body: &str,
    ) -> Answer {
        let request = Request::builder()
            .method(method)
            .uri(path)
            .header(header::HOST, "app.test")
            .header(header::ORIGIN, "http://app.test")
            .header(header::COOKIE, cookies)
            .header(header::ACCEPT, "application/json, text/event-stream")
            .header(header::CONTENT_TYPE, "application/json");
        let request = match token {
            Some(token) => request.header(header::AUTHORIZATION, format!("Bearer {token}")),
            None => request,
        };
        self.finance.install.answered(request.body(Body::from(body.to_owned())).unwrap()).await
    }

    /// The example of a row in `org`.
    fn path(&self, org: &str, name: Name) -> String {
        let examples = Examples {
            finance: &self.finance,
            org,
            address: "finance",
            link_id: &self.link_id,
            download: self.film.id,
        };
        let (path, _) = examples.of(name);
        // The queries that ask for more than the page of the link.
        let query = match name {
            Name::GIT => "?service=git-upload-pack",
            Name::WATCH | Name::REVISION_VIDEO | Name::VERSION_VIDEO | Name::ISSUES => {
                "?view=closed"
            }
            Name::ACTIVITY => "?view=all",
            // Carl is the owner of `beta`, so the filter of a person works for him.
            Name::NARRATION => "?person=ana",
            // An organization admin sees each email of the install (ADR 65), also that of Ana.
            Name::KNOWN_EMAILS => "?q=dora",
            _ => "",
        };
        format!("{path}{query}")
    }

    /// Arguments for each tool, about the things of `acme`.
    fn inputs(&self) -> Vec<(&'static str, Value)> {
        let of_project = json!({ "address": "acme/finance" });
        let of_draft = |more: Value| {
            let mut input = json!({ "address": "acme/finance", "branch": DRAFT });
            input.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
            input
        };
        let link = format!("http://app.test/acme/v/{}", self.link_id);
        let revision =
            "http://app.test/acme/projects/finance/revisions/1/videos/bonds/ana/more-bonds";
        vec![
            ("list", json!({})),
            ("voices", json!({})),
            ("project", of_project.clone()),
            ("draft", of_draft(json!({}))),
            ("remote", of_project.clone()),
            ("show", json!({ "links": [link, revision] })),
            ("watch", json!({ "link": link })),
            ("retry", json!({ "run": self.build })),
            ("stop", json!({ "run": self.build })),
            ("run", json!({ "run": self.build })),
            ("stop", json!({ "run": self.film.run })),
            ("errors", json!({ "run": self.build })),
            ("warnings", json!({ "run": self.build })),
            ("export", json!({ "link": link })),
            ("download", json!({ "id": self.film.id })),
            ("issues", of_project),
            ("fixes", of_draft(json!({ "issues": [self.issue] }))),
            ("comments", of_draft(json!({}))),
            ("answer", of_draft(json!({ "comment": self.comment, "text": "Done." }))),
            ("write_comment", of_draft(json!({ "text": "Say it again." }))),
            ("write_issue", json!({ "link": link, "text": "Slow.", "seconds": 3 })),
            ("archive", json!({ "address": "acme/finance", "id": self.issue })),
            ("make_narration_url", json!({ "org": "acme" })),
        ]
    }

    /// The JSON-RPC answer of the MCP server to Carl.
    async fn calls(&self, method: &str, params: &Value) -> String {
        let call = json!({ "jsonrpc": "2.0", "id": 1, "method": method, "params": params });
        let call = call.to_string();
        let answer = self.ask(&Method::POST, "/mcp", "", Some("carl"), &call).await;
        assert_eq!(answer.status, StatusCode::OK, "{call}: {answer:?}");
        answer.body
    }
}

/// The cookie of Carl, and that of Ana.
const CARL: &str = "aula-session=carl";
const ANAS: &str = "aula-session=ana";
const DORAS: &str = "aula-session=dora";
/// The link to the Install Admin Panel in the top bar of a page, there and not there: in JSON, and in the JSON of an HTML attribute.
const PANEL: [[&str; 2]; 2] = [
    [r#""installAdmin":true"#, r#""installAdmin":false"#],
    ["&quot;installAdmin&quot;:true", "&quot;installAdmin&quot;:false"],
];
/// The rows of no organization. A new row here is a link that says nothing of an organization, so the test below does not ask for
/// it: ADR 77 says why it has none.
const OF_NO_ORG: [Name; 21] = [
    Name::ORGS,
    Name::CREATE_ORG,
    Name::SIGN_OUT,
    Name::HEALTH,
    Name::APP_FILE,
    Name::CDN_FILE,
    Name::LOGIN,
    Name::CALLBACK,
    Name::AUTHORIZE,
    Name::OAUTH_SERVER,
    Name::OAUTH_RESOURCE,
    Name::REGISTER,
    Name::TOKEN,
    Name::MCP,
    Name::PLAYER_FILE,
    Name::INSTALL_SETTINGS,
    Name::INSTALL_ORGS,
    Name::INSTALL_PEOPLE,
    Name::INSTALL_ACTIVITY,
    Name::SAVE_INSTALL_SETTINGS,
    Name::SET_OWNER,
];

#[tokio::test(flavor = "multi_thread")]
async fn each_row_gives_a_person_only_what_is_in_their_organizations() {
    let two = Two::new().await;
    for visibility in ["public-listed", "private"] {
        two.finance.set(visibility).await;
        let before = two.rows().await;
        for route in ROUTES {
            if !route.path.starts_with("/{org}") {
                assert!(!route.path.contains("{org}"), "{}", route.path);
                assert!(OF_NO_ORG.contains(&route.name), "{:?}", route.name);
                continue;
            }
            let get = route.methods.contains(&Method::GET) || route.name == Name::GIT;
            let method = if get { Method::GET } else { Method::POST };
            let asks = async |path: &str, cookies: &str, token: Option<&str>| {
                two.ask(&method, path, cookies, token, "0").await
            };
            let (acme, beta) = (two.path("acme", route.name), two.path("beta", route.name));

            // In the organization of the other, a person gets what a person with no sign-in gets, or the 404 of a page that does
            // not exist.
            for (path, cookie) in [(&acme, CARL), (&beta, ANAS)] {
                let (stranger, answer) =
                    (asks(path, "", None).await, asks(path, cookie, None).await);
                let none = path.replacen("/acme", "/none", 1).replacen("/beta", "/none", 1);
                if answer.status == StatusCode::OK {
                    // The top bar has the person.
                    assert_eq!(stranger.status, StatusCode::OK, "{path}: {answer:?}");
                } else {
                    let missing = asks(&none, cookie, None).await;
                    let same = |answer: &Answer| (answer.status, answer.body.clone());
                    let known = [same(&stranger), same(&missing)].contains(&same(&answer));
                    assert!(known, "{path}: {answer:?}, {stranger:?}, {missing:?}");
                }
            }
            // An install admin gets what another person who is not a member gets. Only the menu of his profile has more.
            let (carl, dora) = (asks(&acme, CARL, None).await, asks(&acme, DORAS, None).await);
            let as_dora = carl.body.replace("carl@example.com", "dora@example.com");
            let as_dora = PANEL.iter().fold(as_dora, |body, [on, off]| body.replace(on, off));
            assert_eq!((carl.status, as_dora), (dora.status, dora.body), "{acme}");
            for (path, token) in [(&acme, "carl"), (&beta, "ana")] {
                let wrong = asks(path, "", Some("wrong")).await;
                assert_eq!(asks(path, "", Some(token)).await, wrong, "{path}: {token}");
            }

            // In his organization, Carl gets nothing of the other, also with an id of it: it is as an id that nothing has.
            let answer = asks(&beta, CARL, None).await;
            two.has_nothing(&beta, &answer.body);
            let ghost = asks(&two.with_no_ids(&beta), CARL, None).await;
            assert_eq!(answer.status, ghost.status, "{beta}: {answer:?}");
            assert_eq!(two.with_no_ids(&answer.body), ghost.body, "{beta}");
        }
        assert_eq!(two.rows().await, before);
    }
}

/// An organization that is not there, and one that shows nothing, are the same for a stranger.
#[tokio::test(flavor = "multi_thread")]
async fn nobody_learns_that_an_organization_is_there() {
    let two = Two::new().await;
    for name in ROUTES.iter().filter(|row| row.path.starts_with("/{org}")).map(|row| row.name) {
        let get = ROUTES.iter().any(|row| {
            row.name == name && (row.methods.contains(&Method::GET) || name == Name::GIT)
        });
        let method = if get { Method::GET } else { Method::POST };
        let (acme, none) = (two.path("acme", name), two.path("none", name));
        for cookies in ["", CARL] {
            let there = two.ask(&method, &acme, cookies, None, "{}").await;
            let missing = two.ask(&method, &none, cookies, None, "{}").await;
            let named = |answer: &Answer| {
                format!("{answer:?}")
                    .replace("none/", "acme/")
                    .replace("/none", "/acme")
                    .replace("%2Fnone", "%2Facme")
            };
            assert_eq!(named(&there), named(&missing), "{acme}, {cookies}");
        }
    }

    // A site of another organization is as one that does not exist, also in the organization of the person.
    let site = two.path("acme", Name::SITE_FILE);
    let paths = [two.with_no_ids(&site), two.path("beta", Name::SITE_FILE), site];
    for path in &paths {
        let answer = two.ask(&Method::GET, path, CARL, None, "").await;
        assert_eq!(
            (answer.status, &*answer.body),
            (StatusCode::NOT_FOUND, "not found\n"),
            "{path}"
        );
        let stranger = two.ask(&Method::GET, path, "", None, "").await;
        assert_eq!(stranger.status, StatusCode::FORBIDDEN, "{path}");
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn no_action_reads_or_changes_a_thing_of_another_organization() {
    let two = Two::new().await;
    let (main, draft) = (&two.finance.main, &two.finance.draft);
    let back = "/beta";
    let of_run = json!({ "run": two.build, "back": back });
    let of_draft = |more: Value| {
        let mut body = json!({ "address": "finance", "branch": DRAFT });
        body.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
        body
    };
    let bodies = [
        ("org/rename", json!({ "address": "beta", "name": "Beta", "back": back })),
        ("project/create", json!({ "address": "new", "name": "New" })),
        (
            "project/visibility",
            json!({ "address": "finance", "visibility": "public-listed", "back": back }),
        ),
        ("draft/rename", of_draft(json!({ "name": "A" }))),
        ("draft/publish", of_draft(json!({ "commit": draft }))),
        ("draft/close", of_draft(json!({ "commit": draft }))),
        (
            "issue/write",
            json!({ "address": "finance", "localId": "bonds", "commit": main, "back": back,
                "chapter": "one", "number": 1, "text": "Slow." }),
        ),
        (
            "issue/close",
            json!({ "address": "finance", "issue": two.issue, "text": "No.", "back": back }),
        ),
        (
            "comment/write",
            of_draft(json!({ "commit": draft, "place": null, "text": "Again.", "back": back })),
        ),
        (
            "comment/answer",
            of_draft(json!({ "comment": two.comment, "text": "Done.", "back": back })),
        ),
        (
            "comment/change",
            of_draft(
                json!({ "comment": two.comment, "text": "Done.", "does": "close", "back": back }),
            ),
        ),
        ("people/role", json!({ "person": "ana", "role": "writer" })),
        ("people/invite", json!({ "email": "new@example.com", "role": "reader" })),
        ("people/cancel-invitation", json!({ "email": "new@example.com", "back": back })),
        ("people/remove", json!({ "person": "ana", "back": back })),
        ("org/leave", json!({})),
        ("org/transfer", json!({ "person": "ana" })),
        ("org/auto-join", json!({ "role": "reader" })),
        ("run/retry", of_run.clone()),
        ("run/stop", of_run.clone()),
        ("run/move-to-top", of_run),
        ("code-mode", json!({ "codeMode": true, "back": back })),
        (
            "project/rename",
            json!({ "address": "finance", "name": "A", "newAddress": "a", "back": back }),
        ),
        ("project/archive", json!({ "address": "a" })),
    ];
    let known: BTreeSet<_> = bodies.iter().map(|(action, _)| (*action).to_owned()).collect();
    assert_eq!(known, actions().into_iter().collect());

    let before = two.rows().await;
    for (action, body) in bodies {
        let body = body.to_string();
        let asks = async |org: &str, cookies: &str, body: &str| {
            let path = format!("/{org}/actions/{action}");
            two.ask(&Method::POST, &path, cookies, None, body).await
        };
        let (there, none) = (asks("acme", CARL, &body).await, asks("none", CARL, &body).await);
        assert_eq!(there, none, "{action}");
        let answer = asks("beta", CARL, &body).await;
        let wrong = asks("beta", CARL, "0").await;
        assert_ne!(answer, wrong, "{action} does not have this body");
        two.has_nothing(&body, &answer.body);
        let ghost = two.with_no_ids(&body);
        if ghost != body {
            let ghost = asks("beta", CARL, &ghost).await;
            assert_eq!(answer.status, ghost.status, "{action}: {answer:?}");
            assert_eq!(two.with_no_ids(&answer.body), ghost.body, "{action}");
        }
    }
    assert_eq!(two.rows().await, before);
}

#[tokio::test(flavor = "multi_thread")]
async fn no_tool_reads_or_changes_a_thing_of_another_organization() {
    let two = Two::new().await;
    let inputs = two.inputs();
    let list = two.calls("tools/list", &json!({})).await;
    let list = list.lines().map(|line| line.strip_prefix("data: ").unwrap_or(line));
    let list = list.filter_map(|line| serde_json::from_str::<Value>(line).ok()).next_back();
    let list = list.unwrap()["result"]["tools"].take();
    let tools = list.as_array().unwrap().iter().map(|tool| tool["name"].as_str().unwrap());
    let known: BTreeSet<_> = inputs.iter().map(|(tool, _)| *tool).collect();
    assert_eq!(known, tools.collect());

    let before = two.rows().await;
    for (tool, input) in inputs {
        let input = input.to_string();
        // The link of the other organization, and the same link in this one.
        for input in BTreeSet::from([input.clone(), input.replace("acme/", "beta/")]) {
            let calls = async |input: &str| {
                let arguments = serde_json::from_str::<Value>(input).unwrap();
                two.calls("tools/call", &json!({ "name": tool, "arguments": arguments })).await
            };
            let answer = calls(&input).await;
            two.has_nothing(&input, &answer);
            let ghost = two.with_no_ids(&input);
            if ghost != input {
                assert!(answer.contains(r#""isError":true"#), "{tool} {input}: {answer}");
                assert_eq!(two.with_no_ids(&answer), calls(&ghost).await, "{tool} {input}");
            }
        }
    }
    assert_eq!(two.rows().await, before);
}

/// A person in two organizations has one account, with a role in each one.
#[tokio::test(flavor = "multi_thread")]
async fn a_person_can_be_in_two_organizations() {
    let finance = Finance::new().await;
    let install = &finance.install;
    install.agent().await;
    assert!(
        install
            .server
            .create_org(&address("beta"), "Beta", &PersonId::of("bruno".to_owned()))
            .await
            .unwrap()
    );
    install.sql("INSERT INTO members (org, person, role) SELECT org, 'ana', 'writer' FROM org_addresses WHERE address = 'beta'").await;
    // A link id is of one project of an organization, so the same one opens a video in each organization.
    let link_id = finance.link_id("bonds").await;
    let copy = finance.copies("beta", "finance", |_| None).await;
    for (org, site) in [("acme", &finance.site), ("beta", &copy)] {
        let (_, props) = install.page(&format!("/{org}/v/{link_id}")).await;
        assert_eq!(props["frame"], format!("http://app.test/{org}/s/{site}/bonds/"));
    }

    // Ana is the owner of the first one, and a writer in the other.
    let private = json!({ "address": "finance", "visibility": "private", "back": "/" }).to_string();
    for (org, status) in [("acme", StatusCode::SEE_OTHER), ("beta", StatusCode::FORBIDDEN)] {
        let request = Request::post(format!("/{org}/actions/project/visibility"))
            .header(header::HOST, "app.test")
            .header(header::ORIGIN, "http://app.test")
            .header(header::COOKIE, ANAS)
            .header(header::CONTENT_TYPE, "application/json");
        let answer = install.answered(request.body(Body::from(private.clone())).unwrap()).await;
        assert_eq!(answer.status, status, "{org}: {answer:?}");
    }

    // Each tool names the organization.
    let (component, props) = install.page("/").await;
    assert_eq!(component, "Orgs");
    assert_eq!([&props["orgs"][0]["name"], &props["orgs"][1]["name"]], ["ACME", "Beta"]);
    assert_eq!(props["canCreate"], json!(false));
    let list = install.tool("list", json!({})).await["content"][0]["text"].take();
    let list = list.as_str().unwrap();
    assert!(list.contains("(acme/finance)") && list.contains("(beta/finance)"), "{list}");
    for (address, why) in [
        ("finance", "finance has no organization: write acme/finance or beta/finance"),
        (
            "none/finance",
            "the person is in no organization none. The organizations of the person: acme, beta",
        ),
    ] {
        for tool in ["remote", "issues"] {
            let answer = install.tool(tool, json!({ "address": address })).await;
            assert_eq!(answer["isError"], true, "{answer}");
            let text = answer["content"][0]["text"].as_str().unwrap();
            assert!(text.ends_with(why), "{text}");
        }
    }
}

/// The install of a team, and one where each person makes an organization.
#[tokio::test(flavor = "multi_thread")]
async fn a_new_person_joins_the_organization_or_makes_one() {
    let create = |address: &str| json!({ "address": address, "name": "Beta" });
    let team = Install::new().await;
    team.sign_in("bruno").await;
    let asks = async |install: &Install, person: &str, path: &str, body: Option<Value>| {
        let request = Request::builder()
            .method(if body.is_some() { Method::POST } else { Method::GET })
            .uri(path)
            .header(header::HOST, "app.test")
            .header(header::ORIGIN, "http://app.test")
            .header(header::COOKIE, format!("aula-session={person}"))
            .header(header::CONTENT_TYPE, "application/json")
            .header("x-inertia", "true")
            .header("x-inertia-version", "1.10.0");
        let body = body.map_or_else(Body::empty, |body| Body::from(body.to_string()));
        install.answered(request.body(body).unwrap()).await
    };
    let moves = |answer: &Answer| answer.header("location").map(str::to_owned);
    // The home page is the list, also with one organization.
    let (component, props) = team.page_of("bruno", "/").await;
    let only = json!([{ "address": "acme", "name": "ACME", "projects": [], "projectCount": 0 }]);
    assert_eq!((&*component, &props["orgs"], &props["canCreate"]), ("Orgs", &only, &json!(false)));
    let refused = asks(&team, "bruno", "/actions/org/create", Some(create("beta"))).await;
    assert_eq!(refused.status, StatusCode::FORBIDDEN, "{refused:?}");
    // A person who is in none cannot make one, and the tools say so.
    team.agent().await;
    team.sql("DELETE FROM members").await;
    let answer = team.tool("list", json!({})).await;
    let text = answer["content"][0]["text"].as_str().unwrap();
    assert!(text.contains("an install admin can turn on People can make organizations"), "{text}");

    let open = Install::with_no_org(|settings| {
        settings.can_create_orgs = true;
        settings.mcp_tool_calls_per_person_per_hour = MANY;
    })
    .await;
    open.agent().await;
    open.sign_in("bruno").await;
    let (component, props) = open.page("/").await;
    assert_eq!(
        (&*component, &props["orgs"], &props["canCreate"]),
        ("Orgs", &json!([]), &json!(true))
    );
    let answer = open.tool("list", json!({})).await;
    let text = answer["content"][0]["text"].as_str().unwrap();
    assert!(text.ends_with("http://app.test/"), "{text}");
    for (address, why) in [("mcp", "uses the address mcp itself"), ("A b", "address")] {
        let answer = asks(&open, "ana", "/actions/org/create", Some(create(address))).await;
        assert!(answer.body.contains(why), "{answer:?}");
    }
    let made = asks(&open, "ana", "/actions/org/create", Some(create("beta"))).await;
    assert_eq!(moves(&made).as_deref(), Some("/beta"), "{made:?}");
    let taken = asks(&open, "bruno", "/actions/org/create", Some(create("beta"))).await;
    assert!(taken.body.contains("Another organization has this address."), "{taken:?}");
    let project = json!({ "address": "finance", "name": "Finance" });
    let made = asks(&open, "ana", "/beta/actions/project/create", Some(project)).await;
    assert_eq!(moves(&made).as_deref(), Some("/beta/projects/finance"), "{made:?}");
    let (_, props) = open.page("/beta").await;
    assert_eq!(&props["orgName"], &json!("Beta"));
    // A narration URL is only for a member.
    for (person, refused) in [("ana", false), ("bruno", true)] {
        let answer = open.tool_of(person, "make_narration_url", json!({ "org": "beta" })).await;
        assert_eq!(answer["isError"], refused, "{answer}");
    }
    let other = asks(&open, "bruno", "/beta", None).await;
    assert_eq!(other.status, StatusCode::NOT_FOUND, "{other:?}");
}

#[tokio::test(flavor = "multi_thread")]
async fn each_old_address_of_an_organization_works() {
    let install = Install::with_no_org(|settings| {
        settings.mcp_tool_calls_per_person_per_hour = MANY;
        settings.git_tokens_per_person_per_hour = MANY;
    })
    .await;
    install.sign_in("bruno").await;
    assert!(install.server.create_org(&address("acme"), "Acme", &ana()).await.unwrap());
    install.sql("INSERT INTO members (org, person, role) SELECT org, 'bruno', 'writer' FROM org_addresses WHERE address = 'acme'").await;
    let finance = Finance::of(install).await;
    let install = &finance.install;
    install.agent().await;
    finance.set("public-listed").await;
    let link_id = finance.link_id("bonds").await;
    let rename = |address: &str| json!({ "address": address, "name": "Videos", "back": "/acme" });
    let (status, _) = install.act_of("bruno", "org/rename", rename("videos")).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    assert_eq!(
        install.act("org/rename", rename("videos")).await,
        (StatusCode::SEE_OTHER, json!("/acme"))
    );
    let (_, props) = install.page("/videos").await;
    assert_eq!((&props["org"], &props["orgName"]), (&json!("videos"), &json!("Videos")));

    let read = async |path: &str, cookie: &str| {
        let request =
            Request::get(path).header(header::HOST, "app.test").header(header::COOKIE, cookie);
        install.answered(request.body(Body::empty()).unwrap()).await
    };
    // A page moves to the main address.
    for (path, cookies) in [
        ("", &[ANAS][..]),
        ("/projects/finance", &[ANAS, ""]),
        (&format!("/v/{link_id}"), &[ANAS, ""]),
    ] {
        for cookie in cookies {
            let moved = read(&format!("/acme{path}"), cookie).await;
            assert_eq!(moved.header("location"), Some(&*format!("/videos{path}")), "{moved:?}");
            assert_eq!(read(&format!("/videos{path}"), cookie).await.status, StatusCode::OK);
        }
    }
    // A program does not follow a redirect each time.
    for path in
        [format!("/acme/embed/{link_id}"), format!("/acme/v/{link_id}/{}/bonds/", finance.site)]
    {
        assert_eq!(read(&path, "").await.status, StatusCode::OK, "{path}");
    }
    let remote = install.tool("remote", json!({ "address": "acme/finance" })).await;
    let remote = remote["content"][0]["text"].as_str().unwrap();
    assert!(remote.starts_with("Git URL: http://app.test/videos/git/finance.git\n"), "{remote}");
    let token = remote.split_once("Bearer ").unwrap().1.split_once('"').unwrap().0;
    let git = Request::get("/acme/git/finance.git/info/refs?service=git-upload-pack")
        .header(header::HOST, "app.test")
        .header(header::AUTHORIZATION, format!("Bearer {token}"));
    let git = install.answered(git.body(Body::empty()).unwrap()).await;
    assert!(git.body.starts_with("001e# service=git-upload-pack"), "{git:?}");

    // No other organization gets the old address.
    let bruno = PersonId::of("bruno".to_owned());
    assert!(!install.server.create_org(&address("acme"), "Other", &bruno).await.unwrap());
    let back = json!({ "address": "acme", "name": "Videos", "back": "/acme" });
    assert_eq!(install.act("org/rename", back).await.0, StatusCode::SEE_OTHER);
    assert_eq!(read("/videos", ANAS).await.header("location"), Some("/acme"));
}

/// The tools that a reader cannot use.
const OF_WRITERS: [&str; 6] = ["remote", "retry", "stop", "export", "fixes", "make_narration_url"];
/// The other tools. A new tool is in one of the two lists, or the test fails.
const OF_READERS: [&str; 15] = [
    "list",
    "voices",
    "project",
    "draft",
    "show",
    "watch",
    "run",
    "errors",
    "warnings",
    "download",
    "issues",
    "comments",
    "write_comment",
    "write_issue",
    "archive",
];

#[tokio::test(flavor = "multi_thread")]
async fn each_tool_refuses_a_role_that_cannot_use_it() {
    let two = Two::new().await;
    let install = &two.finance.install;
    let commit = json!({ "address": "acme/finance", "branch": DRAFT, "comment": two.comment,
        "text": "Done.", "commit": two.finance.draft });
    for role in [Role::Reader, Role::Writer, Role::Admin, Role::Owner] {
        install.server.gives("bruno", role).await;
        // To answer a comment is for each role. To close it with a commit is not.
        let more = [("answer", commit.clone(), true)];
        let all = two.inputs().into_iter().map(|(tool, input)| {
            assert!(tool == "answer" || OF_READERS.contains(&tool) != OF_WRITERS.contains(&tool));
            (tool, input, OF_WRITERS.contains(&tool))
        });
        for (tool, input, writes) in all.chain(more) {
            let answer = install.tool_of("bruno", tool, input).await;
            let text = answer["content"][0]["text"].as_str().unwrap();
            let refused = text.contains("The role Writer is necessary to")
                && text.contains("An organization admin can give it.");
            assert_eq!(refused, writes && role == Role::Reader, "{tool}, {role:?}: {text}");
            assert!(!text.contains("The role Admin"), "{tool}, {role:?}: {text}");
        }
    }
}

/// The keys of a writer work until an organization admin makes them a reader, with no new sign-in.
#[tokio::test(flavor = "multi_thread")]
async fn a_person_who_becomes_a_reader_stops_to_push_and_to_speak() {
    let finance = Finance::new().await;
    let install = &finance.install;
    install.agent().await;
    install.server.sets(|settings| settings.mcp_tool_calls_per_person_per_hour = MANY).await;
    let said = async |tool: &str, input: Value| {
        let answer = install.tool_of("bruno", tool, input).await;
        answer["content"][0]["text"].as_str().unwrap().to_owned()
    };
    let remote = said("remote", json!({ "address": "acme/finance" })).await;
    let token = remote.split_once("Bearer ").unwrap().1.split_once('"').unwrap().0;
    let url = said("make_narration_url", json!({ "org": "acme" })).await;
    let voices = url.lines().next().unwrap().strip_prefix("http://app.test").unwrap();
    let voices = format!("{voices}/voices");
    let asks = async |path: &str| {
        let request = Request::get(path)
            .header(header::HOST, "app.test")
            .header(header::AUTHORIZATION, format!("Bearer {token}"));
        install.answered(request.body(Body::empty()).unwrap()).await
    };
    let service = |name: &str| format!("/acme/git/finance.git/info/refs?service=git-{name}-pack");

    assert!(asks(&service("receive")).await.body.starts_with("001f# service=git-receive-pack"));
    // The install has no speech server. The URL works until there.
    assert_eq!(asks(&voices).await.status, StatusCode::BAD_GATEWAY);
    install.server.gives("bruno", Role::Reader).await;
    let push = asks(&service("receive")).await;
    assert!(
        push.body.contains("ERR The role Writer is necessary to push to a project."),
        "{push:?}"
    );
    // A reader still clones.
    assert!(asks(&service("upload")).await.body.starts_with("001e# service=git-upload-pack"));
    let voices = asks(&voices).await;
    assert_eq!(voices.status, StatusCode::GONE, "{voices:?}");
    assert!(voices.body.contains("The role Writer is necessary to use a narration URL."));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_transfer_makes_another_member_the_owner() {
    let install = Install::new().await;
    install.sign_in("bruno").await;
    install.sign_in("carl").await;
    install.sql("DELETE FROM members WHERE person = 'carl'").await;
    let give = async |by: &str, to: &str| {
        install.act_of(by, "org/transfer", json!({ "person": to })).await
    };
    let roles = async || -> Vec<(String, String, Option<String>)> {
        let rows = sqlx::query_as("SELECT person, role, role_by FROM members ORDER BY person");
        rows.fetch_all(&install.server.store.database).await.unwrap()
    };
    let row = |person: &str, role: &str, by: Option<&str>| {
        (person.to_owned(), role.to_owned(), by.map(str::to_owned))
    };
    let before = roles().await;
    let (_, props) = install.page("/acme/settings").await;
    assert_eq!(props["members"], json!([{ "id": "bruno", "email": BRUNO }]));
    // Not to herself, to a person who is not a member, or by a person who is not the owner.
    for (by, to, status) in [
        ("ana", "ana", StatusCode::NOT_FOUND),
        ("ana", "carl", StatusCode::NOT_FOUND),
        ("ana", "nobody", StatusCode::NOT_FOUND),
        ("bruno", "bruno", StatusCode::FORBIDDEN),
    ] {
        assert_eq!(give(by, to).await.0, status, "{by} to {to}");
        assert_eq!(roles().await, before);
    }
    assert_eq!(give("ana", "bruno").await, (StatusCode::SEE_OTHER, json!("/acme/people")));
    let after = [row("ana", "admin", Some("ana")), row("bruno", "owner", Some("ana"))];
    assert_eq!(roles().await, after);
    let (status, page) = give("ana", "ana").await;
    let why = "The role Owner is necessary to transfer the organization. The owner of the organization can transfer it.";
    assert_eq!((status, &page["props"]["message"]), (StatusCode::FORBIDDEN, &json!(why)));

    // The database has one owner of an organization, whatever the code does.
    let two = sqlx::raw_sql("UPDATE members SET role = 'owner' WHERE person = 'ana'");
    let two = two.execute(&install.server.store.database).await.unwrap_err();
    assert!(two.to_string().contains("members_owner"), "{two}");

    // Two transfers at the same time: one is made.
    install.sign_in("eve").await;
    let (one, two) = tokio::join!(give("bruno", "ana"), give("bruno", "eve"));
    let done = [&one, &two].into_iter().filter(|answer| answer.0 == StatusCode::SEE_OTHER).count();
    assert_eq!(done, 1, "{one:?}, {two:?}");
    let owners = roles().await.into_iter().filter(|(_, role, _)| role == "owner").count();
    assert_eq!(owners, 1);
}

#[tokio::test(flavor = "multi_thread")]
async fn each_person_who_signs_in_gets_the_role_of_the_setting() {
    let install = Install::with_no_org(|settings| settings.can_create_orgs = true).await;
    let server = &install.server;
    assert!(server.create_org(&address("acme"), "Acme", &ana()).await.unwrap());
    let role_of = async |person: &str| -> Option<String> {
        sqlx::query_scalar("SELECT role FROM members WHERE person = $1")
            .bind(person)
            .fetch_optional(&server.store.database)
            .await
            .unwrap()
    };
    let set = async |by: &str, role: Value| {
        install.act_of(by, "org/auto-join", json!({ "role": role })).await
    };

    // The install does not let organizations do it: the page has no such setting, and nobody sets it.
    let (_, props) = install.page("/acme/settings").await;
    assert_eq!(props["autoJoin"], json!(null));
    assert_eq!(set("ana", json!("reader")).await.0, StatusCode::FORBIDDEN);
    server.sets(|settings| settings.can_auto_join = true).await;
    let (_, props) = install.page("/acme/settings").await;
    assert_eq!(props["autoJoin"], json!({ "role": null }));
    install.sign_in("bruno").await;
    assert_eq!(role_of("bruno").await, None);

    let there = (StatusCode::SEE_OTHER, json!("/acme/settings"));
    for (person, role) in [("bruno", "reader"), ("carl", "writer"), ("dora", "admin")] {
        assert_eq!(set("ana", json!(role)).await, there);
        server.add_person(person, &format!("{person}@example.com")).await;
        assert_eq!(role_of(person).await.as_deref(), Some(role));
        if person != "bruno" {
            install.sign_in(person).await;
        }
    }
    // A member keeps their role.
    server.add_person("bruno", BRUNO).await;
    assert_eq!(role_of("bruno").await.as_deref(), Some("reader"));
    assert_eq!(role_of("ana").await.as_deref(), Some("owner"));
    // Nobody joins as the owner. An organization admin changes the setting, and a writer does not.
    assert_eq!(set("ana", json!("owner")).await.0, StatusCode::BAD_REQUEST);
    assert_eq!(set("carl", json!("admin")).await.0, StatusCode::FORBIDDEN);
    assert_eq!(set("dora", json!("writer")).await, there);

    // The install turns it off: nobody joins, and an admin does not see the setting. It keeps its value.
    server.sets(|settings| settings.can_auto_join = false).await;
    install.sign_in("eve").await;
    assert_eq!(role_of("eve").await, None);
    let (_, props) = install.page_of("dora", "/acme/settings").await;
    assert_eq!(props["autoJoin"], json!(null));
    server.sets(|settings| settings.can_auto_join = true).await;
    server.add_person("eve", "eve@example.com").await;
    assert_eq!(role_of("eve").await.as_deref(), Some("writer"));
}

/// The members of the organization `org` and their roles, in the order of their ids.
async fn members(install: &Install, org: &str) -> Vec<String> {
    let members = "SELECT person || ' ' || role FROM members JOIN org_addresses USING (org)
                   WHERE address = $1 ORDER BY person";
    sqlx::query_scalar(members).bind(org).fetch_all(&install.server.store.database).await.unwrap()
}

/// What each person did, newest first, on the page of Ana.
async fn done(install: &Install) -> Vec<String> {
    let (_, props) = install.page("/acme/activity?view=all").await;
    let items = props["activity"]["items"].as_array().unwrap();
    let text = |row: &Value| format!("{} {}", row["person"].as_str().unwrap(), text_of_action(row));
    items.iter().map(text).collect()
}

/// The first sign-in of a person is not complete when an organization admin invites them.
#[tokio::test(flavor = "multi_thread")]
async fn an_invitation_waits_for_a_sign_in_with_its_email() {
    let install = Install::new().await;
    let server = &install.server;
    server.sets(|settings| settings.can_auto_join = false).await;
    let mut change = server.store.database.begin().await.unwrap();
    let dora = PersonId::of("dora".to_owned());
    write_email(&mut change, &dora, "dora@example.com").await.unwrap();
    let body = json!({ "email": "dora@example.com", "role": "reader" });
    let commit = async {
        tokio::time::sleep(Duration::from_millis(200)).await;
        change.commit().await.unwrap();
    };
    let (invited, ()) = tokio::join!(install.act("people/invite", body), commit);
    assert_eq!(invited.0, StatusCode::SEE_OTHER);
    assert_eq!(members(&install, "acme").await, ["ana owner", "dora reader"]);
    assert_eq!(count(server, "invitations").await, 0);
}

/// The emails that the dialog of an invitation suggests: those of the install, but not those of the organization.
#[tokio::test(flavor = "multi_thread")]
async fn an_admin_gets_the_known_emails_that_are_not_in_the_organization() {
    const KNOWN: &str = "/acme/people/known-emails";
    let install = Install::new().await;
    for person in ["bruno", "carl", "dora"] {
        install.sign_in(person).await;
    }
    // Carl and Dora are only in `beta`, which invited two emails. `acme` invited one of these too.
    install
        .sql(
            "DELETE FROM members WHERE person IN ('carl', 'dora');
             INSERT INTO orgs (id, name) VALUES ('beta', 'Beta');
             INSERT INTO members (org, person, role) VALUES ('beta', 'carl', 'owner'), ('beta', 'dora', 'reader');
             INSERT INTO invitations (org, email, role, invited_by, invited_at)
             SELECT 'beta', email, 'reader', 'carl', now() FROM unnest(ARRAY['eve@other.test', 'zoe@other.test']) email;
             INSERT INTO invitations (org, email, role, invited_by, invited_at)
             SELECT id, 'zoe@other.test', 'reader', 'ana', now() FROM orgs WHERE name = 'ACME'",
        )
        .await;
    let emails = async |query: &str| -> Value {
        let (status, body) = install.get(&format!("{KNOWN}{query}")).await;
        assert_eq!(status, StatusCode::OK);
        serde_json::from_slice::<Value>(&body).unwrap()["emails"].take()
    };
    // Not Ana and Bruno, who are members, and not Zoe, who is invited.
    assert_eq!(emails("").await, json!(["carl@example.com", "dora@example.com", "eve@other.test"]));
    assert_eq!(emails("?q=Dora%40EX").await, json!(["dora@example.com"]));
    assert_eq!(emails("?q=ana").await, json!([]));
    assert_eq!(emails("?q=zoe").await, json!([]));

    // The list has a limit.
    install
        .sql("INSERT INTO people (id, email) SELECT 'p' || n, 'p' || n || '@many.test' FROM generate_series(1, 9) n")
        .await;
    let many: Vec<_> = (1..=8).map(|n| format!("p{n}@many.test")).collect();
    assert_eq!(emails("?q=many").await, json!(many));
}

#[tokio::test(flavor = "multi_thread")]
async fn an_invited_person_is_a_member_at_once_or_at_their_first_sign_in() {
    let install = Install::new().await;
    let server = &install.server;
    server.sets(|settings| settings.can_auto_join = false).await;
    install.sign_in("carl").await;
    let there = (StatusCode::SEE_OTHER, json!("/acme/people"));
    let invite = async |email: &str, role: &str| {
        install.act("people/invite", json!({ "email": email, "role": role })).await
    };
    let rows = async || {
        let (_, props) = install.page("/acme/people").await;
        let rows = props["people"]["items"].as_array().unwrap().clone();
        let row = |row: &Value| {
            let is = if row["id"].is_null() { "invited" } else { "member" };
            let by = row["roleSet"]["person"].as_str().unwrap_or("nobody");
            format!(
                "{} {is} {} {by}",
                row["email"].as_str().unwrap(),
                row["role"].as_str().unwrap()
            )
        };
        rows.iter().map(row).collect::<Vec<_>>()
    };
    let ana = format!("{ANA} member owner nobody");

    // Carl has an account. Dora has none. An email has no upper case, and a second invitation has another role.
    assert_eq!(invite("Carl@Example.com ", "admin").await, there);
    assert_eq!(invite("dora@example.com", "reader").await, there);
    assert_eq!(invite("DORA@example.com", "writer").await, there);
    let carl = format!("carl@example.com member admin {ANA}");
    let dora = format!("dora@example.com invited writer {ANA}");
    assert_eq!(rows().await, [&*ana, &carl, &dora]);

    let refused = async |email: &str, role: &str| {
        let (_, page) = invite(email, role).await;
        page["props"]["errors"]["email"].as_str().unwrap_or_default().to_owned()
    };
    let member = "carl@example.com is a member. Change the role in the list.";
    assert_eq!(refused("CARL@example.com", "reader").await, member);
    for wrong in ["", "dora", "@example.com", "dora@", "dora b@example.com"] {
        assert_eq!(refused(wrong, "reader").await, "Write an email.", "{wrong}");
    }
    assert_eq!(invite("eve@example.com", "owner").await.0, StatusCode::BAD_REQUEST);
    assert_eq!(rows().await, [&*ana, &carl, &dora]);

    // The role of the invitation wins over that of the setting, and the invitation is used one time.
    server.sets(|settings| settings.can_auto_join = true).await;
    install.sql("UPDATE orgs SET auto_join = 'admin'").await;
    install.sign_in("dora").await;
    assert_eq!(members(&install, "acme").await, ["ana owner", "carl admin", "dora writer"]);
    assert_eq!(rows().await, [&*ana, &carl, &dora.replace("invited", "member")]);

    // A person with a cancelled invitation does not join. The invitation of another organization stays.
    let owner = PersonId::of("ana".to_owned());
    assert!(server.create_org(&address("beta"), "Beta", &owner).await.unwrap());
    install
        .sql(
            "INSERT INTO invitations (org, email, role, invited_by, invited_at)
             SELECT org, 'eve@example.com', 'writer', 'ana', now() FROM org_addresses WHERE address = 'beta'",
        )
        .await;
    server.sets(|settings| settings.can_auto_join = false).await;
    assert_eq!(invite("eve@example.com", "reader").await, there);
    let cancel = json!({ "email": "eve@example.com", "back": "/acme/people" });
    assert_eq!(install.act("people/cancel-invitation", cancel.clone()).await, there);
    let gone = install.act("people/cancel-invitation", cancel).await;
    assert_eq!(gone.0, StatusCode::NOT_FOUND);
    install.sign_in("eve").await;
    assert_eq!(members(&install, "acme").await, ["ana owner", "carl admin", "dora writer"]);
    assert_eq!(members(&install, "beta").await, ["ana owner", "eve writer"]);

    assert_eq!(
        done(&install).await,
        [
            "cancelled the invitation of eve@example.com",
            "invited eve@example.com as Reader",
            "invited dora@example.com as Writer",
            "invited dora@example.com as Reader",
            "invited carl@example.com as Admin",
        ]
        .map(|text| format!("{ANA} {text}"))
    );
}

/// The keys of a member end when they leave or an organization admin removes them. Only an invitation brings them back.
#[tokio::test(flavor = "multi_thread")]
async fn a_person_who_leaves_or_is_removed_loses_access_at_the_next_request() {
    let finance = Finance::new().await;
    let install = &finance.install;
    let server = &install.server;
    server.sets(|settings| settings.mcp_tool_calls_per_person_per_hour = MANY).await;
    let said = async |person: &str, tool: &str, input: Value| {
        let answer = install.tool_of(person, tool, input).await;
        answer["content"][0]["text"].as_str().unwrap().to_owned()
    };
    let project = json!({ "address": "acme/finance" });
    let there = (StatusCode::SEE_OTHER, json!("/acme/people"));
    let remove = json!({ "back": "/acme/people" });
    let remove = async |by: &str, person: &str| {
        let mut body = remove.clone();
        body["person"] = json!(person);
        install.act_of(by, "people/remove", body).await
    };
    for (person, action) in [("carl", "org/leave"), ("dora", "people/remove")] {
        install.sign_in(person).await;
        server.add_agent(person, person).await;
        let remote = said(person, "remote", project.clone()).await;
        let token = remote.split_once("Bearer ").unwrap().1.split_once('"').unwrap().0;
        let url = said(person, "make_narration_url", json!({ "org": "acme" })).await;
        let voices = url.lines().next().unwrap().strip_prefix("http://app.test").unwrap();
        let voices = format!("{voices}/voices");
        let asks = async |path: &str| {
            let request = Request::get(path)
                .header(header::HOST, "app.test")
                .header(header::AUTHORIZATION, format!("Bearer {token}"));
            install.answered(request.body(Body::empty()).unwrap()).await
        };
        let git = "/acme/git/finance.git/info/refs?service=git-upload-pack";
        assert!(asks(git).await.body.starts_with("001e# service=git-upload-pack"));
        // The install has no speech server. The URL works until there.
        assert_eq!(asks(&voices).await.status, StatusCode::BAD_GATEWAY);

        if action == "org/leave" {
            let left = install.act_of(person, action, json!({})).await;
            assert_eq!(left, (StatusCode::SEE_OTHER, json!("/")));
        } else {
            assert_eq!(remove("ana", person).await, there);
        }
        let clone = asks(git).await;
        assert!(clone.body.contains("ERR"), "{clone:?}");
        assert_eq!(asks(&voices).await.status, StatusCode::GONE);
        let answer = said(person, "remote", project.clone()).await;
        assert!(answer.contains("The person is in no organization."), "{answer}");
        assert!(answer.contains("An admin of an organization can invite them"), "{answer}");
        let (component, props) = install.page_of(person, "/acme/drafts").await;
        assert_eq!((&*component, &props["status"]), ("Error", &json!(404)));

        // Each new person joins `acme` as a writer, but not a person who left.
        let email = format!("{person}@example.com");
        server.add_person(person, &email).await;
        assert!(!members(install, "acme").await.iter().any(|row| row.starts_with(person)));
        let back = json!({ "email": email, "role": "reader" });
        assert_eq!(install.act("people/invite", back).await, there);
        assert!(members(install, "acme").await.contains(&format!("{person} reader")));
    }

    // The owner stays, and so does an admin who removes themselves: they leave on the page Settings.
    server.gives("dora", Role::Admin).await;
    let before = members(install, "acme").await;
    assert_eq!(install.act("org/leave", json!({})).await.0, StatusCode::FORBIDDEN);
    for (by, person, status) in [
        ("dora", "ana", StatusCode::FORBIDDEN),
        ("dora", "dora", StatusCode::FORBIDDEN),
        ("dora", "nobody", StatusCode::NOT_FOUND),
        ("carl", "dora", StatusCode::FORBIDDEN),
    ] {
        assert_eq!(remove(by, person).await.0, status, "{by} removes {person}");
    }
    assert_eq!(members(install, "acme").await, before);
    let (_, props) = install.page_of("dora", "/acme/people").await;
    let removable = props["people"]["items"].as_array().unwrap().iter();
    let removable: Vec<_> =
        removable.filter(|row| row["removable"] == true).map(|row| &row["id"]).collect();
    assert_eq!(removable, ["carl"]);

    let done = done(install).await;
    for text in [
        "carl@example.com left the organization".to_owned(),
        format!("{ANA} removed dora@example.com from the organization"),
    ] {
        assert!(done.contains(&text), "{done:?}");
    }

    // A person of two organizations stays in the other one.
    assert!(server.create_org(&address("beta"), "Beta", &ana()).await.unwrap());
    install
        .sql(
            "INSERT INTO members (org, person, role)
             SELECT org, person, 'writer' FROM org_addresses, (VALUES ('carl'), ('dora')) AS two (person)
             WHERE address = 'beta'",
        )
        .await;
    let left = install.act_of("carl", "org/leave", json!({})).await;
    assert_eq!(left, (StatusCode::SEE_OTHER, json!("/")));
    assert_eq!(members(install, "beta").await, ["ana owner", "carl writer", "dora writer"]);
    assert_eq!(remove("ana", "dora").await, there);
    assert_eq!(members(install, "beta").await, ["ana owner", "carl writer", "dora writer"]);
    let of_acme = members(install, "acme").await;
    assert!(!of_acme.iter().any(|row| row.starts_with("carl") || row.starts_with("dora")));
}

/// The activity has a new name and a new address of the organization, as those of a project.
#[tokio::test(flavor = "multi_thread")]
async fn a_rename_of_an_organization_is_in_the_activity() {
    let install = Install::new().await;
    install.sign_in("bruno").await;
    let rename = async |address: &str, name: &str| {
        let body = json!({ "address": address, "name": name, "back": "/acme" });
        assert_eq!(install.act("org/rename", body).await.0, StatusCode::SEE_OTHER);
    };
    rename("acme", "ACME").await;
    rename("acme", "Videos").await;
    rename("videos", "Videos").await;
    let (_, props) = install.page_of("bruno", "/videos/activity?view=all").await;
    let items = props["activity"]["items"].as_array().unwrap();
    let rows: Vec<_> = items.iter().map(|row| (&row["person"], text_of_action(row))).collect();
    let who = &json!(ANA);
    assert_eq!(
        rows,
        [
            (who, "changed the address of the organization Videos from acme to videos".to_owned()),
            (who, "renamed the organization ACME to Videos".to_owned()),
        ]
    );
}

/// A new install has no organization. The switch **People can make organizations** has no exception, also not for an install admin.
#[tokio::test(flavor = "multi_thread")]
async fn a_new_install_has_no_organization() {
    let install = Install::with_no_org(|_| ()).await;
    install.sign_in("maria").await;
    for person in ["ana", "maria"] {
        let (component, props) = install.page_of(person, "/").await;
        let shown = (&*component, &props["orgs"], &props["canCreate"]);
        assert_eq!(shown, ("Orgs", &json!([]), &json!(false)));
        let request = Request::post("/actions/org/create")
            .header(header::HOST, "app.test")
            .header(header::ORIGIN, "http://app.test")
            .header(header::COOKIE, format!("aula-session={person}"))
            .header(header::CONTENT_TYPE, "application/json");
        let body = json!({ "address": "beta", "name": "Beta" }).to_string();
        let answer = install.answered(request.body(Body::from(body)).unwrap()).await;
        assert_eq!(answer.status, StatusCode::FORBIDDEN, "{person}: {answer:?}");
    }
}
