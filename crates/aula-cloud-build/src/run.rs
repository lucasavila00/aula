//! Runs the aula program on a server, and reads what it wrote.

use std::collections::BTreeMap;
use std::ffi::OsString;
use std::fmt::Display;
use std::fs::{self, File};
use std::future::pending;
use std::io;
use std::os::unix::process::ExitStatusExt as _;
use std::path::{Path, PathBuf};

use aula_contract::{MIX_FILE, MissingSpeech, PLAYER_LIST, PlayerList, SiteMix};
use tokio::io::AsyncReadExt as _;
use tokio::process::{ChildStderr, ChildStdout, Command};
use url::Url;

use crate::group::Group;
use crate::metadata::Read;
use crate::source::text;
use crate::{Failure, Install, Mixed, Say, Site, Step, Work};

/// The folder of the project in the work folder.
pub const PROJECT: &str = "project";
/// The folder of the site in the project.
pub const SITE: &str = "dist";
/// The metadata file in the project.
const METADATA: &str = "aula-build.json";
/// The folder of the thumbnails in the project.
const THUMBNAILS: &str = "aula-thumbnails";
/// The folder of `aula mix` in the project, with the speech and what the command makes of it.
const MIX: &str = "aula-mix";
/// The options of a command that runs the code of the videos. aula itself then limits its files, its addresses, its memory
/// and its time.
const SANDBOX: [&str; 2] = ["--isolation", "sandbox"];
/// The most bytes of stderr that a failure has: the end of it.
const ERRORS: usize = 20_000;
/// The most bytes of a line of the program.
const LINE: usize = 4000;

/// Runs `aula build` in `project`: its metadata.
pub async fn build(
    install: &Install,
    program: &Path,
    work: &Work,
    project: &Path,
    say: Say<'_>,
) -> Result<Read, Failure> {
    let (temp, cache) = (work.path().join("temp"), cache(work));
    let new = [temp.clone(), cache.clone()];
    let from = project.to_owned();
    let ready = work.blocking(move || {
        // The commit can have the files that the build makes, or links in their places.
        for made in [SITE, METADATA, THUMBNAILS] {
            clear(&from.join(made))?;
        }
        Ok(new.iter().try_for_each(fs::create_dir)?)
    });
    ready.await?;
    let thumbnails = project.join(THUMBNAILS);
    let args = ["build", SITE, "--for-server", METADATA, "--thumbnails", THUMBNAILS];
    let args = args.into_iter().chain(SANDBOX).map(OsString::from).chain(cloud(install));
    let name = Step::AulaBuild.name();
    let run = Run { name, program, folder: project, temp: &temp, cache: &cache };
    run.aula(&[work], args, pending(), say).await?;
    let from = project.to_owned();
    let metadata = work.blocking(move || {
        let text = text(&from, METADATA).map_err(Read::none)?;
        let metadata = Read::parse(&text.ok_or_else(|| Read::none("it is not there"))?)?;
        metadata.check_thumbnails(&thumbnails)?;
        Ok(metadata)
    });
    metadata.await
}

/// Runs `aula narrate` for `missing`: it writes the audio in `folder`. When `stop` ends, the program starts no other
/// sentence.
pub async fn narrate(
    install: &Install,
    Site { program, work, .. }: &Site,
    missing: &[MissingSpeech],
    speech: &Url,
    folder: &Work,
    stop: impl Future<Output = ()>,
    say: Say<'_>,
) -> Result<(), Failure> {
    let cache = cache(work);
    // The program names its files by paths with no link.
    let out = folder.path().to_owned();
    let list = out.join("missing.json");
    let to = list.clone();
    let text = serde_json::to_vec(missing).map_err(io::Error::from)?;
    let ready = folder.blocking(move || Ok(fs::write(to, text)?));
    ready.await?;
    let args = [
        "narrate".as_ref(),
        list.as_os_str(),
        out.as_os_str(),
        "--narrator-url".as_ref(),
        speech.as_str().as_ref(),
    ];
    let args = args.map(OsString::from).into_iter().chain(cloud(install));
    let name = "aula narrate";
    let run = Run { name, program, folder: &out, temp: &out, cache: &cache };
    run.aula(&[work, folder], args, stop, say).await?;
    let names: Vec<_> = missing.iter().map(|one| one.hash.clone()).collect();
    let made = folder.blocking(move || {
        for hash in names {
            if !fs::metadata(out.join(&hash)).is_ok_and(|file| file.len() > 0) {
                return Err(Failure::failed(format!("missing speech {hash}")));
            }
        }
        Ok(())
    });
    made.await
}

/// Runs `aula player`: it writes the player of the program of the site in the empty folder `folder`. It gives the list of the
/// files.
pub async fn player(
    Site { program, work, .. }: &Site,
    folder: &Work,
    say: Say<'_>,
) -> Result<PlayerList, Failure> {
    let (temp, cache) = (work.path().join("temp"), cache(work));
    let out = folder.path().to_owned();
    let run = Run { name: "aula player", program, folder: &temp, temp: &temp, cache: &cache };
    let args = ["player".into(), out.clone().into_os_string()];
    run.aula(&[work, folder], args, pending(), say).await?;
    folder
        .blocking(move || {
            let wrong = |error: &dyn Display| Failure::failed(format!("{PLAYER_LIST}: {error}"));
            let list = fs::read(out.join(PLAYER_LIST)).map_err(|error| wrong(&error))?;
            serde_json::from_slice(&list).map_err(|error| wrong(&error))
        })
        .await
}

