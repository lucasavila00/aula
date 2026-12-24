//! Runs the aula program on a server, and reads what it wrote.

use std::collections::{BTreeMap, BTreeSet};
use std::ffi::OsStr;
use std::fs::{self, File};
use std::io;
use std::os::unix::process::ExitStatusExt as _;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;

use aula_contract::{MIX_FILE, MissingSpeech, SiteMix, VideoTimes};
use serde_json::json;
use sha2::{Digest as _, Sha256};
use tokio::io::AsyncReadExt as _;
use tokio::net::unix::pipe;
use tokio::process::Command;
use tokio::time::sleep;
use url::Url;

use crate::metadata::Read;
use crate::source::text;
use crate::{Failure, Install, Mixed, Site, Step};

/// The folder of the repository in the work folder.
pub const REPOSITORY: &str = "repository";
/// The folder of the site in the repository.
pub const SITE: &str = "dist";
/// The metadata file in the repository.
const METADATA: &str = "aula-build.json";
/// The time between two looks at the memory of the process.
const LOOK: Duration = Duration::from_millis(50);
/// The most output that a failure has: the end of it.
const OUTPUT: usize = 20_000;

/// Runs `aula build` in `repository`: its metadata.
pub async fn build(
    install: &Install,
    program: &Path,
    work: &Path,
    repository: &Path,
) -> Result<Read, Failure> {
    // The commit can have the files that the build makes, or links in their places.
    for made in [SITE, METADATA] {
        let made = repository.join(made);
        match made.symlink_metadata() {
            Ok(found) if found.is_dir() => fs::remove_dir_all(made)?,
            Ok(_) => fs::remove_file(made)?,
            Err(_) => {}
        }
    }
    let temp = work.join("temp");
    let cache = cache(work);
    fs::create_dir(&temp)?;
    fs::create_dir(&cache)?;
    let thumbnails = temp.join("thumbnails");
    let args = ["build", SITE, "--json-metadata", METADATA, "--thumbnails"].map(OsStr::new);
    let args = args.into_iter().chain([thumbnails.as_os_str()]);
    let run = Run { program, folder: repository, temp: &temp, cache: &cache, origin: &install.app };
    run.aula(install, args).await.map_err(|error| Failure::of(Step::AulaBuild.name(), error))?;
    let text = text(repository, METADATA).map_err(Read::none)?;
    let metadata = Read::parse(&text.ok_or_else(|| Read::none("it is not there"))?)?;
    metadata.check_thumbnails(&thumbnails)?;
    Ok(metadata)
}

/// Runs `aula narrate` for `missing`: the folder of the audio.
pub async fn narrate(
    install: &Install,
    program: &Path,
    work: &Path,
    missing: &[MissingSpeech],
    speech: &Url,
) -> Result<PathBuf, Failure> {
    let cache = cache(work);
    check_cache(&cache)?;
    // A new folder: the code of the videos wrote no file in it.
    let folder = work.join("narration");
    fs::create_dir(&folder)?;
    let list = folder.join("missing.json");
    fs::write(&list, serde_json::to_vec(missing).map_err(io::Error::from)?)?;
    let out = folder.join("speech");
    let args = [
        "narrate".as_ref(),
        list.as_os_str(),
        out.as_os_str(),
        "--narrator-url".as_ref(),
        speech.as_str().as_ref(),
    ];
    let run = Run { program, folder: &folder, temp: &folder, cache: &cache, origin: speech };
    let failed = |error| Failure::of("aula narrate", error);
    run.aula(install, args).await.map_err(failed)?;
    for MissingSpeech { hash, .. } in missing {
        if !fs::metadata(out.join(hash)).is_ok_and(|file| file.len() > 0) {
            return Err(Failure::failed(format!("missing speech {hash}")));
        }
    }
    Ok(out)
}

