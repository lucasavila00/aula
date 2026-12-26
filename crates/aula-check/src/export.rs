//! `aula export`: what the drawing of a chapter gives to it, its files, the arguments of its ffmpeg and its lines.

use aula_command::Captions;
use aula_contract::{CaptionColors, CaptionSize, NarrationLanguage};
use aula_diagnostic::Diagnostic;
use aula_narration::captions::{CaptionedVideo, srt};
use aula_stage::timeline::{ChapterTimeline, VideoClip};
use aula_stage::{Clock, EmbedKind};
use serde::Deserialize;
use ts_rs::TS;

use crate::types::SnapshotLook;

/// The one resample of the audio to 48 kHz, with a long filter (swresample, in every ffmpeg). A
/// filter of 64 taps with the cutoff at 0.97 makes a tone at 11 kHz 0.12 dB weaker; 256 taps with
/// the cutoff at 0.99 keep it.
const RESAMPLE: &str = "aresample=48000:filter_size=256:phase_shift=10:cutoff=0.99";

/// The audio codec of `aula export`: AAC-LC at 48 kHz, 256 kb/s, one channel, with the fast coder.
const AUDIO: [&str; 10] =
    ["-c:a", "aac", "-b:a", "256k", "-ar", "48000", "-ac", "1", "-aac_coder", "fast"];

/// The share of the height of the frame that the notice band takes, always reserved.
const NOTICE_BAND_SHARE: f64 = aula_mobject::NOTICE_BAND / aula_mobject::FRAME_HEIGHT;

/// What the drawing of a chapter gives to an export. The bytes of its scene and those of `pictures` are next to it. After an
/// error it has only the findings.
#[derive(Clone, Debug, Deserialize, TS)]
pub struct ExportDrawn {
    /// The findings.
    #[ts(type = "Array<Diagnostic>")]
    pub diagnostics: Vec<Diagnostic>,
    /// The timeline.
    #[ts(type = "DrawnTimeline", optional = nullable)]
    pub timeline: Option<ChapterTimeline>,
    /// The name of each picture of the scene.
    pub pictures: Vec<String>,
}

/// The size and the rate of the video.
#[derive(Clone, Copy, Debug)]
pub struct VideoFormat {
    /// The width, in pixels.
    pub width: u32,
    /// The height, in pixels.
    pub height: u32,
    /// The frames of one second.
    pub fps: u32,
}

impl VideoFormat {
    /// The format of `--resolution` and `--fps`: 1280×720 at 60 fps by default.
    #[must_use]
    pub fn new(height: Option<u32>, fps: Option<u32>) -> Self {
        let height = height.unwrap_or(720);
        Self { width: height * 16 / 9, height, fps: fps.unwrap_or(60) }
    }
}

/// A clip of the video: its files on the disk.
#[derive(Clone, Debug)]
pub struct ClipFile {
    /// Its file.
    pub file: String,
    /// The picture of a sound.
    pub picture: Option<String>,
    /// Whether ffmpeg finds sound in it.
    pub heard: bool,
}

/// What an export writes.
#[derive(Clone, Copy, Debug)]
pub struct ExportOptions<'a> {
    /// The folder of the files that it needs only until its end.
    pub work: &'a str,
    /// The MP4 file.
    pub out: &'a str,
    /// The names of the chapters.
    pub chapters: &'a [String],
    /// The size and the rate.
    pub format: VideoFormat,
    /// `--captions`: a track when none.
    pub captions: Option<Captions>,
    /// The theme of the video.
    pub look: &'a SnapshotLook,
    /// The background of its pictures (`#RRGGBB`).
    pub background: &'a str,
    /// The language of its narration.
    pub language: NarrationLanguage,
    /// Its clips, in their order.
    pub clips: &'a [ClipFile],
}

/// A caption over the frames `from..to` of a chapter, as draw commands.
#[derive(Clone, Debug)]
pub struct ExportCaption {
    /// Its first frame.
    pub from: usize,
    /// The frame after its last one.
    pub to: usize,
    /// The draw commands.
    pub commands: Vec<u32>,
    /// Their geometry.
    pub geometry: Vec<u32>,
}

/// The video of one chapter.
#[derive(Clone, Debug)]
pub struct ExportChapter {
    /// Its file.
    pub video: String,
    /// The frame of the scene for each frame of the video.
    pub frames: Vec<u32>,
    /// The captions to draw over the frames.
    pub captions: Vec<ExportCaption>,
    /// The arguments of the ffmpeg that gets the frames on its stdin.
    pub ffmpeg: Vec<String>,
}