/// Runs `aula mix` for `site`, with the speech that `speech` gives by its name.
pub async fn mix(
    install: &Install,
    site: &Site,
    speech: impl Fn(&str) -> io::Result<File> + Send + 'static,
    say: Say<'_>,
) -> Result<Mixed, Failure> {
    let Site { program, work, .. } = site;
    let cache = cache(work);
    let names = site.speech()?;
    let project = work.path().join(PROJECT);
    let (speech_folder, out_folder) = (format!("{MIX}/speech"), format!("{MIX}/out"));
    let (new, copies) = (project.join(MIX), project.join(&speech_folder));
    let out = project.join(&out_folder);
    let ready = work.blocking(move || {
        // The commit can have it.
        clear(&new)?;
        fs::create_dir_all(&copies)?;
        for MissingSpeech { hash, .. } in names {
            io::copy(&mut speech(&hash)?, &mut File::create(copies.join(hash))?)?;
        }
        Ok(())
    });
    ready.await?;
    let args = ["mix", &speech_folder, &out_folder];
    let args = args.into_iter().chain(SANDBOX).map(OsString::from).chain(cloud(install));
    let name = Step::AulaMix.name();
    let temp = work.path().join("temp");
    let run = Run { name, program, folder: &project, temp: &temp, cache: &cache };
    run.aula(&[work], args, pending(), say).await?;
    let voices = site.metadata.videos.iter();
    let voices = voices.map(|video| (video.id.clone(), video.prebuilt_voices.clone())).collect();
    work.blocking(move || mixed(out, voices).map_err(Failure::failed)).await
}

/// What `aula mix` wrote in `folder` for the videos `voices`, each with the ids of its prebuilt voices.
fn mixed(folder: PathBuf, voices: BTreeMap<String, Vec<String>>) -> Result<Mixed, String> {
    let wrong = |error: &dyn Display| format!("{MIX_FILE} is wrong: {error}");
    let json = text(&folder, MIX_FILE).map_err(|error| wrong(&error))?;
    let json = json.ok_or_else(|| wrong(&"it is not there"))?;
    let mut made: SiteMix = serde_json::from_str(&json).map_err(|error| wrong(&error))?;
    let mut videos = BTreeMap::new();
    for (video, voices) in voices {
        let mut mix =
            made.videos.remove(&video).ok_or_else(|| format!("{MIX_FILE} has no {video}"))?;
        mix.starts.retain(|voice, _| voices.contains(voice));
        if let Some(voice) = voices.iter().find(|voice| !mix.starts.contains_key(*voice)) {
            return Err(format!("{MIX_FILE} has no starts of {video} by {voice}"));
        }
        videos.insert(video, mix);
    }
    Ok(Mixed { folder, videos })
}

/// The option with the server of the hosted files: the web app.
fn cloud(install: &Install) -> [OsString; 2] {
    ["--cloud".into(), install.app.origin().ascii_serialization().into()]
}

/// The asset cache of a build.
fn cache(work: &Work) -> PathBuf {
    work.path().join("cache")
}

/// Removes the file, the link or the folder `path`, if it is there.
fn clear(path: &Path) -> io::Result<()> {
    if path.symlink_metadata().is_ok() { remove(path) } else { Ok(()) }
}

/// Removes the file, the link or the folder `path`.
fn remove(path: &Path) -> io::Result<()> {
    if path.symlink_metadata()?.is_dir() { fs::remove_dir_all(path) } else { fs::remove_file(path) }
}

/// A run of the program.
struct Run<'a> {
    /// The command, as a failure names it.
    name: &'static str,
    program: &'a Path,
    /// The current folder.
    folder: &'a Path,
    temp: &'a Path,
    cache: &'a Path,
}

impl Run<'_> {
    /// Runs `aula <args>`, which works in `works`. When `stop` ends, the program gets
    /// `SIGTERM`. `say` gets each line that it prints. The failure has the end of its stderr.
    async fn aula(
        &self,
        works: &[&Work],
        args: impl IntoIterator<Item = OsString>,
        stop: impl Future<Output = ()>,
        say: Say<'_>,
    ) -> Result<(), Failure> {
        let failed = |error: &dyn Display| Failure::failed(error.to_string());
        // Its arguments have the folders and the addresses of the server.
        say(&format!("$ {}", self.name));
        let mut command = Command::new(self.program);
        command
            .args(args)
            .current_dir(self.folder)
            .env_clear()
            .env("HOME", self.temp)
            .env("TMPDIR", self.temp)
            .env("AULA_CACHE", self.cache);
        let group = Group::start(&mut command, works).await.map_err(|error| failed(&error))?;
        let (status, errors) = group.end(stop, say).await.map_err(|error| failed(&error))?;
        if status.success() {
            return Ok(());
        }
        if errors.is_empty() || status.signal().is_some() {
            return Err(failed(&format!("{errors}\nthe program ended with {status}").trim_start()));
        }
        Err(Failure { printed: true, ..failed(&errors) })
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
