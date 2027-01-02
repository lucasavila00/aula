// The page of the sounds of `aula speak` and of `aula music`: a row for each file, with its voice or its music track, its
// words and a button that plays it. One sound plays at a time, and none before the person asks for it.
import { Button, LayerCard } from "@cloudflare/kumo";
import type { SoundFile, SoundList } from "aula-contract";
import { durationText } from "aula-ui/numbers";
import { Icon } from "aula-ui/icon";
import { PageHeader } from "aula-ui/page-header";
import { useState } from "react";

/** What the person does with a file. */
interface Chosen {
  readonly file: string;
  /** The browser cannot play it. */
  readonly failed: boolean;
}

/** The URL of the file with the path `file`, from the page. */
const urlOf = (file: string): string => file.split("/").map(encodeURIComponent).join("/");

/** The row of a sound. */
function Sound({
  sound: { file, name, text, from, seconds },
  playing,
  failed,
  onToggle,
}: {
  readonly sound: SoundFile;
  readonly playing: boolean;
  readonly failed: boolean;
  readonly onToggle: () => void;
}) {
  return (
    <li className="flex items-start gap-3 border-0 border-t border-solid border-kumo-line px-4 py-3 first:border-t-0">
      <Button
        shape="circle"
        size="lg"
        variant={playing ? "primary" : "secondary"}
        aria-label={`${playing ? "Stop" : "Play"} ${file}`}
        icon={<Icon name={playing ? "stop" : "play"} />}
        onClick={onToggle}
      />
      <div className="flex min-w-0 flex-col gap-0.5">
        <strong className="wrap-anywhere text-kumo-default">{name}</strong>
        <p className="m-0 text-pretty wrap-anywhere">{text}</p>
        <p className="m-0 flex flex-wrap gap-x-3 text-sm wrap-anywhere text-kumo-subtle">
          {from == null ? null : <span>{from}</span>}
          <span>{durationText(seconds * 1000, { language: "en" })}</span>
          <a className="text-accent" href={urlOf(file)}>
            {file}
          </a>
        </p>
        {failed ? <p className="m-0 text-sm text-error">The browser cannot play this file</p> : null}
      </div>
    </li>
  );
}

export function SoundsPage({ list: { title, sounds } }: { readonly list: SoundList }) {
  const [chosen, setChosen] = useState<Chosen | null | undefined>(null);
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-8">
      <PageHeader title={title} />
      <LayerCard className="overflow-hidden">
        <ul className="m-0 list-none bg-kumo-base p-0">
          {sounds.map((sound) => {
            const own = chosen?.file === sound.file ? chosen : null;
            const playing = own?.failed === false;
            return (
              <Sound
                key={sound.file}
                sound={sound}
                playing={playing}
                failed={own?.failed === true}
                onToggle={() => {
                  setChosen(playing ? null : { file: sound.file, failed: false });
                }}
              />
            );
          })}
        </ul>
      </LayerCard>
      {chosen == null || chosen.failed ? null : (
        // Its words are in the row. A new `key` is a new element: the browser stops the one before.
        // oxlint-disable-next-line jsx-a11y-js/media-has-caption
        <audio
          key={chosen.file}
          src={urlOf(chosen.file)}
          autoPlay
          onEnded={() => {
            setChosen(null);
          }}
          onError={() => {
            setChosen({ ...chosen, failed: true });
          }}
        />
      )}
    </main>
  );
}
