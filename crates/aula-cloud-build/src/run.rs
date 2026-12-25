//! Runs the aula program on a server, and reads what it wrote.

use std::collections::BTreeMap;
use std::ffi::OsStr;
use std::fmt::Display;
use std::fs::{self, File};
use std::io;
use std::os::unix::process::ExitStatusExt as _;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;

use aula_contract::{MIX_FILE, MissingSpeech, SiteMix};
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
        if made.symlink_metadata().is_ok() {
            remove(&made)?;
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
fn cache(work: &Path) -> PathBuf {
    work.join("cache")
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
                "starts": { "nova": { "chapters": [], "sentences": [], "end": 1 } },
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
