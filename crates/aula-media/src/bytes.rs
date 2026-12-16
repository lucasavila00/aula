//! Reads of a file's bytes past whose end a byte is 0, as the headers are read.

/// The byte at `at`, or 0 past the end.
pub(crate) fn byte(b: &[u8], at: usize) -> u32 {
    b.get(at).map_or(0, |&x| u32::from(x))
}

/// The `n` bytes at `at` as text (one char for each byte), cut at the end.
pub(crate) fn ascii(b: &[u8], at: usize, n: usize) -> String {
    let end = at.saturating_add(n).min(b.len());
    b.get(at..end).unwrap_or(&[]).iter().map(|&x| char::from(x)).collect()
}

pub(crate) fn be16(b: &[u8], at: usize) -> u32 {
    (byte(b, at) << 8) | byte(b, at + 1)
}

pub(crate) fn be32(b: &[u8], at: usize) -> u64 {
    u64::from(be16(b, at)) * 65536 + u64::from(be16(b, at + 2))
}

pub(crate) fn be64(b: &[u8], at: usize) -> u64 {
    (be32(b, at) << 32) | be32(b, at + 4)
}

pub(crate) fn le16(b: &[u8], at: usize) -> u32 {
    byte(b, at) | (byte(b, at + 1) << 8)
}

pub(crate) fn le24(b: &[u8], at: usize) -> u32 {
    le16(b, at) | (byte(b, at + 2) << 16)
}

pub(crate) fn le32(b: &[u8], at: usize) -> u64 {
    u64::from(le16(b, at)) | (u64::from(le16(b, at + 2)) << 16)
}

/// True when `b` starts with `head`.
pub(crate) fn starts(b: &[u8], head: &[u8]) -> bool {
    b.starts_with(head)
}
