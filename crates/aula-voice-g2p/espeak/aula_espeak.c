// The export of the eSpeak NG component (espeak.wit), with the canonical ABI written by hand:
// `text-to-phonemes(text, phoneme-mode) -> string` runs espeak_TextToPhonemes over the text
// as phonemizer-fork's EspeakWrapper.text_to_phonemes does (UTF-8 text, the clauses joined by a
// space), with the British English voice `gmw/en`, loaded on the first call.
// `text-to-phonemes-pt-br` uses the voice `pt-br` for that call and restores `gmw/en`;
// `text-to-phonemes-es419` does the same with the eSpeak voice `es-419` (not our language id `es`).

#include <stdint.h>
#include <stdlib.h>
#include <string.h>

#include <espeak-ng/speak_lib.h>

extern void __wasm_call_ctors(void);

static int ready = 0;

static void init(void) {
  if (ready) return;
  __wasm_call_ctors();
  // phonemizer: espeak_Initialize(AUDIO_OUTPUT_SYNCHRONOUS, 0, data_path, 0), then the voice.
  if (espeak_Initialize(AUDIO_OUTPUT_SYNCHRONOUS, 0, "/espeak-ng-data", 0) <= 0) __builtin_trap();
  if (espeak_SetVoiceByName("gmw/en") != EE_OK) __builtin_trap();
  ready = 1;
}

__attribute__((export_name("cabi_realloc"))) void *cabi_realloc(void *ptr, size_t old_size, size_t align,
                                                                  size_t new_size) {
  (void)old_size;
  (void)align;
  if (new_size == 0) return (void *)align;
  void *out = realloc(ptr, new_size);
  if (out == NULL) __builtin_trap();
  return out;
}

static uint32_t result[2];

static void phonemes_of(char *text, size_t len, int32_t mode) {
  char *input = malloc(len + 1);
  if (input == NULL) __builtin_trap();
  memcpy(input, text, len);
  input[len] = 0;
  free(text);
  size_t size = 0, cap = 64;
  char *out = malloc(cap);
  if (out == NULL) __builtin_trap();
  const void *at = input;
  int first = 1;
  while (at != NULL) {
    const char *ps = espeak_TextToPhonemes(&at, espeakCHARS_UTF8, mode);
    if (ps == NULL || ps[0] == 0) continue;
    size_t n = strlen(ps);
    while (size + n + 2 > cap) {
      cap *= 2;
      out = realloc(out, cap);
      if (out == NULL) __builtin_trap();
    }
    if (!first) out[size++] = ' ';
    memcpy(out + size, ps, n);
    size += n;
    first = 0;
  }
  free(input);
  result[0] = (uint32_t)(uintptr_t)out;
  result[1] = (uint32_t)size;
}

__attribute__((export_name("aula:espeak/espeak#text-to-phonemes"))) uint32_t *text_to_phonemes(char *text,
                                                                                               size_t len,
                                                                                               int32_t mode) {
  init();
  phonemes_of(text, len, mode);
  return result;
}

__attribute__((export_name("aula:espeak/espeak#text-to-phonemes-pt-br"))) uint32_t *text_to_phonemes_pt_br(
    char *text, size_t len, int32_t mode) {
  init();
  if (espeak_SetVoiceByName("pt-br") != EE_OK) __builtin_trap();
  phonemes_of(text, len, mode);
  if (espeak_SetVoiceByName("gmw/en") != EE_OK) __builtin_trap();
  return result;
}

__attribute__((export_name("aula:espeak/espeak#text-to-phonemes-es419"))) uint32_t *text_to_phonemes_es_419(
    char *text, size_t len, int32_t mode) {
  init();
  if (espeak_SetVoiceByName("es-419") != EE_OK) __builtin_trap();
  phonemes_of(text, len, mode);
  if (espeak_SetVoiceByName("gmw/en") != EE_OK) __builtin_trap();
  return result;
}

__attribute__((export_name("cabi_post_aula:espeak/espeak#text-to-phonemes"))) void text_to_phonemes_post(
    uint32_t *ret) {
  free((void *)(uintptr_t)ret[0]);
}

__attribute__((export_name("cabi_post_aula:espeak/espeak#text-to-phonemes-pt-br"))) void text_to_phonemes_pt_br_post(
    uint32_t *ret) {
  free((void *)(uintptr_t)ret[0]);
}

__attribute__((export_name("cabi_post_aula:espeak/espeak#text-to-phonemes-es419"))) void text_to_phonemes_es_419_post(
    uint32_t *ret) {
  free((void *)(uintptr_t)ret[0]);
}
