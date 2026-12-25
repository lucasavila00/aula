//! The second layer around an aula program: Landlock, the function of Linux that takes rights away from a
//! process and its children, with no root ([ADR 45](../../docs/adr/45-files-of-the-cli-and-the-cloud.md)).
//!
//! The kernel gives the rules of a thread to each process that the thread starts. So a thread of its own takes
//! its rights away, starts the program and ends: the rules are there before the first instruction of the
//! program, and the server keeps its rights.
//!
//! The rules come from a trace of a real build. The static program reaches, outside its folders, only its own
//! file (`draw.renderer` reads it) and, for the network step, the two files that the C library reads to find a
//! host (`/etc/resolv.conf` and `/etc/hosts`). The code of a video has no socket of its own, so the one port
//! that the program may reach is that of the server.

use std::error::Error;
use std::fs::File;
use std::io;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::thread;

use landlock::{
    ABI, Access as _, AccessFs, AccessNet, BitFlags, CompatLevel, Compatible as _, NetPort,
    PathBeneath, PathFd, Ruleset, RulesetAttr as _, RulesetCreated, RulesetCreatedAttr as _,
    RulesetStatus, Scope, make_bitflags,
};
use tokio::process::{Child, Command};
use tokio::runtime::Handle;
use url::Url;

use crate::program::causes;

/// The least kernel that aula-cloud needs, and the name of its Landlock rights. Linux 6.12 is the first one
/// that keeps a process from the signals and the abstract sockets of the others (the sixth Landlock version);
/// the files, truncation, `ioctl` on a device, and the TCP rights came before it.
const KERNEL: &str = "Linux 6.12";
const RIGHTS: ABI = ABI::V6;

/// What the program does in its folders. It reads and writes files and makes folders. It makes no link (an
/// absolute link out of the folders would be a way out), no socket, no pipe and no device, and it starts no
/// file of a folder.
const FOLDER: BitFlags<AccessFs> = make_bitflags!(AccessFs::{
    ReadFile | ReadDir | WriteFile | Truncate | MakeReg | MakeDir | RemoveFile | RemoveDir | Refer
});

/// The files that the C library reads to find the address of a host, for the network step. A build on a
/// server reaches a host by its name, and the name is in a URL, so Landlock, which knows only ports, lets the
/// program reach any host at the one port. The server never adds a host that the code must not reach: it gives
/// the one origin as a port rule.
const RESOLVER: [&str; 2] = ["/etc/resolv.conf", "/etc/hosts"];

/// What an aula program reaches.
pub struct Reach<'a> {
    /// It reads and starts this file (`draw.renderer` reads the program).
    pub program: &'a Path,
    /// It reads and writes these folders: the repository, the asset cache and the temporary folder.
    pub folders: [&'a Path; 3],
    /// It connects to the port of this server. The code reaches a host of the origin, and nothing else
    /// (`may_fetch` of the program).
    pub origin: &'a Url,
}

/// Fails when the system cannot keep a build in its own folders. The error says what the system needs.
///
/// # Errors
///
/// The kernel is older than Linux 6.12, or its Landlock is off, or the seccomp profile of the container hides
/// its system calls.
pub fn check() -> Result<(), String> {
    let probe = || match empty()?.restrict_self().map_err(wrong)?.ruleset {
        RulesetStatus::FullyEnforced => Ok(()),
        status => Err(io::Error::other(format!("Landlock is not enforced ({status:?})"))),
    };
    alone(probe).map_err(|error| {
        format!(
            "this system cannot keep a build in its own folders. aula-cloud needs {KERNEL} or later with \
             Landlock on: `landlock` is in /sys/kernel/security/lsm, and the seccomp profile of the \
             container lets its system calls through (Docker's default profile does). {error}"
        )
    })
}

/// Starts `command` with only what `reach` gives it. The current thread stays as it is.
pub fn spawn(mut command: Command, reach: &Reach<'_>) -> io::Result<Child> {
    let rules = rules(reach)?;
    // The restricted thread cannot open it, so the parent opens it and gives the file.
    command.stdin(Stdio::from(File::open("/dev/null")?));
    let runtime = Handle::current();
    alone(move || {
        // tokio registers the child with this runtime, so the thread needs its context.
        let _runtime = runtime.enter();
        rules.restrict_self().map_err(wrong)?;
        command.spawn()
    })
}

/// Runs `work` on a thread of its own, which ends with it. The rules of a thread go to its children only, so
/// the restriction stays with the one child.
fn alone<T: Send>(work: impl FnOnce() -> io::Result<T> + Send) -> io::Result<T> {
    thread::scope(|scope| scope.spawn(work).join())
        .unwrap_or_else(|_| Err(io::Error::other("the thread that restricts the build stopped")))
}

/// A ruleset that handles each kind of right and gives none: everything is refused.
fn empty() -> io::Result<RulesetCreated> {
    let rules = Ruleset::default().set_compatibility(CompatLevel::HardRequirement);
    let rules = rules.handle_access(AccessFs::from_all(RIGHTS)).map_err(wrong)?;
    let rules = rules.handle_access(AccessNet::from_all(RIGHTS)).map_err(wrong)?;
    rules.scope(Scope::from_all(RIGHTS)).map_err(wrong)?.create().map_err(wrong)
}

