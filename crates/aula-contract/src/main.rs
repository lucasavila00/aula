//! Prints the contract as TypeScript. The build of packages/aula-contract (its scripts/build.ts) writes it as
//! `src/generated/contract.ts` of that package.

use aula_contract::typescript::File;
use aula_contract::{
    BUILD_JSON, BuildJson, FILES, MIX_FOLDER, MODE_FRAME, PLAYER_FOLDER, PLAYS, PageMessage,
    PlayFile, PlayerMessage, SOUNDS_ID, START_FILE, START_ID, STARTED_SCRIPT, STILL_PLACE,
    SnapshotVideo, SoundList, Start, VideoTimes,
};

fn main() {
    let mut file = File::default();
    file.add::<BuildJson>();
    file.add::<PlayFile>();
    file.add::<SnapshotVideo>();
    file.add::<VideoTimes>();
    file.add::<Start>();
    file.add::<PlayerMessage>();
    file.add::<PageMessage>();
    file.add::<SoundList>();
    file.constant(
        "BUILD_JSON",
        "The file of what `aula build-cloud` made, in its folder.",
        &BUILD_JSON,
    );
    file.constant("PLAYS", "The folder of each `PlayFile` of `aula build-cloud`.", &PLAYS);
    file.constant("FILES", "The folder of the files of the videos of `aula build-cloud`.", &FILES);
    file.constant(
        "START_ID",
        "The id of the element with the start of a player, in the page that a host shows.",
        &START_ID,
    );
    file.constant(
        "START_FILE",
        "The file with the start of a video, in the folder of the page of the full player with it.",
        &START_FILE,
    );
    file.constant(
        "STARTED_SCRIPT",
        "The code of the inline script of a player page that says that the page runs.",
        &STARTED_SCRIPT,
    );
    file.constant(
        "STILL_PLACE",
        "The empty place for the picture of the video in the loading screen of a player page.",
        &STILL_PLACE,
    );
    file.constant("PLAYER_FOLDER", "The folder of the player in a site.", &PLAYER_FOLDER);
    file.constant(
        "MIX_FOLDER",
        "The folder of the saved scenes, the final sounds and their times in a site.",
        &MIX_FOLDER,
    );
    file.constant(
        "MODE_FRAME",
        "The start of the name of the frame of a player. The mode of the page comes after it.",
        &MODE_FRAME,
    );
    file.constant(
        "SOUNDS_ID",
        "The id of the element with the `SoundList` of the page of `aula speak` and of `aula music`.",
        &SOUNDS_ID,
    );
    print!("{}", file.text("aula-contract", ""));
}
