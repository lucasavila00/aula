//! An unexpected error: the error page of a visit, the text of another request, and the log.

use super::*;

const SAID: &str = "aula-cloud failed: its log has the error";
const FROM: &str = "http://app.test/projects/finance/drafts?a=1";

/// The headers of a visit that a page of the app sends.
const VISIT: [(&str, &str); 4] = [
    ("cookie", "aula-session=ana"),
    ("x-inertia", "true"),
    ("x-inertia-version", "1.10.0"),
    ("referer", FROM),
];

/// The status of the answer, and its page or its text.
async fn read(answer: Response<Body>) -> (StatusCode, Value) {
    let status = answer.status();
    let body = to_bytes(answer.into_body(), usize::MAX).await.unwrap();
    let text = String::from_utf8(body.into()).unwrap();
    assert!(!text.contains("broken") && !text.contains("no such table"), "{text}");
    (status, serde_json::from_str(&text).unwrap_or_else(|_| json!(text.trim_end())))
}

/// Checks the error page at `url` for `user`. It has the way back to `FROM`.
fn failed((status, page): (StatusCode, Value), url: &str, user: Option<&str>) {
    assert_eq!(status, StatusCode::INTERNAL_SERVER_ERROR, "{page}");
    assert_eq!((&page["component"], &page["url"]), (&json!("Error"), &json!(url)));
    let props = &page["props"];
    assert_eq!((&props["status"], &props["message"]), (&json!(500), &json!(SAID)));
    assert_eq!(props["back"], "/projects/finance/drafts?a=1");
    assert_eq!((&props["bar"]["user"], &props["bar"]["home"]), (&json!(user), &json!("/")));
}

#[tokio::test(flavor = "multi_thread")]
async fn an_unexpected_error_gives_the_error_page() {
    let install = Install::new().await;
    install.finance().await;

    // A page.
    install.sql("ALTER TABLE builds RENAME TO broken").await;
    let path = "/projects/finance/builds";
    failed(read(install.send(path, &VISIT).await).await, path, Some(ANA));
    // A request that is no visit gets text.
    let (status, text) = read(install.send(path, &VISIT[..1]).await).await;
    assert_eq!((status, text), (StatusCode::INTERNAL_SERVER_ERROR, json!(SAID)));
    install.sql("ALTER TABLE broken RENAME TO builds").await;

    // An action. A reload of its error page loads the page that sent it.
    install
        .sql(
            "CREATE TRIGGER broken BEFORE INSERT ON projects
             BEGIN SELECT RAISE(ABORT, 'broken'); END",
        )
        .await;
    let mut request = Request::post("/actions/project/create")
        .header(header::HOST, "app.test")
        .header(header::ORIGIN, "http://app.test")
        .header(header::CONTENT_TYPE, "application/json");
    for (name, value) in VISIT {
        request = request.header(name, value);
    }
    let body = json!({ "name": "Money", "address": "money" }).to_string();
    let request = request.body(Body::from(body)).unwrap();
    let answer = router(&install.server).unwrap().oneshot(request).await.unwrap();
    failed(read(answer).await, "/projects/finance/drafts?a=1", Some(ANA));

    // The server cannot read the person: the page has no name.
    install.sql("ALTER TABLE sign_ins RENAME TO broken_sign_ins").await;
    failed(read(install.send(path, &VISIT).await).await, path, None);
    // The first thing that the server reads for a video link is its key.
    install.sql("ALTER TABLE projects RENAME TO broken_projects").await;
    let link = "/r/finance/bonds/";
    failed(read(install.send(link, &VISIT).await).await, link, None);
}

/// The test above, in a program of its own: its log has each of the 5 errors one time.
#[test]
fn the_log_has_each_unexpected_error_one_time() {
    let test = "pages::tests::faults::an_unexpected_error_gives_the_error_page";
    let mut program = Command::new(std::env::current_exe().unwrap());
    let output = program.args(["--exact", test, "--nocapture"]).output().unwrap();
    let log = String::from_utf8(output.stderr).unwrap();
    assert!(output.status.success(), "{log}");
    let errors: Vec<_> = log.lines().filter(|line| line.contains("aula-cloud error: ")).collect();
    assert_eq!(errors.len(), 5, "{log}");
    let causes = ["builds", "builds", "broken", "sign_ins", ""];
    for (error, cause) in errors.iter().zip(causes) {
        assert!(error.contains("database") && error.contains(cause), "{error}");
    }
}
