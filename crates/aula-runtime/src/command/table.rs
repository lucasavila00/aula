//! The table of the commands: for each command its arguments, its options and its texts.

use super::CommandName;

/// An argument of a command, in its place on the command line.
pub struct Argument {
    /// The name in the usage line, such as `<out>`.
    pub name: &'static str,
    pub count: Count,
    pub about: &'static str,
}

/// How many times an argument can be there.
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Count {
    One,
    /// One or none. No argument is after it.
    Optional,
    /// Any number. No argument is after it.
    Any,
}

/// An option.
pub struct OptionRow {
    pub name: &'static str,
    /// The name of its value, such as `<id>`. `None`: it takes no value.
    pub value: Option<&'static str>,
    /// The values that it takes. Empty: each text.
    pub choices: &'static [&'static str],
    pub about: &'static str,
}

/// A command: its arguments and options in the order of its usage line, its line in the list of the commands, and the
/// text of its help.
pub struct CommandRow {
    pub name: CommandName,
    pub arguments: &'static [Argument],
    pub options: &'static [&'static str],
    /// Those of `options` that a command line can have more than one time.
    pub repeated: &'static [&'static str],
    /// Those of `options` that the command needs.
    pub required: &'static [&'static str],
    pub summary: &'static str,
    pub description: &'static str,
}

/// The option that each command of a project takes. Only the help has it, not the usage line.
pub const PROJECT: &str = "--project";
/// The options that each command takes that runs the code of a video on the computer of a person. Only the help has them.
pub const ISOLATION: &str = "--isolation";
pub const CLOUD: &str = "--cloud";

macro_rules! one_video {
    () => {
        "It needs one video: give --video <id>. <chapter>[:<line>] limits it to a chapter, or to the paragraph that holds that line of the chapter module."
    };
}

/// The number of `GIGABYTES_OF_4K`, for the help: `concat!` takes no constant.
macro_rules! gigabytes_of_4k {
    () => {
        7
    };
}

/// The least memory of an export with more than 1440 lines, in GB. With less, only one or two chapters are made at a time.
pub(crate) const GIGABYTES_OF_4K: u64 = gigabytes_of_4k!();

const CHAPTER_LINE: Argument = Argument {
    name: "<chapter>[:<line>]",
    count: Count::Any,
    about: "the number of a chapter (1 is the first, 0 the intro); with :<line>, only the paragraph that holds that line",
};

