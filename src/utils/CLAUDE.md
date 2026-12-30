# Utilities

This directory holds configuration, logging, dates, file paths, and retries. [`docs/configuration.md`](../../docs/configuration.md) lists the settings.

## Sharp edges

- **Under stdio, logs go to stderr or a file, never to stdout.** The server sends its MCP messages over stdout.
- **Create the logger once, in `buildInfraBase`.** Give each component a child logger, and use `SILENT_LOG` where a logger is optional.
- **In tests that check redaction, import `REDACT_PATHS`** instead of copying the list.
- **Convert a meal's date with `parseCalendarDayWire`.** It keeps the day that the user typed. Converting to UTC first would move an evening in the US to the next day.
- **Compare a meal's date with `localNow()`, not `DateTime.utc()`.** Paprika's dates have no time zone.
- **The functions in `xdg.ts` read the environment on every call,** and they use the `XDG_*` variables on macOS too, so tests can redirect them.
- **Each client builds its own retry and circuit-breaker policy,** so a failing service doesn't block calls to another one.
