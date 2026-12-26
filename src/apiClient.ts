export const DEFAULT_API_BASE_URL = "https://api.sparkray.ai";

export interface SparkRayModel {
  id: string;
  object?: string;
  owned_by?: string;
  modality?: string;
  tasks?: string[];
}

export interface SparkRayQuote {
  model?: string;
  amountUsd?: string;
  amount?: string;
  maxAmountUsd?: string;
  currency?: string;
  unit?: string;
}

export interface ClientOptions {
  apiKey: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
}

export function normalizeApiBaseUrl(rawUrl?: string): string {
  const value = (rawUrl || DEFAULT_API_BASE_URL).trim();
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`Invalid SparkRay API URL: "${value}"`);
  }
  const host = parsed.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  const loopback = host === "localhost" || host === "::1" || host.startsWith("127.") || host.endsWith(".internal");
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && loopback)) {
    throw new Error("SparkRay API base URL must use HTTPS.");
  }
  if (parsed.username || parsed.password) {
    throw new Error("SparkRay API base URL must not contain credentials.");
  }
  return parsed
    .toString()
    .replace(/\/+$/, "")
    .replace(/\/(?:api\/)?v1$/, "");
}

function extractApiError(parsed: unknown, status: number): string {
  if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
    const rec = parsed as Record<string, unknown>;
    const err = rec.error as Record<string, unknown> | undefined;
    if (err && typeof err.message === "string") return err.message;
    if (typeof rec.msg === "string" && rec.msg.trim()) return rec.msg;
  }
  return `SparkRay API request failed (HTTP ${status})`;
}

/** List callable models via GET /v1/models (free, read-only). */
export async function listModels(options: ClientOptions): Promise<SparkRayModel[]> {
  const apiKey = options.apiKey.trim();
  if (!apiKey) throw new Error("SparkRay API key is required.");
  const origin = normalizeApiBaseUrl(options.baseUrl);
  const fetchImpl = options.fetchImpl || fetch;

  const response = await fetchImpl(`${origin}/v1/models`, {
    method: "GET",
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${apiKey}`,
      "User-Agent": "sparkray-vscode/0.1.0",
    },
  });
  const text = await response.text();
  let parsed: unknown;
  try {
    parsed = text ? JSON.parse(text) : undefined;
  } catch {
    parsed = undefined;
  }
  if (!response.ok) {
    throw new Error(extractApiError(parsed, response.status));
  }
  const data = (parsed as { data?: unknown })?.data;
  if (!Array.isArray(data)) {
    throw new Error("SparkRay /v1/models returned an unexpected response shape.");
  }
  return data.filter((row): row is SparkRayModel => Boolean(row && typeof (row as SparkRayModel).id === "string"));
}

/** Fetch a free, read-only USD price quote via POST /api/v1/jobs/quote. */
export async function quoteTask(
  options: ClientOptions,
  model: string,
  input: Record<string, unknown>,
): Promise<SparkRayQuote> {
  const apiKey = options.apiKey.trim();
  if (!apiKey) throw new Error("SparkRay API key is required.");
  const origin = normalizeApiBaseUrl(options.baseUrl);
  const fetchImpl = options.fetchImpl || fetch;

  const response = await fetchImpl(`${origin}/api/v1/jobs/quote`, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
      "User-Agent": "sparkray-vscode/0.1.0",
    },
    body: JSON.stringify({ model, input }),
  });
  const text = await response.text();
  let parsed: unknown;
  try {
    parsed = text ? JSON.parse(text) : undefined;
  } catch {
    parsed = undefined;
  }
  const rec = parsed as { code?: unknown; data?: unknown } | undefined;
  if (!response.ok || (rec && rec.code !== 200)) {
    throw new Error(extractApiError(parsed, response.status));
  }
  if (!rec || !rec.data || typeof rec.data !== "object" || Array.isArray(rec.data)) {
    throw new Error("SparkRay quote endpoint omitted the expected data payload.");
  }
  return rec.data as SparkRayQuote;
}

/** Format a verified USD quote string for display; throws if no usable USD amount is present. */
export function formatUsdQuote(quote: SparkRayQuote): string {
  const amount = quote.amountUsd && quote.amountUsd.trim() ? quote.amountUsd.trim() : quote.amount?.trim();
  if (!amount || !/^\d+(?:\.\d{1,9})?$/.test(amount) || Number(amount) <= 0) {
    throw new Error("Quote did not return a usable positive USD amount.");
  }
  const max = quote.maxAmountUsd && /^\d+(?:\.\d{1,9})?$/.test(quote.maxAmountUsd) ? quote.maxAmountUsd : undefined;
  const unit = quote.unit ? ` per ${quote.unit}` : "";
  if (max && max !== amount) {
    return `$${amount} USD (worst case: $${max} USD)${unit}`;
  }
  return `$${amount} USD${unit}`;
}
