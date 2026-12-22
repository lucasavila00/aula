//! The speech server of aula: the Phonon voices on a Linux x86-64 CPU.
//!
//! The server of aula-cloud sends a sentence and a voice, and gets the audio. So a company can run the
//! voices on its own CPU, with no speech API.
//!
//! The server has its own binary, and no other crate uses it: the aula program also runs where this
//! server does not. **It has no authentication: run it in a private network.**
//!
//! ## Run it
//!
//! ```sh
//! phonon-native 0.0.0.0:8080 /data/voices
//! ```
//!
//! | Argument | Meaning |
//! | --- | --- |
//! | `<address>` | The IP address and the port. With the port 0, the system selects one. |
//! | `<folder>` | The files of the models and of the voices. A file is at `<sha256>/<name>`. |
//!
//! When it starts, the server checks the SHA-256 of each file, and downloads the files that the folder
//! does not have from [aula's host](../../docs/adr/38-asset-host.md) (230 MB for all). Then it loads
//! each model one time, and prints `listening on http://<address>`.
//!
//! ## The requests
//!
//! ```sh
//! curl 'http://localhost:8080/speech?voice=phonon/hugh&language=en' \
//!   --data-raw 'The derivative is the slope of the curve.' -o speech.wav
//! ```
//!
//! | Request | Answer |
//! | --- | --- |
//! | `POST /speech?voice=<id>&language=<language>` | `200` and `audio/wav`: 24 kHz, mono, 16-bit PCM. |
//! | `GET /health` | `200` and `ok`: the voices are loaded. |
//!
//! | Input | Meaning |
//! | --- | --- |
//! | `<id>` | A Phonon voice of [the voices of aula](../aula-site/src/voices.rs), for example `phonon/hugh`. |
//! | `<language>` | The language of the voice: `en`, `pt-BR` or `es`. |
//! | The body | One sentence, as UTF-8 text of 2,000 bytes or less. |
//!
//! Incorrect input gets a `4xx` status and a message of one line. The settings of the model and its seed
//! are fixed, and the same as in the player. So a sentence gives the same audio each time.
//!
//! ## The CPU
//!
//! - One sentence uses one thread. The server speaks one sentence for each thread of the CPU at the same
//!   time, or fewer when the container has a CPU limit. The other requests wait, first in, first out.
//! - The CPU must have AVX2 (the level x86-64-v3). If not, the server stops with a message. The q8 kernels
//!   of the runtime are for AVX2 only: the server does not use AVX-512 or VNNI.
//!
//! ## Licenses
//!
//! The runtime ([`ptts`](https://crates.io/crates/ptts) and [`xn`](https://crates.io/crates/xn)) has the MIT
//! or Apache-2.0 license. The English model has the Apache-2.0 license. **The Spanish and Portuguese models
//! have the CC BY-NC 4.0 license: no commercial use.**
//!
//! ## Build and test it
//!
//! ```sh
//! cargo build --release -p phonon-native --target x86_64-unknown-linux-musl \
//!   --config crates/phonon-native/x86-64-v3.toml
//! pnpm test phonon-native
//! ```
//!
//! The result is one static file. `x86-64-v3.toml` has the flags of the compiler that only this crate gets:
//! the runtime selects its kernels when it is compiled. A build without them does not start.

mod files;
mod speech;

use std::arch::x86_64::{__cpuid, __cpuid_count};
use std::error::Error;
use std::net::SocketAddr;
use std::path::PathBuf;
use std::process::ExitCode;
use std::sync::Arc;
use std::{env, thread};

use axum::Router;
use axum::extract::{DefaultBodyLimit, Query, State};
use axum::http::{StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use serde::Deserialize;
use tokio::net::TcpListener;
use tokio::signal::unix::{SignalKind, signal};
use tokio::sync::Semaphore;

use crate::files::Folder;
use crate::speech::{Refused, Speech};

/// The allocator of musl has one lock for all the threads, and the runtime allocates for each tensor.
#[global_allocator]
static ALLOCATOR: mimalloc::MiMalloc = mimalloc::MiMalloc;

/// The most bytes of a sentence.
const SENTENCE_BYTES: usize = 2000;

/// Why the server does not start.
type Failure = Box<dyn Error + Send + Sync>;

fn main() -> ExitCode {
    if let Err(error) = check_cpu() {
        eprintln!("phonon-native: {error}");
        return ExitCode::FAILURE;
    }
    match start() {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("phonon-native: {error}");
            ExitCode::FAILURE
        }
    }
}

