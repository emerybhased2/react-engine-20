/** Starter Vite + React + Tailwind project written into every new sandbox. */
export const TEMPLATE_FILES: Record<string, string> = {
  "package.json": JSON.stringify(
    {
      name: "kiln-app",
      private: true,
      version: "0.0.0",
      type: "module",
      scripts: { dev: "vite", build: "vite build", preview: "vite preview" },
      dependencies: {
        react: "^19.2.0",
        "react-dom": "^19.2.0",
        "lucide-react": "^0.500.0",
      },
      devDependencies: {
        vite: "^7.1.0",
        "@vitejs/plugin-react": "^5.0.0",
        tailwindcss: "^4.1.0",
        "@tailwindcss/vite": "^4.1.0",
      },
    },
    null,
    2,
  ),
  "vite.config.js": `import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: true,
    port: 5173,
    // The preview is served through the sandbox's public HTTPS domain.
    allowedHosts: true,
    hmr: { clientPort: 443, protocol: "wss" },
  },
});
`,
  "index.html": `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>New app</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.jsx"></script>
  </body>
</html>
`,
  "src/main.jsx": `import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App.jsx";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
`,
  "src/index.css": `@import "tailwindcss";
`,
  "src/App.jsx": `export default function App() {
  return (
    <main className="grid min-h-screen place-items-center bg-zinc-950 text-zinc-400">
      <p>Your app is being built…</p>
    </main>
  );
}
`,
};

/** Playwright script run inside the sandbox by the `browser` tool. Prints one JSON line. */
export const BROWSE_SCRIPT = `import { chromium } from "playwright";

const { url, actions, viewport } = JSON.parse(process.argv[2]);
const out = { url, title: "", consoleErrors: [], text: "" };
const browser = await chromium.launch();
try {
  const page = await browser.newPage(
    viewport === "mobile"
      ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true }
      : { viewport: { width: 1280, height: 800 } },
  );
  // Vite's HMR socket is set up for the public URL, so ignore its noise on localhost.
  const noise = (t) => /WebSocket|\\[vite\\]/.test(t);
  page.on("console", (m) => { if (m.type() === "error" && !noise(m.text())) out.consoleErrors.push(m.text().slice(0, 500)); });
  page.on("pageerror", (e) => { if (!noise(String(e))) out.consoleErrors.push(String(e).slice(0, 500)); });
  await page.goto(url, { waitUntil: "networkidle", timeout: 30000 });
  for (const a of actions ?? []) {
    try {
      if (a.type === "click") await page.click(a.selector, { timeout: 5000 });
      else if (a.type === "fill") await page.fill(a.selector, a.value, { timeout: 5000 });
      else if (a.type === "press") await page.keyboard.press(a.key);
      else if (a.type === "scroll") await page.mouse.wheel(0, a.y);
      else if (a.type === "wait") await page.waitForTimeout(Math.min(a.ms, 5000));
      await page.waitForTimeout(300);
    } catch (e) {
      out.consoleErrors.push("Action failed: " + JSON.stringify(a) + ": " + String(e).split("\\n")[0]);
    }
  }
  out.url = page.url();
  out.title = await page.title();
  out.text = (await page.innerText("body")).slice(0, 3000);
  out.screenshot = (await page.screenshot({ type: "jpeg", quality: 60 })).toString("base64");
} catch (e) {
  out.error = String(e).slice(0, 1000);
} finally {
  await browser.close();
}
console.log(JSON.stringify(out));
`;
