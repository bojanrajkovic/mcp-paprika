import type { App } from "@modelcontextprotocol/ext-apps";
import { useEffect, useEffectEvent, useState } from "react";

import type { ReceivedResult } from "./host-bridge.js";

import { connectHost } from "./host-bridge.js";

export interface Host {
  readonly app: App;
  readonly dark: boolean;
}

/**
 * Connects the widget to its host once, after the first render, and passes each tool result to
 * `onResult`. Returns the host's settings, which update when the user changes the host's theme.
 */
export function useHostConnection(app: App, onResult: (result: ReceivedResult) => void): Host {
  const [dark, setDark] = useState(false);
  const receive = useEffectEvent(onResult);

  useEffect(() => {
    connectHost(app, {
      onResult: (result) => receive(result),
      onContext: (ctx) => {
        if (ctx?.theme) setDark(ctx.theme === "dark");
      },
    });
  }, [app]);

  return { app, dark };
}
