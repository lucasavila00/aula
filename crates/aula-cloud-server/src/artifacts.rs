//! `/api/artifacts/`: the read requests of the Code tab. The web app sends them with the package
//! `@cloudflare/artifacts`, which sets the paths and the format of the answers. One path has another
//! name here: `commits` for `log`, which ad blockers refuse.
//!
//! | Path after `/api/artifacts/namespaces/default/repos/<address>` | Answer |
//! | --- | --- |
//! | (nothing) | The repository, with its main address |
//! | `/commits?ref&limit&offset` | The commits of a ref, newest first |
//! | `/_sdk/refs` | The branches |
//! | `/_sdk/paths?ref` or `?tree` | The path of each file of a ref or of a folder |
//! | `/commit/<id>`, `/tree/<id>`, `/blob/<id>` | A commit, a folder, the bytes of a file |
//! | `/file?ref&path`, `/raw/<ref>/<path>` | The bytes of the file at a path |
//!
//! Each request needs a sign-in. Nothing writes here.

use std::io;

use aula_cloud_contract::{ARTIFACTS, FilePath};
use aula_git_server::{Commit, CommitId, Entry, EntryType, Repository, Version, remote};
use axum::extract::Request;
use axum::http::request::Parts;
use axum::http::{HeaderName, HeaderValue, Method, StatusCode, header};
use axum::response::{IntoResponse as _, Response};
use percent_encoding::percent_decode_str;
use serde_json::{Value, json};
use url::form_urlencoded;

use crate::answer::{Failure, text};
use crate::pages::WebApp;
use crate::pages::view::reading;
use crate::projects::{Owner, ProjectRow, Unarchived};
use crate::server::Server;
use crate::sign_in::Renewed;

/// The start of each path, after the one of the row.
const REPOSITORIES: &str = "namespaces/default/repos/";

