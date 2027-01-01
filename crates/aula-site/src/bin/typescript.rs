//! Prints the types and the constants of a site as TypeScript. The build of the TypeScript packages
//! (packages/aula-engine/scripts/engine-build.ts) writes it as `src/generated/site.ts` of
//! packages/aula-engine.

use std::collections::BTreeMap;

use aula_cdn::HOSTED_ORIGIN;
use aula_contract::NarrationLanguage;
use aula_contract::typescript::using_contract;
use aula_media::FileUse;
use aula_site::{BedMix, PageData, SiteList, VIDEO_PAGE_MARK, ViewName, content_type};
use aula_sound::library::{DEFAULT_TRACK, TRACKS};
use aula_voices::live_voice;
use serde_json::json;

fn main() {
    let mut file = using_contract("aula-site");
    file.add::<PageData>();
    file.add::<SiteList>();
    file.add::<BedMix>();
    file.add::<ViewName>();
    file.constant(
        "VIDEO_PAGE_MARK",
        "The attribute of the `<html>` of a page that plays a video.",
        &VIDEO_PAGE_MARK,
    );
    file.constant(
        "VIEWS",
        "Each view of a video, in the order of the switch of the page: `path` is its folder below the page of the video.",
        &ViewName::ALL.map(|view| json!({ "name": view, "path": view.folder() })),
    );
    file.constant(
        "CLIP_TYPES",
        "The media type of a clip, by the extension of its file.",
        &FileUse::Embed
            .extensions()
            .iter()
            .map(|extension| (*extension, content_type(&format!("clip.{extension}"))))
            .collect::<BTreeMap<_, _>>(),
    );
    file.constant(
        "TRACKS",
        "The tracks of aula's music, in the order of the music library.",
        &TRACKS.map(|track| track.id),
    );
    file.constant("DEFAULT_TRACK", "The track of a video whose theme names none.", &DEFAULT_TRACK);
    file.constant(
        "DEFAULT_MIX",
        "The mix of the music, when the viewer picks none.",
        &BedMix::DEFAULT,
    );
    file.constant(
        "DEFAULT_VOICES",
        "The default voice of each narration language: its live voice.",
        &NarrationLanguage::ALL
            .into_iter()
            .map(|language| (language.tag(), live_voice(language).id))
            .collect::<BTreeMap<_, _>>(),
    );
    file.constant(
        "HOSTED_ORIGIN",
        "The origin of aula's host: `https://` and a host name, with no `/` at the end.",
        &HOSTED_ORIGIN,
    );
    print!("{}", file.text(""));
}
