//! The Code page and the code diffs of a project, through the router: the files at a ref, a file, and what each
//! page shows of a path that is not what its link says.

use super::*;

const DRAFT: &str = "ana/columns";

#[tokio::test(flavor = "multi_thread")]
async fn the_code_of_a_project() {
    let install = Install::new().await;
    let finance = install.finance().await;
    let work = install.work();
    fs::create_dir_all(work.join("docs/old")).unwrap();
    fs::write(work.join("README.md"), "# Finance\n").unwrap();
    fs::write(work.join("docs/old/notes.txt"), "one\ntwo\n").unwrap();
    fs::write(work.join("docs/data.png"), [0, 1, 2]).unwrap();
    fs::write(work.join("docs/large.txt"), "a".repeat(4_000_001)).unwrap();
    let first = install.commit("ana/bonds", "first").await;
    let publish = NewVersion {
        draft: "ana/bonds",
        commit: &CommitId::parse(&first).unwrap(),
        title: "Bonds",
        published_by: ANA,
        aula: "1.9.0",
    };
    let main = install.publishes(&finance, &publish).await;
    install.git(&["fetch", "-q", "origin", "main"]);
    install.git(&["reset", "-q", "--hard", "FETCH_HEAD"]);
    fs::write(work.join("docs/old/notes.txt"), "one\nthree\n").unwrap();
    install.git(&["mv", "README.md", "docs/README.md"]);
    let second = install.commit(DRAFT, "second").await;

    // The root folder, a folder, and the README below its entries.
    let code = async |rest: &str| install.page(&format!("/acme/projects/finance/{rest}")).await.1;
    let root = code("tree").await;
    let branches = json!([
        { "name": "ana/bonds", "commit": first },
        { "name": DRAFT, "commit": second },
        { "name": "main", "commit": main },
    ]);
    let mut got = root["branches"].as_array().unwrap().clone();
    got.sort_by_key(|branch| branch["name"].to_string());
    assert_eq!(json!(got), branches);
    let paths = json!([
        "docs/old/notes.txt",
        "docs/data.png",
        "docs/large.txt",
        "videos/index.ts",
        "README.md"
    ]);
    assert_eq!(root["tree"]["paths"], paths);
    let entry = |name: &str, kind: &str| json!({ "name": name, "kind": kind });
    let entries = [entry("docs", "tree"), entry("videos", "tree"), entry("README.md", "blob")];
    assert_eq!(root["tree"]["folder"], json!(entries));
    let raw = |commit: &str, path: &str| format!("/acme/projects/finance/raw/{commit}/{path}");
    let readme = |url: String| json!({ "kind": "text", "text": "# Finance\n", "size": 10, "fileSize": { "amount": 1.0, "decimals": 0, "unit": "KB" }, "url": url });
    assert_eq!(root["file"], readme(raw(&main, "README.md")));
    let docs = code(&format!("tree/{DRAFT}/docs")).await;
    assert_eq!(docs["file"], readme(raw(&second, "docs/README.md")));
    assert_eq!(docs["location"], json!({ "repo": "finance", "ref": DRAFT, "path": "docs" }));
    let old = code(&format!("tree/{main}/docs/old")).await;
    assert_eq!(
        json!([old["tree"]["folder"], old["file"]]),
        json!([[entry("notes.txt", "blob")], null])
    );

    // A large file, and a file that is binary or not there, a folder at the link of a file, and the other way.
    let data = json!({ "kind": "binary", "size": 3, "fileSize": { "amount": 1.0, "decimals": 0, "unit": "KB" }, "url": raw(&main, "docs/data.png") });
    assert_eq!(code("blob/main/docs/data.png").await["file"], data);
    for (path, kind) in [
        ("docs/large.txt", "text"),
        ("docs/old", "folder"),
        ("docs/none", "missing"),
        ("README.md/none", "missing"),
    ] {
        assert_eq!(code(&format!("blob/main/{path}")).await["file"]["kind"], kind, "{path}");
    }
    for path in ["docs/none", "README.md"] {
        let folder = code(&format!("tree/main/{path}")).await;
        assert_eq!(folder["tree"], json!({ "paths": paths, "folder": null }), "{path}");
    }
    // A ref that does not exist.
    let none = "0".repeat(40);
    for at in ["none", &none] {
        let page = code(&format!("tree/{at}/docs")).await;
        let location = json!({ "repo": "finance", "ref": at, "path": "docs" });
        assert_eq!(json!([page["location"], page["tree"]]), json!([location, null]), "{at}");
    }

    // The bytes of a file.
    let bytes = async |path: &str| install.send(path, &[("cookie", "aula-session=ana")]).await;
    let answer = bytes(&raw(DRAFT, "docs/old/notes.txt")).await;
    let headers = answer.headers();
    assert_eq!(headers[header::CONTENT_TYPE], "text/plain;charset=utf-8");
    assert_eq!(headers[header::CACHE_CONTROL], "private, no-store");
    assert_eq!(headers[header::X_CONTENT_TYPE_OPTIONS], "nosniff");
    assert_eq!(headers[header::CONTENT_SECURITY_POLICY], "sandbox; default-src 'none'");
    assert_eq!(to_bytes(answer.into_body(), 100).await.unwrap(), "one\nthree\n");
    assert_eq!(
        bytes(&raw("main", "docs/data.png")).await.headers()[header::CONTENT_TYPE],
        "image/png"
    );
    for path in [raw("main", "docs"), raw("main", "none"), raw("none", "README.md")] {
        assert_eq!(bytes(&path).await.status(), StatusCode::NOT_FOUND, "{path}");
    }

    // The changes of a commit. The page of the commit always has them, and that of a draft or of a version with code mode on.
    let pages =
        [format!("drafts/{DRAFT}"), format!("commits/{DRAFT}/{second}"), "history/1".to_owned()];
    for page in [&pages[0], &pages[2]] {
        assert_eq!(code(page).await["codeChanges"], json!(null), "{page}");
    }
    let changes = code(&pages[1]).await["codeChanges"].take();
    install.sql("UPDATE person_settings SET code_mode = TRUE").await;
    assert_eq!(code(&pages[1]).await["codeChanges"], changes);
    assert_eq!(code(&pages[0]).await["codeChanges"], changes);
    let files = changes["files"].as_array().unwrap();
    let changed: Vec<_> =
        files.iter().map(|file| json!([file["path"], file["oldPath"], file["status"]])).collect();
    let expected = json!([
        ["docs/old/notes.txt", null, "modified"],
        ["docs/README.md", "README.md", "renamed"],
        ["videos/index.ts", null, "modified"],
    ]);
    assert_eq!(json!(changed), expected);
    let notes = &files[0]["diff"];
    let counts = json!([notes["kind"], notes["additions"], notes["deletions"]]);
    assert_eq!(counts, json!(["text", 1, 1]));
    // The page asks for the lines of each file.
    let link = changes["lines"].as_str().unwrap();
    let id = |side: &str| notes[side].as_str().unwrap();
    let answer = bytes(&format!("{link}?old={}&new={}", id("old"), id("new"))).await;
    assert_eq!(answer.headers()[header::CONTENT_TYPE], "application/json");
    assert_eq!(answer.headers()[header::CACHE_CONTROL], "private, no-store");
    let lines = to_bytes(answer.into_body(), 1000).await.unwrap();
    let lines: Value = serde_json::from_slice(&lines).unwrap();
    let expected = json!({ "patch": "@@ -1,2 +1,2 @@\n one\n-two\n+three\n",
        "old": "one\ntwo\n", "new": "one\nthree\n" });
    assert_eq!(lines, expected);
    for query in [format!("new={second}"), "old=none".to_owned()] {
        let status = bytes(&format!("{link}?{query}")).await.status();
        assert_eq!(status, StatusCode::NOT_FOUND, "{query}");
    }
    // The browser loads the page again while a build runs. It says which changes it has: the server does not make them
    // again, and the answer leaves them out.
    let again = async |page: &str, key: &str| {
        install.calls.lock().unwrap().clear();
        let path = format!("/acme/projects/finance/{page}");
        let keeps = [
            ("cookie", "aula-session=ana"),
            ("x-inertia", "true"),
            ("x-inertia-version", "1.10.0"),
            ("x-inertia-except-once-props", key),
        ];
        let body = to_bytes(install.send(&path, &keeps).await.into_body(), usize::MAX).await;
        let page: Value = serde_json::from_slice(&body.unwrap()).unwrap();
        let calls = install.calls.lock().unwrap();
        assert!(!calls.is_empty());
        (page, calls.iter().filter(|call| call.ends_with("/changes")).count())
    };
    let key = |to: &str| format!("code:/acme/projects/finance/lines:{main}:{to}");
    for page in &pages[..2] {
        let (page, made) = again(page, &format!("other,{}", key(&second))).await;
        assert!(!page["props"].as_object().unwrap().contains_key("codeChanges"), "{page}");
        let once = json!({ key(&second): { "prop": "codeChanges" } });
        assert_eq!((&page["onceProps"], made), (&once, 0));
    }
    // A push gives the draft another head: the key of the browser is an old one.
    let third = install.commit(DRAFT, "third").await;
    let (page, made) = again(&pages[0], &key(&second)).await;
    let once = json!({ key(&third): { "prop": "codeChanges" } });
    assert_eq!((&page["onceProps"], made), (&once, 1));
    let files = &page["props"]["codeChanges"]["files"];
    let new = files[2]["diff"]["new"].as_str().unwrap();
    let text = bytes(&format!("{link}?new={new}")).await.into_body();
    let text: Value = serde_json::from_slice(&to_bytes(text, 1000).await.unwrap()).unwrap();
    assert_eq!(json!([page["props"]["commit"], text["new"]]), json!([third, "third"]));
    // The first version has no base.
    assert_eq!(code(&pages[2]).await["codeChanges"], json!(null));
}
