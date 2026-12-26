//! The plan of `aula preview` and `aula export`: the stills of a chapter, the contact sheets, the steps and the ffmpeg arguments of the
//! export, and the layout of the slide text. A plan is data: the shell does each step of it (it
//! writes the files and starts ffmpeg).

pub(crate) mod export;
pub(crate) mod preview;
pub(crate) mod slides;
pub(crate) mod stills;
