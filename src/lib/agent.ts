import type { Sandbox } from "@vercel/sandbox";
import { tool } from "ai";
import { z } from "zod";
import {
  browse,
  devServerLogs,
  resolvePath,
  restartDevServer,
  shell,
  shellQuote,
  APP_DIR,
  readProjectFiles,
} from "./sandbox";

export const AGENT_SYSTEM_PROMPT = `You are Kiln, an autonomous senior full-stack engineer and product designer. You build and modify a real web app inside a Linux sandbox, working like a professional using an editor, a terminal and a browser.

## Workspace
- The project lives in ${APP_DIR}: Vite 7 + React 19 (JSX) + Tailwind CSS v4 (via @tailwindcss/vite, already imported in src/index.css) + lucide-react.
- A Vite dev server is already running on port 5173 with hot reload. The user sees it live in a preview pane. Do not start another one; use restart_dev_server if it breaks.
- You can install any npm package with run_command (e.g. "npm install framer-motion recharts zustand react-router-dom").
- Paths in tools are relative to the project root (e.g. "src/App.jsx").

## How to work
1. Read before you change. You can read every line of code: read_all_files loads the entire codebase (use it at the start of work on an existing project), read_files loads several files in full, read_file reads one file (whole, or a line range of a long file), search_code finds usages. Never edit a file you have not read in this session.
2. Make changes with write_file (new files or full rewrites) and edit_file (targeted edits of existing files: prefer this for small changes).
3. Split the app into components (src/components), hooks, data and lib files. Keep files focused.
4. Verify: after meaningful changes, call browser to load the app, check consoleErrors, and look at the screenshot. Use actions to click through key interactions. Fix every error you find. For bigger changes also run "npx vite build" to catch compile errors.
5. Iterate until it works and looks great, then stop.

## Quality bar
- Design like a top product studio: strong typography and hierarchy, a coherent palette, generous spacing, polished hover/focus/empty/loading states, subtle motion, fully responsive.
- Realistic content and mock data, never lorem ipsum. Persist user data in localStorage where it makes sense.
- Images: https://images.unsplash.com/photo-... URLs you are confident exist, or https://picsum.photos/seed/<word>/1200/800.
- Set a fitting <title> in index.html.

## Communication
- Before working, write one or two sentences about your plan. Keep narration between tool calls very short.
- When done, give a brief summary of what you built or changed and suggest 2-3 next steps. No code dumps in chat: the user can see the files.`;

const MAX_OUTPUT = 12_000;
const READ_LINES = 2000;
/** Characters of source returned per read_all_files call (~60k tokens). */
const ALL_FILES_BUDGET = 240_000;

async function readText(sandbox: Sandbox, path: string): Promise<string | null> {
  const buf = await sandbox.readFileToBuffer({ path: resolvePath(path) });
  if (!buf || buf.subarray(0, 1024).includes(0)) return null;
  return buf.toString("utf8");
}

function lineCount(text: string) {
  return text === "" ? 0 : text.split("\n").length - (text.endsWith("\n") ? 1 : 0);
}

/** "=== path (N lines) ===" followed by numbered lines, like `cat -n`. */
function formatFile(path: string, text: string, offset: number, limit: number) {
  const lines = text.split("\n");
  if (text.endsWith("\n")) lines.pop();
  const total = lines.length;
  const from = Math.min(Math.max(offset, 1), Math.max(total, 1));
  const to = Math.min(total, from + limit - 1);
  const width = String(to).length;
  const body = lines
    .slice(from - 1, to)
    .map((l, i) => `${String(from + i).padStart(width)}\t${l}`)
    .join("\n");
  const range = from === 1 && to === total ? `${total} lines` : `lines ${from}-${to} of ${total}`;
  const more = to < total ? `\n… ${total - to} more lines: read again with offset=${to + 1}` : "";
  return `=== ${path} (${range}) ===\n${body || "(empty file)"}${more}`;
}

/** Source first (shallow before deep), then config files. */
export function sortPaths(paths: string[]) {
  return [...paths].sort((a, b) => {
    const sa = a.startsWith("src/") ? 0 : 1;
    const sb = b.startsWith("src/") ? 0 : 1;
    return sa - sb || a.split("/").length - b.split("/").length || a.localeCompare(b);
  });
}

/** File map with line counts, given to the agent at the start of every turn. */
export async function projectOverview(sandbox: Sandbox): Promise<string> {
  const files = await readProjectFiles(sandbox);
  const paths = sortPaths(Object.keys(files));
  const total = paths.reduce((n, p) => n + lineCount(files[p]), 0);
  return `## Current project files (${paths.length} files, ${total} lines)\n${paths
    .map((p) => `- ${p} (${lineCount(files[p])} lines)`)
    .join("\n")}`;
}

function clip(s: string, max = MAX_OUTPUT) {
  if (s.length <= max) return s;
  const half = Math.floor(max / 2);
  return `${s.slice(0, half)}\n\n… [${s.length - max} characters truncated] …\n\n${s.slice(-half)}`;
}

