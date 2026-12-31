//! The pkt-lines of git's protocol (gitprotocol-common): each line has its length first, in 4
//! hexadecimal digits. `0000` (a flush) ends a list.

use std::io;

use tokio::io::{AsyncRead, AsyncReadExt};

/// The end of a list of pkt-lines.
pub(crate) const FLUSH: &[u8] = b"0000";
/// The most bytes of data in one line of the side band `side-band-64k`.
const BAND_DATA: usize = 65515;

/// One pkt-line of `payload`.
pub(crate) fn pkt(payload: &[u8]) -> Vec<u8> {
    let mut line = format!("{:04x}", payload.len() + 4).into_bytes();
    line.extend_from_slice(payload);
    line
}

/// The band of the side band with the report.
pub(crate) const REPORT: u8 = 1;
/// The band of the side band with the text that git shows with `remote:` before each line.
pub(crate) const TEXT: u8 = 2;

/// `data` in the band `number` of the side band.
pub(crate) fn band(number: u8, data: &[u8]) -> Vec<u8> {
    let mut out = Vec::new();
    for part in data.chunks(BAND_DATA) {
        out.extend(pkt(&[&[number], part].concat()));
    }
    out
}

/// The length that the 4 digits of `head` give: 0 for a flush.
fn length(head: &[u8]) -> io::Result<usize> {
    std::str::from_utf8(head)
        .ok()
        .and_then(|digits| usize::from_str_radix(digits, 16).ok())
        .filter(|&length| length == 0 || length >= 4)
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidData, "not a pkt-line"))
}

/// The next pkt-line of `from` with its 4 digits, or `None` at the end.
pub(crate) async fn read_line(from: &mut (impl AsyncRead + Unpin)) -> io::Result<Option<Vec<u8>>> {
    let mut line = vec![0; 4];
    if from.read(&mut line[..1]).await? == 0 {
        return Ok(None);
    }
    from.read_exact(&mut line[1..]).await?;
    let length = length(&line)?;
    if length > 4 {
        line.resize(length, 0);
        from.read_exact(&mut line[4..]).await?;
    }
    Ok(Some(line))
}

/// The payload of each pkt-line of `bytes`, with no flush.
pub(crate) fn payloads(mut bytes: &[u8]) -> io::Result<Vec<&[u8]>> {
    let mut out = Vec::new();
    while !bytes.is_empty() {
        let short = || io::Error::new(io::ErrorKind::UnexpectedEof, "a pkt-line is not complete");
        let length = length(bytes.get(..4).ok_or_else(short)?)?;
        if length > 0 {
            out.push(bytes.get(4..length).ok_or_else(short)?);
        }
        bytes = &bytes[length.max(4)..];
    }
    Ok(out)
}
