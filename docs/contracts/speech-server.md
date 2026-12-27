# Contract: the speech server

aula speaks one voice for each language. Each other voice comes from a speech server: an HTTP server with the two requests of this page. It can use a model, or call a provider that you pay. aula-cloud gets its URL from the setting [`speechServerUrl`](../cloud/install.md#the-settings).

[`phonon-native-en`](https://github.com/lucasavila00/phonon-native-en) is a speech server with English voices. It is free, and you can start your own server from its code.

| Request | What it gives |
| --- | --- |
| `GET /voices` | The voices of the server |
| `POST /speech` | The sound of one sentence |

The two paths are after the URL of the setting: with `http://speech:8080/v1`, aula asks `http://speech:8080/v1/voices`.

## The voices

`GET /voices` answers `200` with this JSON. It is a [`ServerVoices`](../../crates/aula-contract/src/lib.rs).

```json
{
  "voices": [
    {
      "id": "acme/zoey",
      "name": "Zoey",
      "gender": "female",
      "locale": "en-US",
      "description": "A warm voice for a lesson.",
      "version": "1"
    }
  ]
}
```

| Field | What it is |
| --- | --- |
| `id` | `<family>/<speaker>`, with one `/`. The family `aula` is only for the voices of aula. |
| `name` | The name that people read. |
| `gender` | `female` or `male`. |
| `locale` | The language and the country, for example `en-US`. The voice speaks the projects in this language. |
| `description` | One line. An agent reads it to select a voice. |
| `version` | A text. When it is another text, aula makes all the speech of this voice again. |

- An `id` always names the same speaker. When the model or its settings change, the `id` stays and `version` changes.
- aula reads the list again for each build and each call of the MCP tool `voices`. No list of these voices is in the code of aula.

## The speech

The body of `POST /speech` is a [`SpeechRequest`](../../crates/aula-contract/src/lib.rs), with `Content-Type: application/json`:

```bash
curl http://localhost:8080/speech -o speech.wav \
  --json '{ "voice": "acme/zoey", "text": "A bank owes deposits." }'
```

`text` is one sentence. A sentence has [22 spoken words](../adr/22-the-narrator-is-a-late-decision.md#the-rules) at most.

| Answer | Meaning | What aula does |
| --- | --- | --- |
| `200`, `audio/wav` | The sound: 16-bit PCM, one channel, with the sample rate in the header | Keeps it |
| `429` | Too many requests. `Retry-After` can give the seconds to wait. | Asks again, for 2 minutes at most |
| `422` and a text | The provider refuses this sentence | Stops the build, and shows the sentence and the text to the author |
| Each other status, and a text | An error of the server | Stops the build. The text is for the person who runs the install. |

- **aula asks again only after a `429`.** After another error, the provider can already have taken the money for the sentence.
- aula asks for 8 sentences at most at the same time.
- aula finds the times of the words, changes the sample rate and removes the silence at the start and the end. The server does none of this.

## The security

The server has no authentication, so it must be in a private network. It must refuse a `POST /speech` with another content type than JSON, with `415`: then a web page cannot use a server on the computer of its reader.

## The speech that is kept

An install asks for a sentence one time, and keeps its speech in the volume `builds`. It asks for the sentence again only when one of these changes:

- the text of the sentence, or the language
- the `id` or the `version` of the voice

It also asks again for each sentence when [the volume is lost](../cloud/install.md#the-cost-of-a-lost-volume).
