//! The opening of a project: the notice of a later version of aula. The server of this test answers in place of npm.

use std::collections::BTreeMap;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpListener;
use std::sync::Arc;
use std::sync::atomic::{AtomicU32, Ordering};
use std::{env, fs, process, thread};

use crate::support;
use crate::tls::tls;
use aula_command::{Command, CommandName};
use aula_runtime::Folders;
use rustls::{ServerConnection, StreamOwned};

/// Starts a proxy that is also the server of npm: its URL, the number of its requests, and the PEM file of its authority.
fn serve_npm() -> (String, Arc<AtomicU32>, String) {
    let (config, authority) = tls("registry.npmjs.org");
    let listener = TcpListener::bind("127.0.0.1:0").expect("a free port");
    let url = format!("http://{}", listener.local_addr().expect("an address"));
    let count = Arc::new(AtomicU32::new(0));
    let requests = Arc::clone(&count);
    thread::spawn(move || {
        for mut client in listener.incoming().map_while(Result::ok) {
            let lines = BufReader::new(&client).lines().map_while(Result::ok);
            let lines: Vec<String> = lines.take_while(|line| !line.is_empty()).collect();
            assert!(lines[0].starts_with("CONNECT registry.npmjs.org:443 "), "{lines:?}");
            client.write_all(b"HTTP/1.1 200 OK\r\n\r\n").expect("the client is open");
            let session = ServerConnection::new(Arc::clone(&config)).expect("a session");
            let mut client = StreamOwned::new(session, client);
            let mut request = [0; 4096];
            let length = client.read(&mut request).expect("a request");
            let request = String::from_utf8_lossy(&request[..length]);
            assert!(request.starts_with("GET /@beff/aula-cli/latest HTTP/1.1"), "{request}");
            requests.fetch_add(1, Ordering::SeqCst);
            let answer = r#"{"name":"@beff/aula-cli","version":"9.0.0"}"#;
            let head = format!("HTTP/1.1 200 OK\r\nContent-Length: {}\r\n\r\n", answer.len());
            client.write_all(format!("{head}{answer}").as_bytes()).expect("the client is open");
        }
    });
    (url, count, authority)
}

/// The first command asks npm. The next one says that the program is out of date, after its other output, and does not ask.
#[test]
fn npm_is_asked_one_time_and_the_next_command_says_it() {
    let folder = env::temp_dir().join(format!("aula-runtime-update-{}", process::id()));
    fs::create_dir_all(folder.join("node_modules/@beff/aula")).expect("a folder");
    let folder = folder.canonicalize().expect("the folder is there");
    fs::write(folder.join("node_modules/@beff/aula/package.json"), r#"{ "version": "1.0.0" }"#)
        .expect("a file");
    let (proxy, requests, authority) = serve_npm();
    let own = folder.join("own.pem");
    fs::write(&own, authority).expect("a file");
    for (name, text) in [
        (
            "aula.json",
            r#"{ "theme": "./index.ts", "language": "en", "title": "All", "playlists": [{ "id": "all", "title": "All", "videos": [{ "id": "v", "title": "V", "music": false, "theme": "index.ts", "thumbnail": "index.ts", "chapters": [] }] }] }"#,
        ),
        ("index.ts", "export default {};\n"),
    ] {
        fs::write(folder.join(name), text).expect("a file");
    }
    // The code waits for the answer of npm: a command does not.
    let main = "export const provided = {};
        const { setTimeout } = globalThis;
        export async function serve(declared, host) {
            for (let left = 1000; left > 0 && !host.project.exists('node_modules/.cache/aula/update.json'); left--)
                await new Promise((resolve) => setTimeout(resolve, 5));
            const left = [{ severity: 'error', message: 'the command', stack: [], related: [] }];
            return async () => ({ value: { _tag: 'Left', left }, last: false });
        }";
    let modules = BTreeMap::from([("main.js".to_owned(), main.to_owned().into())]);
    let out = env::temp_dir().join(format!("aula-runtime-update-out-{}", process::id()));
    fs::create_dir(&out).expect("a folder");
    let out = out.canonicalize().expect("the folder is there");
    let ended = |name: CommandName| {
        let folders = Folders::open([&folder, &out]).expect("the folders open");
        let (mut host, output) = support::host(folders);
        host.cwd = folder.to_string_lossy().into_owned();
        host.variables.extend([
            ("HTTPS_PROXY".to_owned(), proxy.clone()),
            ("NODE_EXTRA_CA_CERTS".to_owned(), own.to_string_lossy().into_owned()),
        ]);
        let positional = match name {
            CommandName::BuildCloud => vec![out.to_string_lossy().into_owned()],
            _ => vec![],
        };
        let command = Command { positional, ..Command::new(name) };
        (support::program(&modules).run(&command, host), output.stderr.take())
    };
    let ran = |name: CommandName| {
        let (code, messages) = ended(name);
        assert_eq!(code, Ok(1));
        messages
    };
    let own = "error: the command\n";
    let outdated = "aula 1.0.0 is out of date: 9.0.0 is the latest. Run npx -y @beff/aula-cli@latest install and read the changelogs.\n";
    let messages = ran(CommandName::Check);
    assert!(messages.ends_with(own), "{messages}");
    let messages = ran(CommandName::Check);
    assert!(messages.ends_with(&format!("{own}{outdated}")), "{messages}");
    fs::remove_file(folder.join("aula.json")).expect("the file goes");
    let messages = ran(CommandName::Check);
    assert!(messages.contains("no-aula-json") && messages.ends_with(outdated), "{messages}");
    // The output of `build-cloud` is for a server, and its result has the error.
    let (code, messages) = ended(CommandName::BuildCloud);
    assert_eq!(code, Ok(0));
    assert!(messages.contains("no-aula-json") && !messages.contains(outdated), "{messages}");
    assert_eq!(requests.load(Ordering::SeqCst), 1);
    fs::remove_dir_all(folder).expect("the folder goes");
    fs::remove_dir_all(out).expect("the folder goes");
}
