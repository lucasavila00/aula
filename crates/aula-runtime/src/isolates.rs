//! The other isolates of a run: each one is a worker of the graph (`cached_dag::Worker`), and does the steps of the chapters. A
//! step is a `VideoNode`.
//!
//! An isolate calls `serve(declared, host)` of the same module as the run, which gives a function, and calls that function for each
//! step. A step is JSON. Its answer is JSON too, with a list of files.

use std::collections::BTreeMap;
use std::io::{self, ErrorKind};
use std::path::PathBuf;
use std::process::Command;
use std::sync::atomic::Ordering;
use std::sync::{Arc, OnceLock};

use aula_command::BuildStep;

use crate::chapters::Failed;
use crate::host::serve;
use crate::kept::Kept;
use crate::limits::Own;
use crate::modules::Modules;
use crate::nodes::{Runner, VideoNode};
use crate::project::Project;
use crate::run::{Printed, Start, State, ended, in_isolate, load, string, text_of};
use crate::web::contents;
use crate::{Env, Files, Host, MayFetch, Module, Program, RunError};

/// The memory of an isolate, with the steps that it does.
pub const ISOLATE_MEMORY: u64 = 224 << 20;

/// What the function of the steps gives: the object `{ value, bytes, last }`.
pub struct Stepped {
    pub value: Vec<u8>,
    /// The files that go with the value: a scene, and the pictures and the clips that it shows.
    pub bytes: Vec<Vec<u8>>,
    /// Whether the isolate can do no other step.
    pub last: bool,
}

/// Reads what a step `made`.
pub fn stepped(
    scope: &mut v8::PinScope<'_, '_>,
    made: v8::Local<'_, v8::Value>,
) -> Result<Stepped, String> {
    v8::tc_scope!(let tc, scope);
    let made = made.to_object(tc).ok_or("a step gave no object")?;
    let last = made.get(tc, string(tc, "last").into()).is_some_and(|last| last.is_true());
    let value = made.get(tc, string(tc, "value").into()).and_then(|value| {
        v8::json::stringify(tc, value).map(|text| text.to_rust_string_lossy(tc).into_bytes())
    });
    let Some(value) = value else {
        return Err(tc.exception().map_or_else(String::new, |error| text_of(tc, error)));
    };
    let files = made.get(tc, string(tc, "bytes").into());
    let files = files.and_then(|files| v8::Local::<v8::Array>::try_from(files).ok());
    let bytes = files.map_or(Ok(Vec::new()), |files| {
        let file = |i| files.get_index(tc, i).and_then(contents);
        let files: Option<Vec<_>> = (0..files.length()).map(file).collect();
        files.ok_or("the bytes of a step are not each a Uint8Array")
    })?;
    Ok(Stepped { value, bytes, last })
}

/// What a step gave, and what the isolate wrote in it.
pub struct Answer {
    pub value: Vec<u8>,
    pub bytes: Vec<Vec<u8>>,
    pub printed: Vec<Printed>,
}

/// What each other isolate of a run starts with.
pub struct IsolateStart {
    modules: BTreeMap<String, Module>,
    entry: String,
    version: Arc<str>,
    env: Env,
    files: Arc<dyn Files>,
    project: Arc<OnceLock<Arc<Project>>>,
    own: Own,
    kept: Arc<Kept>,
}

/// The other isolates of a run. The drop ends their code, and waits for their threads. It does not wait when the run has a
/// type error: an isolate that starts ends only after its start, and the person waits for the error.
pub struct Isolates {
    pub start: Arc<IsolateStart>,
    /// What starts them: none before the project is open.
    pub runner: Option<Runner>,
}

impl Isolates {
    pub fn new(
        program: &Program<'_>,
        host: &dyn Host,
        own: &Own,
        project: Arc<OnceLock<Arc<Project>>>,
    ) -> Self {
        let start = IsolateStart {
            modules: program.modules.clone(),
            entry: program.entry.to_owned(),
            version: program.version.into(),
            env: host.env(),
            files: host.files(),
            project,
            own: own.of_others(),
            kept: Arc::clone(&program.kept),
        };
        Self { start: Arc::new(start), runner: None }
    }
}

impl Drop for Isolates {
    fn drop(&mut self) {
        let Self { start, runner } = self;
        start.own.stop.store(true, Ordering::Relaxed);
        let threads = runner.as_ref().map(Runner::end_workers);
        if !start.own.types.wrong() {
            for thread in threads.into_iter().flatten() {
                let _ = thread.join();
            }
        }
    }
}

impl IsolateStart {
    /// The life of an isolate: does the steps that `worker` gives. After an error, and when the function says so, the next step
    /// gets a new isolate.
    pub fn work(&self, worker: &cached_dag::Worker<VideoNode>) -> Result<(), Failed> {
        let Some(first) = worker.next() else { return Ok(()) };
        let start = Start {
            host: Box::new(Worker { env: self.env.clone(), files: Arc::clone(&self.files) }),
            modules: Modules::new(&self.modules, &self.entry),
            project: Arc::clone(&self.project),
            isolates: None,
            wrong: None,
            kept: Arc::clone(&self.kept),
            version: Arc::clone(&self.version),
        };
        let (worked, _) = in_isolate(&self.own, start, |scope| {
            let clock = Arc::clone(&State::of(scope).step);
            clock.start();
            let exports = load(scope, &self.entry)?;
            let function = serve(scope, exports)?;
            // The code of the run loads the same modules, and has their output.
            State::of(scope).printed.clear();
            let mut next = Some(first);
            while let Some(node) = next {
                v8::scope!(let scope, scope);
                let (step, output) = node.step()?;
                let step = serde_json::to_string(&step).map_err(|error| error.to_string())?;
                let step = v8::json::parse(scope, string(scope, &step));
                let made = ended(scope, function, &[step.ok_or("a step is JSON")?])?;
                let Stepped { value, bytes, last } = stepped(scope, made)?;
                let printed = std::mem::take(&mut State::of(scope).printed);
                clock.stop();
                worker.made(Ok(output(Answer { value, bytes, printed })), !last);
                next = if last { None } else { worker.next() };
                if next.is_some() {
                    clock.start();
                }
            }
            Ok(())
        });
        worked.map_err(|error: RunError| Failed::Isolate(error.to_string()))
    }
}

/// The host of the other isolates: they read the files of the run. `State::say` has their output, and `may_change` refuses
/// their changes.
struct Worker {
    env: Env,
    files: Arc<dyn Files>,
}

fn refused<T>() -> io::Result<T> {
    let why = "only the first isolate of a run does this";
    Err(io::Error::new(ErrorKind::PermissionDenied, why))
}

impl Host for Worker {
    fn env(&self) -> Env {
        self.env.clone()
    }
    fn stdout(&mut self, _: &str) -> io::Result<()> {
        refused()
    }
    fn stderr(&mut self, _: &str) -> io::Result<()> {
        refused()
    }
    fn stdin(&mut self) -> io::Result<String> {
        refused()
    }
    fn begins(&mut self, _: BuildStep) -> io::Result<()> {
        refused()
    }
    fn files(&self) -> Arc<dyn Files> {
        Arc::clone(&self.files)
    }
    fn may_fetch(&self) -> MayFetch {
        Arc::new(|_| Err("only the first isolate of a run does this".to_owned()))
    }
    fn ffmpeg(&self) -> io::Result<Command> {
        refused()
    }
    fn tsc(&self) -> io::Result<PathBuf> {
        refused()
    }
}
