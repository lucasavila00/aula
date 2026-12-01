# Narrator research

This page compares small text-to-speech models with open weights that could be an aula narrator. It answers [#404](https://github.com/lucasavila00/aula/issues/404). The research is from December 2026. No model on this page was run for this research: the facts come from the model cards, the papers and the file lists of the repositories.

aula has two narrators today (refer to [Narration](./narration.md)):

- [Kokoro v1.0](https://huggingface.co/hexgrad/Kokoro-82M): 82M parameters, good English voices, 330 MB at fp32.
- [tiny-voca](https://huggingface.co/n4ze3m/tiny-voca): 4.5M parameters, small, but its voices are not professional.

A good narrator for aula has:

- weights with a license that lets aula download and use them;
- a small download for the browser (the cold start, #368);
- natural English, with good numbers, code names and abbreviations;
- a length for each phoneme or token, so that `alignWords` gives each word a time;
- a fast CPU run and a possible browser port;
- a text front end with a permissive license;
- the same word times on each run and on each backend.

We need only the weights. We can write the engine.

## Comparison

"Durations" tells if the model gives a length for each phoneme or token. A model without durations needs a separate aligner for word times. Sizes with "≈" are calculated from the parameter count. The other sizes are the files in the repository.

| Model | Parameters | Size fp32 / fp16 / int8 | Weights license | Training data | Text front end (license) | Durations | CPU and browser | Determinism |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **Kokoro v1.0** (today) | 82M | 330 / ≈165 / ≈90 MB | Apache-2.0 | Permissive and public-domain audio, plus synthetic audio (card) | misaki (Apache-2.0); aula uses eSpeak NG through phonemizer.js (eSpeak NG is GPL-3.0) | Yes, per phoneme | ONNX; WebGPU in the browser. 0.6 s for the clock of 1 min | Same durations; audio same on one machine |
| **tiny-voca** (today) | 4.5M | ≈18 / ≈9 / ≈5 MB | Apache-2.0 | 18 hours of synthetic speech ([dataset](https://huggingface.co/datasets/n4ze3m/tiny-voca), CC-BY-4.0) | dizione (Apache-2.0) | Yes, per token | ONNX on WebAssembly | Same durations; audio has noise |
| [Kitten TTS 2 nano](https://huggingface.co/KittenML/kitten-tts-2-nano) | 17M per language | 68 / ≈34 / 17.4 MB (int4: 8.8 MB) | Apache-2.0 (weights, voices and G2P files) | Not stated | misaki lexicon, CMUdict and a 0.75M BART G2P, all in the repo (Apache-2.0). misaki uses spaCy for parts of speech | Yes, per phoneme (`durations` output, 600 samples a frame, as Kokoro) | ONNX, Kokoro-like graph. int4 needs ONNX Runtime 1.20 or later | Durations from the prosody predictor; audio has a seeded noise |
| [Kitten TTS 2 mini](https://huggingface.co/KittenML/kitten-tts-2-mini) | 82M | 327 / ≈164 / 82.7 MB (int4: 47.5 MB) | Apache-2.0 | Not stated | Same as nano | Yes, per phoneme | Same as nano | Same as nano |
| [Kitten TTS 2 pico](https://huggingface.co/KittenML/kitten-tts-2-pico) | 7.2M per language | ≈29 / ≈15 / 8.0 MB (int4: 4.0 MB) | Apache-2.0 | Not stated | Same as nano | Yes, per phoneme | Same as nano; real time on one phone CPU thread (README) | Same as nano |
| [Kitten TTS 0.8](https://huggingface.co/KittenML/kitten-tts-nano-0.8-fp32) nano / micro / mini | 15M / 40M / 80M | nano 56.8 MB fp32, 25 MB int8; micro 41 MB; mini 78 MB | Apache-2.0 | Not stated | eSpeak NG (GPL-3.0) | Yes inside the StyleTTS 2 graph; not an output | ONNX; [browser demo](https://huggingface.co/spaces/webml-community/KittenTTS-web) | Noise in the audio |
| [Phonon 31m en](https://huggingface.co/gradium/phonon-31m-en) | 31M (41M with the codec decoder) | 103 MB safetensors / ≈82 / 64.5 MB q8 (q4k: 55 MB) | Apache-2.0 (weights, tokenizer, 102 voices). The 40m models are CC-BY-NC-4.0 | Not stated; distilled from a larger Phonon teacher | Raw text, no phonemes. The runtime spells out numbers, amounts and symbols (MIT or Apache-2.0) | No: "audio only, with no word timings" | Official WebAssembly npm package `phonon-tts`. 26x real time on one M5 core | Sampled frame by frame; the ports do not give equal audio |
| [Pocket TTS](https://huggingface.co/kyutai/pocket-tts-without-voice-cloning) | 100M | ≈400 / ≈200 / ≈100 MB | CC-BY-4.0, gated (accept terms); each voice has its own license | Not stated | Raw text | No (a community fork adds word times) | 6x real time on an M4 CPU; community WebAssembly and ONNX ports | Sampled; the Rust port is not bit-identical |
| [Supertonic 3](https://huggingface.co/Supertone/supertonic-3) | ≈99M | 398 MB ONNX / ≈200 / ≈100 MB | OpenRAIL-M (use restrictions) | Not stated | Raw characters, no G2P | No: one duration for the whole utterance | ONNX, very fast (Supertonic 2: RTF 0.012 on an M4 Pro CPU); runs on WebGPU | Flow matching from noise |
| [Supertonic 2](https://huggingface.co/Supertone/supertonic-2) | 66M | 263 MB ONNX / ≈132 / ≈66 MB | OpenRAIL-M | Not stated | Raw characters | No | Same as Supertonic 3 | Same |
| [Piper](https://huggingface.co/rhasspy/piper-voices) (VITS) | ≈15M medium, ≈28M high | medium 63 MB, high 114 MB ONNX | Repo MIT; each voice follows its data: `en_GB-cori` public domain, `en_GB-alba` CC-BY-4.0, `en_US-lessac` Blizzard license, `hfc_*` CC-BY-NC-SA | Per voice (see model cards) | eSpeak NG (GPL-3.0); the new engine piper1-gpl is GPL-3.0 | Yes inside the graph (duration predictor); export it as an output | ONNX, very fast on CPU; browser ports exist | Durations change with `noise_w`; set it to 0 or fix the seed |
| [Matcha-TTS](https://github.com/shivammehta25/Matcha-TTS) | 18M + HiFi-GAN 14M | ≈130 / ≈65 / ≈32 MB | MIT | LJSpeech (public domain), VCTK | eSpeak NG (GPL-3.0) | Yes, per phoneme | ONNX export in the repo | Flow matching from noise; durations fixed |
| [MeloTTS English](https://huggingface.co/myshell-ai/MeloTTS-English) | ≈52M + BERT 110M | 208 MB + 440 MB BERT | MIT | Not stated | g2p_en, CMUdict, BERT features | Yes inside the VITS graph | Python; the BERT step makes the browser port heavy | VITS noise |
| [Soprano 1.1](https://huggingface.co/ekwek/Soprano-1.1-80M) | 80M + decoder | 159 MB (bf16) + 121 MB decoder | Apache-2.0 | Not stated | BPE tokens, no phonemes | No | 20x real time on CPU (README); no browser port | Sampled language model |
| [MOSS-TTS-Nano](https://huggingface.co/OpenMOSS-Team/MOSS-TTS-Nano-100M) | 100M + audio tokenizer | 235 MB + tokenizer | Apache-2.0 | Not stated | WeTextProcessing (Apache-2.0) | No | 4 CPU cores, streaming | Sampled; voice from a reference clip |
| [Sopro v2 turbo](https://huggingface.co/samuel-vitorino/sopro-v2-turbo) | 120M | 486 MB / 318 MB f16 GGUF | Apache-2.0 | Not stated | Raw text | No | RTF 0.24 on an M3 CPU; [browser demo](https://samuel-vitorino.github.io/sopro/) | Sampled; voice from a reference clip |
| [tiny-ava v2](https://huggingface.co/mehdi-hf/tiny-ava) | 8.2M | 34.4 MB ONNX | CC-BY-4.0 | Persian studio data; its English voice is trained on tiny-voca audio | tiny-voca style IPA | Yes, per token | ONNX on WebAssembly | As tiny-voca |
| [SpeechT5](https://huggingface.co/microsoft/speecht5_tts) | 144M + HiFi-GAN | ≈600 MB | MIT | LibriTTS | SentencePiece characters | No (attention) | Slow, low quality | Speaker vector; stable |

### Models that are too large

These have open weights, but they are more than 150M parameters, or need a large codec. They are not a small narrator: [NeuTTS Nano](https://huggingface.co/neuphonic/neutts-nano) (229M, custom license, gated) and [NeuTTS Air](https://huggingface.co/neuphonic/neutts-air) (748M), [Chatterbox](https://huggingface.co/ResembleAI/chatterbox) (0.5B), [Zonos3 Mini](https://huggingface.co/Zyphra/ZONOS3-Mini) (several GB of files), [F5-TTS](https://huggingface.co/SWivid/F5-TTS) (336M), [OuteTTS 1.0](https://huggingface.co/OuteAI/OuteTTS-1.0-0.6B) (0.6B), [Parler-TTS mini](https://huggingface.co/parler-tts/parler-tts-mini-v1) (880M), [Kitten TTS 2](https://huggingface.co/KittenML/kitten-tts-2) (1.7B, Stellon Labs Community License), [VelvetVoice](https://huggingface.co/YatharthS/VelvetVoice) (150 to 280 MB backbone and a 234 MB text normalizer, CC-BY-4.0).

[EMA Lightning](https://huggingface.co/canberkkkkkk/ema-lightning) (8.6M, Apache-2.0, has durations) speaks only Turkish. [BlueV3](https://huggingface.co/notmax123/BlueV3-onnx) (MIT) is mostly for Hebrew and is near 400 MB of ONNX.

## Samples

- Kitten TTS: [KittenML demo](https://huggingface.co/spaces/KittenML/KittenTTS-Demo) and [KittenML platform](https://platform.kittenml.com/). The Kitten TTS 2 nano, pico and mini cards have no samples, so listen to them before a decision.
- Phonon: [browser demo](https://huggingface.co/spaces/gradium/phonon) and a sample for each voice in [gradium/phonon-voices](https://huggingface.co/gradium/phonon-voices).
- Supertonic 3: [sample page](https://supertonic3.github.io/).
- Piper: [Piper samples](https://rhasspy.github.io/piper-samples/).
- Matcha-TTS: [samples](https://shivammehta25.github.io/Matcha-TTS/).
- Soprano: [demo](https://huggingface.co/spaces/ekwek/Soprano-TTS).
- MOSS-TTS-Nano: [demo](https://openmoss.github.io/MOSS-TTS-Nano-Demo/).
- Sopro: [browser demo](https://samuel-vitorino.github.io/sopro/).

## Recommendation

Try these, in this order.

1. **Kitten TTS 2 nano, then mini.** It is the best fit for aula. The weights, the voices and the English G2P files are Apache-2.0. The ONNX graph has the same shape as Kokoro: phoneme ids, a style vector and a speed in, audio and a duration for each phoneme out, at 600 samples a frame. So `alignWords` and most of the Kokoro code work without change. The nano English model is 17.4 MB at int8 and 8.8 MB at int4, against 330 MB for Kokoro at fp32. The mini model has more English voices (11) at 83 MB. The work: port the English front end (text normalization, the misaki lexicon, CMUdict and the small BART G2P) to JavaScript, without spaCy. The risks: the training data is not stated, and nobody on the project has heard the voices yet.
2. **Phonon 31m en.** Its card has the best measured English: in its own blind test it is above Kokoro, and it reads numbers, dates and codes better (1.5% word errors on hard text, Kokoro 3.5%). The weights and the 102 voices are Apache-2.0. The q8 file is 64.5 MB, and an official WebAssembly package exists. The cost: it gives no word times, so aula needs an aligner (for example a small CTC model) to time the words. Its audio is sampled frame by frame, so the word times are not the same on each backend. This breaks the rule that all backends of one narrator give the same word times. The test numbers come from the vendor.
3. **Piper, with the `en_GB-cori` (public domain) or `en_GB-alba` (CC-BY-4.0) voice.** It is the low-risk fallback. It is old and well known, fast on every CPU, and its VITS graph has a duration for each phoneme. The voices are clearer than tiny-voca but less natural than Kokoro. It needs eSpeak NG, which is GPL-3.0, as aula's Kokoro path does today.

Do not try first:

- Supertonic 2 and 3: very fast and need no G2P, but OpenRAIL-M adds use restrictions, there are no word durations, and the files are 260 to 400 MB.
- Pocket TTS: Phonon is a smaller distilled model of the same family, with a simpler license.
- Soprano, MOSS-TTS-Nano and Sopro: no word durations, sampled output, and 80M to 120M parameters plus a codec. MOSS-TTS-Nano and Sopro need a reference clip for each voice.
- MeloTTS: the BERT step is larger than the model.

## Sources

- Kokoro: [model card](https://huggingface.co/hexgrad/Kokoro-82M), [misaki](https://github.com/hexgrad/misaki).
- tiny-voca: [model card](https://huggingface.co/n4ze3m/tiny-voca).
- Kitten TTS: [GitHub](https://github.com/KittenML/KittenTTS) (Apache-2.0), [the Kitten TTS 2 small models](https://github.com/KittenML/KittenTTS/blob/main/docs/kitten-tts-2-tiny.md) (front end, quantization and the ONNX inputs and outputs), [nano](https://huggingface.co/KittenML/kitten-tts-2-nano), [mini](https://huggingface.co/KittenML/kitten-tts-2-mini), [pico](https://huggingface.co/KittenML/kitten-tts-2-pico), [0.8 models](https://github.com/KittenML/KittenTTS/blob/main/docs/onnx-models.md).
- Phonon: [model card](https://huggingface.co/gradium/phonon-31m-en), [voices](https://huggingface.co/gradium/phonon-voices), [runtime](https://github.com/gradium-ai/xn-ptts), [npm package](https://www.npmjs.com/package/phonon-tts).
- Pocket TTS: [GitHub](https://github.com/kyutai-labs/pocket-tts), [weights](https://huggingface.co/kyutai/pocket-tts-without-voice-cloning), [voice licenses](https://huggingface.co/kyutai/tts-voices).
- Supertonic: [Supertonic 3](https://huggingface.co/Supertone/supertonic-3), [Supertonic 2](https://huggingface.co/Supertone/supertonic-2), [paper](https://arxiv.org/abs/2503.23108) (utterance-level duration, character input), [code](https://github.com/supertone-inc/supertonic).
- Piper: [voices](https://huggingface.co/rhasspy/piper-voices), [piper1-gpl](https://github.com/OHF-Voice/piper1-gpl), [VITS paper](https://arxiv.org/abs/2106.06103).
- Matcha-TTS: [GitHub](https://github.com/shivammehta25/Matcha-TTS), [paper](https://arxiv.org/abs/2309.03199).
- StyleTTS 2, the base of Kokoro and Kitten TTS: [GitHub](https://github.com/yl4579/StyleTTS2), [paper](https://arxiv.org/abs/2306.07691).
- MeloTTS: [model card](https://huggingface.co/myshell-ai/MeloTTS-English), [GitHub](https://github.com/myshell-ai/MeloTTS).
- Soprano: [model card](https://huggingface.co/ekwek/Soprano-1.1-80M), [GitHub](https://github.com/ekwek1/soprano).
- MOSS-TTS-Nano: [model card](https://huggingface.co/OpenMOSS-Team/MOSS-TTS-Nano-100M).
- Sopro: [model card](https://huggingface.co/samuel-vitorino/sopro-v2-turbo).
- tiny-ava: [model card](https://huggingface.co/mehdi-hf/tiny-ava).
- SpeechT5: [model card](https://huggingface.co/microsoft/speecht5_tts).
- eSpeak NG: [GitHub](https://github.com/espeak-ng/espeak-ng) (GPL-3.0); phonemizer.js: [GitHub](https://github.com/xenova/phonemizer.js) (Apache-2.0 wrapper of eSpeak NG).
