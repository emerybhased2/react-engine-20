import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  isStepCount,
  streamText,
  toUIMessageStream,
  type UIMessage,
} from "ai";
import ms from "ms";
import { AGENT_SYSTEM_PROMPT, createTools, projectOverview } from "@/lib/agent";
import { resolveModel } from "@/lib/providers";
import { getWorkspace } from "@/lib/sandbox";

// 300s is the Hobby plan maximum. On Pro, raise to 800 for longer agent runs.
export const maxDuration = 300;

type Body = { messages: UIMessage[]; projectId: string; model?: string };

export async function POST(req: Request) {
  const { messages, projectId, model }: Body = await req.json();
  if (!projectId || !Array.isArray(messages)) {
    return Response.json({ error: "Missing projectId or messages" }, { status: 400 });
  }

  let sandbox;
  try {
    sandbox = await getWorkspace(projectId);
    await sandbox.extendTimeout(ms("15m")).catch(() => {});
  } catch (e) {
    return Response.json(
      { error: `Could not start the workspace sandbox: ${(e as Error).message}` },
      { status: 500 },
    );
  }

  const { model: languageModel, option, maxOutputTokens } = await resolveModel(model);
  const tools = createTools(sandbox, { vision: option.vision });
  const overview = await projectOverview(sandbox).catch(() => "");
  const result = streamText({
    model: languageModel,
    system: overview ? `${AGENT_SYSTEM_PROMPT}\n\n${overview}` : AGENT_SYSTEM_PROMPT,
    messages: await convertToModelMessages(messages, { tools }),
    tools,
    stopWhen: isStepCount(60),
    maxOutputTokens,
    abortSignal: req.signal,
    onError: ({ error }) => console.error("agent error:", error),
  });

  return createUIMessageStreamResponse({
    stream: toUIMessageStream({
      stream: result.stream,
      onError: (error) => friendlyError(error, option.label),
    }),
  });
}

/** Turns provider errors (rate limits on free tiers especially) into a readable chat message. */
function friendlyError(error: unknown, label: string): string {
  const message = error instanceof Error ? error.message : String(error);
  const status = (error as { statusCode?: number })?.statusCode;
  if (status === 429 || /rate.?limit|quota|resource.?exhausted|too many requests/i.test(message)) {
    return `${label} hit its free-tier rate limit. Wait a minute and send "continue", or pick another model. (${message})`;
  }
  return message;
}