#[inline(never)]
fn start() -> Result<(), Failure> {
    let mut args = env::args_os().skip(1);
    let (Some(address), Some(folder), None) = (args.next(), args.next(), args.next()) else {
        return Err("usage: phonon-native <address> <folder>".into());
    };
    let address = address.to_string_lossy();
    let address: SocketAddr = address.parse().map_err(|error| format!("{address}: {error}"))?;
    // One thread for each sentence: the sentences of the other requests use the other cores.
    xn::set_num_threads(1);
    let threads = thread::available_parallelism()?.get();
    tokio::runtime::Builder::new_multi_thread().enable_all().build()?.block_on(serve(
        address,
        Folder::new(PathBuf::from(folder))?,
        threads,
    ))
}

/// Checks that the CPU has the level x86-64-v3, which the program was compiled for.
///
/// It only compares bits: the compiler uses AVX2 in each function of this program, and code that reads a
/// text would stop here with an illegal instruction. `is_x86_feature_detected` cannot check it: it is
/// always true for a feature of the build.
#[inline(never)]
fn check_cpu() -> Result<(), &'static str> {
    if !cfg!(target_feature = "avx2") {
        return Err("this build has no AVX2: build it with x86-64-v3.toml (README.md)");
    }
    // FMA, MOVBE, AVX and F16C; BMI1, AVX2 and BMI2; LZCNT.
    const LEAF_1_ECX: u32 = 1 << 12 | 1 << 22 | 1 << 28 | 1 << 29;
    const LEAF_7_EBX: u32 = 1 << 3 | 1 << 5 | 1 << 8;
    const LEAF_EXTENDED_1_ECX: u32 = 1 << 5;
    if __cpuid(0).eax >= 7
        && __cpuid(1).ecx & LEAF_1_ECX == LEAF_1_ECX
        && __cpuid_count(7, 0).ebx & LEAF_7_EBX == LEAF_7_EBX
        && __cpuid(0x8000_0001).ecx & LEAF_EXTENDED_1_ECX == LEAF_EXTENDED_1_ECX
    {
        return Ok(());
    }
    Err("this CPU does not have AVX2 (the level x86-64-v3): use a CPU that has it")
}

struct Server {
    speech: Speech,
    /// One permit for each sentence at the same time. It gives them in the order of the requests.
    turns: Arc<Semaphore>,
}

async fn serve(address: SocketAddr, folder: Folder, threads: usize) -> Result<(), Failure> {
    let speech = Speech::load(&folder).await?;
    let app = Router::new()
        .route("/health", get(async || "ok"))
        .route("/speech", post(speak))
        .layer(DefaultBodyLimit::max(SENTENCE_BYTES))
        .with_state(Arc::new(Server { speech, turns: Arc::new(Semaphore::new(threads)) }));
    let listener = TcpListener::bind(address).await?;
    let mut stop = signal(SignalKind::terminate())?;
    println!("listening on http://{}", listener.local_addr()?);
    // The first process of a container gets no default action for SIGTERM.
    let stopped = async move {
        stop.recv().await;
    };
    axum::serve(listener, app).with_graceful_shutdown(stopped).await?;
    Ok(())
}

#[derive(Deserialize)]
struct Asked {
    voice: String,
    language: String,
}

async fn speak(
    State(server): State<Arc<Server>>,
    Query(asked): Query<Asked>,
    text: String,
) -> Response {
    // A caller that goes away leaves the queue: axum drops this function.
    let Ok(turn) = Arc::clone(&server.turns).acquire_owned().await else {
        return StatusCode::SERVICE_UNAVAILABLE.into_response();
    };
    let spoken = tokio::task::spawn_blocking(move || {
        // The work does not stop when its caller goes away: it keeps its turn to its end.
        let _turn = turn;
        server.speech.say(&asked.voice, &asked.language, &text)
    });
    match spoken.await {
        Ok(Ok(wav)) => ([(header::CONTENT_TYPE, "audio/wav")], wav).into_response(),
        Ok(Err(Refused::Request(why))) => (StatusCode::BAD_REQUEST, why).into_response(),
        Ok(Err(Refused::Server(why))) => (StatusCode::INTERNAL_SERVER_ERROR, why).into_response(),
        Err(error) => (StatusCode::INTERNAL_SERVER_ERROR, error.to_string()).into_response(),
    }
}
