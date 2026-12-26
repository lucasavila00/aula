//! Builds of a small repository with the aula program of this checkout.

mod support;

use std::collections::BTreeMap;
use std::fs;
use std::future::pending;
use std::os::unix::fs::{PermissionsExt as _, symlink};
use std::path::Path;
use std::process::Command;
use std::sync::Arc;
use std::time::{Duration, Instant};

use aula_cloud_build::{Event, Failure, Step, Work, client, download, mix, narrate};
use aula_contract::Finding;
use serde_json::json;
use support::{
    BUILT, SOON, Server, Shared, assets, by_hand, processes, serve, tarball, until, version, video,
    write,
};
use tempfile::TempDir;
use tokio::io::{AsyncReadExt as _, AsyncWriteExt as _};
use tokio::net::TcpListener;
use tokio::time::timeout;
use url::Url;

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
async fn a_commit_gives_the_site_of_aula_build_and_its_audio() {
    let mut server = Server::start().await;
    let theme = r#"export default { narration: { narrator: "phonon/zoey", prebuiltVoices: ["phonon/zoey", "aula/george"] } };"#;
    server.files.insert("theme.ts".into(), theme.into());
    server.publish_program(&version(), &fs::read(support::aula()).unwrap(), false);
    // The server had another host name when a person wrote the commit.
    let config = server.files["aula.json"].clone();
    let old = support::repository(Some("https://old.example.com"))["aula.json"].clone();
    server.files.insert("aula.json".into(), old);
    let commit = server.commit(|_| ());
    // Two builds at the same time get the program.
    let mut said = Vec::new();
    let one = server.build_with(&commit, "one", |event| match event {
        Event::Started(step) => said.push(format!("-- {}", step.name())),
        Event::Line(line) => said.push(line.to_owned()),
    });
    let (one, two) = tokio::join!(one, server.build(&commit, "two"));
    assert!(two.result.is_ok(), "{two:?}");
    let steps: Vec<Step> = one.steps.iter().map(|time| time.step).collect();
    let expected =
        [Step::GitCheckout, Step::NpmCi, Step::AulaProgram, Step::AulaCheck, Step::AulaBuild];
    assert_eq!(steps, expected);
    let version = version();
    let expected = [
        "-- git checkout",
        &format!("commit {} a commit", commit.1),
        "7 files",
        "-- npm ci",
        "package-lock.json has 1 package to install",
        "installed 1/1 node_modules/@beff/aula-cli",
        "-- aula program",
        &format!("aula {version}: the program comes from npm"),
        "the program has its integrity",
        "-- aula build",
        "$ aula build",
        "loading the repository",
        "checking the types",
        "loading the videos",
        "drawing the thumbnails",
        "checking 1/1 one",
        "checked 1/1 one",
        "one: 0 errors, 0 warnings, 0 open moves, 0 notes",
        "making the site",
        "loading the videos",
    ];
    // On a slow computer, a long check says each part that ended.
    said.retain(|line| {
        let parts = [" chapters", " thumbnails", " parts of the narration"];
        !(line.contains('/') && parts.iter().any(|end| line.ends_with(end)))
    });
    assert_eq!(said[..said.len() - 1], expected);
    assert!(said.last().unwrap().starts_with("dist: 1 video, "), "{said:?}");
    let mut site = one.result.unwrap();
    assert_eq!(fs::read_dir(&server.install.programs).unwrap().count(), 1);

    // The site is that of a repository with the address of the server.
    server.files.insert("aula.json".into(), config);
    let hand = server.at("hand");
    write(&hand, &server.files);
    by_hand(&hand, &["build", "dist", "--for-server", "aula-build.json"], assets());
    let (made, expected) = (files(&site.folder), files(&hand.join("dist")));
    assert_eq!(made.keys().collect::<Vec<_>>(), expected.keys().collect::<Vec<_>>());
    assert!(made == expected, "a file has other bytes");
    assert_eq!(site.metadata.videos.len(), 1);

    let speech = site.speech().unwrap();
    assert_eq!(speech.len(), 6);
    server.shared.requests.lock().unwrap().clear();
    let mut said = Vec::new();
    let mut say = |line: &str| said.push(line.to_owned());
    let folder = Work::new(TempDir::new().unwrap()).unwrap();
    let audio = folder.path().to_owned();
    let app = &server.install.app;
    let report = narrate(&server.install, &site, &speech, app, &folder, pending(), &mut say).await;
    // A slow computer adds a line each 5 seconds.
    said.retain(|line| !line.starts_with("narrated "));
    assert_eq!(said, ["$ aula narrate", "aula narrate: 6 sentences"]);
    report.result.unwrap();
    for one in &speech {
        assert!(fs::metadata(audio.join(&one.hash)).unwrap().len() > 1000);
    }
    let mut requests = server.shared.requests.lock().unwrap().clone();
    requests.sort();
    let sentences = ["A square.", "The first video.", "Vello draws a square."];
    let expected = sentences.map(|text| format!("POST /speech?voice=phonon%2Fzoey {text}"));
    assert_eq!(requests, expected);

    // The final sounds and the scenes of a title card and a chapter by each of the two voices, the times of each voice,
    // the texts of the slides of the chapter, and the thumbnail.
    server.shared.requests.lock().unwrap().clear();
    let mut said = Vec::new();
    let mut say = |line: &str| said.push(line.to_owned());
    let stored = move |name: &str| fs::File::open(audio.join(name));
    let mixed = mix(&server.install, &site, stored, &mut say).await;
    assert_eq!((said.len(), &*said[0]), (9, "$ aula mix"));
    assert_eq!(said[7..], ["saved 4/4 chapters", "aula mix: 12 files"]);
    let step = mixed.steps[0].step;
    let mixed = mixed.result.unwrap();
    let video = &mixed.videos["one"];
    assert_eq!((step, video.files.len()), (Step::AulaMix, 12));
    assert!(video.files.iter().all(|name| mixed.folder.join(name).is_file()));
    assert_eq!(video.starts.keys().collect::<Vec<_>>(), ["aula/george", "phonon/zoey"]);
    // The one chapter has one paragraph, after its heading.
    for starts in video.starts.values() {
        let [chapter] = *starts.chapters else { panic!("{starts:?}") };
        let [paragraph] = *starts.paragraphs[0] else { panic!("{starts:?}") };
        assert!(0.0 < chapter && chapter < paragraph && paragraph < starts.end, "{starts:?}");
    }
    let requests = server.shared.requests.lock().unwrap().clone();
    assert!(!requests.iter().any(|request| request.contains("/speech")), "{requests:?}");

    // A new cache number of a voice gives new names to the speech of that voice only.
    *site.metadata.cache_numbers.get_mut("phonon/zoey").unwrap() += 1;
    let next = site.speech().unwrap();
    let new: Vec<_> =
        next.iter().filter(|one| !speech.iter().any(|old| old.hash == one.hash)).collect();
    assert_eq!(new.len(), 3);
    assert!(new.iter().all(|one| one.key.voice == "phonon/zoey"));
}

