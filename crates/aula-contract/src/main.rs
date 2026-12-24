//! Prints the contract as TypeScript. The build of the TypeScript packages
//! (packages/aula-engine/scripts/engine-build.ts) writes it as `src/generated/contract.ts` of
//! packages/aula-engine.

use aula_contract::{
    AulaPlayer, AulaProgram, BuildMetadata, CONTRACT, HOST_FILE, HostData, LiteStart, MODE_FRAME,
    MissingSpeech, PLAYER_FOLDER, PageMessage, PlayerMessage, SPEECH_FOLDER, VideoScript,
    VideoTimes,
};
use aula_typescript::File;

fn main() {
    let mut file = File::default();
    file.add::<BuildMetadata>();
    file.add::<VideoScript>();
    file.add::<MissingSpeech>();
    file.add::<VideoTimes>();
    file.add::<HostData>();
    file.add::<LiteStart>();
    file.add::<PlayerMessage>();
    file.add::<PageMessage>();
    file.add::<AulaProgram>();
    file.add::<AulaPlayer>();
    file.constant(
        "CONTRACT",
        "The number of the contract of a build. A host accepts only its own number.",
        &CONTRACT,
    );
    file.constant("HOST_FILE", "The file of the host data, at the root of a site.", &HOST_FILE);
    file.constant("PLAYER_FOLDER", "The folder of the player in a site.", &PLAYER_FOLDER);
    file.constant("SPEECH_FOLDER", "The folder of the speech in a site.", &SPEECH_FOLDER);
    file.constant(
        "MODE_FRAME",
        "The start of the name of the frame of a player. The mode of the page comes after it.",
        &MODE_FRAME,
    );
    print!("{}", file.text("aula-contract", ""));
}
