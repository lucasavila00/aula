//! The answers to the frontend server: the calls of `crates/aula-cloud-s2s-contract`, and git.

use std::collections::BTreeMap;
use std::io;
use std::sync::{Arc, PoisonError};

use aula_cloud_s2s_contract::{
    ASK_SPEECH, AnotherContract, AskSpeech, BaseOf, BranchOf, CONTRACT, Call, ChangesOf,
    CloseDraft, Log, MakeRepository, OneCommit, Paths, Publish, READ_FILE, ReadFile, RepositoryId,
    SETTINGS, SquashedBy, Tree, VersionCommits, answered,
};
use aula_cloud_store::people::PersonId;
use aula_cloud_store::projects::ProjectId;
use aula_cloud_store::{Failure, database};
use aula_diagnostic::causes;
use aula_git_server::{Head, Host, Push};
use axum::body::Body;
use axum::extract::{Request, State};
use axum::http::{HeaderMap, StatusCode, header};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse as _, Response};
use axum::routing::{get, post};
use axum::{Json, Router};

use crate::{GitBuild, speech};

type Server = State<Arc<GitBuild>>;

/// The answer of each request. `/health` and the speech of the builds need no token.
///
/// # Errors
///
/// The folder of the hook of git cannot be made.
pub fn router(server: &Arc<GitBuild>) -> io::Result<Router> {
    let most = server.settings.limits.max_file_megabytes;
    let git = aula_git_server::router(server.repositories.clone(), Git(server.clone()), most)?;
    let calls = Router::new()
        .route(READ_FILE, post(file))
        .route(ASK_SPEECH, post(ask_speech))
        .merge(on(|server, MakeRepository { repository }| async move {
            server.git.create(&id(repository)).await
        }))
        .merge(on(|server, Log { repository, at }| async move {
            server.git.read(&id(repository), |git| git.log(&at))
        }))
        .merge(on(|server, OneCommit { repository, commit }| async move {
            server.git.read(&id(repository), |git| git.commit(&commit))
        }))
        .merge(on(|server, BaseOf { repository, commit }| async move {
            server.git.base(&id(repository), &commit).await
        }))
        .merge(on(|server, SquashedBy { repository, commit }| async move {
            server.git.squashed(&id(repository), &commit).await
        }))
        .merge(on(|server, VersionCommits { repository, commit }| async move {
            server.git.version_commits(&id(repository), &commit).await
        }))
        .merge(on(|server, BranchOf { repository, commit }| async move {
            server.git.branch_of(&id(repository), &commit).await
        }))
        .merge(on(|server, Tree { repository, id: tree }| async move {
            server.git.read(&id(repository), |git| git.tree(&tree))
        }))
        .merge(on(|server, Paths { repository, commit }| async move {
            server.git.paths(&id(repository), &commit).await
        }))
        .merge(on(|server, ChangesOf { repository, base, head }| async move {
            server.git.read(&id(repository), |git| git.changes(base.as_ref(), &head))
        }))
        .merge(on(|server, publish: Publish| async move { server.publish(publish).await }))
        .merge(on(|server, close: CloseDraft| async move {
            let CloseDraft { repository, draft, commit, person } = close;
            server.close_draft(&id(repository), &draft, &commit, &PersonId::of(person)).await
        }))
        .with_state(server.clone())
        .merge(git)
        .layer(middleware::from_fn_with_state(server.clone(), check));
    Ok(Router::new()
        .route("/health", get(health))
        .merge(speech::router())
        .with_state(server.clone())
        .merge(calls))
}

/// The project of a repository.
fn id(repository: RepositoryId) -> ProjectId {
    ProjectId::of(repository)
}

/// The route of the call `C`.
fn on<C: Call, Answer>(answer: fn(Arc<GitBuild>, C) -> Answer) -> Router<Arc<GitBuild>>
where
    Answer: Future<Output = Result<C::Answer, Failure>> + Send + 'static,
{
    Router::new().route(
        C::PATH,
        post(async move |State(server): Server, Json(call): Json<C>| {
            // The server that asks can go away: the work goes on to its end.
            match tokio::spawn(answer(server, call)).await {
                Ok(Ok(answer)) => Json(answer).into_response(),
                Ok(Err(failure)) => failed(C::PATH, &causes(&*failure)),
                Err(error) => failed(C::PATH, &causes(&error)),
            }
        }),
    )
}

