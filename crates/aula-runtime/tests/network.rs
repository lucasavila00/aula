//! The requests of `aula narrate`, with servers of this machine. Each answer here is an
//! error of the server, which the command shows.

#[path = "support/stop.rs"]
mod stop;
mod support;
#[path = "support/tls.rs"]
mod tls;

use std::collections::BTreeMap;
use std::io::{self, BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::mpsc::{Receiver, channel};
use std::time::Duration;
use std::{fs, thread};

use aula_command::{Command, CommandName};
use aula_contract::{MissingSpeech, NarrationLanguage, SpeechKey, SpokenSentence, speech_hash};
use aula_runtime::{Folders, Program, RunError, RunStop};
use rustls::{ServerConnection, StreamOwned};
use support::Output;
use tempfile::TempDir;
use tls::tls;

/// A request: its first line, its headers in lower case, and its body.
struct Got {
    line: String,
    headers: Vec<String>,
    body: String,
}

/// Reads the request of `client`. `None`: the client closed the connection.
fn read(client: &TcpStream) -> Option<Got> {
    let mut client = BufReader::new(client);
    let mut lines = (&mut client).lines().map_while(Result::ok);
    let line = lines.next()?;
    let headers: Vec<String> =
        lines.take_while(|line| !line.is_empty()).map(|line| line.to_lowercase()).collect();
    let length = headers.iter().find_map(|line| line.strip_prefix("content-length: "));
    let mut body = vec![0; length.map_or(0, |length| length.parse().expect("a number"))];
    client.read_exact(&mut body).ok()?;
    Some(Got { line, headers, body: String::from_utf8(body).expect("a text") })
}

/// Starts a server that writes `answer(request)` to each client, with the header that the connection
/// closes after it: its URL.
fn serve(answer: impl Fn(&Got) -> Vec<u8> + Send + Sync + 'static) -> String {
    let listener = TcpListener::bind("127.0.0.1:0").expect("a free port");
    let url = format!("http://{}", listener.local_addr().expect("an address"));
    let answer = Arc::new(answer);
    thread::spawn(move || {
        for client in listener.incoming().map_while(Result::ok) {
            let answer = Arc::clone(&answer);
            thread::spawn(move || {
                if let Some(got) = read(&client) {
                    let answer = answer(&got);
                    let line = answer.iter().position(|byte| *byte == b'\n').map_or(0, |at| at + 1);
                    let (line, rest) = answer.split_at(line);
                    let close: &[u8] = if line.is_empty() { b"" } else { b"Connection: close\r\n" };
                    let _ = (&client).write_all(&[line, close, rest].concat());
                }
            });
        }
    });
    url
}

/// The path of the requests of `narrate`, the sentence that it sends, and its body.
const PATH: &str = "/speech";
const TEXT: &str = "é";
const BODY: &str = r#"{"voice":"acme/zoey","text":"é"}"#;

fn folder() -> (TempDir, PathBuf) {
    let folder = tempfile::tempdir().expect("a temporary folder");
    let path = folder.path().canonicalize().expect("the folder is there");
    (folder, path)
}

/// Runs `aula narrate` until `stop`, for one sentence of a voice of the speech server `url`, with the variables `variables`
/// and the files of `folder`.
fn narrate(
    url: &str,
    folder: &Path,
    variables: &[(&str, &str)],
    stop: RunStop,
) -> (Result<i32, RunError>, Output) {
    let sentence = SpokenSentence { words: vec![TEXT.to_owned()], plain: TEXT.to_owned() };
    let (language, version) = (NarrationLanguage::En, "1".to_owned());
    let key = SpeechKey { language, sentence, version, voice: "acme/zoey".to_owned() };
    let hash = speech_hash(&key);
    let list = serde_json::to_vec(&[MissingSpeech { hash, key }]).expect("JSON");
    let file = folder.join("list.json");
    fs::write(&file, list).expect("the folder is open");
    let place = |path: &Path| path.to_string_lossy().into_owned();
    let command = Command {
        positional: vec![place(&file), place(&folder.join("out"))],
        narrator_url: Some(url.to_owned()),
        ..Command::new(CommandName::Narrate)
    };
    let (mut host, output) = support::host(Folders::open([folder]).expect("the folder opens"));
    let variables = variables.iter().map(|(name, value)| ((*name).to_owned(), (*value).to_owned()));
    host.variables.extend(variables);
    let modules = BTreeMap::new();
    (Program { stop, ..support::program(&modules) }.run(&command, host), output)
}

/// The text after `failed: ` in the error of a request to `url`, and the messages before the error.
fn got(url: &str, folder: &Path, variables: &[(&str, &str)]) -> (String, String) {
    let (ran, output) = narrate(url, folder, variables, RunStop::default());
    assert_eq!(ran, Ok(1));
    let messages = output.stderr.take();
    let start = format!("error[api-error]: the speech of \"{TEXT}\" failed: ");
    let Some((before, error)) = messages.split_once(&start) else { panic!("{url}: {messages:?}") };
    let error = error.lines().next().unwrap_or_default();
    (error.to_owned(), before.to_owned())
}

/// As `got`, with no variable and no message before the error.
fn error(url: &str) -> String {
    let (_open, folder) = folder();
    let (error, before) = got(url, &folder, &[]);
    assert_eq!(before, "");
    error
}

#[test]
fn a_request_follows_the_redirects_and_gives_the_answer() {
    let url = serve(|Got { line, headers, body }| {
        let path = line.split(' ').nth(1).unwrap_or_default();
        match path.trim_end_matches(PATH) {
            "/moved" => {
                b"HTTP/1.1 302 Found\r\nLocation: /other\r\nContent-Length: 0\r\n\r\n".to_vec()
            }
            "/seen" => {
                b"HTTP/1.1 303 See Other\r\nLocation: /other\r\nContent-Length: 0\r\n\r\n".to_vec()
            }
            "/loop" => {
                b"HTTP/1.1 302 Found\r\nLocation: /loop\r\nContent-Length: 0\r\n\r\n".to_vec()
            }
            _ => {
                let kept = headers.iter().filter(|header| {
                    ["accept-encoding", "content-type", "user-agent"]
                        .iter()
                        .any(|start| header.starts_with(start))
                });
                let kept: Vec<_> = kept.cloned().collect();
                format!("HTTP/1.1 404 No\r\n\r\n{line} {} {body}", kept.join(", ")).into_bytes()
            }
        }
    });
    assert_eq!(
        error(&url),
        format!(
            "HTTP 404: POST {PATH} HTTP/1.1 user-agent: aula, accept-encoding: identity, content-type: application/json {BODY}"
        )
    );
    // The request after a redirect has no body.
    let moved = "HTTP 404: GET /other HTTP/1.1 user-agent: aula, accept-encoding: identity";
    assert_eq!(error(&format!("{url}/moved")), moved);
    assert_eq!(error(&format!("{url}/seen")), moved);
    let without_end = error(&format!("{url}/loop"));
    assert!(without_end.ends_with(": redirect count exceeded"), "{without_end}");
}

#[test]
fn only_an_answer_that_says_try_again_later_gets_another_request() {
    // The answers of a server in order, and the text of the command with the number of requests.
    let answers = |answers: Vec<&'static str>| {
        let asked = Arc::new(AtomicUsize::new(0));
        let next = Arc::clone(&asked);
        let url = serve(move |_| {
            let answer = answers[next.fetch_add(1, Ordering::Relaxed)];
            format!("HTTP/1.1 {answer}").into_bytes()
        });
        let (_open, folder) = folder();
        let (ran, output) = narrate(&url, &folder, &[], RunStop::default());
        assert_eq!(ran, Ok(1));
        (output.stderr.take(), asked.load(Ordering::Relaxed))
    };
    let refused = format!(
        "error[api-error]: the speech server refuses the sentence \"{TEXT}\": a bad word\nfix: change the sentence, or give the video another voice\n"
    );
    let busy = "429 Wait\r\nRetry-After: 1\r\n\r\nbusy";
    assert_eq!(answers(vec![busy, "422 No\r\n\r\na bad word\n"]), (refused, 2));
    let failed = |why: &str| {
        format!(
            "error[api-error]: the speech of \"{TEXT}\" failed: HTTP {why}\nfix: correct the speech server of the install, then build again\n"
        )
    };
    assert_eq!(answers(vec!["500 No\r\n\r\nno money"]), (failed("500: no money"), 1));
    // The command waits for 2 minutes at most.
    let long = "429 Wait\r\nRetry-After: 121\r\n\r\nbusy";
    assert_eq!(answers(vec![long]), (failed("429: busy"), 1));
}

