---
"@beff/aula-cli": patch
---

The tiny-voca narrator of the web app downloads 5.5 MB less on its first use. Its phonemizer reads a 2.5 MB file that the app ships, with only the tables, the dictionary and the letter-to-sound model. Before, it downloaded the 8 MB GGUF file of tiny-voca from Hugging Face, which also holds the weights of the speech model. The phonemes are the same.
