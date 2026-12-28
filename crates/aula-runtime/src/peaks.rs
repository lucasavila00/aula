//! The largest memory of each kind of work, measured. An estimate that is too low can fill the memory of a computer, and one
//! that is too high leaves its cores with no work. The memory of a process keeps what earlier work used, so each kind runs
//! alone in a new process.

use std::fs::File;
use std::hint::black_box;
use std::os::unix::fs::symlink;
use std::path::Path;
use std::process::Command;
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::{Duration, Instant};
use std::{env, fs, thread};

use aula_check::export::{ExportChapter, ShownClip, VideoFormat, chapter_args};
use aula_check::sheets::{Sheet, Tile};
use aula_contract::NarrationLanguage;
use aula_mobject::shapes::square;
use aula_narration::script::{Lexicon, VideoText};
use aula_scene::Recording;
use aula_site::catalog::voice_files;
use aula_site::hosted_file;
use aula_site::text_models::text_model;
use aula_stage::mix::{ChapterMix, Sound};
use aula_stage::music::{self, Bed, Chapter, Ducks, Mix};
use aula_stage::sound::encode;
use nix::fcntl::{FcntlArg, fcntl};
use nix::sys::resource::{UsageWho, getrusage};
use serde_json::json;

use crate::checking::mix_memory;
use crate::draw::{Encoder, PICTURES_MEMORY, Pictures, Scene, clip, clip_memory, pictures};
use crate::export_cloud::Folder;
use crate::ffmpeg::Stop;
use crate::isolates::ISOLATE_MEMORY;
use crate::mp4::{Ffmpeg, SoundToEncode, sound_memory};
use crate::nodes::NO_WORK;
use crate::voice::{SENTENCE_MEMORY, Voice};
use crate::{Disk, Kept, asset_cache};

/// The allocator of the program.
#[global_allocator]
static ALLOCATOR: mimalloc::MiMalloc = mimalloc::MiMalloc;

/// The variable with the kind of work of a new process.
const KIND: &str = "AULA_TEST_PEAK";
/// The variable with the folder of the clip of a new process.
const CLIP: &str = "AULA_TEST_CLIP";
/// What a new process prints before its number.
const PEAK: &str = "peak: ";

/// The samples of a minute.
const MINUTE: u32 = 60 * music::RATE as u32;

fn format_of(height: u32) -> VideoFormat {
    VideoFormat::new(height, Some(30))
}

/// The estimate of each kind of work.
fn kinds() -> Vec<(String, u64)> {
    let mixes = [1, 10].map(|minutes| (format!("mix {minutes}"), mix_memory(minutes * MINUTE)));
    // In a shorter sound, the program of ffmpeg itself is the most, and each build of ffmpeg has another size.
    let sound = ("sound 5".to_owned(), sound_memory(5 * MINUTE));
    let clips = [720, 1080, 2160]
        .map(|height| (format!("clip {height}"), clip_memory(format_of(height), 0)));
    let with_clips = ("embeds 720".to_owned(), clip_memory(format_of(720), 2));
    let others = [("sentence", SENTENCE_MEMORY), ("pictures", PICTURES_MEMORY)];
    others
        .map(|(kind, memory)| (kind.to_owned(), memory))
        .into_iter()
        .chain(mixes)
        .chain([sound])
        .chain(clips)
        .chain([with_clips])
        .collect()
}

/// A number of `/proc/self/status`, in bytes.
fn status(name: &str) -> u64 {
    let status = fs::read_to_string("/proc/self/status").expect("Linux has the file");
    let line = status.lines().find_map(|line| line.strip_prefix(name)).expect("Linux has the line");
    let number = line.trim_start_matches(':').trim().trim_end_matches(" kB");
    number.parse::<u64>().expect("a number") << 10
}

/// The most memory of `work` in this process, with that of its largest `ffmpeg`.
fn peak<T>(work: impl FnOnce() -> T) -> u64 {
    let before = status("VmRSS");
    // The start of the test can have used more: this sets `VmHWM` to the memory of now.
    fs::write("/proc/self/clear_refs", "5").expect("a process can write its own file");
    black_box(work());
    let ffmpeg = getrusage(UsageWho::RUSAGE_CHILDREN).expect("the system says it").max_rss();
    status("VmHWM") - before + ((ffmpeg as u64) << 10)
}

