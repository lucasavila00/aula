//! A program of a build, in a process group of its own. No process of the group stays after the run.

use std::future::pending;
use std::io::{self, ErrorKind};
use std::process::{ExitStatus, Stdio};
use std::time::Duration;

use rustix::io::retry_on_intr;
use rustix::process::{
    Pid, Signal, WaitId, WaitIdOptions, kill_process, kill_process_group, waitid,
};
use tokio::process::{Child, Command};
use tokio::runtime::Handle;
use tokio::task::spawn_blocking;
use tokio::time::{Instant, sleep};

use crate::run::read;
use crate::{Say, Work};

/// The most time that a start waits for a program that is open for writing.
const BUSY: Duration = Duration::from_secs(5);
/// The time between two starts of such a program.
const AGAIN: Duration = Duration::from_millis(10);

/// A program that runs, as the leader of its group. A drop kills the group.
pub struct Group {
    child: Option<Child>,
    /// The folders where it works.
    works: Vec<Work>,
}

impl Group {
    /// Starts `command`, which works in `works`.
    ///
    /// The server writes a program and then starts it. When another thread starts any process during the write, that
    /// process has the file open for writing until its own `exec`, and the system refuses to start the program
    /// (`ETXTBSY`). So this starts it again until the file is closed.
    pub async fn start(command: &mut Command, works: &[&Work]) -> io::Result<Self> {
        command.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped()).process_group(0);
        let last = Instant::now() + BUSY;
        let child = loop {
            match command.spawn() {
                Err(error)
                    if error.kind() == ErrorKind::ExecutableFileBusy && Instant::now() < last =>
                {
                    sleep(AGAIN).await;
                }
                started => break started?,
            }
        };
        Ok(Self { child: Some(child), works: works.iter().copied().cloned().collect() })
    }

    /// The id of the leader.
    pub fn id(&self) -> u32 {
        self.child.as_ref().and_then(Child::id).unwrap_or_default()
    }

    /// Reads the output of the program to its end, and gives each line to `say` when it comes: how the program ended,
    /// and the end of its stderr. A process that the program leaves behind is killed when the program ends.
    ///
    /// When `stop` ends, the leader gets `SIGTERM`: a program that knows it ends its work, and each other one ends.
    pub async fn end(
        mut self,
        stop: impl Future<Output = ()>,
        say: Say<'_>,
    ) -> io::Result<(ExitStatus, String)> {
        let none = || io::Error::other("the program has no output");
        let child = self.child.as_mut().ok_or_else(none)?;
        let stdout = child.stdout.take().ok_or_else(none)?;
        let stderr = child.stderr.take().ok_or_else(none)?;
        let leader = leader(child).ok_or_else(none)?;
        let ended = async {
            // `NOWAIT` does not take the end: until `Child::wait` does, no other process gets the id of the group.
            let options = WaitIdOptions::EXITED | WaitIdOptions::NOWAIT;
            // The status stays in its thread: on macOS it has a pointer.
            let ended = spawn_blocking(move || {
                retry_on_intr(|| waitid(WaitId::Pid(leader), options)).map(drop)
            });
            ended.await??;
            // The others of the group can have the output open.
            self.kill();
            Ok(())
        };
        let asked = async {
            stop.await;
            // The one error is that the program ended.
            let _ = kill_process(leader, Signal::TERM);
            pending::<(String, ())>().await
        };
        let (errors, ()) = tokio::select! {
            ended = async { tokio::try_join!(read(stdout, stderr, say), ended) } => ended?,
            never = asked => never,
        };
        let child = self.child.as_mut().ok_or_else(none)?;
        Ok((child.wait().await?, errors))
    }

    fn kill(&self) {
        if let Some(leader) = self.child.as_ref().and_then(leader) {
            // The one error is that the group has no process.
            let _ = kill_process_group(leader, Signal::KILL);
        }
    }
}

/// The leader of the group of `child`. `None` after `Child::wait` took its end.
fn leader(child: &Child) -> Option<Pid> {
    Pid::from_raw(child.id()?.cast_signed())
}

impl Drop for Group {
    fn drop(&mut self) {
        self.kill();
        let Some(mut child) = self.child.take().filter(|child| child.id().is_some()) else {
            return;
        };
        // The end of a killed program comes some moments later. Until then, it can write in its folders.
        let works = std::mem::take(&mut self.works);
        if let Ok(runtime) = Handle::try_current() {
            runtime.spawn(async move {
                let _ended = child.wait().await;
                drop(works);
            });
        }
    }
}
