//! The sites: `sites/<site id>.tar` has the files that a build made, and `sites/<site id>.json` says what
//! they are and where each one is in the tar (`stored::Site`, `docs/contracts/stored-data.md`).
//!
//! The player and the CDN files are not in the tar: the store keeps one copy of each.

use std::collections::BTreeMap;
use std::fs::{self, File};
use std::io::{self, BufReader, BufWriter, Seek as _, SeekFrom, Write as _};
use std::path::Path;

use aula_cloud_build::Failure;
use aula_contract::{BuildBuilt, BuildVideo, PLAYER_FOLDER};
use aula_diagnostic::plural;
use aula_site::content_type;
use serde::{Deserialize, Serialize};
use sha2::{Digest as _, Sha256};
use tar::{Archive, Builder, Header};
use tempfile::NamedTempFile;

use crate::files::Files;
use crate::making::size_text;
use crate::stored::Site;

/// The largest site.
const LARGEST: u64 = 500_000_000;

/// A file in the tar.
#[derive(Serialize, Deserialize)]
pub struct Place {
    /// The first byte of the file in the tar.
    offset: u64,
    /// Its size in bytes.
    pub size: u64,
    /// Its `Content-Type`.
    #[serde(rename = "type")]
    pub kind: String,
}

/// The id of the site of the build `build`: its SHA-256 in lowercase base32.
pub fn id(build: &str) -> String {
    const LETTERS: &[u8; 32] = b"abcdefghijklmnopqrstuvwxyz234567";
    let hash = Sha256::digest(build);
    let bit = |at: usize| hash.get(at / 8).map_or(0, |byte| byte >> (7 - at % 8) & 1);
    let letter = |at| (at..at + 5).fold(0, |letter, at| letter << 1 | bit(at));
    (0..256).step_by(5).map(|at| char::from(LETTERS[usize::from(letter(at))])).collect()
}

/// Keeps the site in `folder`, which has only folders and files. The record is written last: with it,
/// the store has the whole site. It gives the line of the log, and blocks its thread.
pub fn store(
    files: &Files,
    id: &str,
    folder: &Path,
    metadata: BuildBuilt,
) -> Result<String, Failure> {
    let refused =
        |why: String| Failure::failed(format!("the site of aula build is refused: {why}"));
    let work = files.work()?;
    let mut archive = NamedTempFile::new_in(work.path())?;
    let mut tar = Builder::new(BufWriter::new(&mut archive));
    let mut bytes = 0;
    let mut folders = vec![folder.to_owned()];
    while let Some(next) = folders.pop() {
        for entry in fs::read_dir(next)? {
            let path = entry?.path();
            let name = path.strip_prefix(folder).unwrap_or(&path);
            if name == Path::new(PLAYER_FOLDER) {
                continue;
            }
            if path.is_dir() {
                folders.push(path);
                continue;
            }
            let file = File::open(&path)?;
            let size = file.metadata()?.len();
            bytes += size;
            if bytes > LARGEST {
                return Err(refused(format!("it is larger than {} MB", LARGEST / 1_000_000)));
            }
            let mut header = Header::new_gnu();
            header.set_size(size);
            header.set_mode(0o644);
            tar.append_data(&mut header, name, file)?;
        }
    }
    tar.into_inner()?.flush()?;

    let mut index = BTreeMap::new();
    for entry in Archive::new(BufReader::new(archive.reopen()?)).entries()? {
        let entry = entry?;
        let path = entry.path()?;
        let Some(path) = path.to_str() else {
            return Err(refused(format!("the name of {} is not UTF-8", path.display())));
        };
        let kind = content_type(path).to_owned();
        let place = Place { offset: entry.raw_file_position(), size: entry.size(), kind };
        index.insert(path.to_owned(), place);
    }
    for BuildVideo { id, page, .. } in &metadata.videos {
        if !index.contains_key(&format!("{page}index.html")) {
            return Err(refused(format!("it has no page {page}index.html of the video {id}")));
        }
    }
    files.keep(&format!("sites/{id}.tar"), archive.into_temp_path())?;
    let BuildBuilt { aula, site, videos, .. } = metadata;
    let kept = format!("the site: {}, {}", plural(index.len(), "file", "files"), size_text(bytes));
    files.keep_site(id, &Site { aula, site, videos, files: index })?;
    Ok(kept)
}

impl Place {
    /// The tar of the site `id`, at the byte `start` of the file.
    pub fn open(&self, files: &Files, id: &str, start: u64) -> io::Result<File> {
        let tar = files.read(&format!("sites/{id}.tar"))?;
        let mut tar = tar.ok_or_else(|| io::Error::other(format!("the site {id} has no tar")))?;
        tar.seek(SeekFrom::Start(self.offset + start))?;
        Ok(tar)
    }
}
