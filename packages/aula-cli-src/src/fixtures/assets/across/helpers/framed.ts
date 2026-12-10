// A helper in another folder: it takes the file from its caller.
import { m, type Asset } from "@beff/aula";

export const framed = (file: Asset): m.Mobject => m.Image(file, { height: 2 });
