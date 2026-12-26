//! Runs the aula program on a server, and reads what it wrote.

use std::collections::BTreeMap;
use std::ffi::OsStr;
use std::fmt::Display;
use std::fs::{self, File};
use std::future::pending;
use std::io;
use std::os::unix::process::ExitStatusExt as _;
use std::path::{Path, PathBuf};
use std::time::Duration;

use aula_contract::{MIX_FILE, MissingSpeech, SiteMix};
use serde_json::json;
use sha2::{Digest as _, Sha256};
use tokio::io::AsyncReadExt as _;
use tokio::process::{ChildStderr, ChildStdout, Command};
use tokio::time::sleep;
use url::Url;

use crate::group::Group;
use crate::metadata::Read;
use crate::source::text;
use crate::{Failure, Install, Mixed, Say, Site, Step, Work};

/// The folder of the repository in the work folder.
pub const REPOSITORY: &str = "repository";
/// The folder of the site in the repository.
pub const SITE: &str = "dist";
/// The metadata file in the repository.
const METADATA: &str = "aula-build.json";
/// The time between two looks at the memory of the process.
const LOOK: Duration = Duration::from_millis(50);
/// The most bytes of stderr that a failure has: the end of it.
const ERRORS: usize = 20_000;
/// The most bytes of a line of the program.
const LINE: usize = 4000;

/// Runs `aula build` in `repository`: its metadata.
pub async fn build(
    install: &Install,
    program: &Path,
    work: &Work,
    repository: &Path,
    say: Say<'_>,
) -> Result<Read, Failure> {
    let (temp, cache) = (work.path().join("temp"), cache(work));
    let new = [temp.clone(), cache.clone()];
    let from = repository.to_owned();
    let ready = work.blocking(move || {
        // The commit can have the files that the build makes, or links in their places.
        for made in [SITE, METADATA] {
            let made = from.join(made);
            if made.symlink_metadata().is_ok() {
                remove(&made)?;
            }
        }
        Ok(new.iter().try_for_each(fs::create_dir)?)
    });
    ready.await?;
    let thumbnails = temp.join("thumbnails");
    let args = ["build", SITE, "--for-server", METADATA, "--thumbnails"].map(OsStr::new);
    let args = args.into_iter().chain([thumbnails.as_os_str()]);
    let name = Step::AulaBuild.name();
    let run = Run { name, program, folder: repository, temp: &temp, cache: &cache, speech: None };
    run.aula(install, &[work], args, pending(), say).await?;
    let from = repository.to_owned();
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
    let (kept, to) = (cache.clone(), list.clone());
    let text = serde_json::to_vec(missing).map_err(io::Error::from)?;
    let ready = folder.blocking(move || {
        check_cache(&kept)?;
        Ok(fs::write(to, text)?)
    });
    ready.await?;
    let args = [
        "narrate".as_ref(),
        list.as_os_str(),
        out.as_os_str(),
        "--narrator-url".as_ref(),
        speech.as_str().as_ref(),
    ];
    let name = "aula narrate";
    let run = Run { name, program, folder: &out, temp: &out, cache: &cache, speech: Some(speech) };
    run.aula(install, &[work, folder], args, stop, say).await?;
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

/// Runs `aula mix` for `site`, with the speech that `speech` gives by its name. The code of the videos runs, so nothing of
/// what it wrote is taken as it is: each file must have the name of its bytes.
pub async fn mix(
    install: &Install,
    site: &Site,
    speech: impl Fn(&str) -> io::Result<File> + Send + 'static,
    say: Say<'_>,
) -> Result<Mixed, Failure> {
    let Site { program, work, .. } = site;
    let cache = cache(work);
    let names = site.speech()?;
    // A new folder: the code of the videos wrote no file in it.
    let temp = work.path().join("mix");
    let (from, out) = (temp.join("speech"), temp.join("out"));
    let (kept, copies) = (cache.clone(), from.clone());
    let ready = work.blocking(move || {
        check_cache(&kept)?;
        fs::create_dir_all(&copies)?;
        for MissingSpeech { hash, .. } in names {
            // A copy: the code can write in the folder.
            io::copy(&mut speech(&hash)?, &mut File::create(copies.join(hash))?)?;
        }
        Ok(())
    });
    ready.await?;
    let args = ["mix".as_ref(), from.as_os_str(), out.as_os_str()];
    let folder = &work.path().join(REPOSITORY);
    let name = Step::AulaMix.name();
    let run = Run { name, program, folder, temp: &temp, cache: &cache, speech: None };
    run.aula(install, &[work], args, pending(), say).await?;
    let voices = site.metadata.videos.iter();
    let voices = voices.map(|video| (video.id.clone(), video.prebuilt_voices.clone())).collect();
    let mixed = work.blocking(move || {
        only_files(&temp)?;
        mixed(out, voices).map_err(Failure::failed)
    });
    mixed.await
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
        for name in &mix.files {
            hashed(&folder, name)?;
        }
        videos.insert(video, mix);
    }
    Ok(Mixed { folder, videos })
}