/// A square for ten seconds.
fn scene() -> Scene {
    let mut recording = Recording::default();
    for frame in 0..600 {
        recording.frame(&[square(1.0 + f64::from(frame) / 600.0)]);
    }
    Scene { bytes: recording.scene([0.0; 3]).to_bytes(), pictures: vec![] }
}

/// A new sentence of 22 words, the most of one sentence. The models are there, and no work space: another sentence can use
/// it at that moment.
fn sentence() -> u64 {
    let language = NarrationLanguage::En;
    let home = env::var("HOME").expect("a home folder");
    let cache = asset_cache(&home, &env::vars().collect());
    let file = |file| {
        let hosted = hosted_file(&file, None);
        cache.join(&hosted.path)
    };
    let voice = Voice {
        language,
        g2p: file(text_model(language).swap_remove(0)),
        weights: file(voice_files(language).swap_remove(0)),
        kept: Arc::new(Kept::new(1, 0)),
        files: Arc::new(Disk::default()),
        cache: cache.clone(),
    };
    let sentence = |text: &str| {
        let place = json!({ "file": "a.ts", "line": 1, "col": 1 });
        let text = json!({
            "title": { "place": place, "parts": [{ "text": text }] },
            "lexicon": { "place": place, "entries": [] },
            "paragraphPauseSeconds": 1, "sentencePauseSeconds": 1, "chapters": [],
        });
        let text: VideoText = serde_json::from_value(text).expect("a text");
        let lexicon = Lexicon::default();
        let part =
            voice.reads(|reader| Ok(text.read(0, &lexicon, reader))).expect("the G2P is there");
        let script = text.script(vec![part], aula_narration::lexicon::FrontEnd::of(language));
        script.cues[0][0].spoken_sentences().expect("sentences").swap_remove(0)
    };
    let short = sentence("A short one.");
    let long = "The international organization immediately published seventeen extraordinarily detailed photographs of \
        the northern mountains, while seven thousand visitors waited patiently beside the television station.";
    voice.speech(&short).expect("the voice is there");
    voice.kept.trim();
    peak(|| voice.speech(&sentence(long)).expect("it speaks").speech)
}

/// The final sound of a chapter with music and speech.
fn mix(minutes: u32) -> u64 {
    let track = music::track("major-125").expect("a track");
    let stem = |_: &_| (0..20 * music::RATE as i64).map(|i| (i * 7919 % 9973) as i16).collect();
    let stems = track.instruments.iter().map(stem).map(music::Take::new).collect();
    let bed = Bed::of(track.id, stems, Mix::DEFAULT, &Ducks::DEFAULT).expect("a bed");
    let length = minutes * MINUTE;
    peak(|| {
        let speech: Vec<f32> = (0..length).map(|i| (i % 997) as f32 / 997.0).collect();
        let chapter = Chapter {
            sample_rate: music::RATE,
            length,
            index: 1,
            count: 3,
            spans: vec![],
            lights: vec![],
            voices: vec![],
        };
        let mix = ChapterMix::new(&bed, &chapter).expect("a mix");
        let sound = mix.mix(&[Sound { at: 0, samples: &speech }]).expect("a sound");
        encode(&sound).expect("a file")
    })
}

/// The sound of an MP4 file with `minutes` chapters of a minute and no clip.
fn joined(minutes: usize) -> u64 {
    let out = tempfile::tempdir().expect("a folder");
    let path = |name: &str| out.path().join(name).to_string_lossy().into_owned();
    let sound: Vec<f32> = (0..MINUTE).map(|i| (i % 997) as f32 / 997.0).collect();
    fs::write(path("sound"), encode(&sound).expect("a file")).expect("a file");
    drop(sound);
    let captions = json!({ "on": true, "size": "medium", "colors": "white-on-dark" });
    let chapter = json!({
        "title": "", "samples": MINUTE, "sound": { "kind": "saved", "file": "sound", "tail": 0 },
        "scene": { "scene": { "name": "", "bytes": 0 }, "pictures": [] }, "width": 1, "height": 1, "background": "",
        "cardSeconds": 0, "paragraphs": [], "cues": [], "clips": [], "captions": [],
    });
    let chapters = vec![chapter; minutes];
    let times = json!({ "language": "en", "captions": captions, "markdown": "", "outlines": [], "chapters": chapters });
    let sound = SoundToEncode {
        folder: Folder { files: Arc::new(Disk::default()), path: out.path().to_owned() },
        times: Arc::new(serde_json::from_value(times).expect("times")),
        clips: vec![],
        wav: path("a.wav"),
        out: path("a.m4a"),
    };
    let ffmpeg = Ffmpeg::new(Arc::new(|| Ok(Command::new("ffmpeg"))), Arc::default());
    peak(|| sound.encode(&ffmpeg).unwrap_or_else(|_| panic!("ffmpeg makes the sound")))
}

