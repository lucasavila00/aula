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
