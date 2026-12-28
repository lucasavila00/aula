//! `aula export`: its files, the arguments of its ffmpeg and its lines.

use aula_command::Captions;
use aula_contract::{CaptionColors, CaptionSize, NarrationLanguage};
use aula_diagnostic::Diagnostic;
use aula_narration::captions::{CaptionedVideo, srt};
use aula_stage::timeline::{Video, VideoChapter};
use aula_stage::{Clock, EmbedKind};
use serde::Serialize;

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

/// The arguments for ffmpeg to read `file`, a clip or a picture of the author: only as a file of the disk, and only as one of
/// `formats`, the names of ffmpeg. The content of a file can be of another format than its name says.
fn author_input(formats: &str, file: &str) -> [String; 6] {
    ["-protocol_whitelist", "file", "-format_whitelist", formats, "-i", file].map(str::to_owned)
}

/// The arguments for ffmpeg to read the clip `file`: an MP4, WebM, WAV or MP3 file, as `embed` takes.
#[must_use]
pub fn clip_input(file: &str) -> [String; 6] {
    author_input("mp4,webm,wav,mp3", file)
}

/// The size and the rate of the video.
#[derive(Clone, Copy, Debug, Serialize)]
pub struct VideoFormat {
    /// The width, in pixels.
    pub width: u32,
    /// The height, in pixels.
    pub height: u32,
    /// The frames of one second.
    pub fps: u32,
}

impl VideoFormat {
    /// The format with `height` lines, and `--fps`: 60 by default.
    #[must_use]
    pub fn new(height: u32, fps: Option<u32>) -> Self {
        Self { width: height * 16 / 9, height, fps: fps.unwrap_or(60) }
    }
}

/// The picture of a clip in the video of a chapter.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct ShownClip {
    /// The name of its file, or of the picture of a sound.
    pub file: String,
    /// Whether the file is one picture.
    pub still: bool,
    /// Its first frame in the video of the chapter.
    pub from: u32,
    /// The frame after its last one.
    pub to: u32,
}

/// A clip that can have sound.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct HeardClip {
    /// The name of its file.
    pub file: String,
    /// The second of the video where it starts.
    pub at: f64,
    /// Its seconds.
    pub seconds: f64,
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
}

/// A caption over the frames `from..to` of a chapter, as draw commands.
#[derive(Clone, Debug, Serialize)]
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

/// All that decides the video of one chapter, but its scene and its format.
#[derive(Clone, Debug, Serialize)]
pub struct ExportChapter {
    /// The frame of the scene for each frame of the video.
    pub frames: Vec<u32>,
    /// The captions to draw over the frames.
    pub captions: Vec<ExportCaption>,
    /// The clips to show over the frames, in order.
    pub clips: Vec<ShownClip>,
    /// The colour around a clip (`#RRGGBB`).
    pub background: String,
}

