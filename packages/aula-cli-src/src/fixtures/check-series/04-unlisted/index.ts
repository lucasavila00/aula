import { AulaVideo, say } from "@beff/aula";

// A video that the series does not import: it is not part of it.
export default AulaVideo({ base: {}, id: "unlisted", music: false, title: say`Unlisted`, chapters: [] });
