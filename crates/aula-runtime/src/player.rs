//! The player of a release: the web files that show a video. `aula build` puts them in a static site, and `aula player` in a
//! folder of their own, for a server.

use std::path::Path;

use aula_check::project_rules::paths::resolve;
use aula_contract::{PLAYER_FOLDER, PLAYER_LIST, PlayerList};
use aula_diagnostic::{Diagnostic, file_size, plural};
use serde::Deserialize;

use crate::chapters::Failed;
use crate::checking::problems;
use crate::command::Command;
use crate::draw::{make_folder, write};
use crate::host::{Failure, files_of, is_there, read};
use crate::{Files, ThisProcess};

/// The folder of the built player and its page, from the folder of the module of the program.
pub const PLAYER_PAGE: &str = "../web/site";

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
        if !is_there(files, &page.join("index.html")) {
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

/// The error of a folder that a command cannot write its files in.
fn refused(failure: Failure) -> Diagnostic {
    let error = Diagnostic::error(failure.message).code("wrong-argument");
    error.hint("give a new or an empty folder that you can write to")
}

/// Makes the folder `out` for the files of a command: a new one, or one that is there and empty.
pub fn empty_folder(files: &dyn Files, out: &Path) -> Result<(), Diagnostic> {
    make_folder(files, out).map_err(refused)?;
    let name = out.display();
    let inside = files.list(out);
    let inside = inside.map_err(|error| refused(Failure::of_file(&error, &format!("read {name}"))));
    if inside?.is_empty() {
        return Ok(());
    }
    Err(refused(format!("the folder {name} is not empty").into()))
}

/// `aula player <out>`: writes the player of the release into `out`, a new or an empty folder. A page
/// of a server plays files, so the files that make speech are not in it. It gives the line to print.
///
/// # Errors
///
/// `out` has something, or a file cannot be written.
pub fn write_player(process: &ThisProcess, command: &Command) -> Result<String, Vec<Diagnostic>> {
    let out = command.positional.first().map_or("", String::as_str);
    let out = resolve(&process.env.cwd, out);
    let page = process.release.page(PLAYER_PAGE);
    write_files(&*process.files(), &page, Path::new(&out)).map_err(problems)
}

fn write_files(files: &dyn Files, page: &Path, out: &Path) -> Result<String, Failed> {
    empty_folder(files, out)?;
    let player = Player::open(files, page)?;
    let mut size = 0;
    let mut list = Vec::new();
    for path in player.paths(false)? {
        let bytes = player.read(&path)?;
        let path = path.strip_prefix(PLAYER_FOLDER).unwrap_or(&path);
        write_in(files, out, path, &bytes).map_err(refused)?;
        size += bytes.len() as u64;
        list.push(path.to_owned());
    }
    let count = plural(list.len(), "file", "files");
    let Names { full, lite, .. } = player.names;
    let list = serde_json::to_vec(&PlayerList { full, lite, files: list })
        .map_err(|error| Failed::Isolate(error.to_string()))?;
    write_in(files, out, PLAYER_LIST, &list).map_err(refused)?;
    Ok(format!("the player: {count}, {}", file_size(size)))
}
