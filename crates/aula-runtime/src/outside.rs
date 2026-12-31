//! What goes on outside the isolate while its code runs: the requests of the code and of the runtime.

use std::collections::HashMap;
use std::convert::Infallible;
use std::future::{Future, pending};
use std::io;
use std::panic::resume_unwind;
use std::pin::pin;
use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::{Arc, Mutex};

use cached_dag::joined;
use futures_util::future::{BoxFuture, Either, FutureExt, select};
use rustls::RootCertStore;
use tokio::runtime::{self, Runtime};
use tokio::sync::oneshot::{Receiver, Sender, channel};

use crate::host::{Args, Failure, Return, Scope};
use crate::isolates::{Stepped, stepped};
use crate::limits::LOOK;
use crate::network::{Client, certificates, proxies};
use crate::platform;
use crate::run::{State, settle, string, text_of};
use crate::{Env, Files, Host, MayFetch, lock};

/// A promise that is not settled.
type Promise = v8::Global<v8::PromiseResolver>;

/// The way back to the thread of a run, for other threads.
#[derive(Clone)]
struct RunThread {
    isolate: usize,
    going: Going,
}

/// Whether a run goes on.
#[derive(Clone)]
pub struct Going(Arc<Mutex<bool>>);

impl Default for Going {
    fn default() -> Self {
        Self(Arc::new(Mutex::new(true)))
    }
}

impl Going {
    /// Does `work`, and the run ends only after it. `None`: the run ended before.
    pub fn hold<T>(&self, work: impl FnOnce() -> T) -> Option<T> {
        let going = lock(&self.0);
        going.then(work)
    }

    /// The run ends: `hold` does nothing from now on.
    pub fn end(&self) {
        *lock(&self.0) = false;
    }
}

impl RunThread {
    /// Calls `work` on the thread of the run. After the run, it does nothing.
    fn call(&self, work: impl FnOnce(&mut v8::PinScope<'_, '_>) + Send + 'static) {
        self.going.hold(|| platform::post_call(self.isolate, work));
    }
}

/// All of one isolate. The drop ends it.
pub struct Outside {
    thread: RunThread,
    runtime: Option<Runtime>,
    client: Option<Client>,
    last: u32,
    /// The promises that wait for something outside, by their id.
    promises: HashMap<u32, Promise>,
    /// The functions of `keep_function`, by their id.
    functions: HashMap<u32, v8::Global<v8::Function>>,
    /// The futures that wait for a step of JavaScript (`First::step`), by its id.
    steps: HashMap<u32, Sender<Result<Stepped, String>>>,
}

impl Outside {
    pub fn new(isolate: usize) -> Self {
        Self {
            thread: RunThread { isolate, going: Going::default() },
            runtime: None,
            client: None,
            last: 0,
            promises: HashMap::new(),
            functions: HashMap::new(),
            steps: HashMap::new(),
        }
    }

    /// Whether something can still give an event. A step of JavaScript gives none.
    pub fn any(&self) -> bool {
        self.promises.len() > self.steps.len()
    }

    /// The thread of the requests.
    fn runtime(&mut self) -> Result<&Runtime, Failure> {
        let made = match self.runtime.take() {
            Some(made) => made,
            None => new_runtime()?,
        };
        Ok(self.runtime.insert(made))
    }

    /// The client of the requests.
    pub fn client(&mut self, host: &mut dyn Host, files: &dyn Files) -> Result<Client, Failure> {
        let client = match self.client.take() {
            Some(client) => client,
            None => new_client(&host.env(), files, host.may_fetch(), |text| host.stderr(text))?,
        };
        Ok(self.client.insert(client).clone())
    }

    /// Starts `work` outside: what it gives, for the future of the command.
    pub fn spawn<T, F>(
        &mut self,
        work: impl FnOnce(Going) -> F,
    ) -> Result<BoxFuture<'static, T>, Failure>
    where
        T: Send + 'static,
        F: Future<Output = T> + Send + 'static,
    {
        let work = work(self.thread.going.clone());
        let task = joined(self.runtime()?.spawn(work));
        Ok(async { task.await.unwrap_or_else(|panic| resume_unwind(panic)) }.boxed())
    }

    /// Keeps a promise until something outside settles it: its id.
    fn keep(&mut self, promise: Promise) -> u32 {
        self.last += 1;
        self.promises.insert(self.last, promise);
        self.last
    }
}