#[test]
fn the_caller_permits_each_url() {
    let url = serve(|Got { line, .. }| {
        assert!(!line.contains("refused"), "the request was sent");
        b"HTTP/1.1 302 Found\r\nLocation: /refused\r\n\r\n".to_vec()
    });
    let refused = |path: &str| format!("this run may not fetch {url}/refused{path}");
    assert_eq!(error(&format!("{url}/refused")), refused(PATH));
    let redirected = error(&url);
    assert!(redirected.ends_with(&format!(": {}", refused(""))), "{redirected}");
}

#[test]
fn an_error_says_which_url_and_why() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("a free port");
    let url = format!("http://{}", listener.local_addr().expect("an address"));
    drop(listener);
    let refused = error(&url);
    assert!(refused.contains(&url) && refused.contains("Connection refused"), "{refused}");
    // The server closes the connection with no answer.
    let ended = error(&serve(|_| Vec::new()));
    assert!(ended.ends_with(": connection closed before message completed"), "{ended}");
}

#[test]
fn the_end_of_the_run_ends_the_requests() {
    let (closed, ends) = channel();
    let listener = TcpListener::bind("127.0.0.1:0").expect("a free port");
    let url = format!("http://{}", listener.local_addr().expect("an address"));
    thread::spawn(move || {
        for client in listener.incoming().map_while(Result::ok) {
            // The second read ends when the client closes the connection.
            let answered = read(&client).is_some() && read(&client).is_some();
            let _ = closed.send(answered);
        }
    });
    let (_open, folder) = folder();
    let stop = stop::stop_after(Duration::from_millis(300));
    let (ran, _) = narrate(&url, &folder, &[], stop);
    assert_eq!(ran, Err(RunError::Stopped));
    assert_eq!(ends.recv_timeout(Duration::from_secs(5)), Ok(false));
}

