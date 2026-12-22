// What a person says to the agent: a blue message, as in a chat, with a button that copies it.
import { useState } from "react";

const TEXT = {
  line: "text-[19px] leading-[1.45] font-medium",
  prompt: "text-[22px] leading-[1.45] font-medium upto640:text-[18px]",
};

export function Message({
  text,
  size,
  copied: start,
  onCopy,
}: {
  readonly text: string;
  /** "line" is the install line, and "prompt" is a request. */
  readonly size: keyof typeof TEXT;
  /** The text was copied: a story starts there. */
  readonly copied?: boolean | null | undefined;
  readonly onCopy: (text: string) => void;
}) {
  const [copied, setCopied] = useState(start === true);
  return (
    <div className="flex flex-col gap-3 rounded-[20px] rounded-br-[6px] bg-[#0b57d0] px-5 pt-4 pb-3 text-white">
      <p className={`m-0 wrap-anywhere text-pretty ${TEXT[size]}`}>
        {text.split(" ").map((word, at) => (
          // A command breaks only at its spaces.
          <span key={`${String(at)} ${word}`}>
            {at > 0 && " "}
            <span className="whitespace-nowrap">{word}</span>
          </span>
        ))}
      </p>
      <button
        type="button"
        aria-label={`Copy: ${text}`}
        onClick={() => {
          onCopy(text);
          setCopied(true);
        }}
        className="-mr-2 inline-flex min-h-10 min-w-24 cursor-pointer items-center justify-center self-end rounded-lg border border-white/50 bg-transparent px-4 text-[15px] leading-5 font-semibold text-white [font-family:inherit] hover:bg-white/15 focus-visible:outline-white!"
      >
        <span role="status">{copied ? "Copied" : "Copy"}</span>
      </button>
    </div>
  );
}
