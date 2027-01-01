//! Sends the requests of `requests.json` to a small app over HTTP, and compares the answers.

use std::collections::BTreeMap;

use aula_inertia::typescript::Declaration;
use aula_inertia::{
    App, Cache, Fault, Inertia, Let, Lets, Method, Page, Params, Props, Reply, Request,
    action_handler, away, endpoint_handler, failure, page_again, page_handler, page_here, redirect,
};
use axum::Router;
use axum::body::to_bytes;
use axum::extract::{self, State};
use axum::http::{HeaderMap, HeaderName, HeaderValue, StatusCode};
use axum::response::{IntoResponse as _, Response};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::sync::Arc;
use ts_rs::TS;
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

#[derive(Deserialize, Serialize, TS)]
struct Recipe {
    kitchen: String,
    recipe: String,
}

#[derive(Deserialize, Serialize, TS)]
#[serde(rename_all = "lowercase")]
enum View {
    Notes,
    Photos,
}

#[derive(Deserialize, Serialize, TS)]
struct ReviewsSearch {
    offset: Option<usize>,
    view: Option<View>,
}

#[derive(Serialize)]
struct ReviewsProps {
    kitchen: String,
    recipe: String,
    offset: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    view: Option<View>,
}

#[derive(Deserialize, Serialize, TS)]
struct Print {
    kitchen: String,
    edition: String,
    kind: String,
    n: i64,
}

#[derive(Deserialize, Serialize, TS)]
struct Step {
    kitchen: String,
    recipe: String,
    step: i64,
}

#[derive(Serialize)]
struct ErrorProps {
    status: u16,
    message: String,
}

#[derive(Deserialize, Serialize)]
struct Feed {
    kitchen: String,
}

#[derive(Deserialize, Serialize)]
struct File {
    name: String,
}

impl Props for HomeProps {
    const COMPONENT: &str = "Home";
}
impl Props for Recipe {
    const COMPONENT: &str = "Recipe";
}
impl Props for Step {
    const COMPONENT: &str = "Step";
}
impl Props for ReviewsProps {
    const COMPONENT: &str = "Reviews";
}
impl Props for Print {
    const COMPONENT: &str = "Print";
}
impl Props for ErrorProps {
    const COMPONENT: &str = "Error";
}

#[derive(Deserialize, TS)]
struct PublishRecipe {
    kitchen: String,
    recipe: String,
    #[expect(dead_code, reason = "the check of the body reads it")]
    edition: String,
}

#[derive(Deserialize, TS)]
#[serde(rename_all = "lowercase")]
enum After {
    Paper,
    Screen,
}

#[derive(Deserialize, TS)]
#[serde(rename_all = "camelCase")]
struct RetryPrint {
    big_print: bool,
    n: i64,
    redirect: After,
}

#[derive(Deserialize, TS)]
struct Leave {}

/// Who can ask for a path.
pub mod who {
    /// Each person with no header `X-Signed-Out`: the handler gets the name of the header `X-Name`. The kitchen `old` has
    /// the main name `demo`.
    pub struct Person;
    /// Anyone. The handler does not learn who asks.
    pub struct Anyone;
}

/// The same as data.
#[derive(Clone, Copy, Debug)]
pub enum Who {
    /// `who::Person`.
    Person,
    /// `who::Anyone`.
    Anyone,
}

impl Who {
    const fn needs_no_sign_in(&self) -> bool {
        matches!(self, Self::Anyone)
    }
}

