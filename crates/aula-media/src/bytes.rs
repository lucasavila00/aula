//! Reads of the numbers in the header of a file. A read past the end of the file is an error.

pub(crate) fn bytes<const N: usize>(b: &[u8], at: usize) -> Result<[u8; N], String> {
    let bytes = b.get(at..).and_then(|rest| rest.first_chunk());
    bytes.copied().ok_or_else(|| "is cut short in its header".to_string())
}

pub(crate) fn byte(b: &[u8], at: usize) -> Result<u8, String> {
    bytes(b, at).map(u8::from_be_bytes)
}

pub(crate) fn be16(b: &[u8], at: usize) -> Result<u16, String> {
    bytes(b, at).map(u16::from_be_bytes)
}

pub(crate) fn be32(b: &[u8], at: usize) -> Result<u32, String> {
    bytes(b, at).map(u32::from_be_bytes)
}

pub(crate) fn be64(b: &[u8], at: usize) -> Result<u64, String> {
    bytes(b, at).map(u64::from_be_bytes)
}

pub(crate) fn le16(b: &[u8], at: usize) -> Result<u16, String> {
    bytes(b, at).map(u16::from_le_bytes)
}

pub(crate) fn le32(b: &[u8], at: usize) -> Result<u32, String> {
    bytes(b, at).map(u32::from_le_bytes)
}

/// True when `b` has `part` at `at`.
pub(crate) fn has_at(b: &[u8], at: usize, part: &[u8]) -> bool {
    b.get(at..).is_some_and(|rest| rest.starts_with(part))
}
