//! Runs the aula program on a server, and reads what it wrote.

use std::env;
use std::ffi::OsString;
use std::fmt::Display;
use std::fs;
use std::io;
use std::os::unix::process::ExitStatusExt as _;
use std::path::{Path, PathBuf};

use aula_contract::{BUILD_JSON, PLAYER_LIST, PlayerList};
use rustix::process::Signal;
use serde_json::json;
use tokio::io::AsyncReadExt as _;
use tokio::process::{ChildStderr, ChildStdout, Command};
use url::Url;

use crate::group::Group;
use crate::result::Read;
use crate::{BuildFailure, ExportOptions, Install, Say, Site, Work};

/// The folder of the project in the work folder.
pub const PROJECT: &str = "project";
/// The folder that `aula build-cloud` writes, in the work folder. The code of the project does not reach it.
const OUT: &str = "out";
/// The folder of the temporary files of the program, in the work folder.
const TEMP: &str = "temp";
/// The file that `aula export-cloud` writes, in the work folder.
const FILM: &str = "video.mp4";
/// The most bytes of stderr that a failure has: the end of it.
const ERRORS: usize = 20_000;
/// The most bytes of a line of the program.
const LINE: usize = 4000;

/// Runs `aula build-cloud` in `project`: the folder that it wrote, and its result.
pub async fn build(
    install: &Install,
    program: &Path,
    work: &Work,
    project: &Path,
    speech: Option<&Url>,
    say: Say<'_>,
) -> Result<(PathBuf, Read), BuildFailure> {
    let (out, temp) = (work.path().join(OUT), work.path().join(TEMP));
    // The home folder of the program is `temp`: this is its settings file.
    let config = temp.join(".config/aula");
    let at_once = install.speech_requests_at_once;
    let settings = format!(r#"{{ "limits": {{ "speechRequestsAtOnce": {at_once} }} }}"#);
    let written = move || {
        fs::create_dir_all(&config)?;
        Ok(fs::write(config.join("config.jsonc"), settings)?)
    };
    work.blocking(written).await?;
    let app = install.app.origin().ascii_serialization();
    let speech = speech.into_iter().flat_map(|url| ["--speech-server".into(), url.as_str().into()]);
    let args = [
        "build-cloud".into(),
        out.clone().into_os_string(),
        "--language".into(),
        install.language.tag().into(),
        "--cloud".into(),
        app.into(),
    ];
    let args = args.into_iter().chain(speech);
    let run = Run { name: "aula build-cloud", program, folder: project, temp: &temp, install };
    run.aula(&[work], args, say).await?;
    let file = out.join(BUILD_JSON);
    let read = work.blocking(move || Read::parse(&fs::read(file).map_err(Read::none)?)).await?;
    Ok((out, read))
}

/// Runs `aula player`: it writes the player of the program of the site in the empty folder `folder`. It gives the list of the
/// files.
pub async fn player(
    install: &Install,
    Site { program, work, .. }: &Site,
    folder: &Work,
    say: Say<'_>,
) -> Result<PlayerList, BuildFailure> {
    let temp = work.path().join(TEMP);
    let out = folder.path().to_owned();
    let run = Run { name: "aula player", program, folder: &temp, temp: &temp, install };
    let args = ["player".into(), out.clone().into_os_string()];
    run.aula(&[work, folder], args, say).await?;
    folder
        .blocking(move || {
            let wrong =
                |error: &dyn Display| BuildFailure::failed(format!("{PLAYER_LIST}: {error}"));
            let list = fs::read(out.join(PLAYER_LIST)).map_err(|error| wrong(&error))?;
            serde_json::from_slice(&list).map_err(|error| wrong(&error))
        })
        .await
}

/// Runs `aula export-cloud` on the saved files in `folder`: the MP4 file that it wrote.
pub async fn export(
    program: &Path,
    install: &Install,
    work: &Work,
    folder: &Path,
    options: &ExportOptions<'_>,
    say: Say<'_>,
) -> Result<PathBuf, BuildFailure> {
    let (file, temp) = (work.path().join(FILM), work.path().join(TEMP));
    let made = temp.clone();
    work.blocking(move || Ok(fs::create_dir(made)?)).await?;
    let (height, fps) = (options.height.to_string(), options.fps.to_string());
    let args = ["export-cloud".into(), folder.into(), file.clone().into_os_string()];
    let options = [
        ["--narrator", options.narrator],
        ["--resolution", &height],
        ["--fps", &fps],
        ["--captions", options.captions],
    ];
    let options = options.as_flattened().iter().map(OsString::from);
    let run = Run { name: "aula export-cloud", program, folder: &temp, temp: &temp, install };
    run.aula(&[work], args.into_iter().chain(options), say).await?;
    Ok(file)
}

/// A run of the program.
struct Run<'a> {
    /// The command, as a failure names it.
    name: &'static str,
    program: &'a Path,
    /// The current folder.
    folder: &'a Path,
    temp: &'a Path,
    install: &'a Install,
}