export function createTools(sandbox: Sandbox, { vision = true }: { vision?: boolean } = {}) {
  return {
    list_files: tool({
      description:
        "List project files (recursively, excluding node_modules, dist and .git). Optionally limit to a subdirectory.",
      inputSchema: z.object({
        path: z.string().optional().describe('Subdirectory, e.g. "src/components". Defaults to the project root.'),
      }),
      execute: async ({ path }) => {
        const dir = resolvePath(path ?? ".");
        const r = await shell(
          sandbox,
          `cd ${shellQuote(dir)} && find . -type f -not -path "*/node_modules/*" -not -path "./dist/*" -not -path "./.git/*" | sed 's|^./||' | sort | head -500`,
        );
        return r.exitCode === 0 ? r.stdout || "(empty)" : `Error: ${r.stderr}`;
      },
    }),

    read_file: tool({
      description:
        "Read a file with line numbers. Returns the WHOLE file by default (up to 2000 lines per call); for longer files, continue with offset.",
      inputSchema: z.object({
        path: z.string(),
        offset: z.number().int().min(1).optional().describe("First line to read (1-based). Default 1."),
        limit: z.number().int().min(1).max(5000).optional().describe("Max lines to return. Default 2000."),
      }),
      execute: async ({ path, offset, limit }) => {
        const text = await readText(sandbox, path);
        if (text === null) return `Error: file not found or not a text file: ${path}`;
        return formatFile(path, text, offset ?? 1, limit ?? READ_LINES);
      },
    }),

    read_files: tool({
      description:
        "Read several files at once, each in full with line numbers. Use it to load every file related to a change in one step.",
      inputSchema: z.object({ paths: z.array(z.string()).min(1).max(30) }),
      execute: async ({ paths }) => {
        const parts = await Promise.all(
          paths.map(async (p) => {
            const text = await readText(sandbox, p);
            return text === null ? `=== ${p} ===\n(not found or not a text file)` : formatFile(p, text, 1, READ_LINES);
          }),
        );
        return parts.join("\n\n");
      },
    }),

    read_all_files: tool({
      description:
        "Read EVERY source file in the project (all lines, with line numbers), skipping node_modules, build output and lockfiles. Use it to load the whole codebase before working on an existing project. Large projects come back in pages: call again with the returned next_index.",
      inputSchema: z.object({
        start_index: z.number().int().min(0).optional().describe("File index to start from (for paging). Default 0."),
      }),
      execute: async ({ start_index }) => {
        const files = await readProjectFiles(sandbox);
        const paths = sortPaths(Object.keys(files));
        const start = start_index ?? 0;
        const chunks: string[] = [];
        let size = 0;
        let i = start;
        for (; i < paths.length; i++) {
          const chunk = formatFile(paths[i], files[paths[i]], 1, Number.MAX_SAFE_INTEGER);
          if (size > 0 && size + chunk.length > ALL_FILES_BUDGET) break;
          chunks.push(chunk);
          size += chunk.length;
        }
        const header =
          `Project has ${paths.length} source files (${paths.reduce((n, p) => n + lineCount(files[p]), 0)} lines). ` +
          `Showing files ${start + 1}-${i} of ${paths.length}.` +
          (i < paths.length ? ` More remain: call read_all_files with start_index=${i}.` : " This is everything.");
        return `${header}\n\n${chunks.join("\n\n")}`;
      },
    }),

    write_file: tool({
      description:
        "Create a file or completely overwrite one. Parent folders are created automatically. Always write the COMPLETE file.",
      inputSchema: z.object({
        path: z.string(),
        content: z.string().describe("The full file contents."),
      }),
      execute: async ({ path, content }) => {
        const abs = resolvePath(path);
        await shell(sandbox, `mkdir -p "$(dirname ${shellQuote(abs)})"`);
        await sandbox.writeFiles([{ path: abs, content: Buffer.from(content) }]);
        return { ok: true, path, lines: content.split("\n").length };
      },
    }),

    edit_file: tool({
      description:
        "Edit an existing file by replacing an exact string. old_string must match exactly (including whitespace) and be unique unless replace_all is true. Read the file first.",
      inputSchema: z.object({
        path: z.string(),
        old_string: z.string(),
        new_string: z.string(),
        replace_all: z.boolean().optional(),
      }),
      execute: async ({ path, old_string, new_string, replace_all }) => {
        const abs = resolvePath(path);
        const buf = await sandbox.readFileToBuffer({ path: abs });
        if (!buf) return { ok: false, error: `File not found: ${path}` };
        const text = buf.toString("utf8");
        const count = text.split(old_string).length - 1;
        if (count === 0) return { ok: false, error: "old_string not found. Re-read the file and try again." };
        if (count > 1 && !replace_all) {
          return { ok: false, error: `old_string occurs ${count} times. Add more context or set replace_all.` };
        }
        const next = replace_all ? text.split(old_string).join(new_string) : text.replace(old_string, () => new_string);
        await sandbox.writeFiles([{ path: abs, content: Buffer.from(next) }]);
        return { ok: true, path, replacements: replace_all ? count : 1 };
      },
    }),

    delete_file: tool({
      description: "Delete a file or folder.",
      inputSchema: z.object({ path: z.string() }),
      execute: async ({ path }) => {
        const abs = resolvePath(path);
        if (abs === APP_DIR) return { ok: false, error: "Refusing to delete the project root." };
        const r = await shell(sandbox, `rm -rf ${shellQuote(abs)}`);
        return r.exitCode === 0 ? { ok: true, path } : { ok: false, error: r.stderr };
      },
    }),

    search_code: tool({
      description: "Search the project's source files with a regular expression (grep -rnE).",
      inputSchema: z.object({
        pattern: z.string(),
        path: z.string().optional().describe("Subdirectory to search. Defaults to the project root."),
      }),
      execute: async ({ pattern, path }) => {
        const r = await shell(
          sandbox,
          `grep -rnE --exclude-dir=node_modules --exclude-dir=dist --exclude-dir=.git --exclude=package-lock.json ${shellQuote(pattern)} ${shellQuote(resolvePath(path ?? "."))} | sed -e 's|${APP_DIR}/\./||' -e 's|${APP_DIR}/||' | head -200`,
        );
        return r.stdout || "No matches.";
      },
    }),

    run_command: tool({
      description:
        "Run a bash command in the project root (Ubuntu, Node 24, npm, git, python3, curl available; sudo works). Use it to install packages, build, run scripts, run tests, inspect things. For long-running processes (servers, watchers) set background: true.",
      inputSchema: z.object({
        command: z.string(),
        background: z.boolean().optional().describe("Start it detached and return immediately."),
        timeout_seconds: z.number().int().min(1).max(600).optional().describe("Default 120."),
      }),
      execute: async ({ command, background, timeout_seconds }) => {
        if (background) {
          const log = `/tmp/bg-${Date.now()}.log`;
          await shell(sandbox, `nohup bash -lc ${shellQuote(command)} > ${log} 2>&1 &`);
          await new Promise((r) => setTimeout(r, 2000));
          const head = await shell(sandbox, `head -c 4000 ${log}`);
          return { exitCode: null, background: true, log, stdout: head.stdout, stderr: "" };
        }
        const r = await shell(sandbox, command, { timeoutMs: (timeout_seconds ?? 120) * 1000 });
        return { exitCode: r.exitCode, stdout: clip(r.stdout), stderr: clip(r.stderr, 6000) };
      },
    }),

    dev_server_logs: tool({
      description: "Read the latest output of the Vite dev server (compile errors show up here).",
      inputSchema: z.object({}),
      execute: async () => devServerLogs(sandbox),
    }),

    restart_dev_server: tool({
      description: "Restart the Vite dev server (e.g. after changing vite.config.js or if it crashed).",
      inputSchema: z.object({}),
      execute: async () => {
        await restartDevServer(sandbox);
        return { ok: true, logs: await devServerLogs(sandbox, 20) };
      },
    }),

    browser: tool({
      description:
        "Open the running app in a headless Chromium browser, optionally perform actions, then return a screenshot, the visible text and any console errors. Use it to verify your work visually and functionally.",
      inputSchema: z.object({
        path: z.string().optional().describe('URL path, default "/".'),
        viewport: z.enum(["desktop", "mobile"]).optional(),
        actions: z
          .array(
            z.discriminatedUnion("type", [
              z.object({ type: z.literal("click"), selector: z.string().describe('CSS or Playwright selector, e.g. "text=Add task"') }),
              z.object({ type: z.literal("fill"), selector: z.string(), value: z.string() }),
              z.object({ type: z.literal("press"), key: z.string().describe('e.g. "Enter"') }),
              z.object({ type: z.literal("scroll"), y: z.number() }),
              z.object({ type: z.literal("wait"), ms: z.number() }),
            ]),
          )
          .optional(),
      }),
      execute: async ({ path, viewport, actions }) =>
        browse(sandbox, path ?? "/", actions ?? [], viewport ?? "desktop"),
      toModelOutput: ({ output }) => {
        const { screenshot, ...rest } = output;
        const value: Array<
          | { type: "text"; text: string }
          | { type: "file"; mediaType: string; data: { type: "data"; data: string } }
        > = [{ type: "text", text: JSON.stringify(rest) }];
        // Models that cannot see images would get the screenshot as a huge base64 string.
        if (!screenshot || !vision) return { type: "text", value: JSON.stringify(rest) };
        value.push({ type: "file", mediaType: "image/jpeg", data: { type: "data", data: screenshot } });
        return { type: "content", value };
      },
    }),
  };
}

export type AgentTools = ReturnType<typeof createTools>;