aula_inertia::routes! {
    scope who: Person, cache: Nobody {
        page "/" => HOME() -> HomeProps;
        page "/kitchens/{kitchen}/recipes/{...recipe}/{step}" => STEP(path: Step) -> Step;
        page "/kitchens/{kitchen}/recipes/{...recipe}" => RECIPE(path: Recipe) -> Recipe;
        page "/kitchens/{kitchen}/reviews/{...recipe}" => REVIEWS(path: Recipe, query: ReviewsSearch) -> ReviewsProps;
        page "/kitchens/{kitchen}/prints/{edition}/{kind}/{n}" => PRINT(path: Print) -> Print;

        action "/actions/recipe/publish" => PUBLISH(body: PublishRecipe);
        action "/actions/print/retry" => RETRY(body: RetryPrint);
        action "/{kitchen}/actions/leave" => LEAVE(path: Feed, body: Leave);

        get | post "/feed/{kitchen}" => FEED(path: Feed);
    }

    scope who: Anyone, cache: CdnAndBrowser {
        any "/files/{name}" => FILE(path: File), max_body: 8;
    }
}

#[derive(Clone)]
struct Server {
    url: Url,
}

impl App for Server {
    type Refusal = String;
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

impl Lets<who::Person> for Server {
    type Asker = String;

    async fn let_in(
        &self,
        _: &who::Person,
        request: &Request,
        params: &Params,
    ) -> Result<Let<String>, Reply> {
        if request.headers.contains_key("x-signed-out") {
            return Err(away("/login?next=%2F", HeaderMap::new()));
        }
        let name = request.headers.get("x-name").map_or(Ok(""), |name| name.to_str())?;
        let old = params.get("kitchen") == Some("old");
        let main = old.then(|| ("kitchen", "demo".to_owned()));
        Ok(Let { main, ..Let::new(name.to_owned()) })
    }
}

async fn home(_: Server, _: String, _: Request, (): (), (): ()) -> Result<HomeProps, Reply> {
    Ok(HomeProps { title: "Home" })
}

async fn recipe(_: Server, _: String, _: Request, path: Recipe, (): ()) -> Result<Recipe, Reply> {
    Ok(path)
}

async fn step(_: Server, _: String, _: Request, path: Step, (): ()) -> Result<Step, Reply> {
    Ok(path)
}

impl Lets<who::Anyone> for Server {
    type Asker = ();

    async fn let_in(&self, _: &who::Anyone, _: &Request, _: &Params) -> Result<Let<()>, Reply> {
        Ok(Let::new(()))
    }
}

async fn file(_: Server, (): (), request: extract::Request, path: File) -> String {
    let (parts, body) = request.into_parts();
    let body = to_bytes(body, FILE.most()).await.unwrap();
    format!("{} {}: {}", parts.method, path.name, String::from_utf8_lossy(&body))
}

async fn feed(_: Server, name: String, request: extract::Request, path: Feed) -> String {
    format!("{} asks {} for {}", name, request.uri(), path.kitchen)
}

async fn reviews(
    _: Server,
    _: String,
    _: Request,
    path: Recipe,
    search: ReviewsSearch,
) -> Result<ReviewsProps, Reply> {
    let Recipe { kitchen, recipe } = path;
    Ok(ReviewsProps { kitchen, recipe, offset: search.offset.unwrap_or(0), view: search.view })
}

async fn print(_: Server, _: String, _: Request, path: Print, (): ()) -> Result<Print, Reply> {
    Ok(path)
}

async fn publish(
    _: Server,
    _: String,
    request: Request,
    body: PublishRecipe,
) -> Result<Reply, Reply> {
    let path = Recipe { kitchen: body.kitchen, recipe: body.recipe };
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
        Some("reply=page") => {
            let url = request.url.join(&RECIPE.href(&path, &()))?;
            page_here(&Request { url, ..request }, &path, HeaderMap::new())
        }
        Some("reply=errors") => page_again("/", &HomeErrors { id: "taken" }),
        _ => redirect(REVIEWS.href(&path, &ReviewsSearch { offset: Some(30), view: None })),
    })
}

