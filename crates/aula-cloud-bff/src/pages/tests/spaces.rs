//! Two spaces of one install (`docs/adr/77-a-space-names-its-provider.md`): a person of one of them gets nothing of the
//! other, through each row of the table of the routes, each action and each tool.

use std::collections::BTreeSet;

use aula_cloud_contract::{Name, ROUTES};
use axum::http::Method;

use super::routes::Examples;
use super::strangers::{Answer, Finance, actions};
use super::*;
use crate::session::session_name;
use crate::spaces::tests::space;

const DRAFT: &str = "ana/more-bonds";
const NARRATION_URL: i64 = 424_242_424;
/// What only a person of `acme` can read.
const SECRETS: [&str; 5] =
    [ANA, "Money course", "Too fast.", "Say who speaks.", "The interest is on 100."];

/// The project `finance` of `acme`, and `beta`, a space with another provider. `beta` has a project `finance` too, with
/// nothing in it. Carl is its admin.
struct Two {
    finance: Finance,
    link_id: String,
    film: String,
    issue: String,
    thread: String,
}

impl Two {
    async fn new() -> Self {
        let mut beta = space("beta", "http://other.test", "aula");
        beta.forced_admin = "carl@example.com".to_owned();
        let finance = Finance::with(vec![acme("http://issuer.test"), beta]).await;
        let install = &finance.install;
        install.has_cdn_file().await;
        install.agent().await;
        let rename = json!({
            "address": "finance", "name": "Money course", "newAddress": "finance", "back": "/acme",
        });
        assert_eq!(install.act("project/rename", rename).await.0, StatusCode::SEE_OTHER);
        let film = finance.film().await;
        let link_id = finance.link_id("bonds").await;
        let database = &install.server.store.database;
        // The id of the URL is a number that no other text has.
        let start =
            format!("ALTER TABLE narration_urls ALTER COLUMN id RESTART WITH {NARRATION_URL}");
        sqlx::query(sqlx::AssertSqlSafe(start)).execute(database).await.unwrap();
        let made = install.tool("make_narration_url", json!({ "name": "Ben", "days": 7 })).await;
        assert_ne!(made["isError"], true, "{made}");
        let one = async |query: &'static str| {
            sqlx::query_scalar::<_, String>(query).fetch_one(database).await.unwrap()
        };
        let issue = one("SELECT id FROM issues").await;
        let thread = one("SELECT id FROM draft_threads").await;

        let server = &install.server;
        server.add_person("beta", "carl", "carl@example.com").await;
        server.add_sign_in("beta", "carl", Some("carl")).await;
        server.add_agent("beta", "carl", "carl").await;
        let (beta, carl) = (server.space("beta").await.id, PersonId::of("carl".to_owned()));
        let address = Address::parse("finance").unwrap();
        assert!(server.create_project(&beta, &address, "Empty", Actor::web(&carl)).await.unwrap());
        Self { finance, link_id, film, issue, thread }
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
            &self.film,
            &self.issue,
            &self.thread,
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
                (NARRATION_URL.to_string(), "999999999".to_owned()),
            ])
            .collect()
    }

    /// `text` with the ids of `ids` that nothing has.
    fn with_no_ids(&self, text: &str) -> String {
        self.ids().iter().fold(text.to_owned(), |text, (id, none)| text.replace(id, none))
    }

    /// The answer to `asked`, a question to `beta`, has nothing of `acme` but what the question has.
    fn has_nothing(&self, asked: &str, answer: &str) {
        let ids = self.ids();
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
                let ids = [acme.key(), self.finance.project.as_str(), &self.issue, &self.thread];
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

    /// The cookie of the web app in the space at `address`, with the value `value`.
    async fn cookie(&self, address: &str, value: &str) -> String {
        let space = self.finance.install.server.space(address).await;
        format!("{}={value}", session_name(&space.provider))
    }

    /// The example of a row in `space`.
    fn path(&self, space: &str, name: Name) -> String {
        let examples = Examples {
            finance: &self.finance,
            space,
            address: "finance",
            link_id: &self.link_id,
            film: &self.film,
        };
        let (path, _) = examples.of(name);
        if name == Name::GIT { format!("{path}?service=git-upload-pack") } else { path }
    }

    /// The JSON-RPC answer of the MCP server of `beta` to Carl.
    async fn calls(&self, method: &str, params: &Value) -> String {
        let call = json!({ "jsonrpc": "2.0", "id": 1, "method": method, "params": params });
        let call = call.to_string();
        let answer = self.ask(&Method::POST, "/beta/mcp", "", Some("carl"), &call).await;
        assert_eq!(answer.status, StatusCode::OK, "{call}: {answer:?}");
        answer.body
    }
}

