"use client";

import type { UIMessage } from "ai";
import {
  AlertTriangle,
  Check,
  ChevronRight,
  Eye,
  FilePen,
  FilePlus2,
  FileSearch,
  FileText,
  Files,
  FolderTree,
  Library,
  Loader2,
  RotateCw,
  ScrollText,
  Search,
  Sparkles,
  SquareTerminal,
  Trash2,
} from "lucide-react";
import { useState, type ReactNode } from "react";

/** Loose shape of a tool part, wide enough for every tool this app defines. */
export type ToolPart = {
  type: string;
  toolCallId: string;
  state: string;
  input?: Record<string, unknown>;
  output?: unknown;
  errorText?: string;
};

export function isToolPart(part: UIMessage["parts"][number]): part is UIMessage["parts"][number] & ToolPart {
  return part.type.startsWith("tool-");
}

export function ChatMessage({ message }: { message: UIMessage }) {
  if (message.role === "user") {
    const text = message.parts.map((p) => (p.type === "text" ? p.text : "")).join("");
    return (
      <div className="ml-8 rounded-2xl rounded-tr-sm bg-zinc-800 px-3.5 py-2.5 text-sm whitespace-pre-wrap">
        {text}
      </div>
    );
  }

  return (
    <div className="space-y-2 text-sm">
      <div className="flex items-center gap-2 text-xs text-zinc-500">
        <Sparkles className="size-3.5 text-rose-400" /> Kiln
      </div>
      {message.parts.map((part, i) => {
        if (part.type === "text") {
          return part.text.trim() ? <RichText key={i} text={part.text} /> : null;
        }
        if (isToolPart(part)) return <ToolCard key={part.toolCallId} part={part} />;
        return null;
      })}
    </div>
  );
}

