//! The search of the lists that have pages: People, Downloads, the two pages of the runs, the
//! issues, and Activity.

use super::archived::DRAFT;
use super::strangers::Finance;
use super::*;

/// A page of a list that a search keeps.
struct Found {
    /// The text of each row in the field that the test reads.
    rows: Vec<String>,
    next: Value,
    previous: Value,
}

/// The list `prop` of a page, with the field `field` of each row.
fn found(props: &Value, prop: &str, field: &str) -> Found {
    let list = &props[prop];
    let items = list["items"].as_array().unwrap();
    let text = |row: &Value| match field.split('.').fold(row, |value, name| &value[name]) {
        Value::String(text) => text.clone(),
        other => other.to_string(),
    };
    Found {
        rows: items.iter().map(text).collect(),
        next: list["nextCursor"].clone(),
        previous: list["previousCursor"].clone(),
    }
}

/// A list with a search: its page, its prop and the field that the test reads, such as `makes.subject`.
pub struct List<'a> {
    pub install: &'a Install,
    pub page: &'a str,
    pub prop: &'a str,
    pub field: &'a str,
}

impl List<'_> {
    /// The first page of the rows that `search` finds. `search` is as in a URL.
    pub async fn finds(&self, search: &str) -> Vec<String> {
        self.of("ana", search).await.rows
    }

    async fn of(&self, person: &str, search: &str) -> Found {
        let (_, props) = self.install.page_of(person, &format!("{}?q={search}", self.page)).await;
        found(&props, self.prop, self.field)
    }

    /// The page at `cursor` of the rows that `search` finds, and its URL.
    async fn shows(&self, search: &str, cursor: &Value) -> (String, Found) {
        let page = at(&format!("{}?q={search}", self.page), cursor);
        let (url, props) = self.install.visit("ana", &page).await;
        (url, found(&props, self.prop, self.field))
    }

    /// `search` finds the rows `all`, in pages of `size`, forward and back.
    pub async fn finds_in_pages(&self, search: &str, all: &[String], size: usize) {
        let mut page = self.of("ana", search).await;
        let pages: Vec<_> = all.chunks(size).collect();
        assert!(pages.len() > 1, "{search}: one page");
        for (at, rows) in pages.iter().enumerate() {
            assert_eq!(page.rows, *rows, "{search}: page {at}");
            assert_eq!(page.next.is_null(), at + 1 == pages.len());
            if !page.next.is_null() {
                page = self.shows(search, &page.next).await.1;
            }
        }
        let mut url = String::new();
        for rows in pages.iter().rev().skip(1) {
            (url, page) = self.shows(search, &page.previous).await;
            assert_eq!(page.rows, *rows, "{search}: back");
        }
        assert!(page.previous.is_null());
        // The first page has no cursor in its URL.
        assert_eq!(url, format!("{}?q={search}", self.page));
    }
}

const NONE: [&str; 0] = [];

#[tokio::test(flavor = "multi_thread")]
async fn the_people_by_their_email() {
    let install = Install::new().await;
    for n in 10..22 {
        install.sign_in(&format!("person-{n}")).await;
    }
    install.sign_in("gone").await;
    install
        .sql("UPDATE people SET email = 'zoë.müller@example.com' WHERE id = 'person-10'; DELETE FROM members WHERE person = 'gone'")
        .await;
    let people = List { install: &install, page: "/acme/people", prop: "people", field: "email" };
    for search in ["muller%20ZOE", "M%C3%9CLLER", "zoe%CC%88", "%20zoe,%20", "zo%C3%AB%25"] {
        assert_eq!(people.finds(search).await, ["zoë.müller@example.com"], "{search}");
    }
    for search in ["zoe%20ana", "gone", "write"] {
        assert_eq!(people.finds(search).await, NONE, "{search}");
    }
    let all: Vec<_> = (11..22).map(|n| format!("person-{n}@example.com")).collect();
    people.finds_in_pages("person", &all, 10).await;

    // A change of a role keeps the search, and shows the page with the person.
    let set = json!({ "person": "person-21", "role": "admin", "q": "person" });
    let there = "/acme/people?cursor=10&q=person";
    assert_eq!(install.act("people/role", set).await, (StatusCode::SEE_OTHER, json!(there)));
    let (_, props) = install.page(there).await;
    assert_eq!(props["people"]["start"], 10);
    assert_eq!(props["people"]["items"][0]["role"], "admin");

    // A new member is on the page that comes next.
    install
        .sql("INSERT INTO people (id, email) VALUES ('person-99', 'person-99@example.com')")
        .await;
    let add = json!({ "email": "person-99@example.com", "role": "reader" });
    let there = "/acme/people?cursor=10";
    assert_eq!(install.act("people/add", add).await, (StatusCode::SEE_OTHER, json!(there)));
    assert_eq!(people.finds("99").await, ["person-99@example.com"]);
}

