import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import sidebarConfig from "../sidebar.config.mjs";
import { buildInjectionSource } from "../runtime/build-injection.mjs";
import { publicConfig } from "../server/config.mjs";
import { buildPages } from "./build-pages.mjs";
import { prefillComposer, validateFrameRequest } from "./inject.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const files = [
  "server/index.mjs",
  "server/config.mjs",
  "server/default-tasks.mjs",
  "scripts/codex.mjs",
  "scripts/inject.mjs",
  "scripts/sidebarctl.mjs",
  "scripts/build-pages.mjs",
  "runtime/build-injection.mjs",
  "web/app.js",
  "web/bridge.js",
];
for (const file of files) {
  const result = spawnSync(process.execPath, ["--check", path.join(ROOT, file)], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr || `Syntax check failed: ${file}`);
}

const config = publicConfig(sidebarConfig);
assert.equal(config.menus.length, 3);
assert.deepEqual(config.menus.map((menu) => menu.id), ["tasks", "links", "docs"]);
assert.deepEqual(config.menus.map((menu) => menu.view), ["tasks", "links", "docs"]);
assert.equal(config.menus[1].links.length, 3);
assert.equal(config.menus[1].links[0].name, "GitHub");
assert.throws(
  () => publicConfig({
    ...sidebarConfig,
    menus: [{ ...sidebarConfig.menus[0], view: "unknown" }],
  }),
  /needs a view of tasks, links, or docs/,
);
assert.throws(
  () => publicConfig({
    ...sidebarConfig,
    menus: [{
      id: "links",
      label: "Links",
      path: "/app/links",
      view: "links",
      links: [{ name: "Unsafe", url: "javascript:alert(1)" }],
    }],
  }),
  /must use http or https/,
);
assert.throws(
  () => publicConfig({
    ...sidebarConfig,
    menus: [{ ...sidebarConfig.menus[0], links: sidebarConfig.menus[1].links }],
  }),
  /can only define links with the links view/,
);
const frameBaseUrl = "http://127.0.0.1:43119";
const validFrame = validateFrameRequest({
  frameName: "codex-sidebar-kit-tasks",
  menuId: "tasks",
  pageUrl: `${frameBaseUrl}/app/tasks`,
}, frameBaseUrl);
assert.equal(validFrame.pageUrl.pathname, "/app/tasks");
assert.throws(
  () => validateFrameRequest({
    frameName: "codex-sidebar-kit-tasks",
    menuId: "tasks",
    pageUrl: "https://attacker.example/app/tasks",
  }, frameBaseUrl),
  /outside the configured local app/,
);
assert.throws(
  () => validateFrameRequest({
    frameName: "codex-sidebar-kit-links",
    menuId: "tasks",
    pageUrl: `${frameBaseUrl}/app/tasks`,
  }, frameBaseUrl),
  /does not match/,
);
assert.throws(
  () => validateFrameRequest({
    frameName: "codex-sidebar-kit-tasks",
    menuId: "tasks",
    pageUrl: "http://user:pass@127.0.0.1:43119/app/tasks",
  }, frameBaseUrl),
  /outside the configured local app/,
);