/// The files of an export, and its last ffmpeg.
#[derive(Clone, Debug)]
pub struct ExportPlan {
    /// The videos of the chapters.
    pub chapters: Vec<ExportChapter>,
    /// The file of the sound.
    pub audio: String,
    /// The list of the videos: its file and its text.
    pub concat: (String, String),
    /// The captions as SRT: their file and their text.
    pub captions: (String, String),
    /// The arguments of the ffmpeg that writes the MP4 file.
    pub ffmpeg: Vec<String>,
    /// The SRT file next to the MP4 file.
    pub srt: Option<String>,
}

/// The ISO 639-2 code of `language`, for the subtitle track of an MP4: `en` is `eng`.
fn subtitle_language(language: NarrationLanguage) -> String {
    aula_site::catalog::info(language).subtitle.to_string()
}

/// The ffmpeg arguments of one chapter video of `aula export`: the raw RGBA frames on its stdin,
/// encoded to `out` as H.264 with `yuv420p` at CRF 20, the `superfast` preset tuned for animation,
/// with one thread because the chapters encode in parallel.
fn clip_args(format: &VideoFormat, out: &str) -> Vec<String> {
    let size = format!("{}x{}", format.width, format.height);
    vec![
        "-f".into(),
        "rawvideo".into(),
        "-pix_fmt".into(),
        "rgba".into(),
        "-s".into(),
        size,
        "-r".into(),
        format.fps.to_string(),
        "-i".into(),
        "-".into(),
        "-c:v".into(),
        "libx264".into(),
        "-preset".into(),
        "superfast".into(),
        "-tune".into(),
        "animation".into(),
        "-crf".into(),
        "20".into(),
        "-threads".into(),
        "1".into(),
        "-pix_fmt".into(),
        "yuv420p".into(),
        out.into(),
    ]
}

/// The absolute path of the MP4 file `out` in the folder `cwd`.
///
/// # Errors
///
/// It is not the path of an MP4 file.
pub fn mp4_file(cwd: &str, out: &str) -> Result<String, Diagnostic> {
    let file = aula_site::paths::resolve(cwd, out);
    if file.ends_with(".mp4") {
        return Ok(file);
    }
    let error = Diagnostic::error("the video path must end with .mp4").code("wrong-argument");
    Err(error.hint(format!("the path is {file}")))
}

/// The caption size of the theme (`theme.captions.size`).
fn caption_size(size: CaptionSize) -> aula_caption::Size {
    match size {
        CaptionSize::Small => aula_caption::Size::Small,
        CaptionSize::Medium => aula_caption::Size::Medium,
        CaptionSize::Large => aula_caption::Size::Large,
    }
}

/// The caption colours of the theme (`theme.captions.colors`).
fn caption_colors(colors: CaptionColors) -> aula_caption::Colors {
    match colors {
        CaptionColors::WhiteOnDark => aula_caption::Colors::WhiteOnDark,
        CaptionColors::YellowOnDark => aula_caption::Colors::YellowOnDark,
    }
}

