# @beff/aula-voice

## 0.64.1

## 0.64.0

## 0.63.0

### Minor Changes

- 98092ac: **A sentence ends only at the end of a `say`. Write each sentence in a `say` of its own, and each short word in full.**

  **Before:** a `say` could have two or more sentences. aula looked for the points that end a sentence, with a list of the short words of each language. A short word that was not in the list, such as "Sta." or "min.", cut the sentence in two, with a pause in the middle.

  ```ts
  say`Picture a bank as two columns. The left column holds what the bank owns,`,
  say`e.g. loans, with a slice of cash on top.`,
  ```

  **Now:** a `say` that ends with `.`, `!`, `?` or `…` ends a sentence, and a `say` with another end goes on in the next one. One of these marks with more text after it in the same `say` is the error `say-unclear`. So is a short word with its point, in each place, and the error has the words to write.

  ```ts
  say`Picture a bank as two columns.`,
  say`The left column holds what the bank owns,`,
  say`for example loans, with a slice of cash on top.`,
  ```

  | Before                                  | Now                                                                                                        |
  | --------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
  | `say` with two sentences                | Two `say` items. A move starts with the `say` above it: put the `show` below the `say` with its first word |
  | `e.g.`, `etc.`, `Mr. Lee`, `No. 5`      | `for example`, `et cetera`, `Mister Lee`, `number 5`                                                       |
  | `U.S.`, `J. Smith`                      | `US`, `J Smith`                                                                                            |
  | `9:30 a.m.`                             | `9:30 am`                                                                                                  |
  | A title or a heading with two sentences | One sentence                                                                                               |

  To keep a short word in the captions, give its sounds: `${pronounce("Dr.", { ipa: "ˈdɒktə" })}`.

  In `@beff/aula-voice`, `speak` and `audio` take one sentence or a list of sentences:

  ```js
  // Before
  await voice.speak("It ends. Then it starts.");
  // Now
  await voice.speak(["It ends.", "Then it starts."]);
  ```

  The `word` of an `ipa` still counts from the first word of the whole text. `aula speak --text` and a narration URL of aula-cloud take one sentence.

- 5ae1cc8: The player and `@beff/aula-voice` give their sound to an audio element of the browser, and not to Web Audio. On a busy computer, the sound in Firefox has fewer gaps: about a fifth in our measure, but not 0. The media keys of the computer pause and play the video. A call pauses it, and a click or the play key plays on.
- 4da98ed: `loadVoice` has the option `unclear`: the voice can be silent for a part of a text that aula cannot read.

  **Before:** a text with such a part, for example "Your meeting is on 3/4 at the bank.", was always an error, and the voice said nothing of it.

  **Now:** the page chooses. `"error"` is the value with no option.

  ```js
  const voice = await loadVoice({ language: "en", unclear: "silence" });
  await voice.speak("Your meeting is on 3/4 at the bank.");
  // "Your meeting is on, at the bank."
  ```

### Patch Changes

- 4a6415b: The player gives its sound to the browser with the type `fLaC`, the registered name of the codec, and not `flac`. Safari refuses `flac`, so each video stopped there with the error "NotSupportedError: The operation is not supported."
- 08fbde5: The sound of the player never tells the browser that it ends: one second of silence follows its last piece. In WebKit, sound that comes after the end now plays each time. The sound also goes to another place without a pause, so WebKit does not stop it there.
- 1f80759: The sound plays in Safari. Each frame of its FLAC now has the same size, and the header says this size. Safari refused the old header, so each video stopped there with the error "The browser cannot play the sound".
- aa81c07: A seek no longer pauses a sound that starts, so in WebKit the sound does not stay stopped after it. A play waits for the next piece when less than 0.25 seconds of sound is ready.
- 9eb4b02: **Before:** the player moved its position only in an animation frame, and a browser gives none to a hidden tab. So when a person went to another tab, the player asked for no more sound, and the sound stopped after about 60 seconds.

  **Now:** the sound moves the position. The audio element tells its time about four times a second, also in a hidden tab, and the player then asks for more sound. An animation frame only draws. The video plays to its end in the background.

## 0.62.1

## 0.62.0

### Minor Changes

- The first release: `loadVoice` gives a web page the voice of aula, which speaks a text in English, Portuguese (Brazil) or Spanish. The voice runs in the browser.
