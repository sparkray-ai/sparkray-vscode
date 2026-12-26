import assert from "node:assert/strict";
import { createServer, Server } from "node:http";
import { after, before, describe, it } from "node:test";
import { formatUsdQuote, listModels, normalizeApiBaseUrl, quoteTask } from "../src/apiClient";
import { mergeSparkRayMcpConfig, normalizeMcpUrl } from "../src/mcpConfig";

describe("mcpConfig helper", () => {
  it("creates a fresh .vscode/mcp.json with OAuth 2.1 Hosted MCP", () => {
    const out = mergeSparkRayMcpConfig(undefined, { authMode: "oauth" });
    const parsed = JSON.parse(out);
    assert.deepEqual(parsed, {
      servers: {
        sparkray: {
          type: "http",
          url: "https://mcp.sparkray.ai/mcp",
        },
      },
    });
  });

  it("preserves existing MCP servers and adds masked api-key input when selected", () => {
    const existing = JSON.stringify({
      servers: {
        github: { type: "http", url: "https://api.githubcopilot.com/mcp/" },
      },
    });
    const out = mergeSparkRayMcpConfig(existing, { authMode: "api-key" });
    const parsed = JSON.parse(out);
    assert.equal(parsed.servers.github.url, "https://api.githubcopilot.com/mcp/");
    assert.equal(parsed.servers.sparkray.headers.Authorization, "Bearer ${input:sparkray_api_key}");
    assert.equal(parsed.inputs.length, 1);
    assert.equal(parsed.inputs[0].id, "sparkray_api_key");
    assert.equal(parsed.inputs[0].password, true);

    // Re-running is idempotent and does not duplicate the input entry.
    const second = JSON.parse(mergeSparkRayMcpConfig(out, { authMode: "api-key" }));
    assert.equal(second.inputs.length, 1);
  });

  it("rejects non-HTTPS remote MCP URLs and invalid existing JSON", () => {
    assert.throws(() => normalizeMcpUrl("http://mcp.sparkray.ai/mcp"), /must use HTTPS/);
    assert.throws(() => mergeSparkRayMcpConfig("{broken"), /not valid JSON/);
  });
});

describe("SparkRay API client", () => {
  let server: Server;
  let baseUrl: string;

  before(async () => {
    server = createServer(async (req, res) => {
      if (req.headers.authorization !== "Bearer sk-sr-valid") {
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: { message: "invalid api key" } }));
        return;
      }
      if (req.method === "GET" && req.url === "/v1/models") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            object: "list",
            data: [
              { id: "flux/schnell", object: "model", modality: "image", owned_by: "bfl" },
              { id: "kling/2.5", object: "model", modality: "video", owned_by: "kling" },
            ],
          }),
        );
        return;
      }
      if (req.method === "POST" && req.url === "/api/v1/jobs/quote") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            code: 200,
            data: {
              model: "flux/schnell",
              amountUsd: "0.0300",
              maxAmountUsd: "0.0450",
              currency: "USD",
              unit: "image",
            },
          }),
        );
        return;
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    if (!addr || typeof addr === "string") throw new Error("unexpected addr");
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("lists models and fetches formatted free USD quotes", async () => {
    const models = await listModels({ apiKey: "sk-sr-valid", baseUrl });
    assert.equal(models.length, 2);
    assert.equal(models[0].id, "flux/schnell");

    const quote = await quoteTask({ apiKey: "sk-sr-valid", baseUrl }, "flux/schnell", { prompt: "test" });
    assert.equal(formatUsdQuote(quote), "$0.0300 USD (worst case: $0.0450 USD) per image");
  });

  it("surfaces 401 errors, rejects remote HTTP URLs, and fails closed on empty quotes", async () => {
    await assert.rejects(() => listModels({ apiKey: "sk-sr-wrong", baseUrl }), /invalid api key/);
    assert.throws(() => normalizeApiBaseUrl("http://api.sparkray.ai"), /must use HTTPS/);
    assert.throws(() => formatUsdQuote({ amountUsd: "0" }), /usable positive USD/);
  });
});
