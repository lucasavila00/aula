//! The speech server of an aula-cloud install: all that aula knows of it is in this file. It speaks each voice that is not
//! one of aula. Only native code asks it, with a client of its own: the code of a project gets no address and no answer.
//!
//! ```http
//! POST <url>/speech?voice=<id>
//! Content-Type: text/plain; charset=utf-8
//!
//! <the sentence>
//! ```
//!
//! The answer is a WAV file.

use std::sync::Arc;
use std::sync::mpsc::channel;

use aula_diagnostic::Diagnostic;
use rustls::RootCertStore;
use url::Url;

use crate::MayFetch;
use crate::chapters::Failed;
use crate::host::Failure;
use crate::hosted::wait;
use crate::limits::Own;
use crate::network::{Client, Request, Response};
use crate::outside::First;
use crate::run::State;

/// How many sentences it speaks at the same time for a build.
pub const AT_ONCE: usize = 8;

pub struct SpeechServer {
    url: Url,
    client: Client,
    first: First,
    own: Own,
}

fn error(message: String) -> Diagnostic {
    Diagnostic::error(message).code("api-error")
}

impl SpeechServer {
    /// The server at `url`, for the run of `first`.
    pub fn new(url: &str, first: First, own: Own) -> Result<Self, Failed> {
        let url = Url::parse(&format!("{}/speech", url.trim_end_matches('/')))
            .map_err(|why| error(format!("the URL {url} of the speech server: {why}")))?;
        let origin = url.origin();
        // A redirect does not leave the server.
        let may_fetch: MayFetch = Arc::new(move |to| match Url::parse(to) {
            Ok(to) if to.origin() == origin => Ok(()),
            _ => Err("the speech server sends the request to another server".to_owned()),
        });
        let client = Client::new(may_fetch, RootCertStore::empty(), vec![])?;
        Ok(Self { url, client, first, own })
    }

    /// The sound of `text` by `voice`: a WAV file.
    pub fn sound(&self, voice: &str, text: &str) -> Result<Vec<u8>, Failed> {
        let mut url = self.url.clone();
        url.query_pairs_mut().append_pair("voice", voice);
        let request = Request {
            url: url.into(),
            method: "POST".to_owned(),
            headers: vec![("Content-Type".to_owned(), "text/plain; charset=utf-8".to_owned())],
            body: Some(text.as_bytes().to_vec()),
        };
        let (send, got) = channel();
        let client = self.client.clone();
        let begun = self.first.ask(move |scope| {
            let answer = async move |_| client.fetch(request).await;
            State::of(scope).outside.spawn(answer, move |answer| {
                let _ = send.send(answer);
            })
        });
        let ended = || Failed::Isolate("the run ended".to_owned());
        let what = format!("the speech of \"{text}\" failed");
        let failed = |failure: Failure| error(format!("{what}: {}", failure.message));
        begun.ok_or_else(ended)?.map_err(failed)?;
        let answer = wait(&got, || self.own.ended()).ok_or_else(ended)?;
        let Response { status, body } = answer.map_err(failed)?;
        if (200..300).contains(&status) {
            return Ok(body);
        }
        let body = String::from_utf8_lossy(&body);
        let body = body.trim();
        let body = if body.is_empty() { String::new() } else { format!(": {body}") };
        let failed = error(format!("{what}: HTTP {status}{body}"));
        Err(failed.hint("fix the cause, and push again").into())
    }
}
