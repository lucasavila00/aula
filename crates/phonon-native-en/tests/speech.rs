//! Requests to the server, with the real model. The files are in the asset cache of aula: `AULA_CACHE`, or
//! `~/.cache/aula/assets`. The server downloads those that are not there.

use std::env;
use std::io::{BufRead, BufReader};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};

use reqwest::{Client, StatusCode};

/// The bytes of the header of a WAV file, before its samples.
const HEADER: usize = 44;

struct Server {
    process: Child,
    address: String,
    http: Client,
}

impl Server {
    fn start() -> Self {
        let folder = env::var_os("AULA_CACHE").map_or_else(
            || PathBuf::from(env::var_os("HOME").expect("HOME")).join(".cache/aula/assets"),
            PathBuf::from,
        );
        let mut process = Command::new(env!("CARGO_BIN_EXE_phonon-native-en"))
            .arg("127.0.0.1:0")
            .arg(folder)
            .stdout(Stdio::piped())
            .spawn()
            .expect("the server starts");
        let lines = BufReader::new(process.stdout.take().expect("its output")).lines();
        let address = lines
            .map(|line| line.expect("a line"))
            .find_map(|line| line.strip_prefix("listening on ").map(str::to_owned))
            .expect("the server listens");
        // The address is HTTP: no certificates.
        let http = Client::builder().tls_backend_preconfigured(no_tls()).build().expect("a client");
        Self { process, address, http }
    }

    async fn speech(&self, voice: &str, text: &str) -> (StatusCode, Vec<u8>) {
        let url = format!("{}/speech?voice={voice}", self.address);
        let answer = self.http.post(url).body(text.to_owned()).send().await.expect("an answer");
        (answer.status(), answer.bytes().await.expect("a body").to_vec())
    }

    async fn wav(&self, voice: &str, text: &str) -> Vec<u8> {
        let (status, body) = self.speech(voice, text).await;
        assert_eq!(status, StatusCode::OK, "{}", String::from_utf8_lossy(&body));
        body
    }

    async fn refused(&self, voice: &str, text: &str) -> String {
        let (status, body) = self.speech(voice, text).await;
        assert!(status.is_client_error(), "{status}");
        String::from_utf8(body).expect("text")
    }
}

impl Drop for Server {
    fn drop(&mut self) {
        self.process.kill().expect("the server stops");
        self.process.wait().expect("the server ended");
    }
}

fn no_tls() -> rustls::ClientConfig {
    let provider = rustls::crypto::aws_lc_rs::default_provider();
    rustls::ClientConfig::builder_with_provider(provider.into())
        .with_safe_default_protocol_versions()
        .expect("the versions of TLS")
        .with_root_certificates(rustls::RootCertStore::empty())
        .with_no_client_auth()
}

/// Checks that `wav` is 24 kHz, mono, 16-bit PCM, and has the sound of a sentence of some words.
fn is_speech(wav: &[u8]) {
    assert_eq!(&wav[..4], b"RIFF");
    assert_eq!(wav[20..24], [1, 0, 1, 0], "PCM, mono");
    assert_eq!(wav[24..28], 24_000_u32.to_le_bytes());
    assert_eq!(wav[34..36], [16, 0]);
    let (samples, _) = wav[HEADER..].as_chunks::<2>();
    let samples = samples.iter().map(|bytes| f64::from(i16::from_le_bytes(*bytes)) / 32768.0);
    let count = samples.len() as f64;
    let seconds = count / 24_000.0;
    assert!((1.5..6.0).contains(&seconds), "{seconds} s");
    let loudness = 10.0 * (samples.map(|x| x * x).sum::<f64>() / count).log10();
    assert!((-35.0..-10.0).contains(&loudness), "{loudness} dBFS");
}

/// One test, because each server loads the model and all the voices.
#[tokio::test]
async fn the_server_speaks_the_english_voices_of_aula() {
    let server = Server::start();
    let health =
        server.http.get(format!("{}/health", server.address)).send().await.expect("an answer");
    assert_eq!(health.status(), StatusCode::OK);

    // Three sentences at the same time.
    let sentence = "The derivative is the slope of the curve at one point.";
    let (first, bank, light) = tokio::join!(
        server.wav("phonon/hugh", sentence),
        server.wav("phonon/hugh", "A bank keeps a part of each deposit as a reserve."),
        server.wav("phonon/hugh", "The light of the sun takes eight minutes to reach us."),
    );
    for wav in [&first, &bank, &light] {
        is_speech(wav);
    }

    // The same sentence gives the same audio, also two times at the same time.
    let (second, third) =
        tokio::join!(server.wav("phonon/hugh", sentence), server.wav("phonon/hugh", sentence));
    assert!(first == second && first == third);

    // A Spanish voice is an unknown voice too.
    for voice in ["phonon/nobody", "phonon/noa"] {
        assert_eq!(
            server.refused(voice, sentence).await,
            format!("no English voice of Phonon \"{voice}\"")
        );
    }
    assert_eq!(
        server.refused("phonon/hugh", " ").await,
        "nothing to synthesize: the text is empty"
    );
    let long = server.refused("phonon/hugh", &"word ".repeat(500)).await;
    assert!(!long.contains('\n'), "{long}");
}
