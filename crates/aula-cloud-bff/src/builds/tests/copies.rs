//! The copies of a repository on GitHub and GitLab, with a folder of bare repositories in the place of each host.
//! `builds/tests.rs` has the install.

use std::fs::{self, Permissions};
use std::os::unix::fs::PermissionsExt as _;
use std::path::{Path, PathBuf};
use std::process::Command;

use aula_cloud_contract::Refusal;
use aula_cloud_rules::CopyHost;
use aula_cloud_store::activity::Actor;
use axum::http::StatusCode;
use serde_json::{Value, json};

use super::support::{BUILT, SOON, until};
use super::{Install, address, drafts};
use crate::pages::tests::ana;

const SETTINGS: &str = "/acme/projects/finance/settings";

fn git(folder: &Path, args: &[&str]) -> String {
    let person = ["-c", "user.name=Zoe", "-c", "user.email=zoe@other.com"];
    let ran = Command::new("git").args(person).arg("--git-dir").arg(folder).args(args).output();
    let ran = ran.unwrap();
    assert!(ran.status.success(), "{args:?}: {ran:?}");
    String::from_utf8(ran.stdout).unwrap().trim().to_owned()
}

impl Install {
    /// A new empty repository on a host.
    fn on_host(&self, name: &str) -> PathBuf {
        let folder = self.fakes.at("hosts").join(name);
        fs::create_dir_all(&folder).unwrap();
        git(&folder, &["init", "--quiet", "--bare", "--initial-branch=main"]);
        folder
    }

    async fn repository(&self) -> PathBuf {
        let project = self.finance().await;
        self.git_build.config.repositories().join(format!("{}.git", project.key()))
    }

    /// The file of the key of a copy.
    async fn key(&self, host: &str) -> PathBuf {
        self.repository().await.with_extension(format!("{host}-key"))
    }

    async fn makes_copy(&self, host: &str, repository: &str) -> Value {
        let body = json!({ "address": "finance", "host": host, "repository": repository, "back": SETTINGS });
        let (status, answer) = self.act("copy/make", body).await;
        if status == StatusCode::SEE_OTHER {
            assert_eq!(answer, SETTINGS);
            return Value::Null;
        }
        answer["props"]["errors"]["text"].clone()
    }

    async fn asks_copy(&self, action: &str, host: &str) {
        let body = json!({ "address": "finance", "host": host, "back": SETTINGS });
        let done = self.act(action, body).await;
        assert_eq!(done, (StatusCode::SEE_OTHER, json!(SETTINGS)), "{action}");
    }

    /// The copies, as the page of the settings has them.
    async fn shown(&self) -> Vec<Value> {
        self.props(SETTINGS).await["copies"].as_array().unwrap().clone()
    }

    /// The state of each copy on that page.
    async fn copy_states(&self) -> Vec<String> {
        let kind = |copy: Value| copy["state"]["kind"].as_str().unwrap().to_owned();
        self.shown().await.into_iter().map(kind).collect()
    }

