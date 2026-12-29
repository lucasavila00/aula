//! The tabs Drafts and Issues of the home page: what is open in all the projects of the organization.

use super::strangers::Finance;
use super::*;

/// The projects `finance` and `second` have the same videos. `second` has an open and a closed draft, and an open
/// and a closed issue; `finance` has a published draft. The archived project `old` has an open draft and an open issue too.
async fn projects() -> Finance {
    let finance = Finance::new().await;
    let install = &finance.install;
    for address in ["second", "old"] {
        finance
            .copies("acme", address, |id| {
                Some(format!("{address}{id}").chars().cycle().take(22).collect())
            })
            .await;
    }
    install
        .sql(
            r#"INSERT INTO drafts (project, branch, name, closed_at)
               SELECT projects.id, branch, title, new.closed_at
               FROM projects, (VALUES ('open', 'Clear words', NULL::TIMESTAMPTZ), ('closed', 'Not now', now())) AS new (branch, title, closed_at)
               WHERE projects.name IN ('second', 'old');
               INSERT INTO revisions (project, branch, number, "commit", subject, pushed_by, pushed_at)
               SELECT drafts.project, drafts.branch, 1, revisions."commit", 'A change', 'ana', now() + interval '1 hour'
               FROM drafts, revisions
               WHERE drafts.branch IN ('open', 'closed') AND revisions.branch = 'ana/more-bonds';
               INSERT INTO issues
               SELECT new.id, projects.id, left(repeat(projects.name || 'bonds', 3), 22), chapter, issues.number, paragraph, "commit", said, created_by, 'web',
                 now() + interval '1 hour', CASE WHEN closed THEN created_by END, CASE WHEN closed THEN 'Done.' END,
                 NULL, CASE WHEN closed THEN now() END
               FROM issues, projects, LATERAL (VALUES
                 (projects.id || 'a', 'Slower.', FALSE), (projects.id || 'b', 'Louder.', TRUE)) AS new (id, said, closed)
               WHERE projects.name IN ('second', 'old')"#,
        )
        .await;
    let archive = json!({ "address": "old" });
    assert_eq!(install.act("project/archive", archive).await.0, StatusCode::SEE_OTHER);
    finance
}

#[tokio::test(flavor = "multi_thread")]
async fn the_open_drafts_and_issues_of_all_the_projects() {
    let finance = projects().await;
    let install = &finance.install;
    let (component, drafts) = install.page("/acme/drafts").await;
    assert_eq!(component, "OrgDrafts");
    let rows = |list: &Value, fields: [&str; 3]| -> Vec<Value> {
        let rows = list.as_array().unwrap().iter();
        rows.map(|row| json!(fields.map(|field| row[field].clone()))).collect()
    };
    // The newest push is first.
    assert_eq!(
        rows(&drafts["branches"], ["address", "projectName", "name"]),
        [json!(["second", "second", "Clear words"]), json!(["finance", "finance", "second"]),]
    );
    let (component, issues) = install.page("/acme/issues").await;
    assert_eq!(component, "OrgIssues");
    assert_eq!(
        rows(&issues["issues"]["items"], ["address", "title", "text"]),
        [json!(["second", "Bonds", "Slower."]), json!(["finance", "Bonds", "Too fast."]),]
    );
    // The two projects have a video with the same id: each link is that of the project of the row.
    let link = |at: usize| issues["issues"]["items"][at]["at"]["link"].as_str().unwrap().to_owned();
    assert!(link(0).starts_with("/acme/v/secondbonds"), "{}", link(0));
    assert_ne!(link(0), link(1));

    // The numbers of the tabs are those of the lists, and the sums of the panels. Ana is an admin, so she has the panel of the
    // archived project too.
    let open = json!({ "drafts": 2, "issues": 2 });
    let (_, home) = install.page("/acme").await;
    let sum = |field: &str| -> u64 {
        let panels = home["projects"].as_array().unwrap().iter();
        panels.filter(|one| one["archived"].is_null()).map(|one| one[field].as_u64().unwrap()).sum()
    };
    assert_eq!(json!({ "drafts": sum("openDrafts"), "issues": sum("openIssues") }), open);
    assert_eq!(home["projects"][2]["openDrafts"], json!(1));
    for page in ["", "/drafts", "/issues", "/activity", "/people", "/runs"] {
        assert_eq!(install.page(&format!("/acme{page}")).await.1["openItems"], open, "{page}");
    }

    // The search reads the name of the project only in the list that shows it.
    let search =
        json!({ "address": null, "view": "open", "query": { "q": "second" }, "cursor": null });
    let (status, page) = install.act("issues/show", search).await;
    assert_eq!((status, &page["url"]), (StatusCode::OK, &json!("/acme/issues?q=second")));
    assert_eq!(page["props"]["issues"]["total"], json!(1));
    let (_, page) = install.page("/acme/projects/second/issues?q=second").await;
    assert_eq!(page["issues"]["total"], json!(0));
    // This list has only the open ones.
    let closed = json!({ "address": null, "view": "closed", "query": {}, "cursor": null });
    assert_eq!(install.act("issues/show", closed).await.0, StatusCode::BAD_REQUEST);
}
