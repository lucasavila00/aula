//! aula's CDN files (`docs/contracts/cdn.md`): the voice weights, the G2P models and the music. The server
//! is a mirror of aula's CDN: `/aula-cdn/<key>` for anyone. The builds and the sites of
//! `aula build` read the same files.
//!
//! Anyone can ask for a key, so a request to aula's CDN has a limit: a file of the manifest is got one time,
//! by one request, and another key is not found.

use std::hash::{DefaultHasher, Hash as _, Hasher as _};

use aula_cloud_build::{Failure as Unbuilt, download};
use aula_cloud_contract::FilePath;
use aula_diagnostic::causes;
use axum::extract::Request;
use axum::http::{HeaderValue, StatusCode, header};
use axum::response::Response;
use reqwest::Url;
use sha2::{Digest as _, Sha256};

use crate::answer::{Failure, text};
use crate::media::{OPEN, put, whole};
use crate::pages::WebApp;
use crate::server::Server;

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

/// Makes sure that the bucket has the CDN file `key`, whose SHA-256 is `sha256`. A key never gets other
/// bytes, so a file that is there is that file.
async fn mirror(server: &Server, key: &str, sha256: &str) -> Result<(), Unbuilt> {
    let lost = |error: aula_cloud_store::Failure| Unbuilt::stopped(causes(&*error));
    if server.store.bucket.has(&stored(key)).await.map_err(lost)? {
        return Ok(());
    }
    let mut hash = DefaultHasher::new();
    key.hash(&mut hash);
    let locks = &server.mirrors;
    let _turn = locks[hash.finish() as usize % locks.len()].lock().await;
    // Another request got it while this one waited.
    if server.store.bucket.has(&stored(key)).await.map_err(lost)? {
        return Ok(());
    }
    let Some(url) = url(server, key) else {
        return Err(Unbuilt::failed(format!("{key} is not a key of aula's CDN")));
    };
    let folder = tempfile::tempdir()?;
    let file = folder.path().join("file");
    let mut hash = Sha256::new();
    download(&server.cdn, &url, &file, |bytes| hash.update(bytes)).await?;
    if format!("{:x}", hash.finalize()) != sha256 {
        return Err(Unbuilt::failed(format!("{url} does not have its SHA-256")));
    }
    server.store.bucket.put_file(&stored(key), &file).await.map_err(lost)
}

/// `/aula-cdn/<key>`. The first request of a file gets it from aula's CDN.
pub async fn file(
    WebApp { server, .. }: WebApp,
    (): (),
    request: Request,
    FilePath { path: key }: FilePath,
) -> Result<Response, Failure> {
    let (parts, _) = request.into_parts();
    let Some(sha256) = aula_cdn::hosted_sha256(&key) else {
        return Ok(text(StatusCode::NOT_FOUND, "not found"));
    };
    let kept = HeaderValue::from_static(aula_cdn::cache_control(&key, false));
    if !server.store.bucket.has(&stored(&key)).await? {
        // A client that goes away does not stop this: the next one has the file.
        let (got, name) = (server.clone(), key.clone());
        let got = tokio::spawn(async move { mirror(&got, &name, sha256).await });
        if let Err(why) = got.await? {
            let refused = format!("this app cannot get this CDN file: {why}");
            return Ok(text(StatusCode::NOT_FOUND, refused));
        }
    }
    let Some(mut answer) = whole(&server.store.bucket, &parts.headers, &stored(&key)).await? else {
        return Err(format!("the bucket lost the CDN file {key}").into());
    };
    put(&mut answer, OPEN);
    put(&mut answer, [(header::CACHE_CONTROL, kept)]);
    Ok(answer)
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;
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
    async fn a_key_that_is_not_in_the_manifest_sends_no_request() {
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
        let request = Request::get("/aula-cdn/not/in/the-manifest.bin").body(Body::empty());
        let app = router(&install.server).unwrap();
        let answer = app.oneshot(request.unwrap()).await.unwrap();
        assert_eq!(answer.status(), StatusCode::NOT_FOUND);
        assert_eq!(asked.load(Ordering::Relaxed), 0);
    }
}
