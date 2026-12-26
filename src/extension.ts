import * as vscode from "vscode";
import { DEFAULT_API_BASE_URL, formatUsdQuote, listModels, quoteTask } from "./apiClient";
import { DEFAULT_MCP_URL, McpAuthMode, mergeSparkRayMcpConfig } from "./mcpConfig";

const API_KEY_SECRET_STORAGE_KEY = "sparkray.apiKey";

async function configureHostedMcp(): Promise<void> {
  const folders = vscode.workspace.workspaceFolders;
  if (!folders || folders.length === 0) {
    void vscode.window.showErrorMessage(
      "Open a folder or workspace first so SparkRay can write .vscode/mcp.json.",
    );
    return;
  }

  const targetFolder =
    folders.length === 1
      ? folders[0]
      : await vscode.window.showWorkspaceFolderPick({
          placeHolder: "Select workspace folder for .vscode/mcp.json",
        });
  if (!targetFolder) return;

  const authPick = await vscode.window.showQuickPick(
    [
      {
        label: "OAuth 2.1 (Recommended)",
        description: "Sign in via browser with automatic OAuth discovery — no static key stored",
        mode: "oauth" as McpAuthMode,
      },
      {
        label: "API Key Header (${input:sparkray_api_key})",
        description: "Prompt securely for your sk-sr-... API key when starting MCP",
        mode: "api-key" as McpAuthMode,
      },
    ],
    {
      title: "SparkRay Hosted MCP Authentication",
      placeHolder: "Choose how VS Code should authenticate to https://mcp.sparkray.ai/mcp",
    },
  );
  if (!authPick) return;

  const cfg = vscode.workspace.getConfiguration("sparkray");
  const mcpUrl = cfg.get<string>("mcpUrl", DEFAULT_MCP_URL);
  const vscodeDir = vscode.Uri.joinPath(targetFolder.uri, ".vscode");
  const mcpFile = vscode.Uri.joinPath(vscodeDir, "mcp.json");

  let existingText: string | undefined;
  try {
    const raw = await vscode.workspace.fs.readFile(mcpFile);
    existingText = Buffer.from(raw).toString("utf8");
  } catch {
    existingText = undefined;
  }

  try {
    const merged = mergeSparkRayMcpConfig(existingText, { mcpUrl, authMode: authPick.mode });
    await vscode.workspace.fs.createDirectory(vscodeDir);
    await vscode.workspace.fs.writeFile(mcpFile, Buffer.from(merged, "utf8"));
    const doc = await vscode.workspace.openTextDocument(mcpFile);
    await vscode.window.showTextDocument(doc);
    void vscode.window.showInformationMessage(
      `Configured SparkRay Hosted MCP (${mcpUrl}) in .vscode/mcp.json.`,
    );
  } catch (error) {
    void vscode.window.showErrorMessage(
      error instanceof Error ? error.message : String(error),
    );
  }
}

async function resolveApiKey(secrets: vscode.SecretStorage): Promise<string | undefined> {
  const existing = await secrets.get(API_KEY_SECRET_STORAGE_KEY);
  if (existing && existing.trim()) {
    return existing.trim();
  }
  const entered = await vscode.window.showInputBox({
    title: "SparkRay API Key",
    prompt: "Enter your SparkRay API key (sk-sr-...) — stored securely in VS Code SecretStorage",
    password: true,
    ignoreFocusOut: true,
    validateInput: (val) => (val.trim().length === 0 ? "API key cannot be empty" : undefined),
  });
  if (!entered) return undefined;
  await secrets.store(API_KEY_SECRET_STORAGE_KEY, entered.trim());
  return entered.trim();
}

async function browseModelsAndQuote(context: vscode.ExtensionContext): Promise<void> {
  const apiKey = await resolveApiKey(context.secrets);
  if (!apiKey) return;

  const cfg = vscode.workspace.getConfiguration("sparkray");
  const baseUrl = cfg.get<string>("apiBaseUrl", DEFAULT_API_BASE_URL);

  try {
    const models = await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: "Loading live SparkRay model catalog...",
        cancellable: false,
      },
      () => listModels({ apiKey, baseUrl }),
    );

    if (models.length === 0) {
      void vscode.window.showWarningMessage("No callable models returned for this SparkRay API key.");
      return;
    }

    const picked = await vscode.window.showQuickPick(
      models.map((m) => ({
        label: m.id,
        description: [m.modality, m.owned_by].filter(Boolean).join(" · "),
        detail: m.tasks && m.tasks.length > 0 ? `Tasks: ${m.tasks.join(", ")}` : undefined,
        model: m,
      })),
      {
        title: `SparkRay Models (${models.length})`,
        placeHolder: "Select a model to copy its ID or request a free USD quote",
        matchOnDescription: true,
        matchOnDetail: true,
      },
    );
    if (!picked) return;

    const action = await vscode.window.showQuickPick(
      [
        {
          label: "Estimate USD Price (Free Quote)",
          description: "Calls POST /api/v1/jobs/quote — reserves nothing and charges nothing",
          id: "quote",
        },
        {
          label: "Copy Model ID",
          description: picked.model.id,
          id: "copy",
        },
        {
          label: "Open SparkRay Docs",
          description: "https://sparkray.ai/docs/models",
          id: "docs",
        },
      ],
      { title: picked.model.id },
    );
    if (!action) return;

    if (action.id === "copy") {
      await vscode.env.clipboard.writeText(picked.model.id);
      void vscode.window.showInformationMessage(`Copied model ID: ${picked.model.id}`);
      return;
    }
    if (action.id === "docs") {
      await vscode.env.openExternal(vscode.Uri.parse("https://sparkray.ai/docs/models"));
      return;
    }

    const prompt = await vscode.window.showInputBox({
      title: `Free USD Quote — ${picked.model.id}`,
      prompt: "Optional sample prompt for the quote request (leave blank for default model quote)",
      placeHolder: "Minimalist studio photograph of matte graphite hardware",
    });
    if (prompt === undefined) return;

    const input: Record<string, unknown> = prompt.trim() ? { prompt: prompt.trim() } : {};
    const quote = await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: `Requesting free USD quote for ${picked.model.id}...`,
        cancellable: false,
      },
      () => quoteTask({ apiKey, baseUrl }, picked.model.id, input),
    );
    const formatted = formatUsdQuote(quote);
    void vscode.window.showInformationMessage(
      `${picked.model.id}: ${formatted} (free estimate — no task created).`,
    );
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    const retry = await vscode.window.showErrorMessage(msg, "Replace API Key");
    if (retry === "Replace API Key") {
      await context.secrets.delete(API_KEY_SECRET_STORAGE_KEY);
    }
  }
}

export function activate(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    vscode.commands.registerCommand("sparkray.configureMcp", configureHostedMcp),
    vscode.commands.registerCommand("sparkray.browseModelsAndQuote", () =>
      browseModelsAndQuote(context),
    ),
  );
}

export function deactivate(): void {}