/// The files of an export, and its last ffmpeg.
#[derive(Clone, Debug)]
pub struct ExportPlan {
    /// The videos of the chapters: each file, and what it shows.
    pub chapters: Vec<(String, ExportChapter)>,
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

/// The ffmpeg arguments of the video of `chapter`: the raw RGBA frames on its stdin with its clips over them, encoded to
/// `out` as H.264 with `yuv420p` at CRF 20, the `superfast` preset tuned for animation, with one thread because the chapters
/// encode in parallel. The clips are in `folder`. `clip_memory` of `aula-runtime` has its memory: these arguments decide it.
///
/// The last ffmpeg joins the videos with no new encoding. So each one must have the same stream header, with clips or not.
#[must_use]
pub fn chapter_args(
    chapter: &ExportChapter,
    format: VideoFormat,
    folder: &str,
    out: &str,
) -> Vec<String> {
    let size = format!("{}x{}", format.width, format.height);
    let fps = format.fps.to_string();
    let input = ["-f", "rawvideo", "-pix_fmt", "rgba", "-s", &size, "-r", &fps, "-i", "-"];
    let mut args = input.map(str::to_owned).to_vec();
    if !chapter.clips.is_empty() {
        args.extend(overlay_args(chapter, format, folder));
    }
    let codec = [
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
        out,
    ];
    args.extend(codec.map(str::to_owned));
    args
}

/// The ffmpeg arguments that lay the clips of `chapter` over its frames (input 0). A clip shows from its first frame to the
/// one before its end, and its last picture stays when it is shorter.
fn overlay_args(chapter: &ExportChapter, format: VideoFormat, folder: &str) -> Vec<String> {
    let VideoFormat { width, height, fps } = format;
    let box_height = height - (NOTICE_BAND_SHARE * f64::from(height)).round() as u32;
    // The colours of a clip have the range of the frames, and no tag: from its version 7, ffmpeg gives the tag of a clip to all the
    // frames, and changes their colours and the stream header.
    let fit = format!(
        "fps={fps},scale={width}:{box_height}:force_original_aspect_ratio=decrease:out_range=tv,\
         pad={width}:{box_height}:(ow-iw)/2:(oh-ih)/2:color={},setsar=1,\
         setparams=range=unknown:color_primaries=unknown:color_trc=unknown:colorspace=unknown",
        chapter.background
    );
    let mut args = Vec::new();
    let mut graph = Vec::new();
    let mut video = "0:v".to_owned();
    for (i, ShownClip { file, still, from, to }) in chapter.clips.iter().enumerate() {
        let length = format!("{:.6}", f64::from(to - from) / f64::from(fps));
        let file = format!("{folder}/{file}");
        args.extend(["-threads", "1"].map(str::to_owned));
        if *still {
            let rate = fps.to_string();
            args.extend(["-loop", "1", "-framerate", &rate, "-t", &length].map(str::to_owned));
            args.extend(author_input("png_pipe,jpeg_pipe,image2", &file));
        } else {
            args.extend(["-t", &length].map(str::to_owned));
            args.extend(clip_input(&file));
        }
        graph.push(format!("[{}:v]{fit},setpts=PTS-STARTPTS+{from}/{fps}/TB[o{i}]", i + 1));
        let last = to.saturating_sub(1);
        graph.push(format!(
            "[{video}][o{i}]overlay=eof_action=repeat:enable='between(n,{from},{last})'[v{i}]"
        ));
        video = format!("v{i}");
    }
    let map = format!("[{video}]");
    let filters =
        ["-filter_complex_threads", "1", "-filter_complex", &graph.join(";"), "-map", &map];
    args.extend(filters.map(str::to_owned));
    args
}

/// The ffmpeg arguments of the sound of a video: the sound `wav` with that of each of `clips`, which are in `folder`, encoded
/// to `out`. Each sound becomes 48 kHz mono before the mix.
#[must_use]
pub fn sound_args(wav: &str, clips: &[HeardClip], folder: &str, out: &str) -> Vec<String> {
    let mut args = ["-i", wav].map(str::to_owned).to_vec();
    if clips.is_empty() {
        args.extend(["-af", RESAMPLE].map(str::to_owned));
    } else {
        let mut graph = vec![format!("[0:a]{RESAMPLE}[video]")];
        let mut sounds = String::new();
        for (i, HeardClip { file, at, seconds }) in clips.iter().enumerate() {
            args.extend(["-t".to_owned(), format!("{seconds:.3}")]);
            args.extend(clip_input(&format!("{folder}/{file}")));
            let ms = (at * 1000.0).round();
            graph.push(format!(
                "[{}:a]{RESAMPLE},aformat=channel_layouts=mono,adelay={ms}:all=1[a{i}]",
                i + 1
            ));
            sounds.push_str(&format!("[a{i}]"));
        }
        graph.push(format!(
            "[video]{sounds}amix=inputs={}:duration=first:normalize=0[mix]",
            clips.len() + 1
        ));
        args.extend(["-filter_complex", &graph.join(";"), "-map", "[mix]"].map(str::to_owned));
    }
    args.extend(AUDIO.map(str::to_owned));
    args.push(out.to_owned());
    args
}

/// The clips of `video` that can have sound, in order.
#[must_use]
pub fn heard_clips(video: &Video) -> Vec<HeardClip> {
    let clips = video.chapters.iter().flat_map(|chapter| &chapter.clips);
    let heard = clips.map(|clip| HeardClip {
        file: clip.path.clone(),
        at: clip.start.seconds,
        seconds: clip.end.seconds - clip.start.seconds,
    });
    heard.collect()
}

/// The clips of `chapter` with a picture: a video, or a sound with its own picture.
fn shown_clips(clock: &Clock, chapter: &VideoChapter) -> Vec<ShownClip> {
    let shown = chapter.clips.iter().filter_map(|clip| {
        let (file, still) = match clip.kind {
            EmbedKind::Video => (&clip.path, false),
            EmbedKind::Sound => (clip.image.as_ref()?, true),
        };
        let (from, to) = (chapter.frame(clock, clip.start), chapter.frame(clock, clip.end));
        Some(ShownClip { file: file.clone(), still, from, to })
    });
    shown.collect()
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

/// The plan of the export of `video`. The last ffmpeg only copies: it joins the videos of the chapters, and adds the sound
/// (AAC-LC at 48 kHz, 256 kb/s, mono). The captions are a `mov_text` track in the language of the video with the `default`
/// disposition (`track`, the default). The file has its index at the start (`+faststart`) and the notice in its `comment` and
/// `copyright` tags.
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
    let chapters: Vec<(String, ExportChapter)> = options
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
            let shown = ExportChapter {
                frames: chapter.frames.iter().map(|&frame| frame as u32).collect(),
                captions,
                clips: shown_clips(&video.clock, chapter),
                background: options.background.to_owned(),
            };
            (work(&format!("{name}.mp4")), shown)
        })
        .collect();
    let audio = work("sound.m4a");
    let concat = (
        work("concat.txt"),
        chapters.iter().map(|(file, _)| format!("file '{file}'\n")).collect::<String>(),
    );
    let captions = (work("captions.srt"), srt(blocks.iter().flatten()));

    let inputs = ["-f", "concat", "-safe", "0", "-i", &concat.0, "-i", &audio, "-i", &captions.0];
    let maps = ["-map", "0:v:0", "-map", "1:a:0"];
    let mut args: Vec<String> = inputs.into_iter().chain(maps).map(str::to_owned).collect();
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
    args.extend(["-c:v", "copy", "-c:a", "copy", "-movflags", "+faststart"].map(str::to_owned));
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
    let line = format!("video {video:.2}s  narration {narration:.2}s  diff {sign}{diff:.2}s");
    // `Clock::frame_seconds` reads only the frame rate.
    let fps = f64::from(fps);
    if diff.abs() > (Clock { rate: fps, fps }).frame_seconds(1) {
        let message =
            format!("Out of sync: video and narration differ by more than one frame ({out})");
        return Err(Diagnostic::error(message).hint(line));
    }
    Ok(())
}