async fn retry(_: Server, _: String, _: Request, body: RetryPrint) -> Result<Reply, Reply> {
    let kind = match (body.redirect, body.big_print) {
        (After::Paper, true) => "paper",
        (After::Paper, false) | (After::Screen, _) => "screen",
    };
    let path =
        Print { kitchen: "@a:b".into(), edition: "x/y z".into(), kind: kind.into(), n: body.n };
    Ok(redirect(PRINT.href(&path, &())))
}

async fn leave(_: Server, _: String, _: Request, _: Leave) -> Result<Reply, Reply> {
    Ok(redirect("/"))
}

async fn answer(
    State((server, inertia)): State<(Server, Arc<Inertia<Server>>)>,
    request: extract::Request,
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
    let handlers = Handlers {
        HOME: page_handler(home),
        STEP: page_handler(step),
        RECIPE: page_handler(recipe),
        REVIEWS: page_handler(reviews),
        PRINT: page_handler(print),
        PUBLISH: action_handler(publish),
        RETRY: action_handler(retry),
        LEAVE: action_handler(leave),
        FEED: endpoint_handler(feed),
        FILE: endpoint_handler(file),
    };
    let server = Server { url: ORIGIN.parse().unwrap() };
    let router = Router::new().fallback(answer).with_state((server, Arc::new(handlers.table())));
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
#[should_panic(expected = "the parameters of /kitchens/{name} are the fields of its type")]
fn a_page_whose_type_is_not_its_path_is_refused() {
    let page: Page<Recipe, (), Recipe, who::Person> = Page::new("/kitchens/{name}", who::Person);
    let _ = Inertia::<Server>::new().page(page, page_handler(recipe));
}

#[test]
fn a_table_has_the_data_of_its_rows() {
    let rows = ROUTES.iter().map(|row| {
        let methods: Vec<_> = row.methods.iter().map(Method::as_str).collect();
        format!("{:?} {:?} {:?} {}", row.name, row.kind, row.who, methods.join(","))
    });
    let expected = [
        "HOME Page Person GET,HEAD",
        "STEP Page Person GET,HEAD",
        "RECIPE Page Person GET,HEAD",
        "REVIEWS Page Person GET,HEAD",
        "PRINT Page Person GET,HEAD",
        "PUBLISH Action Person POST",
        "RETRY Action Person POST",
        "LEAVE Action Person POST",
        "FEED Endpoint Person GET,HEAD,POST",
        "FILE Endpoint Anyone ",
    ];
    assert_eq!(rows.collect::<Vec<_>>(), expected);

    assert!(is_page("/kitchens/demo/recipes/a/b"));
    assert!(!is_page("/feed/demo") && !is_page("/demo/actions/leave") && !is_page("/none"));
    assert_eq!(cache("/files/a"), Cache::CdnAndBrowser);
    for path in ["/", "/feed/demo", "/none"] {
        assert_eq!(cache(path), Cache::Nobody, "{path}");
    }

    let mut client = Declaration::new(aula_typescript::File::new("Written by a test."));
    client.table("pages", declare_pages);
    client.table("actions", declare_actions);
    let text = client.text("");
    let (_, declaration) = text.split_once("export const declaration = ").unwrap();
    let expected = r#"{
  pages: {
    "/": { component: "Home" },
    "/kitchens/{kitchen}/recipes/{...recipe}/{step}": { component: "Step", params: parsers.Step },
    "/kitchens/{kitchen}/recipes/{...recipe}": { component: "Recipe", params: parsers.Recipe },
    "/kitchens/{kitchen}/reviews/{...recipe}": { component: "Reviews", params: parsers.Recipe, search: parsers.ReviewsSearch },
    "/kitchens/{kitchen}/prints/{edition}/{kind}/{n}": { component: "Print", params: parsers.Print },
  },
  actions: {
    "/actions/recipe/publish": parsers.PublishRecipe,
    "/actions/print/retry": parsers.RetryPrint,
    "/{kitchen}/actions/leave": parsers.Leave,
  },
} as const;
"#;
    assert_eq!(declaration, expected);
}