const pagesDirectory = await mkdtemp(path.join(os.tmpdir(), "codex-sidebar-kit-pages-"));
try {
  await buildPages(pagesDirectory);
  const [builtHtml, builtApp, builtBridge, builtConfigText, builtTasksText] = await Promise.all([
    readFile(path.join(pagesDirectory, "index.html"), "utf8"),
    readFile(path.join(pagesDirectory, "app.js"), "utf8"),
    readFile(path.join(pagesDirectory, "bridge.js"), "utf8"),
    readFile(path.join(pagesDirectory, "demo", "config.json"), "utf8"),
    readFile(path.join(pagesDirectory, "demo", "tasks.json"), "utf8"),
  ]);
  assert.match(builtHtml, /globalThis\.__SIDEBAR_KIT_DEMO__ = true;/);
  assert.match(builtHtml, /href="\.\/styles\.css"/);
  assert.match(builtHtml, /src="\.\/app\.js"/);
  assert.match(builtHtml, /rel="canonical" href="https:\/\/forrestsweet\.github\.io\/codex-sidebar-kit\/"/);
  assert.match(
    builtHtml,
    /property="og:image" content="https:\/\/forrestsweet\.github\.io\/codex-sidebar-kit\/social-card\.png"/,
  );
  assert.doesNotMatch(builtHtml, /(?:href|src)="\//);
  assert.match(builtApp, /from "\.\/bridge\.js"/);
  assert.doesNotMatch(builtApp, /from "\//);
  assert.match(builtBridge, /codex-sidebar-kit-demo-tasks-v1/);
  assert.equal(JSON.parse(builtConfigText).menus.length, 3);
  const builtTasks = JSON.parse(builtTasksText);
  assert.equal(builtTasks.length, 3);
  assert.deepEqual(builtTasks.map((task) => task.id), ["KIT-101", "KIT-102", "KIT-103"]);
  console.log("Pages preview verified: relative browser assets, demo data, and social metadata");
} catch (error) {
  await rm(pagesDirectory, { recursive: true, force: true });
  throw error;
}

const prompt = "[scope] Verify the native composer handoff.";
const insertedPrompts = [];
let evaluateCalls = 0;
const fakeCdp = {
  async send(method, params) {
    if (method === "Input.insertText") {
      insertedPrompts.push(params.text);
      return {};
    }
    if (method !== "Runtime.evaluate") throw new Error(`Unexpected CDP method: ${method}`);
    evaluateCalls += 1;
    if (evaluateCalls === 1) {
      return { result: { value: { ready: true, text: "Earlier draft" } } };
    }
    assert.ok(params.expression.includes(`=== ${JSON.stringify(prompt)}`));
    return { result: { value: true } };
  },
};
await prefillComposer(fakeCdp, prompt);
assert.deepEqual(insertedPrompts, [prompt]);
const sessionToken = "check-session-token-not-a-real-secret";
const injection = await buildInjectionSource({
  config,
  baseUrl: frameBaseUrl,
  authToken: sessionToken,
});
assert.match(injection, /Agent Tasks/);
assert.match(injection, /Review pull requests and issues/);
assert.match(injection, /native\.prepareTask/);
assert.ok(injection.includes(sessionToken), "Injection source must carry the per-session token");

const port = await freePort();
const dataDirectory = await mkdtemp(path.join(os.tmpdir(), "codex-sidebar-kit-check-"));
const serverEnvironment = {
  ...process.env,
  SIDEBAR_KIT_PORT: String(port),
  SIDEBAR_KIT_DATA_DIR: dataDirectory,
  SIDEBAR_KIT_TOKEN: sessionToken,
};
const startServer = () => spawn(process.execPath, [path.join(ROOT, "server/index.mjs")], {
  cwd: ROOT,
  env: serverEnvironment,
  stdio: ["ignore", "pipe", "pipe"],
});
const server = startServer();
let restartedServer = null;
try {
  await waitForUrl(`http://127.0.0.1:${port}/health`);
  const sandboxHeaders = {
    origin: "null",
    "x-sidebar-kit-token": sessionToken,
  };
  const liveConfig = await fetch(`http://127.0.0.1:${port}/api/config`, {
    headers: sandboxHeaders,
  }).then((response) => response.json());
  assert.equal(liveConfig.menus.length, 3);
  const before = await fetch(`http://127.0.0.1:${port}/api/tasks/KIT-101`, {
    headers: sandboxHeaders,
  }).then((response) => response.json());
  const moved = await fetch(`http://127.0.0.1:${port}/api/tasks/KIT-101/status`, {
    method: "POST",
    headers: { ...sandboxHeaders, "content-type": "application/json" },
    body: JSON.stringify({ status: "in_progress", threadId: "check-thread" }),
  }).then((response) => response.json());
  assert.equal(moved.task.status, "in_progress");
  assert.equal(moved.task.threadId, "check-thread");
  assert.equal(moved.task.version, before.task.version + 1);
  server.kill("SIGTERM");
  if (server.exitCode === null) await once(server, "exit");
  restartedServer = startServer();
  await waitForUrl(`http://127.0.0.1:${port}/health`);
  const persisted = await fetch(`http://127.0.0.1:${port}/api/tasks/KIT-101`).then((response) => response.json());
  assert.equal(persisted.task.status, "in_progress");
  assert.equal(persisted.task.threadId, "check-thread");
  const cli = spawnSync(process.execPath, [path.join(ROOT, "scripts/sidebarctl.mjs"), "task", "get", "KIT-101"], {
    env: { ...serverEnvironment, SIDEBAR_KIT_URL: `http://127.0.0.1:${port}` },
    encoding: "utf8",
  });
  assert.equal(cli.status, 0, cli.stderr || "sidebarctl failed");
  assert.equal(JSON.parse(cli.stdout).task.threadId, "check-thread");
  const evilOriginResponse = await fetch(`http://127.0.0.1:${port}/api/tasks`, {
    headers: { origin: "https://attacker.example" },
  });
  assert.equal(evilOriginResponse.status, 403);
  assert.equal(evilOriginResponse.headers.get("access-control-allow-origin"), null);
  const untrustedMutation = await fetch(`http://127.0.0.1:${port}/api/tasks/KIT-101/status`, {
    method: "POST",
    headers: { origin: "https://attacker.example", "content-type": "text/plain" },
    body: JSON.stringify({ status: "done" }),
  });
  assert.equal(untrustedMutation.status, 403);
  const unchanged = await fetch(`http://127.0.0.1:${port}/api/tasks/KIT-101`, {
    headers: sandboxHeaders,
  }).then((response) => response.json());
  assert.equal(unchanged.task.status, "in_progress");
  const sandboxWithoutToken = await fetch(`http://127.0.0.1:${port}/api/tasks`, {
    headers: { origin: "null" },
  });
  assert.equal(sandboxWithoutToken.status, 403);
  const sandboxWithWrongToken = await fetch(`http://127.0.0.1:${port}/api/tasks`, {
    headers: { origin: "null", "x-sidebar-kit-token": "wrong-token" },
  });
  assert.equal(sandboxWithWrongToken.status, 403);
  const sandboxModule = await fetch(`http://127.0.0.1:${port}/bridge.js`, {
    headers: { origin: "null" },
  });
  assert.equal(sandboxModule.status, 200);
  const preflight = await fetch(`http://127.0.0.1:${port}/api/tasks`, {
    method: "OPTIONS",
    headers: {
      origin: "null",
      "access-control-request-method": "GET",
      "access-control-request-headers": "x-sidebar-kit-token",
    },
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), "null");
  const evilPreflight = await fetch(`http://127.0.0.1:${port}/api/tasks`, {
    method: "OPTIONS",
    headers: { origin: "https://attacker.example", "access-control-request-method": "GET" },
  });
  assert.equal(evilPreflight.status, 403);
  await assertHostRejected(port);
  console.log("Direct path verified: config → 3 menus → authenticated browser bridge → local API → persistence");
} finally {
  if (server.exitCode === null) server.kill("SIGTERM");
  if (restartedServer?.exitCode === null) restartedServer.kill("SIGTERM");
  await rm(dataDirectory, { recursive: true, force: true });
  await rm(pagesDirectory, { recursive: true, force: true });
}

function assertHostRejected(port) {
  return new Promise((resolve, reject) => {
    const request = http.request({
      hostname: "127.0.0.1",
      port,
      path: "/api/tasks",
      headers: { host: "attacker.example" },
    }, (response) => {
      response.resume();
      if (response.statusCode === 403) resolve();
      else reject(new Error(`Expected host rejection, got HTTP ${response.statusCode}`));
    });
    request.once("error", reject);
    request.end();
  });
}

function freePort() {
  return new Promise((resolve, reject) => {
    const socket = net.createServer();
    socket.once("error", reject);
    socket.listen(0, "127.0.0.1", () => {
      const address = socket.address();
      socket.close(() => resolve(address.port));
    });
  });
}

async function waitForUrl(url) {
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`Timed out waiting for ${url}`);
}
