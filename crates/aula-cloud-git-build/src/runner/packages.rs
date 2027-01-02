//! The packages of a project: what `npm ci` installs, with no npm.

use std::collections::BTreeMap;
use std::fs::{self, File};
use std::io::{self, BufReader, ErrorKind, Read as _};
use std::path::{Component, Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use cached_dag::{Claim, Disk, LockFiles, claim_as, kept_file, mark_used};
use flate2::read::MultiGzDecoder;
use futures_util::{StreamExt as _, TryStreamExt as _, stream};
use serde::Deserialize;
use ssri::Integrity;
use tar::{Archive, EntryType};
use url::Url;

use crate::cleaning::PACKAGES_FOLDER;
use crate::runner::registry;
use crate::runner::source::json;
use crate::runner::steps::within;
use crate::runner::{BuildFailure, Install, REGISTRY, Say, Step, Work};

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
    /// Each package by its folder. The key of the project is empty.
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
    /// Npm says that it can be missing.
    #[serde(default)]
    optional: bool,
    /// The tarball of the package above it has it.
    #[serde(default)]
    in_bundle: bool,
    os: Option<Vec<String>>,
    cpu: Option<Vec<String>>,
    libc: Option<Vec<String>>,
}

impl Package {
    /// The fields that name a system, as its entry in the lock file has them. The server runs only JavaScript, so it does not
    /// install such a package. The program of aula is one too: the server gets its own (program.rs).
    fn systems(&self) -> Vec<String> {
        let fields = [("os", &self.os), ("cpu", &self.cpu), ("libc", &self.libc)];
        let named =
            fields.into_iter().filter_map(|(field, systems)| Some((field, systems.as_ref()?)));
        named.map(|(field, systems)| format!("{field}: {}", systems.join(", "))).collect()
    }
}

/// A package to install.
struct Tarball {
    /// The folder of the package, from the root of the project.
    folder: String,
    url: Url,
    integrity: Integrity,
    /// The file that keeps it for all the builds. Its name comes from the URL and the hash of the lock file, so another
    /// version is another file.
    kept: PathBuf,
}

/// Installs the packages of the lock file in `node_modules` of `project`. Only a package that no build used before comes from
/// the registry.
pub async fn install(
    install: &Install,
    work: &Work,
    project: &Path,
    say: Say<'_>,
) -> Result<(), BuildFailure> {
    let (registry, from) = (install.registry.clone(), project.to_owned());
    let packages = install.cache.join(PACKAGES_FOLDER);
    let tarballs = work.blocking(move || {
        let (tarballs, left_out) =
            tarballs(&registry, &packages, &from).map_err(BuildFailure::failed)?;
        // The commit can have the folder, or a link in its place.
        let modules = from.join("node_modules");
        if modules.symlink_metadata().is_ok() {
            fs::remove_dir_all(&modules)?;
        }
        let mut here = 0;
        for tarball in &tarballs {
            here += usize::from(is_here(&tarball.kept)?);
        }
        Ok((tarballs, here, left_out))
    });
    let (tarballs, here, left_out) = tarballs.await?;
    if !left_out.is_empty() {
        say(&format!("Not installed, because each one names a system: {}", left_out.join(", ")));
    }
    let count = tarballs.len();
    say(&format!("Packages: {count} (on the server: {here}, from npm: {})", count - here));
    let disk: Arc<dyn LockFiles> = Arc::new(Disk::default());
    let all = stream::iter(tarballs).map(|tarball| one(install, work, &disk, tarball, project));
    let mut all = all.buffer_unordered(AT_ONCE);
    let all = async {
        let mut done = 0;
        while let Some(folder) = all.try_next().await? {
            done += 1;
            say(&format!("installed {done}/{count} {folder}"));
        }
        Ok(())
    };
    within(Step::NpmCi, TIME, all).await
}

/// Whether the package `kept` is there. The build unpacks it only later, so this is a use of the file: the cleaning keeps it.
fn is_here(kept: &Path) -> io::Result<bool> {
    match File::open(kept) {
        Ok(file) => mark_used(&file).map(|()| true),
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(false),
        Err(error) => Err(error),
    }
}