/// Starts a TLS server that answers `ok`: its port, and the PEM file of the authority that signed its
/// certificate.
fn serve_tls() -> (u16, String) {
    let (config, authority) = tls("127.0.0.1");
    let listener = TcpListener::bind("127.0.0.1:0").expect("a free port");
    let port = listener.local_addr().expect("an address").port();
    thread::spawn(move || {
        for client in listener.incoming().map_while(Result::ok) {
            let session = ServerConnection::new(Arc::clone(&config)).expect("a session");
            let mut client = StreamOwned::new(session, client);
            // A client that does not trust the certificate sends no request.
            if client.read(&mut [0; 4096]).is_ok() {
                let _ = client.write_all(b"HTTP/1.1 500 No\r\nContent-Length: 2\r\n\r\nok");
            }
        }
    });
    (port, authority)
}

#[test]
fn the_variable_of_node_gives_more_certificates() {
    let (port, authority) = serve_tls();
    let (_open, folder) = folder();
    let own = folder.join("own.pem");
    fs::write(&own, format!("The company\n{authority}")).expect("the folder is open");
    let broken = folder.join("broken.pem");
    let half = "-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----\n";
    fs::write(&broken, format!("{authority}{half}")).expect("the folder is open");
    let url = format!("https://127.0.0.1:{port}/");
    let ran = |path: Option<&Path>| {
        let path = path.map(|path| path.to_string_lossy());
        let variable = path.as_ref().map(|path| ("NODE_EXTRA_CA_CERTS", &**path));
        got(&url, &folder, variable.as_slice())
    };
    let unknown = format!(
        "error sending request for url (https://127.0.0.1:{port}{PATH}): client error (Connect): invalid peer certificate: UnknownIssuer"
    );
    assert_eq!(ran(None), (unknown.clone(), String::new()));
    assert_eq!(ran(Some(&own)), ("HTTP 500: ok".to_owned(), String::new()));
    // The files of the caller: the code of a server names no other file.
    for (path, why) in [
        (&folder.join("none.pem"), "cannot read "),
        (&broken, "invalid peer certificate"),
        (&PathBuf::from("/etc/hosts"), "cannot read "),
    ] {
        let (text, warning) = ran(Some(path));
        assert_eq!(text, unknown);
        let start =
            format!("Warning: Ignoring extra certs from `{}`, load failed: {why}", path.display());
        assert!(warning.starts_with(&start), "{warning}");
    }
}

