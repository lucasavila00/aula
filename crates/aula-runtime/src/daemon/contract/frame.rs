//! A message on a stream: its length in 4 bytes, little endian, then its JSON.

use std::io::{self, ErrorKind, Read, Write};

use aula_diagnostic::{MEGABYTE, file_size};
use serde::Serialize;
use serde::de::DeserializeOwned;

/// The largest message in bytes. A longer length is a defect or another program.
const MOST: u64 = 64 * MEGABYTE;

/// The error of a message that is larger than [`MOST`].
fn too_large() -> io::Error {
    let text = format!("the message is larger than {}", file_size(MOST));
    io::Error::new(ErrorKind::InvalidData, text)
}

/// Writes `message`.
///
/// # Errors
///
/// The write fails, or the message is larger than `MOST`.
pub fn write(to: &mut impl Write, message: &impl Serialize) -> io::Result<()> {
    let body = serde_json::to_vec(message)?;
    if body.len() as u64 > MOST {
        return Err(too_large());
    }
    let length = u32::try_from(body.len()).map_err(io::Error::other)?;
    let mut whole = length.to_le_bytes().to_vec();
    whole.extend(body);
    to.write_all(&whole)
}

/// Reads one message. `None`: the other side closed the stream before a message.
///
/// # Errors
///
/// The read fails, the stream ends in a message (`ErrorKind::UnexpectedEof`), or the bytes are no message
/// (`ErrorKind::InvalidData`).
pub fn read<T: DeserializeOwned>(from: &mut impl Read) -> io::Result<Option<T>> {
    let mut length = [0; 4];
    loop {
        match from.read(&mut length[..1]) {
            Ok(0) => return Ok(None),
            Ok(_) => break,
            Err(error) if error.kind() == ErrorKind::Interrupted => {}
            Err(error) => return Err(error),
        }
    }
    from.read_exact(&mut length[1..])?;
    let length = u32::from_le_bytes(length);
    if u64::from(length) > MOST {
        return Err(too_large());
    }
    let mut body = vec![0; length as usize];
    from.read_exact(&mut body)?;
    serde_json::from_slice(&body)
        .map(Some)
        .map_err(|error| io::Error::new(ErrorKind::InvalidData, error))
}

#[cfg(test)]
mod tests {
    use std::num::NonZeroU32;

    use super::*;
    use crate::Env;
    use crate::command::{Command, CommandName};
    use crate::daemon::contract::{Answer, CommandRun, DaemonRequest, Stream};

    fn run() -> DaemonRequest {
        DaemonRequest::Run(Box::new(CommandRun {
            command: Command::new(CommandName::Draw),
            args: vec!["draw".to_owned(), "a.png".to_owned()],
            env: Env {
                cwd: "/work".to_owned(),
                temp: "/tmp".to_owned(),
                cache: "/home/a/cache".into(),
                config: "/home/a/config.jsonc".into(),
                extra_certificates: None,
                terminal: true,
                variables: [("NAME".to_owned(), "é\n".to_owned())].into(),
            },
            umask: 0o022,
            stdin: Some("export default 1;".to_owned()),
            sandbox: false,
            max_memory: 1 << 30,
            speech_requests_at_once: NonZeroU32::MIN,
        }))
    }

    #[test]
    fn the_messages_come_in_their_order() {
        let mut stream = Vec::new();
        let output = Answer::Out { to: Stream::Stderr, text: "é".to_owned() };
        write(&mut stream, &run()).expect("a write");
        write(&mut stream, &output).expect("a write");
        let mut stream = &stream[..];
        assert_eq!(read(&mut stream).expect("a read"), Some(run()));
        assert_eq!(read(&mut stream).expect("a read"), Some(output));
        assert_eq!(read::<Answer>(&mut stream).expect("a read"), None);
    }

    #[test]
    fn a_stream_with_no_whole_message_is_an_error() {
        let kind =
            |mut bytes: &[u8]| read::<DaemonRequest>(&mut bytes).expect_err("no message").kind();
        let mut whole = Vec::new();
        write(&mut whole, &run()).expect("a write");
        assert_eq!(kind(&whole[..2]), ErrorKind::UnexpectedEof);
        assert_eq!(kind(&whole[..whole.len() - 1]), ErrorKind::UnexpectedEof);
        assert_eq!(kind(&[2, 0, 0, 0, b'{', b'}']), ErrorKind::InvalidData);
        assert_eq!(kind(&[255; 8]), ErrorKind::InvalidData);
    }
}