/// What the sender of `got` sends. It goes with no value only when the run ended: the future of the command is dropped then,
/// so this one does not go on.
pub async fn received<T>(got: Receiver<T>) -> T {
    match got.await {
        Ok(got) => got,
        Err(_) => pending().await,
    }
}

/// One thread for requests.
pub fn new_runtime() -> Result<Runtime, Failure> {
    let made = runtime::Builder::new_multi_thread().worker_threads(1).enable_all().build();
    made.map_err(|error| error.to_string().into())
}

impl Drop for Outside {
    fn drop(&mut self) {
        self.thread.going.end();
        if let Some(runtime) = self.runtime.take() {
            // It ends the requests, and does not wait for the resolver of the system.
            runtime.shutdown_background();
        }
    }
}

/// Keeps a function until the end of the run: its id, for `First`.
pub fn keep_function(
    scope: &mut v8::PinScope<'_, '_>,
    function: v8::Local<'_, v8::Function>,
) -> u32 {
    let function = v8::Global::new(scope, function);
    let outside = &mut State::of(scope).outside;
    outside.last += 1;
    outside.functions.insert(outside.last, function);
    outside.last
}

/// The kept function `id`.
pub fn function<'s>(
    scope: &mut v8::PinScope<'s, '_>,
    id: u32,
) -> Option<v8::Local<'s, v8::Function>> {
    let function = State::of(scope).outside.functions.get(&id)?.clone();
    Some(v8::Local::new(scope, function))
}

/// The first isolate, for the future of the command of its run.
#[derive(Clone)]
pub struct First {
    thread: RunThread,
}

impl First {
    /// The isolate of `state`.
    pub fn of(state: &State) -> Self {
        Self { thread: state.outside.thread.clone() }
    }

    /// Does `work` in the isolate, later.
    pub fn tell(&self, work: impl FnOnce(&mut v8::PinScope<'_, '_>) + Send + 'static) {
        self.thread.call(work);
    }

    /// Does `work` in the isolate: what it gives.
    pub async fn ask<T: Send + 'static>(
        &self,
        work: impl FnOnce(&mut v8::PinScope<'_, '_>) -> T + Send + 'static,
    ) -> T {
        let (send, got) = channel();
        self.tell(move |scope| {
            let _ = send.send(work(scope));
        });
        received(got).await
    }

    /// Calls the kept function `steps` with `step`, a JSON text: what its promise gives, or the text of its error.
    pub async fn step(&self, steps: u32, step: String) -> Result<Stepped, String> {
        let (send, got) = channel();
        self.tell(move |scope| begin_step(scope, steps, &step, send));
        received(got).await
    }
}

/// Starts a step of JavaScript. `send` gets its end.
fn begin_step(
    scope: &mut v8::PinScope<'_, '_>,
    steps: u32,
    step: &str,
    send: Sender<Result<Stepped, String>>,
) {
    let outside = &mut State::of(scope).outside;
    outside.last += 1;
    let id = outside.last;
    outside.steps.insert(id, send);
    let started = start_step(scope, steps, step, id);
    if let Err(error) = started {
        end_step(scope, id, Err(error));
    }
}

fn start_step(
    scope: &mut v8::PinScope<'_, '_>,
    steps: u32,
    step: &str,
    id: u32,
) -> Result<(), String> {
    v8::tc_scope!(let tc, scope);
    let function = function(tc, steps).ok_or("the steps of a run are kept")?;
    let step = v8::json::parse(tc, string(tc, step)).ok_or("a step is JSON")?;
    let nothing = v8::undefined(tc).into();
    let Some(made) = function.call(tc, nothing, &[step]) else {
        return Err(tc.exception().map_or_else(String::new, |error| text_of(tc, error)));
    };
    let made = v8::Local::<v8::Promise>::try_from(made).map_err(|_| "a step gives a promise")?;
    let id = v8::Integer::new_from_unsigned(tc, id).into();
    let done = v8::Function::builder(step_done).data(id).build(tc);
    let failed = v8::Function::builder(step_failed).data(id).build(tc);
    let both = done.zip(failed).and_then(|(done, failed)| made.then2(tc, done, failed));
    both.map(|_| ()).ok_or_else(|| "a step does not start".to_owned())
}

fn end_step(scope: &mut v8::PinScope<'_, '_>, id: u32, made: Result<Stepped, String>) {
    if let Some(send) = State::of(scope).outside.steps.remove(&id) {
        let _ = send.send(made);
    }
}

