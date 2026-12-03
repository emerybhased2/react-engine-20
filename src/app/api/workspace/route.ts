import { getWorkspace, PORT, readProjectFiles } from "@/lib/sandbox";

export const maxDuration = 300;

/**
 * GET /api/workspace?id=<projectId>            → boots the sandbox, returns the preview URL
 * GET /api/workspace?id=<projectId>&files=1    → also returns every source file
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const id = url.searchParams.get("id");
  if (!id) return Response.json({ error: "Missing id" }, { status: 400 });
  try {
    const sandbox = await getWorkspace(id);
    const body: { url: string; files?: Record<string, string> } = { url: sandbox.domain(PORT) };
    if (url.searchParams.get("files")) body.files = await readProjectFiles(sandbox);
    return Response.json(body);
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
