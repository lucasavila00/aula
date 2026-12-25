//! The aula program of a version, from its npm package ("The program" of
//! `docs/contracts/build-play.md`).

use std::fs::{File, Permissions};
use std::io::{self, BufReader, ErrorKind};
use std::os::unix::fs::PermissionsExt as _;
use std::path::{Path, PathBuf};
use std::time::Duration;

use flate2::read::MultiGzDecoder;
use serde::de::IgnoredAny;
use tar::Archive;
use tempfile::NamedTempFile;

use crate::registry::package;
use crate::steps::within;
use crate::{Failure, Install, Say, State, Step, Work};

/// The package with the program for the system of the server: its image is for Linux x64.
const PACKAGE: &str = "@beff/aula-cli-linux-x64";
/// The path of the program in the package.
const PROGRAM: &str = "package/aula";
/// The most time of the download.
const TIME: Duration = Duration::from_secs(90);

/// The program of aula `version` in the folder of the programs. The first build of a version gets it from
/// npm, and never from the packages of the repository: other people wrote its lock file.
pub async fn program(
    install: &Install,
    version: &str,
    work: &Work,
    say: Say<'_>,
) -> Result<PathBuf, Failure> {
    let program = install.programs.join(format!("aula-{version}"));
    if program.try_exists()? {
        say(&format!("aula {version}: the server has the program"));
    } else {
        say(&format!("aula {version}: the program comes from npm"));
        within(Step::AulaProgram, TIME, get(install, version, work, &program)).await?;
        say("the program has its integrity");
    }
    Ok(program)
}

async fn get(install: &Install, version: &str, work: &Work, program: &Path) -> Result<(), Failure> {
    let got = package::<IgnoredAny>(install, PACKAGE, version, work.path()).await;
    let (_, archive) = got.map_err(|failure| match failure.state {
        State::Failed => failure.within(format!("aula {version} has no program")),
        State::Stopped => failure,
    })?;
    let program = program.to_owned();
    work.blocking(move || Ok(unpack(&archive, &program)?)).await
}

/// Writes the program of `archive` to `program`. Two builds can do it at the same time: each writes its own
/// file, and the first one stays.
fn unpack(archive: &Path, program: &Path) -> io::Result<()> {
    let folder = program.parent().unwrap_or(program);
    for entry in
        Archive::new(MultiGzDecoder::new(BufReader::new(File::open(archive)?))).entries()?
    {
        let mut entry = entry?;
        if entry.path()?.as_os_str() != PROGRAM {
            continue;
        }
        let mut file = NamedTempFile::new_in(folder)?;
        io::copy(&mut entry, &mut file)?;
        file.as_file().set_permissions(Permissions::from_mode(0o755))?;
        file.as_file().sync_all()?;
        return match file.persist_noclobber(program) {
            Err(error) if error.error.kind() == ErrorKind::AlreadyExists => Ok(()),
            written => Ok(written.map(drop)?),
        };
    }
    Err(io::Error::other(format!("the package {PACKAGE} has no {PROGRAM}")))
}
