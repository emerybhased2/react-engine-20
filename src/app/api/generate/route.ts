import { streamText } from "ai";
import { SYSTEM_PROMPT, buildUserPrompt } from "@/lib/prompt";
import { DEFAULT_MODEL, isAllowedModel } from "@/lib/models";

export const maxDuration = 300;

type Body = {
  request?: string;
  files?: Record<string, string>;
  history?: string[];
  model?: string;
};

export async function POST(req: Request) {
  const body = (await req.json()) as Body;
  const request = body.request?.trim();
  if (!request) {
    return Response.json({ error: "Missing request" }, { status: 400 });
  }
  const model =
    body.model && isAllowedModel(body.model) ? body.model : DEFAULT_MODEL;

  const history = (body.history ?? []).slice(-8);
  const context = history.length
    ? `Earlier requests in this project, oldest first:\n${history.map((h, i) => `${i + 1}. ${h}`).join("\n")}\n\n`
    : "";

  const result = streamText({
    model,
    system: SYSTEM_PROMPT,
    prompt: context + buildUserPrompt(request, body.files ?? {}),
    maxOutputTokens: 32000,
    onError: ({ error }) => console.error("generate failed:", error),
  });

  return result.toTextStreamResponse();
}