fn step_done(scope: Scope<'_, '_, '_>, args: Args<'_>, _: Return<'_>) {
    let id = args.data().uint32_value(scope).unwrap_or_default();
    let made = stepped(scope, args.get(0));
    end_step(scope, id, made);
}

fn step_failed(scope: Scope<'_, '_, '_>, args: Args<'_>, _: Return<'_>) {
    let id = args.data().uint32_value(scope).unwrap_or_default();
    let error = text_of(scope, args.get(0));
    end_step(scope, id, Err(error));
}

/// Does the future of a command, that of `work`, on a thread of its own, and runs the isolate until it ends: what it gave.
///
/// This is the one stop of a command. When the isolate ends before the future, for whatever reason (the caller stops the run,
/// a limit, an error that no code caught), the thread drops the future.
///
/// The end of the future, also with an error, starts no new request to the speech server. Those that run end, and their speech
/// is stored (docs/adr/79-speech-never-waits-for-the-checks.md). Only the caller of the run stops them too.
pub fn on_thread<T: Send + 'static, F: Future<Output = T>>(
    scope: &mut v8::PinScope<'_, '_>,
    work: impl FnOnce() -> F + Send + 'static,
) -> Result<T, String> {
    let promise = v8::PromiseResolver::new(scope).ok_or("V8 gives no promise")?;
    let kept = v8::Global::new(scope, promise);
    let outside = &mut State::of(scope).outside;
    let runtime = outside.runtime().map_err(|failure| failure.message)?.handle().clone();
    let (id, thread) = (outside.keep(kept), outside.thread.clone());
    let (own, step) = (State::of(scope).own.clone(), Arc::clone(&State::of(scope).step));
    let turns = Arc::clone(&own.turns);
    let (send, got) = mpsc::channel();
    let (goes_on, stopped) = channel::<Infallible>();
    std::thread::spawn(move || {
        // `stopped` is first: after the end of the run, no timer and no request of the future goes on.
        let made = runtime.block_on(async {
            let made = match select(stopped, pin!(work())).await {
                Either::Left(_) => None,
                Either::Right((made, _)) => Some(made),
            };
            turns.quiet().await;
            made
        });
        let Some(made) = made else { return };
        let _ = send.send(made);
        thread.call(move |scope| {
            if let Some(promise) = State::of(scope).outside.promises.remove(&id) {
                let nothing = v8::undefined(scope).into();
                v8::Local::new(scope, promise).resolve(scope, nothing);
            }
        });
    });
    let ended = promise.get_promise(scope);
    if let Err(error) = settle(scope, ended) {
        drop(goes_on);
        step.pause();
        while !own.stopped() && matches!(got.recv_timeout(LOOK), Err(RecvTimeoutError::Timeout)) {}
        step.go_on();
        return Err(error);
    }
    got.recv().map_err(|error| error.to_string())
}

/// Starts `work` with the client of the run. The run does not wait for it. Without a client, it does nothing.
pub fn start<F: Future<Output = ()> + Send + 'static>(
    scope: Scope<'_, '_, '_>,
    work: impl FnOnce(Client, Going) -> F,
) {
    let State { host, files, outside, .. } = State::of(scope);
    let Ok(client) = outside.client(&mut **host, &**files) else { return };
    let going = outside.thread.going.clone();
    if let Ok(runtime) = outside.runtime() {
        runtime.spawn(work(client, going));
    }
}

/// The client of a run, with the proxies of its variables and its `Env::extra_certificates`. It
/// writes a warning with `warn` about a file that it cannot use, and goes on.
pub fn new_client(
    env: &Env,
    files: &dyn Files,
    may_fetch: MayFetch,
    warn: impl FnOnce(&str) -> io::Result<()>,
) -> Result<Client, Failure> {
    let mut extra = RootCertStore::empty();
    let Env { variables, extra_certificates, .. } = env;
    if let Some(path) = extra_certificates {
        let path = path.to_string_lossy();
        match certificates(files, &path) {
            Ok(found) => extra = found,
            Err(why) => {
                let warning =
                    format!("Warning: Ignoring extra certs from `{path}`, load failed: {why}\n");
                warn(&warning).map_err(|error| Failure::of_file(&error, "write to stderr"))?;
            }
        }
    }
    Client::new(may_fetch, extra, proxies(variables)?)
}

/// Permits each URL: the person trusts all that asks.
pub fn all_urls() -> MayFetch {
    Arc::new(|_| Ok(()))
}
