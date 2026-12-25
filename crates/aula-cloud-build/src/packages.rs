//! The packages of a repository: what `npm ci` installs, with no npm.

use std::collections::BTreeMap;
use std::fs::{self, File};
use std::io::{self, BufReader, Read as _};
use std::path::{Component, Path, PathBuf};
use std::time::Duration;

use aula_diagnostic::plural;
use flate2::read::MultiGzDecoder;
use futures_util::{StreamExt as _, TryStreamExt as _, stream};
use serde::Deserialize;
use ssri::{Integrity, IntegrityChecker};
use tar::{Archive, EntryType};
use url::Url;

use crate::program::download;
use crate::source::json;
use crate::steps::within;
use crate::{Failure, Install, REGISTRY, Say, State, Step, Work};

/// The most time of the install.
const TIME: Duration = Duration::from_secs(90);
/// The packages that download at the same time.
const AT_ONCE: usize = 16;
/// The most bytes that one package unpacks.
const LARGEST: u64 = 1 << 30;

/// The dependencies of package.json, and those that the lock file says that package.json has.
#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
struct Dependencies {
    dependencies: BTreeMap<String, String>,
    dev_dependencies: BTreeMap<String, String>,
    optional_dependencies: BTreeMap<String, String>,
}

impl Dependencies {
    fn all(&self) -> impl Iterator<Item = (&String, &String)> {
        [&self.dependencies, &self.dev_dependencies, &self.optional_dependencies]
            .into_iter()
            .flatten()
    }
}

