//! `cargo run -p aula-cdn -- <command>`: the tool of aula's host and of its manifest (the commands
//! are in the crate doc of the library).

use std::collections::{BTreeMap, BTreeSet};
use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, ExitCode, Stdio};
use std::sync::Arc;

use aula_cdn::{Download, HOSTED_ORIGIN, HostedFile, IMMUTABLE, has_hash};
use cached_dag::{Disk, LockFiles};
use sha2::{Digest, Sha256};
use tokio::runtime;

const BUCKET: &str = "r2-assets:aula-assets";

/// A row of the manifest.
struct Row {
    key: String,
    sha256: String,
    bytes: usize,
    kind: String,
    source: String,
}

impl Row {
    /// The name of the file: the last part of its key.
    fn name(&self) -> &str {
        self.key.rsplit_once('/').map_or(self.key.as_str(), |(_, name)| name)
    }

    /// The file, for its place in the asset cache.
    fn file(&self) -> HostedFile {
        let (origin, key) = (HOSTED_ORIGIN.to_owned(), self.key.clone());
        HostedFile { origin, key, sha256: self.sha256.clone() }
    }

    /// True when the host serves the file as immutable: its key has the hash of the file, or the
    /// SHA-256 of the file as a folder. A `LICENSE` in such a folder can have another `Cache-Control`.
    fn immutable(&self) -> bool {
        let folder = self.key.contains(&self.sha256) && self.name() != "LICENSE";
        folder || has_hash(&self.key)
    }

    /// What is wrong with `bytes` as the bytes of the row, or `None`.
    fn wrong(&self, bytes: &[u8]) -> Option<String> {
        if bytes.len() != self.bytes {
            return Some(format!("{} bytes, not {}", bytes.len(), self.bytes));
        }
        let sha = format!("{:x}", Sha256::digest(bytes));
        (sha != self.sha256).then(|| format!("the SHA-256 {sha}"))
    }
}

/// The rows of the manifest (the build script has checked them).
fn rows() -> Vec<Row> {
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("hosted.tsv");
    let text = fs::read_to_string(&path).expect("read hosted.tsv");
    text.lines()
        .skip(1)
        .filter(|line| !line.is_empty())
        .map(|line| {
            let columns: Vec<&str> = line.split('\t').collect();
            let [key, sha256, bytes, kind, _license, source, _role] = columns[..] else {
                panic!("hosted.tsv: a row has 7 columns");
            };
            Row {
                key: key.to_owned(),
                sha256: sha256.to_owned(),
                bytes: bytes.parse().expect("a size"),
                kind: kind.to_owned(),
                source: source.to_owned(),
            }
        })
        .collect()
}

/// aula's asset cache: `AULA_CACHE`, or `~/.cache/aula/assets`.
fn cache() -> PathBuf {
    env::var_os("AULA_CACHE").map_or_else(
        || PathBuf::from(env::var_os("HOME").expect("HOME")).join(".cache/aula/assets"),
        PathBuf::from,
    )
}

fn cached(row: &Row) -> PathBuf {
    cache().join(row.file().cache_path())
}

/// The bytes at `url`, its status and its headers (names in lower case), with curl.
fn get(url: &str) -> (u16, BTreeMap<String, String>, Vec<u8>) {
    let dir = env::temp_dir().join(format!("aula-cdn-{}", std::process::id()));
    fs::create_dir_all(&dir).expect("make a temporary folder");
    let (head, body) = (dir.join("head"), dir.join("body"));
    let status = Command::new("curl")
        .args(["-sS", "-L", "-D"])
        .arg(&head)
        .arg("-o")
        .arg(&body)
        .arg(url)
        .status()
        .expect("run curl");
    assert!(status.success(), "curl {url} failed");
    let head = fs::read_to_string(&head).expect("read the headers");
    let body = fs::read(&body).expect("read the body");
    fs::remove_dir_all(&dir).expect("remove the temporary folder");
    // With redirects, the last answer is the last block of headers.
    let last = head.trim_end().rsplit("\r\n\r\n").next().unwrap_or_default();
    let mut lines = last.lines();
    let code = lines
        .next()
        .and_then(|line| line.split_whitespace().nth(1))
        .and_then(|code| code.parse().ok())
        .unwrap_or(0);
    let headers = lines
        .filter_map(|line| line.split_once(':'))
        .map(|(name, value)| (name.trim().to_ascii_lowercase(), value.trim().to_owned()))
        .collect();
    (code, headers, body)
}

/// The bytes of the source of `row`.
fn source_bytes(row: &Row) -> Vec<u8> {
    let (code, _, body) = get(&row.source);
    assert!(code == 200, "{} gave {code}", row.source);
    body
}