/** Minimal markdown: paragraphs, bullets, **bold** and `code`. */
function RichText({ text }: { text: string }) {
  return (
    <div className="space-y-1.5 leading-relaxed text-zinc-200">
      {text.trim().split(/\n{2,}/).map((block, i) => (
        <div key={i} className="whitespace-pre-wrap">
          {block.split("\n").map((line, j) => {
            const bullet = /^\s*[-*]\s+/.test(line);
            const content = inline(line.replace(/^\s*[-*]\s+/, "").replace(/^#+\s*/, ""));
            return bullet ? (
              <div key={j} className="flex gap-2 pl-1">
                <span className="text-zinc-500">•</span>
                <span>{content}</span>
              </div>
            ) : (
              <div key={j} className={/^#+\s/.test(line) ? "font-semibold text-zinc-100" : ""}>
                {content}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

function inline(s: string): ReactNode[] {
  return s.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((seg, i) => {
    if (seg.startsWith("**") && seg.endsWith("**")) return <strong key={i}>{seg.slice(2, -2)}</strong>;
    if (seg.startsWith("`") && seg.endsWith("`"))
      return (
        <code key={i} className="rounded bg-zinc-800 px-1 py-0.5 font-mono text-[12px] text-rose-200">
          {seg.slice(1, -1)}
        </code>
      );
    return seg;
  });
}

const TOOL_META: Record<string, { icon: typeof FileText; verb: [string, string] }> = {
  list_files: { icon: FolderTree, verb: ["Listing files", "Listed files"] },
  read_file: { icon: FileText, verb: ["Reading", "Read"] },
  read_files: { icon: Files, verb: ["Reading files", "Read files"] },
  read_all_files: { icon: Library, verb: ["Reading the whole codebase", "Read the whole codebase"] },
  write_file: { icon: FilePlus2, verb: ["Writing", "Wrote"] },
  edit_file: { icon: FilePen, verb: ["Editing", "Edited"] },
  delete_file: { icon: Trash2, verb: ["Deleting", "Deleted"] },
  search_code: { icon: Search, verb: ["Searching", "Searched"] },
  run_command: { icon: SquareTerminal, verb: ["Running", "Ran"] },
  dev_server_logs: { icon: ScrollText, verb: ["Reading dev server logs", "Read dev server logs"] },
  restart_dev_server: { icon: RotateCw, verb: ["Restarting dev server", "Restarted dev server"] },
  browser: { icon: Eye, verb: ["Opening browser", "Checked in browser"] },
};

function ToolCard({ part }: { part: ToolPart }) {
  const [open, setOpen] = useState(false);
  const name = part.type.slice("tool-".length);
  const meta = TOOL_META[name] ?? { icon: FileSearch, verb: [name, name] };
  const Icon = meta.icon;
  const input = part.input ?? {};
  const running = part.state === "input-streaming" || part.state === "input-available";
  const output = part.output as Record<string, unknown> | string | undefined;
  const failed =
    part.state === "output-error" ||
    (typeof output === "object" && output !== null && (output.ok === false || (typeof output.exitCode === "number" && output.exitCode !== 0) || Boolean(output.error)));

  let subject = "";
  if (typeof input.path === "string") subject = input.path;
  if (name === "run_command" && typeof input.command === "string") subject = input.command;
  if (name === "search_code" && typeof input.pattern === "string") subject = input.pattern;
  if (name === "read_files" && Array.isArray(input.paths)) subject = (input.paths as string[]).join(", ");
  if (name === "read_file" && typeof input.offset === "number") subject += ` :${input.offset}`;
  if (name === "browser") subject = (typeof input.path === "string" && input.path) || "/";

  const consoleErrors =
    name === "browser" && typeof output === "object" && output && Array.isArray(output.consoleErrors)
      ? (output.consoleErrors as string[])
      : [];
  const screenshot =
    name === "browser" && typeof output === "object" && output && typeof output.screenshot === "string"
      ? (output.screenshot as string)
      : null;

  const detail = renderDetail(name, part, output);

  return (
    <div className="rounded-lg border border-zinc-800/80 bg-zinc-900/50">
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-xs text-zinc-400 hover:text-zinc-200"
      >
        {running ? (
          <Loader2 className="size-3.5 shrink-0 animate-spin text-zinc-500" />
        ) : failed ? (
          <AlertTriangle className="size-3.5 shrink-0 text-amber-400" />
        ) : (
          <Check className="size-3.5 shrink-0 text-emerald-400" />
        )}
        <Icon className="size-3.5 shrink-0" />
        <span className="shrink-0">{meta.verb[running ? 0 : 1]}</span>
        {subject && <span className="truncate font-mono text-zinc-300">{subject}</span>}
        {consoleErrors.length > 0 && (
          <span className="shrink-0 rounded bg-red-950 px-1.5 text-[10px] text-red-300">
            {consoleErrors.length} error{consoleErrors.length > 1 ? "s" : ""}
          </span>
        )}
        {detail && (
          <ChevronRight className={`ml-auto size-3.5 shrink-0 transition ${open ? "rotate-90" : ""}`} />
        )}
      </button>
      {screenshot && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={`data:image/jpeg;base64,${screenshot}`}
          alt="Browser screenshot"
          className="mx-2.5 mb-2.5 w-[calc(100%-20px)] rounded-md border border-zinc-800"
        />
      )}
      {open && detail && (
        <pre className="scrollbar-thin max-h-64 overflow-auto border-t border-zinc-800 px-2.5 py-2 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-zinc-400">
          {detail}
        </pre>
      )}
    </div>
  );
}

function renderDetail(name: string, part: ToolPart, output: unknown): string {
  if (part.state === "output-error") return part.errorText ?? "Tool failed.";
  if (output === undefined) {
    if (name === "write_file" && typeof part.input?.content === "string") return part.input.content;
    return "";
  }
  if (typeof output === "string") return output;
  const o = output as Record<string, unknown>;
  if (name === "run_command") {
    return [o.stdout, o.stderr].filter(Boolean).join("\n") + `\n[exit ${o.exitCode ?? "running"}]`;
  }
  if (name === "write_file" && typeof part.input?.content === "string") return part.input.content;
  if (name === "edit_file") {
    if (o.error) return String(o.error);
    return `- ${String(part.input?.old_string ?? "")}\n+ ${String(part.input?.new_string ?? "")}`;
  }
  if (name === "browser") {
    const { screenshot: _s, ...rest } = o;
    void _s;
    return JSON.stringify(rest, null, 2);
  }
  return JSON.stringify(o, null, 2);
}
