// What the page of the voice does, with no React: the voice of the chosen language, and the text that it speaks.
import type { loadVoice, Voice, VoiceOptions } from "@beff/aula-voice";
import { settled } from "aula-contract/either";

export type Language = VoiceOptions["language"];

/** What the page shows. */
export interface Speech {
  readonly language: Language;
  /** The text of each language: a person who changes the language finds the text again. */
  readonly texts: Readonly<Record<Language, string>>;
  readonly state: "loading" | "ready" | "speaking" | "broken";
  /** Why the voice did not speak the text or did not load. */
  readonly error: string | null | undefined;
}

/** What a person does on the page. */
export interface SpeechActions {
  readonly write: (text: string) => void;
  readonly choose: (language: Language) => void;
  readonly speak: () => void;
  readonly stop: () => void;
}

/** The first text of each language. */
const EXAMPLES: Speech["texts"] = {
  en: "A bank keeps a part of each deposit. It lends the rest, and the money comes back as a new deposit.",
  "pt-BR":
    "Um banco guarda uma parte de cada depósito. Ele empresta o resto, e o dinheiro volta como um novo depósito.",
  es: "Un banco guarda una parte de cada depósito. Presta el resto, y el dinero vuelve como un nuevo depósito.",
};

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** Loads the English voice, and calls `show` with each change of the page. */
export function startSpeech(load: typeof loadVoice, show: (speech: Speech, actions: SpeechActions) => void): void {
  let speech: Speech = { language: "en", texts: EXAMPLES, state: "loading", error: null };
  let voice: Voice | null | undefined = null;
  /** The number of the last choice of a language. */
  let choice = 0;
  const change = (next: Partial<Speech>): void => {
    speech = { ...speech, ...next };
    show(speech, actions);
  };
  const choose = async (language: Language): Promise<void> => {
    const mine = ++choice;
    voice?.close();
    voice = null;
    change({ language, state: "loading", error: null });
    const loaded = await settled(load({ language }));
    // The person chose again before the voice came.
    if (mine !== choice) {
      if (loaded._tag === "Right") loaded.right.close();
      return;
    }
    if (loaded._tag === "Left") {
      change({ state: "broken", error: messageOf(loaded.left) });
      return;
    }
    voice = loaded.right;
    change({ state: "ready" });
  };
  const speak = async (mine: Voice): Promise<void> => {
    change({ state: "speaking", error: null });
    const spoken = await settled(mine.speak(speech.texts[speech.language]));
    if (voice !== mine) return;
    change({ state: "ready", error: spoken._tag === "Left" ? messageOf(spoken.left) : null });
  };
  const actions: SpeechActions = {
    write: (text) => {
      change({ texts: { ...speech.texts, [speech.language]: text }, error: null });
    },
    choose: (language) => {
      void choose(language);
    },
    speak: () => {
      if (voice != null) void speak(voice);
    },
    stop: () => voice?.stop(),
  };
  void choose(speech.language);
}
