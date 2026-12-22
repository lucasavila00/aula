//! Sends the requests of `requests.json` to a small app over HTTP. The test of the TypeScript server
//! (`packages/aula-inertia/test/server.test.ts`) has the same app and the same requests.

use std::collections::BTreeMap;

use aula_inertia::{
    Action, App, Fault, Inertia, Page, Props, Reply, Request, away, failure, page_at, redirect,
};
use axum::Router;
use axum::extract::State;
use axum::http::{HeaderMap, HeaderValue, StatusCode};
use axum::response::Response;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::sync::Arc;
use url::Url;

const ORIGIN: &str = "https://app.example";

#[derive(Serialize)]
struct HomeProps {
    title: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    errors: Option<HomeErrors>,
}

#[derive(Serialize)]
struct HomeErrors {
    id: &'static str,
}

#[derive(Deserialize, Serialize)]
struct Branch {
    repository: String,
    branch: String,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
enum View {
    Changes,
    Videos,
}

#[derive(Deserialize, Serialize)]
struct CommitsSearch {
    offset: Option<f64>,
    view: Option<View>,
}

#[derive(Serialize)]
struct CommitsProps {
    repository: String,
    branch: String,
    offset: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    view: Option<View>,
}

#[derive(Deserialize, Serialize)]
struct Job {
    project: String,
    commit: String,
    kind: String,
    n: f64,
}

#[derive(Serialize)]
struct ErrorProps {
    status: u16,
    message: String,
}

impl Props for HomeProps {
    const COMPONENT: &str = "Home";
}
impl Props for Branch {
    const COMPONENT: &str = "Branch";
}
impl Props for CommitsProps {
    const COMPONENT: &str = "Commits";
}
impl Props for Job {
    const COMPONENT: &str = "Job";
}
impl Props for ErrorProps {
    const COMPONENT: &str = "Error";
}

#[derive(Deserialize)]
struct PublishDraft {
    repository: String,
    branch: String,
    #[expect(dead_code, reason = "the check of the body reads it")]
    commit: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
enum After {
    Build,
    Commit,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RetryJob {
    code_mode: bool,
    n: f64,
    redirect: After,
}

#[derive(Deserialize)]
struct Leave {}

const HOME: Page<(), (), HomeProps> = Page::new("/");
const BRANCH: Page<Branch, (), Branch> = Page::new("/projects/{repository}/drafts/{...branch}");
const COMMITS: Page<Branch, CommitsSearch, CommitsProps> =
    Page::new("/projects/{repository}/commits/{...branch}");
const JOB: Page<Job, (), Job> = Page::new("/repositories/{project}/jobs/{commit}/{kind}/{n}");
const PUBLISH: Action<PublishDraft> = Action::new("/actions/draft/publish");
const RETRY: Action<RetryJob> = Action::new("/actions/job/retry");
const LEAVE: Action<Leave> = Action::new("/actions/leave");

#[derive(Clone)]
struct Server {
    url: Url,
}

impl App for Server {
    type Error = ErrorProps;

    fn version(&self) -> &'static str {
        "1"
    }

    fn url(&self) -> &Url {
        &self.url
    }

    fn document(&self, page: &str) -> String {
        format!("<html>{page}</html>")
    }

    async fn guard(&self, request: &Request) -> Result<(), Reply> {
        if request.headers.contains_key("x-signed-out") {
            return Err(away("/login?next=%2F", HeaderMap::new()));
        }
        Ok(())
    }

