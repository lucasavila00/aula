# Contract: the speech server

aula speaks one voice for each language itself. Each other voice comes from a speech server: an HTTP server with the two requests of this page. It can use a model, or call a provider that you pay.

| Who uses it | Where the URL comes from |
| --- | --- |
| aula-cloud | [`speechServers`](../cloud/install.md#the-config-files) of the config, which can have more than one. aula-cloud is then [a speech server itself](#aula-cloud-is-a-speech-server) |
| `aula export`, `aula speak` and `aula build --prebuilt` on the computer of a person | The option `--speech-server <url>` |

[`kokoro-native-en`](https://github.com/lucasavila00/kokoro-native-en) is a speech server with British English voices. It costs nothing, and you can start your own server from its code. The server, its voices and its text model have [three licenses](https://github.com/lucasavila00/kokoro-native-en#licenses).

| Request | What it gives |
| --- | --- |
| `GET /voices` | The voices of the server |
| `POST /speech` | The sound of one sentence |

The two paths are after the URL: with `http://speech:8080/v1`, aula asks `http://speech:8080/v1/voices`.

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
      "version": "1",
      "provider": "Acme Voices",
      "dollarsPerMinute": 0.072
    }
  ]
}
```

| Field | What it is |
| --- | --- |
| `id` | `<family>/<speaker>`, with one `/`. The family `aula` is only for the voices of aula, and only aula-cloud lists them. aula speaks them itself, and does not ask a server for them. |
| `name` | The name that people read. |
| `gender` | `female` or `male`. |
| `locale` | The language and the country, for example `en-US`. The voice speaks the projects in this language. |
| `description` | One line. An agent reads it to select a voice. |
| `version` | A text. When it is another text, aula makes all the speech of this voice again. |
| `provider` | Optional: who makes the sound, for a person. **Info** of the player shows it, and nothing else uses it. |
| `dollarsPerMinute` | The estimated price of one minute of sound, in [US dollars](#the-cost). A free voice has `0`. |

- An `id` always names the same speaker. When the model or its settings change, the `id` stays and `version` changes.
- aula reads the list again for each command that speaks one of its voices, and each call of the MCP tool `voices`. No list of these voices is in the code of aula.

## The speech

The body of `POST /speech` is a [`SpeechRequest`](../../crates/aula-contract/src/lib.rs), with `Content-Type: application/json`:

```bash
curl http://localhost:8080/speech -o speech.wav \
  --json '{ "voice": "acme/zoey", "text": "Ask Nguyen first.", "ipa": [{ "word": 2, "sounds": "ˈwɪn" }] }'
```

```json
{
  "voice": "acme/zoey",
  "text": "Ask Nguyen first.",
  "ipa": [{ "word": 2, "sounds": "ˈwɪn" }]
}
```

| Field | What it is |
| --- | --- |
| `text` | One sentence, as people write it. It has [250 sounds](../adr/22-the-narrator-is-a-late-decision.md#the-rules) at most, about 46 English words. A sound is a letter of the phonetic text, a stress mark, a space or a mark. |
| `ipa` | The words that must have exact sounds. The list is always there, and can be empty. |
| `word` | The place of the word in `text`, from 1. The words are the parts between the spaces. The marks around a word stay. |
| `sounds` | All the sounds of the word, in the [International Phonetic Alphabet](https://en.wikipedia.org/wiki/International_Phonetic_Alphabet) (IPA). A stress mark is before its syllable. A space is between two spoken words: "json lines" for `JSONL`, for example. |

**The server speaks each word of `ipa` with these sounds.** When its model or its provider wants another form, the server changes it: aula sends only this one. A server that cannot do it for a voice does not list the voice. For sounds that the voice cannot speak, the answer is `422` with a text that names them.

- The words come from the author of the video, and from the lexicon of aula: `JSON` and `config`, for example.
- `text` has no digit, except in a word of `ipa`: aula writes a number, a date and a unit as words first. The places count these words.
- A possessive is a part of its word: `Nguyen's` has the sounds `ˈwɪnz`.

