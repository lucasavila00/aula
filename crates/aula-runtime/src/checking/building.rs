//! `aula build`: the check of the project, then its site in a folder. The files that a player needs to play a video
//! (`saving`) are in the site.
//!
//! `aula-site` lists the files of the site. This module reads the page of the player and the files of the videos, and
//! writes the bytes of each file of the list.

use std::collections::BTreeSet;
use std::io;
use std::path::Path;
use std::sync::Arc;

use aula_check::project_rules::paths::resolve;
use aula_check::run::CheckEnd;
use aula_check::types::MusicPick;
use aula_diagnostic::{Diagnostic, plural};
use aula_narration::script::VideoText;
use aula_site::{
    SiteContent, SiteFilesOptions, SiteSourceVideo, earlier_site, is_list_name, site_files,
};

use super::running::NotSaved;
use super::saving::{Folder, SavedVideo};
use super::{Checking, ProjectChecked, Written};
use crate::chapters::Failed;
use crate::command::Command;
use crate::draw::{make_folder, write};
use crate::host::{Failure, read, remove};
use crate::player::Player;

/// What a file of the site has.
enum Content {
    Bytes(Vec<u8>),
    /// The bytes of the saved file with this name. The site gets a copy: the scenes, the sounds and the clips of a site are
    /// large.
    Saved(String),
}

/// The description of the video with the text `text`: its first paragraph.
pub(super) fn first_paragraph(text: &VideoText) -> Option<String> {
    text.paragraphs().into_iter().flatten().next()
}

/// The error when the output folder and the project folder hold each other. Both are absolute, with no `..`.
pub(super) fn site_out(project: &str, out: &str) -> Result<(), Diagnostic> {
    let (project, out) = (Path::new(project), Path::new(out));
    if project.starts_with(out) || out.starts_with(project) {
        return Err(Diagnostic::error("the output folder and the project folder hold each other")
            .code("wrong-argument")
            .hint("give an output folder that is outside the project folder"));
    }
    Ok(())
}

/// The summary line of `aula build`: `<out>: N videos, N files, N kB`, the kB rounded up. A folder in the project
/// `root` has its path from there.
fn site_line(root: &str, out: &str, videos: usize, files: usize, bytes: u64) -> String {
    let inside = Path::new(out).strip_prefix(root).ok().and_then(Path::to_str);
    let out = inside.filter(|path| !path.is_empty()).unwrap_or(out);
    let (videos, files) = (plural(videos, "video", "videos"), plural(files, "file", "files"));
    format!("{out}: {videos}, {files}, {} kB", bytes.div_ceil(1024))
}

impl Checking {
    /// The site of the checked project `checked`, whose videos have the files `saved`: the path of each file, and what it has.
    async fn site(
        &self,
        command: &Command,
        checked: &ProjectChecked,
        saved: Vec<SavedVideo>,
    ) -> Result<Vec<(String, Content)>, Failed> {
        let player = Player::open(&*self.files, &self.page)?;
        let saved_files: BTreeSet<_> =
            saved.iter().flat_map(|video| video.files.keys().cloned()).collect();
        let source = |(video, saved): (&Arc<Written>, SavedVideo)| {
            let Written { listed, loaded, text, .. } = &**video;
            let music = loaded.look.music.clone();
            SiteSourceVideo {
                local_id: listed.local_id.clone(),
                description: first_paragraph(text),
                notice: loaded.look.notice.clone(),
                music: music.map(|MusicPick { track, seed }| (track, seed)),
                player: saved.player,
                thumbnail: saved.picture,
            }
        };
        let options = SiteFilesOptions {
            base: command.base.clone(),
            local_assets: command.copy_cdn,
            saved_files: saved_files.into_iter().collect(),
            live: !command.prebuilt,
        };
        let listed = site_files(
            &checked.videos.iter().zip(saved).map(source).collect::<Vec<_>>(),
            &self.project.declared.json,
            &String::from_utf8_lossy(&player.read("index.html")?),
            &player.paths(options.live)?,
            &options,
        )?;
        let mut files = Vec::with_capacity(listed.len());
        for file in listed {
            let content = match file.content {
                SiteContent::Saved(name) => Content::Saved(name),
                SiteContent::Text(text) => Content::Bytes(text.into_bytes()),
                SiteContent::Hosted(file) => {
                    Content::Bytes(self.hosted(vec![file]).await?.remove(0))
                }
                SiteContent::Page(file) => Content::Bytes(player.read(&file)?),
            };
            files.push((file.path, content));
        }
        Ok(files)
    }

