//! The process of `tsc`, and the messages to it: JSON-RPC on its stdin and stdout, each message after its length.
//! While `tsc` works on a request, it asks for the files that it needs, and the client answers.

use std::io::{self, BufRead, BufReader, Read, Write};
use std::path::Path;
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};
use std::sync::{Mutex, PoisonError};

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use super::reader::Reader;

/// What `tsc` asks the client for. It writes and removes no file.
const CALLBACKS: &str = "--callbacks=writeFile:error,removeFile:error,readFile,fileExists,directoryExists,getAccessibleEntries,realpath,stat";

/// The process of `tsc`. It also ends when its stdin closes: at any end of this process.
pub struct Tsc(Mutex<Child>);

impl Tsc {
    /// Starts the program `tsc` for the project in the folder `root`.
    pub fn start(tsc: &Path, root: &Path, reader: Reader) -> io::Result<(Self, Client)> {
        let mut child = Command::new(tsc)
            .args(["--api", "--async", "--useCaseSensitiveFileNames=true", CALLBACKS, "--cwd"])
            .arg(root)
            // It has no use for the variables of the person or of the server.
            .env_clear()
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()?;
        let pipes = child.stdin.take().zip(child.stdout.take());
        let (input, output) = pipes.ok_or_else(|| io::Error::other("tsc has no pipes"))?;
        let client = Client { input, output: BufReader::new(output), last: 0, reader };
        Ok((Self(Mutex::new(child)), client))
    }

    /// Ends the process: the client gets an error.
    pub fn end(&self) {
        let mut child = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        let _ = child.kill();
        let _ = child.wait();
    }
}

/// The messages to `tsc`.
pub struct Client {
    input: ChildStdin,
    output: BufReader<ChildStdout>,
    /// The id of the last request.
    last: u32,
    pub reader: Reader,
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
    /// The answer of `tsc` to the request `method`.
    pub fn ask<T: DeserializeOwned>(
        &mut self,
        method: &str,
        params: &impl Serialize,
    ) -> Result<T, String> {
        self.asked(method, params)
            .and_then(|answer| Ok(serde_json::from_value(answer)?))
            .map_err(|error| format!("the check of the types failed in {method}: {error}"))
    }

    fn asked(&mut self, method: &str, params: &impl Serialize) -> io::Result<Value> {
        self.last += 1;
        let id = Value::from(self.last);
        self.send(&json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params }))?;
        loop {
            let Message { id: of, method, params, result, error } = self.message()?;
            match (method, of) {
                (Some(method), Some(of)) => {
                    let answer = self.reader.answer(&method, &params);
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
