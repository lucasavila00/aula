// Who did something, as a picture: the letter of a person in a circle, or the robot of the agent of a person in a square. The
// name is beside it, so a screen reader does not read it. An organization has its letters in a square.
import { RobotIcon } from "@phosphor-icons/react";

import { AvatarView } from "./kumo/artifacts/artifacts-commits.tsx";

export function Face({
  email,
  agent,
  size,
}: {
  readonly email: string;
  /** The agent of the person did it. */
  readonly agent: boolean;
  /** In pixels. */
  readonly size: number;
}) {
  if (!agent) {
    const person = { name: email, email };
    return <AvatarView person={person} author={{ name: email, agent }} size={size} className="rounded-full" />;
  }
  return (
    <span
      aria-hidden="true"
      className="inline-flex flex-none items-center justify-center rounded-md bg-kumo-tint text-kumo-default ring-1 ring-kumo-line"
      style={{ width: size, height: size }}
    >
      <RobotIcon size={Math.round(size * 0.62)} />
    </span>
  );
}

/** The picture of an organization: its letters, in a colour that its address decides. */
export function OrgFace({ name, address }: { readonly name: string; readonly address: string }) {
  const org = { name, email: address };
  return <AvatarView person={org} author={{ name, agent: false }} size={44} className="rounded-lg" />;
}
