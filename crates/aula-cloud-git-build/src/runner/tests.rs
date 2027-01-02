//! Builds of a small project with the aula program of this checkout.

use std::collections::BTreeMap;
use std::fs::{self, File, FileTimes};
use std::os::unix::fs::{PermissionsExt as _, symlink};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime};

use aula_contract::{FILES, Finding, PLAYS, PlayFile};
use cached_dag::{Folder, FolderLimit, clean};
use serde_json::json;
use ssri::Integrity;
use tempfile::TempDir;
use tokio::io::{AsyncReadExt as _, AsyncWriteExt as _};
use tokio::net::TcpListener;
use tokio::time::timeout;
use url::Url;

use super::registry::download;
use super::{Commit, Event, Report, Site, Work, build, client};
use crate::test_support::{
    self as support, BUILT, SOON, Server, Shared, processes, serve, tarball, until, version,
    video_theme,
};

impl Server {
    /// Gives the program of `version` to the registry, in its package. `wrong` changes the archive after its
    /// integrity.
    fn publish_program(&self, version: &str, program: &[u8], wrong: bool) {
        let name = "@beff/aula-cli-linux-x64";
        let path = format!("{name}/-/aula-cli-linux-x64-{version}.tgz");
        let mut files = vec![("package/aula".to_owned(), program.to_owned())];
        for file in fs::read_dir(support::aula().with_file_name("typescript")).unwrap() {
            let path = file.unwrap().path();
            let name = path.file_name().unwrap().to_str().unwrap();
            files.push((format!("package/typescript/{name}"), fs::read(&path).unwrap()));
        }
        let files: Vec<(&str, &[u8])> =
            files.iter().map(|(path, bytes)| (&**path, &**bytes)).collect();
        let mut archive = tarball(&files);
        let dist = json!({
            "tarball": format!("https://registry.npmjs.org/{path}"),
            "integrity": Integrity::from(&archive).to_string(),
        });
        if wrong {
            archive.push(0);
        }
        let about = json!({ "name": name, "version": version, "dist": dist }).to_string();
        let mut files = self.shared.files.lock().unwrap();
        files.insert(format!("/registry/{name}/{version}"), about.into_bytes());
        files.insert(format!("/registry/{path}"), archive);
    }

    /// Builds the commit `id` in the work folder `work`.
    async fn build(&self, commit: &(PathBuf, String), work: &str) -> Report {
        self.build_with(commit, work, |_| ()).await
    }

