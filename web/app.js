import { apiFetch, codex, DEMO_TASKS_KEY } from "/bridge.js";

const app = document.querySelector("#app");
const demoMode = globalThis.__SIDEBAR_KIT_DEMO__ === true;
const memoryStorage = new Map();
let config;
let activeMenu = null;
let hostContext = null;
let renderedMenuId = null;
let renderedTasks = "";
let demoTaskState = null;

function initialMenuId() {
  const embeddedMenu = globalThis.__CODEX_SIDEBAR_BOOT__?.menuId;
  if (embeddedMenu) return embeddedMenu;
  const requested = new URLSearchParams(window.location.search).get("menu");
  if (requested) return requested;
  return window.location.pathname.split("/").filter(Boolean).at(-1) || "tasks";
}

let menuId = initialMenuId();

function storedValue(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return memoryStorage.get(key) || null;
  }
}

function storeValue(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    memoryStorage.set(key, value);
  }
}

function removeStoredValue(key) {
  try {
    localStorage.removeItem(key);
  } catch {
    memoryStorage.delete(key);
  }
  memoryStorage.delete(key);
}

const escapeHtml = (value) => String(value)
  .replaceAll("&", "&amp;")
  .replaceAll("<", "&lt;")
  .replaceAll(">", "&gt;")
  .replaceAll('"', "&quot;")
  .replaceAll("'", "&#039;");

function menuTabs(menu) {
  if (codex.embedded()) return "";
  return `
    <nav class="view-tabs" aria-label="Preview views">
      ${config.menus.map((candidate) => `
        <a
          href="?menu=${encodeURIComponent(candidate.id)}"
          data-switch-menu="${escapeHtml(candidate.id)}"
          ${candidate.id === menu.id ? 'aria-current="page"' : ""}
        >${escapeHtml(candidate.label)}</a>`).join("")}
    </nav>`;
}

function demoBanner() {
  if (!demoMode) return "";
  return `
    <aside class="preview-banner" aria-label="Preview boundary">
      <strong>Static browser demo</strong>
      <span>Sample tasks change only in this browser. Native Codex handoff is disabled here.</span>
    </aside>`;
}

function shell(content, menu) {
  const modeLabel = demoMode
    ? "Interactive preview"
    : codex.embedded() ? "Connected to Codex" : "Browser preview";
  return `
    <main class="shell">
      <header class="topbar">
        <div class="brand-lockup">
          <span class="brand-mark" aria-hidden="true">S</span>
          <div>
            <strong>${escapeHtml(menu.label)}</strong>
            <span>${escapeHtml(menu.description)}</span>
          </div>
        </div>
        <div class="topbar-actions">
          <span class="native-pill"><i></i>${modeLabel}</span>
          ${config.repositoryUrl
            ? `<a class="repository-button" href="${escapeHtml(config.repositoryUrl)}" target="_blank" rel="noreferrer">Repository <span>↗</span></a>`
            : ""}
        </div>
      </header>
      ${menuTabs(menu)}
      ${demoBanner()}
      ${content}
    </main>`;
}

function statusLabel(status) {
  return {
    todo: "Ready",
    in_progress: "Codex is working",
    in_review: "Needs review",
    done: "Done",
  }[status] || status;
}

function handoffPrompt(task) {
  return `[$sidebar-tasks] Process sidebar task ${task.id}. Read the task first, keep its status in sync, and return it for review when the work is verified.`;
}

async function copyText(value) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value);
      return;
    } catch {}
  }
  const field = document.createElement("textarea");
  field.value = value;
  field.setAttribute("readonly", "");
  field.style.position = "fixed";
  field.style.opacity = "0";
  document.body.append(field);
  field.select();
  const copied = document.execCommand("copy");
  field.remove();
  if (!copied) throw new Error("Clipboard access is unavailable");
}

function demoTaskActions(task) {
  const copyButton = `
    <button class="run-task copy-prompt" data-task-id="${escapeHtml(task.id)}">
      Copy handoff prompt <span>⧉</span>
    </button>`;
  if (task.status === "todo") {
    return `${copyButton}
      <button class="secondary simulate-task" data-task-id="${escapeHtml(task.id)}" data-next-status="in_progress">
        Simulate pickup <span>→</span>
      </button>`;
  }
  if (task.status === "in_progress") {
    return `${copyButton}
      <button class="secondary simulate-task" data-task-id="${escapeHtml(task.id)}" data-next-status="in_review">
        Simulate review result <span>→</span>
      </button>`;
  }
  return copyButton;
}

