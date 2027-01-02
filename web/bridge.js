const CHANNEL = "codex-sidebar-kit/v1";
const pending = new Map();
const contextListeners = new Set();
export const DEMO_TASKS_KEY = "codex-sidebar-kit-demo-tasks-v1";

function isTaskList(value) {
  return Array.isArray(value) && value.every((task) => (
    task
    && typeof task.id === "string"
    && typeof task.title === "string"
    && ["todo", "in_progress", "in_review", "done"].includes(task.status)
    && Number.isSafeInteger(task.version)
    && Array.isArray(task.comments)
  ));
}

async function demoApi(input, init) {
  const method = (init.method || "GET").toUpperCase();
  const pathname = new URL(String(input), import.meta.url).pathname;
  const headers = { "content-type": "application/json; charset=utf-8" };
  if (method === "GET" && pathname.endsWith("/api/config")) {
    return fetch(new URL("./demo/config.json", import.meta.url));
  }
  if (method === "GET" && pathname.endsWith("/api/tasks")) {
    try {
      const saved = JSON.parse(localStorage.getItem(DEMO_TASKS_KEY) || "null");
      if (isTaskList(saved)) {
        return new Response(JSON.stringify({ tasks: saved }), { status: 200, headers });
      }
    } catch {}
    const response = await fetch(new URL("./demo/tasks.json", import.meta.url));
    if (!response.ok) return response;
    const tasks = await response.json();
    return new Response(JSON.stringify({ tasks }), { status: 200, headers });
  }
  return new Response(JSON.stringify({ error: "This static preview exposes sample data only." }), {
    status: 404,
    headers,
  });
}

export function apiFetch(input, init = {}) {
  if (globalThis.__SIDEBAR_KIT_DEMO__ === true) return demoApi(input, init);
  const authToken = globalThis.__CODEX_SIDEBAR_BOOT__?.authToken;
  const headers = new Headers(init.headers);
  if (authToken) headers.set("x-sidebar-kit-token", authToken);
  return fetch(input, { ...init, headers });
}

function embedded() {
  return window.parent !== window;
}

function request(method, params = {}) {
  if (!embedded()) {
    return Promise.reject(new Error("Open this page inside Codex Desktop to use the native bridge."));
  }
  const id = crypto.randomUUID();
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      pending.delete(id);
      reject(new Error("Codex Desktop did not respond."));
    }, 10_000);
    pending.set(id, { resolve, reject, timer });
    window.parent.postMessage({ channel: CHANNEL, type: "request", id, method, params }, "*");
  });
}

window.addEventListener("message", (event) => {
  if (event.source !== window.parent) return;
  const message = event.data;
  if (!message || message.channel !== CHANNEL) return;
  if (message.type === "response" && pending.has(message.id)) {
    const record = pending.get(message.id);
    pending.delete(message.id);
    window.clearTimeout(record.timer);
    if (message.error) record.reject(new Error(message.error));
    else record.resolve(message.result);
  }
  if (message.type === "context") {
    for (const listener of contextListeners) listener(message.context);
  }
});

export const codex = {
  embedded,
  context: {
    get: () => request("context.get"),
    subscribe(listener) {
      contextListeners.add(listener);
      return () => contextListeners.delete(listener);
    },
  },
  native: {
    prepareTask: ({ workspace, prompt }) => request("native.prepareTask", { workspace, prompt }),
    openThread: (threadId) => request("native.openThread", { threadId }),
  },
};