/// The plan of the export of `video`. The chapter videos are joined, the narration is muxed
/// (AAC-LC at 48 kHz, 256 kb/s, mono, resampled once), and the captions are a `mov_text` track
/// in the language of the video with the `default` disposition (`track`, the default). The clips
/// go over the picture and into the audio: with some, the video is encoded again (H.264). The
/// file has its index at the start (`+faststart`) and the notice in its `comment` and `copyright`
/// tags.
#[must_use]
pub fn export_plan(all: &CaptionedVideo, options: &ExportOptions<'_>) -> ExportPlan {
    let CaptionedVideo { video, captions: blocks, outlines } = all;
    let theme = &options.look.captions;
    let language = subtitle_language(options.language);
    let captions_mode = options.captions.unwrap_or(Captions::Track);
    let burn = captions_mode == Captions::Picture && theme.on;
    let track =
        captions_mode == Captions::Track || (captions_mode == Captions::Picture && !theme.on);
    let srt_file = (captions_mode == Captions::Srt)
        .then(|| format!("{}.srt", options.out.strip_suffix(".mp4").unwrap_or(options.out)));
    let work = |file: &str| format!("{}/{file}", options.work);
    let size = caption_size(theme.size);
    let colors = caption_colors(theme.colors);
    let chapters: Vec<ExportChapter> = options
        .chapters
        .iter()
        .zip(&video.chapters)
        .zip(blocks)
        .map(|((name, chapter), blocks)| {
            let captions = if burn {
                blocks
                    .iter()
                    .map(|block| {
                        let height = aula_caption::EXPORT_HEIGHT;
                        let drawn = aula_caption::picture(
                            outlines,
                            &block.shape,
                            size,
                            colors,
                            None,
                            height,
                        );
                        ExportCaption {
                            from: block.from as usize,
                            to: block.to as usize,
                            commands: drawn.commands,
                            geometry: drawn.geometry,
                        }
                    })
                    .collect()
            } else {
                Vec::new()
            };
            let video = work(&format!("{name}.mp4"));
            let frames = chapter.frames.iter().map(|&frame| frame as u32).collect();
            let ffmpeg = clip_args(&options.format, &video);
            ExportChapter { video, frames, captions, ffmpeg }
        })
        .collect();
    let audio = work("narration.wav");
    let concat = (
        work("concat.txt"),
        chapters.iter().map(|c| format!("file '{}'\n", c.video)).collect::<String>(),
    );
    let captions = (work("captions.srt"), srt(blocks.iter().flatten()));
    let clips: Vec<Placed<'_>> = video
        .chapters
        .iter()
        .flat_map(|c| c.clips.iter())
        .zip(options.clips)
        .map(|(clip, on_disk)| placed(clip, on_disk))
        .collect();

    let mut args: Vec<String> = ["-f", "concat", "-safe", "0", "-i", &concat.0, "-i", &audio]
        .into_iter()
        .chain(["-i", captions.0.as_str()])
        .map(str::to_string)
        .collect();
    if clips.is_empty() {
        args.extend(["-map", "0:v:0", "-map", "1:a:0", "-af", RESAMPLE].map(str::to_string));
    } else {
        args.extend(overlay_args(&clips, options));
    }
    if track {
        args.extend(
            ["-map", "2:s:0", "-c:s", "mov_text", "-metadata:s:s:0"]
                .map(str::to_string)
                .into_iter()
                .chain([
                    format!("language={language}"),
                    "-disposition:s:0".into(),
                    "default".into(),
                ]),
        );
    }
    let codec: &[&str] = if clips.is_empty() {
        &["-c:v", "copy"]
    } else {
        &[
            "-c:v",
            "libx264",
            "-preset",
            "superfast",
            "-tune",
            "animation",
            "-crf",
            "18",
            "-threads",
            "1",
            "-pix_fmt",
            "yuv420p",
        ]
    };
    args.extend(
        codec.iter().chain(&AUDIO).chain(&["-movflags", "+faststart"]).map(|s| s.to_string()),
    );
    if let Some(notice) = &options.look.notice {
        args.extend([
            "-metadata".into(),
            format!("comment={notice}"),
            "-metadata".into(),
            format!("copyright={notice}"),
        ]);
    }
    args.push(options.out.to_owned());
    ExportPlan { chapters, audio, concat, captions, ffmpeg: args, srt: srt_file }
}

/// Checks that the video `out` is as long as the narration, within one frame.
///
/// # Errors
///
/// It is not.
pub fn export_sync(out: &str, video: f64, narration: f64, fps: u32) -> Result<(), Diagnostic> {
    let diff = video - narration;
    let sign = if diff >= 0.0 { "+" } else { "" };
    let line = format!(
        "video {}s  narration {}s  diff {sign}{}s",
        fixed(video, 2),
        fixed(narration, 2),
        fixed(diff, 2)
    );
    // `Clock::frame_seconds` reads only the frame rate.
    let fps = f64::from(fps);
    if diff.abs() > (Clock { rate: fps, fps }).frame_seconds(1) {
        let message =
            format!("Out of sync: video and narration differ by more than one frame ({out})");
        return Err(Diagnostic::error(message).hint(line));
    }
    Ok(())
}

/// The first `units` UTF-16 code units of `text`, as JavaScript's `String.prototype.slice` gives
/// them. A surrogate pair cut at the end becomes the replacement character that Node writes.
fn js_slice(text: &str, units: usize) -> String {
    let mut out = String::new();
    let mut count = 0;
    for ch in text.chars() {
        let len = ch.len_utf16();
        if count + len > units {
            if count < units {
                out.push(char::REPLACEMENT_CHARACTER);
            }
            break;
        }
        out.push(ch);
        count += len;
    }
    out
}

/// The line of an export of the video `name` that stops after its check.
#[must_use]
pub fn stopped_line(name: &str) -> String {
    format!("export {name}: stopped at check: fix the errors above")
}

