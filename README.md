# mcp-paprika

mcp-paprika connects an AI assistant to your [Paprika](https://www.paprikaapp.com/) recipe library. It's a server for the [Model Context Protocol](https://modelcontextprotocol.io/) (MCP), so it works with Claude, ChatGPT, Cursor, and other MCP clients.

You can ask your assistant to:

- Find, create, edit, and organize recipes
- Plan meals and menus, and look up what you've cooked
- Keep your grocery lists and your pantry up to date
- Guide you through a recipe while you cook

Some clients also show interactive views in the chat, such as a grocery list that you can check off. If you set up an AI provider, you can also search for recipes by description and generate recipe photos.

## Get started

To use the server with a client on your computer, install [Node.js](https://nodejs.org/) 26.13.1 or later. Then add this to your client's MCP configuration:

```json
{
  "mcpServers": {
    "paprika": {
      "command": "npx",
      "args": ["-y", "@bojanrajkovic/mcp-paprika"],
      "env": {
        "PAPRIKA_EMAIL": "you@example.com",
        "PAPRIKA_PASSWORD": "your-password"
      }
    }
  }
}
```

To use it from claude.ai or your phone, [run it over HTTP](https://github.com/bojanrajkovic/mcp-paprika/blob/main/docs/deployment.md). You can run it from a container image. People log in through a provider such as Google.

## Documentation

- [Configuration](https://github.com/bojanrajkovic/mcp-paprika/blob/main/docs/configuration.md): the settings, including the ones for AI features
- [Running over HTTP](https://github.com/bojanrajkovic/mcp-paprika/blob/main/docs/deployment.md): Docker, proxies, and Kubernetes
- [Tools](https://github.com/bojanrajkovic/mcp-paprika/blob/main/docs/tools/README.md): what the assistant can do
- [Telemetry](https://github.com/bojanrajkovic/mcp-paprika/blob/main/docs/telemetry.md): traces and metrics
- [Architecture](https://github.com/bojanrajkovic/mcp-paprika/blob/main/docs/architecture.md): how the server works
- [Contributing](https://github.com/bojanrajkovic/mcp-paprika/blob/main/CONTRIBUTING.md): how to build and test it

mcp-paprika is an independent project. It isn't made or supported by the makers of Paprika.

## License

[MIT](https://github.com/bojanrajkovic/mcp-paprika/blob/main/LICENSE)
