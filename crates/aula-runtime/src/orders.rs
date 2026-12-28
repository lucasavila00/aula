//! The order in which the work of a build starts changes none of its files and texts: a project of two videos and two voices,
//! built in some other orders, with the JavaScript of the release (`pnpm build:bare`).

use std::cell::RefCell;
use std::collections::BTreeMap;
use std::io::{self, BufRead, BufReader, Read, Write};
use std::net::TcpListener;
use std::os::unix::fs::symlink;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::rc::Rc;
use std::sync::Arc;
use std::time::Duration;
use std::{env, fs, thread};

use aula_command::{Line, read};
use aula_media::float_wav;

use crate::times::Times;
use crate::{
    Disk, Env, Files, Host, Kept, MayFetch, Module, Program, RunStop, asset_cache, compile,
};

/// The number of start orders. Each is a whole build, and most of its time is the start of the isolates with the engine.
const ORDERS: u64 = 5;

const VOICES: &str = r#"{"voices":[{"id":"acme/maeve","name":"Maeve","gender":"female","locale":"en-US","description":"A clear voice.","version":"1"}]}"#;

/// Starts a speech server with the voice `acme/maeve`, which says each sentence as a tone: its URL.
fn speech_server() -> String {
    let listener = TcpListener::bind("127.0.0.1:0").expect("a free port");
    let url = format!("http://{}", listener.local_addr().expect("an address"));
    thread::spawn(move || {
        for client in listener.incoming().map_while(Result::ok) {
            thread::spawn(move || {
                let mut request = BufReader::new(&client);
                let mut head = Vec::new();
                for line in request.by_ref().lines().map_while(Result::ok) {
                    if line.is_empty() {
                        break;
                    }
                    head.push(line.to_lowercase());
                }
                let length = head.iter().find_map(|line| line.strip_prefix("content-length: "));
                let mut asked = vec![0; length.map_or(0, |length| length.parse().unwrap())];
                request.read_exact(&mut asked).unwrap();
                let body = if head[0].contains("/voices") {
                    VOICES.as_bytes().to_vec()
                } else {
                    let tone = |at: usize| (at as f32 / 17.0).sin() / 4.0;
                    let samples: Vec<_> = (0..asked.len() * 600).map(tone).collect();
                    float_wav(&samples, 24_000)
                };
                let length = body.len();
                let head = format!(
                    "HTTP/1.1 200 OK\r\nConnection: close\r\nContent-Length: {length}\r\n\r\n"
                );
                let _ = (&client).write_all(&[head.as_bytes(), &body].concat());
            });
        }
    });
    url
}

/// The host of a build: its output is in memory.
struct InMemory {
    env: Env,
    stdout: Rc<RefCell<String>>,
    stderr: Rc<RefCell<String>>,
}

impl Host for InMemory {
    fn env(&self) -> Env {
        self.env.clone()
    }
    fn stdout(&mut self, text: &str) -> io::Result<()> {
        self.stdout.borrow_mut().push_str(text);
        Ok(())
    }
    fn stderr(&mut self, text: &str) -> io::Result<()> {
        self.stderr.borrow_mut().push_str(text);
        Ok(())
    }
    fn stdin(&mut self) -> io::Result<String> {
        Ok(String::new())
    }
    fn files(&self) -> Arc<dyn Files> {
        Arc::new(Disk { umask: 0o022 })
    }
    fn may_fetch(&self) -> MayFetch {
        Arc::new(|_| Ok(()))
    }
    fn ffmpeg(&self) -> io::Result<Command> {
        Ok(Command::new("ffmpeg"))
    }
    fn tsc(&self) -> io::Result<PathBuf> {
        // The types of the project are not of this test.
        Ok(root().join("crates/aula-runtime/tests/support/no-errors-tsc.sh"))
    }
}

fn root() -> PathBuf {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    root.canonicalize().expect("the checkout is there")
}

