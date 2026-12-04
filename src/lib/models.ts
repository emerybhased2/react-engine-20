/** Shared (client + server) model metadata. Model ids are "<provider>:<provider model id>". */

export type Provider = "google" | "github" | "groq" | "openrouter" | "openai" | "anthropic" | "gateway";

const PROVIDERS: Provider[] = ["google", "github", "groq", "openrouter", "openai", "anthropic", "gateway"];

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
  github: "GitHub Models · OpenAI (free)",
  openai: "OpenAI (your key)",
  anthropic: "Anthropic Claude (your key)",
  gateway: "Vercel AI Gateway",
};

/** Ids saved before provider prefixes existed (e.g. "anthropic/claude-sonnet-5.5") are gateway models. */
export function splitModelId(id: string): { provider: Provider; model: string } {
  const i = id.indexOf(":");
  const prefix = i > 0 ? id.slice(0, i) : "";
  if ((PROVIDERS as string[]).includes(prefix)) {
    return { provider: prefix as Provider, model: id.slice(i + 1) };
  }
  return { provider: "gateway", model: id };
}