/// The line of an export of the video `name` that stops after its check.
#[must_use]
pub fn stopped_line(name: &str) -> String {
    format!("export {name}: stopped at check: fix the errors above")
}

/// The result of an export: the MP4 file, its length in seconds, its voice and the track of its music.
#[must_use]
pub fn result_line(file: &str, seconds: f64, voice: &str, music: Option<&str>) -> String {
    let music = music.map(|track| format!(", music {track}")).unwrap_or_default();
    format!("{file}: {}, voice {voice}{music}", aula_stage::numbers::duration_text(seconds))
}

#[cfg(test)]
mod tests {
    use aula_contract::ThemeCaptions;
    use aula_narration::captions::Block;
    use aula_stage::timeline::{Time, VideoClip};

    use super::*;

    #[test]
    fn the_lines_of_an_export() {
        assert_eq!(stopped_line("demo"), "export demo: stopped at check: fix the errors above");
        let voice = "aula/george";
        assert_eq!(
            result_line("out.mp4", 252.0, voice, Some("major-125")),
            "out.mp4: 4 min 12 s, voice aula/george, music major-125"
        );
        assert_eq!(
            result_line("out.mp4", 12.44, voice, None),
            "out.mp4: 12.4 s, voice aula/george"
        );
    }

    /// The arguments of the video of the last chapter of `video`.
    fn args(video: &CaptionedVideo) -> String {
        let steps = plan(video, Some(Captions::Track), true);
        let (file, chapter) = steps.chapters.last().unwrap();
        chapter_args(chapter, VideoFormat::new(720, None), "/s", file).join(" ")
    }

