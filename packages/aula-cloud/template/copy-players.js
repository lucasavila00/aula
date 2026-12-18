// Copies each installed player (node_modules/aula-player-*) into public/players/<version>/, the
// version of its aula-player.json. `npm run dev` and `npm run deploy` run it first.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";

mkdirSync("public/players", { recursive: true });

for (const name of readdirSync("node_modules").filter((one) => one.startsWith("aula-player-"))) {
  const manifest = `node_modules/${name}/aula-player.json`;
  if (!existsSync(manifest)) throw new Error(`${name} has no aula-player.json: it is not a player of aula`);
  const { format, aula } = JSON.parse(readFileSync(manifest, "utf8"));
  if (format !== 1) throw new Error(`${name} has the format ${format}, and this project reads the format 1`);
  cpSync(`node_modules/${name}`, `public/players/${aula}`, { recursive: true, dereference: true });
}
