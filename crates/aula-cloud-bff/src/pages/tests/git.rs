//! Git through the app, and the app with no git + build server, or with one that has other calls.

use aula_cloud_s2s_contract::Log;

use super::*;

const AGAIN: &str = "Try again after 30 seconds.";
const REFS: &str = "/acme/git/finance.git/info/refs?service=git-upload-pack";

/// The status and the text of the answer to a git client that sends `authorization`.
async fn asks(server: &Arc<Server>, path: &str, authorization: &[&str]) -> (StatusCode, String) {
    let mut request = Request::get(path).header(header::HOST, "app.test");
    for value in authorization {
        request = request.header(header::AUTHORIZATION, *value);
    }
    let request = request.body(Body::empty()).unwrap();
    let answer = router(server).oneshot(request).await.unwrap();
    let status = answer.status();
    let body = to_bytes(answer.into_body(), usize::MAX).await.unwrap();
    (status, String::from_utf8(body.into()).unwrap())
}

/// Checks that git shows `says` to the person.
fn refused((status, text): &(StatusCode, String), says: &str) {
    assert_eq!(*status, StatusCode::OK, "{text}");
    let (length, line) = text.split_at(4);
    assert_eq!(usize::from_str_radix(length, 16).unwrap(), text.len());
    assert!(line.starts_with("ERR ") && line.contains(says), "{text}");
}

