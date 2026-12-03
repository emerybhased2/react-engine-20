import JSZip from "jszip";

/** Downloads the project's source files (as read from the sandbox) as a zip. */
export async function downloadProject(name: string, files: Record<string, string>) {
  const zip = new JSZip();
  for (const [path, code] of Object.entries(files)) zip.file(path, code);
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "app";
  const blob = await zip.generateAsync({ type: "blob" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${slug}.zip`;
  a.click();
  URL.revokeObjectURL(url);
}
