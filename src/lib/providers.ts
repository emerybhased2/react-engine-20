import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { createGroq } from "@ai-sdk/groq";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { gateway, type LanguageModel } from "ai";
import { splitModelId, type ModelOption } from "./models";

/*
 * Free providers are enabled by setting their API key:
 *   GOOGLE_GENERATIVE_AI_API_KEY  https://aistudio.google.com/apikey
 *   GROQ_API_KEY                  https://console.groq.com/keys
 *   OPENROUTER_API_KEY            https://openrouter.ai/settings/keys
 *   GITHUB_MODELS_TOKEN           https://github.com/settings/personal-access-tokens  (free, rate-limited OpenAI models)
 * Paid, billed to your own provider account (no Vercel AI Gateway card needed):
 *   OPENAI_API_KEY                https://platform.openai.com/api-keys
 *   ANTHROPIC_API_KEY             https://console.anthropic.com/settings/keys
 * Vercel AI Gateway models are always listed (they need AI Gateway credit).
 */
const keys = () => ({
  google: process.env.GOOGLE_GENERATIVE_AI_API_KEY || process.env.GOOGLE_AI_API_KEY || process.env.GEMINI_API_KEY,
  groq: process.env.GROQ_API_KEY,
  openrouter: process.env.OPENROUTER_API_KEY,
  github: process.env.GITHUB_MODELS_TOKEN,
  openai: process.env.OPENAI_API_KEY,
  anthropic: process.env.ANTHROPIC_API_KEY,
});

const ANTHROPIC_MODELS: ModelOption[] = [
  { id: "anthropic:claude-sonnet-5-5", label: "Claude Sonnet 5.5", provider: "anthropic", free: false, vision: true },
  { id: "anthropic:claude-opus-5-5", label: "Claude Opus 5.5", provider: "anthropic", free: false, vision: true },
  { id: "anthropic:claude-haiku-5-5", label: "Claude Haiku 5.5", provider: "anthropic", free: false, vision: true },
];

const GOOGLE_MODELS: ModelOption[] = [
  { id: "google:gemini-3.8-flash", label: "Gemini 3.8 Flash", provider: "google", free: true, vision: true },
  { id: "google:gemini-3.6-flash", label: "Gemini 3.6 Flash", provider: "google", free: true, vision: true },
  { id: "google:gemini-3.5-flash-lite", label: "Gemini 3.5 Flash-Lite", provider: "google", free: true, vision: true },
];

const GATEWAY_MODELS: ModelOption[] = [
  { id: "gateway:anthropic/claude-sonnet-5.5", label: "Claude Sonnet 5.5", provider: "gateway", free: false, vision: true },
  { id: "gateway:anthropic/claude-opus-5.5", label: "Claude Opus 5.5", provider: "gateway", free: false, vision: true },
  { id: "gateway:anthropic/claude-haiku-5.5", label: "Claude Haiku 5.5", provider: "gateway", free: false, vision: true },
];

/** Groq models able to run a tool-calling agent. Matched against Groq's live model list. */
const GROQ_AGENT_MODELS = [/^openai\/gpt-oss-120b$/, /^qwen\//, /^moonshotai\/kimi/, /^meta-llama\/llama-4-maverick/];
const GROQ_FALLBACK: ModelOption[] = [
  { id: "groq:openai/gpt-oss-120b", label: "GPT-OSS 120B", provider: "groq", free: true, vision: false },
];

type Cached = { at: number; models: ModelOption[] };
const cache = new Map<string, Cached>();
const TTL = 10 * 60_000;

async function cached(key: string, load: () => Promise<ModelOption[]>, fallback: ModelOption[]) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.models;
  try {
    const models = await load();
    const result = models.length ? models : fallback;
    cache.set(key, { at: Date.now(), models: result });
    return result;
  } catch (e) {
    console.warn(`Could not list ${key} models:`, e);
    return fallback;
  }
}

