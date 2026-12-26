//! The Code page and the code diffs of a project, through the router: the files at a ref, a file, the commits, and what
//! each page shows of a path that is not what its link says.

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
    fs::write(work.join("docs/large.txt"), "a".repeat((4 << 20) + 1)).unwrap();
    let first = install.commit("ana/bonds", "first").await;
    let publish = Publish {
        draft: "ana/bonds",
        commit: &CommitId::parse(&first).unwrap(),
        base: None,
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
    let code = async |rest: &str| install.page(&format!("/projects/finance/{rest}")).await.1;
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
    let raw = |commit: &str, path: &str| format!("/projects/finance/raw/{commit}/{path}");
    let readme =
        |url: String| json!({ "kind": "text", "text": "# Finance\n", "size": 10, "url": url });
    assert_eq!(root["file"], readme(raw(&main, "README.md")));
    assert_eq!((&root["commits"], &root["commit"]), (&json!(null), &json!(null)));
    let docs = code(&format!("tree/{DRAFT}/docs")).await;
    assert_eq!(docs["file"], readme(raw(&second, "docs/README.md")));
    assert_eq!(docs["location"], json!({ "repo": "finance", "ref": DRAFT, "path": "docs" }));
    let old = code(&format!("tree/{main}/docs/old")).await;
    assert_eq!(
        json!([old["tree"]["folder"], old["file"]]),
        json!([[entry("notes.txt", "blob")], null])
    );

    // A file that is binary, large or not there, a folder at the link of a file, and the other way.
    let data = json!({ "kind": "binary", "size": 3, "url": raw(&main, "docs/data.png") });
    assert_eq!(code("blob/main/docs/data.png").await["file"], data);
    for (path, kind) in [
        ("docs/large.txt", "tooLarge"),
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
    assert_eq!(headers[header::CONTENT_SECURITY_POLICY], "default-src 'none'; sandbox");
    assert_eq!(to_bytes(answer.into_body(), 100).await.unwrap(), "one\nthree\n");
    assert_eq!(
        bytes(&raw("main", "docs/data.png")).await.headers()[header::CONTENT_TYPE],
        "image/png"
    );
    for path in [raw("main", "docs"), raw("main", "none"), raw("none", "README.md")] {
        assert_eq!(bytes(&path).await.status(), StatusCode::NOT_FOUND, "{path}");
    }

    // The changes of a commit. The page of the commit and that of the draft have the same ones with code mode on.
    let opened = install.code_commit(&second).await;
    let files = opened["changes"]["files"].as_array().unwrap();
    let changed: Vec<_> =
        files.iter().map(|file| json!([file["path"], file["oldPath"], file["status"]])).collect();
    let expected = json!([
        ["docs/old/notes.txt", null, "modified"],
        ["docs/README.md", "README.md", "renamed"],
        ["videos/index.ts", null, "modified"],
    ]);
    assert_eq!(json!(changed), expected);
    let notes = json!({ "kind": "text", "additions": 1, "deletions": 1,
        "patch": "@@ -1,2 +1,2 @@\n one\n-two\n+three\n", "old": "one\ntwo\n", "new": "one\nthree\n" });
    assert_eq!(files[0]["diff"], notes);
    assert_eq!(opened["commit"]["parents"], json!([main]));
    assert_eq!(install.code_commit("none").await, json!(null));
    assert_eq!(install.code_commit(&none).await, json!(null));
    let pages = [format!("drafts/{DRAFT}"), format!("commit/{second}"), "history/1".to_owned()];
    for page in &pages {
        assert_eq!(code(page).await["codeChanges"], json!(null), "{page}");
    }
    install.sql("UPDATE people SET code_mode = TRUE").await;
    for page in &pages[..2] {
        assert_eq!(code(page).await["codeChanges"], opened["changes"], "{page}");
    }
    // The browser loads the page again while a build runs. It says which changes it has: the server does not make them
    // again, and the answer leaves them out.
    let again = async |page: &str, key: &str| {
        install.calls.lock().unwrap().clear();
        let path = format!("/projects/finance/{page}");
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
    let key = |to: &str| format!("code:{main}:{to}");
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
    let shown = json!([page["props"]["commit"], files[2]["diff"]["new"]]);
    assert_eq!(shown, json!([third, "third"]));
    // The first version has no base.
    assert_eq!(code(&pages[2]).await["codeChanges"], json!(null));

    // The commits of a ref, 50 each time.
    for n in 0..50 {
        install.git(&["commit", "-q", "--allow-empty", "-m", &format!("commit {n}")]);
    }
    install.commit(DRAFT, "last").await;
    let page = install.code_commits(DRAFT, 0).await;
    let messages = |page: &Value| {
        let items = page["items"].as_array().unwrap().iter();
        items
            .map(|commit| commit["message"].as_str().unwrap().trim().to_owned())
            .collect::<Vec<_>>()
    };
    let names = messages(&page);
    assert_eq!((names.len(), &*names[0], &page["more"]), (50, "last", &json!(true)));
    let rest = install.code_commits(DRAFT, 50).await;
    assert_eq!(
        (&messages(&rest)[..2], &rest["more"]),
        (&["commit 0".into(), "third".into()][..], &json!(false))
    );
    let none = install.code_commits("none", 0).await;
    assert_eq!(none, json!({ "items": [], "more": false }));
    let elsewhere = json!({ "link": "/people", "at": "main", "offset": 0 });
    assert_eq!(install.act("code/commits", elsewhere).await.0, StatusCode::BAD_REQUEST);
}
