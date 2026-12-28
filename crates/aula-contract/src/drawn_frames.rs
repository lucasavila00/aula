//! The line of the progress of `aula export-cloud` that has a number: a server reads its percentage.

use std::fmt;

/// How many frames of an MP4 file are drawn. Its text is the line `drew 7200/18000 frames`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct DrawnFrames {
    /// The frames that are drawn.
    pub drawn: usize,
    /// All its frames.
    pub count: usize,
}

impl fmt::Display for DrawnFrames {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "drew {}/{} frames", self.drawn, self.count)
    }
}

impl DrawnFrames {
    /// Reads a line of the program. `None`: it is another line.
    #[must_use]
    pub fn read(line: &str) -> Option<Self> {
        let (drawn, count) =
            line.strip_prefix("drew ")?.strip_suffix(" frames")?.split_once('/')?;
        Some(Self { drawn: drawn.parse().ok()?, count: count.parse().ok()? })
    }

    /// The part of the frames that is drawn, in percent.
    #[must_use]
    pub fn percent(self) -> Option<usize> {
        (self.drawn * 100).checked_div(self.count)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_server_reads_the_line_that_the_program_writes() {
        let frames = DrawnFrames { drawn: 7200, count: 18000 };
        assert_eq!(DrawnFrames::read(&frames.to_string()), Some(frames));
        assert_eq!(frames.percent(), Some(40));
        assert_eq!(DrawnFrames { drawn: 0, count: 0 }.percent(), None);
        assert_eq!(DrawnFrames::read("writing the MP4 file"), None);
    }
}
