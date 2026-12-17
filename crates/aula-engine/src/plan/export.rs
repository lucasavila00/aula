//! The steps and the ffmpeg arguments of `aula export`.

use aula_diagnostic as d;

use crate::bindings::aula::engine::types::{Diagnostic, EmbedKind};
use crate::bindings::exports::aula::engine::engine::{
    CaptionsMode, ExportChapter, ExportClip, ExportDrawn, ExportEvent, ExportMusic, ExportOptions,
    ExportSteps, Guest, TimedVideo, VideoClip, VideoFormat,
};

/// The one resample of the audio to 48 kHz, with a long filter (swresample, in every ffmpeg). A
/// filter of 64 taps with the cutoff at 0.97 makes a tone at 11 kHz 0.12 dB weaker; 256 taps with
/// the cutoff at 0.99 keep it.
const RESAMPLE: &str = "aresample=48000:filter_size=256:phase_shift=10:cutoff=0.99";

/// The audio codec of `aula export`: AAC-LC at 48 kHz, 256 kb/s, one channel.
const AUDIO: [&str; 8] = ["-c:a", "aac", "-b:a", "256k", "-ar", "48000", "-ac", "1"];

/// The format of the export (`export-format`): H.264 at 1280×720 and 60 fps by default.
pub(crate) fn export_format(height: Option<u32>, fps: Option<u32>) -> VideoFormat {
    let height = height.unwrap_or(720);
    VideoFormat { width: height * 16 / 9, height, fps: fps.unwrap_or(60) }
}

