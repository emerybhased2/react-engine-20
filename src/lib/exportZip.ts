import JSZip from "jszip";

/** Packages a generated project as a runnable Vite + React app. */
export async function downloadProject(
  name: string,
  files: Record<string, string>,
  deps: Record<string, string>,
) {
  const zip = new JSZip();
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "app";

  zip.file(
    "package.json",
    JSON.stringify(
      {
        name: slug,
        private: true,
        version: "0.0.0",
        type: "module",
        scripts: { dev: "vite", build: "vite build", preview: "vite preview" },
        dependencies: { react: "^19.0.0", "react-dom": "^19.0.0", ...deps },
        devDependencies: { vite: "^7.0.0", "@vitejs/plugin-react": "^5.0.0" },
      },
      null,
      2,
    ),
  );
  zip.file(
    "vite.config.js",
    `import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Generated files use .js with JSX, so tell esbuild to parse them as JSX.
export default defineConfig({
  plugins: [react({ include: /\\.(js|jsx)$/ })],
  esbuild: { loader: "jsx", include: /src\\/.*\\.jsx?$/, exclude: [] },
  optimizeDeps: { esbuildOptions: { loader: { ".js": "jsx" } } },
});
`,
  );
  zip.file(
    "index.html",
    `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${name}</title>
    <script src="https://cdn.tailwindcss.com"></script>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.js"></script>
  </body>
</html>
`,
  );
  zip.file(
    "src/main.js",
    `import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
${files["/styles.css"] ? 'import "./styles.css";\n' : ""}import App from "./App";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
`,
  );
  for (const [path, code] of Object.entries(files)) {
    zip.file(`src${path}`, code);
  }
  zip.file("README.md", `# ${name}\n\nBuilt with Kiln.\n\n\`\`\`bash\nnpm install\nnpm run dev\n\`\`\`\n`);

  const blob = await zip.generateAsync({ type: "blob" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${slug}.zip`;
  a.click();
  URL.revokeObjectURL(url);
}
