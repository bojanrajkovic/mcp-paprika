# Product

mcp-paprika connects an AI assistant to someone's Paprika recipe library. This document says who it's for and how it should feel. [`DESIGN.md`](DESIGN.md) says how it looks.

## Users

- **A home cook, who talks to the assistant.** They aren't technical, and they're often on a phone in the middle of something, such as shopping or cooking. They see only the widgets and what the assistant says.
- **The assistant, which calls the tools.** It chooses a tool mostly by its name. The product works well when the assistant chooses the right tool the first time.
- **The person who runs the server.** They see the consent page when they connect a client. They need to know whether they started the connection and which address will receive access.

## Product Purpose

We think that asking an assistant is easier than using another recipe app. Most of the work therefore goes into tools that the assistant can use reliably. [ADR-0006](docs/adr/0006-tool-names.md) explains how we name them.

There are two places with a visual design:

- **Widgets,** which people use when a tap is easier than a sentence. For example, they can check off groceries. Widgets are optional, so every tool also works in a client that can't show them.
- **The consent page,** which appears when someone connects a client over HTTP.

The product succeeds if people rarely have to type what a tap could do, and if they feel sure about their choice on the consent page.

## Brand Personality

**Warm, homey, and editorial,** like a well-run kitchen. NYT Cooking is the reference: friendly, but restrained.

The identity is a paprika-red tile with a bold P. It's the connector's icon, the favicon, and part of most widget headers. The consent page uses the same red. The name refers to the app that we connect to, and we don't claim its brand.

## Anti-references

- **Generic AI dashboards:** gradient text, glass effects, large statistics, and grids of identical cards
- **Admin consoles:** heavy borders, gray on gray, and a table where a list would do
- **Cute recipe blogs:** bubbly shapes, illustrations everywhere, emoji, and playful fonts
- **Alarming security pages:** red banners and urgent warnings

## Product Principles

1. **Help people finish.** Design for what they're doing at the time, such as checking off groceries in a store.
2. **Design for the assistant first.** Widgets add to the conversation and are never required.
3. **Use what people already know.** For example, swiping a row works as it does in a mail app.
4. **Be honest on the consent page.** Show the address that will receive access, because a hostile client can't fake it.
5. **Ask before a delete that affects many items or is hard to undo.** Don't ask about everything, or people stop reading.

## Accessibility & Inclusion

- Text meets WCAG AA contrast in the light and dark themes.
- Animations are off for people who turn on reduced motion.
- Touch targets are large, and a swipe is never the only way to do something.
- Wording is plain and calm, especially on the consent page.