/// Runs `aula mix` for `site`, with the speech that `speech` gives by its name. The code of the videos runs, so nothing of
/// what it wrote is taken as it is: each file must have the name of its bytes.
pub async fn mix(
    install: &Install,
    site: &Site,
    speech: impl Fn(&str) -> io::Result<File> + Send + 'static,
) -> Result<Mixed, Failure> {
    let Site { program, work, .. } = site;
    let cache = cache(work);
    let names = site.speech()?;
    // A new folder: the code of the videos wrote no file in it.
    let temp = work.join("mix");
    let (from, out) = (temp.join("speech"), temp.join("out"));
    let (kept, copies) = (cache.clone(), from.clone());
    blocking(move || {
        check_cache(&kept)?;
        fs::create_dir_all(&copies)?;
        for MissingSpeech { hash, .. } in names {
            // A copy: the code can write in the folder.
            io::copy(&mut speech(&hash)?, &mut File::create(copies.join(hash))?)?;
        }
        Ok(())
    })
    .await?;
    let args = ["mix".as_ref(), from.as_os_str(), out.as_os_str()];
    let folder = &work.join(REPOSITORY);
    let run = Run { program, folder, temp: &temp, cache: &cache, origin: &install.app };
    run.aula(install, args).await.map_err(|error| Failure::of(Step::AulaMix.name(), error))?;
    let voices = site.metadata.videos.iter();
    let voices = voices.map(|video| (video.id.clone(), video.prebuilt_voices.clone())).collect();
    blocking(move || {
        only_files(&temp)?;
        mixed(out, voices).map_err(|error| Failure::of(Step::AulaMix.name(), error))
    })
    .await
}

/// Runs `work`, which blocks its thread.
async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, Failure> + Send + 'static,
) -> Result<T, Failure> {
    tokio::task::spawn_blocking(work).await.map_err(Failure::stopped)?
}

/// What `aula mix` wrote in `folder` for the videos `voices`, each with the ids of its prebuilt voices.
fn mixed(folder: PathBuf, voices: BTreeMap<String, Vec<String>>) -> Result<Mixed, String> {
    let read = |name: &str| {
        let wrong = |error: &dyn std::fmt::Display| format!("{name} is wrong: {error}");
        fs::read(folder.join(name)).map_err(|error| wrong(&error))
    };
    let mut files = BTreeSet::new();
    let mut take = |name: &str| {
        let bytes = read(name)?;
        if aula_contract::file_name(&bytes) != name {
            return Err(format!("{name} is not the SHA-256 of the file"));
        }
        files.insert(name.to_owned());
        Ok(bytes)
    };
    let json = |name: &str, error| format!("{name} is wrong: {error}");
    let names: SiteMix =
        serde_json::from_slice(&read(MIX_FILE)?).map_err(|error| json(MIX_FILE, error))?;
    let mut times = BTreeMap::new();
    for (video, voices) in voices {
        let mut own = BTreeMap::new();
        for voice in voices {
            let name = names.videos.get(&video).and_then(|names| names.get(&voice));
            let name =
                name.ok_or_else(|| format!("{MIX_FILE} has no times of {video} by {voice}"))?;
            let video: VideoTimes =
                serde_json::from_slice(&take(name)?).map_err(|error| json(name, error))?;
            for chapter in &video.chapters {
                take(&chapter.sound)?;
            }
            own.insert(voice, (name.clone(), video));
        }
        times.insert(video, own);
    }
    Ok(Mixed { folder, files, times })
}

/// The asset cache of a build.
fn cache(work: &Path) -> PathBuf {
    work.join("cache")
}

/// Checks each file of the asset cache (`<sha256>/<file>`) after a build. The code of a video can write
/// there, and the server keeps the speech of a sentence for all its projects: the speech and the times that a
/// build left in the cache are deleted.
fn check_cache(cache: &Path) -> Result<(), Failure> {
    for kept in ["aula-speech", "aula-times"] {
        let kept = cache.join(kept);
        if kept.exists() {
            fs::remove_dir_all(kept)?;
        }
    }
    only_files(cache)?;
    for folder in fs::read_dir(cache)? {
        let folder = folder?;
        for file in fs::read_dir(folder.path())? {
            let file = file?.path();
            let mut hash = Sha256::new();
            io::copy(&mut File::open(&file)?, &mut hash)?;
            if *format!("{:x}", hash.finalize()) != *folder.file_name() {
                return Err(Failure::failed(format!(
                    "the build changed {} of the asset cache",
                    file.strip_prefix(cache).unwrap_or(&file).display()
                )));
            }
        }
    }
    Ok(())
}