function nativeTaskActions(task) {
  return `
    ${task.status === "todo"
      ? `<button class="run-task" data-task-id="${escapeHtml(task.id)}">Open in native Codex <span>→</span></button>`
      : ""}
    ${task.threadId
      ? `<button class="open-thread secondary" data-thread-id="${escapeHtml(task.threadId)}">Open conversation</button>`
      : ""}`;
}

async function loadTasks() {
  if (demoMode && demoTaskState) return demoTaskState;
  const response = await apiFetch("/api/tasks");
  if (!response.ok) throw new Error(`Could not load tasks (HTTP ${response.status})`);
  const payload = await response.json();
  const tasks = Array.isArray(payload.tasks) ? payload.tasks : [];
  if (demoMode) demoTaskState = tasks;
  return tasks;
}

async function tasksView(menu) {
  const tasks = await loadTasks();
  const serializedTasks = JSON.stringify(tasks);
  if (renderedMenuId === menu.id && renderedTasks === serializedTasks) return;
  renderedMenuId = menu.id;
  renderedTasks = serializedTasks;
  const columns = ["todo", "in_progress", "in_review"];
  const board = columns.map((status) => `
    <section class="task-column">
      <div class="column-heading">
        <span>${statusLabel(status)}</span>
        <b>${tasks.filter((task) => task.status === status).length}</b>
      </div>
      <div class="task-stack">
        ${tasks.filter((task) => task.status === status).map((task) => `
          <article class="task-card" data-task-id="${escapeHtml(task.id)}">
            <div class="task-meta"><span>${escapeHtml(task.id)}</span><em>${escapeHtml(task.priority)}</em></div>
            <h3>${escapeHtml(task.title)}</h3>
            <p>${escapeHtml(task.description)}</p>
            ${task.comments.at(-1) ? `<blockquote>${escapeHtml(task.comments.at(-1))}</blockquote>` : ""}
            <div class="task-actions">
              ${demoMode ? demoTaskActions(task) : nativeTaskActions(task)}
            </div>
          </article>`).join("") || `<div class="empty-column">Nothing here yet</div>`}
      </div>
    </section>`).join("");

  const handoffPanel = demoMode
    ? `<div class="demo-handoff-note">
        <span>HANDOFF PROMPT</span>
        <p>The installed macOS app prepares this task in the native composer. Here you can copy the same prompt and simulate the returned status.</p>
      </div>`
    : `<div class="workspace-field">
        <label for="workspace">Workspace path</label>
        <input id="workspace" value="${escapeHtml(storedValue("sidebar-kit-workspace") || hostContext?.workspacePath || "")}" placeholder="/absolute/path/to/project" />
      </div>`;

  app.innerHTML = shell(`
    <section class="hero compact-hero">
      <div>
        <span class="eyebrow">NATIVE AGENT HANDOFF</span>
        <h1>Your workflow stays here.<br />The work happens in Codex.</h1>
      </div>
      ${handoffPanel}
    </section>
    ${demoMode ? `
      <section class="demo-toolbar">
        <span><strong>Sample state</strong> · stored only in this browser</span>
        <button id="reset-demo" type="button">Reset sample tasks</button>
      </section>` : ""}
    <section class="board">${board}</section>
  `, menu);

  document.querySelector("#workspace")?.addEventListener("change", (event) => {
    storeValue("sidebar-kit-workspace", event.target.value.trim());
  });

  document.querySelectorAll(".run-task:not(.copy-prompt)").forEach((button) => {
    button.addEventListener("click", async () => {
      const task = tasks.find((candidate) => candidate.id === button.dataset.taskId);
      const workspace = document.querySelector("#workspace")?.value.trim();
      if (!task) return;
      if (!workspace) {
        button.textContent = "Add a workspace path first";
        return;
      }
      storeValue("sidebar-kit-workspace", workspace);
      button.disabled = true;
      button.textContent = "Opening native Codex…";
      try {
        await codex.native.prepareTask({ workspace, prompt: handoffPrompt(task) });
      } catch (error) {
        button.disabled = false;
        button.textContent = error.message;
      }
    });
  });

  document.querySelectorAll(".copy-prompt").forEach((button) => {
    button.addEventListener("click", async () => {
      const task = tasks.find((candidate) => candidate.id === button.dataset.taskId);
      if (!task) return;
      button.disabled = true;
      const original = button.innerHTML;
      try {
        await copyText(handoffPrompt(task));
        button.textContent = "Prompt copied";
      } catch {
        button.textContent = "Clipboard unavailable";
      }
      window.setTimeout(() => {
        if (!button.isConnected) return;
        button.disabled = false;
        button.innerHTML = original;
      }, 1_800);
    });
  });

  document.querySelectorAll(".simulate-task").forEach((button) => {
    button.addEventListener("click", async () => {
      const nextStatus = button.dataset.nextStatus;
      if (!["in_progress", "in_review"].includes(nextStatus)) return;
      const nextTasks = tasks.map((task) => (
        task.id === button.dataset.taskId
          ? { ...task, status: nextStatus, version: task.version + 1 }
          : task
      ));
      demoTaskState = nextTasks;
      storeValue(DEMO_TASKS_KEY, JSON.stringify(nextTasks));
      renderedTasks = "";
      await render();
    });
  });

  document.querySelector("#reset-demo")?.addEventListener("click", async () => {
    removeStoredValue(DEMO_TASKS_KEY);
    demoTaskState = null;
    renderedTasks = "";
    await render();
  });

  document.querySelectorAll(".open-thread").forEach((button) => {
    button.addEventListener("click", () => {
      void codex.native.openThread(button.dataset.threadId);
    });
  });
}

