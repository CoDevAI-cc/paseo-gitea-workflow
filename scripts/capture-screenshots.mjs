#!/usr/bin/env node
/**
 * Capture sanitized screenshots from the fictional `npm run preview` sandbox
 * into assets/screenshots/*.png using Playwright (if installed). Prefers the
 * system Google Chrome via channel "chrome" so no browser download is needed.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.join(rootDir, "assets", "screenshots");
const port = 5179;
const baseUrl = `http://127.0.0.1:${port}`;

const SHOTS = [
  {
    view: "dag",
    file: "workflow-runs.png",
    width: 1280,
    height: 820,
    clickText: "grill_plan · #482",
  },
  { view: "review", file: "review-cards.png", width: 1280, height: 820 },
  { view: "settings", file: "host-settings.png", width: 1280, height: 900 },
  { view: "dag", file: "workflow-runs-mobile.png", width: 390, height: 844, compact: true },
];

async function waitForServer(url, serverState, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (serverState.exitError) {
      throw serverState.exitError;
    }
    try {
      const res = await fetch(url);
      if (res.ok) {
        const html = await res.text();
        if (html.includes('<div id="root">')) return;
      }
    } catch {
      // keep polling until ready
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Preview server did not start at ${url} within ${timeoutMs}ms`);
}

async function loadPlaywright() {
  try {
    return await import("playwright");
  } catch {
    throw new Error(
      "Playwright is not installed. Run `npm i --no-save playwright` (and `npx playwright install chromium` if Google Chrome is absent) before capturing screenshots.",
    );
  }
}

async function stopServer(server) {
  if (server.exitCode !== null || server.signalCode !== null) return;
  await new Promise((resolve) => {
    const timer = setTimeout(() => {
      server.kill("SIGKILL");
      resolve();
    }, 3000);
    server.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
    server.kill("SIGTERM");
  });
}

async function main() {
  const viteEntry = path.join(rootDir, "node_modules", "vite", "bin", "vite.js");
  if (!existsSync(viteEntry)) {
    throw new Error(`Vite CLI entry not found at ${viteEntry}. Run npm ci first.`);
  }

  const { chromium } = await loadPlaywright();
  mkdirSync(outDir, { recursive: true });

  const server = spawn(
    process.execPath,
    [
      viteEntry,
      "--config",
      "preview/vite.config.ts",
      "--host",
      "127.0.0.1",
      "--port",
      String(port),
      "--strictPort",
    ],
    { cwd: rootDir, stdio: ["ignore", "ignore", "pipe"] },
  );

  const stderrChunks = [];
  server.stderr?.on("data", (chunk) => stderrChunks.push(String(chunk)));

  const serverState = { exitError: null, stopping: false };
  server.once("error", (err) => {
    serverState.exitError = new Error(`Failed to spawn preview server: ${err.message}`);
  });
  server.once("exit", (code, signal) => {
    if (code !== 0 && !serverState.stopping) {
      const detail = stderrChunks.join("").trim();
      serverState.exitError = new Error(
        `Preview server exited early (code=${code}, signal=${signal})${detail ? `: ${detail}` : ""}`,
      );
    }
  });

  try {
    await waitForServer(baseUrl, serverState);
    let browser;
    try {
      browser = await chromium.launch({ channel: "chrome" });
      console.log("Capturing with system Google Chrome (channel=chrome).");
    } catch {
      browser = await chromium.launch();
      console.log("System Chrome unavailable; captured with bundled Chromium.");
    }
    try {
      for (const shot of SHOTS) {
        const page = await browser.newPage({
          viewport: { width: shot.width, height: shot.height },
          deviceScaleFactor: 2,
        });
        const pageErrors = [];
        page.on("pageerror", (err) => pageErrors.push(err.message));

        const url = shot.compact
          ? `${baseUrl}/?view=${shot.view}&compact=1`
          : `${baseUrl}/?view=${shot.view}`;
        await page.goto(url, { waitUntil: "networkidle" });
        await page.waitForTimeout(300);

        if (shot.clickText) {
          await page.getByText(shot.clickText, { exact: false }).first().click();
          await page.waitForTimeout(400);
        }

        const errOverlay = await page.evaluate(() => {
          const errEl = document.getElementById("err");
          return errEl && errEl.textContent ? errEl.textContent.trim() : "";
        });
        if (errOverlay || pageErrors.length > 0) {
          throw new Error(
            `Preview render error on view=${shot.view}: ${errOverlay || pageErrors.join("; ")}`,
          );
        }

        await page.screenshot({ path: path.join(outDir, shot.file) });
        await page.close();
        console.log(`Captured ${shot.file} (${shot.width}x${shot.height}@2x)`);
      }
    } finally {
      await browser.close();
    }
  } finally {
    serverState.stopping = true;
    await stopServer(server);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
