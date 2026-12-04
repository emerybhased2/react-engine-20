import { connection } from "next/server";
import { listModels } from "@/lib/providers";

/** Models available on this deployment (depends on which provider keys are set). */
export async function GET() {
  // Read env keys and live provider lists per request, not once at build time.
  await connection();
  const models = await listModels();
  return Response.json({ models, defaultModel: models[0].id });
}
