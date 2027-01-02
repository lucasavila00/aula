// The English prompts that a person copies for their agent (../prompts.ts), with the dialogs that show them. The names of the
// commands, of the tools and of the settings are the same in each language.

/** The step that lets the person hear the files of a command. */
const OPEN_SOUNDS =
  "Open the index.html of that folder for me: it plays the sounds. If you cannot open a page on my computer, give me the sound files.";

/** What the person changes in a prompt about one video. */
const YOUR_VIDEO = "Change “My video” to the name of your video.";

export const ENGLISH_PROMPTS = {
  askYourAgent: "Ask your agent",
  askAgent: "Ask agent",
  give: "Copy this and give it to your agent.",
  copy: "Copy the prompt",
  canAskFor: "You can also ask for:",
  // What a prompt names.
  projectAt: "{project} (address: {address})",
  video: "the video {video}",
  videoOfPlaylist: "the video {video} of the playlist {playlist}",
  videoAtCommit: "the video {video} at the commit {commit}",
  playlist: {
    more: "More about the playlist {name}",
    rename: {
      item: "Rename",
      title: "Rename a playlist",
      example: "Change “New name” to the name that you want.",
      text: "In the aula-cloud project {project}, rename the playlist {playlist} to “New name”. Show me the draft.",
    },
    order: {
      item: "Change the order of the videos",
      title: "Change the order of the videos",
      example: "Change this to the order that you want.",
      text: "In the aula-cloud project {project}, make {last} the first video of the playlist {playlist}. Show me the draft.",
    },
    add: {
      item: "Add a video",
      title: "Add a video",
      example: "Change “strong passwords” to your subject.",
      text: "In the aula-cloud project {project}, add a video about strong passwords to the playlist {playlist}. Show me the draft.",
    },
    remove: {
      item: "Remove the playlist",
      title: "Remove a playlist",
      text: "In the aula-cloud project {project}, remove the playlist {playlist} and all its videos. Show me the draft.",
    },
  },
  ofVideo: {
    more: "More about the video {name}",
    rename: {
      item: "Rename",
      title: "Rename a video",
      example: "Change “New name” to the name that you want.",
      text: "In the aula-cloud project {project}, rename {it} to “New name”. Show me the draft.",
    },
    change: {
      item: "Change something in the video",
      title: "Change something in a video",
      example: "Change “make its first chapter shorter” to what you want.",
      text: "In the aula-cloud project {project}, change {it}: make its first chapter shorter. Show me the draft.",
    },
    narrator: {
      item: "Change the narrator",
      title: "Change the narrator of a video",
      example: "Change “George” to the voice that you want. Your agent can list the voices.",
      text: "In the aula-cloud project {project}, change the narrator of {it} to “George”. Show me the draft.",
    },
    remove: {
      item: "Remove the video",
      title: "Remove a video",
      text: "In the aula-cloud project {project}, remove {it}. Show me the draft.",
    },
  },
  download: {
    button: "Download",
    item: "Download video",
    title: "Download video",
    onComputer: "On the agent's computer",
    onCloud: "On aula-cloud",
    size: { name: "Size", onComputer: "Up to 4K", onCloud: "Up to 1080p, 60 frames a second" },
    needs: {
      name: "Needs",
      onComputer: "ffmpeg and the source of the project. For 4K, 7 GB of memory or more",
      onCloud: "Nothing",
    },
    voices: { name: "Voices", onComputer: "Each voice of the video", onCloud: "Each voice of the video" },
    options: [
      "Burned-in captions: always in the picture, for social media",
      "No captions",
      "4K: only on the agent's computer",
      "A smaller file: 720p, or 30 frames a second",
      "Another voice of the video",
    ],
    text: [
      "In the aula-cloud project {project}, make the MP4 file of {it}. Choose where to make it:",
      "1. Look at your computer: its memory, and if ffmpeg is there.",
      "2. With 7 GB of memory or more, and ffmpeg: clone the project and run aula export. For a voice of the server, make a narration URL with the tool make_narration_url, and run aula export with it.",
      "3. With less memory, or no ffmpeg: use the tool export of aula-cloud.",
      "4. Only your computer can make 4K, with --resolution 2160. In ~/.config/aula/config.jsonc, set limits.maxMemoryGigabytes to 7 or more, from the memory that your computer has: with no setting, aula uses 4. When your computer cannot make 4K, tell me why, and ask me before you make a smaller file.",
      "5. Tell me which of the two you used, and give me the file or its link.",
    ].join("\n"),
  },
  sounds: {
    voices: {
      item: "Hear all the voices",
      title: "Hear all the voices",
      text: [
        "Let me hear all the voices of aula-cloud.",
        "1. Get the voices and their prices with the tool voices of aula-cloud.",
        "2. Make a narration URL of the organization {org} with the tool make_narration_url.",
        "3. For each language of the voices, say one phrase in this language: npx -y @beff/aula-cli@latest speak <out> --text <phrase> --speech-server <url>, with --narrator <voice> for each voice of the language. <out> is a new folder for each language.",
        `4. Do this for each language. ${OPEN_SOUNDS}`,
        "5. Tell me the price of one minute of each voice.",
      ].join("\n"),
    },
    choose: {
      item: "Choose a voice for a video",
      title: "Choose a voice for a video",
      example: YOUR_VIDEO,
      text: [
        "In the aula-cloud organization {org}, help me to choose the voice of the video “My video”.",
        "1. Clone its project and read its script.",
        "2. Get the voices with the tool voices of aula-cloud, and choose the ones that fit the video.",
        "3. Make a narration URL with the tool make_narration_url.",
        "4. Say some sentences of the video in these voices: aula speak <out> --video <id> <chapter>:<line> --speech-server <url>, with --narrator <voice> for each voice. <out> is a new folder outside the project.",
        `5. ${OPEN_SOUNDS}`,
        "6. Tell me which voice you prefer and why, and the price of each one.",
        "7. When I choose a voice, make it the narrator of the video in a draft, and show me the draft.",
      ].join("\n"),
    },
    narration: {
      item: "Hear the narration of a video",
      title: "Hear the narration of a video",
      example: YOUR_VIDEO,
      text: [
        "In the aula-cloud organization {org}, let me hear each sentence of the video “My video” by itself.",
        "1. Clone its project. For a voice of the server, make a narration URL with the tool make_narration_url.",
        "2. Speak the sentences: aula speak <out> --video <id>, with --speech-server <url> for a voice of the server. <out> is a new folder outside the project.",
        `3. ${OPEN_SOUNDS}`,
        "4. I tell you which words sound wrong. Give each one its exact sounds, as reference/narration.md of the method says, and speak its sentence again with <chapter>:<line>.",
        "5. When all the words sound correct, show me the draft.",
      ].join("\n"),
    },
    music: {
      item: "Choose the music",
      title: "Choose the music of a video",
      example: YOUR_VIDEO,
      text: [
        "In the aula-cloud organization {org}, help me to choose the music of the video “My video”.",
        "1. Clone its project and read its script. Read what each music track is good for: aula music.",
        "2. Make a sound file of each track: aula music <out> --seed <the seed of the video>. <out> is a new folder outside the project.",
        `3. ${OPEN_SOUNDS}`,
        "4. Tell me which track you prefer and why. If I want another mix of a track, make some with other seeds.",
        "5. When I choose one, write its track and its seed into the video in a draft, and show me the draft.",
      ].join("\n"),
    },
  },
  issue: {
    title: "Ask your agent about this issue",
    text: [
      "In the aula-cloud project with the address {address}, do what the issue {id} asks.",
      "The issue is {text}, {where}.",
      "Make the change in a draft. Then add the issue to the list of the draft with the tool fixes.",
      "Keep the issues that the list already has. Show me the draft.",
    ].join(" "),
    inVideo: "on the sentence {sentence}",
    gone: "on the sentence {sentence}, which the video does not have any more",
  },
  comment: {
    title: "Ask your agent about this comment",
    text: [
      "In the aula-cloud project with the address {address}, do what the comment {id} on the draft {branch} asks.",
      "The comment is {text}, {where}.",
      "Read its answers with the tool comments. Correct the draft and push.",
      "Then close the comment with the tool answer, with the commit that you pushed.",
      "If you cannot do it, answer the comment and tell me.",
    ].join(" "),
    onDraft: "on the whole draft",
    onSentence: "on the sentence {sentence} of the video {video}",
    gone: "on the sentence {sentence} of the video {video}, which revision {revision} does not say any more",
    changed: "on the sentence {sentence} of the video {video}, which revision {revision} says as {now}",
  },
  notReady: {
    draft: {
      title: "Ask your agent about this draft",
      text: [
        "In the aula-cloud project with the address {address}, the build of the revision {number} of the draft {branch} failed.",
        "Read its errors with the tool draft. Correct them in the draft and push it.",
        "Then show me the draft.",
      ].join(" "),
    },
    version: {
      title: "Ask your agent about this version",
      text: [
        "In the aula-cloud project with the address {address}, the build of version {number} failed.",
        "Read its errors with the tool project. Correct them in a new draft and push it.",
        "Then show me the draft.",
      ].join(" "),
    },
  },
  ofDownload: {
    title: "Ask your agent about this download",
    text: [
      "In the aula-cloud project with the address {address}, the run {run} of the download {id} failed. It makes the MP4 file of the video {video}.",
      "Read its errors with the tool errors, and tell me the cause.",
      "If the video is the cause, correct it in a draft and show me the draft. If not, make the file again with the tool retry.",
    ].join(" "),
  },
  run: {
    title: "Ask your agent about this run",
    failed: "In the aula-cloud project with the address {address}, run {run} failed.",
    failedAt: "In the aula-cloud project with the address {address}, run {run} failed at {step}.",
    text: "Correct these errors in its draft, or in a new draft when it is published, and push it. Then show me the draft.",
  },
};