/// A row that is not here is a link of the app itself, with no space in its path.
fn is_of_a_space(path: &str) -> bool {
    path.starts_with("/{space}") || path.ends_with("/{space}") || path.contains("/{space}/")
}

#[tokio::test(flavor = "multi_thread")]
async fn each_row_gives_a_person_only_what_is_in_their_space() {
    let two = Two::new().await;
    let none = String::new();
    // Carl with his sign-in, and with its value in the cookie of the other provider.
    let carl = two.cookie("beta", "carl").await;
    let carls = [carl.clone(), two.cookie("acme", "carl").await];
    let anas = [two.cookie("acme", "ana").await, two.cookie("beta", "ana").await];
    let mut of_app = Vec::new();
    for visibility in ["public-listed", "private"] {
        two.finance.set(visibility).await;
        let before = two.rows().await;
        for route in ROUTES {
            if !is_of_a_space(route.path) {
                of_app.push(route.name);
                continue;
            }
            let get = route.methods.contains(&Method::GET) || route.name == Name::GIT;
            let method = if get { Method::GET } else { Method::POST };
            let asks = async |path: &str, cookies: &str, token: Option<&str>| {
                two.ask(&method, path, cookies, token, "0").await
            };
            let (acme, beta) = (two.path("acme", route.name), two.path("beta", route.name));

            // In the space of the other, each of them is a person with no sign-in.
            for (path, cookies) in [(&acme, &carls), (&beta, &anas)] {
                let stranger = asks(path, &none, None).await;
                for cookie in cookies {
                    assert_eq!(asks(path, cookie, None).await, stranger, "{path}: {cookie}");
                }
            }
            for (path, token) in [(&acme, "carl"), (&beta, "ana")] {
                let wrong = asks(path, &none, Some("wrong")).await;
                assert_eq!(asks(path, &none, Some(token)).await, wrong, "{path}: {token}");
            }

            // In his space, Carl gets nothing of the other, also with an id of it: it is as an id that nothing has.
            let answer = asks(&beta, &carl, None).await;
            two.has_nothing(&beta, &answer.body);
            let ghost = asks(&two.with_no_ids(&beta), &carl, None).await;
            assert_eq!(answer.status, ghost.status, "{beta}: {answer:?}");
            assert_eq!(two.with_no_ids(&answer.body), ghost.body, "{beta}");
        }
        assert_eq!(two.rows().await, before);
    }
    let of_app: BTreeSet<_> = of_app.into_iter().map(|name| format!("{name:?}")).collect();
    // A new row here is a link with no space, so this test does not ask for it: say in the ADR why it has none.
    let known = ["SPACES", "HEALTH", "APP_FILE", "CDN_FILE", "CALLBACK", "PLAYER_FILE"];
    assert_eq!(of_app, known.map(str::to_owned).into());
}

