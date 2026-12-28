//! `aula build`: the check of the project, then its site in a folder. The files that a player needs to play a video
//! (`saving`) are in the site.
//!
//! `aula-site` lists the files of the site. This module reads the page of the player and the files of the videos, and
//! writes the bytes of each file of the list.

use std::collections::BTreeSet;
use std::io;
use std::path::Path;
use std::sync::Arc;

use aula_check::types::{CheckEnd, SnapshotMusic};
use aula_command::Command;
use aula_narration::script::VideoText;
use aula_site::out::{earlier_site, is_list_name, site_line, site_out};
use aula_site::paths::resolve;
use aula_site::{
    PageVideo, SavedVideos, SiteContent, SiteFilesOptions, SiteSource, SiteSourceVideo, site_files,
};

use super::running::NotSaved;
use super::saving::{Folder, SavedVideo};
use super::{Checking, ProjectChecked, Written};
use crate::chapters::Failed;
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

impl Checking {
    /// The site of the checked project `checked`: the path of each file, and what it has.
    async fn site(
        &self,
        command: &Command,
        checked: &ProjectChecked,
        saved: SavedVideos,
    ) -> Result<Vec<(String, Content)>, Failed> {
        let player = Player::open(&*self.files, &self.page)?;
        let source = |video: &Arc<Written>| {
            let Written { listed, loaded, text, .. } = &**video;
            let music = loaded.look.music.clone();
            SiteSourceVideo {
                id: listed.id.clone(),
                title: loaded.title.clone(),
                playlist: listed.playlist.clone(),
                description: first_paragraph(text),
                chapters: listed.chapters,
                notice: loaded.look.notice.clone(),
                music: music.map(|SnapshotMusic { track, seed }| (track, seed)),
            }
        };
        let project = &checked.selected.project;
        let language = self.project.declared.json.language;
        let options = SiteFilesOptions {
            base: command.base.clone(),
            local_assets: command.copy_cdn,
            cloud: self.cloud.clone(),
            saved,
            live: !command.prebuilt,
        };
        let listed = site_files(
            &checked.videos.iter().map(source).collect::<Vec<_>>(),
            &SiteSource {
                root: project.root,
                title: project.title.clone(),
                description: project.description.clone(),
                language,
                playlists: project.playlists.clone(),
            },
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
        self.may_change().await?;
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
            Err(NotSaved::Wrong(_)) => return Ok(CheckEnd { lines: vec![], ok: false }),
            Err(NotSaved::Failed(failed)) => return Err(failed),
        };
        let names: BTreeSet<_> = saved.iter().flat_map(|video| video.files.keys()).collect();
        let names = names.into_iter().cloned().collect();
        let ids = checked.videos.iter().map(|video| video.listed.id.clone());
        let page = |one: SavedVideo| PageVideo { player: one.player, thumbnail: one.picture };
        let saved =
            SavedVideos { files: names, videos: ids.zip(saved.into_iter().map(page)).collect() };
        let files = self.site(command, &checked, saved).await?;
        let size = self.write_site(&files, &out, &work.path).await?;
        let line = site_line(project, &out, checked.videos.len(), files.len(), size);
        Ok(CheckEnd { lines: vec![line], ok: true })
    }
}
