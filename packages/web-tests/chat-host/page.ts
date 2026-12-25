// The page of the host of ../chat-host.ts. `AppBridge` of the official package speaks with the view: this file has
// only what the chat does with each request.
import { AppBridge, PostMessageTransport } from "@modelcontextprotocol/ext-apps/app-bridge";

import type { ChatCalls, ChatPage } from "../chat-host.ts";

declare global {
  interface Window extends ChatCalls {
    /** Answers the message that the chat holds. */
    takeMessage: (() => void) | null | undefined;
    setTheme: (theme: "light" | "dark") => void;
  }
}

const chat: ChatPage = JSON.parse(document.querySelector("#chat")?.textContent ?? "");

const context = {
  theme: "dark" as const,
  displayMode: "inline" as const,
  styles: {
    variables: Object({
      "--color-background-primary": "rgb(31, 30, 29)",
      "--color-text-primary": "rgb(250, 249, 245)",
    }),
  },
};
const bridge = new AppBridge(
  null,
  { name: "test-host", version: "1.0.0" },
  { openLinks: {}, serverTools: {}, message: { text: {} }, updateModelContext: { text: {} } },
  { hostContext: context },
);

const frame = document.createElement("iframe");
frame.setAttribute("sandbox", "allow-scripts allow-same-origin");
frame.style.cssText = "border:0;width:480px;height:10px";
document.body.append(frame);
const view = frame.contentWindow;
if (view == null) throw new Error("the frame of the view has no window");

bridge.onsandboxready = () => {
  void bridge.sendSandboxResourceReady({ html: chat.html });
};
bridge.oninitialized = () => {
  void bridge.sendToolInput({ arguments: chat.input });
  void bridge.sendToolResult(Object(chat.result));
};
bridge.onsizechange = ({ height }) => {
  if (height != null) frame.style.height = `${String(height)}px`;
};
bridge.oncalltool = async ({ name, arguments: args }) => Object(await window.hostToolCall({ name, arguments: args }));
bridge.onopenlink = async ({ url }) => {
  await window.hostOpenLink(url);
  return {};
};
// The one handler of the request `ui/message`, not a listener of an event.
// oxlint-disable-next-line unicorn/prefer-add-event-listener
bridge.onmessage = async (message) => {
  await window.hostMessage(message);
  if (chat.holdsMessages) {
    const { promise, resolve } = Promise.withResolvers<void>();
    window.takeMessage = resolve;
    await promise;
  }
  return {};
};
bridge.onupdatemodelcontext = async (update) => {
  await window.hostModelContext(update);
  return {};
};
window.setTheme = (theme) => {
  bridge.setHostContext({ ...context, theme });
};

await bridge.connect(new PostMessageTransport(view, view));
frame.src = chat.sandbox;
