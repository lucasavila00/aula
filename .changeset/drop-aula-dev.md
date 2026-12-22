---
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

The command `aula dev` is removed. To show a video on a computer, the agent builds the site and serves it with a static file server:

```sh
npx aula build ../dist
python3 -m http.server --directory ../dist
```

The agent gives the person the link. After an edit, the agent runs `aula build` again and tells the person to reload the page.
