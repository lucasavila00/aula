//! What a command can use when the person does not trust the code of the video (`--isolation sandbox`).

use std::collections::BTreeMap;
use std::io::{self, ErrorKind};
use std::path::Path;
use std::sync::Arc;
use std::{fs, iter};

use crate::command::CommandName;
use crate::daemon::contract::CommandRun;
use crate::hosted::cdn_files;
use crate::{Env, Files, Folders, MayFetch};

/// The command gets only these files and addresses. Without them, it has the disk and all addresses.
pub struct Permissions {
    /// The origins that the code can send a request to, for example `https://videos.example.com`.
    pub origins: Vec<String>,
}

impl Permissions {
    /// The files that the code reaches: the current folder, the folder of the temporary files, and the CDN files of the asset
    /// cache, which it only reads.
    ///
    /// # Errors
    ///
    /// A folder is not there, or the CDN files share a folder with the others.
    pub fn files(env: &Env) -> io::Result<Arc<dyn Files>> {
        Ok(Arc::new(Folders::open([&env.cwd, &env.temp])?.and_read(&cdn_files(env))?))
    }

    /// The files that only aula itself reaches, and not the code: the asset cache, and `out`, the folder that
    /// `aula build-cloud` writes.
    ///
    /// # Errors
    ///
    /// A folder is not there.
    pub fn own_files(env: &Env, out: Option<&Path>) -> io::Result<Arc<dyn Files>> {
        Ok(Arc::new(Folders::open(iter::once(&*env.cache).chain(out))?))
    }

    /// The addresses that the code reaches.
    #[must_use]
    pub fn may_fetch(&self) -> MayFetch {
        let origins = self.origins.clone();
        Arc::new(move |url| {
            let mut paths = origins.iter().filter_map(|origin| url.strip_prefix(origin));
            if paths.any(|path| path.starts_with('/')) {
                return Ok(());
            }
            let origins = origins.join(" and ");
            Err(format!(
                "a command with --isolation sandbox sends requests only to {origins}, and not to {url}
  fix: if you trust that server, give --cloud <its origin>"
            ))
        })
    }
}

impl CommandRun {
    /// This command in the sandbox. The code gets nothing else of the person: no environment variable, no certificate, and in
    /// place of the folder of the temporary files the new folder `temp`. A folder that `Permissions` opens has its real path, and
    /// it is made when it is not there. The daemon that runs the command gives it only the `Permissions`.
    ///
    /// # Errors
    ///
    /// A folder cannot be made.
    pub fn in_sandbox(mut self, temp: &Path) -> io::Result<Self> {
        let cache = real(&self.env.cache)?;
        if self.command.name == CommandName::BuildCloud
            && let Some(out) = self.command.positional.first_mut()
        {
            *out = real(Path::new(out))?;
        }
        let env = Env {
            temp: real(temp)?,
            cache: cache.into(),
            extra_certificates: None,
            variables: BTreeMap::new(),
            ..self.env
        };
        fs::create_dir_all(cdn_files(&env))?;
        Ok(Self { env, sandbox: true, ..self })
    }
}

/// The path of `folder` with no link in it. It makes the folder when it is not there.
fn real(folder: &Path) -> io::Result<String> {
    fs::create_dir_all(folder)?;
    Ok(fs::canonicalize(folder)?.to_string_lossy().into_owned())
}

/// The error of what the permissions do not have.
pub fn refused(why: &str) -> io::Error {
    io::Error::new(ErrorKind::PermissionDenied, why)
}

#[cfg(test)]
mod tests {
    use std::num::NonZeroU32;
    use std::os::unix::fs::symlink;
    use std::path::PathBuf;

    use super::*;
    use crate::command::Command;

    /// The folders of the person have a link in their paths. The asset cache and `<out>` are not there before the command.
    #[test]
    fn a_command_in_the_sandbox_gets_its_folders_and_nothing_else_of_the_person() {
        let folder = tempfile::tempdir().unwrap();
        let root = folder.path().canonicalize().unwrap();
        for name in ["home/project", "home/other", "tmp/aula-1"] {
            fs::create_dir_all(root.join(name)).unwrap();
        }
        symlink("home", root.join("link")).unwrap();
        let text = |path: &str| root.join(path).to_string_lossy().into_owned();
        let command = Command::new(CommandName::BuildCloud);
        let run = CommandRun {
            command: Command { positional: vec![text("link/out")], ..command.clone() },
            args: vec!["build-cloud".to_owned()],
            env: Env {
                cwd: text("home/project"),
                temp: text("tmp"),
                cache: root.join("link/cache"),
                config: root.join("home/config.jsonc"),
                extra_certificates: Some(root.join("home/own.pem")),
                terminal: true,
                variables: [("TOKEN".to_owned(), "secret".to_owned())].into(),
            },
            umask: 0o022,
            stdin: None,
            sandbox: false,
            max_memory: 4 << 30,
            speech_requests_at_once: NonZeroU32::MIN,
        };
        let sandboxed = run.clone().in_sandbox(&root.join("tmp/aula-1")).unwrap();
        let expected = CommandRun {
            command: Command { positional: vec![text("home/out")], ..command },
            env: Env {
                temp: text("tmp/aula-1"),
                cache: root.join("home/cache"),
                extra_certificates: None,
                variables: BTreeMap::new(),
                ..run.env.clone()
            },
            sandbox: true,
            ..run
        };
        assert_eq!(sandboxed, expected);

        let CommandRun { env, command, .. } = sandboxed;
        let out = PathBuf::from(&command.positional[0]);
        let code = Permissions::files(&env).unwrap();
        let own = Permissions::own_files(&env, Some(&out)).unwrap();
        // Whether the code, and whether aula itself, writes a file in each folder. Both read where they write.
        for (folder, by_code, by_aula) in [
            ("home/project", true, false),
            ("tmp/aula-1", true, false),
            ("home/cache/cdn", false, true),
            ("home/cache", false, true),
            ("home/out", false, true),
            ("home/other", false, false),
            ("tmp", false, false),
        ] {
            let file = root.join(folder).join("a");
            assert_eq!(code.write(&file, b"a").is_ok(), by_code, "the code in {folder}");
            assert_eq!(own.write(&file, b"a").is_ok(), by_aula, "aula in {folder}");
            fs::write(&file, "a").unwrap();
            let reads = by_code || folder == "home/cache/cdn";
            assert_eq!(code.read(&file).is_ok(), reads, "the code reads {folder}");
        }
    }
}