/// The packages of the lock file, which the folder `packages` keeps, and the folders of the optional ones that name a system.
/// Or the line that says why this server does not install them.
fn tarballs(
    registry: &Url,
    packages: &Path,
    project: &Path,
) -> Result<(Vec<Tarball>, Vec<String>), String> {
    let wanted: Dependencies = json(project, "package.json")?;
    if project.join("package-lock.json").symlink_metadata().is_err() {
        return Err(
            "the project has no package-lock.json: run `npm install` and commit package-lock.json"
                .into(),
        );
    }
    let mut lock: Lock = json(project, "package-lock.json")?;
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
    let (mut tarballs, mut left_out) = (Vec::new(), Vec::new());
    for (folder, package) in lock.packages {
        let (systems, optional) = (package.systems(), package.optional);
        let Some(tarball) = tarball(registry, packages, folder, package)? else { continue };
        if systems.is_empty() {
            tarballs.push(tarball);
        } else if optional {
            left_out.push(tarball.folder);
        } else {
            return Err(format!(
                "{} names a system ({}): aula-cloud does not install it, because the build runs only JavaScript. Take it out of the dependencies of the project",
                tarball.folder,
                systems.join("; ")
            ));
        }
    }
    Ok((tarballs, left_out))
}

/// The tarball of the package `folder`. `None`: the tarball of the package above it has it.
fn tarball(
    registry: &Url,
    packages: &Path,
    folder: String,
    package: Package,
) -> Result<Option<Tarball>, String> {
    if package.link || !in_node_modules(&folder) {
        return Err(format!(
            "{folder} is a folder of the project: aula-cloud installs only packages of {REGISTRY}"
        ));
    }
    if package.in_bundle {
        return Ok(None);
    }
    let resolved = package.resolved.unwrap_or_default();
    let Some(path) = resolved.strip_prefix(REGISTRY) else {
        return Err(format!(
            "{folder} is from {resolved:?}: aula-cloud installs only packages of {REGISTRY}"
        ));
    };
    let integrity = package
        .integrity
        .ok_or_else(|| format!("{folder} has no integrity in package-lock.json"))?;
    // Not `Url::join`: the path can be a whole URL.
    let url = Url::parse(&format!("{registry}{path}"))
        .map_err(|error| format!("{folder} is from {resolved:?}: {error}"))?;
    let kept = kept_file(packages, &(&resolved, &integrity));
    Ok(Some(Tarball { folder, url, integrity, kept }))
}

/// Whether `folder` is `node_modules/<name>`, also in another package, with no part that leaves it.
fn in_node_modules(folder: &str) -> bool {
    folder.split('/').all(|part| !matches!(part, "" | "." | ".."))
        && folder.starts_with("node_modules/")
}

/// Unpacks `tarball`: its folder. When the server does not have it, this downloads it and checks it first, or waits for the
/// build that does.
async fn one(
    install: &Install,
    work: &Work,
    disk: &Arc<dyn LockFiles>,
    tarball: Tarball,
    project: &Path,
) -> Result<String, BuildFailure> {
    let Tarball { folder, url, integrity, kept } = tarball;
    let claimed = claim_as(disk, &kept, || File::open(&kept), async || Ok::<_, BuildFailure>(()));
    let archive = match claimed.await? {
        Claim::Here(archive) => archive,
        Claim::Own(making, ()) => {
            let mut file = making.file()?.into();
            registry::tarball(install, &url, integrity, &folder, &mut file).await?;
            // No build checks the hash again: the bytes are on the disk before the file has its name.
            file.sync_all().await?;
            making.finish()?;
            File::open(&kept)?
        }
    };
    let to = project.join(&folder);
    let unpacked = work.blocking(move || {
        unpack(archive, &to).map_err(|error| BuildFailure::failed(format!("{folder}: {error}")))?;
        Ok(folder)
    });
    unpacked.await
}

/// Unpacks a tarball of npm: the files below its one top folder, whose name can be any.
fn unpack(archive: File, to: &Path) -> io::Result<()> {
    let plain = MultiGzDecoder::new(BufReader::new(archive)).take(LARGEST);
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