async fn file(State(server): Server, Json(call): Json<ReadFile>) -> Response {
    match server.git.read(&id(call.repository), |git| git.blob(&call.id)) {
        Ok(Some(bytes)) => bytes.into_response(),
        Ok(None) => (StatusCode::NOT_FOUND, "there is no such file").into_response(),
        Err(failure) => failed(READ_FILE, &causes(&*failure)),
    }
}

async fn ask_speech(State(server): Server, Json(call): Json<AskSpeech>) -> Response {
    match speech::of_url(server, call).await {
        Ok(Ok(answer)) => answered("application/octet-stream", Ok(answer)).map(Body::from),
        Ok(Err(refusal)) => (StatusCode::UNPROCESSABLE_ENTITY, Json(refusal)).into_response(),
        Err(failure) => failed(ASK_SPEECH, &causes(&*failure)),
    }
}

/// The answer of a call that failed. The log has the reason.
pub fn failed(path: &str, why: &str) -> Response {
    eprintln!("aula-cloud error: the call {path}: {why}");
    (StatusCode::INTERNAL_SERVER_ERROR, "the log of aula-cloud-git-build has the error")
        .into_response()
}

/// Lets in only the frontend server with the same calls. It writes in the log which settings are different there.
async fn check(State(server): Server, request: Request, next: Next) -> Response {
    match refusal(&server, request.headers()) {
        Some(refusal) => refusal.into_response(),
        None => {
            compare_settings(&server, request.headers());
            next.run(request).await
        }
    }
}

fn refusal(server: &GitBuild, headers: &HeaderMap) -> Option<(StatusCode, String)> {
    let of = |name| headers.get(name).and_then(|value| value.to_str().ok());
    let token = of(header::AUTHORIZATION.as_str()).and_then(|value| value.strip_prefix("Bearer "));
    if token != Some(&server.token) {
        eprintln!(
            "aula-cloud error: a request has another token than that of the database: the two servers must have the \
             same `databaseUrl`"
        );
        return Some((StatusCode::UNAUTHORIZED, "another token".to_owned()));
    }
    let contract = of(CONTRACT).unwrap_or("none");
    if contract != server.contract {
        let contracts = AnotherContract { bff: contract, git_build: &server.contract };
        eprintln!("aula-cloud error: {contracts}");
        return Some((StatusCode::CONFLICT, server.contract.clone()));
    }
    None
}

/// Writes a line in the log for each setting that has another value in the frontend server: one time, not for each request.
fn compare_settings(server: &GitBuild, headers: &HeaderMap) {
    let theirs = headers.get(SETTINGS).map(|value| serde_json::from_slice(value.as_bytes()));
    let Some(Ok(theirs)) = theirs else { return };
    let theirs: BTreeMap<String, String> = theirs;
    for (name, ours) in server.settings.shared() {
        let Some(theirs) = theirs.get(&name).filter(|theirs| **theirs != ours) else { continue };
        let line = format!(
            "the setting {name} is {theirs:?} in aula-cloud-bff.jsonc and {ours:?} in aula-cloud-git-build.jsonc: give \
             the two files the same value"
        );
        let mut different = server.different.lock().unwrap_or_else(PoisonError::into_inner);
        if !different.contains(&line) {
            eprintln!("aula-cloud warning: {line}");
            different.insert(line);
        }
    }
}

/// Says if the database answers: for a probe.
async fn health(State(server): Server) -> Response {
    match database::check(&server.store.database).await {
        Ok(()) => "ok\n".into_response(),
        Err(failure) => {
            eprintln!("aula-cloud error: the database gives no answer: {}", causes(&*failure));
            let why = "the database of aula-cloud gives no answer: the log has the error\n";
            (StatusCode::SERVICE_UNAVAILABLE, why).into_response()
        }
    }
}

struct Git(Arc<GitBuild>);

impl Host for Git {
    async fn heads(&self, repository: &RepositoryId) -> io::Result<Vec<Head>> {
        self.0.heads(&id(repository.clone())).await.map_err(io::Error::other)
    }

    async fn pushed(&self, push: Push) -> Vec<String> {
        // Git has the commit: the push passed. The check of the server (`checks.rs`) does what this did not.
        self.0.pushed(&push).await.unwrap_or_else(|failure| {
            eprintln!("aula-cloud error: the push to {}: {}", push.repository, causes(&*failure));
            Vec::new()
        })
    }
}
