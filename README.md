# SparkRay for VS Code, Cursor & Windsurf

Official extension for [SparkRay](https://sparkray.ai) — configure SparkRay Hosted MCP (`https://mcp.sparkray.ai/mcp`) in one click and browse the live multimodal model catalog with free USD quotes directly inside your editor.

## Features

- **Configure Hosted MCP (`SparkRay: Configure Hosted MCP (.vscode/mcp.json)`)**: writes or merges the `sparkray` Streamable HTTP MCP server entry into `.vscode/mcp.json` while preserving your existing MCP servers. Supports both **OAuth 2.1 auto-discovery** (no static key stored) and **masked API key input** (`${input:sparkray_api_key}`).
- **Live Model Catalog & Free USD Quotes (`SparkRay: Browse Models & Estimate USD Cost`)**: fetches callable models from `GET /v1/models`, lets you search by modality/provider, copy model IDs, or call `POST /api/v1/jobs/quote` (free, read-only) to check exact USD pricing before running any paid generation.
- **Secure key storage**: stores your `sk-sr-...` API key exclusively in VS Code `SecretStorage` — never written in plaintext to settings or logs.

## Commands

| Command | Description |
| --- | --- |
| `SparkRay: Configure Hosted MCP (.vscode/mcp.json)` | Add or update SparkRay Hosted MCP in the active workspace's `.vscode/mcp.json`. |
| `SparkRay: Browse Models & Estimate USD Cost` | Search live SparkRay models and inspect free USD price quotes. |

## Settings

| Setting | Default | Description |
| --- | --- | --- |
| `sparkray.apiBaseUrl` | `https://api.sparkray.ai` | SparkRay public API origin (HTTPS required). |
| `sparkray.mcpUrl` | `https://mcp.sparkray.ai/mcp` | Hosted Streamable HTTP MCP endpoint URL. |

## Documentation & Links

- Website: [https://sparkray.ai](https://sparkray.ai)
- API & MCP Docs: [https://sparkray.ai/docs](https://sparkray.ai/docs)
- Hosted MCP Server: [sparkray-ai/sparkray-mcp](https://github.com/sparkray-ai/sparkray-mcp)
- License: [MIT](./LICENSE)
