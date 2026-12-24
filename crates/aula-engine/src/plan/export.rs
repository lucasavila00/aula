//! The steps and the ffmpeg arguments of `aula export`.

use aula_diagnostic as d;
use aula_stage::Clock;
use sha2::{Digest, Sha256};

use crate::bindings::aula::engine::types::{Diagnostic, EmbedKind, NarrationLanguage};
use crate::bindings::exports::aula::engine::engine::{
    CaptionColors, CaptionSize, CaptionsMode, CheckEnd, CheckLines, ExportCaption, ExportChapter,
    ExportClip, ExportDrawn, ExportEvent, ExportNarrating, ExportOptions, ExportSteps, Overlay,
    TimedVideo, VideoClip, VideoFormat,
};
use crate::check::{digest_hex, hash_bytes, hash_str, hash_u32};

/// The one resample of the audio to 48 kHz, with a long filter (swresample, in every ffmpeg). A
/// filter of 64 taps with the cutoff at 0.97 makes a tone at 11 kHz 0.12 dB weaker; 256 taps with
/// the cutoff at 0.99 keep it.
const RESAMPLE: &str = "aresample=48000:filter_size=256:phase_shift=10:cutoff=0.99";

/// The audio codec of `aula export`: AAC-LC at 48 kHz, 256 kb/s, one channel, with the fast coder.
const AUDIO: [&str; 10] =
    ["-c:a", "aac", "-b:a", "256k", "-ar", "48000", "-ac", "1", "-aac_coder", "fast"];

/// The share of the height of the frame that the notice band takes, always reserved.
const NOTICE_BAND_SHARE: f64 = aula_mobject::NOTICE_BAND / aula_mobject::FRAME_HEIGHT;

/// The format of the export (`export-format`): H.264 at 1280×720 and 60 fps by default.
pub(crate) fn export_format(height: Option<u32>, fps: Option<u32>) -> VideoFormat {
    let height = height.unwrap_or(720);
    VideoFormat { width: height * 16 / 9, height, fps: fps.unwrap_or(60) }
}

/// The ISO 639-2 code of `language`, for the subtitle track of an MP4: `en` is `eng`.
fn subtitle_language(language: NarrationLanguage) -> String {
    aula_site::catalog::NarrationLanguage::from(language).info().subtitle.to_string()
}

/// The error of an output path that is not an MP4 file (`wrong-argument`).
fn check_out(out: &str) -> Result<(), Diagnostic> {
    if out.ends_with(".mp4") {
        return Ok(());
    }
    Err(crate::convert::err_code(
        "the video path must end with .mp4".into(),
        Some(&format!("the path is {out}")),
        "wrong-argument",
    ))
}

/// The absolute path of `out` in `cwd` (as `path.resolve`, for `/` paths).
fn resolve(cwd: &str, out: &str) -> String {
    aula_site::paths::resolve(cwd, out)
}