/// The options, in the order of the usage lines.
pub const OPTIONS: &[OptionRow] = &[
    OptionRow {
        name: "--project",
        value: Some("<folder>"),
        choices: &[],
        about: "read the aula.json of this folder (default: the current folder)",
    },
    OptionRow {
        name: "--video",
        value: Some("<id>"),
        choices: &[],
        about: "the localId of a video, from aula.json",
    },
    OptionRow {
        name: "--json",
        value: None,
        choices: &[],
        about: "print the result as one JSON object",
    },
    OptionRow {
        name: "--words",
        value: None,
        choices: &[],
        about: "print only the spoken words, by chapter: its heading, then its paragraphs (default: the whole timeline)",
    },
    OptionRow {
        name: "--text",
        value: Some("<phrase>"),
        choices: &[],
        about: "speak this phrase, and no sentence of a video. It needs no project",
    },
    OptionRow {
        name: "--speech-server",
        value: Some("<url>"),
        choices: &[],
        about: "the URL of the speech server, which speaks each voice that is not of aula: a narration URL of aula-cloud, or a server of your own (default: only the voice of aula speaks)",
    },
    OptionRow {
        name: "--dry-run",
        value: None,
        choices: &[],
        about: "print what the command would do, and change nothing",
    },
    OptionRow {
        name: "--no-guides",
        value: None,
        choices: &[],
        about: "leave out the dashed guide of the safe area from the stills (default: draw it)",
    },
    OptionRow {
        name: "--narrator",
        value: Some("<voice>"),
        choices: &[],
        about: "speak with this voice, and not with the narrator of the video, for example aula/george. The source does not change (default: the narrator of the video)",
    },
    OptionRow {
        name: "--track",
        value: Some("<id>"),
        choices: &[],
        about: "only this music track, for example minor-94 (default: all of them)",
    },
    OptionRow {
        name: "--seed",
        value: Some("<text>"),
        choices: &[],
        about: "the seed of the mix, as in music.seed of a video. Give it more than one time for more mixes of each track (default: aula)",
    },
    OptionRow {
        name: "--captions",
        value: Some("<picture|track|srt|off>"),
        choices: &["picture", "track", "srt", "off"],
        about: "track: a clean picture and a caption track in the MP4, on by default, for a site that shows its own captions; picture: draw the captions in the picture, as the player shows them (theme.captions); srt: a clean picture and an SRT file next to the MP4, with its name; off: no captions (default: track)",
    },
    OptionRow {
        name: "--resolution",
        value: Some("<720|1080|1440|2160>"),
        choices: &["720", "1080", "1440", "2160"],
        about: "the height of the exported video in pixels; its width is the height × 16 / 9 (default: 1080)",
    },
    OptionRow {
        name: "--fps",
        value: Some("<30|60>"),
        choices: &["30", "60"],
        about: "the frame rate of the exported video (default: 60)",
    },
    OptionRow {
        name: "--ignore-memory",
        value: None,
        choices: &[],
        about: "export at --resolution 2160 with less memory than it needs: it can be very slow, or fail (default: an error)",
    },
    OptionRow {
        name: "--base",
        value: Some("<path>"),
        choices: &[],
        about: "pin the site to a base path such as /aula/ (default: the site works at any path)",
    },
    OptionRow {
        name: "--copy-cdn",
        value: None,
        choices: &[],
        about: "put the voice file and the music stems that the page uses in aula-cdn/ of the site, so it needs no host of aula (default: the page loads them from aula's CDN)",
    },
    OptionRow {
        name: "--prebuilt",
        value: None,
        choices: &[],
        about: "the build makes the sound of each video in each voice of theme.narration.prebuiltVoices (default: only the initial narrator), and the page only plays the files (default: the browser speaks)",
    },
    OptionRow {
        name: ISOLATION,
        value: Some("<none|process|sandbox>"),
        choices: &["none", "process", "sandbox"],
        about: "none: the command runs in the background process that all commands share; process: it runs in a process of its own, which ends with it; sandbox: as process, for code that you do not trust: the code reaches only its folders and one address, with 4 GB and 60 minutes (default: none)",
    },
    OptionRow {
        name: CLOUD,
        value: Some("<origin>"),
        choices: &[],
        about: "the aula-cloud install that gives the voice files and gets the requests of the command (default: the cloud of aula.json, or aula's host)",
    },
];

