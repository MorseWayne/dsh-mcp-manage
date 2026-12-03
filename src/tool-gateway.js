import { readFileSync } from "node:fs";
import { join } from "node:path";
import { officialConnectors } from "./connectors.js";

const LOADER_NAME_RE = /^mcp__([A-Za-z0-9_-]{1,32})__load_tools$/;
const PUBLIC_TOOL_RE = /^mcp__([A-Za-z0-9_-]{1,32})__(.+)$/;
const DEFAULT_LIMIT = 15;
const MAX_LIMIT = 30;
const MAX_SUMMARY_CHARS = 88;
const MAX_KEYWORDS = 8;

const STOP_WORDS = new Set([
  "get",
  "set",
  "list",
  "create",
  "update",
  "delete",
  "remove",
  "add",
  "patch",
  "put",
  "post",
  "find",
  "search",
  "query",
  "fetch",
  "read",
  "write",
  "execute",
  "run",
  "call",
  "generate",
  "check",
  "view",
  "show",
  "by",
  "to",
  "of",
  "in",
  "for",
  "from",
  "with",
  "and",
  "or",
  "the",
  "a",
  "an",
  "all",
  "my",
  "v1",
  "v2",
  "v3",
  "v4",
  "app",
  "old",
  "new",
  "current",
  "builtin",
  "natural",
  "language",
  "text",
  "data",
  "info",
  "item",
  "items",
]);

export const MCP_SEARCH_TOOL_NAME = "mcp_search";
export const MCP_SEARCH_SECTION = "mcp-desk:servers";

