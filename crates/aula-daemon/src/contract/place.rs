//! Where the socket of a daemon is.

use std::collections::BTreeMap;
use std::ffi::OsStr;
use std::fs::{self, DirBuilder};
use std::io::{self, ErrorKind};
use std::os::unix::ffi::OsStrExt;
use std::os::unix::fs::{DirBuilderExt, MetadataExt};
use std::path::{Path, PathBuf};

use rustix::process::geteuid;

/// The most bytes of the path of a socket. macOS permits 104.
const MOST: usize = 100;

/// The files of the daemon of one build.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Place {
    /// The socket on which the daemon listens.
    pub socket: PathBuf,
    /// A process has the lock of this file while it makes or removes the socket.
    pub lock: PathBuf,
    /// The lines and the errors of the daemon.
    pub log: PathBuf,
}

impl Place {
    /// The place of the daemon of the program with the build id `build_id`, for this user: in `$XDG_RUNTIME_DIR/aula`, or
    /// in `aula-<user id>` of `temp`, the folder of the temporary files. It makes no file and no folder.
    ///
    /// # Errors
    ///
    /// The path of the socket is longer than the system permits (`ErrorKind::InvalidInput`).
    pub fn of(
        variables: &BTreeMap<String, String>,
        temp: &Path,
        build_id: &str,
    ) -> io::Result<Self> {
        let folder = match variables.get("XDG_RUNTIME_DIR").filter(|folder| !folder.is_empty()) {
            Some(runtime) => Path::new(runtime).join("aula"),
            None => temp.join(format!("aula-{}", geteuid().as_raw())),
        };
        // The whole id is too long for the path of a socket.
        let short: String = build_id.chars().take(16).collect();
        let socket = folder.join(format!("daemon-{short}.sock"));
        if OsStr::as_bytes(socket.as_os_str()).len() > MOST {
            let why = format!("the path of the socket is too long: {}", socket.display());
            return Err(io::Error::new(ErrorKind::InvalidInput, why));
        }
        Ok(Self::beside(&socket))
    }

    /// Makes the folder of the socket when it is not there. Only the user can read it.
    ///
    /// # Errors
    ///
    /// The folder cannot be made, or another user can reach what is at its path (`ErrorKind::PermissionDenied`).
    pub fn make_folder(&self) -> io::Result<()> {
        let folder = self.socket.parent().unwrap_or(Path::new("/"));
        match DirBuilder::new().mode(0o700).create(folder) {
            Err(error) if error.kind() != ErrorKind::AlreadyExists => return Err(error),
            _ => {}
        }
        // Not what is after a link.
        let found = fs::symlink_metadata(folder)?;
        if found.is_dir() && found.uid() == geteuid().as_raw() && found.mode() & 0o077 == 0 {
            Ok(())
        } else {
            let why = format!("{} is not a folder of this user only", folder.display());
            Err(io::Error::new(ErrorKind::PermissionDenied, why))
        }
    }

    /// The place with the socket `socket`: the other files have the same name next to it.
    #[must_use]
    pub fn beside(socket: &Path) -> Self {
        Self {
            socket: socket.to_owned(),
            lock: socket.with_extension("lock"),
            log: socket.with_extension("log"),
        }
    }
}

#[cfg(test)]
mod tests {
    use std::os::unix::fs::{PermissionsExt, symlink};
    use std::{env, process};

    use super::*;

    /// A new folder of the test `test`, for `XDG_RUNTIME_DIR`.
    fn runtime(test: &str) -> (PathBuf, BTreeMap<String, String>) {
        let runtime = env::temp_dir().join(format!("aula-place-{test}-{}", process::id()));
        fs::create_dir(&runtime).expect("a folder");
        let variables = [("XDG_RUNTIME_DIR".to_owned(), runtime.display().to_string())].into();
        (runtime, variables)
    }

    const ID: &str = "0123456789abcdef0123";

    #[test]
    fn the_folder_is_for_the_user_only() {
        let (runtime, variables) = runtime("own");
        let place = Place::of(&variables, Path::new("/nonexistent"), ID).expect("a place");
        place.make_folder().expect("a folder");
        let mode = fs::metadata(runtime.join("aula")).expect("a folder").permissions().mode();
        assert_eq!(mode & 0o777, 0o700);
        place.make_folder().expect("the same folder");
        fs::remove_dir_all(&runtime).expect("the folder goes");
    }

    #[test]
    fn a_folder_that_others_can_reach_is_refused() {
        let (runtime, variables) = runtime("others");
        let place = Place::of(&variables, Path::new("/nonexistent"), ID).expect("a place");
        let refused = || place.make_folder().expect_err("no folder").kind();
        let at = runtime.join("aula");
        fs::create_dir(&at).expect("a folder");
        fs::set_permissions(&at, fs::Permissions::from_mode(0o755)).expect("the rights change");
        assert_eq!(refused(), ErrorKind::PermissionDenied);
        fs::remove_dir(&at).expect("the folder goes");
        let real = runtime.join("real");
        fs::create_dir(&real).expect("a folder");
        fs::set_permissions(&real, fs::Permissions::from_mode(0o700)).expect("the rights change");
        symlink(&real, &at).expect("a link");
        assert_eq!(refused(), ErrorKind::PermissionDenied);
        fs::remove_dir_all(&runtime).expect("the folder goes");
    }

    #[test]
    fn the_files_of_a_daemon_have_the_build_id_in_their_names() {
        let of = |runtime: &str, temp: &str| {
            let variables = [("XDG_RUNTIME_DIR".to_owned(), runtime.to_owned())].into();
            Place::of(&variables, Path::new(temp), ID)
        };
        let place = of("/run/1", "/tmp").expect("a place");
        assert_eq!(place.socket, Path::new("/run/1/aula/daemon-0123456789abcdef.sock"));
        assert_eq!(place.lock, Path::new("/run/1/aula/daemon-0123456789abcdef.lock"));
        assert_eq!(place.log, Path::new("/run/1/aula/daemon-0123456789abcdef.log"));
        // With no variable, it is in the temporary folder.
        let socket = of("", "/tmp").expect("a place").socket;
        assert_eq!(socket.parent().and_then(Path::parent), Some(Path::new("/tmp")));
        let error = of(&"/a".repeat(50), "/tmp").expect_err("a long path");
        assert_eq!(error.kind(), ErrorKind::InvalidInput);
    }
}