/// The objects of the bucket and their sizes, listed read-only.
fn bucket_objects() -> BTreeMap<String, usize> {
    let listed = Command::new("rclone")
        .args(["lsf", "-R", "--files-only", "--format", "ps", "--separator", "\t", BUCKET])
        .stderr(Stdio::inherit())
        .output()
        .expect("run rclone");
    assert!(listed.status.success(), "rclone lsf of {BUCKET} failed");
    String::from_utf8(listed.stdout)
        .expect("rclone gives text")
        .lines()
        .filter_map(|line| line.split_once('\t'))
        .map(|(key, bytes)| (key.to_owned(), bytes.parse().expect("a size")))
        .collect()
}

/// The lines of what differs between the bucket and the manifest.
fn bucket_drift(rows: &[Row]) -> Vec<String> {
    let objects = bucket_objects();
    let keys: BTreeSet<&str> = rows.iter().map(|row| row.key.as_str()).collect();
    let mut lines: Vec<String> = objects
        .iter()
        .filter(|(key, _)| !keys.contains(key.as_str()))
        .map(|(key, bytes)| format!("{key} ({bytes} bytes) is in the bucket and has no row"))
        .collect();
    for row in rows {
        match objects.get(&row.key) {
            None => lines.push(format!("{} has a row and is not in the bucket", row.key)),
            Some(&bytes) if bytes != row.bytes => lines
                .push(format!("{} has {bytes} bytes in the bucket, not {}", row.key, row.bytes)),
            Some(_) => {}
        }
    }
    lines
}

fn fetch(rows: &[Row]) -> Vec<String> {
    let mut failures = Vec::new();
    let disk: Arc<dyn LockFiles> = Arc::new(Disk::default());
    let runtime = runtime::Builder::new_current_thread().enable_time().build().expect("a runtime");
    let cache = cache();
    for row in rows {
        let file = row.file();
        let started = Download::start(&disk, &cache, &file, Path::metadata);
        let Some(mut download) = runtime.block_on(started).expect("lock the cache file") else {
            continue;
        };
        let bytes = source_bytes(row);
        if let Some(wrong) = row.wrong(&bytes) {
            failures.push(format!("{}: its source {} has {wrong}", row.key, row.source));
            continue;
        }
        download.write(&bytes).expect("write the cache file");
        assert!(download.finish().expect("name the cache file"), "the bytes were checked");
    }
    failures
}

fn public(rows: &[Row]) -> Vec<String> {
    let mut failures = Vec::new();
    for row in rows {
        let url = format!("{HOSTED_ORIGIN}/{}", row.key);
        let (code, headers, body) = get(&url);
        let wrong = if code == 200 { row.wrong(&body) } else { Some(format!("the status {code}")) };
        if let Some(wrong) = wrong {
            failures.push(format!("{url}: {wrong}"));
        }
        let header = |name: &str| headers.get(name).map_or("none", String::as_str).to_owned();
        if header("content-type") != row.kind {
            failures.push(format!(
                "{url}: the Content-Type {}, not {}",
                header("content-type"),
                row.kind
            ));
        }
        if row.immutable() && header("cache-control") != IMMUTABLE {
            failures.push(format!(
                "{url}: the Cache-Control {}, not {IMMUTABLE}",
                header("cache-control")
            ));
        }
    }
    failures
}

fn upload(rows: &[Row]) -> Vec<String> {
    let objects = bucket_objects();
    let mut failures = Vec::new();
    for row in rows.iter().filter(|row| !objects.contains_key(&row.key)) {
        let path = cached(row);
        let Ok(bytes) = fs::read(&path) else {
            failures.push(format!(
                "{}: the asset cache has no {}/{}",
                row.key,
                row.sha256,
                row.name()
            ));
            continue;
        };
        if let Some(wrong) = row.wrong(&bytes) {
            failures.push(format!("{}: the file of the asset cache has {wrong}", row.key));
            continue;
        }
        let kept = if row.immutable() { IMMUTABLE } else { "no-cache" };
        let sent = Command::new("rclone")
            .args(["copyto", "--immutable", "--header-upload"])
            .arg(format!("Content-Type: {}", row.kind))
            .arg("--header-upload")
            .arg(format!("Cache-Control: {kept}"))
            .arg(&path)
            .arg(format!("{BUCKET}/{}", row.key))
            .status()
            .expect("run rclone");
        if sent.success() {
            println!("uploaded {}", row.key);
        } else {
            failures.push(format!("{}: rclone copyto failed", row.key));
        }
    }
    failures.extend(bucket_drift(rows));
    failures
}

fn main() -> ExitCode {
    let rows = rows();
    let failures = match env::args().nth(1).as_deref() {
        Some("fetch") => fetch(&rows),
        Some("public") => public(&rows),
        Some("check") => bucket_drift(&rows),
        Some("upload") => upload(&rows),
        _ => {
            eprintln!("usage: cargo run -p aula-cdn -- fetch|public|check|upload");
            return ExitCode::FAILURE;
        }
    };
    for line in &failures {
        eprintln!("{line}");
    }
    if failures.is_empty() {
        println!("{} rows: no difference", rows.len());
        ExitCode::SUCCESS
    } else {
        ExitCode::FAILURE
    }
}