function cleanText(text) {
  return String(text ?? "")
    .replace(/\*\*/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function truncate(text, max) {
  if (text.length <= max) return text;
  let end = max - 3;
  const code = text.charCodeAt(end - 1);
  if (code >= 0xd800 && code <= 0xdbff) end -= 1;
  return text.slice(0, end) + "...";
}

export function isOnDemandLoaderTool(definition) {
  if (!definition || typeof definition.name !== "string") return null;
  const match = LOADER_NAME_RE.exec(definition.name);
  if (!match) return null;
  const serverName = match[1];
  if (
    definition.guidance?.section !== `mcp:${serverName}:tools` ||
    typeof definition.guidance?.text !== "function"
  ) {
    return null;
  }
  return serverName;
}

export function parseLoaderCatalog(text) {
  if (typeof text !== "string" || !text.trim()) return [];
  const tools = [];
  for (const rawLine of text.split("\n")) {
    if (!rawLine.startsWith("- ")) continue;
    const body = rawLine.slice(2);
    const sep = body.indexOf(": ");
    if (sep === -1) {
      const name = body.trim();
      if (name) tools.push({ name, summary: "" });
    } else {
      const name = body.slice(0, sep).trim();
      const summary = cleanText(body.slice(sep + 2));
      if (name) tools.push({ name, summary });
    }
  }
  return tools;
}

export function summarizeServerTools(serverName, tools) {
  if (!tools.length) return "";
  if (tools.length === 1) {
    const only = tools[0];
    const desc = only.summary
      ? `: ${truncate(only.summary, MAX_SUMMARY_CHARS)}`
      : "";
    return `- \`${serverName}\` (1 tool: \`${only.name}\`)${desc}`;
  }
  const counts = new Map();
  const order = new Map();
  let seq = 0;
  for (const tool of tools) {
    const parts = tool.name
      .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
      .toLowerCase()
      .split(/[^a-z0-9\u4e00-\u9fff]+/)
      .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
    const seenInTool = new Set();
    for (const part of parts) {
      if (seenInTool.has(part)) continue;
      seenInTool.add(part);
      counts.set(part, (counts.get(part) ?? 0) + 1);
      if (!order.has(part)) order.set(part, seq++);
    }
  }
  const keywords = [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || order.get(a[0]) - order.get(b[0]))
    .slice(0, MAX_KEYWORDS)
    .map(([word]) => word);
  const hint = keywords.length
    ? `: ${truncate(keywords.join(", "), MAX_SUMMARY_CHARS)}`
    : "";
  return `- \`${serverName}\` (${tools.length} tools)${hint}`;
}

function tokenizeQuery(query) {
  return cleanText(query)
    .toLowerCase()
    .split(/[\s,;:./\\|_-]+/)
    .filter(Boolean);
}

function scoreTool(serverName, tool, fullQuery, tokens) {
  const sLower = serverName.toLowerCase();
  const nLower = tool.name.toLowerCase();
  const dLower = tool.summary.toLowerCase();
  const combined = `${sLower}:${nLower}`;

  if (!fullQuery) return 1;
  let score = 0;
  if (nLower === fullQuery || combined === fullQuery) score += 120;
  else if (nLower.includes(fullQuery)) score += 60;
  else if (sLower === fullQuery) score += 45;
  else if (sLower.includes(fullQuery)) score += 25;
  else if (dLower.includes(fullQuery)) score += 20;

  let matchedTokens = 0;
  for (const token of tokens) {
    let hit = false;
    if (nLower === token) {
      score += 30;
      hit = true;
    } else if (nLower.includes(token)) {
      score += 18;
      hit = true;
    }
    if (sLower.includes(token)) {
      score += 12;
      hit = true;
    }
    if (dLower.includes(token)) {
      score += 6;
      hit = true;
    }
    if (hit) matchedTokens += 1;
  }

  if (tokens.length > 1 && matchedTokens === tokens.length) {
    score += 25;
  }
  return score;
}

export function hasOfficialConnectorsConflict(ctx) {
  try {
    const manifest = JSON.parse(
      readFileSync(join(ctx.profileContext.dir, "package.json"), "utf8"),
    );
    if (manifest.dsh?.profile?.bundles?.includes(officialConnectors)) {
      return true;
    }
  } catch {}
  return ctx.configEditor
    .entries()
    .some(
      (row) =>
        row.options.name === officialConnectors &&
        row.options.id !== "mcp-desk-connectors" &&
        !row.disabled,
    );
}

export function createToolGateway(realTools, options = {}) {
  const passthrough = options.passthrough === true;
  const servers = new Map();
  const scopeToAgent = new WeakMap();
  let loadingAgent = null;
  let loadQueue = Promise.resolve();

  function runSerializedLoad(agent, fn) {
    const task = loadQueue.then(async () => {
      loadingAgent = agent;
      try {
        return await fn();
      } finally {
        loadingAgent = null;
      }
    });
    loadQueue = task.then(
      () => undefined,
      () => undefined,
    );
    return task;
  }

  function snapshotServers() {
    const list = [];
    for (const [serverName, entry] of servers) {
      let text = "";
      try {
        text = entry.loaderTool.guidance.text() ?? "";
      } catch {}
      const tools = parseLoaderCatalog(text);
      if (tools.length === 0) continue;
      list.push({ serverName, entry, tools });
    }
    list.sort((a, b) => (a.serverName < b.serverName ? -1 : 1));
    return list;
  }

  function serverCatalogText() {
    const list = snapshotServers();
    if (list.length === 0) return "";
    const lines = list.map(({ serverName, tools }) =>
      summarizeServerTools(serverName, tools),
    );
    return [
      "### On-demand MCP servers",
      `These MCP servers' tools are not in your tool list yet. Use \`${MCP_SEARCH_TOOL_NAME}\` to search by keyword/server and load only the tools you need.`,
      lines.join("\n"),
    ].join("\n\n");
  }

  function parseSelector(rawSelector, defaultServer) {
    const value = String(rawSelector ?? "").trim();
    if (!value) {
      throw new Error("Tool selector must be a non-empty string.");
    }
    const colon = value.indexOf(":");
    if (colon !== -1) {
      const serverName = value.slice(0, colon).trim();
      const toolName = value.slice(colon + 1).trim();
      if (!serverName || !toolName) {
        throw new Error(
          `Invalid tool selector "${value}"; expected "<server>:<tool>".`,
        );
      }
      return { serverName, toolName };
    }
    const pub = PUBLIC_TOOL_RE.exec(value);
    if (pub) {
      return { serverName: pub[1], toolName: pub[2] };
    }
    if (defaultServer) {
      return { serverName: defaultServer, toolName: value };
    }
    throw new Error(
      `Tool selector "${value}" must include a server prefix ("<server>:<tool>") or pass the "server" parameter.`,
    );
  }

  async function executeSearch(args, exec) {
    const input = args && typeof args === "object" ? args : {};
    const query = typeof input.query === "string" ? cleanText(input.query) : "";
    const serverFilter =
      typeof input.server === "string" ? input.server.trim() : "";
    const loadList = Array.isArray(input.load) ? input.load : [];
    const rawLimit =
      typeof input.limit === "number" && Number.isInteger(input.limit)
        ? input.limit
        : DEFAULT_LIMIT;
    const limit = Math.max(1, Math.min(MAX_LIMIT, rawLimit));

    const online = snapshotServers();
    const byServer = new Map(online.map((s) => [s.serverName, s]));
    const availableNames = online.map((s) => s.serverName);

    if (serverFilter && !byServer.has(serverFilter)) {
      const hint = availableNames.length
        ? `Connected servers: ${availableNames.join(", ")}.`
        : "No on-demand MCP servers are currently connected.";
      throw new Error(
        `MCP server "${serverFilter}" is not currently connected. ${hint}`,
      );
    }

    const sections = [];

    if (loadList.length > 0) {
      if (!exec?.agent) {
        throw new Error(
          `${MCP_SEARCH_TOOL_NAME} load requires an active agent.`,
        );
      }
      const grouped = new Map();
      for (const selector of loadList) {
        const { serverName, toolName } = parseSelector(selector, serverFilter);
        const target = byServer.get(serverName);
        if (!target) {
          const hint = availableNames.length
            ? `Connected servers: ${availableNames.join(", ")}.`
            : "No on-demand MCP servers are currently connected.";
          throw new Error(
            `MCP server "${serverName}" is not currently connected. ${hint}`,
          );
        }
        if (!target.tools.some((t) => t.name === toolName)) {
          throw new Error(
            `MCP server "${serverName}" does not offer tool "${toolName}". Search with mcp_search({ server: "${serverName}" }) to inspect valid tool names.`,
          );
        }
        let set = grouped.get(serverName);
        if (!set) {
          set = new Set();
          grouped.set(serverName, set);
        }
        set.add(toolName);
      }

      const loadOutputs = [];
      for (const [serverName, toolSet] of grouped) {
        const target = byServer.get(serverName);
        const result = await runSerializedLoad(exec.agent, () =>
          target.entry.loaderTool.execute({ tools: [...toolSet] }, exec),
        );
        if (typeof result === "string" && result.trim()) {
          loadOutputs.push(result.trim());
        }
      }
      if (loadOutputs.length > 0) sections.push(loadOutputs.join("\n"));
    }

    const shouldSearch =
      query.length > 0 || (loadList.length === 0 && serverFilter.length > 0);
    const shouldListServers =
      loadList.length === 0 && query.length === 0 && serverFilter.length === 0;

    if (shouldListServers) {
      if (online.length === 0) {
        sections.push("No on-demand MCP servers are currently connected.");
      } else {
        sections.push(
          [
            `Connected on-demand MCP servers (${online.length}):`,
            ...online.map(({ serverName, tools }) =>
              summarizeServerTools(serverName, tools),
            ),
            `Pass { server } or { query } to list/search tools, or { load: ["<server>:<tool>"] } to load them.`,
          ].join("\n"),
        );
      }
    } else if (shouldSearch) {
      const pool = serverFilter ? [byServer.get(serverFilter)] : online;
      const fullQuery = query.toLowerCase();
      const tokens = tokenizeQuery(query);
      const matches = [];
      for (const { serverName, tools } of pool) {
        for (const tool of tools) {
          const score = scoreTool(serverName, tool, fullQuery, tokens);
          if (score > 0) matches.push({ serverName, tool, score });
        }
      }
      matches.sort(
        (a, b) =>
          b.score - a.score ||
          (a.serverName < b.serverName
            ? -1
            : a.serverName > b.serverName
              ? 1
              : a.tool.name < b.tool.name
                ? -1
                : 1),
      );

      if (matches.length === 0) {
        sections.push(
          serverFilter
            ? `No tools matched "${query}" on server "${serverFilter}".`
            : `No tools matched "${query}" across ${online.length} connected MCP server(s).`,
        );
      } else {
        const shown = matches.slice(0, limit);
        const lines = shown.map(({ serverName, tool }) => {
          const desc = tool.summary ? ` — ${tool.summary}` : "";
          return `- ${serverName}:${tool.name}${desc}`;
        });
        const header =
          shown.length < matches.length
            ? `Showing ${shown.length} of ${matches.length} matching tools (narrow with query or server):`
            : `Found ${matches.length} matching tool${matches.length === 1 ? "" : "s"}:`;
        sections.push(
          [
            header,
            ...lines,
            `Load needed tools with ${MCP_SEARCH_TOOL_NAME}({ load: ["<server>:<tool>"] }).`,
          ].join("\n"),
        );
      }
    }

    return sections.join("\n\n");
  }

  const searchTool = {
    name: MCP_SEARCH_TOOL_NAME,
    description:
      "Search across connected on-demand MCP servers and load selected tools into your tool list.",
    guidance: {
      section: MCP_SEARCH_SECTION,
      order: "MCP_SERVERS",
      text: () => serverCatalogText(),
    },
    parameters: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description:
            "Keywords to search server names, tool names, and descriptions.",
        },
        server: {
          type: "string",
          description:
            "Exact MCP server name to restrict search/listing or qualify bare tool names in load.",
        },
        load: {
          type: "array",
          items: { type: "string" },
          description:
            'Tool selectors to load into your tool list: "<server>:<tool>" (or bare "<tool>" when server is set).',
        },
        limit: {
          type: "integer",
          description: "Maximum search results to return (default 15, max 30).",
        },
      },
      additionalProperties: false,
    },
    output: {
      schema: { type: "string" },
      render: (_args, value) => [{ type: "text", text: value }],
    },
    isConcurrencySafe: (args) =>
      !(Array.isArray(args?.load) && args.load.length > 0),
    execute: (args, exec) => executeSearch(args, exec),
  };

  function registerFromIsolated(callerCtx, definition) {
    const loaderServer = isOnDemandLoaderTool(definition);
    if (loaderServer !== null) {
      if (passthrough) {
        const wrapped = {
          ...definition,
          execute: (args, exec) =>
            runSerializedLoad(exec?.agent ?? null, () =>
              definition.execute(args, exec),
            ),
        };
        return realTools.register(wrapped);
      }
      const entry = { serverName: loaderServer, loaderTool: definition };
      servers.set(loaderServer, entry);
      return () => {
        if (servers.get(loaderServer) === entry) {
          servers.delete(loaderServer);
        }
      };
    }

    const agent =
      loadingAgent ?? (callerCtx ? scopeToAgent.get(callerCtx) : undefined);
    if (agent) {
      if (callerCtx) scopeToAgent.set(callerCtx, agent);
      const targetTools = agent.ctx?.tools;
      if (!targetTools || typeof targetTools.register !== "function") {
        throw new Error(
          `Cannot register loaded MCP tool "${definition.name}": agent tool registry unavailable.`,
        );
      }
      return targetTools.register(definition);
    }

    // Eager MCP servers (or any non-loader unscoped tools) pass straight through.
    return realTools.register(definition);
  }

  return {
    passthrough,
    searchTool,
    serverCatalogText,
    registerFromIsolated,
    snapshotServers,
  };
}

export const name = "dsh-mcp-manage-tool-hub";
export const inject = ["tools", "configEditor", "profileContext"];

export function apply(ctx) {
  const conflict = hasOfficialConnectorsConflict(ctx);
  const gateway = createToolGateway(ctx.tools, { passthrough: conflict });
  ctx.provide("mcpDeskToolHub", gateway);
  if (conflict) {
    let resuming = false;
    const resume = () => {
      if (resuming || hasOfficialConnectorsConflict(ctx)) return;
      resuming = true;
      void ctx.fiber.restart().catch((error) => ctx.logger.warn(error));
    };
    ctx.on("app-boot/config-reload", resume);
    ctx.on("plugin-manager/changed", resume);
    return;
  }
  ctx.effect(
    () => ctx.tools.register(gateway.searchTool),
    "mcp-desk:mcp_search",
  );
}