/// The program puts a link in the place of a folder that it made. What the link points to is correct, so only the link can
/// be the reason.
#[tokio::test(flavor = "multi_thread")]
async fn a_folder_of_the_build_that_is_a_link_is_refused() {
    for folder in ["dist", "aula-thumbnails", "aula-mix"] {
        let server = Server::start().await;
        let kept = server.install.programs.join(format!("aula-{}", version()));
        fs::create_dir(&kept).unwrap();
        let script = server.at("script");
        let program = support::aula();
        let text = format!(
            "#!/bin/sh
{} \"$@\" || exit
if [ -d {folder} ]; then mv {folder} moved && ln -s moved {folder}; fi
",
            program.display()
        );
        fs::write(&script, text).unwrap();
        fs::set_permissions(&script, fs::Permissions::from_mode(0o755)).unwrap();
        // This process never has the program open to write: a test that starts a process then would make it busy.
        let copied = Command::new("cp").args([&script, &kept.join("aula")]).status();
        assert!(copied.unwrap().success());

        let built = server.build(&server.commit(|_| ()), "work").await.result;
        let failure = if folder == "aula-mix" {
            let site = built.unwrap();
            let (install, app) = (&server.install, &server.install.app);
            let audio = Work::new(TempDir::new().unwrap()).unwrap();
            let speech = site.speech().unwrap();
            let say = &mut |_: &str| ();
            let said = narrate(install, &site, &speech, app, &audio, pending(), say).await;
            said.result.unwrap();
            let from = audio.path().to_owned();
            let stored = move |name: &str| fs::File::open(from.join(name));
            mix(install, &site, stored, say).await.result.unwrap_err()
        } else {
            built.unwrap_err()
        };
        let expected = format!("the files of the build are refused: {folder} is not a folder");
        assert_eq!(failure, Failure::failed(expected));
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_package_that_is_not_as_npm_has_it_is_refused() {
    let good = tarball(&[("package/index.js", b"")]);
    let outside = tarball(&[("package/../../../outside", b"")]);
    let changes: [(&[u8], _, &str); 4] = [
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
        (&good, json!({ "link": true }), "node_modules/a is a folder of the repository"),
        (
            &outside,
            json!({}),
            "package/../../../outside of the tarball leaves the folder of the package",
        ),
    ];
    for (archive, change, expected) in changes {
        let mut server = Server::start().await;
        server.lock("a", archive, |entry| {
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
        "the repository has no package-lock.json: run `npm install` and commit package-lock.json"
    );

    // A wrong aula.json has its place and its fix.
    let mut server = Server::start().await;
    let config = server.files["aula.json"].clone();
    server.files.insert("aula.json".into(), config.replace(r#""en""#, "\n\"fr\""));
    let failure = server.build(&server.commit(|_| ()), "work").await.result.unwrap_err();
    let [Finding { message, fix, rule, file, line, .. }] = &*failure.errors else {
        panic!("{failure:?}")
    };
    assert_eq!(message, "language: unknown variant `fr`, expected one of `en`, `pt-BR`, `es`");
    assert_eq!((rule.as_deref(), file.as_deref()), (Some("bad-aula-json"), Some("aula.json")));
    assert_eq!((fix.is_some(), *line), (true, Some(2)));

    // Another language fails before the packages are looked at.
    let mut server = Server::start().await;
    server.files.insert("package.json".into(), r#"{ "dependencies": { "b": "2" } }"#.into());
    let config = server.files["aula.json"].replace(r#""language":"en""#, r#""language":"pt-BR""#);
    server.files.insert("aula.json".into(), config);
    assert_eq!(
        server.errors().await,
        r#"the repository is in pt-BR: this install builds repositories in en. Set "language": "en" in aula.json"#
    );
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
        if let Event::Line("$ aula build") = event {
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
        ("a package", "import \"a-package\";".to_owned(), "cannot find the package \"a-package\""),
        ("a process", "import \"node:child_process\";".to_owned(), "node:child_process"),
        (
            "a connection",
            format!("await Object(globalThis).fetch({elsewhere:?});"),
            "fetch is not a function",
        ),
    ] {
        let mut server = Server::start().await;
        server.keep_program();
        server.files.insert("index.ts".into(), video(&code));
        // The file is next to the folder of the repository, and a link in the folder points to it.
        let commit =
            server.commit(|folder| symlink("../secret.ts", folder.join("link.ts")).unwrap());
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
    assert!(errors.starts_with("aula.json: "), "{errors}");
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
    let index = r#"import { AulaPlaylist, AulaVideo, say } from "@beff/aula";
const thumbnail = () => import("./thumbnail.ts");
const silent = AulaVideo({ id: "silent", linkId: "c2lsZW50LXNpbGVudC1zaQ", title: say`One`, music: false, thumbnail, chapters: [() => import("./chapter.ts")] });
const drawn = AulaVideo({ id: "drawn", linkId: "ZHJhd24tZHJhd24tZHJhdw", title: say`Two`, music: false, thumbnail, chapters: [() => import("./scene.ts")] });
export default AulaPlaylist({ id: "all", title: "All", videos: [silent, drawn] });
"#;
    server.files.insert("index.ts".into(), index.into());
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

    // The check of the types is before that of the videos: it knows the file, and not the video.
    let mut server = Server::start().await;
    server.keep_program();
    server.files.insert("chapter.ts".into(), good.replace("m.Square()", "m.Sqare()"));
    let failure = server.build(&server.commit(|_| ()), "work").await.result.unwrap_err();
    let message = "Property 'Sqare' does not exist on type 'typeof import(\"@beff/aula\")'. Did you mean 'Square'?";
    let expected = Finding {
        rule: Some("TS2551".into()),
        file: Some("chapter.ts".into()),
        line: Some(10),
        ..Finding::text(message)
    };
    // The log has the lines of the program, so the server does not add the error to it.
    assert_eq!(failure, Failure { printed: true, ..Failure::check(vec![expected]) });
}

#[tokio::test(flavor = "multi_thread")]
async fn a_build_over_its_memory_ends() {
    let mut server = Server::start().await;
    server.keep_program();
    // It takes 4.5 GB and stays there: without an end, it could fill the computer before the next look.
    let code = "const all = [];
while (all.length < 45) all.push(new Uint8Array(new SharedArrayBuffer(1e8)).fill(1));
for (;;);";
    server.files.insert("index.ts".into(), video(code));
    let start = Instant::now();
    let errors = server.build(&server.commit(|_| ()), "work").await.result.unwrap_err();
    let expected = Failure::failed("error: the run used more than its 4096 MB of memory");
    assert_eq!(errors, Failure { printed: true, ..expected });
    // aula looks after 5 s and after 10 s.
    assert!(start.elapsed() < Duration::from_secs(15));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_line_comes_while_the_code_runs() {
    let mut server = Server::start().await;
    server.keep_program();
    // The first line waits for the check of the types. The code works longer than the check, and then prints again. The
    // bundler removes a loop with no effect, so this one counts.
    let code = "console.log(\"before\"); let count = 0; const end = Date.now() + 3000;
while (Date.now() < end) count++;
console.log(count); console.log(\"after\");";
    server.files.insert("index.ts".into(), video(code));
    let (says, mut lines) = tokio::sync::mpsc::unbounded_channel();
    let commit = server.commit(|_| ());
    let built = server.build_with(&commit, "work", |event| {
        if let Event::Line(line @ ("before" | "after")) = event {
            says.send((line.to_owned(), Instant::now())).unwrap();
        }
    });
    let two = async { [lines.recv().await.unwrap(), lines.recv().await.unwrap()] };
    // The build runs the code more than one time: the test ends after the first one.
    let [(first, before), (second, after)] = tokio::select! {
        two = timeout(BUILT, two) => two.expect("the two lines"),
        built = built => panic!("the build ended first: {:?}", built.result),
    };
    assert_eq!([first, second], ["before", "after"]);
    // The two lines come together when a line waits for the end of the code.
    assert!(after - before > Duration::from_millis(500));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_program_that_prints_much_goes_on() {
    let mut server = Server::start().await;
    server.keep_program();
    // 100 MB on one line, then many lines, on the two outputs.
    let code = "const big = \"a\".repeat(1e6);
for (const say of [console.log, console.error]) {
  for (let i = 0; i < 50; i++) say(big);
  for (let i = 0; i < 20000; i++) say(String(i));
}";
    server.files.insert("index.ts".into(), video(code));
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
