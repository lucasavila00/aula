//! The table of the commands: for each command its arguments, its options and its texts.

use crate::CommandName;

/// An argument of a command, in its place on the command line.
pub struct Argument {
    /// The name in the usage line, such as `<out>`.
    pub name: &'static str,
    /// It is the last one, and there can be any number. Each other argument is required.
    pub repeated: bool,
    pub about: &'static str,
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
    pub summary: &'static str,
    pub description: &'static str,
}

/// The option that each command of a project takes. Only the help has it, not the usage line.
pub const PROJECT: &str = "--project";

/// The options that the program takes out of the arguments (crates/aula-cli/src/isolation.rs). Only the help has them.
pub const ISOLATION: (&str, &str) = (
    "--isolation <none|process|sandbox>",
    "none: the command runs in the background process that all commands share; process: it runs in a process of its own, which ends with it; sandbox: as process, for code that you do not trust: the code reaches only its folders and one address, with 4 GB and 15 minutes (default: none)",
);
pub const CLOUD: (&str, &str) = (
    "--cloud <origin>",
    "the aula-cloud install that gives the voice files and gets the requests of the command (default: the cloud of aula.json, or aula's host)",
);

macro_rules! one_video {
    () => {
        "It needs one video: on a playlist, give --video <id>. <chapter>[:<line>] limits it to a chapter, or to the paragraph that holds that line of the chapter module."
    };
}

const CHAPTER_LINE: Argument = Argument {
    name: "<chapter>[:<line>]",
    repeated: true,
    about: "the number of a chapter (1 is the first, 0 the title card); with :<line>, only the paragraph that holds that line",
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
        about: "the video of a playlist, by the id of AulaVideo({ id })",
    },
    OptionRow {
        name: "--json",
        value: None,
        choices: &[],
        about: "print the result as one JSON object",
    },
    OptionRow {
        name: "--for-server",
        value: None,
        choices: &[],
        about: "build: write only <out>/aula-build.json, with what a server needs to know of the videos. A check error goes in this file, and the exit code is 0",
    },
    OptionRow {
        name: "--narrator-url",
        value: Some("<url>"),
        choices: &[],
        about: "narrate: the base URL of the speech server of the host",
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
        about: "narrate the exported video with this voice of aula, and not with the narrator of the video, for example aula/george. The source does not change (default: the narrator of the video)",
    },
    OptionRow {
        name: "--captions",
        value: Some("<picture|track|srt|off>"),
        choices: &["picture", "track", "srt", "off"],
        about: "track: a clean picture and a subtitle track in the MP4, on by default, for a site that shows its own captions; picture: draw the captions in the picture, as the player shows them (theme.captions); srt: a clean picture and an SRT file next to the MP4, with its name; off: no captions (default: track)",
    },
    OptionRow {
        name: "--resolution",
        value: Some("<720|1080|1440|2160>"),
        choices: &["720", "1080", "1440", "2160"],
        about: "the height of the exported video in pixels; its width is the height × 16 / 9 (default: 720)",
    },
    OptionRow {
        name: "--fps",
        value: Some("<30|60>"),
        choices: &["30", "60"],
        about: "the frame rate of the exported video (default: 60)",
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
];

/// The options of `aula export-cloud`. Those of `aula export` have other values and other defaults.
pub const EXPORT_CLOUD_OPTIONS: &[OptionRow] = &[
    OptionRow {
        name: "--narrator",
        value: Some("<voice>"),
        choices: &[],
        about: "one of the prebuilt voices of the video, for example aula/george (default: the narrator of the video)",
    },
    OptionRow {
        name: "--captions",
        value: Some("<picture|track|off>"),
        choices: &["picture", "track", "off"],
        about: "track: a clean picture and a subtitle track in the MP4; picture: draw the captions in the picture, as the player shows them; off: no captions (default: track)",
    },
    OptionRow {
        name: "--resolution",
        value: Some("<720|1080>"),
        choices: &["720", "1080"],
        about: "the height of the video in pixels; its width is the height × 16 / 9 (default: 1080)",
    },
    OptionRow {
        name: "--fps",
        value: Some("<30|60>"),
        choices: &["30", "60"],
        about: "the frame rate of the video (default: 60)",
    },
];

