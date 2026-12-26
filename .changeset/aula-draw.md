---
"@beff/aula": patch
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

New command `aula draw <file.png>`: it reads code from stdin and draws one object, an icon or a component, into one PNG file. The picture is a full frame with the theme of the repository. The code can import the files of the videos and the kit, and an error has its line in the code.

```sh
aula draw scale.png <<'EOF'
import { m } from "@beff/aula";
import bicycle from "./bikes/bicycle.svg";

export default () => m.Image(bicycle, { height: 3 });
EOF
```