/// The progress of the narration: the cue `spoken` (from 1) of `count` has the text `text`.
#[must_use]
pub fn narrating_line(spoken: usize, count: usize, text: &str) -> String {
    format!("[{spoken}/{count}] Narrating: {}", js_slice(text, 70))
}

/// The progress of the drawing: the chapter `name`, the `done`th of `total`, is drawn, or failed.
#[must_use]
pub fn drawn_line(done: usize, total: usize, name: &str, ok: bool) -> String {
    format!("[{done}/{total}] {name}: {}", if ok { "drawn" } else { "FAILED" })
}

/// The result of an export: the MP4 file, its length in seconds and the track of its music.
#[must_use]
pub fn result_line(file: &str, seconds: f64, music: Option<&str>) -> String {
    let music = music.map(|track| format!(", music {track}")).unwrap_or_default();
    format!("{file}: {}{music}", aula_stage::numbers::duration_text(seconds))
}

/// A clip that plays in the video: its files, where it starts and how long it covers, whether it
/// has a picture (a video, or a sound with its own picture) and sound to mix in.
struct Placed<'a> {
    file: &'a str,
    picture: Option<&'a str>,
    seen: bool,
    heard: bool,
    at: f64,
    seconds: f64,
}

fn placed<'a>(clip: &VideoClip, on_disk: &'a ClipFile) -> Placed<'a> {
    let moving = clip.kind == EmbedKind::Video;
    Placed {
        file: &on_disk.file,
        picture: on_disk.picture.as_deref(),
        seen: moving || on_disk.picture.is_some(),
        heard: !moving || on_disk.heard,
        at: clip.start.seconds,
        seconds: clip.end.seconds - clip.start.seconds,
    }
}

/// The filter of a clip's picture: at the rate of the video, fitted to its width and its height
/// less the notice band (always reserved at the bottom of the frame), on `background`.
fn clip_box(options: &ExportOptions<'_>) -> String {
    let VideoFormat { width, height, fps } = options.format;
    let height = height - (NOTICE_BAND_SHARE * f64::from(height)).round() as u32;
    format!(
        "fps={fps},scale={width}:{height}:force_original_aspect_ratio=decrease,\
         pad={width}:{height}:(ow-iw)/2:(oh-ih)/2:color={},setsar=1",
        options.background
    )
}

