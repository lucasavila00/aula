//! Two servers of different releases with one bucket, as in a rollout.

use super::strangers::Answer;
use super::*;

const NEW: &str = "assets/page-89abcdef.js";

async fn asks(server: &Arc<Server>, path: &str, tag: &str) -> Answer {
    let request = extract::Request::get(path).header(header::HOST, "app.test");
    let request = request.header(header::IF_NONE_MATCH, tag).body(Body::empty());
    Answer::of(server, request.unwrap()).await
}

#[tokio::test(flavor = "multi_thread")]
async fn each_server_gives_the_web_app_files_of_each_release() {
    let install = Install::new().await;
    let old = &install.server;
    let folder = tempfile::tempdir().unwrap();
    let next = web_app(folder.path(), "1.11.0");
    fs::remove_file(folder.path().join("app").join(OF_APP)).unwrap();
    fs::create_dir(folder.path().join("app/assets")).unwrap();
    fs::write(folder.path().join("app").join(NEW), "a page").unwrap();
    let access = access(old.settings.access.database_url.clone(), &install._bucket.0);
    let settings = settings(access, old.settings.git_build_url.clone());
    let new = Server::open(settings, next).await.unwrap();

    for server in [old, &new] {
        for (name, text) in [(OF_APP, "the web app"), (NEW, "a page")] {
            let path = format!("/app/{name}");
            let answer = asks(server, &path, "").await;
            assert_eq!((answer.status, &*answer.body), (StatusCode::OK, text), "{answer:?}");
            assert_eq!(answer.header("content-type"), Some("text/javascript"));
            assert_eq!(answer.header("cross-origin-resource-policy"), Some("same-origin"));
            let tag = answer.header("etag").unwrap();
            assert_eq!(asks(server, &path, tag).await.status, StatusCode::NOT_MODIFIED);
        }
    }
    // The second start of a server.
    let bucket = &new.store.bucket;
    assert_eq!(new.web_app.store(bucket).await.unwrap(), 0);

    // A path stays in its folder of the bucket.
    bucket.put("reports/a-01234567.js", b"private".to_vec().into()).await.unwrap();
    for folder in ["/app/", "/app/assets/%2e%2e/", "/aula-cdn/", "/aula-npm/1.10.0/%2e%2e/"] {
        let path = format!("{folder}%2e%2e%2freports/a-01234567.js");
        let answer = asks(&new, &path, "").await;
        assert_eq!(answer.status, StatusCode::NOT_FOUND, "{path}: {answer:?}");
    }
}
