// A helper in another folder: it takes the file from its caller.
import { m, type AssetPath } from "@beff/aula";

export const framed = (file: AssetPath): m.Mobject => m.Image(file, { height: 2 });