/// The ffmpeg arguments that lay `clips` over the joined chapter videos (input 0) and mix their
/// sound into the narration audio (input 1). The captions are input 2, so the clips are inputs 3
/// and up. The narration and the sound of each clip are resampled to 48 kHz mono before the mix.
fn overlay_args(clips: &[Placed<'_>], options: &ExportOptions<'_>) -> Vec<String> {
    let fit = clip_box(options);
    let fps = options.format.fps;
    let mut inputs: Vec<String> = Vec::new();
    let mut graph: Vec<String> = Vec::new();
    let mut sounds: Vec<String> = Vec::new();
    let mut count = 3;
    let mut video = "0:v".to_string();
    for (i, clip) in clips.iter().enumerate() {
        let at = fixed(clip.at, 3);
        let end = fixed(clip.at + clip.seconds, 3);
        let length = fixed(clip.seconds, 3);
        let main = count;
        count += 1;
        inputs.extend(["-t".into(), length.clone(), "-i".into(), clip.file.into()]);
        let mut picture = main;
        if let Some(file) = clip.picture {
            picture = count;
            count += 1;
            inputs.extend(
                ["-loop", "1", "-framerate", &fps.to_string(), "-t", &length, "-i", file]
                    .map(str::to_string),
            );
        }
        if clip.seen {
            graph.push(format!("[{picture}:v]{fit},setpts=PTS-STARTPTS+{at}/TB[o{i}]"));
            graph.push(format!(
                "[{video}][o{i}]overlay=eof_action=repeat:enable='between(t,{at},{end})'[v{i}]"
            ));
            video = format!("v{i}");
        }
        if clip.heard {
            let ms = (clip.at * 1000.0).round();
            graph.push(format!(
                "[{main}:a]{RESAMPLE},aformat=channel_layouts=mono,adelay={ms}:all=1[a{i}]"
            ));
            sounds.push(format!("[a{i}]"));
        }
    }
    if !sounds.is_empty() {
        graph.push(format!("[1:a]{RESAMPLE}[narration]"));
        graph.push(format!(
            "[narration]{}amix=inputs={}:duration=first:normalize=0[mix]",
            sounds.concat(),
            sounds.len() + 1
        ));
    } else {
        graph.push(format!("[1:a]{RESAMPLE}[mix]"));
    }
    let map = if video == "0:v" { "0:v:0".to_string() } else { format!("[{video}]") };
    inputs.extend(["-filter_complex".into(), graph.join(";"), "-map".into(), map]);
    inputs.extend(["-map", "[mix]"].map(str::to_string));
    inputs
}

/// `x` with `digits` decimals, as JavaScript's `toFixed` writes it: a tie rounds away from zero,
/// and a negative `x` keeps its sign.
fn fixed(x: f64, digits: usize) -> String {
    // The exact decimal digits of `x`: every double has a finite expansion.
    let exact = format!("{:.1100}", x.abs());
    let (whole, fraction) = exact.split_once('.').unwrap_or((&exact, ""));
    let (kept, rest) = fraction.split_at(digits);
    let mut digits_of: Vec<u8> = whole.bytes().chain(kept.bytes()).map(|b| b - b'0').collect();
    if rest.as_bytes().first().is_some_and(|&b| b >= b'5') {
        let mut i = digits_of.len();
        loop {
            if i == 0 {
                digits_of.insert(0, 1);
                break;
            }
            i -= 1;
            if digits_of[i] == 9 {
                digits_of[i] = 0;
            } else {
                digits_of[i] += 1;
                break;
            }
        }
    }
    let text: String = digits_of.iter().map(|d| char::from(b'0' + d)).collect();
    let (int, dec) = text.split_at(text.len() - digits);
    let sign = if x < 0.0 { "-" } else { "" };
    if digits == 0 { format!("{sign}{int}") } else { format!("{sign}{int}.{dec}") }
}

#[cfg(test)]
mod tests {
    use aula_narration::captions::Block;
    use aula_stage::timeline::{Time, Video, VideoChapter};

    use super::*;
    use crate::types::SnapshotCaptions;

    #[test]
    fn the_lines_of_an_export() {
        assert_eq!(stopped_line("demo"), "export demo: stopped at check: fix the errors above");
        assert_eq!(narrating_line(2, 5, "Hello there."), "[2/5] Narrating: Hello there.");
        let long = "a".repeat(80);
        assert_eq!(narrating_line(2, 5, &long), format!("[2/5] Narrating: {}", "a".repeat(70)));
        assert_eq!(drawn_line(2, 5, "intro", true), "[2/5] intro: drawn");
        assert_eq!(drawn_line(2, 5, "intro", false), "[2/5] intro: FAILED");
        let music = Some("major-125");
        assert_eq!(result_line("out.mp4", 252.0, music), "out.mp4: 4 min 12 s, music major-125");
        assert_eq!(result_line("out.mp4", 12.44, None), "out.mp4: 12.4 s");
    }

    #[test]
    fn the_arguments_of_the_video_of_a_chapter() {
        let steps = plan(&video(vec![]), Some(Captions::Picture), true, &[]);
        assert_eq!(
            steps.chapters[0].ffmpeg,
            [
                "-f",
                "rawvideo",
                "-pix_fmt",
                "rgba",
                "-s",
                "1280x720",
                "-r",
                "60",
                "-i",
                "-",
                "-c:v",
                "libx264",
                "-preset",
                "superfast",
                "-tune",
                "animation",
                "-crf",
                "20",
                "-threads",
                "1",
                "-pix_fmt",
                "yuv420p",
                "/w/00-title.mp4",
            ]
        );
    }

    #[test]
    fn clips_encode_with_superfast_tune_animation_and_audio_uses_fast_coder() {
        let clip = VideoClip {
            path: "clip.mp4".into(),
            image: None,
            kind: EmbedKind::Video,
            start: time(0.0),
            end: time(1.0),
        };
        let on_disk = ClipFile { file: "/c/clip.mp4".into(), picture: None, heard: true };
        let steps = plan(&video(vec![clip]), Some(Captions::Track), true, &[on_disk]);
        let ffmpeg = steps.ffmpeg.join(" ");
        assert!(ffmpeg.contains(
            "-c:v libx264 -preset superfast -tune animation -crf 18 -threads 1 -pix_fmt yuv420p"
        ));
        assert!(ffmpeg.contains("-c:a aac -b:a 256k -ar 48000 -ac 1 -aac_coder fast"));
    }

    fn time(seconds: f64) -> Time {
        Time { sample: (seconds * 24000.0) as i64, seconds }
    }

    fn block() -> Block {
        Block {
            start: time(0.0),
            end: time(1.5),
            from: 0,
            to: 89,
            lines: vec!["Hello there".into()],
            // One line of one word with one glyph.
            shape: vec![1, 1, 1500, 0, 0, 1, 0, 0, 0],
            words: Vec::new(),
        }
    }

    fn video(clips: Vec<VideoClip>) -> CaptionedVideo {
        let chapter = |clips: Vec<VideoClip>| VideoChapter {
            start: time(0.0),
            end: time(2.0),
            frames: vec![0, 1, 2],
            cues: Vec::new(),
            clips,
        };
        CaptionedVideo {
            video: Video {
                clock: Clock { rate: 24000.0, fps: 60.0 },
                end: time(4.0),
                chapters: vec![chapter(Vec::new()), chapter(clips)],
            },
            captions: vec![vec![block()], vec![block()]],
            outlines: vec![1, 1, 1, 0, 0],
        }
    }

    /// The plan of `video` with `--captions <captions>` and with captions in the theme or not.
    fn plan(
        video: &CaptionedVideo,
        captions: Option<Captions>,
        on: bool,
        clips: &[ClipFile],
    ) -> ExportPlan {
        let (size, colors) = (CaptionSize::Medium, CaptionColors::WhiteOnDark);
        let look = SnapshotLook {
            narrator: "aula/george".into(),
            notice: Some("CC BY".into()),
            captions: SnapshotCaptions { on, size, colors },
            music: None,
        };
        let options = ExportOptions {
            work: "/w",
            out: "/o/v.mp4",
            chapters: &["00-title".into(), "01-one".into()],
            format: VideoFormat::new(None, None),
            captions,
            look: &look,
            background: "#112233",
            language: NarrationLanguage::En,
            clips,
        };
        export_plan(video, &options)
    }

    #[test]
    fn a_video_path_must_end_with_mp4() {
        assert_eq!(mp4_file("/work", "out/video.mp4").unwrap(), "/work/out/video.mp4");
        assert_eq!(mp4_file("/work", "/abs/clip.mp4").unwrap(), "/abs/clip.mp4");
        let bad = mp4_file("/work", "out/video.mov").unwrap_err();
        assert_eq!(bad.code.as_deref(), Some("wrong-argument"));
        assert_eq!(bad.message, "the video path must end with .mp4");
        assert_eq!(bad.hint.as_deref(), Some("the path is /work/out/video.mov"));
    }

    #[test]
    fn captions_in_the_picture_are_draw_commands() {
        let steps = plan(&video(vec![]), Some(Captions::Picture), true, &[]);
        let captions = &steps.chapters[0].captions;
        assert_eq!(captions.len(), 1);
        assert_eq!((captions[0].from, captions[0].to), (0, 89));
        assert!(!captions[0].commands.is_empty());
    }

    #[test]
    fn default_captions_are_a_track() {
        let steps = plan(&video(vec![]), None, true, &[]);
        assert!(steps.chapters.iter().all(|c| c.captions.is_empty()));
        assert!(steps.ffmpeg.join(" ").contains(
            "-map 2:s:0 -c:s mov_text -metadata:s:s:0 language=eng -disposition:s:0 default"
        ));
    }

    #[test]
    fn captions_off_in_the_theme_are_a_track() {
        let steps = plan(&video(vec![]), Some(Captions::Picture), false, &[]);
        assert!(steps.chapters.iter().all(|c| c.captions.is_empty()));
        assert!(steps.ffmpeg.join(" ").contains(
            "-map 2:s:0 -c:s mov_text -metadata:s:s:0 language=eng -disposition:s:0 default"
        ));
    }

    #[test]
    fn sync_is_within_one_frame() {
        assert!(export_sync("v.mp4", 10.004, 10.0, 60).is_ok());
        let late = export_sync("v.mp4", 10.1, 10.0, 60).unwrap_err();
        assert_eq!(
            late.message,
            "Out of sync: video and narration differ by more than one frame (v.mp4)"
        );
        assert_eq!(late.hint.as_deref(), Some("video 10.10s  narration 10.00s  diff +0.10s"));
    }

    #[test]
    fn fixed_rounds_a_tie_away_from_zero_as_javascript() {
        assert_eq!(fixed(0.0625, 3), "0.063");
        assert_eq!(fixed(1.0, 2), "1.00");
        assert_eq!(fixed(-0.004, 2), "-0.00");
        assert_eq!(fixed(-1.255, 2), "-1.25");
        assert_eq!(fixed(9.9996, 3), "10.000");
    }
}
