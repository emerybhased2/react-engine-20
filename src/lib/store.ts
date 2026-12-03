import type { UIMessage } from "ai";

export type Project = {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  model: string;
  /** First prompt, sent automatically when the builder opens. Cleared once sent. */
  pendingPrompt?: string;
  messages: UIMessage[];
};

const KEY = "kiln:projects:v2";

function readAll(): Record<string, Project> {
  if (typeof window === "undefined") return {};
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}");
  } catch {
    return {};
  }
}

function writeAll(all: Record<string, Project>) {
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch (e) {
    console.warn("Could not save projects (storage full?)", e);
  }
}

export function listProjects(): Project[] {
  return Object.values(readAll()).sort((a, b) => b.updatedAt - a.updatedAt);
}

export function getProject(id: string): Project | null {
  return readAll()[id] ?? null;
}

export function saveProject(p: Project) {
  const all = readAll();
  all[p.id] = { ...p, messages: stripScreenshots(p.messages), updatedAt: Date.now() };
  writeAll(all);
}

export function deleteProject(id: string) {
  const all = readAll();
  delete all[id];
  writeAll(all);
}

export function createProject(prompt: string, model: string): Project {
  const p: Project = {
    id: crypto.randomUUID().slice(0, 12),
    name: nameFromPrompt(prompt),
    createdAt: Date.now(),
    updatedAt: Date.now(),
    model,
    pendingPrompt: prompt,
    messages: [],
  };
  saveProject(p);
  return p;
}

/**
 * Browser screenshots are large base64 blobs. Drop them from stored history and from
 * what is sent back to the model on later turns (the model saw them already).
 */
export function stripScreenshots(messages: UIMessage[]): UIMessage[] {
  return messages.map((m) => ({
    ...m,
    parts: m.parts.map((part) => {
      if (
        part.type === "tool-browser" &&
        "output" in part &&
        part.output &&
        typeof part.output === "object" &&
        "screenshot" in part.output
      ) {
        const { screenshot, ...rest } = part.output as Record<string, unknown>;
        return { ...part, output: { ...rest, screenshotOmitted: Boolean(screenshot) } };
      }
      return part;
    }),
  })) as UIMessage[];
}

function nameFromPrompt(prompt: string): string {
  const words = prompt.replace(/[^\w\s-]/g, "").trim().split(/\s+/).slice(0, 5);
  const name = words.join(" ");
  return name ? name[0].toUpperCase() + name.slice(1) : "Untitled app";
}