    const INPUT: &str = "-f rawvideo -pix_fmt rgba -s 1280x720 -r 60 -i -";
    const CODEC: &str = "-c:v libx264 -preset superfast -tune animation -crf 20 -threads 1 -pix_fmt yuv420p /w/01-one.mp4";

    #[test]
    fn the_arguments_of_the_video_of_a_chapter() {
        assert_eq!(args(&video(vec![])), format!("{INPUT} {CODEC}"));
    }

    #[test]
    fn a_clip_is_in_the_video_of_its_chapter_and_the_last_ffmpeg_copies() {
        let clip = VideoClip {
            path: "clip.mp4".into(),
            image: None,
            kind: EmbedKind::Video,
            start: time(2.5),
            end: time(3.0),
        };
        let video = video(vec![clip]);
        let ffmpeg = args(&video);
        assert!(ffmpeg.starts_with(&format!("{INPUT} -threads 1 -t 0.500000 ")), "{ffmpeg}");
        assert!(ffmpeg.contains("-i /s/clip.mp4 "), "{ffmpeg}");
        assert!(ffmpeg.contains("enable='between(n,30,59)'"), "{ffmpeg}");
        assert!(ffmpeg.ends_with(CODEC), "{ffmpeg}");
        let last = plan(&video, Some(Captions::Track), true).ffmpeg.join(" ");
        assert!(last.contains("-c:v copy -c:a copy"), "{last}");

        let clips = heard_clips(&video.video);
        assert_eq!(clips, [HeardClip { file: "clip.mp4".into(), at: 2.5, seconds: 0.5 }]);
        let sound = sound_args("/w/a.wav", &clips, "/s", "/w/a.m4a").join(" ");
        assert!(sound.contains("adelay=2500:all=1"), "{sound}");
        assert!(sound.ends_with("-c:a aac -b:a 256k -ar 48000 -ac 1 -aac_coder fast /w/a.m4a"));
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
        let chapter = |start: f64, clips: Vec<VideoClip>| VideoChapter {
            start: time(start),
            end: time(start + 2.0),
            frames: (0..120).collect(),
            cues: Vec::new(),
            clips,
        };
        CaptionedVideo {
            video: Video {
                clock: Clock { rate: 24000.0, fps: 60.0 },
                end: time(4.0),
                chapters: vec![chapter(0.0, Vec::new()), chapter(2.0, clips)],
            },
            captions: vec![vec![block()], vec![block()]],
            outlines: vec![1, 1, 1, 0, 0],
        }
    }

    /// The plan of `video` with `--captions <captions>` and with captions in the theme or not.
    fn plan(video: &CaptionedVideo, captions: Option<Captions>, on: bool) -> ExportPlan {
        let (size, colors) = (CaptionSize::Medium, CaptionColors::WhiteOnDark);
        let look = SnapshotLook {
            narrator: "aula/george".into(),
            notice: Some("CC BY".into()),
            captions: ThemeCaptions { on, size, colors },
            music: None,
        };
        let options = ExportOptions {
            work: "/w",
            out: "/o/v.mp4",
            chapters: &["00-title".into(), "01-one".into()],
            format: VideoFormat::new(720, None),
            captions,
            look: &look,
            background: "#112233",
            language: NarrationLanguage::En,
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
        let steps = plan(&video(vec![]), Some(Captions::Picture), true);
        let captions = &steps.chapters[0].1.captions;
        assert_eq!(captions.len(), 1);
        assert_eq!((captions[0].from, captions[0].to), (0, 89));
        assert!(!captions[0].commands.is_empty());
    }

    #[test]
    fn default_captions_are_a_track() {
        let steps = plan(&video(vec![]), None, true);
        assert!(steps.chapters.iter().all(|(_, one)| one.captions.is_empty()));
        assert!(steps.ffmpeg.join(" ").contains(
            "-map 2:s:0 -c:s mov_text -metadata:s:s:0 language=eng -disposition:s:0 default"
        ));
    }

    #[test]
    fn captions_off_in_the_theme_are_a_track() {
        let steps = plan(&video(vec![]), Some(Captions::Picture), false);
        assert!(steps.chapters.iter().all(|(_, one)| one.captions.is_empty()));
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
}
