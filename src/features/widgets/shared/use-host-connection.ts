import type { App } from "@modelcontextprotocol/ext-apps";
import { useEffect, useEffectEvent, useState } from "react";

import type { ReceivedResult } from "./host-bridge.js";

import { connectHost } from "./host-bridge.js";

export interface Host {
  readonly app: App;
  readonly dark: boolean;
  /**
   * True on a touch device. The value comes from the host's `deviceCapabilities.touch`, or from the
   * `pointer: coarse` media query if the host leaves that field out.
   */
  readonly touch: boolean;
}

/**
 * Connects the widget to its host once, after the first render, and passes each tool result to
 * `onResult`. Returns the host's settings, and renders the widget again when the host changes them.
 *
 * `onResult` always reads the state from the latest render. In a click handler, code that runs after a
 * server call reads the state from the render that created the handler.
 */
export function useHostConnection(app: App, onResult: (result: ReceivedResult) => void): Host {
  const [dark, setDark] = useState(false);
  const [touch, setTouch] = useState(false);
  const receive = useEffectEvent(onResult);

  useEffect(() => {
    connectHost(app, {
      onResult: (result) => receive(result),
      onContext: (ctx) => {
        if (ctx?.theme) setDark(ctx.theme === "dark");
        setTouch(ctx?.deviceCapabilities?.touch ?? matchMedia("(pointer: coarse)").matches);
      },
    });
  }, [app]);

  return { app, dark, touch };
}