/// The commands, in the order of the list.
pub const COMMANDS: &[CommandRow] = &[
    CommandRow {
        name: CommandName::Install,
        arguments: &[],
        options: &["--dry-run"],
        repeated: &[],
        required: &[],
        summary: "Installs or updates aula in this folder, and links its skills.",
        description: "Installs or updates aula in this folder: it adds @beff/aula, @beff/aula-cli and @beff/aula-method at the version of this command, and typescript and @types/node, with the package manager of the lockfile (npm when there is none). It writes a package.json, a .gitignore and a tsconfig.json, each when there is none. It links each skill of node_modules/@beff/aula-method/skills/ into .claude/skills/ and .agents/skills/. Run it as npx -y @beff/aula-cli@latest install. When a step fails, the other steps still run, and the command gives an error for each failed step and exits with 1. With --dry-run, it prints each step that it would do and changes nothing.",
    },
    CommandRow {
        name: CommandName::Check,
        arguments: &[Argument {
            name: "<chapter>",
            count: Count::Any,
            about: "the number of a chapter (1 is the first, 0 the intro): only the findings of these chapters",
        }],
        options: &["--video", "--json"],
        repeated: &[],
        required: &[],
        summary: "The gate: every check that draws no frames, on each video.",
        description: "The gate: every check that draws no frames, on each video in order. Each finding prints one time, with its fix once; a note is a finding with the severity note. It prints its progress on stderr when stderr is a terminal, and the videos print in the order of aula.json at the end. A run that is not clean ends with a next: line. With --video <id>, it checks and loads only that video. A check of chapters needs --video.",
    },
    CommandRow {
        name: CommandName::Timeline,
        arguments: &[CHAPTER_LINE],
        options: &["--video", "--json", "--words"],
        repeated: &[],
        required: &[],
        summary: "The video as text, for the agent: each item with its line and second, and the findings of check.",
        description: concat!(
            "The video as text, for the agent: the metaphor and ambient motion of each chapter, each paragraph, say, move and embed with its line, second and note, each finding of check under its item, the pace, and the count line of check. ",
            one_video!()
        ),
    },
    CommandRow {
        name: CommandName::Preview,
        arguments: &[
            Argument { name: "<out>", count: Count::One, about: "the folder of the pictures" },
            CHAPTER_LINE,
        ],
        options: &["--video", "--no-guides"],
        repeated: &[],
        required: &[],
        summary: "The pictures: PNG stills of each move, motion stills and contact sheets.",
        description: concat!(
            "The pictures: PNG stills of each move, motion stills and contact sheets of each chapter. It prints the findings of the chapters, then one line for each chapter folder and the thumbnail, and the count line. ",
            one_video!()
        ),
    },
    CommandRow {
        name: CommandName::Speak,
        arguments: &[
            Argument { name: "<out>", count: Count::One, about: "the folder of the sounds" },
            CHAPTER_LINE,
        ],
        options: &["--video", "--text", "--narrator", "--speech-server"],
        repeated: &["--narrator"],
        required: &[],
        summary: "The sentences as sounds: one WAV file for each sentence, to listen to the narration.",
        description: concat!(
            "The sentences as sounds, to listen to the narration of a video or to compare voices: one WAV file for each sentence, with the sound of the final video and no music. The name of a file is the line of its sentence, for example L0131.wav. With more than one chapter, each chapter has a folder, and with more than one --narrator, each voice has one. It prints one line for each file, with the line of the source, the seconds and the text. The last line has the new sentences of the speech server and their cost. <out>/index.html plays the files: open it. The sounds are in the asset cache, so aula export and aula build do not make them again. An open move or a finding of a picture stops nothing. ",
            one_video!(),
            " A line in the middle of a sentence gives the whole sentence. --text speaks a phrase with no video and no project."
        ),
    },
    CommandRow {
        name: CommandName::Music,
        arguments: &[Argument {
            name: "<out>",
            count: Count::Optional,
            about: "the folder of the sounds",
        }],
        options: &["--json", "--track", "--seed"],
        repeated: &["--seed"],
        required: &[],
        summary: "The music tracks: as a list, or as sounds to choose from.",
        description: "The music tracks of aula: each with its key, its tempo, the length of its loop, its mood and what it is good for, then the license and the two fields that give a video its music. With <out>, it writes one WAV file for each track: one loop with all the instruments at the levels of a video. It prints one line for each file, and <out>/index.html plays them: open it. A track has more than one mix, and the seed picks the mix, as music.seed of a video does. It needs no project and no video.",
    },
    CommandRow {
        name: CommandName::Draw,
        arguments: &[Argument {
            name: "<file.png>",
            count: Count::One,
            about: "the picture to write",
        }],
        options: &[],
        repeated: &[],
        required: &[],
        summary: "One picture from a few lines of code on stdin: an icon or a component alone.",
        description: "One picture from a few lines of code on stdin: an icon or a component alone, before a chapter uses it. The code is a module whose default export is an AulaDrawing, as a thumbnail: export default AulaDrawing((theme) => m.Circle()). AulaDrawing and m come from @beff/aula, and a path in an import starts at the current folder. The picture is a full frame with the theme of the project. The command prints the path of the picture, and writes no other file. It needs no video. For example: aula draw scale.png < sketch.ts.",
    },
    CommandRow {
        name: CommandName::Export,
        arguments: &[Argument {
            name: "<file.mp4>",
            count: Count::One,
            about: "the video file to write",
        }],
        options: &[
            "--video",
            "--narrator",
            "--speech-server",
            "--captions",
            "--resolution",
            "--fps",
            "--ignore-memory",
        ],
        repeated: &[],
        required: &[],
        summary: "The video file to send to a person, never a check: narrated in this run.",
        description: concat!(
            "The video file to send to a person: narrated in this run, H.264 at 1920x1080 and 60 fps by default (--resolution <720|1080|1440|2160> gives the height in pixels, and the width is the height × 16 / 9; --fps <30|60> gives the frame rate; 2160 needs ",
            gigabytes_of_4k!(),
            " GB of memory, or --ignore-memory) and AAC-LC at 48 kHz, with a caption track in the MP4 by default (--captions draws the captions in the picture, writes an SRT file or removes the captions). It speaks the voice of aula of the language. A voice that is not of aula needs --speech-server <url>. --narrator <voice> gives the file another voice than that of the video. It prints the report of check, then one line with the file, its duration, its voice and its music. It needs ffmpeg. It is only to give a file to a person, never a check: use check, timeline or preview. A person who cannot open an address of this machine (Claude chat, a cloud session) watches this file. It needs one video: give --video <id>."
        ),
    },
    CommandRow {
        name: CommandName::ExportCloud,
        arguments: &[
            Argument {
                name: "<video>",
                count: Count::One,
                about: "the folder of the saved files of one video, with its video.json",
            },
            Argument { name: "<file.mp4>", count: Count::One, about: "the video file to write" },
        ],
        options: &["--narrator", "--captions", "--resolution", "--fps"],
        repeated: &[],
        required: &[],
        summary: "The video file of a video that a server has built.",
        description: "Makes the MP4 file of one video from the files that a build saved: the scenes, the final sound of each chapter, the clips and the times. <video> has these files and video.json, the data of the player of the video. The command loads no project, runs no code of a video, makes no speech and uses no network. It needs ffmpeg, and it runs only for files of the same version of aula. A server uses it: aula export makes the file of a project on this machine.",
    },
    CommandRow {
        name: CommandName::Build,
        arguments: &[Argument { name: "<out>", count: Count::One, about: "the output folder" }],
        options: &["--base", "--copy-cdn", "--prebuilt", "--speech-server"],
        repeated: &[],
        required: &[],
        summary: "A website of the videos, as plain files for any static host.",
        description: "A website of the videos: the videos that aula.json lists, with the files and the packages that they import, and the web app, as plain files in <out> for any static host. To show it on this machine, start a file server (`npx -y serve --listen 8000 <out>`), and give the person its address. After an edit, build again, and tell the person to load the page again. With --prebuilt, the command speaks each sentence that is not in the asset cache yet, mixes the final sound of each chapter, and the site has these sounds. A voice that is not of aula needs --speech-server <url>, and the option is only for --prebuilt. The title is the title of aula.json.",
    },
    CommandRow {
        name: CommandName::BuildCloud,
        arguments: &[Argument {
            name: "<out>",
            count: Count::One,
            about: "a new or an empty folder, outside the project",
        }],
        options: &["--speech-server", CLOUD],
        repeated: &[],
        required: &[CLOUD],
        summary: "The files of the videos for an aula-cloud server, with their sound.",
        description: "What an aula-cloud server runs to build a project. It checks the videos, speaks each sentence that is not in the asset cache, and writes the files that play the videos into <out>. build.json in <out> has the result: the videos, or the errors of the check. The exit code is 0 in the two cases. It always runs in the sandbox (--isolation sandbox of the other commands). It has 60 minutes.",
    },
    CommandRow {
        name: CommandName::Player,
        arguments: &[Argument {
            name: "<folder>",
            count: Count::One,
            about: "a new or an empty folder",
        }],
        options: &[],
        repeated: &[],
        required: &[],
        summary: "The web player of this version of aula, as files for a server.",
        description: "Writes the web player of this version of aula into <folder>, for a server that shows the videos of aula build-cloud. player.json lists its files. A site of aula build has the player already. This command needs no project.",
    },
    CommandRow {
        name: CommandName::Daemon,
        arguments: &[Argument {
            name: "<status|stop>",
            count: Count::One,
            about: "status: print the process and the commands that run in it; stop: end them",
        }],
        options: &[],
        repeated: &[],
        required: &[],
        summary: "The background process that all commands share: with it, the next command starts faster.",
        description: "aula keeps one process open in the background, so the next command starts faster. It ends 10 minutes after the last command. status prints its build, its process id, the path of its log and the commands that run in it, and exits with 1 when no process runs. stop ends it and the commands that run in it. This command needs no project.",
    },
];