/// Writes a project with the videos `one` and `two` into `folder`. Each has a title card and a chapter of one word, which
/// writes a line each time that it runs.
fn project(folder: &Path) {
    let write = |file: &str, text: &str| fs::write(folder.join(file), text).expect("a file");
    fs::create_dir(folder).expect("a new folder");
    write("aula.json", r#"{"entry":"./index.ts","theme":"./theme.ts","language":"en"}"#);
    write(
        "theme.ts",
        r#"export default { narration: { narrator: "aula/george", prebuiltVoices: ["aula/george", "acme/maeve"] } };"#,
    );
    write(
        "index.ts",
        r#"import { AulaPlaylist } from "@beff/aula";
import one from "./one/index.ts";
import two from "./two/index.ts";
export default AulaPlaylist({ id: "short", title: "Short", description: "Two videos.", videos: [one, two] });
"#,
    );
    for (video, link) in [("one", "VRLNl_1BQwfWA2516QWFvA"), ("two", "kyGtpO6lsyjSNT2OEqUSMQ")] {
        fs::create_dir(folder.join(video)).expect("a new folder");
        let index = r#"import { AulaVideo, say } from "@beff/aula";
export default AulaVideo({ id: "VIDEO", linkId: "LINK", music: false, title: say`VIDEO`, storyboard: `A test.`,
  thumbnail: () => import("./thumbnail.ts"), chapters: [() => import("./chapter.ts")] });
"#;
        write(&format!("{video}/index.ts"), &index.replace("VIDEO", video).replace("LINK", link));
        write(
            &format!("{video}/thumbnail.ts"),
            r#"import { AulaThumbnail, m } from "@beff/aula";
export default AulaThumbnail(() => m.Dot(m.ORIGIN, { radius: 1 }));
"#,
        );
        let chapter = r#"import { m, AulaChapter, say, show, paragraph } from "@beff/aula";
export default AulaChapter({ id: "a-dot", heading: say`Dot`, metaphor: "a dot", ambientMotion: "off",
  timeline: () => (console.log("VIDEO"), [paragraph(), say`VIDEO.`,
    show`a dot fades in``25%`((s) => { s.play(m.FadeIn(m.Dot(m.ORIGIN, { radius: 0.3 }))); })]) });
"#;
        write(&format!("{video}/chapter.ts"), &chapter.replace("VIDEO", video));
    }
}

/// The bytes of each file in `folder`, by its path.
fn files_in(folder: &Path) -> BTreeMap<PathBuf, Vec<u8>> {
    let mut all = BTreeMap::new();
    for entry in fs::read_dir(folder).expect("a folder") {
        let path = entry.expect("an entry").path();
        if path.is_dir() {
            all.extend(files_in(&path));
        } else {
            all.insert(path.clone(), fs::read(&path).expect("a file"));
        }
    }
    all
}

#[test]
fn each_start_order_gives_the_same_files_and_texts() {
    let temp = tempfile::tempdir().expect("a folder");
    let temp = temp.path().canonicalize().expect("the folder is there");
    let (cwd, out, cache) = (temp.join("project"), temp.join("out"), temp.join("cache"));
    project(&cwd);
    // The models of this computer, and no speech.
    fs::create_dir(&cache).expect("a new folder");
    let own = asset_cache(&env::var("HOME").expect("a home folder"), &env::vars().collect());
    for entry in fs::read_dir(own).expect("the asset cache").map_while(Result::ok) {
        if !entry.file_name().to_string_lossy().starts_with("aula-") {
            symlink(entry.path(), cache.join(entry.file_name())).expect("a new link");
        }
    }

    let entry = root().join("crates/aula-cli/dist/dist/src/run.js");
    let text = fs::read_to_string(&entry).expect("pnpm build:bare made it");
    let entry = entry.to_string_lossy();
    let code = Some(compile(&text).expect("it has no syntax error").into());
    let modules = BTreeMap::from([(entry.to_string(), Module { text: text.into(), code })]);
    // With one place, the number of an order gives the same order in each run of the test.
    let kept = Arc::new(Kept::new(1, 16 << 30));
    let url = speech_server();
    let command = |args: &[&str]| {
        let args = [args, &["--speech-server", &url]].concat();
        let Ok(Line::Run(command)) = read(&args.into_iter().map(str::to_owned).collect::<Vec<_>>())
        else {
            panic!("a command")
        };
        command
    };
    let build = command(&["build-cloud", &out.to_string_lossy(), "--language", "en"]);
    let mp4 = out.join("one.mp4");
    let export = command(&["export", &mp4.to_string_lossy(), "--video", "one", "--fps", "30"]);

    let run = |command: &aula_command::Command, seed| {
        // Each build predicts the times again.
        *kept.times.lock().expect("no panic") = Times::default();
        kept.queue.shuffle(seed);
        let (stdout, stderr) = <(Rc<RefCell<String>>, Rc<RefCell<String>>)>::default();
        let host = InMemory {
            env: Env {
                cwd: cwd.to_string_lossy().into_owned(),
                home: temp.to_string_lossy().into_owned(),
                temp: temp.to_string_lossy().into_owned(),
                variables: [("AULA_CACHE".to_owned(), cache.to_string_lossy().into_owned())].into(),
                ..Env::default()
            },
            stdout: Rc::clone(&stdout),
            stderr: Rc::clone(&stderr),
        };
        let program = Program {
            modules: &modules,
            entry: &entry,
            version: "1.0.0",
            memory: 16 << 30,
            step: Duration::from_secs(60),
            speech_requests_at_once: 8.try_into().expect("not 0"),
            kept: Arc::clone(&kept),
            stop: RunStop::default(),
        };
        let ran = program.run(command, host);
        assert_eq!(ran, Ok(0), "{}{}", stdout.take(), stderr.take());
        let files = files_in(&out);
        fs::remove_dir_all(&out).expect("the files of the build");
        // The other lines are the progress, which also says that a slow computer still works. `build.json` has the rest.
        let printed = |line: &&str| ["one", "two"].contains(line);
        let text: Vec<_> = stdout.take().lines().filter(printed).map(str::to_owned).collect();
        (text, files)
    };
    // The order of the commands. This build also saves the speech for the next ones.
    let (text, files) = run(&build, 0);
    assert_eq!(
        text.len(),
        10,
        "each chapter runs 3 times for the check and one time for each voice"
    );
    assert!(files.len() > 10, "{:?}", files.keys());
    for seed in 1..=ORDERS {
        let (other_text, other_files) = run(&build, seed);
        assert_eq!(other_text, text, "the order {seed}");
        assert!(files.keys().eq(other_files.keys()), "the order {seed}");
        let changed = files.iter().find(|(name, bytes)| other_files[*name] != **bytes);
        assert!(changed.is_none(), "the order {seed}: {:?}", changed.map(|(name, _)| name));
    }
    let (_, file) = run(&export, 0);
    assert!(file[&mp4].len() > 1000);
    for seed in 1..=2 {
        assert!(run(&export, seed).1 == file, "the MP4 file of the order {seed}");
    }
}
