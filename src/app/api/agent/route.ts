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
import { DEFAULT_MODEL, isAllowedModel } from "@/lib/models";
import { getWorkspace } from "@/lib/sandbox";

// Agent runs can be long. 800s needs the Pro plan; on Hobby lower this to 300.
export const maxDuration = 800;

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

  const tools = createTools(sandbox);
  const overview = await projectOverview(sandbox).catch(() => "");
  const result = streamText({
    model: model && isAllowedModel(model) ? model : DEFAULT_MODEL,
    system: overview ? `${AGENT_SYSTEM_PROMPT}\n\n${overview}` : AGENT_SYSTEM_PROMPT,
    messages: await convertToModelMessages(messages, { tools }),
    tools,
    stopWhen: isStepCount(60),
    maxOutputTokens: 32_000,
    abortSignal: req.signal,
    onError: ({ error }) => console.error("agent error:", error),
  });

  return createUIMessageStreamResponse({
    stream: toUIMessageStream({
      stream: result.stream,
      onError: (error) => (error instanceof Error ? error.message : String(error)),
    }),
  });
}