/// A contact sheet of 16 pictures.
fn sheet() -> u64 {
    let scene = scene();
    let out = tempfile::tempdir().expect("a folder");
    let tile = |at: u32| Tile { name: at.to_string(), frame: at * 30, embed: None };
    let page = Sheet {
        folder: "sheet".to_owned(),
        file: "sheet.png".to_owned(),
        cols: 4,
        rows: 4,
        width: 854,
        height: 480,
        tiles: (0..16).map(tile).collect(),
    };
    let out = out.path().to_string_lossy();
    let sheet = Pictures { scene: &scene, out: &out, page: &page, guides: true };
    let made = peak(|| pictures(&Disk::default(), sheet, |_| Ok(Vec::new()), || Ok(())).is_ok());
    assert!(Path::new(&*out).join("sheet/sheet.png").exists());
    made
}

/// The video of a chapter with the height `height`, at the moment when each queue of ffmpeg is full: nobody reads its
/// output. The clip in the folder `CLIP` is over all its frames, as `clips` clips one after the other.
fn film(height: u32, clips: u32) -> u64 {
    let (scene, format) = (scene(), format_of(height));
    let out = tempfile::tempdir().expect("a folder");
    // This format writes each packet at once, and MP4 needs a file that ffmpeg can seek in.
    let pipe = out.path().join("a.ts");
    assert!(Command::new("mkfifo").arg(&pipe).status().expect("mkfifo starts").success());
    let unread = File::options().read(true).write(true).open(&pipe).expect("the pipe opens");
    fcntl(&unread, FcntlArg::F_SETPIPE_SZ(4096)).expect("the pipe gets small");
    let video = pipe.to_string_lossy().into_owned();
    let shown = |i| ShownClip {
        file: "clip.mp4".to_owned(),
        still: false,
        from: i * 600 / clips,
        to: (i + 1) * 600 / clips,
    };
    let clips = (0..clips).map(shown).collect();
    let background = "#112233".to_owned();
    let chapter = ExportChapter { frames: (0..600).collect(), captions: vec![], clips, background };
    let args = chapter_args(&chapter, format, &env::var(CLIP).unwrap_or_default(), &video);
    let (stop, drawn) = (Stop::default(), AtomicUsize::new(0));
    peak(|| {
        let mut command = Command::new("ffmpeg");
        command.args(["-hide_banner", "-loglevel", "error", "-y"]).args(&args);
        let encoder = Encoder { ffmpeg: &mut command, stop: &stop };
        let size = (format.width as u16, format.height as u16);
        let drew = |frames| drawn.store(frames, Ordering::Relaxed);
        thread::scope(|scope| {
            let film = scope.spawn(|| clip(&scene, &chapter, size, encoder, &drew).is_ok());
            // The queues are full when ffmpeg takes no frame for two seconds.
            let (mut last, mut since) = (0, Instant::now());
            while last < 10 || since.elapsed() < Duration::from_secs(2) {
                assert!(!film.is_finished(), "ffmpeg ended after {last} frames");
                thread::sleep(Duration::from_millis(50));
                let now = drawn.load(Ordering::Relaxed);
                if now != last {
                    (last, since) = (now, Instant::now());
                }
            }
            assert!(last < 600, "ffmpeg took all the frames");
            stop.end();
        });
    })
}