    /// Builds the commit `id` in the work folder `work`. `happens` gets its steps and its lines.
    async fn build_with(
        &self,
        (repository, id): &(PathBuf, String),
        work: &str,
        happens: impl FnMut(Event<'_>) + Send,
    ) -> Report {
        let work = tempfile::Builder::new().prefix(work).rand_bytes(0).tempdir_in(self.at(""));
        let work = Work::new(work.unwrap()).unwrap();
        let mut git = Command::new("git");
        git.arg("--git-dir").arg(repository);
        let speech = Some(self.app.clone());
        let commit = Commit { git, id, subject: "a commit", speech };
        build(&self.install, commit, &work, happens).await
    }

    /// The packages that the builds asked of the registry since the last call, in the order of their names.
    fn asked_packages(&self) -> Vec<String> {
        let mut requests = self.shared.requests.lock().unwrap();
        let mut packages: Vec<_> = requests
            .extract_if(.., |request| request.contains("/registry/"))
            .map(|request| {
                let path = request.strip_prefix("GET /registry/").unwrap();
                path.split("/-/").next().unwrap().to_owned()
            })
            .collect();
        packages.sort();
        packages
    }

    /// The requests for a sentence, in the order of their texts.
    fn spoken(&self) -> Vec<String> {
        let requests = self.shared.requests.lock().unwrap();
        let mut spoken: Vec<_> =
            requests.iter().filter(|request| request.contains("/speech")).cloned().collect();
        spoken.sort();
        spoken
    }

    /// The errors of the build of `files`.
    async fn errors(&self) -> String {
        let report = self.build(&self.commit(|_| ()), "work").await;
        report.result.expect_err("the build fails").to_string()
    }
}

/// The bytes of each file below `folder`.
fn files(folder: &Path) -> BTreeMap<String, Vec<u8>> {
    let mut found = BTreeMap::new();
    let mut folders = vec![folder.to_owned()];
    while let Some(next) = folders.pop() {
        for entry in fs::read_dir(next).unwrap() {
            let path = entry.unwrap().path();
            if path.is_dir() {
                folders.push(path);
            } else {
                let name = path.strip_prefix(folder).unwrap().to_str().unwrap().to_owned();
                found.insert(name, fs::read(path).unwrap());
            }
        }
    }
    found
}

#[tokio::test(flavor = "multi_thread")]
async fn a_commit_gives_its_videos_with_their_sound() {
    let mut server = Server::start().await;
    let theme = r#"export default { narration: { narrator: "acme/zoey", prebuiltVoices: ["acme/zoey", "aula/george"] } };"#;
    server.files.insert("theme.ts".into(), theme.into());
    server.publish_program(&version(), &fs::read(support::aula()).unwrap(), false);
    // The server had another host name when a person wrote the commit.
    let old = support::project(Some("https://old.example.com"))["aula.json"].clone();
    server.files.insert("aula.json".into(), old);
    let commit = server.commit(|_| ());
    // Two builds at the same time get the program, and use the same asset cache.
    let mut said = Vec::new();
    let one = server.build_with(&commit, "one", |event| match event {
        Event::Started(step) => said.push(format!("-- {}", step.name())),
        Event::Line(line) => said.push(line.to_owned()),
    });
    let (one, two) = tokio::join!(one, server.build(&commit, "two"));
    let site = one.result.unwrap();
    let version = version();
    let expected = [
        "-- git checkout",
        &format!("commit {} a commit", commit.1),
        "Files: 7",
        "-- npm ci",
        "installed 1/1 node_modules/@beff/aula-cli",
        "-- aula program",
        "-- build",
        "$ aula build-cloud",
        "loading the project",
        "checking the types",
        "loading the videos",
        "drawing the thumbnails",
        "checking 1/1 one",
        "project: 1 video, 0 errors, 0 warnings",
        "built 1 video",
    ];
    // On a slow computer, a long step says each part that ended. The other build can get the program first, and speak some of
    // the 6 sentences, or all of them: the lines of the two are then different, or not there. It can get the package first too.
    let package = [
        "Packages: 1 (on the server: 0, from npm: 1)",
        "Packages: 1 (on the server: 1, from npm: 0)",
    ];
    let program = [
        format!("aula {version}: the program comes from npm"),
        "the program has its integrity".to_owned(),
        format!("aula {version}: the server has the program"),
    ];
    said.retain(|line| {
        let parts = [" chapters", " thumbnails", " parts of the narration", " sentences"];
        !(line.contains('/') && parts.iter().any(|end| line.ends_with(end)))
            && !line.starts_with("checked ")
            && !program.contains(line)
            && !package.contains(&&**line)
    });
    assert_eq!(said, expected);
    assert_eq!(fs::read_dir(&server.install.programs).unwrap().count(), 1);
    // One build got the program, and the other one waited for it.
    let requests = server.shared.requests.lock().unwrap().clone();
    let of_program = |one: &&String| one.contains("/aula-cli-linux-x64-") && one.ends_with(".tgz");
    assert_eq!(requests.iter().filter(of_program).count(), 1, "{requests:?}");

    let [video] = &*site.built.videos else { panic!("{:?}", site.built) };
    assert_eq!((&*video.id, &*video.narrator), ("one", "acme/zoey"));
    // The final sounds and the scenes of the intro and a chapter by each of the two voices, the times of each voice,
    // the texts of the slides of the chapter, and the scene and the PNG file of the thumbnail.
    let play = fs::read(site.out.join(PLAYS).join(&video.play)).unwrap();
    let PlayFile { starts, files, .. } = serde_json::from_slice(&play).unwrap();
    assert_eq!(files.len(), 13);
    for (name, file) in &files {
        assert_eq!(fs::metadata(site.out.join(FILES).join(name)).unwrap().len(), file.size);
    }
    assert!(video.picture.ends_with(".png") && files.contains_key(&video.picture));
    assert_eq!(starts.keys().collect::<Vec<_>>(), ["acme/zoey", "aula/george"]);
    // The build keeps the version of the voice that made its sounds, and who spoke it.
    assert_eq!(acme_of(&site), json!(["1", "Acme Voices"]));
    // The one chapter has one paragraph, after its heading.
    for starts in starts.values() {
        let [0.0, chapter] = *starts.chapters else { panic!("{starts:?}") };
        let [paragraph] = *starts.paragraphs[1] else { panic!("{starts:?}") };
        assert!(0.0 < chapter && chapter < paragraph && paragraph < starts.end, "{starts:?}");
    }

    // The two builds have one speech of each sentence: each one gives the same videos.
    assert_eq!(json!(two.result.unwrap().built.videos), json!(site.built.videos));
    let mut spoken = server.spoken();
    spoken.dedup();
    let sentences = ["A square.", "The first video.", "Vello draws a square."];
    let expected = sentences.map(support::asked);
    assert_eq!(spoken, expected);
    let asked = server.asked_packages();
    assert_eq!(asked.iter().filter(|name| *name == "@beff/aula-cli").count(), 1, "{asked:?}");
    // The next builds have all their packages: they pass when npm is down.
    server.shared.files.lock().unwrap().clear();
    // The next build speaks only the new sentence. With no `cloud` in its aula.json, it has that of the server.
    server.files.insert("aula.json".into(), support::project(None)["aula.json"].clone());
    server.shared.requests.lock().unwrap().clear();
    let chapter = server.files["chapter.ts"].replace("draws a square.", "draws one square.");
    server.files.insert("chapter.ts".into(), chapter);
    let commit = server.commit(|_| ());
    let mut said = Vec::new();
    let three = server.build_with(&commit, "three", |event| {
        if let Event::Line(line) = event {
            said.push(line.to_owned());
        }
    });
    let three = three.await.result.unwrap();
    // By each of the two voices.
    let last = "checked 1/1 videos, spoke 2/2 sentences, saved 4/4 chapters";
    for line in [package[1], &*program[2], last] {
        assert!(said.iter().any(|one| one == line), "{line}: {said:?}");
    }
    assert_eq!(server.spoken(), [support::asked("Vello draws one square.")]);
    // Another version of a voice makes all the speech of that voice again.
    server.shared.requests.lock().unwrap().clear();
    server.shared.voices.lock().unwrap().as_mut().unwrap().voices[0].voice.version = "2".to_owned();
    let four = server.build(&commit, "four").await.result.unwrap();
    assert_eq!(acme_of(&three), json!(["1", "Acme Voices"]));
    assert_eq!(acme_of(&four), json!(["2", "Acme Voices"]));
    assert_eq!(server.spoken().len(), 3);
    assert_eq!(server.asked_packages(), [""; 0]);
}

/// The version and the provider of the voice `acme/zoey` that the build of `site` keeps for its player.
fn acme_of(site: &Site) -> serde_json::Value {
    let play = fs::read(site.out.join(PLAYS).join(&site.built.videos[0].play)).unwrap();
    let PlayFile { player, .. } = serde_json::from_slice(&play).unwrap();
    let voices = player["voices"].as_array().unwrap();
    let acme = voices.iter().find(|voice| voice["id"] == "acme/zoey").unwrap();
    json!([acme["version"], acme["provider"]])
}

/// The build of the packages `names`, which ends with an error after `npm ci`: what that step said of the packages, and the
/// packages that it asked of the registry.
async fn packages(server: &mut Server, names: &[&str]) -> (String, Vec<String>) {
    server.lock(names, &tarball(&[("package/index.js", b"")]), |_| ());
    let mut said = String::new();
    let commit = server.commit(|_| ());
    let built = server.build_with(&commit, "work", |event| {
        if let Event::Line(line) = event
            && line.starts_with("Packages: ")
        {
            said = line.to_owned();
        }
    });
    let failure = built.await.result.unwrap_err().to_string();
    assert!(failure.contains("@beff/aula-cli"), "{failure}");
    (said, server.asked_packages())
}

#[tokio::test(flavor = "multi_thread")]
async fn an_optional_package_that_names_a_system_is_not_installed_and_the_log_says_it() {
    let mut server = Server::start().await;
    let archive = tarball(&[("package/index.js", b"")]);
    server.lock(&["any", "bundled", "cpu", "libc", "other-os"], &archive, |entry| {
        let resolved = entry["resolved"].as_str().unwrap();
        let more = match resolved.split('/').nth(3).unwrap() {
            // The tarball of the package above it has it.
            "bundled" => json!({ "os": ["linux"], "inBundle": true }),
            "cpu" => json!({ "cpu": ["x64"], "optional": true }),
            "libc" => json!({ "libc": ["glibc"], "optional": true }),
            "other-os" => json!({ "os": ["darwin"], "optional": true }),
            _ => json!({ "optional": true }),
        };
        entry.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
    });
    let mut said = Vec::new();
    let commit = server.commit(|_| ());
    let built = server.build_with(&commit, "work", |event| {
        if let Event::Line(line) = event {
            said.push(line.to_owned());
        }
    });
    built.await.result.unwrap_err();
    let expected = [
        "Not installed, because each one names a system: node_modules/cpu, node_modules/libc, node_modules/other-os",
        "Packages: 1 (on the server: 0, from npm: 1)",
        "installed 1/1 node_modules/any",
    ];
    assert!(said.windows(3).any(|lines| lines == expected), "{said:?}");
    assert_eq!(server.asked_packages(), ["any"]);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_build_downloads_only_the_packages_that_no_build_used() {
    let mut server = Server::start().await;
    let (said, asked) = packages(&mut server, &["a", "b"]).await;
    assert_eq!(said, "Packages: 2 (on the server: 0, from npm: 2)");
    assert_eq!(asked, ["a", "b"]);
    let (said, asked) = packages(&mut server, &["a", "b", "c"]).await;
    assert_eq!(said, "Packages: 3 (on the server: 2, from npm: 1)");
    assert_eq!(asked, ["c"]);

    // The cleaning removes the packages that no build used for a long time, and not the one that the last build used.
    let folder = server.install.cache.join("aula-packages");
    let old = SystemTime::now() - Duration::from_secs(40 * 24 * 60 * 60);
    let mut kept = 0;
    for entry in fs::read_dir(&folder).unwrap() {
        let file = File::open(entry.unwrap().path()).unwrap();
        file.set_times(FileTimes::new().set_accessed(old).set_modified(old)).unwrap();
        kept += 1;
    }
    assert_eq!(kept, 3);
    packages(&mut server, &["b"]).await;
    let limit =
        FolderLimit { bytes: 5_000_000_000, unused: Duration::from_secs(30 * 24 * 60 * 60) };
    clean(&[Folder { path: folder.clone(), limit }], SystemTime::now()).unwrap();
    assert_eq!(fs::read_dir(&folder).unwrap().count(), 1);
    let (_, asked) = packages(&mut server, &["a", "b"]).await;
    assert_eq!(asked, ["a"]);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_package_whose_download_does_not_end_well_is_not_kept() {
    let mut server = Server::start().await;
    let archive = tarball(&[("package/index.js", b"")]);
    server.lock(&["a"], &archive, |_| ());
    let path = "/registry/a/-/package-1.0.0.tgz";
    let give = |server: &Server, bytes: &[u8]| {
        server.shared.files.lock().unwrap().insert(path.to_owned(), bytes.to_vec());
    };
    let folder = server.install.cache.join("aula-packages");
    let kept = || fs::read_dir(&folder).unwrap().count();
    // Bytes that do not have the hash.
    give(&server, &tarball(&[("package/other.js", b"")]));
    let commit = server.commit(|_| ());
    let errors = server.build(&commit, "wrong").await.result.unwrap_err().to_string();
    assert!(errors.contains("does not have the integrity of node_modules/a"), "{errors}");
    assert_eq!(kept(), 0);
    give(&server, &archive);
    server.asked_packages();

    // A build that stops during the download: the one that waits for it downloads the package.
    let server = Arc::new(server);
    server.shared.holds_tarballs.send_replace(true);
    let start = |work: &'static str| {
        let (server, commit) = (Arc::clone(&server), commit.clone());
        let (says, said) = tokio::sync::mpsc::unbounded_channel();
        let built = tokio::spawn(async move {
            let report = server.build_with(&commit, work, |event| {
                if let Event::Line(line) = event {
                    let _ = says.send(line.to_owned());
                }
            });
            report.await.result.unwrap_err().to_string()
        });
        (built, said)
    };
    let requests = async || {
        let requests = server.shared.requests.lock().unwrap();
        requests.iter().filter(|request| request.contains(path)).count()
    };
    let (first, _) = start("one");
    until(SOON, "the first download", async || requests().await == 1).await;
    let (second, mut said) = start("two");
    let waits = async {
        while said.recv().await.unwrap() != "Packages: 1 (on the server: 0, from npm: 1)" {}
    };
    timeout(SOON, waits).await.expect("the second build waits for the package");
    tokio::time::sleep(Duration::from_millis(100)).await;
    assert_eq!((requests().await, kept()), (1, 1));
    first.abort();
    until(SOON, "the second download", async || requests().await == 2).await;
    server.shared.holds_tarballs.send_replace(false);
    let failure = timeout(SOON, second).await.expect("the end of the second build").unwrap();
    assert!(failure.contains("@beff/aula-cli"), "{failure}");
    assert_eq!(kept(), 1);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_change_of_the_captions_changes_their_hash_only() {
    let mut server = Server::start().await;
    server.publish_program(&version(), &fs::read(support::aula()).unwrap(), false);
    let mut built = Vec::new();
    for (work, captions) in [("first", ""), ("captions", r#"captions: { size: "large" }"#)] {
        server.files.insert("video-theme.ts".into(), format!("export default {{ {captions} }};\n"));
        let site = server.build(&server.commit(|_| ()), work).await.result.unwrap();
        built.push(site.built.videos[0].settings.clone().unwrap());
    }
    assert_eq!(built[0].music, built[1].music);
    assert_ne!(built[0].captions, built[1].captions);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_build_has_the_memory_of_the_install() {
    let mut server = Server::start().await;
    server.keep_program();
    server.install.max_memory = 1.0.try_into().unwrap();
    server.build(&server.commit(|_| ()), "small").await.result.unwrap();
    // aula looks at the memory every 5 seconds.
    let code = "const held = new Uint8Array(1.2 * 2 ** 30).fill(1);\nwhile (held[0] === 1);\n";
    server.files.insert("video-theme.ts".into(), video_theme(code));
    let failure = server.build(&server.commit(|_| ()), "large").await.result.unwrap_err();
    let error = "error: the run used more than its 1.0 GB of memory. The setting limits.maxMemoryGigabytes has this limit";
    assert!(failure.to_string().contains(error), "{failure}");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_project_that_the_install_does_not_build_is_refused() {
    let id = r#""linkId":"b25lLW9uZS1vbmUtb25lLQ","#;
    for (file, from, to, rule) in [
        ("theme.ts", "acme/zoey", "acme/lia", "voice-language"),
        ("theme.ts", "acme/zoey", "aula/nobody", "voice-unknown"),
        ("theme.ts", "acme/zoey", "acme/nobody", "voice-not-on-server"),
        ("aula.json", id, "", "link-id-missing"),
    ] {
        let mut server = Server::start().await;
        server.keep_program();
        // The project is in English, and the speech server also has a voice in Portuguese.
        let mut lia = support::voices().voices.remove(0);
        (lia.voice.id, lia.voice.locale) = ("acme/lia".to_owned(), "pt-BR".to_owned());
        server.shared.voices.lock().unwrap().as_mut().unwrap().voices.push(lia);
        // The build needs no `cloud` in aula.json to give each of these errors.
        server.files.insert("aula.json".into(), support::project(None)["aula.json"].clone());
        let text = server.files[file].replace(from, to);
        assert_ne!(text, server.files[file]);
        server.files.insert(file.into(), text);
        let failure = server.build(&server.commit(|_| ()), "work").await.result.unwrap_err();
        let rules: Vec<_> =
            failure.errors.iter().filter_map(|error| error.rule.as_deref()).collect();
        assert_eq!((rules, failure.printed), (vec![rule], true), "{failure}");
        // The speech does not wait for the other errors of the check.
        assert!(rule == "link-id-missing" || server.spoken().is_empty());
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_package_that_is_not_as_npm_has_it_is_refused() {
    let good = tarball(&[("package/index.js", b"")]);
    let outside = tarball(&[("package/../../../outside", b"")]);
    let changes: [(&[u8], _, &str); 6] = [
        (
            &good,
            json!({ "integrity": "sha512-b3RoZXI=" }),
            "does not have the integrity of node_modules/a",
        ),
        (
            &good,
            json!({ "resolved": "git+ssh://git@github.com/a/a.git#1" }),
            "node_modules/a is from \"git+ssh://git@github.com/a/a.git#1\": aula-cloud installs only packages of https://registry.npmjs.org/",
        ),
        // Each package has the same checks, also one that is not installed.
        (
            &good,
            json!({ "resolved": "https://a.test/a.tgz", "os": ["linux"], "optional": true }),
            "node_modules/a is from \"https://a.test/a.tgz\": aula-cloud installs only packages of https://registry.npmjs.org/",
        ),
        (
            &good,
            json!({ "os": ["darwin", "linux"], "libc": ["glibc"] }),
            "node_modules/a names a system (os: darwin, linux; libc: glibc): aula-cloud does not install it, because the build runs only JavaScript.",
        ),
        (&good, json!({ "link": true }), "node_modules/a is a folder of the project"),
        (
            &outside,
            json!({}),
            "package/../../../outside of the tarball leaves the folder of the package",
        ),
    ];
    for (archive, change, expected) in changes {
        let mut server = Server::start().await;
        server.lock(&["a"], archive, |entry| {
            entry.as_object_mut().unwrap().extend(change.as_object().unwrap().clone());
        });
        let errors = server.errors().await;
        assert!(errors.contains(expected), "{errors}");
    }
    let mut server = Server::start().await;
    server.files.insert("package.json".into(), r#"{ "dependencies": { "b": "2" } }"#.into());
    assert!(server.errors().await.contains("package-lock.json does not have b 2 of package.json"));

    let mut server = Server::start().await;
    server.files.remove("package-lock.json");
    assert_eq!(
        server.errors().await,
        "the project has no package-lock.json: run `npm install` and commit package-lock.json"
    );

    // A wrong aula.json has its place and its fix.
    let mut server = Server::start().await;
    server.keep_program();
    let config = server.files["aula.json"].clone();
    server.files.insert("aula.json".into(), config.replace(r#""en""#, "\n\"fr\""));
    let failure = server.build(&server.commit(|_| ()), "work").await.result.unwrap_err();
    let [Finding { message, fix, rule, file, line, .. }] = &*failure.errors else {
        panic!("{failure:?}")
    };
    assert_eq!(message, "language: unknown variant `fr`, expected one of `en`, `pt-BR`, `es`");
    assert_eq!((rule.as_deref(), file.as_deref()), (Some("bad-aula-json"), Some("aula.json")));
    assert_eq!((fix.is_some(), *line), (true, Some(2)));
}

/// A server that loses a request on a connection that was idle for more than 1.5 s, as npm's registry can.
async fn closes_idle_connections() -> Url {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap()).parse().unwrap();
    tokio::spawn(async move {
        while let Ok((mut connection, _)) = listener.accept().await {
            tokio::spawn(async move {
                let mut request = [0; 4096];
                let mut idle = Instant::now();
                while connection.read(&mut request).await.is_ok_and(|bytes| bytes > 0) {
                    if idle.elapsed() > Duration::from_millis(1500) {
                        return;
                    }
                    let answer = b"HTTP/1.1 200 OK\r\ncontent-length: 2\r\n\r\nok";
                    connection.write_all(answer).await.unwrap();
                    idle = Instant::now();
                }
            });
        }
    });
    url
}

#[tokio::test(flavor = "multi_thread")]
async fn a_download_does_not_use_an_old_connection() {
    let (url, folder) = (closes_idle_connections().await, TempDir::new().unwrap());
    let http = client().build().unwrap();
    for file in ["one", "two"] {
        download(&http, &url, &folder.path().join(file), |_| ()).await.unwrap();
        tokio::time::sleep(Duration::from_secs(2)).await;
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_program_that_is_open_for_writing_starts_when_it_is_closed() {
    let server = Server::start().await;
    let folder = server.install.programs.join(format!("aula-{}", version()));
    let program = folder.join("aula");
    fs::create_dir(&folder).unwrap();
    fs::copy(support::aula(), &program).unwrap();
    let typescript = support::aula().with_file_name("typescript");
    assert!(Command::new("cp").arg("-r").args([&typescript, &folder]).status().unwrap().success());
    // As a process that another thread starts while the server writes the program: it has the file open until its `exec`.
    let mut open = Some(fs::OpenOptions::new().append(true).open(&program).unwrap());
    let commit = server.commit(|_| ());
    let report = server.build_with(&commit, "work", |event| {
        if let Event::Line("$ aula build-cloud") = event {
            let open = open.take();
            std::thread::spawn(move || {
                std::thread::sleep(Duration::from_millis(300));
                drop(open);
            });
        }
    });
    let report = report.await;
    assert!(report.result.is_ok(), "{report:?}");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_program_with_another_integrity_is_refused() {
    let mut server = Server::start().await;
    server.publish_program(&version(), b"a program", true);
    let expected = format!(
        "aula {0} has no program: {1}@beff/aula-cli-linux-x64/-/aula-cli-linux-x64-{0}.tgz does not have the integrity of @beff/aula-cli-linux-x64@{0}",
        version(),
        server.install.registry
    );
    assert_eq!(server.errors().await, expected);
    assert_eq!(fs::read_dir(&server.install.programs).unwrap().count(), 0);

    let no_program = json!({ "version": "0.40.0" });
    server = Server::start().await;
    server.package("@beff/aula-cli", &no_program);
    assert!(server.errors().await.starts_with("aula 0.40.0 has no program"));
}

#[tokio::test(flavor = "multi_thread")]
async fn the_code_of_a_video_reaches_only_its_build() {
    let other = Arc::<Shared>::default();
    let elsewhere = serve(Arc::clone(&other)).await;
    let secret = "work/secret.ts";
    for (what, code, expected) in [
        ("a file", "import \"./link.ts\";".to_owned(), "no file \"./link.ts\""),
        ("the speech", "import \"./speech.ts\";".to_owned(), "no file \"./speech.ts\""),
        (
            "a package",
            "import \"a-package\";".to_owned(),
            "the package \"a-package\" is not in node_modules",
        ),
        ("a process", "import \"node:child_process\";".to_owned(), "node:child_process"),
        (
            "a connection",
            format!("await Object(globalThis).fetch({elsewhere:?});"),
            "fetch is not a function",
        ),
    ] {
        let mut server = Server::start().await;
        server.keep_program();
        server.files.insert("video-theme.ts".into(), video_theme(&code));
        // The files are next to the folder of the project and in the asset cache, and links in the folder point to them.
        let speech = server.install.cache.join("aula-speech");
        fs::create_dir_all(&speech).unwrap();
        fs::write(speech.join("secret.ts"), "export {};").unwrap();
        let commit = server.commit(|folder| {
            symlink("../secret.ts", folder.join("link.ts")).unwrap();
            symlink(speech.join("secret.ts"), folder.join("speech.ts")).unwrap();
        });
        let (built, ()) = tokio::join!(server.build(&commit, "work"), async {
            while fs::write(server.at(secret), "export {};").is_err() {
                tokio::task::yield_now().await;
            }
        });
        let errors = built.result.expect_err(what).to_string();
        assert!(errors.contains(expected), "{errors}");
    }

    assert!(other.requests.lock().unwrap().is_empty());

    // The links of a commit.
    let mut server = Server::start().await;
    let outside = server.at("outside");
    fs::create_dir(&outside).unwrap();
    fs::write(outside.join("aula.json"), "a secret").unwrap();
    server.keep_program();
    server.files.remove("aula.json");
    let commit = server.commit(|folder| {
        symlink(&outside, folder.join("node_modules")).unwrap();
        symlink(outside.join("aula.json"), folder.join("aula.json")).unwrap();
    });
    let errors = server.build(&commit, "work").await.result.unwrap_err().to_string();
    assert!(errors.starts_with("[no-aula-json]: "), "{errors}");
    assert_eq!(files(&outside).len(), 1);
}

#[tokio::test(flavor = "multi_thread")]
async fn each_error_of_the_check_has_its_fields() {
    let mut server = Server::start().await;
    server.keep_program();
    let good = server.files["chapter.ts"].clone();
    let silent = good.replace("Vello draws a square.", "");
    let scene =
        good.replace("\"square\"", "\"scene\"").replace("m.FadeIn(", "Object(undefined).FadeIn(");
    server.files.extend([("chapter.ts".into(), silent), ("scene.ts".into(), scene)]);
    // An error in the order of the narration stops the drawing of its video, so the scene is of another video.
    let videos = json!([
        support::video("silent", "c2lsZW50LXNpbGVudC1zaQ", "chapter.ts"),
        support::video("drawn", "ZHJhd24tZHJhd24tZHJhdw", "scene.ts"),
    ]);
    let cloud: serde_json::Value = serde_json::from_str(&server.files["aula.json"]).unwrap();
    server.files.insert("aula.json".into(), support::aula_json(cloud["cloud"].as_str(), videos));
    let failure = server.build(&server.commit(|_| ()), "work").await.result.unwrap_err();
    let of = |video: &str, rule: &str, file: &str, line: u32| {
        let text = |text: &str| Some(text.to_owned());
        (text(video), Some(1), text(rule), text(file), Some(line))
    };
    let errors = failure.errors.iter().map(|error| {
        let Finding { video, chapter_number, rule, file, line, .. } = error.clone();
        (video, chapter_number, rule, file, line)
    });
    let expected =
        [of("silent", "empty-say", "chapter.ts", 9), of("drawn", "type-error", "scene.ts", 10)];
    assert_eq!(errors.collect::<Vec<_>>(), expected);
    // The place is only in the fields.
    assert_eq!(failure.errors[1].message, "Object(...).FadeIn is not a function");

    // A type error is above the error of the code. The check of the types knows the file, and not the video.
    let mut server = Server::start().await;
    server.keep_program();
    server.files.insert("chapter.ts".into(), good.replace("m.Square()", "m.Sqare()"));
    let report = server.build(&server.commit(|_| ()), "work").await;
    let message = "Property 'Sqare' does not exist on type 'typeof import(\"@beff/aula\")'. Did you mean 'Square'?";
    assert_eq!(report.warnings, []);
    let errors = report.result.unwrap_err().errors;
    assert_eq!(errors[0], type_error("TS2551", 10, message));
    let rules: Vec<_> = errors.iter().map(|error| (error.rule.as_deref(), error.line)).collect();
    assert_eq!(rules, [(Some("TS2551"), Some(10)), (Some("type-error"), Some(10))]);

    // A build with only a type error fails.
    server.files.insert("chapter.ts".into(), format!("export const side: string = 1;\n{good}"));
    let report = server.build(&server.commit(|_| ()), "more").await;
    let message = "Type 'number' is not assignable to type 'string'.";
    assert_eq!(report.result.unwrap_err().errors, [type_error("TS2322", 1, message)]);
    assert_eq!(report.warnings, []);
}

/// The finding of a type error at the line `line` of the chapter.
fn type_error(code: &str, line: u32, message: &str) -> Finding {
    Finding {
        rule: Some(code.into()),
        file: Some("chapter.ts".into()),
        line: Some(line),
        ..Finding::text(message)
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_show_with_no_function_fails_the_build() {
    let mut server = Server::start().await;
    server.keep_program();
    let chapter = &server.files["chapter.ts"];
    let open = chapter.replace("((s) => { s.play(m.FadeIn(m.Square())); })", "");
    assert_ne!(&open, chapter);
    server.files.insert("chapter.ts".into(), open);
    let failure = server.build(&server.commit(|_| ()), "work").await.result.unwrap_err();
    let errors = failure.errors.iter().map(|error| {
        let Finding { video, rule, file, line, .. } = error;
        (video.as_deref(), rule.as_deref(), file.as_deref(), *line)
    });
    let expected = (Some("one"), Some("show-open-move"), Some("chapter.ts"), Some(10));
    assert_eq!(errors.collect::<Vec<_>>(), [expected]);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_line_comes_while_the_code_runs() {
    let mut server = Server::start().await;
    server.keep_program();
    // The code of the chapter never ends, so a line that waits for its end does not come.
    let code = format!("console.log(\"before\");\nwhile (true);\n{}", server.files["chapter.ts"]);
    server.files.insert("chapter.ts".into(), code);
    let (says, mut lines) = tokio::sync::mpsc::unbounded_channel();
    let commit = server.commit(|_| ());
    let built = server.build_with(&commit, "work", |event| {
        if let Event::Line("before") = event {
            says.send(()).unwrap();
        }
    });
    tokio::select! {
        line = timeout(BUILT, lines.recv()) => line.expect("the line").unwrap(),
        built = built => panic!("the build ended first: {:?}", built.result),
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_program_that_prints_much_goes_on() {
    let mut server = Server::start().await;
    server.keep_program();
    // A line of 1 MB, then many lines, on the two outputs. Each isolate of the build runs this code, and all of them
    // together print less than the limit of `console`.
    let code = "const big = \"a\".repeat(1e6);
for (const say of [console.log, console.error]) {
  say(big);
  for (let i = 0; i < 20000; i++) say(String(i));
}";
    server.files.insert("video-theme.ts".into(), video_theme(code));
    let (mut lines, mut longest) = (0, 0);
    let commit = server.commit(|_| ());
    let built = server.build_with(&commit, "work", |event| {
        if let Event::Line(line) = event {
            (lines, longest) = (lines + 1, longest.max(line.len()));
        }
    });
    let built = built.await.result;
    assert!(built.is_ok(), "{built:?}");
    assert!(lines > 40_000 && longest < 4100, "{lines} {longest}");
}

#[tokio::test(flavor = "multi_thread")]
async fn no_process_of_a_build_stays() {
    let server = Arc::new(Server::start().await);
    let commit = server.commit(|_| ());
    let kept = server.install.programs.join(format!("aula-{}", version()));
    fs::create_dir(&kept).unwrap();
    let program = kept.join("aula");
    // The program leaves a process behind that has its output open.
    let leaves = |end: &str| {
        let script = server.at("script");
        fs::write(&script, format!("#!/bin/sh\nsleep 300 &\necho started\n{end}\n")).unwrap();
        fs::set_permissions(&script, fs::Permissions::from_mode(0o755)).unwrap();
        // This process never has the program open to write: a test that starts a process then would make it busy.
        let copied = Command::new("cp").args([&script, &program]).status();
        assert!(copied.unwrap().success());
    };
    let folder = server.at("").canonicalize().unwrap().join("work");

    // The program ends: the run does not wait for the other process.
    leaves("exit 3");
    let start = Instant::now();
    let errors = server.build(&commit, "work").await.result.unwrap_err().to_string();
    assert!(errors.contains("the program ended with exit status: 3"), "{errors}");
    assert!(start.elapsed() < BUILT);
    until(SOON, "the end of the processes", async || {
        processes(&folder).is_empty() && !folder.exists()
    })
    .await;

    // The system stops the program, as it does when the memory is full.
    leaves("kill -9 $$");
    let errors = server.build(&commit, "work").await.result.unwrap_err().to_string();
    assert!(
        errors.contains("the system stopped the program. This is almost always because the memory was full.\nfix: close other programs"),
        "{errors}"
    );

    // The caller drops the build while the two processes run.
    leaves("sleep 300");
    let (started, mut starts) = tokio::sync::mpsc::unbounded_channel();
    let built = tokio::spawn({
        let server = server.clone();
        async move {
            let happens = |event: Event<'_>| {
                if event == Event::Line("started") {
                    started.send(()).unwrap();
                }
            };
            server.build_with(&commit, "work", happens).await.result.is_ok()
        }
    });
    timeout(BUILT, starts.recv()).await.expect("the program starts").unwrap();
    until(SOON, "three processes", async || processes(&folder).len() == 3).await;
    built.abort();
    assert!(built.await.unwrap_err().is_cancelled());
    until(SOON, "the end of the processes", async || {
        processes(&folder).is_empty() && !folder.exists()
    })
    .await;
}