#[tokio::test(flavor = "multi_thread")]
async fn no_action_reads_or_changes_a_thing_of_another_space() {
    let two = Two::new().await;
    let (main, draft) = (&two.finance.main, &two.finance.draft);
    let back = "/beta";
    let of_project = json!({ "address": "finance" });
    let of_build = json!({ "address": "finance", "commit": draft, "n": 1, "back": back });
    let of_file = json!({ "address": "finance", "file": two.film, "back": back });
    let of_draft = |more: Value| {
        let mut body = json!({ "address": "finance", "branch": DRAFT });
        body.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
        body
    };
    let link = format!("/beta/v/{}", two.link_id);
    let page = json!({ "cursor": null });
    let bodies = [
        ("project/create", json!({ "address": "new", "name": "New" })),
        (
            "project/visibility",
            json!({ "address": "finance", "visibility": "public-listed", "back": back }),
        ),
        ("draft/rename", of_draft(json!({ "name": "A" }))),
        ("draft/publish", of_draft(json!({ "commit": draft, "base": main }))),
        ("draft/close", of_draft(json!({ "commit": draft }))),
        (
            "issue/write",
            json!({ "address": "finance", "video": "bonds", "commit": main, "back": back,
                "chapter": "one", "number": 1, "text": "Slow." }),
        ),
        (
            "issue/close",
            json!({ "address": "finance", "issue": two.issue, "text": "No.", "back": back }),
        ),
        ("thread/start", of_draft(json!({ "text": "Again.", "back": back }))),
        (
            "thread/write",
            of_draft(json!({ "thread": two.thread, "text": "Done.", "does": null, "back": back })),
        ),
        ("issues/closed", json!({ "link": link, "cursor": null })),
        ("issues/show", json!({ "address": "finance", "view": "open", "cursor": null })),
        ("commits/show", of_draft(page.clone())),
        ("builds/show", json!({ "address": null, "cursor": null })),
        (
            "build/warnings",
            json!({ "address": "finance", "commit": draft, "n": 1, "group": 0, "cursor": null }),
        ),
        ("activity/show", page.clone()),
        ("people/show", page.clone()),
        ("narration-urls/show", page.clone()),
        ("projects/show", page),
        ("people/level", json!({ "person": "ana", "level": "write" })),
        ("build/retry", json!({ "address": "finance", "commit": draft })),
        ("build/stop", of_build.clone()),
        ("build/restart", json!({ "address": "finance", "commit": draft, "n": 1 })),
        ("build/move-to-top", of_build),
        ("downloads/show", json!({ "address": "finance", "query": {}, "cursor": null })),
        ("download/stop", of_file.clone()),
        ("download/move-to-top", of_file),
        ("code-mode", json!({ "codeMode": true, "back": back })),
        ("archived-projects", json!({ "showArchived": true, "back": back })),
        (
            "project/rename",
            json!({ "address": "finance", "name": "A", "newAddress": "a", "back": back }),
        ),
        ("project/archive", json!({ "address": "a" })),
        ("sign-out", of_project),
    ];
    let known: BTreeSet<_> = bodies.iter().map(|(action, _)| (*action).to_owned()).collect();
    assert_eq!(known, actions().into_iter().collect());

    let carl = two.cookie("beta", "carl").await;
    let before = two.rows().await;
    for (action, body) in bodies {
        let body = body.to_string();
        let asks = async |space: &str, cookies: &str, body: &str| {
            let path = format!("/{space}/actions/{action}");
            two.ask(&Method::POST, &path, cookies, None, body).await
        };
        assert_eq!(asks("acme", &carl, &body).await, asks("acme", "", &body).await, "{action}");
        let answer = asks("beta", &carl, &body).await;
        assert_ne!(answer, asks("beta", &carl, "0").await, "{action} does not have this body");
        two.has_nothing(&body, &answer.body);
        let ghost = two.with_no_ids(&body);
        if ghost != body {
            let ghost = asks("beta", &carl, &ghost).await;
            assert_eq!(answer.status, ghost.status, "{action}: {answer:?}");
            assert_eq!(two.with_no_ids(&answer.body), ghost.body, "{action}");
        }
    }
    assert_eq!(two.rows().await, before);
}