| Answer | Meaning | What aula does |
| --- | --- | --- |
| `200`, `audio/wav` | The sound: 16-bit PCM, one channel, with [the sample rate](#the-sample-rate) in its header. The answer has the header [`Speech-Cost-Dollars`](#the-cost). | Keeps it |
| `429`, also for `GET /voices` | Too many requests. `Retry-After` can give the seconds to wait. | Asks again. The waits for one sentence, or for the list, are 2 minutes at most together |
| `202` | The sentence waits for its turn in the server. `Retry-After` can give the seconds to wait. | Asks again, with no limit: a full server is no error |
| `422` and a text | The provider refuses this sentence | Stops the build, and shows the sentence and the text to the author |
| `402` and a text | The person is over a limit of speech | Stops the command, and shows the text. It does not ask again |
| `410` and a text; for `GET /voices`, also `404` | The URL has ended, or the server does not know it | Stops the command, shows the text, and says to ask for a new URL |
| Each other status, and a text | An error of the server | Stops the command, and shows the text. It is for the person who runs the server. |

- **aula asks again only after a `429` or a `202`.** After another answer, the provider can already have taken the money for the sentence.
- With no `Retry-After`, aula asks again after 5 seconds.
- aula waits for 5 minutes for an answer.
- aula asks for some sentences at the same time: `limits.speechRequestsAtOnce` of [the config of aula-cloud](../cloud/install.md#the-config-files), or of [the computer](../../packages/aula-method/reference/cli.md#a-voice-that-is-not-of-aula).
- aula finds the times of the words, changes the sample rate and removes the silence at the start and the end. The server does none of this.

### The cost

The server says what it costs, in US dollars. Only the server can calculate it: a provider can count characters, tokens or seconds.

| Where | What it is | Example |
| --- | --- | --- |
| `dollarsPerMinute` of a voice | An estimate, before the speech | `0.072` |
| The header `Speech-Cost-Dollars` of `POST /speech` | What this sentence cost | `0.0041` |

- **The two are required.** A free server gives `0`. A list with no `dollarsPerMinute`, or a sound with no `Speech-Cost-Dollars`, is an error.
- The value is a plain decimal number from 0 to 1,000,000, with no `$` and no exponent. aula rounds it to a millionth of a dollar.
- An answer that is not `200` can have the header too, when the provider took money for it.
- `aula export`, `aula speak` and `aula build --prebuilt` print the cost of their new sentences.

### The sample rate

**Send the sound at the rate of the model, and do not change it.** The best rate is 48,000 samples a second: it is [that of aula](../adr/80-the-sound-has-48-khz.md), which then uses the samples as they are.

| Rate of the file | What the video has |
| --- | --- |
| 48,000 | All the sound |
| 44,100 | All the sound to 21,000 Hz |
| 24,000 | Nothing above 12,000 Hz. A server that changes a better sound to this rate loses its highs. |

A sound that was an MP3 file can be a WAV file too: its header has the rate of the MP3 file.

## The security

aula sends no key. So the server must be in a private network, or its URL must have a secret in the path: `https://videos.example.com/acme/speech/<secret>`. aula never shows the path of the URL.

The server must refuse a `POST /speech` with another content type than JSON, with `415`: then a web page cannot use a server on the computer of its reader.

## aula-cloud is a speech server

Only the git + build server of aula-cloud asks the servers of `speechServers`. It answers the two requests of this page itself:

| Who asks | The URL of the speech server |
| --- | --- |
| A build of aula-cloud | An address of the git + build server. It has a secret that works until the end of the build. |
| A person with a [narration URL](../adr/65-the-roles-in-an-organization.md#a-narration-url) | `<app>/<org address>/speech/<token>`. The token is the access, for one hour. The request has no cookie, but the person must still be signed in and a [writer](../adr/65-the-roles-in-an-organization.md) of the organization. |

- Its list has every voice of the install: [the voices of aula](#the-voices-of-aula) first, and then those of the servers, in the order of the names of the servers. It asks for a sentence only the server of the voice.
- The `provider` of each voice in its list is the name of its server in `speechServers`, and `aula` for a voice of aula. It does not give the text of the server.
- When a server gives no correct list, aula-cloud uses the last list of that server, and the log has the reason. The last lists are only in memory: when there is none, for example after a start, the answer to `GET /voices` is `502`. It is also `502` when two servers have a voice with the same `id`, or when a server has a voice of the family `aula`. The text names the servers.
- For a new sentence of a voice from a last list, aula-cloud first asks the server for its list again. When there is no correct list, or when the `version` is another one, the answer is `502`: the sound must not get the name of the old version.
- It gives [the sound that it has](#the-speech-that-is-kept). For a new sentence, it asks the server of the voice one time. It does not ask again after a `429`: aula does that.
- The builds and the narration URLs together ask for `limits.speechRequestsAtOnce` sentences at the same time. Each build and each person gets a turn before another one gets its next one.
- A new sentence has the cost that its server gives. A sentence that aula-cloud has already costs `0`.
- A sentence that waits for its turn for 30 seconds gets the answer `202`. So the wait never looks like a speech server that gives no answer. The sentence keeps its turn.
- aula-cloud speaks and keeps each sentence that it gets, also when the one who asked goes away. So a sentence that got a `202` can cost `0` at the next request: its cost is in the row of the first one.
- Each other answer of the server to `POST /speech` goes back with its status, its text, its `Retry-After` and its `Speech-Cost-Dollars`. The text also has the name of the server. The status is `502` when the server gives no answer, and `404` when no list has the voice. [A voice of aula](#the-voices-of-aula) has its own answers.
- Each answer has a row in [`speech_calls`](stored-data.md#speech_calls), with its person and its cost.
- The answer to a narration URL is `402` when its person is over [a limit in dollars](../cloud/install.md#the-limits-in-dollars), except for a voice of aula, or over [**Sentences** in one hour](../cloud/install.md#the-settings). aula-cloud then does not ask the speech server, also for a sentence that it has. The text has the limit and the time to try again.
- Each request for a sentence counts for **Sentences**, also one that gets `429` or `202`.
- When the git + build server does not answer, for example at a restart, the answer to a narration URL is `429` with `Retry-After: 5`. aula asks again, so the command goes on.

A narration URL that does not work gives one of these answers. The text is for an agent. A URL has also ended when its person signs out or leaves the organization.

| Status | Text |
| --- | --- |
| `410` | This narration URL has ended. Make a new one with make_narration_url. |
| `410` | The role Writer is necessary to use a narration URL. An organization admin can give it. |
| `404` | aula-cloud does not know this narration URL. Make a new one with make_narration_url. |

### The voices of aula

The git + build server speaks the voices of aula itself, for example `aula/george`. The sound is that of `aula export` with the version of aula of the install, at 48,000 samples a second.

- The list has all of them, also those of another language than that of the install. A voice speaks only the language of its `locale`.
- They work with no `speechServers`, and when a server of `speechServers` is stopped.
- The price and the cost are `0`. A sentence has no row in `speech_calls`, and no limit in dollars stops it.
- `limits.speechRequestsAtOnce` is not for them. The server speaks as many sentences at the same time as its processor cores and [its free memory](../cloud/install.md#the-memory-of-the-server) permit. A sentence that waits for 30 seconds gets the answer `202`.
- The next request for a sentence gets the sound, or waits for the same work. A stop of the server ends the sentences that wait: ask again.
- The first sentence of a voice waits for the model files of the voice, which come from [the CDN files](cdn.md) of the install. When they do not come, the answer is `502`.
- A text that is not one sentence, or that is too long, gets the answer `422`. So does an `ipa` that is not correct: a sound that the language does not have, or a place that is not in the text.

## The speech that is kept

This is for the voices of `speechServers`. The speech of a voice of aula is in the asset cache of the builds, with the name that a build gives it ([ADR 59](../adr/59-speech-is-one-sentence.md#the-name-of-a-speech)). So a sentence of a build is there already.

An install asks for a sentence one time, and keeps its sound in the volume `builds`, at `sounds/<hash>.wav`. The hash is the SHA-256, in lowercase hexadecimal, of this JSON, with no space and with the fields in this order:

```json
{"ipa":[{"word":2,"sounds":"ˈwɪn"}],"text":"Ask Nguyen first.","version":"1","voice":"acme/zoey"}
```

With no such word, `ipa` is `[]`. So it asks for the sentence again only when its text or its `ipa` changes, or the `id` or the `version` of the voice. The hash does not have the server: a voice can move to another server and keep its sentences.

An install also asks again for each sentence when [the volume is lost](../cloud/install.md#the-cost-of-a-lost-volume).
