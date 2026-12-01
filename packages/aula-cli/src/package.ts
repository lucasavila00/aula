// The folder of the package's files: the package folder in a checkout (this file is in src/), and
// dist/ in the npm package (the bundle is in dist/src/, and dist/ has copies of the files).

/** The package folder in a checkout; `dist/` in the npm package. */
export const PACKAGE = new URL("../", import.meta.url);
