//! Prints the contract as TypeScript. The build of the TypeScript packages
//! (packages/aula-engine/scripts/engine-build.ts) writes it as `src/generated/contract.ts` of
//! packages/aula-engine.

use aula_contract::{
    BUILD_FILE, BuildMetadata, CONTRACT, MIX_FILE, MIX_FOLDER, MODE_FRAME, MissingSpeech,
    PLAYER_FOLDER, PageMessage, PlayerMessage, SPEECH_FOLDER, START_ID, SiteMix, Start, VideoTimes,
};
use aula_typescript::File;

fn main() {
    let mut file = File::default();
    file.add::<BuildMetadata>();
    file.add::<MissingSpeech>();
    file.add::<SiteMix>();
    file.add::<VideoTimes>();
    file.add::<Start>();
    file.add::<PlayerMessage>();
    file.add::<PageMessage>();
    file.constant(
        "CONTRACT",
        "The number of the contract of a build. A host accepts only its own number.",
        &CONTRACT,
    );
    file.constant(
        "BUILD_FILE",
        "The file that `aula build --for-server` writes, in its folder.",
        &BUILD_FILE,
    );
    file.constant(
        "START_ID",
        "The id of the element with the start of a player, in the page that a host shows.",
        &START_ID,
    );
    file.constant("PLAYER_FOLDER", "The folder of the player in a site.", &PLAYER_FOLDER);
    file.constant(
        "SPEECH_FOLDER",
        "The folder of the speech in the cache of the CLI.",
        &SPEECH_FOLDER,
    );
    file.constant(
        "MIX_FOLDER",
        "The folder of the saved scenes, the final sounds and their times in a site.",
        &MIX_FOLDER,
    );
    file.constant("MIX_FILE", "The file of what `aula mix` made, in its folder.", &MIX_FILE);
    file.constant(
        "MODE_FRAME",
        "The start of the name of the frame of a player. The mode of the page comes after it.",
        &MODE_FRAME,
    );
    print!("{}", file.text("aula-contract", ""));
}