#[derive(Deserialize)]
struct Lock {
    /// Each package by its folder. The key of the repository is empty.
    #[serde(default)]
    packages: BTreeMap<String, Package>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Package {
    #[serde(flatten)]
    dependencies: Dependencies,
    resolved: Option<String>,
    integrity: Option<Integrity>,
    #[serde(default)]
    link: bool,
    /// The tarball of the package above it has it.
    #[serde(default)]
    in_bundle: bool,
    #[serde(default)]
    optional: bool,
    os: Option<Vec<String>>,
    cpu: Option<Vec<String>>,
}

/// A package to install.
struct Tarball {
    /// The folder of the package, from the root of the repository.
    folder: String,
    url: Url,
    integrity: Integrity,
}

/// Installs the packages of the lock file in `node_modules` of `repository`.
pub async fn install(
    install: &Install,
    work: &Work,
    repository: &Path,
    say: Say<'_>,
) -> Result<(), Failure> {
    let failed = |errors: String| Failure::of(Step::NpmCi.name(), errors);
    let archives = work.path().join("packages");
    let (registry, from, folder) =
        (install.registry.clone(), repository.to_owned(), archives.clone());
    let tarballs = work.blocking(move || {
        let tarballs = tarballs(&registry, &from).map_err(failed)?;
        // The commit can have the folder, or a link in its place.
        let modules = from.join("node_modules");
        if modules.symlink_metadata().is_ok() {
            fs::remove_dir_all(&modules)?;
        }
        fs::create_dir(folder)?;
        Ok(tarballs)
    });
    let tarballs = tarballs.await?;
    let count = tarballs.len();
    say(&format!("package-lock.json has {} to install", plural(count, "package", "packages")));
    let all = stream::iter(tarballs.into_iter().enumerate()).map(|(number, tarball)| {
        let archive = archives.join(number.to_string());
        one(install, work, tarball, archive, repository)
    });
    let mut all = all.buffer_unordered(AT_ONCE);
    let all = async {
        let mut done = 0;
        while let Some(folder) = all.try_next().await? {
            done += 1;
            say(&format!("installed {done}/{count} {folder}"));
        }
        Ok(())
    };
    within(Step::NpmCi, TIME, all).await.map_err(|failure| match failure.state {
        State::Failed => failed(failure.errors),
        State::Stopped => failure,
    })
}

/// The packages of the lock file, or the line that says why this server does not install them.
fn tarballs(registry: &Url, repository: &Path) -> Result<Vec<Tarball>, String> {
    let wanted: Dependencies = json(repository, "package.json")?;
    let mut lock: Lock = json(repository, "package-lock.json")?;
    let Some(root) = lock.packages.remove("") else {
        return Err(
            "package-lock.json is of an old npm: run `npm install` with npm 7 or later".into()
        );
    };
    for (name, range) in wanted.all() {
        if !root.dependencies.all().any(|locked| locked == (name, range)) {
            return Err(format!(
                "package-lock.json does not have {name} {range} of package.json: run `npm install` and commit package-lock.json"
            ));
        }
    }
    let packages = lock.packages.into_iter();
    packages
        .filter_map(|(folder, package)| tarball(registry, folder, package).transpose())
        .collect()
}

/// The tarball of the package `folder`: `None` when there is nothing to install.
fn tarball(registry: &Url, folder: String, package: Package) -> Result<Option<Tarball>, String> {
    if package.link || !in_node_modules(&folder) {
        return Err(format!(
            "{folder} is a folder of the repository: aula-cloud installs only packages of {REGISTRY}"
        ));
    }
    // An optional package for one system has native code, which the program cannot run.
    let native = package.optional && (package.os.is_some() || package.cpu.is_some());
    if package.in_bundle || native {
        return Ok(None);
    }
    let resolved = package.resolved.unwrap_or_default();
    let Some(path) = resolved.strip_prefix(REGISTRY) else {
        return Err(format!(
            "{folder} is from {resolved:?}: aula-cloud installs only packages of {REGISTRY}"
        ));
    };
    let integrity = package.integrity.filter(|integrity| !integrity.hashes.is_empty());
    let integrity =
        integrity.ok_or_else(|| format!("{folder} has no integrity in package-lock.json"))?;
    // Not `Url::join`: the path can be a whole URL.
    let url = Url::parse(&format!("{registry}{path}"))
        .map_err(|error| format!("{folder} is from {resolved:?}: {error}"))?;
    Ok(Some(Tarball { folder, url, integrity }))
}

/// Whether `folder` is `node_modules/<name>`, also in another package, with no part that leaves it.
fn in_node_modules(folder: &str) -> bool {
    folder.split('/').all(|part| !matches!(part, "" | "." | ".."))
        && folder.starts_with("node_modules/")
}

/// Downloads `tarball` to `archive`, checks it and unpacks it: its folder.
async fn one(
    install: &Install,
    work: &Work,
    tarball: Tarball,
    archive: PathBuf,
    repository: &Path,
) -> Result<String, Failure> {
    let Tarball { folder, url, integrity } = tarball;
    let mut checker = IntegrityChecker::new(integrity);
    download(&install.http, &url, &archive, |bytes| checker.input(bytes)).await?;
    if checker.result().is_err() {
        return Err(Failure::failed(format!("{url} does not have the integrity of {folder}")));
    }
    let to = repository.join(&folder);
    let unpacked = work.blocking(move || {
        let unpacked = unpack(&archive, &to).and_then(|()| fs::remove_file(&archive));
        unpacked.map_err(|error| Failure::failed(format!("{folder}: {error}")))?;
        Ok(folder)
    });
    unpacked.await
}

/// Unpacks a tarball of npm: the files below its one top folder, whose name can be any.
fn unpack(archive: &Path, to: &Path) -> io::Result<()> {
    let plain = MultiGzDecoder::new(BufReader::new(File::open(archive)?)).take(LARGEST);
    for entry in Archive::new(plain).entries()? {
        let mut entry = entry?;
        let path = entry.path()?.into_owned();
        let refused =
            |why: &str| io::Error::other(format!("{} of the tarball {why}", path.display()));
        match entry.header().entry_type() {
            EntryType::Regular | EntryType::Continuous => {}
            EntryType::Directory | EntryType::XGlobalHeader => continue,
            _ => return Err(refused("is a link or a device")),
        }
        let mut parts = path.components();
        parts.next();
        let inside = parts.as_path();
        let normal = |part| matches!(part, Component::Normal(_));
        if inside.as_os_str().is_empty() || !path.components().all(normal) {
            return Err(refused("leaves the folder of the package"));
        }
        let file = to.join(inside);
        if let Some(folder) = file.parent() {
            fs::create_dir_all(folder)?;
        }
        io::copy(&mut entry, &mut File::create(file)?)?;
    }
    Ok(())
}
