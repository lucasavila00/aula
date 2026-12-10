// The modules of the files that a video or a kit imports (#1127): `import logo from
// "./brand/logo.svg"` gives an `Asset`, the file that `m.Image`, `embed` and the fonts of a theme
// take. One declaration for each extension of the files that a scene loads (`ASSET_EXTENSIONS`
// of packages/aula-core/src/asset.ts). The index of @beff/aula references this file, so a
// project that imports @beff/aula has the declarations with no setting.

declare module "*.mp4" {
  const file: import("@beff/aula").Asset;
  export default file;
}

declare module "*.webm" {
  const file: import("@beff/aula").Asset;
  export default file;
}

declare module "*.wav" {
  const file: import("@beff/aula").Asset;
  export default file;
}

declare module "*.mp3" {
  const file: import("@beff/aula").Asset;
  export default file;
}

declare module "*.png" {
  const file: import("@beff/aula").Asset;
  export default file;
}

declare module "*.jpg" {
  const file: import("@beff/aula").Asset;
  export default file;
}

declare module "*.jpeg" {
  const file: import("@beff/aula").Asset;
  export default file;
}

declare module "*.webp" {
  const file: import("@beff/aula").Asset;
  export default file;
}

declare module "*.gif" {
  const file: import("@beff/aula").Asset;
  export default file;
}

declare module "*.svg" {
  const file: import("@beff/aula").Asset;
  export default file;
}

declare module "*.ttf" {
  const file: import("@beff/aula").Asset;
  export default file;
}

declare module "*.otf" {
  const file: import("@beff/aula").Asset;
  export default file;
}