/// Checks that `folder` has only folders and files.
pub fn only_files(folder: &Path) -> Result<(), Failure> {
    let mut folders = vec![folder.to_owned()];
    while let Some(next) = folders.pop() {
        for entry in fs::read_dir(next)? {
            let entry = entry?;
            let kind = entry.file_type()?;
            if kind.is_dir() {
                folders.push(entry.path());
            } else if !kind.is_file() {
                let path = entry.path();
                let path = path.strip_prefix(folder).unwrap_or(&path).display();
                return Err(Failure::failed(format!(
                    "the files of the build are refused: {path} is not a file"
                )));
            }
        }
    }
    Ok(())
}

/// A run of the program.
struct Run<'a> {
    program: &'a Path,
    /// The current folder.
    folder: &'a Path,
    temp: &'a Path,
    cache: &'a Path,
    /// The one server that the code can send a request to.
    origin: &'a Url,
}

impl Run<'_> {
    /// Runs `aula <args>` in the limits of `install`: an error with the end of the output, or with the limit.
    async fn aula<'b>(
        &self,
        install: &Install,
        args: impl IntoIterator<Item = &'b OsStr>,
    ) -> Result<(), String> {
        let text = |error: io::Error| error.to_string();
        let limits = install.limits;
        let server = json!({
            "origins": [self.origin.origin().ascii_serialization()],
            "memory": limits.memory,
            "seconds": limits.time.as_secs(),
        });
        let (from, to) = io::pipe().map_err(text)?;
        let mut child = Command::new(self.program)
            .args(args)
            .current_dir(self.folder)
            .env_clear()
            .env("HOME", self.temp)
            .env("TMPDIR", self.temp)
            .env("AULA_CACHE", self.cache)
            .env("AULA_SERVER", server.to_string())
            .stdin(Stdio::null())
            .stdout(to.try_clone().map_err(text)?)
            .stderr(to)
            .kill_on_drop(true)
            .spawn()
            .map_err(text)?;
        let output = pipe::Receiver::from_owned_fd(from.into()).map_err(text)?;
        let output = tokio::spawn(end_of(output));
        let id = child.id().unwrap_or_default();
        let ended = tokio::select! {
            status = child.wait() => Ok(status.map_err(text)?),
            () = over(id, limits.memory) => {
                Err(format!("the run used more than its {} MB of memory", limits.memory >> 20))
            }
            () = sleep(limits.time) => Err(format!("the run took more than its {:?}", limits.time)),
        };
        let status = match ended {
            Ok(status) => status,
            Err(limit) => {
                child.kill().await.map_err(text)?;
                return Err(limit);
            }
        };
        let output = output.await.map_err(|error| error.to_string())?;
        match (status.success(), status.signal()) {
            (true, _) => Ok(()),
            (false, None) => Err(output),
            (false, Some(_)) => Err(format!("{output}\nthe program ended with {status}")),
        }
    }
}

/// Waits until the resident memory of the process `id` is more than `most` bytes.
async fn over(id: u32, most: u64) {
    loop {
        let status = fs::read_to_string(format!("/proc/{id}/status")).unwrap_or_default();
        let line = status.lines().find_map(|line| line.strip_prefix("VmRSS:"));
        let kilobytes = line.and_then(|line| line.trim().strip_suffix(" kB")?.parse::<u64>().ok());
        if kilobytes.is_some_and(|kilobytes| kilobytes * 1024 > most) {
            return;
        }
        sleep(LOOK).await;
    }
}

/// The end of the text that comes from `from`.
async fn end_of(mut from: pipe::Receiver) -> String {
    let mut end = Vec::new();
    let mut cut = false;
    while from.read_buf(&mut end).await.is_ok_and(|bytes| bytes > 0) {
        if end.len() > 2 * OUTPUT {
            end.drain(..end.len() - OUTPUT);
            cut = true;
        }
    }
    let text = String::from_utf8_lossy(&end);
    format!("{}{}", if cut { "…" } else { "" }, text.trim())
}
