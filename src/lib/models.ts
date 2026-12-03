export const MODELS = [
  { id: "anthropic/claude-sonnet-5.5", label: "Claude Sonnet 5.5" },
  { id: "anthropic/claude-opus-5.5", label: "Claude Opus 5.5" },
  { id: "anthropic/claude-haiku-5.5", label: "Claude Haiku 5.5 (fast)" },
  { id: "google/gemini-3.1-pro-preview", label: "Gemini 3.1 Pro" },
] as const;

export const DEFAULT_MODEL = MODELS[0].id;

export function isAllowedModel(id: string): boolean {
  return MODELS.some((m) => m.id === id);
}
