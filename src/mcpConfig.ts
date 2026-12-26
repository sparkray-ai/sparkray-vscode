export const DEFAULT_MCP_URL = "https://mcp.sparkray.ai/mcp";

export type McpAuthMode = "oauth" | "api-key";

export interface MergeMcpConfigOptions {
  mcpUrl?: string;
  authMode?: McpAuthMode;
}

interface McpInputDefinition {
  id: string;
  type: string;
  description: string;
  password?: boolean;
}

interface McpConfigDocument {
  inputs?: McpInputDefinition[];
  servers?: Record<string, Record<string, unknown>>;
  [key: string]: unknown;
}

/**
 * Validate the Hosted MCP endpoint URL (HTTPS required, HTTP allowed only for loopback/internal).
 */
export function normalizeMcpUrl(rawUrl: string): string {
  const value = (rawUrl || DEFAULT_MCP_URL).trim();
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`Invalid SparkRay MCP URL: "${value}"`);
  }
  const host = parsed.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  const loopback = host === "localhost" || host === "::1" || host.startsWith("127.") || host.endsWith(".internal");
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && loopback)) {
    throw new Error("SparkRay MCP URL must use HTTPS.");
  }
  return parsed.toString();
}

/**
 * Merge SparkRay Hosted MCP server configuration into an existing `.vscode/mcp.json` text
 * while preserving all other MCP servers and inputs.
 */
export function mergeSparkRayMcpConfig(
  existingText: string | undefined,
  options: MergeMcpConfigOptions = {},
): string {
  const mcpUrl = normalizeMcpUrl(options.mcpUrl || DEFAULT_MCP_URL);
  const authMode = options.authMode || "oauth";

  let doc: McpConfigDocument = {};
  if (existingText && existingText.trim().length > 0) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(existingText);
    } catch (error) {
      throw new Error(
        `Existing .vscode/mcp.json is not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("Existing .vscode/mcp.json must contain a JSON object.");
    }
    doc = { ...(parsed as McpConfigDocument) };
  }

  const servers: Record<string, Record<string, unknown>> =
    doc.servers && typeof doc.servers === "object" && !Array.isArray(doc.servers)
      ? { ...doc.servers }
      : {};

  if (authMode === "api-key") {
    const existingInputs = Array.isArray(doc.inputs) ? [...doc.inputs] : [];
    const hasKeyInput = existingInputs.some(
      (item) => item && typeof item === "object" && item.id === "sparkray_api_key",
    );
    if (!hasKeyInput) {
      existingInputs.push({
        id: "sparkray_api_key",
        type: "promptString",
        description: "SparkRay API key (sk-sr-...)",
        password: true,
      });
    }
    doc.inputs = existingInputs;
    servers.sparkray = {
      type: "http",
      url: mcpUrl,
      headers: {
        Authorization: "Bearer ${input:sparkray_api_key}",
      },
    };
  } else {
    servers.sparkray = {
      type: "http",
      url: mcpUrl,
    };
  }

  doc.servers = servers;
  return `${JSON.stringify(doc, null, 2)}\n`;
}