function linksView(menu) {
  renderedMenuId = menu.id;
  renderedTasks = "";
  app.innerHTML = shell(`
    <section class="hero">
      <span class="eyebrow">YOUR WORKING SET</span>
      <h1>Keep the tools you use<br />within reach.</h1>
      <p>Open the references and local tools that belong to this workflow.</p>
    </section>
    <section class="link-grid">
      ${menu.links.map((link, index) => `
        <a href="${escapeHtml(link.url)}" target="_blank" rel="noreferrer" class="link-card">
          <span class="link-number">0${index + 1}</span>
          <div><h2>${escapeHtml(link.name)}</h2><p>${escapeHtml(link.description)}</p></div>
          <b>↗</b>
        </a>`).join("")}
    </section>
  `, menu);
}

function docsView(menu) {
  renderedMenuId = menu.id;
  renderedTasks = "";
  app.innerHTML = shell(`
    <section class="hero docs-hero">
      <span class="eyebrow">STARTER ARCHITECTURE</span>
      <h1>One config turns into<br />multiple Codex menus.</h1>
      <p>Keep UI, native handoff, and agent instructions separate so every layer stays replaceable.</p>
    </section>
    <section class="architecture">
      <article><span>01</span><h2>Menu config</h2><p>Declare labels, routes, icons, and capabilities in one file.</p><code>sidebar.config.mjs</code></article>
      <article><span>02</span><h2>Native bridge</h2><p>Prepare work in the Codex App instead of running a hidden CLI agent.</p><code>native.prepareTask()</code></article>
      <article><span>03</span><h2>Skill sync</h2><p>The native agent reads and updates your app through a small local CLI.</p><code>sidebarctl task move</code></article>
    </section>
  `, menu);
}

async function render() {
  config = await apiFetch("/api/config").then((response) => response.json());
  const menu = config.menus.find((candidate) => candidate.id === menuId) || config.menus[0];
  menuId = menu.id;
  activeMenu = menu;
  if (codex.embedded()) {
    try {
      hostContext = await codex.context.get();
    } catch {}
  }
  const views = { tasks: tasksView, links: linksView, docs: docsView };
  return views[menu.view](menu);
}

document.addEventListener("click", (event) => {
  const link = event.target.closest("[data-switch-menu]");
  if (!link || codex.embedded()) return;
  event.preventDefault();
  menuId = link.dataset.switchMenu;
  const url = new URL(window.location.href);
  url.searchParams.set("menu", menuId);
  window.history.replaceState(null, "", url);
  renderedMenuId = null;
  renderedTasks = "";
  void render().catch((error) => {
    app.innerHTML = `<pre class="fatal-error">${escapeHtml(error.stack || error.message)}</pre>`;
  });
});

render().catch((error) => {
  app.innerHTML = `<pre class="fatal-error">${escapeHtml(error.stack || error.message)}</pre>`;
});

let refreshing = false;
window.setInterval(() => {
  if (
    demoMode
    || activeMenu?.id !== "tasks"
    || document.hidden
    || refreshing
    || document.activeElement?.id === "workspace"
  ) return;
  refreshing = true;
  void render().catch(() => {}).finally(() => {
    refreshing = false;
  });
}, 2_000);