/// The answer of a request that is not refused.
enum Data {
    Json(Value),
    File { kind: &'static str, bytes: Vec<u8> },
}

/// A refused request, or an error of the disk.
enum Refused {
    Request { status: StatusCode, code: u32, message: String },
    Fault(io::Error),
}

impl From<io::Error> for Refused {
    fn from(error: io::Error) -> Self {
        Self::Fault(error)
    }
}

fn bad(message: impl Into<String>) -> Refused {
    Refused::Request { status: StatusCode::BAD_REQUEST, code: 10100, message: message.into() }
}

fn missing(what: &str) -> Refused {
    let message = format!("{what} not found");
    Refused::Request { status: StatusCode::NOT_FOUND, code: 10200, message }
}

/// The answer of each path of the API.
pub async fn answer(
    app: WebApp,
    (): (),
    request: Request,
    _: FilePath,
) -> Result<Response, Failure> {
    let server = app.server;
    let (Parts { method, uri, headers, .. }, _) = request.into_parts();
    // A `/` in a part has `%2F`, so this reads the parts of the path as it came.
    let root = ARTIFACTS.href(&FilePath { path: REPOSITORIES.to_owned() });
    let path = uri.path().strip_prefix(&root).unwrap_or_default();
    let mut parts = path.split('/').map(|part| percent_decode_str(part).decode_utf8_lossy());
    let address = parts.next().unwrap_or_default();
    let route: Vec<_> = parts.collect();
    let person = server.person(&headers).await?;
    let project = match &person {
        Renewed::Signed(person) => server.readable(&address, person.in_web_app()).await?,
        Renewed::Ended | Renewed::Unavailable => {
            server.owner(&address).await?.and_then(Owner::open).map(Unarchived::into_inner)
        }
    };
    if route == ["log"] {
        return Ok(text(StatusCode::NOT_FOUND, "not found"));
    }
    let refused = |status, message| Err(Refused::Request { status, code: 0, message });
    let data = if matches!(person, Renewed::Ended) {
        refused(StatusCode::UNAUTHORIZED, "sign in again".to_owned())
    } else if matches!(person, Renewed::Unavailable) {
        refused(StatusCode::SERVICE_UNAVAILABLE, server.try_again().to_string())
    } else if method != Method::GET && method != Method::HEAD {
        refused(StatusCode::FORBIDDEN, "this server only reads".to_owned())
    } else {
        reading(|| {
            let project = project.ok_or_else(|| missing("Repo"))?;
            let repository = server.repositories.read(project.id.repository())?;
            let repository = repository.ok_or_else(|| missing("Repo"))?;
            let route: Vec<_> = route.iter().map(|part| &**part).collect();
            read(&server, &project, &repository, &route, uri.query().unwrap_or_default())
        })
    };
    let (status, kind, body) = match data {
        Ok(Data::File { kind, bytes }) => (StatusCode::OK, kind, bytes),
        Ok(Data::Json(result)) => {
            (StatusCode::OK, "application/json", envelope(true, &result, &json!([])))
        }
        Err(Refused::Request { status, code, message }) => {
            let errors = json!([{ "code": code, "message": message }]);
            (status, "application/json", envelope(false, &Value::Null, &errors))
        }
        Err(Refused::Fault(error)) => return Err(error.into()),
    };
    // A file of a repository never runs on the origin of the app.
    const SAFE: [(HeaderName, HeaderValue); 3] = [
        (header::CACHE_CONTROL, HeaderValue::from_static("private, no-store")),
        (header::X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff")),
        (header::CONTENT_SECURITY_POLICY, HeaderValue::from_static("default-src 'none'; sandbox")),
    ];
    Ok((status, [(header::CONTENT_TYPE, kind)], SAFE, body).into_response())
}

fn envelope(success: bool, result: &Value, errors: &Value) -> Vec<u8> {
    let body = json!({ "result": result, "success": success, "errors": errors, "messages": [] });
    body.to_string().into_bytes()
}

fn read(
    server: &Server,
    project: &ProjectRow,
    repository: &Repository,
    route: &[&str],
    query: &str,
) -> Result<Data, Refused> {
    let value = |name: &str| {
        let mut query = form_urlencoded::parse(query.as_bytes());
        query.find(|(key, _)| key == name).map(|(_, value)| value.into_owned())
    };
    let at = || value("ref").unwrap_or_else(|| "main".to_owned());
    let address = &project.address;
    Ok(match route {
        [] => Data::Json(json!({
            "id": address.as_str(),
            "name": address.as_str(),
            "description": null,
            "default_branch": "main",
            "source": null,
            "read_only": project.archived.is_some(),
            "remote": remote(&server.settings.app.url, address.as_str()),
        })),
        ["commits"] => {
            const LIMIT: &str = "limit must be a whole number from 1 to 1000";
            const OFFSET: &str = "offset must be a whole number of at least 0";
            let number = |name, otherwise, refusal| {
                value(name).map_or(Ok(otherwise), |text| text.parse().map_err(|_| bad(refusal)))
            };
            let limit: usize = number("limit", 50, LIMIT)?;
            if !(1..=1000).contains(&limit) {
                return Err(bad(LIMIT));
            }
            let log = repository.log(&at(), number("offset", 0, OFFSET)?, limit)?;
            let versions = repository.versions(&repository.refs()?)?;
            Data::Json(log.iter().map(|commit| commit_json(commit, &versions)).collect())
        }
        ["_sdk", "refs"] => {
            let refs = repository.refs()?;
            let branches = refs.branches();
            let branches: Value = branches
                .map(|(name, commit)| json!({ "name": name, "hash": commit.as_str() }))
                .collect();
            let main = refs.main().map(|_| "main");
            Data::Json(json!({ "defaultBranch": main, "branches": branches, "tags": [] }))
        }
        ["_sdk", "paths"] => {
            let tree = match value("tree") {
                Some(tree) => Some(tree),
                None => repository.folder(&at(), "")?,
            };
            let mut paths = Vec::new();
            add_paths(repository, &tree.ok_or_else(|| missing("Tree"))?, "", &mut paths)?;
            Data::Json(paths.into())
        }
        ["commit", id] => {
            let commit = repository.commit(&CommitId::parse(id).ok_or_else(|| not_an_id(id))?)?;
            let versions = repository.versions(&repository.refs()?)?;
            Data::Json(commit_json(&commit.ok_or_else(|| missing("Commit"))?, &versions))
        }
        ["tree", id] => {
            let id = CommitId::parse(id).ok_or_else(|| not_an_id(id))?;
            let tree = repository.tree(id.as_str())?.ok_or_else(|| missing("Tree"))?;
            Data::Json(tree.iter().map(entry_json).collect())
        }
        ["blob", id] => {
            let id = CommitId::parse(id).ok_or_else(|| not_an_id(id))?;
            let bytes = repository.blob(id.as_str())?.ok_or_else(|| missing("Blob"))?;
            Data::File { kind: "application/octet-stream", bytes }
        }
        ["file"] => file(repository, &at(), &value("path").unwrap_or_default())?,
        ["raw", at, path @ ..] => file(repository, at, &path.join("/"))?,
        _ => return Err(bad("Unsupported or invalid Artifacts route")),
    })
}

fn not_an_id(id: &str) -> Refused {
    bad(format!("Invalid SHA-1 hash {id:?}"))
}

/// Adds the path of each file in the folder `tree`: the folders first, then the files, by name.
fn add_paths(
    repository: &Repository,
    tree: &str,
    folder: &str,
    paths: &mut Vec<String>,
) -> Result<(), Refused> {
    let mut entries = repository.tree(tree)?.ok_or_else(|| missing("Tree"))?;
    entries.sort_by_cached_key(|entry| (entry.kind != EntryType::Tree, entry.name.to_lowercase()));
    for Entry { name, id, kind, .. } in entries {
        match kind {
            EntryType::Tree => add_paths(repository, &id, &format!("{folder}{name}/"), paths)?,
            EntryType::Gitlink => {}
            _ => paths.push(format!("{folder}{name}")),
        }
    }
    Ok(())
}

/// A commit. The author is the checked person (`Commit::person`), not the author that the commit names.
fn commit_json(commit: &Commit, versions: &[Version]) -> Value {
    let person = commit.person(versions);
    let committer = &commit.committer;
    json!({
        "hash": commit.id.as_str(),
        "treeHash": commit.tree,
        "message": commit.message,
        "author": { "name": person, "email": person },
        "committer": { "name": committer.name, "email": committer.email },
        "parents": commit.parents.iter().map(CommitId::as_str).collect::<Vec<_>>(),
        "authoredAt": commit.author.time,
        "committedAt": commit.committer.time,
    })
}

fn entry_json(entry: &Entry) -> Value {
    let kind = match entry.kind {
        EntryType::Tree => "tree",
        EntryType::Blob => "blob",
        EntryType::Exec => "exec",
        EntryType::Symlink => "symlink",
        EntryType::Gitlink => "gitlink",
    };
    json!({ "name": entry.name, "mode": entry.mode, "hash": entry.id, "type": kind })
}

/// The file at a path, with the type that the web app shows it with.
fn file(repository: &Repository, at: &str, path: &str) -> Result<Data, Refused> {
    let bytes = repository.file(at, path)?.ok_or_else(|| missing("File"))?;
    let extension = path.rsplit_once('.').map(|(_, extension)| extension.to_lowercase());
    let kind = match extension.as_deref() {
        Some("png") => "image/png",
        Some("jpg" | "jpeg") => "image/jpeg",
        Some("gif") => "image/gif",
        Some("webp") => "image/webp",
        Some("ico") => "image/x-icon",
        Some("pdf") => "application/pdf",
        _ if is_text(&bytes) => "text/plain;charset=utf-8",
        _ => "application/octet-stream",
    };
    Ok(Data::File { kind, bytes })
}

/// Whether the start of a file is UTF-8 text. The cut can be in a character.
fn is_text(bytes: &[u8]) -> bool {
    let start = &bytes[..bytes.len().min(8192)];
    let whole =
        std::str::from_utf8(start).map_or_else(|error| error.error_len().is_none(), |_| true);
    whole && !start.contains(&0)
}
