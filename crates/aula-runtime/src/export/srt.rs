//! The captions of an export as the text of an SRT file.

use aula_caption::Block;

/// An invisible character of no width, which permits no line break: WORD JOINER.
const JOINER: char = '\u{2060}';

/// `HH:MM:SS,mmm`, down to the millisecond.
fn srt_time(seconds: f64) -> String {
    let ms = (seconds * 1000.0).floor().max(0.0) as u64;
    let (h, m, s) = (ms / 3_600_000, ms / 60_000 % 60, ms / 1000 % 60);
    format!("{h:02}:{m:02}:{s:02},{:03}", ms % 1000)
}

/// The SRT file of `blocks` (UTF-8, with no BOM): empty for no blocks.
pub fn srt<'a>(blocks: impl IntoIterator<Item = &'a Block>) -> String {
    let mut out = String::new();
    for (i, block) in blocks.into_iter().enumerate() {
        if i > 0 {
            out.push('\n');
        }
        let (from, to) = (srt_time(block.start.seconds), srt_time(block.end.seconds));
        out.push_str(&format!("{}\n{from} --> {to}\n{}\n", i + 1, block.lines.join("\n")));
    }
    if !out.is_empty() {
        out.push('\n');
    }
    out
}

/// The SRT file `srt` for ffmpeg, which makes the subtitle track of an MP4 file from it. ffmpeg removes the tags of an SRT
/// file: the text from a `<` to a `>`, and from a `{\` to a `}`. A [`JOINER`] after the `<` or the `{` keeps the text.
pub fn for_ffmpeg(srt: &str) -> String {
    srt.replace('<', &format!("<{JOINER}")).replace("{\\", &format!("{{{JOINER}\\"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_time_has_its_hours_and_a_video_with_no_caption_has_an_empty_file() {
        assert_eq!(srt_time(3725.5), "01:02:05,500");
        assert_eq!(srt(&[]), "");
    }
}