    /// The change before this waits for its push. Then each host of `hosts` gets all the refs.
    async fn copies_all(&self, hosts: &[&Path]) {
        assert_eq!(self.copy_states().await, vec!["waits"; hosts.len()]);
        self.git_build.push_copies().await.unwrap();
        assert_eq!(self.copy_states().await, vec!["copied"; hosts.len()]);
        let refs = git(&self.repository().await, &["for-each-ref"]);
        for host in hosts {
            assert_eq!(git(host, &["for-each-ref"]), refs);
        }
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_copy_gets_each_change_of_the_project() {
    let mut install = Install::new(10).await;
    install.sign_in().await;
    let (github, gitlab) = (
        install.on_host("github/acme/finance.git"),
        install.on_host("gitlab/acme/videos/finance.git"),
    );
    let hosts = [&*github, &*gitlab];
    let first = drafts(&install, "finance", "first", None).await;
    assert_eq!(install.makes_copy("github", "acme/finance").await, json!(Refusal::NoVersionToCopy));
    let publish = async |install: &Install, body: Value| {
        assert_eq!(install.act("draft/publish", body).await.0, StatusCode::SEE_OTHER);
    };
    publish(&install, first).await;

    let wrong = json!(Refusal::WrongRepository { host: CopyHost::Github });
    assert_eq!(install.makes_copy("github", "acme/videos/finance").await, wrong);
    assert_eq!(install.makes_copy("github", "--upload-pack=x/finance").await, wrong);
    assert!(!install.key("github").await.exists());
    // The key of a make that failed in the middle.
    fs::write(install.key("github").await, "no key").unwrap();
    assert_eq!(install.makes_copy("github", " acme/finance ").await, json!(null));
    assert_eq!(install.makes_copy("github", "acme/other").await, json!(Refusal::Overtaken));
    assert_eq!(install.makes_copy("gitlab", "acme/videos/finance").await, json!(null));
    let other = address("other");
    let org = install.server.acme().await;
    let by = ana();
    assert!(install.server.create_project(&org, &other, "other", Actor::web(&by)).await.unwrap());
    let copies = install.shown().await;
    let public = copies[0]["publicKey"].as_str().unwrap();
    assert!(public.starts_with("ssh-ed25519 ") && public.ends_with(" aula-cloud"), "{public}");
    assert_eq!(copies[0]["repository"], "acme/finance");
    assert_eq!(copies[0]["keyPage"], "https://github.com/acme/finance/settings/keys");
    let page = "https://gitlab.com/acme/videos/finance/-/settings/repository";
    assert_eq!(copies[1]["keyPage"], page);
    let key = install.key("github").await;
    assert_eq!(fs::metadata(&key).unwrap().permissions().mode() & 0o777, 0o600);
    let of_key = Command::new("ssh-keygen").args(["-y", "-f"]).arg(&key).output().unwrap();
    assert!(
        String::from_utf8(of_key.stdout)
            .unwrap()
            .starts_with(public.trim_end_matches(" aula-cloud"))
    );

    // Nobody pressed **Copy now** yet.
    install.fakes.files.insert("notes.md".to_owned(), "One.".to_owned());
    let main = install.main().await;
    let second = drafts(&install, "finance", "second", Some(&main)).await;
    install.git_build.push_copies().await.unwrap();
    assert_eq!(install.copy_states().await, ["new", "new"]);
    assert_eq!(git(&github, &["for-each-ref"]), "");
    for host in ["github", "gitlab"] {
        install.asks_copy("copy/now", host).await;
    }
    install.copies_all(&hosts).await;

    // A round of each minute that finds no change, also with a draft that waits for its person.
    install.git_build.follow_git(None).await.unwrap();
    assert_eq!(install.copy_states().await, ["copied", "copied"]);

    // A push, then a close.
    install.fakes.files.insert("notes.md".to_owned(), "Two.".to_owned());
    let third = drafts(&install, "finance", "third", Some(&main)).await;
    install.copies_all(&hosts).await;
    assert_eq!(install.act("draft/close", third).await.0, StatusCode::SEE_OTHER);
    install.copies_all(&hosts).await;

    // A publish, which also merges the version into the draft of another file.
    install.fakes.files.remove("notes.md");
    fs::remove_file(install.fakes.at("source/notes.md")).unwrap();
    install.fakes.files.insert("more.md".to_owned(), "More.".to_owned());
    drafts(&install, "finance", "fourth", Some(&main)).await;
    install.copies_all(&hosts).await;
    publish(&install, second).await;
    let fourth = git(&install.repository().await, &["log", "-1", "--format=%s", "fourth"]);
    assert_eq!(fourth, "Version 2 added");
    install.copies_all(&hosts).await;
    let archived = git(&github, &["for-each-ref", "--format=%(refname)", "refs/archive"]);
    assert!(
        archived.contains("second/published-2") && archived.contains("third/closed-"),
        "{archived}"
    );

    // A branch that moved only in git: the repair.
    let repository = install.repository().await;
    git(&repository, &["update-ref", "refs/heads/lost", "refs/heads/fourth"]);
    install.git_build.follow_git(None).await.unwrap();
    install.copies_all(&hosts).await;

    let rows = install.activity().await;
    let made = ("ana".to_owned(), "web".to_owned(), "copyMade".to_owned());
    assert_eq!(rows.iter().filter(|row| **row == made).count(), 2, "{rows:?}");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_refused_copy_waits_for_a_person() {
    let install = Install::new(10).await;
    install.sign_in().await;
    let host = install.on_host("gitlab/acme/finance.git");
    let first = drafts(&install, "finance", "first", None).await;
    assert_eq!(install.act("draft/publish", first).await.0, StatusCode::SEE_OTHER);
    assert_eq!(install.makes_copy("gitlab", "acme/finance").await, json!(null));
    install.asks_copy("copy/now", "gitlab").await;
    install.copies_all(&[&host]).await;

    // Another person works in the copy.
    let ours = git(&host, &["rev-parse", "main"]);
    let tree = format!("{ours}^{{tree}}");
    let theirs = git(&host, &["commit-tree", &tree, "-p", &ours, "-m", "A change in the copy"]);
    git(&host, &["update-ref", "refs/heads/main", &theirs]);
    let before = git(&host, &["for-each-ref"]);
    install.shares("second", &ours).await;
    install.git_build.push_copies().await.unwrap();
    let copy = install.shown().await.remove(0);
    assert_eq!((&copy["state"]["kind"], &copy["hasPassed"]), (&json!("failed"), &json!(true)));
    let output = copy["state"]["output"].as_str().unwrap();
    assert!(
        output.contains("refs/heads/main:refs/heads/main\t[rejected] (fetch first)"),
        "{output}"
    );
    // Git says it of each other ref that the push would change.
    assert!(
        output.contains("refs/heads/second:refs/heads/second\t[rejected] (atomic push failed)"),
        "{output}"
    );
    assert_eq!(git(&host, &["for-each-ref"]), before, "all or nothing");
    let project = install.props("/acme/projects/finance").await;
    assert_eq!(project["failedCopies"], json!(["gitlab"]));

    // It is not repeated by itself.
    git(&host, &["update-ref", "refs/heads/main", &ours]);
    install.git_build.follow_git(None).await.unwrap();
    install.git_build.push_copies().await.unwrap();
    assert_eq!(install.copy_states().await, ["failed"]);
    install.asks_copy("copy/now", "gitlab").await;
    install.copies_all(&[&host]).await;
    assert_eq!(install.props("/acme/projects/finance").await["failedCopies"], json!([]));

    // A writer opens the settings of the project, and sees no copy there.
    install.server.add_person("bruno", "bruno@acme.com").await;
    install.server.add_sign_in("bruno", Some("bruno")).await;
    let url = format!("{}{SETTINGS}", install.server.config.app_url.url);
    let version = super::support::version();
    let asked = [
        ("cookie", "aula-session=bruno"),
        ("x-inertia", "true"),
        ("x-inertia-version", version.as_str()),
    ];
    let (_, _, page) = install.get(&url, &asked).await;
    let props = serde_json::from_slice::<Value>(&page).unwrap()["props"].take();
    assert!(props["project"]["name"].is_string() && props["copies"].is_null(), "{props}");

    install.asks_copy("copy/remove", "gitlab").await;
    assert_eq!(install.shown().await, [json!(null); 0]);
    assert!(!install.key("gitlab").await.exists());
    assert_eq!(git(&host, &["rev-parse", "main"]), ours);
    install.asks_copy("copy/remove", "gitlab").await;
    assert_eq!(install.makes_copy("gitlab", "acme/finance").await, json!(null));
    assert_eq!(install.copy_states().await, ["new"]);
}

/// The hook of a host that takes a push and then hangs.
const HANGS: &str = "#!/bin/sh
touch \"$GIT_DIR/hangs\"
sleep 60
";

#[tokio::test(flavor = "multi_thread")]
async fn a_server_that_stops_in_a_push_does_it_again() {
    let mut install = Install::new(10).await;
    install.sign_in().await;
    let host = install.on_host("github/acme/finance.git");
    let first = drafts(&install, "finance", "first", None).await;
    assert_eq!(install.act("draft/publish", first).await.0, StatusCode::SEE_OTHER);
    assert_eq!(install.makes_copy("github", "acme/finance").await, json!(null));
    install.asks_copy("copy/now", "github").await;
    let hook = host.join("hooks/pre-receive");
    fs::create_dir_all(host.join("hooks")).unwrap();
    fs::write(&hook, HANGS).unwrap();
    fs::set_permissions(&hook, Permissions::from_mode(0o755)).unwrap();

    install.stop_queue().await;
    let other = install.other_server();
    until(BUILT, "the push", async || host.join("hangs").exists()).await;
    let time = install.terminate(other).await;
    assert!(time < SOON, "{time:?}");
    assert_eq!(install.copy_states().await, ["waits"]);
    assert_eq!(git(&host, &["for-each-ref"]), "");

    // A person removes the copy during the push, and makes it again: the old push writes nothing in the new row.
    fs::remove_file(host.join("hangs")).unwrap();
    fs::write(&hook, HANGS.replace("60", "1")).unwrap();
    let (pushed, ()) = tokio::join!(install.git_build.push_copies(), async {
        until(SOON, "the push", async || host.join("hangs").exists()).await;
        install.asks_copy("copy/remove", "github").await;
        assert_eq!(install.makes_copy("github", "acme/finance").await, json!(null));
    });
    pushed.unwrap();
    assert_eq!(install.copy_states().await, ["new"]);
    fs::remove_file(&hook).unwrap();
    install.asks_copy("copy/now", "github").await;
    install.copies_all(&[&host]).await;
}