#[tokio::test(flavor = "multi_thread")]
async fn no_tool_reads_or_changes_a_thing_of_another_space() {
    let two = Two::new().await;
    let build = format!("finance@{}/1", two.finance.draft);
    let of_project = json!({ "address": "finance" });
    let of_draft = |more: Value| {
        let mut input = json!({ "address": "finance", "branch": DRAFT });
        input.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
        input
    };
    let link = format!("http://app.test/acme/v/{}", two.link_id);
    let commit =
        format!("http://app.test/acme/projects/finance/commit/{}/videos/bonds", two.finance.draft);
    let inputs = [
        ("list", json!({})),
        ("voices", json!({})),
        ("remote", of_project.clone()),
        ("show", json!({ "links": [link, commit] })),
        ("watch", json!({ "link": link })),
        ("retry", json!({ "build": build })),
        ("errors", json!({ "build": build })),
        ("warnings", json!({ "build": build })),
        ("export", json!({ "address": "finance", "id": two.film })),
        ("issues", of_project),
        ("fixes", of_draft(json!({ "issues": [two.issue] }))),
        ("threads", of_draft(json!({}))),
        ("answer", of_draft(json!({ "thread": two.thread, "text": "Done." }))),
        ("start_thread", of_draft(json!({ "text": "Say it again." }))),
        ("write_issue", json!({ "link": link, "text": "Slow.", "seconds": 3 })),
        ("archive", json!({ "address": "finance", "id": two.issue })),
        ("make_narration_url", json!({ "name": "Carl", "days": 1 })),
        ("narration_urls", json!({})),
        ("expire_narration_url", json!({ "id": NARRATION_URL })),
    ];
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
        // The link of the other space, and the same link in this one.
        for input in BTreeSet::from([input.clone(), input.replace("/acme/", "/beta/")]) {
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

/// One sign-in opens each space with its provider: the person has one account, and a level in each space. Another client of
/// the issuer is another provider.
#[tokio::test(flavor = "multi_thread")]
async fn one_provider_opens_each_of_its_spaces() {
    const ISSUER: &str = "http://issuer.test";
    let mut beta = space("beta", ISSUER, "aula");
    beta.forced_admin = "carl@example.com".to_owned();
    let finance = Finance::with(vec![acme(ISSUER), beta, space("gamma", ISSUER, "other")]).await;
    let install = &finance.install;
    // A link id is of one project of a space, so the same one opens a video in each space.
    let link_id = finance.link_id("bonds").await;
    let copy = finance.copies("beta", "finance", |_| None).await;
    for (space, site) in [("acme", &finance.site), ("beta", &copy)] {
        let (_, props) = install.page(&format!("/{space}/v/{link_id}")).await;
        assert_eq!(props["frame"], format!("http://app.test/{space}/s/{site}/bonds/"));
    }

    let on = json!({ "showArchived": true, "back": "/" }).to_string();
    for (space, status) in [
        ("acme", StatusCode::SEE_OTHER),
        ("beta", StatusCode::FORBIDDEN),
        ("gamma", StatusCode::FOUND),
    ] {
        let request = Request::post(format!("/{space}/actions/archived-projects"))
            .header(header::HOST, "app.test")
            .header(header::ORIGIN, "http://app.test")
            .header(header::COOKIE, "aula-session-7d3bef4560e2a676=ana")
            .header(header::CONTENT_TYPE, "application/json");
        let answer = install.answered(request.body(Body::from(on.clone())).unwrap()).await;
        assert_eq!(answer.status, status, "{space}: {answer:?}");
    }

    // The page of the app has the spaces of the browser, and only them.
    let (component, props) = install.page("/").await;
    assert_eq!(component, "Spaces");
    let link = |space: &str| json!({ "name": space.to_uppercase(), "href": format!("/{space}") });
    assert_eq!(props["spaces"], json!([link("acme"), link("beta")]));
    let (_, props) = install.page_of("nobody", "/").await;
    assert_eq!(props["spaces"], json!([]));
    assert_eq!(install.get("/none").await.0, StatusCode::NOT_FOUND);

    install.server.add_sign_in("gamma", "ana", Some("other")).await;
    let gamma = session_name(&install.server.space("gamma").await.provider);
    let request = Request::get("/gamma").header(header::HOST, "app.test");
    let request = request.header(header::COOKIE, format!("{gamma}=other"));
    let answer = install.answered(request.body(Body::empty()).unwrap()).await;
    assert_eq!(answer.status, StatusCode::OK, "{answer:?}");
    let people = r#"SELECT count(DISTINCT space) FROM members WHERE person = 'ana'"#;
    let people: i64 =
        sqlx::query_scalar(people).fetch_one(&install.server.store.database).await.unwrap();
    assert_eq!(people, 3);
}
