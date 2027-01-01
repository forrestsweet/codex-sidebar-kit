export default {
  appId: "codex-sidebar-kit-demo",
  name: "Codex Sidebar Kit",
  sectionLabel: "My Workspace",
  repositoryUrl: "https://github.com/forrestsweet/codex-sidebar-kit",
  menus: [
    {
      id: "tasks",
      label: "Agent Tasks",
      description: "Send structured work to a native Codex task.",
      icon: "check-square",
      path: "/app/tasks",
      view: "tasks",
      capabilities: ["context", "native-task", "open-thread"],
      skill: "skills/sidebar-tasks",
    },
    {
      id: "links",
      label: "Quick Links",
      description: "Keep the tools you use every day one click away.",
      icon: "link",
      path: "/app/links",
      view: "links",
      capabilities: ["context"],
      links: [
        {
          name: "GitHub",
          description: "Review pull requests and issues",
          url: "https://github.com",
        },
        {
          name: "OpenAI Docs",
          description: "Codex, Skills, and Automation guidance",
          url: "https://developers.openai.com",
        },
        {
          name: "Local App",
          description: "Your internal dashboard or tool",
          url: "http://127.0.0.1:3000",
        },
      ],
    },
    {
      id: "docs",
      label: "Project Guide",
      description: "Turn project context into clear next actions.",
      icon: "book-open",
      path: "/app/docs",
      view: "docs",
      capabilities: ["context", "native-task"],
      skill: "skills/sidebar-tasks",
    },
  ],
};