/// Each run of a build has a number, a subject, a branch and a person. A list of the organization has the project too.
#[tokio::test(flavor = "multi_thread")]
async fn the_runs_by_what_a_row_shows() {
    let finance = Finance::new().await;
    let install = &finance.install;
    install.agent().await;
    let film = install.asks_for(json!({ "height": 720 })).await;
    install.all_pass().await;
    // 60 builds of one branch, and 60 of another.
    install
        .sql(
            r#"WITH new AS (
                 INSERT INTO tasks (project, kind, key)
                 SELECT (SELECT id FROM projects), 'build', lpad(i::TEXT, 40, '0') FROM generate_series(1, 120) AS i RETURNING id, key
               ), build AS (
                 INSERT INTO builds (task, "commit", subject) SELECT id, key, key FROM new
               ), draft AS (
                 INSERT INTO drafts (project, branch, name)
                 SELECT id, branch, branch FROM projects, (VALUES ('ana/even'), ('ana/odd')) AS of (branch)
               ), revision AS (
                 INSERT INTO revisions (project, branch, number, "commit", subject, pushed_at)
                 SELECT (SELECT id FROM projects), CASE WHEN id % 2 = 0 THEN 'ana/even' ELSE 'ana/odd' END, id, key, key, now()
                 FROM new
               )
               INSERT INTO runs (task, asked_by, platform, state, created_at, ended_at)
               SELECT id, 'ana', 'mcp', 'failed', now(), now() FROM new ORDER BY id"#,
        )
        .await;
    let even = r#"SELECT runs.id FROM runs JOIN build_names ON build = runs.task WHERE branch = 'ana/even' ORDER BY runs.id DESC"#;
    let even: Vec<i64> =
        sqlx::query_scalar(even).fetch_all(&install.server.store.database).await.unwrap();
    let even: Vec<_> = even.iter().map(i64::to_string).collect();
    install.sql("UPDATE projects SET name = 'Finanças'").await;
    for page in ["/acme/runs", "/acme/projects/finance/runs"] {
        let runs = List { install, page, prop: "runs", field: "run" };
        let film_run = [film.run.to_string()];
        for search in ["bonds%20720P", "nova%20v1%20fps", &format!("download%20{}", film.id)] {
            assert_eq!(runs.finds(search).await, film_run, "{search}");
        }
        let subject = List { field: "makes.subject", ..runs };
        assert_eq!(subject.finds("SECOND%20build%20more-bonds").await, ["second"]);
        for search in ["bruno", "even%20odd", "passed"] {
            assert_eq!(subject.finds(search).await, NONE, "{search}");
        }
        List { field: "run", ..subject }.finds_in_pages("even", &even, 50).await;
    }
    let of_org = |field| List { install, page: "/acme/runs", prop: "runs", field };
    assert_eq!(of_org("makes.subject").finds("financas%20second").await, ["second"]);
    let of_project = List { page: "/acme/projects/finance/runs", ..of_org("makes.subject") };
    assert_eq!(of_project.finds("financas%20second").await, NONE);

    // The list of the organization has no archived project, for an admin too.
    install.sql("UPDATE projects SET archived_by = 'ana', archived_at = now()").await;
    assert_eq!(of_org("makes.subject").finds("second").await, NONE);
}