/// Checks the file `name` of `folder`: the name is the SHA-256 of its bytes. The code of the videos can write the
/// name, so it is no path before the check.
fn hashed(folder: &Path, name: &str) -> Result<(), String> {
    let wrong = |error: &dyn Display| format!("{name} is wrong: {error}");
    if name.len() != 64 || !name.bytes().all(|byte| matches!(byte, b'0'..=b'9' | b'a'..=b'f')) {
        return Err(wrong(&"it is not the name of a file of aula mix"));
    }
    if sha256(&folder.join(name)).map_err(|error| wrong(&error))? != name {
        return Err(wrong(&"it is not the SHA-256 of the file"));
    }
    Ok(())
}

/// The asset cache of a build.
fn cache(work: &Work) -> PathBuf {
    work.path().join("cache")
}

/// Keeps only the files of the asset cache whose folder has the SHA-256 of their bytes as its name. The code of a video
/// can write there, and the server keeps the speech of a sentence for all its projects: a next step reads nothing else that
/// a build left.
fn check_cache(cache: &Path) -> io::Result<()> {
    for folder in fs::read_dir(cache)? {
        let folder = folder?;
        if !folder.file_type()?.is_dir() {
            remove(&folder.path())?;
            continue;
        }
        for file in fs::read_dir(folder.path())? {
            let file = file?;
            if !file.file_type()?.is_file() || *sha256(&file.path())? != *folder.file_name() {
                remove(&file.path())?;
            }
        }
    }
    Ok(())
}

/// The SHA-256 of the file `path`, in lowercase hex.
fn sha256(path: &Path) -> io::Result<String> {
    let mut hash = Sha256::new();
    io::copy(&mut File::open(path)?, &mut hash)?;
    Ok(format!("{:x}", hash.finalize()))
}

/// Removes the file, the link or the folder `path`.
fn remove(path: &Path) -> io::Result<()> {
    if path.symlink_metadata()?.is_dir() { fs::remove_dir_all(path) } else { fs::remove_file(path) }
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
    /// The command, as a failure names it.
    name: &'static str,
    program: &'a Path,
    /// The current folder.
    folder: &'a Path,
    temp: &'a Path,
    cache: &'a Path,
    /// The speech service. The program can send a request only to it and to the web app.
    speech: Option<&'a Url>,
}

