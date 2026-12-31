// The page of the voice: a text, its language, and the button that speaks it.
import { Button, InputArea, LayerCard, Select } from "@cloudflare/kumo";
import { Icon } from "aula-ui/icon";
import { PageHeader } from "aula-ui/page-header";

import type { Language, Speech, SpeechActions } from "./speech.ts";

const LANGUAGES: Readonly<Record<Language, string>> = { en: "English", "pt-BR": "Português (Brasil)", es: "Español" };

export function VoicePage({ speech, actions }: { readonly speech: Speech; readonly actions: SpeechActions }) {
  const { language, texts, state, error } = speech;
  const speaking = state === "speaking";
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-10 pt-8 pb-20 upto640:px-5">
      <PageHeader title="Hear the voice of aula" />
      <LayerCard className="overflow-hidden">
        {/* An error of aula has its fix on a line of its own. */}
        <div className="flex flex-col gap-4 bg-kumo-base p-5 whitespace-pre-line">
          <InputArea
            label="Text"
            lang={language}
            rows={6}
            className="w-full text-[17px] leading-7"
            value={texts[language]}
            onChange={(event) => {
              actions.write(event.currentTarget.value);
            }}
            {...(error == null ? {} : { error })}
          />
          <div className="flex items-end justify-between gap-4">
            <Select<Language>
              label="Language"
              className="w-56 upto640:w-44"
              items={LANGUAGES}
              value={language}
              onValueChange={(next) => {
                if (next != null && next !== language) actions.choose(next);
              }}
            />
            <Button
              variant="primary"
              loading={state === "loading"}
              disabled={state === "loading" || state === "broken"}
              icon={<Icon name={speaking ? "stop" : "play"} />}
              onClick={speaking ? actions.stop : actions.speak}
            >
              {speaking ? "Stop" : "Listen"}
            </Button>
          </div>
        </div>
      </LayerCard>
    </main>
  );
}
