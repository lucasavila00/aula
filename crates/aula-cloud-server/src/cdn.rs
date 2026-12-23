//! aula's CDN files (`docs/contracts/cdn.md`): the voice weights, the G2P models and the music. The server
//! is a mirror of aula's CDN: `/aula-cdn/<key>` of both origins, for anyone. The builds and the players
//! read the same files.
//!
//! Anyone can ask for a key, so a request to aula's CDN has a limit. A file that this server knows is got one
//! time, by one request. A key that it does not know can only be of a newer aula: it is got only while a build
//! runs, and by `PASSED` requests at a time.

use std::hash::{DefaultHasher, Hash as _, Hasher as _};
use std::sync::Arc;

use aula_cloud_build::{Failure as Unbuilt, download};
use axum::extract::{Path, State};
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode, header};
use axum::response::{IntoResponse as _, Response};
use reqwest::Url;
use sha2::{Digest as _, Sha256};
use tempfile::TempPath;

use crate::answer::{Failure, text};
use crate::making::{failed, stopped};
use crate::media::{OPEN, put, whole};
use crate::server::Server;

/// The most files of a newer aula that the server gets at a time.
pub const PASSED: usize = 4;

fn stored(key: &str) -> String {
    format!("cdn/{key}")
}

/// The URL of `key` on aula's CDN, or `None` when it is not a key.
fn url(server: &Server, key: &str) -> Option<Url> {
    let mut url = server.settings.sources.cdn.clone();
    let valid = key.split('/').all(|part| !matches!(part, "" | "." | ".."));
    if !valid {
        return None;
    }
    url.path_segments_mut().ok()?.pop_if_empty().push("aula-cdn").extend(key.split('/'));
    Some(url)
}

/// Makes sure that the store has the CDN file `key`, whose SHA-256 is `sha256`. A key never gets other
/// bytes, so a file that is there is that file.
pub async fn mirror(server: &Server, key: &str, sha256: &str) -> Result<(), Unbuilt> {
    if server.files.has(&stored(key)) {
        return Ok(());
    }
    let mut hash = DefaultHasher::new();
    key.hash(&mut hash);
    let locks = &server.mirrors;
    let _turn = locks[hash.finish() as usize % locks.len()].lock().await;
    // Another request got it while this one waited.
    if server.files.has(&stored(key)) {
        return Ok(());
    }
    let Some(url) = url(server, key) else {
        return Err(failed(format!("{key} is not a key of aula's CDN")));
    };
    let folder = server.files.work()?;
    let file = folder.path().join("file");
    let mut hash = Sha256::new();
    download(&server.install.http, &url, &file, |bytes| hash.update(bytes)).await?;
    if format!("{:x}", hash.finalize()) != sha256 {
        return Err(failed(format!("{url} does not have its SHA-256")));
    }
    let file = TempPath::try_from_path(file).map_err(stopped)?;
    Ok(server.files.keep(&stored(key), file)?)
}

/// `/aula-cdn/<key>`. The first request of a file gets it from aula's CDN.
pub async fn file(
    State(server): State<Arc<Server>>,
    Path(key): Path<String>,
    method: Method,
    headers: HeaderMap,
) -> Result<Response, Failure> {
    if method != Method::GET && method != Method::HEAD {
        return Ok(text(StatusCode::METHOD_NOT_ALLOWED, "get a CDN file with GET"));
    }
    let refused = |why: &str| {
        Ok(text(StatusCode::NOT_FOUND, format!("this app cannot get this CDN file: {why}")))
    };
    let Some(url) = url(&server, &key) else {
        return Ok(text(StatusCode::NOT_FOUND, "not found"));
    };
    let kept = HeaderValue::from_static(aula_cdn::cache_control(&key, false));
    if !server.files.has(&stored(&key)) {
        // A newer aula can have a key that this server does not know: a build gives its SHA-256.
        let Some(sha256) = aula_cdn::hosted_sha256(&key) else {
            if !server.builds_now() {
                return refused("this version of aula-cloud does not know it");
            }
            let _slot = server.passed.acquire().await?;
            let answer = server.install.http.get(url.clone()).send().await?;
            if !answer.status().is_success() {
                return refused(&format!("{url} gave {}", answer.status().as_u16()));
            }
            let mut answer = answer.bytes().await?.into_response();
            put(&mut answer, OPEN);
            put(&mut answer, [(header::CACHE_CONTROL, kept)]);
            return Ok(answer);
        };
        // A client that goes away does not stop this: the next one has the file.
        let (got, name) = (server.clone(), key.clone());
        let got = tokio::spawn(async move { mirror(&got, &name, sha256).await });
        if let Err(failure) = got.await? {
            return refused(&failure.errors);
        }
    }
    let Some(mut answer) = whole(&server.files, &headers, &stored(&key))? else {
        return Err(format!("the store lost the CDN file {key}").into());
    };
    put(&mut answer, OPEN);
    put(&mut answer, [(header::CACHE_CONTROL, kept)]);
    Ok(answer)
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::{AtomicUsize, Ordering};

    use axum::Router;
    use axum::body::Body;
    use axum::http::Request;
    use tokio::net::TcpListener;
    use tower::ServiceExt as _;

    use super::*;
    use crate::pages::tests::Install;
    use crate::server::router;

    #[tokio::test(flavor = "multi_thread")]
    async fn a_key_that_no_build_can_need_sends_no_request() {
        let asked = Arc::new(AtomicUsize::new(0));
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let cdn = Url::parse(&format!("http://{}", listener.local_addr().unwrap())).unwrap();
        let counted = asked.clone();
        let host = Router::new().fallback(async move || {
            counted.fetch_add(1, Ordering::Relaxed);
            "a file"
        });
        tokio::spawn(async move { axum::serve(listener, host).await });
        let install = Install::with(|settings| settings.sources.cdn = cdn).await;
        let status = async || {
            let request = Request::get("/aula-cdn/of/a/newer-aula.bin").body(Body::empty());
            let app = router(&install.server).unwrap();
            app.oneshot(request.unwrap()).await.unwrap().status()
        };
        assert_eq!(status().await, StatusCode::NOT_FOUND);
        assert_eq!(asked.load(Ordering::Relaxed), 0);
        // A build has a slot.
        let _build = install.server.slots.acquire().await.unwrap();
        assert_eq!(status().await, StatusCode::OK);
        assert_eq!(asked.load(Ordering::Relaxed), 1);
    }
}
