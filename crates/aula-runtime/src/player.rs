//! The player of a release: the web files that show a video. `aula build` puts them in a static site, and `aula player` in a
//! folder of their own, for a server.

use std::io;
use std::path::Path;

use aula_contract::{PLAYER_FOLDER, PLAYER_LIST, PlayerList};
use aula_diagnostic::{Diagnostic, plural};
use serde::Deserialize;

use crate::chapters::Failed;
use crate::checking::problems;
use crate::draw::{make_folder, write};
use crate::host::{Failure, files_of, look, read};
use crate::{Files, Kind};

/// The file of the player with the names of some of its files. Its build writes it next to its page.
const NAMES: &str = ".player.json";

#[derive(Deserialize)]
struct Names {
    /// The page of the full player, and that of the lite player.
    full: String,
    lite: String,
    /// The files that only a page whose browser speaks loads.
    live: Vec<String>,
}

/// The built player in the folder `page`.
pub struct Player<'a> {
    files: &'a dyn Files,
    page: &'a Path,
    names: Names,
}

impl<'a> Player<'a> {
    pub fn open(files: &'a dyn Files, page: &'a Path) -> Result<Self, Failed> {
        if look(files, &page.join("index.html"), true).ok().flatten().is_none() {
            return Err(Diagnostic::error("the site page is not built")
                .hint("run `pnpm --filter @beff/aula-player build`")
                .into());
        }
        let names = read(files, &page.join(NAMES).to_string_lossy())?;
        let names = serde_json::from_slice(&names)
            .map_err(|error| Failed::Isolate(format!("{NAMES} of the page: {error}")))?;
        Ok(Self { files, page, names })
    }

    /// The path of each file in a site, which is its path from the folder of the page. Only a page whose browser speaks
    /// (`live`) loads all of them.
    pub fn paths(&self, live: bool) -> Result<Vec<String>, Failure> {
        let mut paths = files_of(self.files, &self.page.join(PLAYER_FOLDER), |_| false)?;
        for path in &mut paths {
            path.insert_str(0, PLAYER_FOLDER);
        }
        paths.retain(|path| live || !self.names.live.contains(path));
        Ok(paths)
    }

    /// The bytes of the file with the path `path` from the folder of the page.
    pub fn read(&self, path: &str) -> Result<Vec<u8>, Failure> {
        read(self.files, &self.page.join(path).to_string_lossy())
    }
}

/// Writes the file `path` of the folder `folder`, and the folders that it is in.
pub fn write_in(files: &dyn Files, folder: &Path, path: &str, bytes: &[u8]) -> Result<(), Failure> {
    let path = folder.join(path);
    make_folder(files, path.parent().unwrap_or(folder))?;
    write(files, &path, bytes).map(|_| ())
}

/// `aula player <out>`: writes the player that is built in the folder `page` into `out`, a new or an empty folder. A page
/// of a server plays files, so the files that make speech are not in it. It gives the line to print.
///
/// # Errors
///
/// `out` has something, or a file cannot be written.
pub fn write_player(files: &dyn Files, page: &Path, out: &Path) -> Result<String, Vec<Diagnostic>> {
    write_files(files, page, out).map_err(problems)
}

fn write_files(files: &dyn Files, page: &Path, out: &Path) -> Result<String, Failed> {
    let name = out.display();
    let refused = |message: String, hint: &str| {
        Failed::from(Diagnostic::error(message).code("wrong-argument").hint(hint))
    };
    let unwritten = |failure: Failure| {
        refused(failure.message, "give a new or an empty folder that you can write to")
    };
    let unread = |error: io::Error| unwritten(Failure::of_file(&error, &format!("read {name}")));
    match look(files, out, true).map_err(unread)? {
        None => {}
        Some((Kind::Folder, _)) if files.list(out).map_err(unread)?.is_empty() => {}
        Some((Kind::Folder, _)) => {
            let message = format!("the folder {name} is not empty");
            return Err(refused(message, "give a new or an empty folder"));
        }
        Some(_) => {
            return Err(refused(format!("{name} is a file"), "give a new or an empty folder"));
        }
    }
    let player = Player::open(files, page)?;
    let mut size = 0;
    let mut list = Vec::new();
    for path in player.paths(false)? {
        let bytes = player.read(&path)?;
        let path = path.strip_prefix(PLAYER_FOLDER).unwrap_or(&path);
        write_in(files, out, path, &bytes).map_err(unwritten)?;
        size += bytes.len();
        list.push(path.to_owned());
    }
    let count = plural(list.len(), "file", "files");
    let Names { full, lite, .. } = player.names;
    let list = serde_json::to_vec(&PlayerList { full, lite, files: list })
        .map_err(|error| Failed::Isolate(error.to_string()))?;
    write_in(files, out, PLAYER_LIST, &list).map_err(unwritten)?;
    Ok(format!("the player: {count}, {} kB", size.div_ceil(1024)))
}
