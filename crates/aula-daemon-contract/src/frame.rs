//! A message on a stream: its length in 4 bytes, little endian, then its JSON.

use std::io::{self, ErrorKind, Read, Write};

use serde::Serialize;
use serde::de::DeserializeOwned;

/// The largest message in bytes. A longer length is a defect or another program.
const MOST: usize = 64 << 20;

/// Writes `message`.
///
/// # Errors
///
/// The write fails, or the message is larger than 64 MiB.
pub fn write(to: &mut impl Write, message: &impl Serialize) -> io::Result<()> {
    let body = serde_json::to_vec(message)?;
    if body.len() > MOST {
        return Err(io::Error::new(ErrorKind::InvalidData, "the message is larger than 64 MiB"));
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
    let length = u32::from_le_bytes(length) as usize;
    if length > MOST {
        return Err(io::Error::new(ErrorKind::InvalidData, "the message is larger than 64 MiB"));
    }
    let mut body = vec![0; length];
    from.read_exact(&mut body)?;
    serde_json::from_slice(&body)
        .map(Some)
        .map_err(|error| io::Error::new(ErrorKind::InvalidData, error))
}