impl Run<'_> {
    /// Runs `aula <args>`, which works in `works`, in the limits of `install`. When `stop` ends, the program gets
    /// `SIGTERM`. `say` gets each line that it prints. The failure has the end of its stderr, or the limit.
    async fn aula<'b>(
        &self,
        install: &Install,
        works: &[&Work],
        args: impl IntoIterator<Item = &'b OsStr>,
        stop: impl Future<Output = ()>,
        say: Say<'_>,
    ) -> Result<(), Failure> {
        let failed = |error: &dyn Display| Failure::failed(error.to_string());
        let limits = install.limits;
        let origin = |url: &Url| url.origin().ascii_serialization();
        let cloud = origin(&install.app);
        let origins: Vec<_> = [cloud.clone()].into_iter().chain(self.speech.map(origin)).collect();
        let server = json!({
            "cloud": cloud,
            "origins": origins,
            "memory": limits.memory,
            "seconds": limits.time.as_secs(),
        });
        // Its arguments have the folders and the addresses of the server.
        say(&format!("$ {}", self.name));
        let mut command = Command::new(self.program);
        command
            .args(args)
            .current_dir(self.folder)
            .env_clear()
            .env("HOME", self.temp)
            .env("TMPDIR", self.temp)
            .env("AULA_CACHE", self.cache)
            .env("AULA_SERVER", server.to_string());
        let group = Group::start(&mut command, works).await.map_err(|error| failed(&error))?;
        let id = group.id();
        let ended = tokio::select! {
            ended = group.end(stop, say) => Ok(ended.map_err(|error| failed(&error))?),
            () = over(id, limits.memory) => {
                Err(format!("the run used more than its {} MB of memory", limits.memory >> 20))
            }
            () = sleep(limits.time) => Err(format!("the run took more than its {:?}", limits.time)),
        };
        let (status, errors) = ended.map_err(|limit| failed(&limit))?;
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

/// Waits until the resident memory of all the processes of the group `leader` together is more than `most` bytes.
async fn over(leader: u32, most: u64) {
    loop {
        let kilobytes: u64 = processes(leader).filter_map(resident).sum();
        if kilobytes * 1024 > most {
            return;
        }
        sleep(LOOK).await;
    }
}

/// The processes of the group `leader`: the program, and each one that it started.
fn processes(leader: u32) -> impl Iterator<Item = u32> {
    let ids = fs::read_dir("/proc").into_iter().flatten().flatten();
    let ids = ids.filter_map(|entry| entry.file_name().to_str()?.parse::<u32>().ok());
    ids.filter(move |id| {
        // `<id> (<name>) <state> <parent> <group> …`: a name can have each character.
        let stat = fs::read_to_string(format!("/proc/{id}/stat")).unwrap_or_default();
        let group = stat.rsplit_once(')').and_then(|(_, rest)| rest.split_whitespace().nth(2));
        group.is_some_and(|group| group.parse() == Ok(leader))
    })
}

/// The resident memory of the process `id` in kilobytes.
fn resident(id: u32) -> Option<u64> {
    let status = fs::read_to_string(format!("/proc/{id}/status")).ok()?;
    let line = status.lines().find_map(|line| line.strip_prefix("VmRSS:"))?;
    line.trim().strip_suffix(" kB")?.parse().ok()
}

#[cfg(test)]
mod tests {
    use std::os::unix::fs::symlink;

    use super::*;

    #[test]
    fn a_name_of_mix_json_is_checked_before_it_is_a_path() {
        let temp = tempfile::TempDir::new().unwrap();
        let out = temp.path().join("out");
        fs::create_dir(&out).unwrap();
        let mixed = |name: &str, voice: &str| {
            let mix = json!({ "videos": { "one": {
                "files": [name],
                "starts": { "nova": { "chapters": [], "paragraphs": [], "end": 1 } },
                "player": null,
            } } });
            fs::write(out.join(MIX_FILE), mix.to_string()).unwrap();
            mixed(out.clone(), BTreeMap::from([("one".to_owned(), vec![voice.to_owned()])]))
        };
        let name = format!("{:x}", Sha256::digest(b"sound"));
        // The build knows the name of a file of another project, and does not have the file.
        fs::write(temp.path().join(&name), b"sound").unwrap();
        assert!(mixed(&name, "nova").unwrap_err().starts_with(&format!("{name} is wrong: ")));
        fs::write(out.join(&name), b"other").unwrap();
        let error = mixed(&name, "nova").unwrap_err();
        assert!(error.ends_with("it is not the SHA-256 of the file"), "{error}");
        fs::write(out.join(&name), b"sound").unwrap();
        assert_eq!(mixed(&name, "nova").unwrap().videos["one"].files, [&*name]);
        assert_eq!(mixed(&name, "dora").unwrap_err(), "mix.json has no starts of one by dora");
        let absolute = temp.path().join(&name).display().to_string();
        for path in [&absolute, &format!("../{name}"), "/dev/zero", &name.to_uppercase()] {
            let error = mixed(path, "nova").unwrap_err();
            assert!(error.ends_with("it is not the name of a file of aula mix"), "{error}");
        }
    }

    #[test]
    fn a_next_step_has_only_the_files_of_the_cache_with_their_hash() {
        let temp = tempfile::TempDir::new().unwrap();
        let outside = temp.path().join("outside");
        fs::write(&outside, b"weights").unwrap();
        let cache = temp.path().join("cache");
        let hash = format!("{:x}", Sha256::digest(b"weights"));
        let good = cache.join(&hash);
        fs::create_dir_all(good.join("folder/folder")).unwrap();
        fs::create_dir_all(cache.join("aula-times/1.0.0")).unwrap();
        fs::create_dir(cache.join("aula-speech")).unwrap();
        for file in [
            &*format!("{hash}/voice"),
            &*format!("{hash}/changed"),
            &*format!("{hash}/folder/folder/a"),
            "aula-speech/a",
            "aula-times/1.0.0/a.json",
            "b",
        ] {
            let bytes: &[u8] = if file.ends_with("voice") { b"weights" } else { b"other" };
            fs::write(cache.join(file), bytes).unwrap();
        }
        symlink(&outside, good.join("link")).unwrap();
        symlink(temp.path(), cache.join("c")).unwrap();
        symlink(temp.path(), cache.join("aula-times/1.0.0/link")).unwrap();
        check_cache(&cache).unwrap();
        let names = |folder: &Path| {
            let entries = fs::read_dir(folder).unwrap();
            entries.map(|entry| entry.unwrap().file_name()).collect::<Vec<_>>()
        };
        assert_eq!(names(&good), ["voice"]);
        assert!(names(&cache.join("aula-speech")).is_empty() && !cache.join("b").exists());
        assert!(names(&cache.join("aula-times")).is_empty());
        assert!(!cache.join("c").exists() && outside.exists());
    }
}