#[tokio::test(flavor = "multi_thread")]
async fn the_downloads_by_what_a_row_shows() {
    let finance = Finance::new().await;
    let install = &finance.install;
    install.agent().await;
    let film = install.asks_for(json!({ "height": 720 })).await;
    install.asks_for(json!({ "link": install.link_of("loans").await })).await;
    install.all_pass().await;
    let page = "/acme/projects/finance/downloads";
    let files = List { install, page, prop: "downloads", field: "id" };
    let id = [film.id.to_string()];
    for search in ["BONDS", "720p%20bonds", "ana%20nova%20720%20v1"] {
        assert_eq!(files.finds(search).await, id, "{search}");
    }
    for search in ["bruno", "bonds%201080p", "ready"] {
        assert_eq!(files.finds(search).await, NONE, "{search}");
    }
    assert_eq!(files.finds(&format!("loans&download={}", film.id)).await, NONE);

    // In Activity, a row has the number of the download only with code mode on.
    let activity = "/acme/activity";
    let asked = List { install, page: activity, prop: "activity", field: "person" };
    assert_eq!(asked.finds("bonds%20720p").await, [ANA]);
    let number = format!("download%20{}", film.id);
    assert_eq!(asked.finds(&number).await, NONE);
    install.sql("UPDATE person_settings SET code_mode = TRUE").await;
    assert_eq!(asked.finds(&number).await, [ANA]);

    install
        .sql(
            "WITH new AS (
               INSERT INTO tasks (project, kind, key)
               SELECT (SELECT id FROM projects), 'download', 'copy-' || i FROM generate_series(1, 44) AS i RETURNING id, key
             ), file AS (
               INSERT INTO downloads (task, build, local_id, title, narrator, height, fps, captions)
               SELECT new.id, build, local_id, CASE WHEN new.id % 2 = 0 THEN 'Even' ELSE 'Odd' END, narrator, height, fps, captions
               FROM new, (SELECT * FROM downloads LIMIT 1) AS one
             )
             INSERT INTO runs (task, asked_by, platform, state, created_at, ended_at)
             SELECT id, 'ana', 'mcp', 'failed', now(), now() FROM new ORDER BY id",
        )
        .await;
    let even = "SELECT task FROM downloads WHERE title = 'Even' ORDER BY task DESC";
    let even: Vec<i64> =
        sqlx::query_scalar(even).fetch_all(&install.server.store.database).await.unwrap();
    let even: Vec<_> = even.iter().map(i64::to_string).collect();
    files.finds_in_pages("even", &even, 20).await;

    // Retry on each download of the last page: that page has none then, and goes to the first one.
    let first = format!("{page}?q=even");
    let (_, props) = install.page(&first).await;
    let last = at(&first, &props["downloads"]["nextCursor"]);
    let (_, props) = install.page(&last).await;
    let rows = props["downloads"]["items"].as_array().unwrap();
    assert_eq!(rows.len(), 2);
    for row in rows {
        let retry = json!({ "run": row["run"], "back": last });
        assert_eq!(install.act("run/retry", retry).await, (StatusCode::SEE_OTHER, json!(last)));
    }
    let (url, props) = install.visit("ana", &last).await;
    assert_eq!((url, props["downloads"]["items"].as_array().unwrap().len()), (first, 20));
}