/// The scene files of `chapters` in `work` (`export-scenes`).
pub(crate) fn export_scenes(work: String, chapters: Vec<String>) -> Vec<String> {
    chapters.iter().map(|name| format!("{work}/{name}.scene")).collect()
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

/// The absolute path of the MP4 file `out` written in `cwd` (`export-path`).
pub(crate) fn export_path(cwd: &str, out: &str) -> Result<String, Diagnostic> {
    let file = resolve(cwd, out);
    check_out(&file)?;
    Ok(file)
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

/// The plan of the export (`export-plan`). The chapter videos are joined, the narration is muxed
/// (AAC-LC at 48 kHz, 256 kb/s, mono, resampled once), and the captions are a `mov_text` track
/// in the language of the video with the `default` disposition (`track`, the default). The clips
/// go over the picture and into the audio: with some, the video is encoded again (H.264). The
/// file has its index at the start (`+faststart`) and the notice in its `comment` and `copyright`
/// tags.
pub(crate) fn export_plan(
    video: TimedVideo,
    options: ExportOptions,
) -> Result<ExportSteps, Diagnostic> {
    check_out(&options.out)?;
    let language = subtitle_language(options.language);
    let captions_mode = options.captions.unwrap_or(CaptionsMode::Track);
    let burn = captions_mode == CaptionsMode::Picture && options.captions_on;
    let track = captions_mode == CaptionsMode::Track
        || (captions_mode == CaptionsMode::Picture && !options.captions_on);
    let srt = (captions_mode == CaptionsMode::Srt).then(|| {
        options.out.strip_suffix(".mp4").map_or(options.out.clone(), |base| format!("{base}.srt"))
    });
    let work = |file: &str| format!("{}/{file}", options.work);
    let size = caption_size(options.caption_size);
    let colors = caption_colors(options.caption_colors);
    let chapters: Vec<ExportChapter> = options
        .chapters
        .iter()
        .zip(&video.chapters)
        .map(|(name, chapter)| {
            let captions = if burn {
                chapter
                    .captions
                    .iter()
                    .map(|block| {
                        let height = aula_caption::EXPORT_HEIGHT;
                        let drawn = aula_caption::picture(
                            &video.outlines,
                            &block.shape,
                            size,
                            colors,
                            None,
                            height,
                        );
                        ExportCaption {
                            from: block.from,
                            to: block.to,
                            over: Overlay { commands: drawn.commands, geometry: drawn.geometry },
                        }
                    })
                    .collect()
            } else {
                Vec::new()
            };
            let video = work(&format!("{name}.mp4"));
            let ffmpeg = clip_args(&options.format, &video);
            ExportChapter { video, frames: chapter.frames.clone(), captions, ffmpeg }
        })
        .collect();
    let audio = work("narration.wav");
    let concat = (
        work("concat.txt"),
        chapters.iter().map(|c| format!("file '{}'\n", c.video)).collect::<String>(),
    );
    let blocks = video.chapters.iter().flat_map(|c| c.captions.iter().cloned());
    let captions = (
        work("captions.srt"),
        crate::caption::srt(&blocks.map(crate::convert::caption_block).collect::<Vec<_>>()),
    );
    let clips: Vec<Placed> = video
        .chapters
        .iter()
        .flat_map(|c| c.clips.iter())
        .zip(&options.clips)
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
        args.extend(overlay_args(&clips, &options));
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
    if let Some(notice) = &options.notice {
        args.extend([
            "-metadata".into(),
            format!("comment={notice}"),
            "-metadata".into(),
            format!("copyright={notice}"),
        ]);
    }
    args.push(options.out.clone());
    Ok(ExportSteps { chapters, audio, concat, captions, ffmpeg: args, srt })
}

/// The hash of a chapter video (`export-chapter-hash`): the SHA-256 of all that makes
/// its file. Two chapter videos of one hash are the same picture, encoded in the same way, so a
/// host can keep one and `aula export` can join it with the others without a new encode.
pub(crate) fn export_chapter_hash(
    chapter: &ExportChapter,
    scene: &[u8],
    renderer: &[u8],
    ffmpeg: &str,
) -> String {
    let mut hash = Sha256::new();
    hash_bytes(&mut hash, scene);
    hash_u32(&mut hash, chapter.frames.len() as u32);
    for frame in &chapter.frames {
        hash_u32(&mut hash, *frame);
    }
    hash_u32(&mut hash, chapter.captions.len() as u32);
    for caption in &chapter.captions {
        hash_u32(&mut hash, caption.from);
        hash_u32(&mut hash, caption.to);
        for words in [&caption.over.commands, &caption.over.geometry] {
            hash_u32(&mut hash, words.len() as u32);
            for word in words {
                hash_u32(&mut hash, *word);
            }
        }
    }
    // The path of the file is not in the file: it is a new folder in each run.
    for argument in chapter.ffmpeg.iter().filter(|argument| **argument != chapter.video) {
        hash_str(&mut hash, argument);
    }
    hash_bytes(&mut hash, renderer);
    hash_str(&mut hash, ffmpeg);
    digest_hex(&hash.finalize())
}

/// The sync check of `aula export` (`export-sync`): the video must be as long as the narration,
/// within one frame.
pub(crate) fn export_sync(
    out: String,
    video: f64,
    narration: f64,
    fps: u32,
) -> Result<(), Diagnostic> {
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
        return Err(crate::convert::diagnostic(&d::Diagnostic::error(message).hint(line)));
    }
    Ok(())
}

/// The result of the check of `aula export` (`export-check`): when `ok` is false the export
/// stops and prints the stopped line; else it goes on with no line.
pub(crate) fn export_check(name: String, ok: bool) -> CheckEnd {
    if ok {
        return CheckEnd { lines: CheckLines { out: vec![], err: vec![] }, ok: true };
    }
    CheckEnd {
        lines: CheckLines { out: vec![export_line(ExportEvent::Stopped(name))], err: vec![] },
        ok: false,
    }
}

/// Whether `aula export` stops after drawing its chapters: true when any chapter failed.
pub(crate) fn export_drawn_stop(drawn: Vec<ExportDrawn>) -> bool {
    drawn.iter().any(|each| !each.ok)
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

/// The line of `aula export` for `event` (`export-line`).
pub(crate) fn export_line(event: ExportEvent) -> String {
    match event {
        ExportEvent::Stopped(name) => {
            format!("export {name}: stopped at check: fix the errors above")
        }
        ExportEvent::Narrating(ExportNarrating { spoken, count, text }) => {
            format!("[{spoken}/{count}] Narrating: {}", js_slice(&text, 70))
        }
        ExportEvent::Drawn(ExportDrawn { done, total, name, ok }) => {
            format!("[{done}/{total}] {name}: {}", if ok { "drawn" } else { "FAILED" })
        }
        ExportEvent::ResultLine(result) => {
            let mut line =
                format!("{}: {}", result.file, crate::check::duration_text(result.seconds));
            if let Some(music) = &result.music {
                line.push_str(&format!(", music {music}"));
            }
            line
        }
    }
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

fn placed<'a>(clip: &VideoClip, on_disk: &'a ExportClip) -> Placed<'a> {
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
fn clip_box(options: &ExportOptions) -> String {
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
fn overlay_args(clips: &[Placed], options: &ExportOptions) -> Vec<String> {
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
    use super::*;

    #[test]
    fn the_lines_of_an_export() {
        assert_eq!(
            export_line(ExportEvent::Stopped("demo".into())),
            "export demo: stopped at check: fix the errors above"
        );
        let narrating = |text: &str| {
            export_line(ExportEvent::Narrating(ExportNarrating {
                spoken: 2,
                count: 5,
                text: text.into(),
            }))
        };
        assert_eq!(narrating("Hello there."), "[2/5] Narrating: Hello there.");
        let long = "a".repeat(80);
        assert_eq!(narrating(&long), format!("[2/5] Narrating: {}", "a".repeat(70)));
        let drawn = |ok| ExportDrawn { done: 2, total: 5, name: "intro".into(), ok };
        assert_eq!(export_line(ExportEvent::Drawn(drawn(true))), "[2/5] intro: drawn");
        assert_eq!(export_line(ExportEvent::Drawn(drawn(false))), "[2/5] intro: FAILED");
        let result = |seconds, music: Option<&str>| {
            export_line(ExportEvent::ResultLine(
                crate::bindings::exports::aula::engine::engine::ExportResult {
                    file: "out.mp4".into(),
                    seconds,
                    music: music.map(str::to_string),
                },
            ))
        };
        assert_eq!(result(252.0, Some("major-125")), "out.mp4: 4 min 12 s, music major-125");
        assert_eq!(result(12.44, None), "out.mp4: 12.4 s");
    }

    #[test]
    fn the_scene_files_and_clip_arguments_of_an_export() {
        assert_eq!(
            export_scenes("/w".into(), vec!["title".into(), "intro".into()]),
            ["/w/title.scene", "/w/intro.scene"]
        );
        let steps =
            export_plan(video(Vec::new()), options(CaptionsMode::Picture, Vec::new())).unwrap();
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
        let on_disk = ExportClip { file: "/c/clip.mp4".into(), picture: None, heard: true };
        let steps =
            export_plan(video(vec![clip]), options(CaptionsMode::Track, vec![on_disk])).unwrap();
        let ffmpeg = steps.ffmpeg.join(" ");
        assert!(ffmpeg.contains(
            "-c:v libx264 -preset superfast -tune animation -crf 18 -threads 1 -pix_fmt yuv420p"
        ));
        assert!(ffmpeg.contains("-c:a aac -b:a 256k -ar 48000 -ac 1 -aac_coder fast"));
    }

    #[test]
    fn the_export_stops_at_a_failed_check_or_chapter() {
        let passed = export_check("demo".into(), true);
        assert!(passed.ok);
        assert!(passed.lines.out.is_empty());
        let failed = export_check("demo".into(), false);
        assert!(!failed.ok);
        assert_eq!(failed.lines.out, ["export demo: stopped at check: fix the errors above"]);
        let chapter = |name: &str, ok| ExportDrawn { done: 1, total: 1, name: name.into(), ok };
        assert!(!export_drawn_stop(vec![chapter("intro", true)]));
        assert!(export_drawn_stop(vec![chapter("intro", true), chapter("end", false)]));
    }
    use crate::bindings::exports::aula::engine::engine::{CaptionBlock, Time, VideoChapter};

    fn time(seconds: f64) -> Time {
        Time { sample: (seconds * 24000.0) as u32, seconds }
    }

    fn block() -> CaptionBlock {
        CaptionBlock {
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

    fn video(clips: Vec<VideoClip>) -> TimedVideo {
        let chapter = |clips: Vec<VideoClip>| VideoChapter {
            start: time(0.0),
            end: time(2.0),
            frames: vec![0, 1, 2],
            cues: Vec::new(),
            clips,
            captions: vec![block()],
        };
        TimedVideo {
            sample_rate: 24000.0,
            end: time(4.0),
            chapters: vec![chapter(Vec::new()), chapter(clips)],
            outlines: vec![1, 1, 1, 0, 0],
        }
    }

    fn options(captions: CaptionsMode, clips: Vec<ExportClip>) -> ExportOptions {
        ExportOptions {
            work: "/w".into(),
            out: "/o/v.mp4".into(),
            chapters: vec!["00-title".into(), "01-one".into()],
            format: export_format(None, None),
            captions: Some(captions),
            captions_on: true,
            caption_size: CaptionSize::Medium,
            caption_colors: CaptionColors::WhiteOnDark,
            background: "#112233".into(),
            notice: Some("CC BY".into()),
            language: crate::bindings::aula::engine::types::NarrationLanguage::En,
            clips,
        }
    }

    #[test]
    fn a_video_path_must_end_with_mp4() {
        assert_eq!(export_path("/work", "out/video.mp4").unwrap(), "/work/out/video.mp4");
        assert_eq!(export_path("/work", "/abs/clip.mp4").unwrap(), "/abs/clip.mp4");
        let bad = export_path("/work", "out/video.mov").unwrap_err();
        assert_eq!(bad.code.as_deref(), Some("wrong-argument"));
        assert_eq!(bad.message, "the video path must end with .mp4");
        assert_eq!(bad.hint.as_deref(), Some("the path is /work/out/video.mov"));
        let mut off = options(CaptionsMode::Picture, Vec::new());
        off.out = "/o/v.mov".into();
        assert_eq!(export_plan(video(Vec::new()), off).unwrap_err().message, bad.message);
    }

    #[test]
    fn captions_in_the_picture_are_draw_commands() {
        let steps =
            export_plan(video(Vec::new()), options(CaptionsMode::Picture, Vec::new())).unwrap();
        let captions = &steps.chapters[0].captions;
        assert_eq!(captions.len(), 1);
        assert_eq!((captions[0].from, captions[0].to), (0, 89));
        assert!(!captions[0].over.commands.is_empty());
    }

    #[test]
    fn the_hash_of_a_chapter_has_all_that_makes_its_file_and_not_its_path() {
        let plan = |work: &str, height, captions| {
            let mut options = options(captions, Vec::new());
            options.work = work.into();
            options.format = export_format(height, None);
            export_plan(video(Vec::new()), options).unwrap().chapters.remove(0)
        };
        let base = plan("/w", None, CaptionsMode::Track);
        let hash = |chapter: &ExportChapter| export_chapter_hash(chapter, b"scene", b"wasm", "6.1");
        let same = hash(&base);
        assert_eq!(same.len(), 64);
        assert_eq!(hash(&plan("/other", None, CaptionsMode::Track)), same);
        let mut frames = base.clone();
        frames.frames.push(3);
        for changed in [
            hash(&frames),
            hash(&plan("/w", Some(1080), CaptionsMode::Track)),
            hash(&plan("/w", None, CaptionsMode::Picture)),
            export_chapter_hash(&base, b"other", b"wasm", "6.1"),
            export_chapter_hash(&base, b"scene", b"other", "6.1"),
            export_chapter_hash(&base, b"scene", b"wasm", "7.0"),
        ] {
            assert_ne!(changed, same);
        }
    }

    #[test]
    fn default_captions_are_a_track() {
        let mut default = options(CaptionsMode::Track, Vec::new());
        default.captions = None;
        let steps = export_plan(video(Vec::new()), default).unwrap();
        assert!(steps.chapters.iter().all(|c| c.captions.is_empty()));
        assert!(steps.ffmpeg.join(" ").contains(
            "-map 2:s:0 -c:s mov_text -metadata:s:s:0 language=eng -disposition:s:0 default"
        ));
    }

    #[test]
    fn captions_off_in_the_theme_are_a_track() {
        let mut off = options(CaptionsMode::Picture, Vec::new());
        off.captions_on = false;
        let steps = export_plan(video(Vec::new()), off).unwrap();
        assert!(steps.chapters.iter().all(|c| c.captions.is_empty()));
        assert!(steps.ffmpeg.join(" ").contains(
            "-map 2:s:0 -c:s mov_text -metadata:s:s:0 language=eng -disposition:s:0 default"
        ));
    }

    #[test]
    fn sync_is_within_one_frame() {
        assert!(export_sync("v.mp4".into(), 10.004, 10.0, 60).is_ok());
        let late = export_sync("v.mp4".into(), 10.1, 10.0, 60).unwrap_err();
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
