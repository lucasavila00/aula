//! Prints the types and the constants of a site as TypeScript. The build of the TypeScript packages
//! (packages/aula-engine/scripts/engine-build.ts) writes it as `src/generated/site.ts` of
//! packages/aula-engine.

use std::collections::BTreeMap;

use aula_cdn::HOSTED_ORIGIN;
use aula_contract::{NarrationLanguage, PinnedFile};
use aula_media::FileUse;
use aula_site::catalog::default_voice;
use aula_site::project::RunProject;
use aula_site::stems::TRACKS;
use aula_site::{
    PageData, SOUNDS_ID, SiteList, SoundList, VIDEO_PAGE_MARK, ViewName, content_type,
};
use aula_typescript::File;
use serde_json::json;

fn main() {
    let mut file = File::default();
    file.add::<PageData>();
    file.add::<RunProject>();
    file.add::<SiteList>();
    file.add::<PinnedFile>();
    file.add::<SoundList>();
    file.add::<ViewName>();
    file.constant(
        "SOUNDS_ID",
        "The id of the element with the `SoundList` of the page of `aula speak` and of `aula music`.",
        &SOUNDS_ID,
    );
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
    file.constant(
        "DEFAULT_VOICES",
        "The default voice of each narration language: its live voice.",
        &NarrationLanguage::ALL
            .into_iter()
            .map(|language| (language.tag(), default_voice(language)))
            .collect::<BTreeMap<_, _>>(),
    );
    file.constant(
        "HOSTED_ORIGIN",
        "The origin of aula's host: `https://` and a host name, with no `/` at the end.",
        &HOSTED_ORIGIN,
    );
    let imports = "import type { Location } from \"./interfaces/aula-engine-types.js\";\n";
    print!("{}", file.text("aula-site", imports));
}
