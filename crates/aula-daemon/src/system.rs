//! The check of a client: a command must give the same result in the daemon as in a process of its own. This is so only
//! when the client sees the same files.

#[cfg(target_os = "linux")]
pub use linux::same;

/// Whether the client of `_stream` sees the files that the daemon sees. macOS has one view of the files for all the
/// processes.
#[cfg(not(target_os = "linux"))]
pub fn same(_stream: &std::os::unix::net::UnixStream) -> bool {
    true
}

#[cfg(target_os = "linux")]
mod linux {
    use std::os::unix::net::UnixStream;
    use std::path::PathBuf;
    use std::{fs, io};

    use nix::sys::socket::{getsockopt, sockopt::PeerCredentials};

    /// The names of the mount namespace and of the user namespace of a process.
    type Namespaces = (PathBuf, PathBuf);

    /// Whether the client of `stream` sees the files that the daemon sees: it is in the same namespaces.
    pub fn same(stream: &UnixStream) -> bool {
        let client = getsockopt(stream, &PeerCredentials).map_err(io::Error::from);
        // The id is 0 for a client that this process cannot see, and `/proc/0` is not there.
        equal(of("self"), client.and_then(|client| of(&client.pid().to_string())))
    }

    fn of(process: &str) -> io::Result<Namespaces> {
        let name = |kind: &str| fs::read_link(format!("/proc/{process}/ns/{kind}"));
        Ok((name("mnt")?, name("user")?))
    }

    /// Whether the two are there and are the same.
    fn equal(own: io::Result<Namespaces>, client: io::Result<Namespaces>) -> bool {
        matches!((own, client), (Ok(own), Ok(client)) if own == client)
    }

    #[cfg(test)]
    mod tests {
        use std::io::ErrorKind;

        use super::*;

        #[test]
        fn a_client_in_other_namespaces_is_not_the_same() {
            let namespaces = |mount: &str, user: &str| Ok((mount.into(), user.into()));
            let own = || namespaces("mnt:[1]", "user:[2]");
            assert!(equal(own(), own()));
            assert!(!equal(own(), namespaces("mnt:[3]", "user:[2]")));
            assert!(!equal(own(), namespaces("mnt:[1]", "user:[3]")));
            let error = || Err(ErrorKind::PermissionDenied.into());
            assert!(!equal(own(), error()));
            assert!(!equal(error(), error()));
        }
    }
}
