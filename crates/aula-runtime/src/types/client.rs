//! The process of `tsc`, and the messages to it: JSON-RPC on its stdin and stdout, each message after its length.
//! While `tsc` works on a request, it asks for the files that it needs, and the client answers with those of the run that
//! asks.

use std::collections::HashMap;
use std::io::{self, BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use super::reader::Reader;
use crate::lock;

/// What `tsc` asks the client for. It writes and removes no file.
const CALLBACKS: &str = "--callbacks=writeFile:error,removeFile:error,readFile,fileExists,directoryExists,getAccessibleEntries,realpath,stat";

/// The most processes of `tsc` that stay open. More are open only while the runs use them.
const MOST_UNUSED: usize = 10;

/// The `tsc` of each project and the time of its last use, by the folder of the project. It stays open for the next runs.
#[derive(Default)]
pub struct Open(Mutex<ByFolder>);

type ByFolder = HashMap<PathBuf, (Arc<Tsc>, Instant)>;

impl Open {
    /// The `tsc` of the project `folder`: the open one, or a new one of the program `tsc`.
    pub fn of(&self, folder: &Path, tsc: &Path) -> io::Result<Arc<Tsc>> {
        let mut open = lock(&self.0);
        let one = match open.get(folder) {
            Some((one, _)) => Arc::clone(one),
            None => Arc::new(Tsc::start(tsc, folder)?),
        };
        open.insert(folder.to_owned(), (Arc::clone(&one), Instant::now()));
        trim(&mut open);
        Ok(one)
    }

    /// A run lets go of `tsc` now: its time without use starts. A `tsc` that ended does not come back.
    pub fn used(&self, tsc: &Arc<Tsc>) {
        let mut open = lock(&self.0);
        if let Some((_, used)) = open.values_mut().find(|(one, _)| Arc::ptr_eq(one, tsc)) {
            *used = Instant::now();
        }
    }

    /// Ends `tsc`, which failed. The next run of its project starts a new one.
    pub fn end(&self, tsc: &Arc<Tsc>) {
        tsc.end();
        let mut open = lock(&self.0);
        open.retain(|_, (one, _)| !Arc::ptr_eq(one, tsc));
    }

    /// Ends each `tsc` that no run used for `unused`, and those over [`MOST_UNUSED`].
    pub fn end_unused(&self, unused: Duration) {
        let mut open = lock(&self.0);
        open.retain(|_, (one, used)| Arc::strong_count(one) > 1 || used.elapsed() < unused);
        trim(&mut open);
    }
}

/// Ends the `tsc` whose last use is the oldest, until [`MOST_UNUSED`] are open. One that a run uses stays.
fn trim(open: &mut ByFolder) {
    while open.len() > MOST_UNUSED {
        let unused = open.iter().filter(|(_, (one, _))| Arc::strong_count(one) == 1);
        let Some((folder, _)) = unused.min_by_key(|(_, (_, used))| *used) else { return };
        let folder = folder.clone();
        open.remove(&folder);
    }
}

/// A process of `tsc`. The drop ends it. It also ends when its stdin closes: at any end of this process.
pub struct Tsc {
    child: Mutex<Child>,
    client: Mutex<Client>,
    /// The first check of the project makes it.
    pub base: Mutex<Option<Arc<Base>>>,
}

/// What each program in a `tsc` starts from: the files that do not change while it is open.
pub struct Base {
    /// The parsed types of the language and of the packages of aula. It has no file of the project.
    pub snapshot: Value,
    /// The options of the compiler.
    pub options: Value,
    /// The file with the types of each package of aula, for an import of the package.
    pub provided: Vec<Value>,
}

impl Drop for Tsc {
    fn drop(&mut self) {
        self.end();
    }
}

impl Tsc {
    fn start(tsc: &Path, folder: &Path) -> io::Result<Self> {
        let mut child = Command::new(tsc)
            .args(["--api", "--async", "--useCaseSensitiveFileNames=true", CALLBACKS, "--cwd"])
            .arg(folder)
            // It has no use for the variables of the person or of the server.
            .env_clear()
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()?;
        let pipes = child.stdin.take().zip(child.stdout.take());
        let (input, output) = pipes.ok_or_else(|| io::Error::other("tsc has no pipes"))?;
        let client = Client { input, output: BufReader::new(output), last: 0 };
        Ok(Self { child: Mutex::new(child), client: Mutex::new(client), base: Mutex::default() })
    }

    /// The answer to the request `method`, with the files of `reader`. The runs take turns: one request at a time.
    pub fn ask<T: DeserializeOwned>(
        &self,
        reader: &mut Reader,
        method: &str,
        params: &impl Serialize,
    ) -> Result<T, String> {
        let mut client = self.client.lock().map_err(|error| error.to_string())?;
        client
            .ask(reader, method, params)
            .and_then(|answer| Ok(serde_json::from_value(answer)?))
            .map_err(|error| format!("the check of the types failed in {method}: {error}"))
    }

    /// Ends the process: a run that waits for an answer gets an error.
    fn end(&self) {
        let mut child = lock(&self.child);
        let _ = child.kill();
        let _ = child.wait();
    }
}

/// The messages to `tsc`.
struct Client {
    input: ChildStdin,
    output: BufReader<ChildStdout>,
    /// The id of the last request.
    last: u32,
}

/// A message of `tsc`: a request of a file with `method`, or the answer to a request.
#[derive(Deserialize)]
struct Message {
    id: Option<Value>,
    method: Option<String>,
    #[serde(default)]
    params: Value,
    #[serde(default)]
    result: Value,
    error: Option<Value>,
}

impl Client {
    fn ask(
        &mut self,
        reader: &mut Reader,
        method: &str,
        params: &impl Serialize,
    ) -> io::Result<Value> {
        self.last += 1;
        let id = Value::from(self.last);
        self.send(&json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params }))?;
        loop {
            let Message { id: of, method, params, result, error } = self.message()?;
            match (method, of) {
                (Some(method), Some(of)) => {
                    let answer = reader.answer(&method, &params);
                    self.send(&json!({ "jsonrpc": "2.0", "id": of, "result": answer }))?;
                }
                (None, of) if of.as_ref() == Some(&id) => {
                    return match error {
                        Some(error) => Err(io::Error::other(error.to_string())),
                        None => Ok(result),
                    };
                }
                _ => {}
            }
        }
    }

    fn send(&mut self, message: &Value) -> io::Result<()> {
        let body = message.to_string();
        let whole = format!("Content-Length: {}\r\n\r\n{body}", body.len());
        self.input.write_all(whole.as_bytes())
    }

    fn message(&mut self) -> io::Result<Message> {
        let mut length = 0;
        loop {
            let mut line = String::new();
            if self.output.read_line(&mut line)? == 0 {
                return Err(io::Error::other("tsc ended"));
            }
            if line == "\r\n" {
                break;
            }
            if let Some(value) = line.strip_prefix("Content-Length:") {
                length = value.trim().parse().map_err(io::Error::other)?;
            }
        }
        let mut body = vec![0; length];
        self.output.read_exact(&mut body)?;
        Ok(serde_json::from_slice(&body)?)
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Weak;

    use super::*;

    /// A program that stays open and does not answer.
    const STAYS_OPEN: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/support/no-errors-tsc.sh");

    const LONG: Duration = Duration::from_secs(600);

    /// The start of a run of project `number`.
    fn start(open: &Open, number: usize) -> Arc<Tsc> {
        // The process starts in the folder of the test: this one is only an argument.
        open.of(Path::new(&number.to_string()), Path::new(STAYS_OPEN)).expect("the program starts")
    }

    /// The end of a run that used `tsc`.
    fn end(open: &Open, tsc: Arc<Tsc>) {
        open.used(&tsc);
        drop(tsc);
    }

    /// The projects with an open process.
    fn projects(open: &Open) -> Vec<usize> {
        let mut found: Vec<usize> = lock(&open.0)
            .keys()
            .map(|folder| folder.to_str().and_then(|name| name.parse().ok()).expect("a number"))
            .collect();
        found.sort_unstable();
        found
    }

    #[test]
    fn the_projects_used_last_keep_their_process() {
        let open = Open::default();
        let mut processes: Vec<Weak<Tsc>> = vec![];
        for number in 1..=11 {
            let tsc = start(&open, number);
            processes.push(Arc::downgrade(&tsc));
            end(&open, tsc);
        }
        assert_eq!(projects(&open), Vec::from_iter(2..=11));
        // The drop of a `Tsc` ends its process.
        assert!(processes[0].upgrade().is_none(), "nothing has the first process");

        end(&open, start(&open, 2));
        end(&open, start(&open, 12));
        assert_eq!(projects(&open), [2, 4, 5, 6, 7, 8, 9, 10, 11, 12], "project 2 was used again");
    }

    #[test]
    fn the_last_use_is_the_end_of_the_longest_run() {
        let open = Open::default();
        let long = start(&open, 1);
        for number in 2..=10 {
            end(&open, start(&open, number));
        }
        end(&open, long);
        end(&open, start(&open, 11));
        assert_eq!(projects(&open), [1, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    }

    #[test]
    fn a_process_that_a_run_uses_stays_open() {
        let open = Open::default();
        let runs: Vec<_> = (1..=11).map(|number| start(&open, number)).collect();
        open.end_unused(Duration::ZERO);
        assert_eq!(projects(&open), Vec::from_iter(1..=11));
        for tsc in runs {
            end(&open, tsc);
        }
        open.end_unused(LONG);
        assert_eq!(projects(&open), Vec::from_iter(2..=11));
    }

    #[test]
    fn a_process_that_failed_does_not_come_back() {
        let open = Open::default();
        let failed = start(&open, 1);
        open.end(&failed);
        end(&open, failed);
        assert_eq!(projects(&open), [0; 0]);
    }
}