/// The rules of `reach`: the folders, the program and the files of the resolver, each with its rights, and the
/// one port.
fn rules(reach: &Reach<'_>) -> io::Result<RulesetCreated> {
    let port = reach
        .origin
        .port_or_known_default()
        .ok_or_else(|| io::Error::other(format!("the origin {} has no port", reach.origin)))?;
    let mut rules = empty()?.add_rule(NetPort::new(port, AccessNet::ConnectTcp)).map_err(wrong)?;
    let program = AccessFs::ReadFile | AccessFs::Execute;
    let folders = reach.folders.iter().map(|folder| (PathBuf::from(folder), FOLDER));
    for (path, rights) in folders.chain([(PathBuf::from(reach.program), program)]) {
        rules = beneath(rules, &path, rights)?;
    }
    for path in RESOLVER {
        let path = Path::new(path);
        // A file that is not there needs no rule: the C library does not read it either.
        if path.exists() {
            rules = beneath(rules, path, AccessFs::ReadFile.into())?;
        }
    }
    Ok(rules)
}

/// Adds the rule that `rights` hold under `path`.
fn beneath(
    rules: RulesetCreated,
    path: &Path,
    rights: BitFlags<AccessFs>,
) -> io::Result<RulesetCreated> {
    let fd = PathFd::new(path).map_err(wrong)?;
    rules.add_rule(PathBeneath::new(fd, rights)).map_err(wrong)
}

fn wrong(error: impl Error) -> io::Error {
    io::Error::other(format!("Landlock: {}", causes(&error)))
}

#[cfg(test)]
mod tests {
    use std::io::ErrorKind;
    use std::net::{TcpListener, TcpStream};
    use std::os::linux::net::SocketAddrExt as _;
    use std::os::unix::net::{SocketAddr, UnixListener, UnixStream};

    use super::*;

    /// Restricts a thread of its own to `reach`, runs `check` in it, and gives what it returns. The kernel
    /// alone holds the thread: it keeps the rights of the whole disk otherwise.
    fn restricted<T: Send>(reach: &Reach<'_>, check: impl FnOnce() -> T + Send) -> T {
        let rules = rules(reach).expect("the rules build");
        alone(|| {
            rules.restrict_self().map_err(wrong)?;
            Ok(check())
        })
        .expect("the thread restricts itself")
    }

    /// The error kind of opening `path` for reading, or `None` when it opens.
    fn open(path: &Path) -> Option<ErrorKind> {
        File::open(path).err().map(|error| error.kind())
    }

    #[test]
    fn the_kernel_keeps_a_build_in_its_folders() {
        let temp = tempfile::TempDir::new().unwrap();
        let (inside, outside) = (temp.path().join("in"), temp.path().join("out"));
        std::fs::create_dir_all(&inside).unwrap();
        std::fs::create_dir_all(&outside).unwrap();
        std::fs::write(inside.join("own"), "own").unwrap();
        std::fs::write(outside.join("secret"), "secret").unwrap();
        let program = std::env::current_exe().unwrap();
        let origin = Url::parse("http://127.0.0.1:9").unwrap();
        // The folders are all the one inside folder; the program is the test binary.
        let reach =
            Reach { program: &program, folders: [&inside, &inside, &inside], origin: &origin };

        restricted(&reach, || {
            // The inside folder reads and writes.
            assert_eq!(open(&inside.join("own")), None);
            assert!(std::fs::write(inside.join("made"), "made").is_ok());
            // Nothing else: the other folder, /etc/passwd, and the environment of the server in /proc.
            for path in [
                outside.join("secret"),
                PathBuf::from("/etc/passwd"),
                PathBuf::from("/proc/self/environ"),
            ] {
                assert_eq!(open(&path), Some(ErrorKind::PermissionDenied), "{}", path.display());
            }
        });
    }

    #[test]
    fn the_kernel_leaves_only_the_port_of_the_server() {
        let server = TcpListener::bind("127.0.0.1:0").unwrap();
        let other = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = server.local_addr().unwrap().port();
        let others = other.local_addr().unwrap();
        let program = std::env::current_exe().unwrap();
        let folder = tempfile::TempDir::new().unwrap();
        let folders = [folder.path(), folder.path(), folder.path()];
        let origin = Url::parse(&format!("http://127.0.0.1:{port}")).unwrap();
        let reach = Reach { program: &program, folders, origin: &origin };

        restricted(&reach, || {
            assert!(TcpStream::connect(("127.0.0.1", port)).is_ok(), "the port of the server");
            let refused = TcpStream::connect(others).unwrap_err();
            assert_eq!(refused.kind(), ErrorKind::PermissionDenied, "another port");
        });
    }

    #[test]
    fn the_kernel_keeps_the_build_from_the_abstract_sockets_of_the_server() {
        let folder = tempfile::TempDir::new().unwrap();
        let socket = folder.path().join("socket");
        let _bound = UnixListener::bind(&socket).unwrap();
        // An abstract socket has no path: only the kernel scope stops a connection to it.
        let name = format!("aula-test-{}", std::process::id());
        let address = SocketAddr::from_abstract_name(&name).unwrap();
        let _abstract = UnixListener::bind_addr(&address).unwrap();
        let program = std::env::current_exe().unwrap();
        let folders = [folder.path(), folder.path(), folder.path()];
        let origin = Url::parse("http://127.0.0.1:9").unwrap();
        let reach = Reach { program: &program, folders, origin: &origin };

        restricted(&reach, || {
            // The socket under the folder is reachable; the abstract one, outside the sandbox, is not.
            assert!(UnixStream::connect(&socket).is_ok(), "the socket of a folder");
            let to = SocketAddr::from_abstract_name(&name).unwrap();
            assert!(UnixStream::connect_addr(&to).is_err(), "an abstract socket of the server");
        });
    }
}
