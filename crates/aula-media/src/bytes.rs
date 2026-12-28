//! Reads of the numbers in the header of a file. A read past the end of the file is an error.

use std::cell::RefCell;
use std::io::{self, Read, Seek, SeekFrom};

/// The bytes of a file, at any place in it.
pub(crate) trait Bytes {
    fn len(&self) -> usize;

    /// Puts the bytes from `at` in `to`. False: they are not all in the file.
    fn fill(&self, at: usize, to: &mut [u8]) -> bool;

    fn get(&self, at: usize) -> Option<u8> {
        let mut one = [0];
        self.fill(at, &mut one).then_some(one[0])
    }
}

impl Bytes for [u8] {
    fn len(&self) -> usize {
        self.len()
    }
    fn fill(&self, at: usize, to: &mut [u8]) -> bool {
        let from = self.get(at..).and_then(|rest| rest.get(..to.len()));
        from.map(|from| to.copy_from_slice(from)).is_some()
    }
}

/// The bytes of a [`View`] that are in memory.
const PAGE: usize = 1 << 16;

/// A file that is read in parts: it has one page of the file in memory.
pub(crate) struct View<R> {
    len: usize,
    page: RefCell<Page<R>>,
}

struct Page<R> {
    file: R,
    start: usize,
    bytes: Vec<u8>,
    /// The first error of a read. The bytes of that read are then not in the file.
    error: Option<io::Error>,
}

impl<R: Read + Seek> Page<R> {
    fn load(&mut self, at: usize) -> io::Result<()> {
        self.bytes.clear();
        self.start = at;
        self.file.seek(SeekFrom::Start(at as u64))?;
        self.file.by_ref().take(PAGE as u64).read_to_end(&mut self.bytes)?;
        if self.bytes.is_empty() { Err(io::ErrorKind::UnexpectedEof.into()) } else { Ok(()) }
    }

    fn fill(&mut self, mut at: usize, mut to: &mut [u8]) -> io::Result<()> {
        while !to.is_empty() {
            if !(self.start..self.start + self.bytes.len()).contains(&at) {
                self.load(at)?;
            }
            let from = &self.bytes[at - self.start..];
            let count = from.len().min(to.len());
            let (now, rest) = to.split_at_mut(count);
            now.copy_from_slice(&from[..count]);
            (at, to) = (at + count, rest);
        }
        Ok(())
    }
}

impl<R: Read + Seek> View<R> {
    pub(crate) fn new(mut file: R) -> io::Result<Self> {
        let len = usize::try_from(file.seek(SeekFrom::End(0))?).unwrap_or(usize::MAX);
        let page = Page { file, start: 0, bytes: Vec::new(), error: None };
        Ok(Self { len, page: RefCell::new(page) })
    }

    /// `found`, or the first error of a read.
    pub(crate) fn end<T>(self, found: T) -> io::Result<T> {
        self.page.into_inner().error.map_or(Ok(found), Err)
    }
}

impl<R: Read + Seek> Bytes for View<R> {
    fn len(&self) -> usize {
        self.len
    }
    fn fill(&self, at: usize, to: &mut [u8]) -> bool {
        if at.checked_add(to.len()).is_none_or(|end| end > self.len) {
            return false;
        }
        let mut page = self.page.borrow_mut();
        match page.fill(at, to) {
            Ok(()) => true,
            Err(error) => {
                page.error.get_or_insert(error);
                false
            }
        }
    }
}

pub(crate) fn bytes<const N: usize>(
    b: &(impl Bytes + ?Sized),
    at: usize,
) -> Result<[u8; N], String> {
    let mut bytes = [0; N];
    if b.fill(at, &mut bytes) { Ok(bytes) } else { Err("is cut short in its header".into()) }
}

pub(crate) fn byte(b: &(impl Bytes + ?Sized), at: usize) -> Result<u8, String> {
    bytes(b, at).map(u8::from_be_bytes)
}

pub(crate) fn be16(b: &(impl Bytes + ?Sized), at: usize) -> Result<u16, String> {
    bytes(b, at).map(u16::from_be_bytes)
}

pub(crate) fn be32(b: &(impl Bytes + ?Sized), at: usize) -> Result<u32, String> {
    bytes(b, at).map(u32::from_be_bytes)
}

pub(crate) fn be64(b: &(impl Bytes + ?Sized), at: usize) -> Result<u64, String> {
    bytes(b, at).map(u64::from_be_bytes)
}

pub(crate) fn le16(b: &(impl Bytes + ?Sized), at: usize) -> Result<u16, String> {
    bytes(b, at).map(u16::from_le_bytes)
}

pub(crate) fn le32(b: &(impl Bytes + ?Sized), at: usize) -> Result<u32, String> {
    bytes(b, at).map(u32::from_le_bytes)
}

/// True when `b` has `part` at `at`.
pub(crate) fn has_at<const N: usize>(b: &(impl Bytes + ?Sized), at: usize, part: &[u8; N]) -> bool {
    bytes(b, at).is_ok_and(|found: [u8; N]| found == *part)
}
