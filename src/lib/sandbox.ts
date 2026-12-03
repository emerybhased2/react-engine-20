import { Sandbox } from "@vercel/sandbox";
import ms from "ms";
import { BROWSE_SCRIPT, TEMPLATE_FILES } from "./template";

export const APP_DIR = "/vercel/sandbox/app";
export const PORT = 5173;
const DEV_LOG = "/vercel/sandbox/dev.log";
const BROWSER_DIR = "/vercel/sandbox/browser-tools";

/**
 * Explicit credentials for running outside Vercel without `vercel env pull`.
 * On Vercel (or with VERCEL_OIDC_TOKEN set) the SDK authenticates by itself.
 */
function credentials() {
  const { VERCEL_TOKEN, VERCEL_TEAM_ID, VERCEL_PROJECT_ID } = process.env;
  if (VERCEL_TOKEN && VERCEL_TEAM_ID && VERCEL_PROJECT_ID) {
    return { token: VERCEL_TOKEN, teamId: VERCEL_TEAM_ID, projectId: VERCEL_PROJECT_ID };
  }
  return {};
}

export function sandboxName(projectId: string) {
  return `kiln-${projectId.replace(/[^a-zA-Z0-9-]/g, "")}`;
}

/** Gets (or creates and scaffolds) the project's sandbox and makes sure the dev server is up. */
export async function getWorkspace(projectId: string): Promise<Sandbox> {
  const sandbox = await Sandbox.getOrCreate({
    name: sandboxName(projectId),
    ports: [PORT],
    resources: { vcpus: 2 },
    timeout: ms("30m"),
    snapshotExpiration: ms("7d"),
    keepLastSnapshots: { count: 1 },
    tags: { app: "kiln" },
    ...credentials(),
    onCreate: async (sbx) => {
      await sbx.runCommand({ cmd: "mkdir", args: ["-p", APP_DIR] });
      await sbx.writeFiles(
        Object.entries(TEMPLATE_FILES).map(([path, content]) => ({
          path: `${APP_DIR}/${path}`,
          content: Buffer.from(content),
        })),
      );
      const install = await sbx.runCommand({
        cmd: "npm",
        args: ["install", "--no-audit", "--no-fund", "--loglevel=error"],
        cwd: APP_DIR,
      });
      if (install.exitCode !== 0) {
        throw new Error(`npm install failed: ${await install.stderr()}`);
      }
    },
  });
  await ensureDevServer(sandbox);
  return sandbox;
}

export async function ensureDevServer(sandbox: Sandbox) {
  if (await devServerUp(sandbox)) return;
  await sandbox.runCommand({
    cmd: "bash",
    args: ["-lc", `cd ${APP_DIR} && nohup npx vite --host 0.0.0.0 --port ${PORT} > ${DEV_LOG} 2>&1 &`],
  });
  for (let i = 0; i < 40; i++) {
    if (await devServerUp(sandbox)) return;
    await new Promise((r) => setTimeout(r, 500));
  }
}

async function devServerUp(sandbox: Sandbox) {
  const r = await sandbox.runCommand({
    cmd: "bash",
    args: ["-lc", `curl -s -o /dev/null -w "%{http_code}" http://localhost:${PORT}/ || true`],
  });
  return (await r.stdout()).trim() === "200";
}

export async function restartDevServer(sandbox: Sandbox) {
  await sandbox.runCommand({ cmd: "bash", args: ["-lc", "pkill -f vite || true"] });
  await ensureDevServer(sandbox);
}

export async function devServerLogs(sandbox: Sandbox, lines = 80) {
  const r = await sandbox.runCommand({
    cmd: "bash",
    args: ["-lc", `tail -n ${lines} ${DEV_LOG} 2>/dev/null || echo "(no logs yet)"`],
  });
  return stripAnsi(await r.stdout());
}

export type ShellResult = { exitCode: number; stdout: string; stderr: string };

