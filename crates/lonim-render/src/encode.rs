//! ffmpeg (the `ffmpeg` on `PATH`): raw RGBA frames piped in and written as H.264
//! (yuv420p) MP4, and quiet one-off runs.

use std::io::{self, Write};
use std::path::Path;
use std::process::{Child, ChildStdin, Command, Stdio};

/// The ffmpeg binary to run.
const FFMPEG: &str = "ffmpeg";

/// Runs ffmpeg quietly with `arguments`; the error has ffmpeg's message.
pub fn ffmpeg<I, S>(arguments: I) -> Result<(), String>
where
    I: IntoIterator<Item = S>,
    S: AsRef<std::ffi::OsStr>,
{
    let output = Command::new(FFMPEG)
        .args(["-hide_banner", "-loglevel", "error", "-nostdin", "-y"])
        .args(arguments)
        .output()
        .map_err(|e| format!("cannot run {FFMPEG}: {e}"))?;
    if output.status.success() {
        Ok(())
    } else {
        Err(format!("ffmpeg failed: {}", String::from_utf8_lossy(&output.stderr).trim()))
    }
}

/// A running ffmpeg that turns frames into one video file.
pub struct Encoder {
    child: Child,
    stdin: Option<ChildStdin>,
    frame_bytes: usize,
}

impl Encoder {
    /// Starts ffmpeg writing `output` from `width`×`height` RGBA frames at `fps`.
    pub fn start(output: &Path, width: u32, height: u32, fps: f64) -> io::Result<Encoder> {
        if let Some(parent) = output.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let mut child = Command::new(FFMPEG)
            .args(["-hide_banner", "-loglevel", "error", "-nostdin", "-y"])
            .args(["-f", "rawvideo", "-pix_fmt", "rgba", "-s", &format!("{width}x{height}")])
            .args(["-r", &format!("{fps}"), "-i", "-"])
            .args([
                "-c:v",
                "libx264",
                "-pix_fmt",
                "yuv420p",
                "-crf",
                "23",
                "-movflags",
                "+faststart",
            ])
            .arg(output)
            .stdin(Stdio::piped())
            .spawn()
            .map_err(|e| io::Error::new(e.kind(), format!("cannot run {FFMPEG}: {e}")))?;
        let stdin = child.stdin.take();
        Ok(Encoder { child, stdin, frame_bytes: (width * height * 4) as usize })
    }

    /// Writes one frame (`width * height * 4` bytes).
    pub fn write(&mut self, rgba: &[u8]) -> io::Result<()> {
        assert_eq!(rgba.len(), self.frame_bytes, "frame size");
        self.stdin.as_mut().expect("encoder finished").write_all(rgba)
    }

    /// Closes the input and waits for ffmpeg; fails if ffmpeg failed.
    pub fn finish(mut self) -> io::Result<()> {
        drop(self.stdin.take());
        let status = self.child.wait()?;
        if !status.success() {
            return Err(io::Error::other(format!("ffmpeg failed: {status}")));
        }
        Ok(())
    }
}