/// The commands, in the order of the list.
pub const COMMANDS: &[CommandRow] = &[
    CommandRow {
        name: CommandName::Install,
        arguments: &[],
        options: &["--dry-run"],
        summary: "Installs or updates aula in this folder, and links its skills.",
        description: "Installs or updates aula in this folder: it adds @beff/aula, @beff/aula-cli and @beff/aula-method at the version of this command, and typescript and @types/node, with the package manager of the lockfile (npm when there is none). It writes a package.json, a .gitignore and a tsconfig.json, each when there is none. It links each skill of node_modules/@beff/aula-method/skills/ into .claude/skills/ and .agents/skills/. Run it as npx -y @beff/aula-cli@latest install. When a step fails, the other steps still run, and the command gives an error for each failed step and exits with 1. With --dry-run, it prints each step that it would do and changes nothing.",
    },
    CommandRow {
        name: CommandName::Check,
        arguments: &[Argument {
            name: "<chapter>",
            repeated: true,
            about: "the number of a chapter (1 is the first, 0 the title card): only the findings of these chapters",
        }],
        options: &["--video", "--json"],
        summary: "The gate: every check that draws no frames, on each video.",
        description: "The gate: every check that draws no frames, on each video in order. Each finding prints one time, with its fix once; a note is a finding with the severity note. A playlist prints its progress on stderr when stderr is a terminal, and its videos print in project order at the end. A run that is not clean ends with one next: line. With --video <id>, it checks only that video, loaded from its playlist, so the theme of the playlist applies, and chapters are allowed with it; with no --video, a playlist is checked every video, with no chapters.",
    },
    CommandRow {
        name: CommandName::Timeline,
        arguments: &[CHAPTER_LINE],
        options: &["--video", "--json"],
        summary: "The video as text, for the agent: each item with its line and second, and the findings of check.",
        description: concat!(
            "The video as text, for the agent: the metaphor and ambient motion of each chapter, each paragraph, say, move and embed with its line, second and note, each finding of check under its item, the notes, the pace, and the count line of check. ",
            one_video!()
        ),
    },
    CommandRow {
        name: CommandName::Preview,
        arguments: &[
            Argument { name: "<out>", repeated: false, about: "the folder of the pictures" },
            CHAPTER_LINE,
        ],
        options: &["--video", "--no-guides"],
        summary: "The pictures: PNG stills of each move, motion stills and contact sheets.",
        description: concat!(
            "The pictures: PNG stills of each move, motion stills and contact sheets of each chapter. It prints one line for each chapter folder, the thumbnail, and the count line when a count is not 0 (run timeline to see the findings). ",
            one_video!()
        ),
    },
    CommandRow {
        name: CommandName::Draw,
        arguments: &[Argument {
            name: "<file.png>",
            repeated: false,
            about: "the picture to write",
        }],
        options: &[],
        summary: "One picture from a few lines of code on stdin: an icon or a component alone.",
        description: "One picture from a few lines of code on stdin: an icon or a component alone, before a chapter uses it. The code is a module whose default export is a function that gives one object: export default () => m.Circle(). m comes from @beff/aula, and a path in an import starts at the current folder. The picture is a full frame with the theme of the project. The command prints the path of the picture, and writes no other file. It needs no video. For example: aula draw scale.png < sketch.ts.",
    },
    CommandRow {
        name: CommandName::Export,
        arguments: &[Argument {
            name: "<file.mp4>",
            repeated: false,
            about: "the video file to write",
        }],
        options: &["--video", "--narrator", "--captions", "--resolution", "--fps"],
        summary: "The video file to send to a person, never a check: narrated in this run.",
        description: "The video file to send to a person: narrated in this run, H.264 at 1280x720 and 60 fps by default (--resolution <720|1080|1440|2160> gives the height in pixels, and the width is the height × 16 / 9; --fps <30|60> gives the frame rate) and AAC-LC at 48 kHz, with the captions as a subtitle track in the MP4 by default (--captions draws them in the picture, writes an SRT file or removes them). It speaks only the voice of aula of the language: a video with another narrator needs --narrator <voice>. It prints the report of check, then one line with the file, its duration and its music. It needs ffmpeg. It is only to give a file to a person, never a check: use check, timeline or preview. A person who cannot open an address of this machine (Claude chat, a cloud session) watches this file. It needs one video: on a playlist, give --video <id>.",
    },
    CommandRow {
        name: CommandName::ExportCloud,
        arguments: &[
            Argument {
                name: "<video>",
                repeated: false,
                about: "the folder of the saved files of one video, with its video.json",
            },
            Argument { name: "<file.mp4>", repeated: false, about: "the video file to write" },
        ],
        options: &["--narrator", "--captions", "--resolution", "--fps"],
        summary: "The video file of a video that a server has built.",
        description: "Makes the MP4 file of one video from the files that a build saved: the scenes, the final sound of each chapter, the clips and the times. <video> has these files and video.json, the data of the player of the video. The command loads no project, runs no code of a video, makes no speech and uses no network. It needs ffmpeg, and it runs only for files of the same version of aula. A server uses it: aula export makes the file of a project on this machine.",
    },
    CommandRow {
        name: CommandName::Narrate,
        arguments: &[
            Argument {
                name: "<list.json>",
                repeated: false,
                about: "the missing speech of a host",
            },
            Argument { name: "<folder>", repeated: false, about: "the output folder" },
        ],
        options: &["--narrator-url"],
        summary: "Make the missing speech of a site.",
        description: "Check each hash and write the speech of one sentence per hash. Give --narrator-url <url> for the speech server of the host. This command needs no project.",
    },
    CommandRow {
        name: CommandName::Mix,
        arguments: &[
            Argument {
                name: "<speech>",
                repeated: false,
                about: "the folder of the speech that aula narrate wrote",
            },
            Argument { name: "<out>", repeated: false, about: "the output folder" },
        ],
        options: &[],
        summary: "Make the final sound of each chapter of a site, for a host.",
        description: "Mix the speech and the music of each chapter, for each voice of theme.narration.prebuiltVoices, and write one sound file per chapter and the times of each video. It makes no speech: a sentence that is not in <speech> is an error. aula build --prebuilt does this step itself.",
    },
    CommandRow {
        name: CommandName::Build,
        arguments: &[Argument { name: "<out>", repeated: false, about: "the output folder" }],
        options: &["--for-server", "--base", "--copy-cdn", "--prebuilt"],
        summary: "A website of the videos, as plain files for any static host.",
        description: "A website of the videos: the files that the entry module imports with their packages, and the web app, as plain files in <out> for any static host. To show it on this machine, start a file server (`npx -y serve --listen 8000 <out>`), and give the person its address. After an edit, build again, and tell the person to load the page again. With --prebuilt, the command speaks each sentence that is not in the asset cache yet, mixes the final sound of each chapter, and the site has these sounds. The title is the title of the entry module. With --for-server, it writes no website, but the file aula-build.json with what a server needs to know of the videos. A check error goes in this file, and the exit code is then 0.",
    },
    CommandRow {
        name: CommandName::Player,
        arguments: &[Argument {
            name: "<folder>",
            repeated: false,
            about: "a new or an empty folder",
        }],
        options: &[],
        summary: "The web player of this version of aula, as files for a server.",
        description: "Writes the web player of this version of aula into <folder>, for a server that shows the videos of aula build --for-server. player.json lists its files. A site of aula build has the player already. This command needs no project.",
    },
];