export async function shell(
  sandbox: Sandbox,
  command: string,
  opts: { timeoutMs?: number; cwd?: string } = {},
): Promise<ShellResult> {
  const signal = AbortSignal.timeout(opts.timeoutMs ?? 120_000);
  try {
    const r = await sandbox.runCommand({
      cmd: "bash",
      args: ["-lc", command],
      cwd: opts.cwd ?? APP_DIR,
      signal,
    });
    return {
      exitCode: r.exitCode ?? 0,
      stdout: stripAnsi(await r.stdout()),
      stderr: stripAnsi(await r.stderr()),
    };
  } catch (e) {
    if (signal.aborted) {
      return { exitCode: 124, stdout: "", stderr: `Timed out after ${(opts.timeoutMs ?? 120_000) / 1000}s. Use background: true for long-running processes.` };
    }
    throw e;
  }
}

export type BrowseAction =
  | { type: "click"; selector: string }
  | { type: "fill"; selector: string; value: string }
  | { type: "press"; key: string }
  | { type: "scroll"; y: number }
  | { type: "wait"; ms: number };

export type BrowseResult = {
  url: string;
  title: string;
  consoleErrors: string[];
  text: string;
  screenshot?: string;
  error?: string;
};

/** Opens the running app in headless Chromium inside the sandbox. */
export async function browse(
  sandbox: Sandbox,
  path: string,
  actions: BrowseAction[],
  viewport: "desktop" | "mobile",
): Promise<BrowseResult> {
  const ready = await shell(sandbox, `test -d ${BROWSER_DIR}/node_modules/playwright && echo ok`, {
    cwd: "/vercel/sandbox",
  });
  if (!ready.stdout.includes("ok")) {
    const setup = await shell(
      sandbox,
      `mkdir -p ${BROWSER_DIR} && cd ${BROWSER_DIR} && npm init -y >/dev/null && npm i playwright@1 --no-audit --no-fund --loglevel=error && sudo npx playwright install-deps chromium >/dev/null 2>&1; npx playwright install chromium`,
      { cwd: "/vercel/sandbox", timeoutMs: 300_000 },
    );
    if (setup.exitCode !== 0) {
      return { url: path, title: "", consoleErrors: [], text: "", error: `Browser setup failed: ${setup.stderr.slice(-1500)}` };
    }
  }
  await sandbox.writeFiles([{ path: `${BROWSER_DIR}/browse.mjs`, content: Buffer.from(BROWSE_SCRIPT) }]);
  const input = JSON.stringify({
    url: `http://localhost:${PORT}${path.startsWith("/") ? path : `/${path}`}`,
    actions,
    viewport,
  });
  const r = await shell(sandbox, `node browse.mjs ${shellQuote(input)}`, {
    cwd: BROWSER_DIR,
    timeoutMs: 90_000,
  });
  try {
    return JSON.parse(r.stdout.trim().split("\n").pop() ?? "");
  } catch {
    return { url: path, title: "", consoleErrors: [], text: "", error: (r.stderr || r.stdout).slice(-2000) };
  }
}

/** Reads every project source file (skipping dependencies and build output). */
export async function readProjectFiles(sandbox: Sandbox): Promise<Record<string, string>> {
  const list = await shell(
    sandbox,
    `find . -type f -not -path "*/node_modules/*" -not -path "./dist/*" -not -path "*/.git/*" -not -name "package-lock.json" -size -500k | sed 's|^./||' | sort | head -1000`,
  );
  const paths = list.stdout.split("\n").filter(Boolean);
  const files: Record<string, string> = {};
  await Promise.all(
    paths.map(async (p) => {
      const buf = await sandbox.readFileToBuffer({ path: `${APP_DIR}/${p}` });
      if (buf && !buf.subarray(0, 1024).includes(0)) files[p] = buf.toString("utf8");
    }),
  );
  return files;
}

export function resolvePath(p: string): string {
  const clean = p.replace(/^\.?\/+/, "").replace(/^vercel\/sandbox\/app\/?/, "");
  if (clean.split("/").includes("..")) throw new Error("Paths must stay inside the project.");
  return `${APP_DIR}/${clean}`;
}

export function shellQuote(s: string) {
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

function stripAnsi(s: string) {
  return s.replace(/\x1b\[[0-9;]*[A-Za-z]/g, "");
}
