/** Shared (client + server) model metadata. Model ids are "<provider>:<provider model id>". */

export type Provider = "google" | "groq" | "openrouter" | "gateway";

export type ModelOption = {
  id: string;
  label: string;
  provider: Provider;
  /** Free to use with the provider's free tier (no credit card). */
  free: boolean;
  /** Can read images, so the browser tool may return screenshots. */
  vision: boolean;
};

export const PROVIDER_LABELS: Record<Provider, string> = {
  google: "Google Gemini (free)",
  groq: "Groq (free)",
  openrouter: "OpenRouter (free)",
  gateway: "Vercel AI Gateway",
};

/** Ids saved before provider prefixes existed (e.g. "anthropic/claude-sonnet-5.5") are gateway models. */
export function splitModelId(id: string): { provider: Provider; model: string } {
  const i = id.indexOf(":");
  const prefix = i > 0 ? id.slice(0, i) : "";
  if (prefix === "google" || prefix === "groq" || prefix === "openrouter" || prefix === "gateway") {
    return { provider: prefix, model: id.slice(i + 1) };
  }
  return { provider: "gateway", model: id };
}
