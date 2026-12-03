export type ParsedOutput = {
  plan: string;
  summary: string;
  files: Record<string, string>;
  /** Files whose closing tag has arrived. */
  done: string[];
  /** The file currently being written, if any. */
  writing: string | null;
  deletes: string[];
  deps: Record<string, string>;
};

const FENCE = /^```[\w-]*\n?|\n?```\s*$/g;

/** Parses the model's tagged output. Works on partial (still streaming) text. */
export function parseOutput(text: string): ParsedOutput {
  const out: ParsedOutput = {
    plan: "",
    summary: "",
    files: {},
    done: [],
    writing: null,
    deletes: [],
    deps: {},
  };

  out.plan = text.match(/<plan>([\s\S]*?)(?:<\/plan>|$)/)?.[1]?.trim() ?? "";
  out.summary =
    text.match(/<summary>([\s\S]*?)(?:<\/summary>|$)/)?.[1]?.trim() ?? "";

  const fileRe = /<file path="([^"]+)">\n?([\s\S]*?)(<\/file>|$)/g;
  for (const m of text.matchAll(fileRe)) {
    const path = normalizePath(m[1]);
    out.files[path] = m[2].replace(FENCE, "");
    if (m[3]) out.done.push(path);
    else out.writing = path;
  }

  for (const m of text.matchAll(/<delete path="([^"]+)"\s*\/?>/g)) {
    out.deletes.push(normalizePath(m[1]));
  }

  const deps = text.match(/<deps>([\s\S]*?)<\/deps>/)?.[1];
  if (deps) {
    try {
      const parsed = JSON.parse(deps.trim());
      if (parsed && typeof parsed === "object") out.deps = parsed;
    } catch {
      // Ignore malformed dependency lists.
    }
  }
  return out;
}

function normalizePath(p: string): string {
  const trimmed = p.trim().replace(/^\.\//, "");
  return trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
}
