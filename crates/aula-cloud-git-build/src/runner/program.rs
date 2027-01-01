//! The aula program of a version, from its npm package ("The program" of
//! `docs/contracts/build-play.md`).

use std::fs::{self, File, Permissions};
use std::io::{self, BufReader};
use std::os::unix::fs::PermissionsExt as _;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use cached_dag::{Claim, Disk, LockFiles, claim_as};
use flate2::read::MultiGzDecoder;
use tar::Archive;

use crate::runner::registry::package;
use crate::runner::steps::within;
use crate::runner::{BuildFailure, Install, Say, State, Step, Work};

/// The package with the program for the system of the server: its image is for Linux x64.
const PACKAGE: &str = "@beff/aula-cli-linux-x64";
/// The folder of the files in the package.
const FILES: &str = "package";
/// The path of the program in the package, and of the TypeScript that it starts.
const PROGRAM: &str = "aula";
const TYPESCRIPT: &str = "typescript";
/// The most time of the download.
const TIME: Duration = Duration::from_secs(90);

/// The program of aula `version` in the folder of the programs. The first build of a version gets it from
/// npm, and never from the packages of the project: other people wrote its lock file. `work` has the download.
///
/// # Errors
///
/// npm does not give the program.
pub async fn program(
    install: &Install,
    version: &str,
    work: &Work,
    say: Say<'_>,
) -> Result<PathBuf, BuildFailure> {
    let folder = install.programs.join(format!("aula-{version}"));
    within(Step::AulaProgram, TIME, get(install, version, work, &folder, say)).await?;
    Ok(folder.join(PROGRAM))
}

/// Puts the program in `folder` when it is not there. Of the builds that need it at the same time, one gets it, and the
/// others wait.
async fn get(
    install: &Install,
    version: &str,
    work: &Work,
    folder: &Path,
    say: Say<'_>,
) -> Result<(), BuildFailure> {
    let files: Arc<dyn LockFiles> = Arc::new(Disk::default());
    let claimed =
        claim_as(&files, folder, || folder.metadata(), async || Ok::<_, BuildFailure>(()));
    let making = match claimed.await? {
        Claim::Here(_) => {
            say(&format!("aula {version}: the server has the program"));
            return Ok(());
        }
        Claim::Own(making, ()) => making,
    };
    say(&format!("aula {version}: the program comes from npm"));
    let got = package(install, PACKAGE, version, work.path()).await;
    let archive = got.map_err(|failure| match failure.state {
        State::Failed => failure.within(format!("aula {version} has no program")),
        State::Stopped => failure,
    })?;
    // The work folder is on the disk of the programs.
    let made = work.path().join("program");
    let unpacked = work.blocking(move || {
        unpack(&archive, &made)?;
        Ok(making.finish_folder(&made)?)
    });
    unpacked.await?;
    say("the program has its integrity");
    Ok(())
}

/// Writes the program of `archive`, and its TypeScript, into the new folder `folder`.
fn unpack(archive: &Path, folder: &Path) -> io::Result<()> {
    fs::create_dir_all(folder.join(TYPESCRIPT))?;
    let mut found = false;
    for entry in
        Archive::new(MultiGzDecoder::new(BufReader::new(File::open(archive)?))).entries()?
    {
        let mut entry = entry?;
        let path = entry.path()?.into_owned();
        let Ok(path) = path.strip_prefix(FILES) else { continue };
        let typescript = path.parent() == Some(Path::new(TYPESCRIPT));
        if !entry.header().entry_type().is_file() || !typescript && path != Path::new(PROGRAM) {
            continue;
        }
        found |= path == Path::new(PROGRAM);
        let mut file = File::create_new(folder.join(path))?;
        io::copy(&mut entry, &mut file)?;
        let mode = if entry.header().mode()? & 0o100 == 0 { 0o644 } else { 0o755 };
        file.set_permissions(Permissions::from_mode(mode))?;
        file.sync_all()?;
    }
    if !found {
        return Err(io::Error::other(format!("the package {PACKAGE} has no {PROGRAM}")));
    }
    Ok(())
}
