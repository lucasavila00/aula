//! Sends the requests of `requests.json` to a small app over HTTP, and compares the answers.

use std::collections::BTreeMap;

use aula_inertia::{
    Action, App, Endpoint, Fault, Inertia, Let, Lets, Page, Params, Props, Reply, Request,
    action_handler, away, endpoint_handler, failure, page_again, page_at, page_handler, redirect,
};
use axum::Router;
use axum::extract::{Request as Asked, State};
use axum::http::{HeaderMap, HeaderName, HeaderValue, Method, StatusCode};
use axum::response::{IntoResponse as _, Response};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::sync::Arc;
use url::Url;

const ORIGIN: &str = "https://app.example";

#[derive(Serialize)]
struct HomeProps {
    title: &'static str,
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

#[derive(Deserialize, Serialize)]
struct Video {
    repository: String,
    commit: String,
    video: String,
}

#[derive(Deserialize, Serialize)]
struct Remote {
    repository: String,
}

impl Props for Video {
    const COMPONENT: &str = "Video";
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

/// Each person with no header `X-Signed-Out`: the handler gets the name of the header `X-Name`. The repository `old` has the
/// main name `demo`.
struct Person;

const HOME: Page<(), (), HomeProps, Person> = Page::new("/", Person);
const BRANCH: Page<Branch, (), Branch, Person> =
    Page::new("/projects/{repository}/drafts/{...branch}", Person);
const COMMITS: Page<Branch, CommitsSearch, CommitsProps, Person> =
    Page::new("/projects/{repository}/commits/{...branch}", Person);
const JOB: Page<Job, (), Job, Person> =
    Page::new("/repositories/{project}/jobs/{commit}/{kind}/{n}", Person);
const VIDEO: Page<Video, (), Video, Person> =
    Page::new("/r/{repository}/@{commit}/{video}/", Person);
const PUBLISH: Action<PublishDraft, Person> = Action::new("/actions/draft/publish", Person);
const RETRY: Action<RetryJob, Person> = Action::new("/actions/job/retry", Person);
const LEAVE: Action<Leave, Person> = Action::new("/actions/leave", Person);
const REMOTE: Endpoint<Remote, Person> =
    Endpoint::new(&[Method::GET, Method::POST], "/git/{repository}.git", Person, 0);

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

    fn fault(&self, fault: Fault) -> (StatusCode, String) {
        assert_eq!(fault.to_string(), "invalid HTTP header name");
        (StatusCode::INTERNAL_SERVER_ERROR, "the server failed".to_owned())
    }

    async fn error(&self, _request: &Request, status: StatusCode, message: String) -> ErrorProps {
        ErrorProps { status: status.as_u16(), message }
    }
}

impl Lets<Person> for Server {
    type Asker = String;

    async fn let_in(
        &self,
        _: &Person,
        request: &Request,
        params: &Params,
    ) -> Result<Let<String>, Reply> {
        if request.headers.contains_key("x-signed-out") {
            return Err(away("/login?next=%2F", HeaderMap::new()));
        }
        let name = request.headers.get("x-name").map_or(Ok(""), |name| name.to_str())?;
        let old = params.get("repository") == Some("old");
        let main = old.then(|| ("repository", "demo".to_owned()));
        Ok(Let { main, ..Let::new(name.to_owned()) })
    }
}

async fn home(_: Server, _: String, _: Request, (): (), (): ()) -> Result<HomeProps, Reply> {
    Ok(HomeProps { title: "Home" })
}

async fn branch(_: Server, _: String, _: Request, path: Branch, (): ()) -> Result<Branch, Reply> {
    Ok(path)
}

async fn video(_: Server, _: String, _: Request, path: Video, (): ()) -> Result<Video, Reply> {
    Ok(path)
}

async fn remote(_: Server, name: String, request: Asked, path: Remote) -> String {
    format!("{} asks {} for {}", name, request.uri(), path.repository)
}

async fn commits(
    _: Server,
    _: String,
    _: Request,
    path: Branch,
    search: CommitsSearch,
) -> Result<CommitsProps, Reply> {
    let Branch { repository, branch } = path;
    Ok(CommitsProps { repository, branch, offset: search.offset.unwrap_or(0.0), view: search.view })
}

async fn job(_: Server, _: String, _: Request, path: Job, (): ()) -> Result<Job, Reply> {
    Ok(path)
}

async fn publish(
    _: Server,
    _: String,
    request: Request,
    body: PublishDraft,
) -> Result<Reply, Reply> {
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
        Some("reply=fault") => return Err("a b".parse::<HeaderName>().unwrap_err().into()),
        Some("reply=page") => page_at(&BRANCH, &path, &(), &path),
        Some("reply=errors") => page_again("/", &HomeErrors { id: "taken" }),
        _ => redirect(COMMITS.href(&path, &CommitsSearch { offset: Some(30.0), view: None })),
    })
}

async fn retry(_: Server, _: String, _: Request, body: RetryJob) -> Result<Reply, Reply> {
    let kind = match (body.redirect, body.code_mode) {
        (After::Build, true) => "build",
        (After::Build, false) | (After::Commit, _) => "commit",
    };
    let path = Job { project: "@a:b".into(), commit: "x/y z".into(), kind: kind.into(), n: body.n };
    Ok(redirect(JOB.href(&path, &())))
}

async fn leave(_: Server, _: String, _: Request, _: Leave) -> Result<Reply, Reply> {
    Ok(redirect("/"))
}

async fn answer(
    State((server, inertia)): State<(Server, Arc<Inertia<Server>>)>,
    request: Asked,
) -> Response {
    let found = inertia.fetch(&server, request).await.unwrap();
    found.unwrap_or_else(|| (StatusCode::NOT_FOUND, "not found").into_response())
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

const HEADERS: [&str; 7] =
    ["allow", "content-type", "location", "set-cookie", "vary", "x-inertia", "x-inertia-location"];

#[tokio::test]
async fn each_request_gets_its_answer() {
    let inertia = Inertia::new()
        .page(HOME, page_handler(home))
        .page(BRANCH, page_handler(branch))
        .page(COMMITS, page_handler(commits))
        .page(JOB, page_handler(job))
        .page(VIDEO, page_handler(video))
        .action(PUBLISH, action_handler(publish))
        .action(RETRY, action_handler(retry))
        .action(LEAVE, action_handler(leave))
        .endpoint(REMOTE, endpoint_handler(remote));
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
    let page: Page<Branch, (), Branch, Person> = Page::new("/projects/{name}", Person);
    let _ = Inertia::<Server>::new().page(page, page_handler(branch));
}