    async fn error(
        &self,
        _request: &Request,
        status: StatusCode,
        message: String,
    ) -> Result<ErrorProps, Fault> {
        Ok(ErrorProps { status: status.as_u16(), message })
    }
}

async fn home(_: Server, _: Request, (): (), (): ()) -> Result<HomeProps, Reply> {
    Ok(HomeProps { title: "Home", errors: None })
}

async fn branch(_: Server, _: Request, path: Branch, (): ()) -> Result<Branch, Reply> {
    Ok(path)
}

async fn commits(
    _: Server,
    _: Request,
    path: Branch,
    search: CommitsSearch,
) -> Result<CommitsProps, Reply> {
    let Branch { repository, branch } = path;
    Ok(CommitsProps { repository, branch, offset: search.offset.unwrap_or(0.0), view: search.view })
}

async fn job(_: Server, _: Request, path: Job, (): ()) -> Result<Job, Reply> {
    Ok(path)
}

async fn publish(_: Server, request: Request, body: PublishDraft) -> Result<Reply, Reply> {
    let path = Branch { repository: body.repository, branch: body.branch };
    Ok(match request.url.query() {
        Some("reply=away") => {
            let cookie = HeaderValue::from_static("session=; Max-Age=0");
            away(
                "https://login.example/out",
                HeaderMap::from_iter([("set-cookie".parse()?, cookie)]),
            )
        }
        Some("reply=failure") => return Err(failure(StatusCode::UNPROCESSABLE_ENTITY, "no")),
        Some("reply=page") => page_at(&BRANCH, &path, &(), &path),
        Some("reply=errors") => page_at(
            &HOME,
            &(),
            &(),
            &HomeProps { title: "Home", errors: Some(HomeErrors { id: "taken" }) },
        ),
        _ => redirect(COMMITS.href(&path, &CommitsSearch { offset: Some(30.0), view: None })),
    })
}

async fn retry(_: Server, _: Request, body: RetryJob) -> Result<Reply, Reply> {
    let kind = match (body.redirect, body.code_mode) {
        (After::Build, true) => "build",
        (After::Build, false) | (After::Commit, _) => "commit",
    };
    let path = Job { project: "@a:b".into(), commit: "x/y z".into(), kind: kind.into(), n: body.n };
    Ok(redirect(JOB.href(&path, &())))
}

async fn leave(_: Server, _: Request, _: Leave) -> Result<Reply, Reply> {
    Ok(redirect("/"))
}

/// The answer of the server: a path that the app does not have is `no page`.
async fn answer(
    State((server, inertia)): State<(Server, Arc<Inertia<Server>>)>,
    request: axum::extract::Request,
) -> Response {
    let (parts, body) = request.into_parts();
    let request = Request::new(&server, &parts);
    let answer = inertia.fetch(&server, &request, body).await.unwrap();
    answer.unwrap_or_else(|| {
        let mut missing = Response::new("no page".into());
        *missing.status_mut() = StatusCode::NOT_FOUND;
        missing
            .headers_mut()
            .insert("content-type", HeaderValue::from_static("text/plain; charset=utf-8"));
        missing
    })
}

/// A request of `requests.json`.
#[derive(Deserialize)]
struct Case {
    name: String,
    method: String,
    path: String,
    #[serde(default)]
    headers: BTreeMap<String, String>,
    /// A text is the body itself. Another value is the body as JSON.
    body: Option<Value>,
    answer: Answer,
}

#[derive(Debug, Deserialize, PartialEq)]
struct Answer {
    status: u16,
    /// The headers of `HEADERS` that the answer has.
    headers: BTreeMap<String, String>,
    /// A text, or the value of a JSON body. No field: any body.
    body: Option<Value>,
}

const HEADERS: [&str; 6] =
    ["content-type", "location", "set-cookie", "vary", "x-inertia", "x-inertia-location"];

#[tokio::test]
async fn the_answers_are_those_of_the_typescript_server() {
    let inertia = Inertia::new()
        .page(HOME, home)
        .page(BRANCH, branch)
        .page(COMMITS, commits)
        .page(JOB, job)
        .action(PUBLISH, publish)
        .action(RETRY, retry)
        .action(LEAVE, leave);
    let server = Server { url: ORIGIN.parse().unwrap() };
    let router = Router::new().fallback(answer).with_state((server, Arc::new(inertia)));
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(listener, router).await });

    let client =
        reqwest::Client::builder().redirect(reqwest::redirect::Policy::none()).build().unwrap();
    let cases: Vec<Case> = serde_json::from_str(include_str!("requests.json")).unwrap();
    for case in cases {
        let mut request =
            client.request(case.method.parse().unwrap(), format!("{address}{}", case.path));
        for (name, value) in &case.headers {
            request = request.header(name, value);
        }
        request = match case.body {
            None => request,
            Some(Value::String(text)) => request.body(text),
            Some(json) => request.body(json.to_string()),
        };
        let answer = request.send().await.unwrap();
        let header = |name: &str| {
            Some((name.to_owned(), answer.headers().get(name)?.to_str().unwrap().to_owned()))
        };
        let headers: BTreeMap<_, _> = HEADERS.into_iter().filter_map(header).collect();
        let status = answer.status().as_u16();
        let text = answer.text().await.unwrap();
        let body = case.answer.body.as_ref().map(|expected| match expected {
            Value::String(_) => Value::String(text),
            _ => serde_json::from_str(&text).unwrap(),
        });
        assert_eq!(Answer { status, headers, body }, case.answer, "{}", case.name);
    }
}

#[test]
#[should_panic(expected = "the parameters of /projects/{name} are the fields of its type")]
fn a_page_whose_type_is_not_its_path_is_refused() {
    let page: Page<Branch, (), Branch> = Page::new("/projects/{name}");
    let _ = Inertia::<Server>::new().page(page, branch);
}
