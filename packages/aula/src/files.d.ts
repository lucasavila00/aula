// The modules of the files that a video or a kit imports (#1127): `import logo from
// "./brand/logo.svg"` gives an `Asset`, the file that `m.Image`, `embed` and the fonts of a theme
// take. One declaration for each extension of the files that a scene loads (`ASSET_EXTENSIONS`
// of packages/aula-engine/src/asset.ts). The index of @beff/aula references this file, so a
// project that imports @beff/aula has the declarations with no setting.

declare module "*.mp4" {
  import type { Asset } from "@beff/aula";

  const file: Asset;
  export default file;
}

declare module "*.webm" {
  import type { Asset } from "@beff/aula";

  const file: Asset;
  export default file;
}

declare module "*.wav" {
  import type { Asset } from "@beff/aula";

  const file: Asset;
  export default file;
}

declare module "*.mp3" {
  import type { Asset } from "@beff/aula";

  const file: Asset;
  export default file;
}

declare module "*.png" {
  import type { Asset } from "@beff/aula";

  const file: Asset;
  export default file;
}

declare module "*.jpg" {
  import type { Asset } from "@beff/aula";

  const file: Asset;
  export default file;
}

declare module "*.jpeg" {
  import type { Asset } from "@beff/aula";

  const file: Asset;
  export default file;
}

declare module "*.webp" {
  import type { Asset } from "@beff/aula";

  const file: Asset;
  export default file;
}

declare module "*.gif" {
  import type { Asset } from "@beff/aula";

  const file: Asset;
  export default file;
}

declare module "*.svg" {
  import type { Asset } from "@beff/aula";

  const file: Asset;
  export default file;
}

declare module "*.ttf" {
  import type { Asset } from "@beff/aula";

  const file: Asset;
  export default file;
}

declare module "*.otf" {
  import type { Asset } from "@beff/aula";

  const file: Asset;
  export default file;
}