/// A project has an issue that a draft closes, one of a video that is gone, two closed ones, and 60 more open ones.
#[tokio::test(flavor = "multi_thread")]
async fn the_issues_by_what_a_row_shows() {
    let finance = Finance::new().await;
    let install = &finance.install;
    install.sign_in("bruno").await;
    install
        .sql(
            r#"INSERT INTO fixes SELECT project, 'ana/more-bonds', id FROM issues;
               INSERT INTO issues
               SELECT 'gone', project, 'swaps', chapter, number, 'Já não está.', "commit", 'Say it again.', 'bruno', 'mcp',
                 now() - interval '1 day' FROM issues;
               INSERT INTO issues
               SELECT 'person', project, link_id, chapter, number, 'A bank lends.', "commit", 'Slower.', created_by, 'web',
                 now(), 'bruno', 'The next one says it.', NULL, now() FROM issues WHERE text = 'Too fast.';
               INSERT INTO issues
               SELECT 'draft', project, link_id, chapter, number, paragraph, "commit", 'Show the rate.', created_by, 'web',
                 now(), NULL, NULL, "commit", now() - interval '1 hour' FROM issues WHERE text = 'Too fast.';
               UPDATE drafts SET name = 'Clear words' WHERE branch = 'ana/more-bonds';
               UPDATE drafts SET name = 'First film' WHERE branch = 'ana/bonds'"#,
        )
        .await;
    let page = "/acme/projects/finance/issues";
    let issues = List { install, page, prop: "issues", field: "text" };
    for (search, found) in [
        ("FAST%20bonds", "Too fast."),
        ("interest%20ana", "Too fast."),
        // The name of the draft that closes it.
        ("words%20clear", "Too fast."),
        ("ja%20nao%20BRUNO", "Say it again."),
        // No build has the video: the row shows its link id.
        ("swaps", "Say it again."),
    ] {
        assert_eq!(issues.finds(search).await, [found], "{search}");
    }
    // A row shows no branch, and no word such as "deleted" is of the issue.
    for search in ["more-bonds", "swaps%20fast", "deleted"] {
        assert_eq!(issues.finds(search).await, NONE, "{search}");
    }

    // The closed ones, with their answer. The two numbers are of the search.
    let closed = async |search: &str| {
        let (_, props) = install.page(&format!("{page}?view=closed&q={search}")).await;
        (found(&props, "issues", "text").rows, json!([props["open"], props["closed"]]))
    };
    let rows = |rows: &[&str]| rows.iter().map(|&row| row.to_owned()).collect::<Vec<_>>();
    let both = rows(&["Slower.", "Show the rate."]);
    assert_eq!(closed("").await, (both.clone(), json!([2, 2])));
    assert_eq!(closed("bonds").await, (both, json!([1, 2])));
    assert_eq!(closed("bruno%25").await, (rows(&["Slower."]), json!([1, 1])));
    assert_eq!(closed("next%20says").await, (rows(&["Slower."]), json!([0, 1])));
    assert_eq!(closed("version%201%20film").await, (rows(&["Show the rate."]), json!([0, 1])));
    // The tab has the number of all the open ones.
    let (_, props) = install.page(&format!("{page}?q=swaps")).await;
    assert_eq!(
        json!([props["open"], props["closed"], props["project"]["openIssues"]]),
        json!([1, 0, 2])
    );

    // Below the video, a row shows no title of the video and no name of a draft.
    let link = install.video("finance", "bonds").await;
    let below = async |query: &str| {
        let (_, mut props) = install.page(&format!("{link}?{query}")).await;
        assert_eq!(props["issues"].as_array().unwrap().len(), 1);
        props["closed"].take()
    };
    for (search, found) in [("next%20BRUNO", "Slower."), ("version%201%20rate", "Show the rate.")] {
        let count = json!({ "count": 1, "page": null });
        for view in ["", "&view=open"] {
            assert_eq!(below(&format!("q={search}{view}")).await, count, "{search}");
        }
        let closed = below(&format!("q={search}&view=closed")).await;
        assert_eq!((&closed["count"], &closed["page"]["total"]), (&json!(1), &json!(1)));
        assert_eq!(closed["page"]["items"][0]["text"], found);
    }
    for search in ["bonds", "film"] {
        assert_eq!(below(&format!("view=closed&q={search}")).await["count"], 0, "{search}");
    }

    install
        .sql(
            r#"INSERT INTO issues
               SELECT 'more-' || i, project, link_id, chapter, number, paragraph, "commit",
                 CASE WHEN i % 10 = 0 THEN 'Odd ' ELSE 'Even ' END || i, created_by, platform, now() + i * interval '1 second'
               FROM issues, generate_series(1, 70) AS i WHERE text = 'Too fast.'"#,
        )
        .await;
    let even: Vec<_> =
        (1..=70).rev().filter(|i| i % 10 != 0).map(|i| format!("Even {i}")).collect();
    issues.finds_in_pages("even", &even, 50).await;
}

/// The agent of Ana pushes three times, with an action of Bruno between two of them. Ana renames the project and the draft.
#[tokio::test(flavor = "multi_thread")]
async fn the_activity_by_the_names_in_a_row() {
    let install = Install::new().await;
    install.agent().await;
    install.sign_in("bruno").await;
    let act = async |person: &str, action: &str, body: Value| {
        assert_eq!(install.act_of(person, action, body).await.0, StatusCode::SEE_OTHER);
    };
    install.finance().await;
    for text in ["Intro", "second", "third", "fourth"] {
        install.push("intro", text);
        install.git_build.follow_git(None).await.unwrap();
        act("bruno", "project/create", json!({ "address": text.to_lowercase(), "name": text }))
            .await;
    }
    act(
        "ana",
        "draft/rename",
        json!({ "address": "finance", "branch": "intro", "name": "Início" }),
    )
    .await;
    let new = json!({ "address": "finance", "name": "Money", "newAddress": "money", "back": "/" });
    act("ana", "project/rename", new).await;

    let shown = async |view: &str, search: &str, cursor: &Value| {
        let page = format!("/acme/activity?view={view}&q={search}");
        let (_, props) = install.page(&at(&page, cursor)).await;
        let rows = props["activity"]["items"].as_array().unwrap().iter();
        let rows: Vec<_> =
            rows.map(|row| (action_of(row), row["times"].as_u64().unwrap())).collect();
        (rows, props["activity"]["nextCursor"].clone())
    };
    let row = |text: &str, times| (text.to_owned(), times);
    let first = json!(null);
    let pushes = row("draftPushed: Intro, finance", 3);
    let created = row("draftCreated: Intro, finance", 1);
    let renamed = row("draftRenamed: Intro, Início, finance", 1);

    // The actions of Bruno do not have the words, so the three pushes are one row, also in the list of all.
    let all = [renamed.clone(), pushes, created];
    assert_eq!(shown("all", "INTRO%20finance", &first).await.0, all);
    // The old and the new names, with and without the accent.
    assert_eq!(shown("mine", "inicio", &first).await.0, [renamed]);
    let project = row("projectRenamed: finance, Money", 1);
    assert_eq!(shown("mine", "money%20finance", &first).await.0.last(), Some(&project));
    // The person. Mine has no action of another one.
    assert_eq!(shown("all", "bruno%20second", &first).await.0, [row("projectCreated: second", 1)]);
    assert_eq!(shown("mine", "bruno", &first).await.0, []);
    // The words of aula are not a name.
    assert_eq!(shown("all", "renamed", &first).await.0, []);

    // The page opens with Mine.
    let of_ana = install.page("/acme/activity").await.1["activity"].take();
    assert_eq!(of_ana, install.activity_of("ana", "mine").await["activity"]);

    // The pages of a search.
    for n in 0..12 {
        act(
            "bruno",
            "project/create",
            json!({ "address": format!("row-{n}"), "name": format!("Row {n}") }),
        )
        .await;
        act(
            "bruno",
            "project/create",
            json!({ "address": format!("other-{n}"), "name": format!("Other {n}") }),
        )
        .await;
    }
    let (rows, next) = shown("all", "row", &first).await;
    assert_eq!((rows.len(), &rows[9].0), (10, &"projectCreated: Row 2".to_owned()));
    let (rows, next) = shown("all", "row", &next).await;
    let last = [row("projectCreated: Row 1", 1), row("projectCreated: Row 0", 1)];
    assert_eq!((rows, next), (last.to_vec(), json!(null)));
}