    /// Writes the files `files` of a site into the folder `out`, in place of those of the site before it: how many bytes.
    /// The folder `saved` has the saved files.
    async fn write_site(
        &self,
        files: &[(String, Content)],
        out: &str,
        saved: &Path,
    ) -> Result<u64, Failed> {
        let folder = Path::new(out);
        make_folder(&*self.files, folder)?;
        let inside = self
            .files
            .list(folder)
            .map_err(|error| Failure::of_file(&error, &format!("list {out}")))?;
        let mut lists = Vec::new();
        for (name, _) in inside.into_iter().filter(|(name, _)| is_list_name(name)) {
            let list = read(&*self.files, &folder.join(&name).display().to_string())?;
            lists.push((name, String::from_utf8_lossy(&list).into_owned()));
        }
        let earlier = earlier_site(lists)?;
        for file in earlier.files {
            remove(&*self.files, &folder.join(file))?;
        }
        for parent in earlier.folders.into_iter().rev() {
            let parent = folder.join(parent);
            if self.files.list(&parent).is_ok_and(|inside| inside.is_empty()) {
                remove(&*self.files, &parent)?;
            }
        }
        let mut size = 0;
        for (path, content) in files {
            let path = folder.join(path);
            make_folder(&*self.files, path.parent().unwrap_or(folder))?;
            size += match content {
                Content::Bytes(bytes) => {
                    write(&*self.files, &path, bytes)?;
                    bytes.len() as u64
                }
                Content::Saved(name) => {
                    let from = saved.join(name);
                    let copy =
                        || io::copy(&mut self.files.open(&from)?, &mut self.files.create(&path)?);
                    let failed =
                        |error| Failure::of_file(&error, &format!("write {}", path.display()));
                    copy().map_err(failed)?
                }
            };
        }
        Ok(size)
    }

    /// `aula build <out>`: checks the project, then writes its site. An error of the check stops it.
    pub(super) async fn build(&self, cwd: &str, command: &Command) -> Result<CheckEnd, Failed> {
        let out = resolve(cwd, command.positional.first().map_or("", String::as_str));
        let project = &self.project.declared.folder;
        let work = self.work_folder()?;
        // The final sounds and the bytes of each file, before the old site goes: a sentence that cannot be spoken, or a
        // file that cannot be read, stops the command with the old site in place.
        let folder = async || {
            site_out(project, &out)?;
            Ok(Folder::new(Arc::clone(&self.files), work.path.clone())?)
        };
        let (checked, saved) = match self.run(command, folder).await {
            Ok(ran) => ran,
            Err(NotSaved::Refused(problems) | NotSaved::Unspoken(_, problems)) => {
                return Err(Failed::Problems(problems));
            }
            Err(NotSaved::Wrong(checked)) => return Ok(checked.end.then(vec![])),
            Err(NotSaved::Failed(failed)) => return Err(failed),
        };
        let files = self.site(command, &checked, saved).await?;
        let size = self.write_site(&files, &out, &work.path).await?;
        let line = site_line(project, &out, checked.videos.len(), files.len(), size);
        Ok(CheckEnd::done(vec![line]))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_output_folder_and_the_project_folder_do_not_hold_each_other() {
        assert!(site_out("/root", "/root").is_err());
        assert!(site_out("/root", "/root/sub").is_err());
        assert!(site_out("/root/sub", "/root").is_err());
        assert!(site_out("/root", "/other").is_ok());
        assert!(site_out("/root", "/rootx").is_ok());
    }

    #[test]
    fn the_summary_line_rounds_bytes_up_and_names_the_folder() {
        assert_eq!(site_line("/root", "/root/dist", 2, 3, 0), "dist: 2 videos, 3 files, 0 kB");
        assert_eq!(site_line("/root", "/out", 1, 1, 1024), "/out: 1 video, 1 file, 1 kB");
        assert_eq!(site_line("/root", "/out", 2, 3, 1025), "/out: 2 videos, 3 files, 2 kB");
    }
}