impl Install {
    /// The `Authorization` header of a new token of the project `finance`.
    async fn token(&self) -> String {
        let project = self.project("finance").await;
        format!("Bearer {}", self.server.git_token(&project, 2).await.unwrap())
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn git_needs_a_token_of_the_repository() {
    let install = Install::new().await;
    install.agent().await;
    install.finance().await;
    let commit = install.commit("ana/bonds", "first").await;
    let server = &install.server;
    let token = &*install.token().await;

    let (status, refs) = asks(server, REFS, &[token]).await;
    assert_eq!(status, StatusCode::OK);
    assert!(refs.contains(&format!("{commit} refs/heads/ana/bonds")), "{refs}");

    let expired = "then run: git config http.http://app.test/acme/git/.extraHeader";
    for wrong in [&[][..], &["Bearer wrong"], &["Basic wrong"]] {
        refused(&asks(server, REFS, wrong).await, expired);
    }
    // A token of another project.
    assert!(install.create("other").await);
    let other = "/acme/git/other.git/info/refs?service=git-upload-pack";
    refused(&asks(server, other, &[token]).await, expired);
    // Two headers, and the two that a proxy joins.
    let two = "this request has two Authorization headers";
    refused(&asks(server, REFS, &[token, token]).await, two);
    refused(&asks(server, REFS, &[&format!("{token}, {token}")]).await, two);

    for path in [
        "/acme/git/finance.git/HEAD",
        "/acme/git/finance.git/info/refs",
        "/acme/git/../a.git/info/refs",
    ] {
        assert_eq!(asks(server, path, &[token]).await.0, StatusCode::NOT_FOUND, "{path}");
    }

    install.sql("UPDATE projects SET archived_by = 'ana', archived_at = now()").await;
    refused(&asks(server, REFS, &[token]).await, "the repository acme/finance is archived");
}

#[tokio::test(flavor = "multi_thread")]
async fn with_no_valid_token_each_address_gets_the_same_answer() {
    let install = Install::new().await;
    install.agent().await;
    // The three addresses and the word `address` have the same length: a line of git starts with its length.
    for address in ["private", "at-rest"] {
        assert!(install.create(address).await);
    }
    let server = &install.server;
    let token = async |address: &str, sign_in: i64| {
        let project = install.project(address).await;
        format!("Bearer {}", server.git_token(&project, sign_in).await.unwrap())
    };
    // Ana is an admin, and Bruno is not.
    let (ana, bruno) = (token("private", 2).await, token("private", 3).await);
    let bruno_before = token("at-rest", 3).await;
    install
        .sql(
            "UPDATE projects SET archived_by = 'ana', archived_at = now()
             WHERE id = (SELECT project FROM project_addresses WHERE address = 'at-rest')",
        )
        .await;

    for service in ["git-upload-pack", "git-receive-pack"] {
        let answer = async |address: &str, authorization: &[&str]| {
            let path = format!("/acme/git/{address}.git/info/refs?service={service}");
            let (status, text) = asks(server, &path, authorization).await;
            (status, text.replace(address, "address"))
        };
        let nothing = answer("missing", &[]).await;
        refused(&nothing, "Call the tool remote of aula-cloud with the address \"acme/address\"");
        for address in ["missing", "private", "at-rest"] {
            for wrong in [&[][..], &["Bearer wrong"]] {
                assert_eq!(answer(address, wrong).await, nothing, "{address} {wrong:?}");
            }
        }
        // A valid token of another project, and one of a project that the person cannot read any more.
        for (address, token) in [
            ("missing", &ana),
            ("missing", &bruno),
            ("at-rest", &bruno),
            ("at-rest", &bruno_before),
            ("private", &bruno_before),
        ] {
            assert_eq!(answer(address, &[token]).await, nothing, "{address}");
        }
        let archived = answer("at-rest", &[&ana]).await;
        refused(&archived, "the repository acme/address is archived");
        assert_eq!(answer("private", &[&bruno]).await.0, StatusCode::OK);
        assert!(!answer("private", &[&bruno]).await.1.contains("ERR"));
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn only_a_frontend_server_with_the_same_calls_and_database_gets_an_answer() {
    let install = Install::new().await;
    install.agent().await;
    install.finance().await;
    install.commit("ana/bonds", "first").await;
    let (http, git) = (reqwest::Client::new(), &install.server.git);
    let asks = async |token: &str, contract: &str| {
        let request = http.post(git.url.join("/log").unwrap()).bearer_auth(token);
        let request = request
            .header("aula-s2s-contract", contract)
            .json(&json!({ "repository": "0", "at": "main", "offset": 0, "limit": null }));
        let answer = request.send().await.unwrap();
        (answer.status().as_u16(), answer.text().await.unwrap())
    };
    assert_eq!(asks("wrong", &git.contract).await.0, 401);
    assert_eq!(asks(&git.token, "other").await, (409, git.contract.clone()));
    assert_ne!(asks(&git.token, &git.contract).await.0, 409);
    assert_eq!(http.get(git.url.join("/health").unwrap()).send().await.unwrap().status(), 200);

    // Another value of a setting of the two files: the log of the git + build server has it one time, and the calls pass.
    let database = install.server.settings.database_url.clone();
    let mut settings = settings(database, &install._bucket, git.url.clone());
    settings.limits.builds_per_person_per_hour = 9.try_into().unwrap();
    let next = web_app(install.folder.path(), "1.11.0");
    let mut next = Server::open(settings, next).await.unwrap();
    // The server of another version, with the same calls.
    let repository = install.id("finance").await.repository().clone();
    let main = || Log { repository: repository.clone(), at: "main".to_owned() };
    let different = || install.git_build.different.lock().unwrap().clone();
    assert!(git.call(main()).await.is_ok());
    assert_eq!(different(), [].into());
    for _ in 0..2 {
        assert!(next.git.call(main()).await.is_ok());
    }
    let says = "the setting limits.buildsPerPersonPerHour is \"9\" in aula-cloud-bff.jsonc and \"10\" in \
                aula-cloud-git-build.jsonc: give the two files the same value";
    assert_eq!(different(), [says.to_owned()].into());
    Arc::get_mut(&mut next).unwrap().git.contract = "other".to_owned();
    refused(&self::asks(&next, REFS, &[&install.token().await]).await, AGAIN);
    // The log of the two servers has this error.
    let error = next.git.call(main()).await.unwrap_err().to_string();
    let says = format!(
        "aula-cloud-bff has the s2s contract other and aula-cloud-git-build has the s2s contract {}",
        git.contract
    );
    assert!(error.contains(&says), "{error}");
}

#[tokio::test(flavor = "multi_thread")]
async fn with_no_git_build_server_what_needs_git_says_to_try_again() {
    let mut install = Install::with(|settings| {
        settings.limits.mcp_tool_calls_per_person_per_hour = NonZeroU32::MAX;
    })
    .await;
    install.agent().await;
    install.finance().await;
    let commit = install.commit("ana/bonds", "first").await;
    let token = install.token().await;
    install.git_listens.abort();
    assert!((&mut install.git_listens).await.unwrap_err().is_cancelled());

    refused(&asks(&install.server, REFS, &[&token]).await, AGAIN);
    let (component, props) = install.page("/acme/projects/finance/commits/ana/bonds").await;
    assert_eq!((&*component, &props["message"]), ("Error", &json!(AGAIN)));
    let publish =
        json!({ "address": "finance", "branch": "ana/bonds", "commit": commit, "base": null });
    let (status, page) = install.act("draft/publish", publish).await;
    assert_eq!((status.as_u16(), &page["props"]["message"]), (503, &json!(AGAIN)));
    let made = install.answer_of("ana", "remote", json!({ "address": "acme/new" })).await;
    assert_eq!(made["error"]["message"], AGAIN);

    // What needs only Postgres goes on.
    assert_eq!(install.get("/health").await.0, StatusCode::OK);
    assert_eq!(install.page("/acme/projects/finance/drafts").await.0, "Branches");
    assert_eq!(install.page("/acme/projects/finance/history").await.0, "History");
    let issues = install.tool("issues", json!({ "address": "acme/finance" })).await;
    assert_ne!(issues["isError"], true, "{issues}");
}