/// Each list in pages. A cursor that is not of the list, and one of its first page, go to the same URL with no cursor. A value
/// that a filter does not have is refused.
#[tokio::test(flavor = "multi_thread")]
async fn a_wrong_cursor_and_a_wrong_filter_in_the_url() {
    let finance = Finance::new().await;
    let install = &finance.install;
    let link = install.video("finance", "bonds").await;
    let project = "/acme/projects/finance";
    let answer = async |url: &str| {
        let answer = install.sees("ana", url).await;
        (answer.status, answer.header("location").map(str::to_owned))
    };
    let run = format!("{project}/runs/{}", finance.run);
    for page in [
        "/acme/issues?q=a%20b",
        "/acme/activity?view=all",
        "/acme/narration?person=ana",
        "/acme/people",
        "/acme/runs",
        &format!("{project}/runs"),
        &format!("{project}/issues?q=b&view=closed"),
        &format!("{project}/downloads?download=7"),
        &format!("{project}/commits/{DRAFT}"),
        &format!("{link}?q=b&view=closed"),
    ] {
        assert_eq!(answer(page).await, (StatusCode::OK, None), "{page}");
        for cursor in ["7", "after:x", "before:0", "0", ""] {
            // `+` is a space in a query.
            let first = (StatusCode::SEE_OTHER, Some(page.replace("%20", "+")));
            assert_eq!(answer(&at(page, &json!(cursor))).await, first, "{page}: {cursor}");
        }
    }
    for wrong in [
        "/acme?view=none",
        "/acme/activity?view=open",
        &format!("{project}/drafts?view=active"),
        &format!("{project}/drafts/{DRAFT}?tab=none"),
        &format!("{project}/drafts/{DRAFT}?commentsView=none"),
        &format!("{project}/history/1?tab=none"),
        &format!("{project}/issues?view=mine"),
        &format!("{project}/downloads?download=a"),
        &format!("{link}?view=none"),
        &format!("{project}/revisions/1/videos/bonds/{DRAFT}?commentsView=none"),
        "/acme/narration?person=nobody",
        &format!("{run}?group=a"),
        // The run has no warnings.
        &format!("{run}?group=0"),
    ] {
        assert_eq!(answer(wrong).await.0, StatusCode::BAD_REQUEST, "{wrong}");
    }

    // A refused text shows the page of a list that is shorter now, with why.
    let commit = &finance.main;
    let empty = json!({ "address": "finance", "commit": commit, "localId": "bonds", "chapter": "one", "number": 1,
        "text": " ", "back": format!("{link}?view=closed&cursor=50") });
    let (status, page) = install.act("issue/write", empty).await;
    assert_eq!((status, &page["url"]), (StatusCode::OK, &json!(format!("{link}?view=closed"))));
    assert_eq!(page["props"]["errors"]["text"], json!(Refusal::NoText));
}
