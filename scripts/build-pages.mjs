import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import sidebarConfig from "../sidebar.config.mjs";
import { DEFAULT_TASKS } from "../server/default-tasks.mjs";
import { publicConfig } from "../server/config.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SITE_URL = "https://forrestsweet.github.io/codex-sidebar-kit/";
const DESCRIPTION =
  "Configuration-driven sidebar apps for Codex Desktop, with an interactive browser preview of the bundled task board.";

function replaceExactly(source, search, replacement, label) {
  if (!source.includes(search)) throw new Error(`Could not find ${label} while building the Pages site`);
  return source.replace(search, replacement);
}

function metadata() {
  return [
    `    <meta name="description" content="${DESCRIPTION}" />`,
    '    <meta name="theme-color" content="#f4f2ed" />',
    `    <link rel="canonical" href="${SITE_URL}" />`,
    '    <meta property="og:type" content="website" />',
    '    <meta property="og:title" content="Codex Sidebar Kit — interactive browser preview" />',
    `    <meta property="og:description" content="${DESCRIPTION}" />`,
    `    <meta property="og:url" content="${SITE_URL}" />`,
    `    <meta property="og:image" content="${SITE_URL}social-card.png" />`,
    '    <meta property="og:image:width" content="1600" />',
    '    <meta property="og:image:height" content="960" />',
    '    <meta name="twitter:card" content="summary_large_image" />',
  ].join("\n");
}

export async function buildPages(outputRoot = process.env.SIDEBAR_KIT_SITE_DIR
  ? path.resolve(process.env.SIDEBAR_KIT_SITE_DIR)
  : path.join(ROOT, "_site")) {
  const normalized = path.resolve(outputRoot);
  if (normalized === ROOT || normalized === path.parse(normalized).root) {
    throw new Error("Refusing to replace the repository root or filesystem root while building Pages");
  }

  const webRoot = path.join(ROOT, "web");
  const [htmlSource, appSource, styles, bridge] = await Promise.all([
    readFile(path.join(webRoot, "index.html"), "utf8"),
    readFile(path.join(webRoot, "app.js"), "utf8"),
    readFile(path.join(webRoot, "styles.css"), "utf8"),
    readFile(path.join(webRoot, "bridge.js")),
  ]);

  let html = replaceExactly(
    htmlSource,
    'href="/styles.css"',
    'href="./styles.css"',
    "the stylesheet reference",
  );
  html = replaceExactly(html, 'src="/app.js"', 'src="./app.js"', "the app script reference");
  html = replaceExactly(
    html,
    "  </head>",
    `${metadata()}\n  </head>`,
    "the closing head tag",
  );
  html = replaceExactly(
    html,
    '    <script type="module" src="./app.js"></script>',
    [
      "    <script>globalThis.__SIDEBAR_KIT_DEMO__ = true;</script>",
      '    <script type="module" src="./app.js"></script>',
    ].join("\n"),
    "the module script",
  );

  const app = replaceExactly(
    appSource,
    'from "/bridge.js"',
    'from "./bridge.js"',
    "the bridge import",
  );
  if (app.includes('from "/')) throw new Error("Built app still contains an absolute module import");

  await rm(normalized, { recursive: true, force: true });
  await mkdir(path.join(normalized, "demo"), { recursive: true });
  await Promise.all([
    writeFile(path.join(normalized, "index.html"), html),
    writeFile(path.join(normalized, "app.js"), app),
    writeFile(path.join(normalized, "styles.css"), styles),
    writeFile(path.join(normalized, "bridge.js"), bridge),
    writeFile(
      path.join(normalized, "demo", "config.json"),
      `${JSON.stringify(publicConfig(sidebarConfig), null, 2)}\n`,
    ),
    writeFile(
      path.join(normalized, "demo", "tasks.json"),
      `${JSON.stringify(DEFAULT_TASKS, null, 2)}\n`,
    ),
    cp(
      path.join(ROOT, "docs", "assets", "codex-sidebar-kit-hero.png"),
      path.join(normalized, "social-card.png"),
    ),
    writeFile(path.join(normalized, ".nojekyll"), "GitHub Pages: preserve underscore-prefixed assets.\n"),
  ]);

  return normalized;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const outputRoot = await buildPages();
  console.log(`Built the Codex Sidebar Kit browser preview at ${outputRoot}`);
}