async function groqModels(apiKey: string): Promise<ModelOption[]> {
  return cached(
    "groq",
    async () => {
      const res = await fetch("https://api.groq.com/openai/v1/models", {
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const { data } = (await res.json()) as { data: { id: string; active?: boolean }[] };
      return data
        .filter((m) => m.active !== false && GROQ_AGENT_MODELS.some((re) => re.test(m.id)))
        .sort((a, b) => GROQ_AGENT_MODELS.findIndex((re) => re.test(a.id)) - GROQ_AGENT_MODELS.findIndex((re) => re.test(b.id)))
        .map((m) => ({
          id: `groq:${m.id}`,
          label: m.id.split("/").pop() ?? m.id,
          provider: "groq" as const,
          free: true,
          vision: /llama-4/.test(m.id),
        }));
    },
    GROQ_FALLBACK,
  );
}

/** Free OpenRouter model families that are capable coding agents, best first. */
const OPENROUTER_PREFERRED = [
  /qwen.*coder/i,
  /kimi|moonshot/i,
  /deepseek/i,
  /glm-[45]/i,
  /gpt-oss-120b/i,
  /nemotron-3-ultra|nemotron.*super/i,
  /devstral|mistral-(large|medium)/i,
  /gemma-4-31b/i,
  /llama-4-maverick/i,
];

type OpenRouterModel = {
  id: string;
  name: string;
  pricing?: { prompt?: string; completion?: string };
  architecture?: { input_modalities?: string[] };
  context_length?: number;
};

/** OpenRouter's free catalog rotates, so read it live: free models that support tool calling. */
async function openRouterModels(): Promise<ModelOption[]> {
  return cached(
    "openrouter",
    async () => {
      const res = await fetch("https://openrouter.ai/api/v1/models?supported_parameters=tools", {
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const { data } = (await res.json()) as { data: OpenRouterModel[] };
      const free = data.filter(
        (m) => m.id.endsWith(":free") || (Number(m.pricing?.prompt) === 0 && Number(m.pricing?.completion) === 0),
      );
      // Prefer families known to handle agentic coding; small or unknown models make poor agents.
      const rank = (m: OpenRouterModel) => {
        const i = OPENROUTER_PREFERRED.findIndex((re) => re.test(m.id));
        return i === -1 ? OPENROUTER_PREFERRED.length : i;
      };
      const good = free.filter((m) => rank(m) < OPENROUTER_PREFERRED.length);
      const pool = (good.length ? good : free.filter((m) => (m.context_length ?? 0) >= 64_000)).sort(
        (a, b) => rank(a) - rank(b) || (b.context_length ?? 0) - (a.context_length ?? 0),
      );
      const auto: ModelOption = {
        id: "openrouter:openrouter/free",
        label: "Auto (best available free model)",
        provider: "openrouter",
        free: true,
        vision: false,
      };
      return [
        auto,
        ...pool.slice(0, 10).map((m) => ({
          id: `openrouter:${m.id}`,
          label: m.name.replace(/\s*\(free\)\s*$/i, ""),
          provider: "openrouter" as const,
          free: true,
          vision: Boolean(m.architecture?.input_modalities?.includes("image")),
        })),
      ];
    },
    [],
  );
}

/** OpenAI models able to drive a coding agent, best first. Matched against the account's live model list. */
const OPENAI_AGENT_MODELS = [/^gpt-5(\.\d+)?-codex$/, /^gpt-5(\.\d+)?$/, /^gpt-5(\.\d+)?-mini$/, /^gpt-4\.1$/, /^gpt-4\.1-mini$/, /^o4-mini$/];
const OPENAI_FALLBACK: ModelOption[] = [
  { id: "openai:gpt-5-mini", label: "GPT-5 mini", provider: "openai", free: false, vision: true },
];

async function openAIModels(apiKey: string): Promise<ModelOption[]> {
  return cached(
    "openai",
    async () => {
      const res = await fetch("https://api.openai.com/v1/models", {
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const { data } = (await res.json()) as { data: { id: string }[] };
      const rank = (id: string) => OPENAI_AGENT_MODELS.findIndex((re) => re.test(id));
      return data
        .filter((m) => rank(m.id) !== -1)
        // Newest version first within a family (gpt-5.2 before gpt-5.1).
        .sort((a, b) => rank(a.id) - rank(b.id) || b.id.localeCompare(a.id, undefined, { numeric: true }))
        .slice(0, 8)
        .map((m) => ({
          id: `openai:${m.id}`,
          label: m.id.replace(/^gpt/, "GPT").replace(/-mini$/, " mini").replace(/-codex$/, " Codex"),
          provider: "openai" as const,
          free: false,
          vision: true,
        }));
    },
    OPENAI_FALLBACK,
  );
}

type GitHubModel = {
  id: string;
  name: string;
  publisher?: string;
  capabilities?: string[];
  supported_input_modalities?: string[];
  rate_limit_tier?: string;
};

/**
 * GitHub Models: free, rate-limited access to OpenAI models with a GitHub token.
 * Read the catalog live; if it can't be read (or the service is gone), the provider is simply hidden.
 */
async function gitHubModels(token: string): Promise<ModelOption[]> {
  return cached(
    "github",
    async () => {
      const res = await fetch("https://models.github.ai/catalog/models", {
        headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json" },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as GitHubModel[];
      if (!Array.isArray(data)) throw new Error("unexpected catalog response");
      return data
        .filter((m) => /openai/i.test(m.publisher ?? m.id) && m.capabilities?.includes("tool-calling"))
        // Bigger models first: "high"/"custom" tiers are the larger models.
        .sort((a, b) => Number(a.rate_limit_tier === "low") - Number(b.rate_limit_tier === "low") || b.id.localeCompare(a.id, undefined, { numeric: true }))
        .slice(0, 8)
        .map((m) => ({
          id: `github:${m.id}`,
          label: m.name,
          provider: "github" as const,
          free: true,
          vision: Boolean(m.supported_input_modalities?.includes("image")),
        }));
    },
    [],
  );
}

/** Every model usable right now, free ones first. */
export async function listModels(): Promise<ModelOption[]> {
  const k = keys();
  const none = Promise.resolve([] as ModelOption[]);
  const [github, groq, openrouter, openai] = await Promise.all([
    k.github ? gitHubModels(k.github) : none,
    k.groq ? groqModels(k.groq) : none,
    k.openrouter ? openRouterModels() : none,
    k.openai ? openAIModels(k.openai) : none,
  ]);
  return [
    ...(k.google ? GOOGLE_MODELS : []),
    ...github,
    ...groq,
    ...openrouter,
    ...openai,
    ...(k.anthropic ? ANTHROPIC_MODELS : []),
    ...GATEWAY_MODELS,
  ];
}

export async function defaultModelId(): Promise<string> {
  return (await listModels())[0].id;
}

/** Resolves a model id from the client into an AI SDK model, refusing ids that are not offered. */
export async function resolveModel(
  id: string | undefined,
): Promise<{ model: LanguageModel; option: ModelOption; maxOutputTokens?: number }> {
  const models = await listModels();
  const normalized = id ? `${splitModelId(id).provider}:${splitModelId(id).model}` : "";
  const option = models.find((m) => m.id === normalized) ?? models[0];
  const { provider, model } = splitModelId(option.id);
  const k = keys();
  switch (provider) {
    case "google":
      return { model: createGoogleGenerativeAI({ apiKey: k.google })(model), option, maxOutputTokens: 32_000 };
    case "groq":
      // Free-tier token limits are small; let Groq pick each model's own output cap.
      return { model: createGroq({ apiKey: k.groq })(model), option };
    case "openrouter":
      return { model: createOpenRouter({ apiKey: k.openrouter })(model), option };
    case "github":
      // Free tier caps each request's tokens, so let the service pick the output cap.
      return {
        model: createOpenAICompatible({ name: "github", baseURL: "https://models.github.ai/inference", apiKey: k.github })(model),
        option,
      };
    case "openai":
      return { model: createOpenAI({ apiKey: k.openai })(model), option, maxOutputTokens: 32_000 };
    case "anthropic":
      return { model: createAnthropic({ apiKey: k.anthropic })(model), option, maxOutputTokens: 32_000 };
    default:
      return { model: gateway(model), option, maxOutputTokens: 32_000 };
  }
}
