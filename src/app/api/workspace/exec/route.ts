import { getWorkspace, shell } from "@/lib/sandbox";

export const maxDuration = 300;

/** Runs a command typed by the user in the Terminal tab. */
export async function POST(req: Request) {
  const { id, command } = (await req.json()) as { id?: string; command?: string };
  if (!id || !command?.trim()) {
    return Response.json({ error: "Missing id or command" }, { status: 400 });
  }
  try {
    const sandbox = await getWorkspace(id);
    const r = await shell(sandbox, command, { timeoutMs: 120_000 });
    return Response.json(r);
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
