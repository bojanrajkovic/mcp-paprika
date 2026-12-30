import type { App } from "@modelcontextprotocol/ext-apps";

import { showError, showInfo } from "./show-toast.js";

/**
 * Sends `prompt` to the chat as a user message. Shows `confirmation` if that works, or an error if
 * it fails. Returns whether the host sent the message.
 */
export async function askAssistant(app: App, prompt: string, confirmation: string): Promise<boolean> {
  const sent = await app.sendMessage({ role: "user", content: [{ type: "text", text: prompt }] }).then(
    (result) => result.isError !== true,
    () => false,
  );
  if (sent) showInfo(confirmation);
  else showError("Couldn’t send your request to the assistant. Ask in the chat instead.");
  return sent;
}