#[test]
#[ignore = "`the_estimates_hold` runs it in a new process for each kind"]
fn one_kind() {
    let kind = env::var(KIND).expect("a kind");
    let (name, number) = kind.split_once(' ').unwrap_or((&kind, "0"));
    let number = number.parse().expect("a number");
    let peak = match name {
        "sentence" => sentence(),
        "mix" => mix(number),
        "sound" => joined(number as usize),
        "pictures" => sheet(),
        "embeds" => film(number, 2),
        _ => film(number, 0),
    };
    println!("{PEAK}{peak}");
}

/// The most memory of the kind of work `kind`.
fn measured(kind: &str) -> u64 {
    let this = env::current_exe().expect("the test program");
    let mut command = Command::new(this);
    command.args(["--exact", "peaks::one_kind", "--ignored", "--nocapture"]).env(KIND, kind);
    // Not in the new process, which counts each ffmpeg that it starts.
    let folder = tempfile::tempdir().expect("a folder");
    if kind.starts_with("embeds") {
        let clip = "-v error -f lavfi -i testsrc2=s=3840x2160:r=30:d=1 -c:v libx264 -preset superfast -pix_fmt yuv420p";
        let mut ffmpeg = Command::new("ffmpeg");
        ffmpeg.args(clip.split(' ')).arg(folder.path().join("clip.mp4"));
        assert!(ffmpeg.status().expect("ffmpeg starts").success());
        command.env(CLIP, folder.path());
    }
    let ran = command.output().expect("the test program starts");
    let text = String::from_utf8_lossy(&ran.stdout);
    let peak = text.lines().find_map(|line| line.split_once(PEAK)?.1.parse().ok());
    peak.unwrap_or_else(|| panic!("{kind}: {text}\n{}", String::from_utf8_lossy(&ran.stderr)))
}

/// The most memory of the process of `aula check` for all the fixtures, one step at a time in one isolate.
fn checked() -> u64 {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    let program = root.join("target/aula");
    let mut command = Command::new("taskset");
    // The first core that this process can use.
    let cores = fs::read_to_string("/proc/self/status").expect("Linux has the file");
    let cores = cores.lines().find_map(|line| line.strip_prefix("Cpus_allowed_list:"));
    let core = cores.expect("Linux has the line").trim().split([',', '-']).next().expect("a core");
    command.args(["-c", core]).arg(program).args(["check", "--isolation", "process"]);
    // The next check runs no code of the chapters that did not change: this one has a new cache.
    let cache = tempfile::tempdir().expect("a folder");
    let home = env::var("HOME").expect("a home folder");
    let of_all = asset_cache(&home, &env::vars().collect());
    symlink(of_all.join("cdn"), cache.path().join("cdn")).expect("a link");
    command.env("AULA_CACHE", cache.path());
    let ran = command.current_dir(root.join("fixtures")).output().expect("pnpm build:aula made it");
    assert!(ran.status.success(), "{}", String::from_utf8_lossy(&ran.stdout));
    (getrusage(UsageWho::RUSAGE_CHILDREN).expect("the system says it").max_rss() as u64) << 10
}

#[test]
fn the_estimates_hold() {
    let check = ("a check with one isolate".to_owned(), NO_WORK + ISOLATE_MEMORY, checked());
    let others = kinds().into_iter().map(|(kind, estimate)| {
        let since = Instant::now();
        let peak = measured(&kind);
        eprintln!("TIME {kind} {:?}", since.elapsed());
        (kind, estimate, peak)
    });
    let version = Command::new("ffmpeg").arg("-version").output().expect("ffmpeg starts");
    // Its queues are shorter.
    let old = String::from_utf8_lossy(&version.stdout).starts_with("ffmpeg version 6");
    // The peak of `embeds` depends on the timing of the threads of ffmpeg, and its estimate is the largest one.
    let lower = |kind: &str| kind.starts_with("embeds") || (old && kind.starts_with("clip"));
    let mut wrong = Vec::new();
    for (kind, estimate, peak) in [check].into_iter().chain(others) {
        let line = format!(
            "{kind}: the peak is {} MB, and the estimate {} MB",
            peak >> 20,
            estimate >> 20
        );
        println!("{line}");
        let high = estimate * 2 > peak * 3 && !lower(&kind);
        if peak > estimate || high {
            wrong.push(line);
        }
    }
    assert!(
        wrong.is_empty(),
        "an estimate is under the peak, or over 1.5 times the peak:\n{}",
        wrong.join("\n")
    );
}