/// The plan of the export (`export-plan`). The chapter videos are joined, the narration is muxed
/// (AAC-LC at 48 kHz, 256 kb/s, mono, resampled once), and the captions are a `mov_text` track
/// in the language of the video with the `default` disposition when `track`. The clips go over
/// the picture and into the audio: with some, the video is encoded again (H.264). The file has
/// its index at the start (`+faststart`) and the notice in its `comment` and `copyright` tags.
pub(crate) fn export_plan(
    video: TimedVideo,
    options: ExportOptions,
) -> Result<ExportSteps, Diagnostic> {
    let language = crate::Component::subtitle_language(options.language.clone())?;
    let burn = options.captions == CaptionsMode::Picture && options.captions_on;
    let track = options.captions == CaptionsMode::Track
        || (options.captions == CaptionsMode::Picture && !options.captions_on);
    let srt = (options.captions == CaptionsMode::Srt).then(|| {
        options.out.strip_suffix(".mp4").map_or(options.out.clone(), |base| format!("{base}.srt"))
    });
    let work = |file: &str| format!("{}/{file}", options.work);
    let chapters: Vec<ExportChapter> = options
        .chapters
        .iter()
        .zip(&video.chapters)
        .map(|(name, chapter)| ExportChapter {
            video: work(&format!("{name}.mp4")),
            frames: chapter.frames.clone(),
            captions: if burn { chapter.captions.clone() } else { Vec::new() },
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
        &["-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p"]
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

/// The sync line (`export-sync`): the video must be as long as the narration, within one frame.
pub(crate) fn export_sync(
    out: String,
    video: f64,
    narration: f64,
    fps: u32,
) -> Result<String, Diagnostic> {
    let diff = video - narration;
    let sign = if diff >= 0.0 { "+" } else { "" };
    let line = format!(
        "video {}s  narration {}s  diff {sign}{}s",
        fixed(video, 2),
        fixed(narration, 2),
        fixed(diff, 2)
    );
    if diff.abs() > 1.0 / f64::from(fps) {
        let message =
            format!("Out of sync: video and narration differ by more than one frame ({out})");
        return Err(crate::convert::diagnostic(&d::Diagnostic::error(message).hint(line)));
    }
    Ok(line)
}

/// The line of `aula export` for `event` (`export-line`).
pub(crate) fn export_line(event: ExportEvent) -> String {
    match event {
        ExportEvent::Stopped(name) => {
            format!("export {name}: stopped at check: fix the errors above")
        }
        ExportEvent::Drawn(ExportDrawn { done, total, name, ok }) => {
            format!("[{done}/{total}] {name}: {}", if ok { "drawn" } else { "FAILED" })
        }
        ExportEvent::Narrated(seconds) => {
            let minutes = seconds / 60.0;
            let text = if minutes.is_finite() {
                fixed(minutes, 1)
            } else {
                crate::check::js_number(minutes)
            };
            format!("Narrated {text} minutes")
        }
        ExportEvent::Music(ExportMusic { bed, seed }) => {
            format!("Music: {bed} (seed {})", crate::check::quoted(&seed))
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
/// less the notice band (the notice of the video shows under a clip too), on `background`.
fn clip_box(options: &ExportOptions) -> String {
    let VideoFormat { width, height, fps } = options.format;
    let height = height - (options.notice_band * f64::from(height)).round() as u32;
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
        let drawn = |ok| ExportDrawn { done: 2, total: 5, name: "intro".into(), ok };
        assert_eq!(export_line(ExportEvent::Drawn(drawn(true))), "[2/5] intro: drawn");
        assert_eq!(export_line(ExportEvent::Drawn(drawn(false))), "[2/5] intro: FAILED");
        assert_eq!(export_line(ExportEvent::Narrated(192.0)), "Narrated 3.2 minutes");
        assert_eq!(export_line(ExportEvent::Narrated(f64::NAN)), "Narrated NaN minutes");
        let music = ExportMusic { bed: "major-125: pulse-2".into(), seed: "a\"b".into() };
        assert_eq!(
            export_line(ExportEvent::Music(music)),
            "Music: major-125: pulse-2 (seed \"a\\\"b\")"
        );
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
        }
    }

    fn options(captions: CaptionsMode, clips: Vec<ExportClip>) -> ExportOptions {
        ExportOptions {
            work: "/w".into(),
            out: "/o/v.mp4".into(),
            chapters: vec!["00-title".into(), "01-one".into()],
            format: export_format(None, None),
            captions,
            captions_on: true,
            notice_band: 0.05,
            background: "#112233".into(),
            notice: Some("CC BY".into()),
            language: "en-GB".into(),
            clips,
        }
    }

    fn clip(kind: EmbedKind, image: Option<&str>, start: f64, end: f64) -> VideoClip {
        VideoClip {
            path: "clip".into(),
            image: image.map(str::to_string),
            kind,
            start: time(start),
            end: time(end),
        }
    }

    #[test]
    fn the_format_is_16_by_9_and_720_at_60_by_default() {
        let f = export_format(None, None);
        assert_eq!((f.width, f.height, f.fps), (1280, 720, 60));
        let f = export_format(Some(1080), Some(30));
        assert_eq!((f.width, f.height, f.fps), (1920, 1080, 30));
    }

    #[test]
    fn with_no_clip_the_video_is_copied_and_the_captions_are_burned() {
        let steps =
            export_plan(video(Vec::new()), options(CaptionsMode::Picture, Vec::new())).unwrap();
        assert_eq!(
            steps.ffmpeg.join(" "),
            "-f concat -safe 0 -i /w/concat.txt -i /w/narration.wav -i /w/captions.srt \
             -map 0:v:0 -map 1:a:0 -af aresample=48000:filter_size=256:phase_shift=10:cutoff=0.99 \
             -c:v copy -c:a aac -b:a 256k -ar 48000 -ac 1 -movflags +faststart \
             -metadata comment=CC BY -metadata copyright=CC BY /o/v.mp4"
        );
        assert_eq!(steps.audio, "/w/narration.wav");
        assert_eq!(steps.concat.1, "file '/w/00-title.mp4'\nfile '/w/01-one.mp4'\n");
        assert_eq!(steps.captions.0, "/w/captions.srt");
        assert!(steps.captions.1.starts_with("1\n00:00:00,000 --> 00:00:01,500\nHello there\n"));
        assert_eq!(steps.chapters[1].video, "/w/01-one.mp4");
        assert_eq!(steps.chapters[1].frames, vec![0, 1, 2]);
        assert_eq!(steps.chapters[1].captions.len(), 1);
        assert_eq!(steps.srt, None);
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
    fn srt_writes_the_file_next_to_the_mp4_with_no_track() {
        let steps = export_plan(video(Vec::new()), options(CaptionsMode::Srt, Vec::new())).unwrap();
        assert_eq!(steps.srt.as_deref(), Some("/o/v.srt"));
        assert!(!steps.ffmpeg.join(" ").contains("mov_text"));
        assert!(steps.chapters.iter().all(|c| c.captions.is_empty()));
    }

    #[test]
    fn clips_go_over_the_picture_and_into_the_audio() {
        let clips = vec![
            clip(EmbedKind::Video, None, 0.5, 1.25),
            clip(EmbedKind::Sound, Some("pic"), 1.0625, 2.0),
        ];
        let on_disk = vec![
            ExportClip { file: "/r/a.mp4".into(), picture: None, heard: false },
            ExportClip { file: "/r/b.wav".into(), picture: Some("/r/b.png".into()), heard: true },
        ];
        let mut opts = options(CaptionsMode::Track, on_disk);
        opts.notice = None;
        let steps = export_plan(video(clips), opts).unwrap();
        let fit = "fps=60,scale=1280:684:force_original_aspect_ratio=decrease,\
                   pad=1280:684:(ow-iw)/2:(oh-ih)/2:color=#112233,setsar=1";
        let graph = [
            format!("[3:v]{fit},setpts=PTS-STARTPTS+0.500/TB[o0]"),
            "[0:v][o0]overlay=eof_action=repeat:enable='between(t,0.500,1.250)'[v0]".into(),
            format!("[5:v]{fit},setpts=PTS-STARTPTS+1.063/TB[o1]"),
            "[v0][o1]overlay=eof_action=repeat:enable='between(t,1.063,2.000)'[v1]".into(),
            format!("[4:a]{RESAMPLE},aformat=channel_layouts=mono,adelay=1063:all=1[a1]"),
            format!("[1:a]{RESAMPLE}[narration]"),
            "[narration][a1]amix=inputs=2:duration=first:normalize=0[mix]".into(),
        ]
        .join(";");
        let expected = [
            "-f",
            "concat",
            "-safe",
            "0",
            "-i",
            "/w/concat.txt",
            "-i",
            "/w/narration.wav",
            "-i",
            "/w/captions.srt",
            "-t",
            "0.750",
            "-i",
            "/r/a.mp4",
            "-t",
            "0.938",
            "-i",
            "/r/b.wav",
            "-loop",
            "1",
            "-framerate",
            "60",
            "-t",
            "0.938",
            "-i",
            "/r/b.png",
            "-filter_complex",
            &graph,
            "-map",
            "[v1]",
            "-map",
            "[mix]",
            "-map",
            "2:s:0",
            "-c:s",
            "mov_text",
            "-metadata:s:s:0",
            "language=eng",
            "-disposition:s:0",
            "default",
            "-c:v",
            "libx264",
            "-preset",
            "medium",
            "-crf",
            "18",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-b:a",
            "256k",
            "-ar",
            "48000",
            "-ac",
            "1",
            "-movflags",
            "+faststart",
            "/o/v.mp4",
        ];
        assert_eq!(steps.ffmpeg, expected);
    }

    #[test]
    fn a_language_with_no_code_is_an_error() {
        let mut opts = options(CaptionsMode::Off, Vec::new());
        opts.language = "xx".into();
        assert!(export_plan(video(Vec::new()), opts).is_err());
    }

    #[test]
    fn sync_is_within_one_frame() {
        assert_eq!(
            export_sync("v.mp4".into(), 10.004, 10.0, 60).unwrap(),
            "video 10.00s  narration 10.00s  diff +0.00s"
        );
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