impl Run<'_> {
    /// Runs `aula <args>`, which works in `works`. `say` gets each line that it prints. The failure has the end of its stderr.
    async fn aula(
        &self,
        works: &[&Work],
        args: impl IntoIterator<Item = OsString>,
        say: Say<'_>,
    ) -> Result<(), BuildFailure> {
        let failed = |error: &dyn Display| BuildFailure::failed(error.to_string());
        // The home folder of the program is `temp`: this is its settings file.
        let folder = self.temp.join(".config/aula");
        let Install { max_memory, speech_requests_at_once, .. } = self.install;
        let limits = json!({ "maxMemoryGigabytes": max_memory, "speechRequestsAtOnce": speech_requests_at_once });
        let settings = json!({ "limits": limits }).to_string();
        let written = move || {
            fs::create_dir_all(&folder)?;
            Ok(fs::write(folder.join("config.jsonc"), settings)?)
        };
        works[0].blocking(written).await?;
        // Its arguments have the folders and the addresses of the server.
        say(&format!("$ {}", self.name));
        let mut command = Command::new(self.program);
        command
            .args(args)
            .current_dir(self.folder)
            .env_clear()
            .env("HOME", self.temp)
            .env("TMPDIR", self.temp)
            .env("AULA_CACHE", &self.install.cache)
            // `aula export-cloud` finds ffmpeg there.
            .envs(env::var_os("PATH").map(|path| ("PATH", path)));
        let group = Group::start(&mut command, works).await.map_err(|error| failed(&error))?;
        let (status, errors) = group.end(say).await.map_err(|error| failed(&error))?;
        if status.success() {
            return Ok(());
        }
        // The server itself kills a program only when nobody waits for its end.
        if status.signal() == Some(Signal::KILL.as_raw()) {
            let why = "the system stopped the program. This is almost always because the memory was full.";
            let fix =
                "close other programs, use a lower resolution, or give the container more memory";
            return Err(failed(&format!("{errors}\n{why}\nfix: {fix}").trim_start()));
        }
        if errors.is_empty() || status.signal().is_some() {
            return Err(failed(&format!("{errors}\nthe program ended with {status}").trim_start()));
        }
        Err(BuildFailure { printed: true, ..failed(&errors) })
    }
}

/// Reads the output of a program to its end, and gives each line to `say` when it comes: the end of its stderr.
pub async fn read(
    mut stdout: ChildStdout,
    mut stderr: ChildStderr,
    say: Say<'_>,
) -> io::Result<String> {
    let (mut out, mut err) = (Vec::with_capacity(8192), Vec::with_capacity(8192));
    let (mut out_line, mut err_line) = (Line::default(), Line::default());
    let (mut out_open, mut err_open) = (true, true);
    let mut end = End::default();
    while out_open || err_open {
        tokio::select! {
            // What the program printed before its error is before it.
            biased;
            bytes = stdout.read_buf(&mut out), if out_open => {
                out_open = bytes? > 0;
                out_line.add(&out, say);
                out.clear();
            }
            bytes = stderr.read_buf(&mut err), if err_open => {
                err_open = bytes? > 0;
                err_line.add(&err, say);
                end.add(&err);
                err.clear();
            }
        }
    }
    out_line.end(say);
    err_line.end(say);
    Ok(end.text())
}

/// A line of the program that is not complete: its first `LINE` bytes.
#[derive(Default)]
struct Line {
    bytes: Vec<u8>,
    cut: bool,
}

impl Line {
    /// Adds `bytes`, and gives each line that they complete to `say`.
    fn add(&mut self, bytes: &[u8], say: Say<'_>) {
        for part in bytes.split_inclusive(|byte| *byte == b'\n') {
            let text = part.strip_suffix(b"\n").unwrap_or(part);
            let kept = text.len().min(LINE - self.bytes.len());
            self.bytes.extend_from_slice(&text[..kept]);
            self.cut |= kept < text.len();
            if text.len() < part.len() {
                self.give(say);
            }
        }
    }

    /// Gives the last line, which can have no newline.
    fn end(mut self, say: Say<'_>) {
        if !self.bytes.is_empty() {
            self.give(say);
        }
    }

    fn give(&mut self, say: Say<'_>) {
        let text = String::from_utf8_lossy(&self.bytes);
        say(&format!("{text}{}", if self.cut { "…" } else { "" }));
        self.bytes.clear();
        self.cut = false;
    }
}

/// The last bytes of an output.
#[derive(Default)]
struct End {
    bytes: Vec<u8>,
    cut: bool,
}

impl End {
    fn add(&mut self, bytes: &[u8]) {
        self.bytes.extend_from_slice(bytes);
        if self.bytes.len() > 2 * ERRORS {
            self.bytes.drain(..self.bytes.len() - ERRORS);
            self.cut = true;
        }
    }

    fn text(&self) -> String {
        let text = String::from_utf8_lossy(&self.bytes);
        format!("{}{}", if self.cut { "…" } else { "" }, text.trim())
    }
}