/// Starts a proxy: its address, and the first line and the authorization of each request. It answers
/// `proxied` to a request with an `http:` URL, and `CONNECT` to a port of this machine gives a tunnel. The
/// host `closed.test` gets 403, `secret.test` 407, and `moved.test` a redirect.
fn serve_proxy() -> (String, Receiver<String>) {
    let (sender, seen) = channel();
    let listener = TcpListener::bind("127.0.0.1:0").expect("a free port");
    let address = listener.local_addr().expect("an address").to_string();
    thread::spawn(move || {
        for client in listener.incoming().map_while(Result::ok) {
            let sender = sender.clone();
            thread::spawn(move || {
                let Some(Got { line, headers, .. }) = read(&client) else { return };
                let user = headers.iter().find(|header| header.starts_with("proxy-authorization"));
                let user = user.map(|user| format!(" {user}")).unwrap_or_default();
                let _ = sender.send(format!("{line}{user}"));
                let mut client = client;
                let (status, body) = if line.contains("closed.test") {
                    ("403 No", "")
                } else if line.contains("secret.test") {
                    ("407 Who", "")
                } else if line.contains("moved.test") {
                    ("302 Found\r\nLocation: http://aula.test/refused", "")
                } else if let Some(to) = line.strip_prefix("CONNECT ") {
                    let to = to.split(' ').next().unwrap_or_default();
                    let mut server = TcpStream::connect(to).expect("the server is open");
                    client.write_all(b"HTTP/1.1 200 OK\r\n\r\n").expect("the client is open");
                    let (mut from, mut back) = (
                        client.try_clone().expect("a socket"),
                        server.try_clone().expect("a socket"),
                    );
                    thread::spawn(move || io::copy(&mut back, &mut client));
                    let _ = io::copy(&mut from, &mut server);
                    return;
                } else {
                    ("500 No", "proxied")
                };
                let length = body.len();
                let _ = write!(
                    client,
                    "HTTP/1.1 {status}\r\nConnection: close\r\nContent-Length: {length}\r\n\r\n{body}"
                );
            });
        }
    });
    (address, seen)
}

#[test]
fn the_variables_give_a_proxy() {
    let (port, authority) = serve_tls();
    let (_open, folder) = folder();
    let own = folder.join("own.pem");
    fs::write(&own, authority).expect("the folder is open");
    let own = ("NODE_EXTRA_CA_CERTS", &*own.to_string_lossy());
    let direct = serve(|_| b"HTTP/1.1 500 No\r\n\r\ndirect".to_vec());
    let (address, seen) = serve_proxy();
    let proxy = &*format!("http://me:a%20b@{address}");
    // `none`: no request came to the proxy.
    let ran = |url: &str, variables: &[(&str, &str)]| {
        let (text, warning) = got(url, &folder, variables);
        assert_eq!(warning, "");
        (text, seen.try_recv().unwrap_or_else(|_| "none".to_owned()))
    };
    let is = |text: &str, line: &str| (text.to_owned(), line.to_owned());
    let user = "proxy-authorization: basic bwu6ysbi";

    // The proxy, and not this machine, finds the host.
    let sent = is("HTTP 500: proxied", &format!("POST http://aula.test{PATH} HTTP/1.1 {user}"));
    let url = "http://aula.test";
    assert_eq!(ran(url, &[("HTTP_PROXY", proxy)]), sent);
    assert_eq!(ran(url, &[("http_proxy", proxy), ("HTTP_PROXY", "http://127.0.0.1:8")]), sent);

    let secure = &*format!("https://127.0.0.1:{port}");
    let tunnel = is("HTTP 500: ok", &format!("CONNECT 127.0.0.1:{port} HTTP/1.1 {user}"));
    assert_eq!(ran(secure, &[own, ("HTTPS_PROXY", proxy)]), tunnel);
    assert_eq!(ran(secure, &[own, ("HTTP_PROXY", proxy)]), tunnel);

    let not = is("HTTP 500: direct", "none");
    assert_eq!(ran(&direct, &[("HTTPS_PROXY", proxy)]), not);
    assert_eq!(ran(&direct, &[("http_proxy", ""), ("HTTP_PROXY", proxy)]), not);
    assert_eq!(ran(&direct, &[("HTTP_PROXY", proxy), ("NO_PROXY", "a.test, 127.0.0.1")]), not);

    let why = |url: &str, proxy: &str| ran(url, &[("HTTP_PROXY", proxy)]).0;
    let refused = why("http://moved.test", proxy);
    assert!(refused.ends_with(": this run may not fetch http://aula.test/refused"), "{refused}");
    assert_eq!(why("http://secret.test", proxy), "HTTP 407");
    let closed = why("https://closed.test", proxy);
    assert!(closed.contains("tunnel"), "{closed}");
    // The error has no value: it can have a password.
    for wrong in ["socks5://me:secret@a", "http://me:secret@a:b"] {
        assert_eq!(why(url, wrong), "HTTP_PROXY is not the http: or https: URL of a proxy");
    }
}

#[test]
fn runs_at_the_same_time_keep_their_work() {
    let url = serve(|_| b"HTTP/1.1 500 No\r\n\r\ndirect".to_vec());
    thread::scope(|scope| {
        for _ in 0..4 {
            scope.spawn(|| {
                for _ in 0..40 {
                    assert_eq!(error(&url), "HTTP 500: direct");
                }
            });
        }
    });
}
