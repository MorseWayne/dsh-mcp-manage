import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { runInNewContext } from "node:vm";

function createMiniReact() {
  const Fragment = Symbol("Fragment");
  const instances = new Map();
  let current = null;
  let hookIdx = 0;
  let idSeq = 0;
  let rootFn = null;
  let rootTree = null;
  let pendingEffects = [];
  let dirty = false;

  function depsChanged(prev, next) {
    if (!prev || !next) return true;
    if (prev.length !== next.length) return true;
    return next.some((v, i) => !Object.is(v, prev[i]));
  }

  function createElement(type, props, ...children) {
    const flat = [];
    const push = (c) => {
      if (Array.isArray(c)) c.forEach(push);
      else if (c !== null && c !== undefined && c !== false && c !== true)
        flat.push(c);
    };
    push(children);
    return {
      type,
      props: { ...(props || {}), children: flat },
      children: flat,
    };
  }

  function useState(initial) {
    const inst = current;
    const idx = hookIdx++;
    if (!(idx in inst.hooks)) {
      inst.hooks[idx] = typeof initial === "function" ? initial() : initial;
    }
    const setState = (next) => {
      const prev = inst.hooks[idx];
      const val = typeof next === "function" ? next(prev) : next;
      if (!Object.is(prev, val)) {
        inst.hooks[idx] = val;
        dirty = true;
      }
    };
    return [inst.hooks[idx], setState];
  }

  function useRef(initial) {
    const inst = current;
    const idx = hookIdx++;
    if (!(idx in inst.hooks)) inst.hooks[idx] = { current: initial };
    return inst.hooks[idx];
  }

  function useId() {
    const inst = current;
    const idx = hookIdx++;
    if (!(idx in inst.hooks)) inst.hooks[idx] = `r${++idSeq}`;
    return inst.hooks[idx];
  }

  function useEffect(fn, deps) {
    const inst = current;
    const idx = hookIdx++;
    const prev = inst.hooks[idx];
    if (!prev || depsChanged(prev.deps, deps)) {
      inst.hooks[idx] = { deps, cleanup: prev?.cleanup };
      pendingEffects.push({ inst, idx, fn });
    }
  }

  function expand(node, path, visited) {
    if (node === null || node === undefined || typeof node !== "object")
      return node;
    if (Array.isArray(node))
      return node.map((c, i) => expand(c, `${path}[${i}]`, visited));
    if (node.type === Fragment) {
      return {
        type: Fragment,
        props: node.props,
        children: node.children.map((c, i) =>
          expand(c, `${path}.f${i}`, visited),
        ),
      };
    }
    if (typeof node.type === "function") {
      const keyPart = node.props?.key !== undefined ? `#${node.props.key}` : "";
      const instPath = `${path}/${node.type.name || "anon"}${keyPart}`;
      visited.add(instPath);
      let inst = instances.get(instPath);
      if (!inst || inst.type !== node.type) {
        if (inst) {
          for (const h of inst.hooks) {
            if (h && typeof h.cleanup === "function") h.cleanup();
          }
        }
        inst = { type: node.type, hooks: [] };
        instances.set(instPath, inst);
      }
      const prevCurrent = current;
      const prevHookIdx = hookIdx;
      current = inst;
      hookIdx = 0;
      let rendered;
      try {
        rendered = node.type(node.props);
      } finally {
        current = prevCurrent;
        hookIdx = prevHookIdx;
      }
      return {
        type: node.type,
        props: node.props,
        children: [expand(rendered, instPath, visited)].filter(
          (x) => x !== null && x !== undefined && x !== false && x !== true,
        ),
      };
    }
    return {
      type: node.type,
      props: node.props,
      children: node.children.map((c, i) => {
        const keyPart =
          c && typeof c === "object" && c.props?.key !== undefined
            ? `#${c.props.key}`
            : `[${i}]`;
        return expand(c, `${path}.${String(node.type)}${keyPart}`, visited);
      }),
    };
  }

  function commit() {
    dirty = false;
    pendingEffects = [];
    const visited = new Set();
    rootTree = expand(rootFn(), "root", visited);
    for (const [p, inst] of [...instances.entries()]) {
      if (!visited.has(p)) {
        for (const h of inst.hooks) {
          if (h && typeof h.cleanup === "function") h.cleanup();
        }
        instances.delete(p);
      }
    }
    const effects = pendingEffects;
    pendingEffects = [];
    for (const { inst, idx, fn } of effects) {
      if (typeof inst.hooks[idx]?.cleanup === "function") {
        inst.hooks[idx].cleanup();
      }
      const cleanup = fn();
      if (inst.hooks[idx]) inst.hooks[idx].cleanup = cleanup;
    }
    return rootTree;
  }

  function mount(fn) {
    rootFn = fn;
    commit();
    return {
      get tree() {
        return rootTree;
      },
      async flush(rounds = 6) {
        for (let i = 0; i < rounds; i++) {
          await new Promise((r) => setImmediate(r));
          if (dirty) commit();
        }
        return rootTree;
      },
      rerender() {
        return commit();
      },
      unmount() {
        for (const inst of instances.values()) {
          for (const h of inst.hooks) {
            if (h && typeof h.cleanup === "function") h.cleanup();
          }
        }
        instances.clear();
      },
    };
  }

  return {
    React: { createElement, Fragment, useEffect, useState, useRef, useId },
    mount,
  };
}

function textOf(node) {
  if (node === null || node === undefined || typeof node === "boolean")
    return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (typeof node === "object") {
    const parts = [];
    if (node.props?.title && node.type?.name === "Modal")
      parts.push(node.props.title);
    if (node.children) parts.push(...node.children.map(textOf));
    return parts.join("");
  }
  return "";
}

function findAll(node, pred, out = []) {
  if (!node || typeof node !== "object") return out;
  if (Array.isArray(node)) {
    for (const item of node) findAll(item, pred, out);
    return out;
  }
  if (pred(node)) out.push(node);
  if (node.children) {
    for (const child of node.children) findAll(child, pred, out);
  }
  return out;
}

function createPrimitives(R) {
  const h = R.createElement;
  const Button = (props) =>
    h("button", { type: "button", ...props }, props.children);
  const Input = (props) => h("input", props);
  const Modal = (props) =>
    props.open
      ? h(
          "div",
          { role: "dialog", "aria-label": props.title, ...props },
          props.children,
        )
      : null;
  const Switch = (props) =>
    h("input", {
      type: "checkbox",
      role: "switch",
      "aria-label": props.label,
      checked: props.checked,
      disabled: props.disabled,
      onChange: props.onChange,
    });
  const SegmentedControl = (props) =>
    h(
      "div",
      { role: "tablist", "aria-label": props.label },
      (props.options || []).map((opt) =>
        h(
          "button",
          {
            key: opt.value,
            role: "tab",
            "aria-selected": props.value === opt.value,
            disabled: props.disabled,
            onClick: () => props.onChange?.(opt.value),
          },
          opt.label,
        ),
      ),
    );
  const Icon = () => h("span", { "aria-hidden": true });
  return {
    Button,
    Input,
    Modal,
    Switch,
    SegmentedControl,
    PluginArtworkDefault: Icon,
    IconSettingsOutlineRegular: Icon,
    IconRefreshOutlineRegular: Icon,
    IconPlusOutlineRegular: Icon,
    IconDownloadOutlineRegular: Icon,
    IconFolderOpenOutlineRegular: Icon,
    IconChevronLeftOutlineRegular: Icon,
  };
}

async function loadClient({ lang = "zh", apiHandler = async () => ({}) } = {}) {
  const manifest = JSON.parse(
    await readFile(new URL("../package.json", import.meta.url), "utf8"),
  );
  const source = await readFile(
    new URL("../client.js", import.meta.url),
    "utf8",
  );
  const mini = createMiniReact();
  const primitives = createPrimitives(mini.React);
  const slots = new Map();
  const locales = new Map();
  const requests = [];
  const confirmCalls = [];
  let confirmResult = true;

  const sandbox = {
    URL,
    AbortController,
    setInterval: () => 1,
    clearInterval: () => {},
    document: { baseURI: "https://dsh.local/", hidden: false },
    window: {
      __ModuleLoader__: null,
      addEventListener() {},
      removeEventListener() {},
      confirm(msg) {
        confirmCalls.push(msg);
        return confirmResult;
      },
    },
    fetch: async (url, init) => {
      const body = JSON.parse(init.body);
      requests.push({ url: String(url), body });
      const res = await apiHandler(body);
      const status = res?.__status ?? 200;
      const data = res?.__status ? res.body : res;
      return {
        ok: status >= 200 && status < 300,
        status,
        async json() {
          return data;
        },
      };
    },
  };

  sandbox.window.__ModuleLoader__ = {
    load({ id, factory }) {
      assert.equal(id, manifest.name);
      factory((name) => {
        if (name === "react") return mini.React;
        if (name === "@deepseek-ai/dsh-client-ui-primitives/client")
          return primitives;
        throw new Error(`Unexpected require: ${name}`);
      }).apply({
        effect: (fn) => fn(),
        locale: {
          register(ns, dicts) {
            locales.set(ns, dicts);
          },
          bind(ns) {
            return (key) => locales.get(ns)?.[lang]?.[key] ?? key;
          },
        },
        slots: {
          inject: (owner, register) => {
            register();
            assert.ok(slots.has(owner));
          },
          register: (options, panel) =>
            slots.set(options.name, { options, panel }),
        },
      });
    },
  };

  runInNewContext(source, sandbox);

  return {
    manifest,
    slots,
    locales,
    requests,
    confirmCalls,
    setConfirmResult(v) {
      confirmResult = v;
    },
    React: mini.React,
    mount: mini.mount,
  };
}

test("slots, package.json manifest, and zh/en dictionaries align with v2.0", async () => {
  const { manifest, slots, locales } = await loadClient();

  assert.equal(manifest.engines.dsh, ">=0.3.0-rc.4");
  assert.equal(
    manifest.dependencies["@modelcontextprotocol/client"],
    undefined,
  );

  const zhMeta = JSON.parse(
    await readFile(new URL("../locale/zh.json", import.meta.url), "utf8"),
  );
  const enMeta = JSON.parse(
    await readFile(new URL("../locale/en.json", import.meta.url), "utf8"),
  );
  assert.ok(zhMeta.meta.title && zhMeta.meta.description);
  assert.ok(enMeta.meta.title && enMeta.meta.description);

  const details = slots.get("plugins.bundle.config"),
    settings = slots.get("settings.section"),
    actions = slots.get("connectors.actions"),
    tab = slots.get("plugins.tab");

  assert.equal(details.options.key, manifest.name);
  assert.equal(settings.options.id, "mcp-desk");
  assert.equal(typeof details.panel, "function");
  assert.equal(details.panel, settings.panel);
  assert.equal(actions.options.id, "mcp-desk-managed");
  assert.equal(typeof actions.panel, "function");
  assert.equal(tab.options.id, "dsh-mcp-manage-codex");
  assert.equal(typeof tab.panel, "function");

  const { zh, en } = locales.get("mcpDesk");
  assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort());
  assert.equal(zh.diagnostics, "运行诊断 / 远程授权");
  assert.equal(en.diagnostics, "Diagnostics & OAuth");
  assert.equal(zh.import, "从 Codex 导入");
  assert.equal(en.import, "Import from Codex");
  assert.match(zh.importTip, /OAuth/);
  assert.match(zh.importTip, /Skills/);
  assert.match(en.importTip, /secrets/i);
  assert.match(en.importTip, /OAuth/);
  assert.match(en.importTip, /Skills/);
  // Ensure no Claude Code UI strings exist
  for (const dict of [zh, en]) {
    for (const val of Object.values(dict)) {
      assert.doesNotMatch(val, /claude/i);
    }
  }
});

test("connectors.actions renders distinct top-bar buttons and opens dialogs", async () => {
  const env = await loadClient({
    lang: "zh",
    apiHandler: async (b) => {
      if (b.action === "list")
        return { revision: "rev-1", legacyCount: 0, rows: [] };
      if (b.action === "detectCodexConfig")
        return { status: "found", path: "/home/user/.codex/config.toml" };
      return {};
    },
  });
  const ConnectorActions = env.slots.get("connectors.actions").panel;
  const app = env.mount(() => env.React.createElement(ConnectorActions));
  await app.flush();

  const buttons = findAll(app.tree, (n) => n.type === "button");
  const labels = buttons.map((b) => textOf(b));
  assert.deepEqual(labels, ["运行诊断 / 远程授权", "从 Codex 导入"]);
  assert.match(buttons[1].props.title, /密钥.*OAuth.*Skills/);

  // Open diagnostics dialog
  buttons[0].props.onClick();
  app.rerender();
  await app.flush();
  const dialog = findAll(app.tree, (n) => n.props?.role === "dialog")[0];
  assert.ok(dialog);
  assert.equal(dialog.props["aria-label"], "运行诊断 / 远程授权");
  assert.match(textOf(dialog), /官方「连接器」/);

  // Close and open Codex import dialog
  dialog.props.onClose();
  app.rerender();
  await app.flush();
  const topButtons = findAll(app.tree, (n) => n.type === "button");
  topButtons[1].props.onClick();
  app.rerender();
  await app.flush();
  const importDialog = findAll(app.tree, (n) => n.props?.role === "dialog")[0];
  assert.ok(importDialog);
  assert.equal(importDialog.props["aria-label"], "从 Codex 导入");
  assert.ok(env.requests.some((r) => r.body.action === "detectCodexConfig"));

  app.unmount();
});

test("Panel renders source badges, 512-tool probe, restart, toggleable switch, native OAuth relay and signOut without legacy CRUD", async () => {
  let listState = {
    revision: "rev-1",
    legacyCount: 0,
    rows: [
      {
        name: "github",
        source: "serverRow",
        state: "waiting-authorization",
        count: 0,
        reason: "OAuth 令牌已过期，请重新授权。",
        nativeOAuth: true,
        canSignOut: true,
        note: "Native OAuth note",
        waitingForCallback: false,
        transport: "streamable-http",
        enabled: true,
        address: "https://mcp.github.example/mcp",
        keys: ["Authorization"],
        rowRevision: "row-rev-github",
        toggleable: true,
      },
      {
        name: "slack",
        source: "connector",
        state: "connected",
        count: 14,
        reason: "",
        nativeOAuth: true,
        canSignOut: false,
        note: "",
        waitingForCallback: false,
        transport: "streamable-http",
        enabled: true,
        address: "https://slack.example/mcp",
        keys: [],
        toggleable: false,
      },
      {
        name: "old-stdio",
        source: "legacyDict",
        state: "connected",
        count: 3,
        reason: "",
        nativeOAuth: false,
        canSignOut: false,
        note: "",
        waitingForCallback: false,
        transport: "stdio",
        enabled: true,
        address: "node server.js",
        keys: ["API_KEY"],
        toggleable: false,
      },
      {
        name: "static-svc",
        source: "static",
        state: "disabled",
        count: null,
        reason: "",
        nativeOAuth: false,
        canSignOut: false,
        note: "",
        waitingForCallback: false,
        transport: "stdio",
        enabled: false,
        address: "python mcp.py",
        keys: [],
        static: true,
        rowRevision: "row-rev-static",
        toggleable: true,
      },
    ],
  };

  const env = await loadClient({
    lang: "zh",
    apiHandler: async (b) => {
      if (b.action === "list") return structuredClone(listState);
      if (b.action === "probe") {
        return {
          tools: Array.from({ length: 512 }, (_, i) => `tool_${i}`),
          truncated: true,
        };
      }
      if (b.action === "restart") return {};
      if (b.action === "enable") return { restartRequired: false };
      if (b.action === "login") {
        listState.rows[0].waitingForCallback = true;
        listState.rows[0].attemptId = "att-42";
        return { url: "https://auth.github.example/authorize?state=xyz" };
      }
      if (b.action === "finishLogin") {
        listState.rows[0].waitingForCallback = false;
        listState.rows[0].state = "connected";
        listState.rows[0].reason = "";
        delete listState.rows[0].attemptId;
        return { saved: true };
      }
      if (b.action === "cancel") {
        listState.rows[0].waitingForCallback = false;
        delete listState.rows[0].attemptId;
        return {};
      }
      if (b.action === "signOut") {
        listState.rows[0].canSignOut = false;
        listState.rows[0].state = "waiting-authorization";
        return { signedOut: true };
      }
      throw new Error(`Unexpected action: ${b.action}`);
    },
  });

  const Panel = env.slots.get("plugins.bundle.config").panel;
  const app = env.mount(() => env.React.createElement(Panel));
  await app.flush();

  const fullText = textOf(app.tree);
  // Info hint for official Connectors CRUD
  assert.match(
    fullText,
    /新增、编辑或删除自定义 MCP 服务，请直接在官方「连接器」/,
  );
  // All 4 source badges rendered
  assert.match(fullText, /独立配置行/);
  assert.match(fullText, /内置连接器/);
  assert.match(fullText, /旧版配置/);
  assert.match(fullText, /静态配置/);
  // Granular diagnosis reason and addresses visible
  assert.match(fullText, /OAuth 令牌已过期，请重新授权。/);
  assert.match(fullText, /https:\/\/mcp\.github\.example\/mcp/);
  // No retired CRUD buttons
  assert.doesNotMatch(fullText, /添加 MCP/);
  assert.doesNotMatch(fullText, /配置凭据/);
  assert.doesNotMatch(fullText, /补填缺失凭据/);
  assert.doesNotMatch(fullText, /编辑 MCP/);

  // Switches only rendered for toggleable rows (github and static-svc)
  const switches = findAll(app.tree, (n) => n.props?.role === "switch");
  assert.equal(switches.length, 2);
  assert.match(switches[0].props["aria-label"], /github/);
  assert.match(switches[1].props["aria-label"], /static-svc/);

  // Probe tools on github (512 tools + truncation label)
  const githubArticle = findAll(app.tree, (n) => n.type === "article")[0];
  const probeBtn = findAll(
    githubArticle,
    (n) => n.type === "button" && textOf(n) === "探测工具",
  )[0];
  assert.ok(probeBtn);
  probeBtn.props.onClick();
  await app.flush();
  const probeReq = env.requests.find((r) => r.body.action === "probe");
  assert.deepEqual(probeReq.body, {
    action: "probe",
    name: "github",
    rowRevision: "row-rev-github",
  });
  assert.match(textOf(app.tree), /512 个工具 · 仅显示前 512 项。/);

  // Restart github
  const restartBtn = findAll(
    findAll(app.tree, (n) => n.type === "article")[0],
    (n) => n.type === "button" && textOf(n) === "重启",
  )[0];
  restartBtn.props.onClick();
  await app.flush();
  const restartReq = env.requests.find((r) => r.body.action === "restart");
  assert.deepEqual(restartReq.body, {
    action: "restart",
    name: "github",
    rowRevision: "row-rev-github",
  });

  // Start native OAuth -> link + callback relay form + cancel button
  const loginBtn = findAll(
    findAll(app.tree, (n) => n.type === "article")[0],
    (n) => n.type === "button" && textOf(n) === "发起授权",
  )[0];
  loginBtn.props.onClick();
  await app.flush();
  const loginReq = env.requests.find((r) => r.body.action === "login");
  assert.deepEqual(loginReq.body, { action: "login", name: "github" });

  const authAnchor = findAll(app.tree, (n) => n.type === "a")[0];
  assert.equal(
    authAnchor.props.href,
    "https://auth.github.example/authorize?state=xyz",
  );
  assert.match(textOf(app.tree), /粘贴回调完成登录/);
  assert.match(textOf(app.tree), /取消授权/);

  // Submit callback URL via finishLogin
  const callbackForm = findAll(app.tree, (n) => n.type === "form")[0];
  const mockInput = {
    value: "http://127.0.0.1:4321/callback?code=abc&state=xyz",
  };
  callbackForm.props.onSubmit({
    preventDefault() {},
    currentTarget: { elements: { namedItem: () => mockInput } },
  });
  await app.flush();
  const finishReq = env.requests.find((r) => r.body.action === "finishLogin");
  assert.deepEqual(finishReq.body, {
    action: "finishLogin",
    name: "github",
    attemptId: "att-42",
    callbackUrl: "http://127.0.0.1:4321/callback?code=abc&state=xyz",
  });
  assert.equal(mockInput.value, "");

  // Sign out with inline confirm
  const signOutBtn = findAll(
    findAll(app.tree, (n) => n.type === "article")[0],
    (n) => n.type === "button" && textOf(n) === "退出登录",
  )[0];
  assert.ok(signOutBtn);
  signOutBtn.props.onClick();
  app.rerender();
  const confirmSignOutBtn = findAll(
    findAll(app.tree, (n) => n.type === "article")[0],
    (n) => n.type === "button" && textOf(n) === "确认退出",
  )[0];
  assert.ok(confirmSignOutBtn);
  confirmSignOutBtn.props.onClick();
  await app.flush();
  const signOutReq = env.requests.find((r) => r.body.action === "signOut");
  assert.deepEqual(signOutReq.body, { action: "signOut", name: "github" });
  assert.match(textOf(app.tree), /已退出 OAuth 登录。/);

  // Start native OAuth again and cancel via 取消授权
  const reloginBtn = findAll(
    findAll(app.tree, (n) => n.type === "article")[0],
    (n) => n.type === "button" && textOf(n) === "发起授权",
  )[0];
  reloginBtn.props.onClick();
  await app.flush();
  const cancelAuthBtn = findAll(
    findAll(app.tree, (n) => n.type === "article")[0],
    (n) => n.type === "button" && textOf(n) === "取消授权",
  )[0];
  assert.ok(cancelAuthBtn);
  cancelAuthBtn.props.onClick();
  await app.flush();
  const cancelReq = env.requests.find((r) => r.body.action === "cancel");
  assert.deepEqual(cancelReq.body, {
    action: "cancel",
    name: "github",
    attemptId: "att-42",
  });

  // Toggle static-svc enabled
  const staticSwitch = findAll(app.tree, (n) => n.props?.role === "switch")[1];
  staticSwitch.props.onChange();
  await app.flush();
  assert.equal(env.confirmCalls.length, 1);
  const enableReq = env.requests.find((r) => r.body.action === "enable");
  assert.deepEqual(enableReq.body, {
    action: "enable",
    name: "static-svc",
    enabled: true,
    rowRevision: "row-rev-static",
    revision: "rev-1",
  });

  app.unmount();
});

test("Panel one-click migration preview and apply flow", async () => {
  let legacyCount = 2;
  let rows = [
    {
      name: "svc-a",
      source: "legacyDict",
      state: "connected",
      count: 4,
      reason: "",
      nativeOAuth: false,
      canSignOut: false,
      note: "",
      waitingForCallback: false,
      transport: "stdio",
      enabled: true,
      address: "node a.js",
      keys: [],
      toggleable: false,
    },
    {
      name: "svc-oauth",
      source: "legacyDict",
      state: "connected",
      count: 8,
      reason: "",
      nativeOAuth: false,
      canSignOut: false,
      note: "",
      waitingForCallback: false,
      transport: "streamable-http",
      enabled: true,
      address: "https://oauth.example/mcp",
      keys: [],
      toggleable: false,
    },
  ];

  const env = await loadClient({
    lang: "zh",
    apiHandler: async (b) => {
      if (b.action === "list")
        return {
          revision: "rev-list",
          legacyCount,
          rows: structuredClone(rows),
        };
      if (b.action === "previewMigration") {
        return {
          revision: "mig-rev-9",
          canMigrate: true,
          items: [
            {
              name: "svc-a",
              transport: "stdio",
              enabled: true,
              mode: "direct",
              blocked: null,
            },
            {
              name: "svc-oauth",
              transport: "streamable-http",
              enabled: true,
              mode: "convert-oauth",
              blocked: null,
            },
            {
              name: "svc-blocked",
              transport: "stdio",
              enabled: false,
              mode: "direct",
              blocked: "与已有独立配置行重名",
            },
          ],
        };
      }
      if (b.action === "applyMigration") {
        assert.equal(b.revision, "mig-rev-9");
        legacyCount = 0;
        rows = rows.map((r) => ({ ...r, source: "serverRow" }));
        return {
          migrated: ["svc-a", "svc-oauth"],
          reauthRequired: ["svc-oauth"],
          failed: [{ name: "svc-blocked", reason: "与已有独立配置行重名" }],
        };
      }
      throw new Error(`Unexpected action: ${b.action}`);
    },
  });

  const Panel = env.slots.get("plugins.bundle.config").panel;
  const app = env.mount(() => env.React.createElement(Panel));
  await app.flush();

  // Migration card visible when legacyCount > 0
  assert.match(textOf(app.tree), /一键迁移旧版配置/);
  assert.match(textOf(app.tree), /2 个旧版服务/);

  // Click previewMigration
  const previewBtn = findAll(
    app.tree,
    (n) => n.type === "button" && textOf(n) === "预览迁移",
  )[0];
  assert.ok(previewBtn);
  previewBtn.props.onClick();
  await app.flush();

  const previewText = textOf(app.tree);
  assert.match(previewText, /无感迁移/);
  assert.match(previewText, /转为原生 OAuth（迁后需重登一次）/);
  assert.match(previewText, /与已有独立配置行重名/);

  // Click applyMigration
  const applyBtn = findAll(
    app.tree,
    (n) => n.type === "button" && textOf(n) === "确认迁移到官方格式",
  )[0];
  assert.ok(applyBtn);
  assert.equal(applyBtn.props.disabled, false);
  applyBtn.props.onClick();
  await app.flush();

  const applyReq = env.requests.find((r) => r.body.action === "applyMigration");
  assert.deepEqual(applyReq.body, {
    action: "applyMigration",
    revision: "mig-rev-9",
  });

  // Result summary persists after legacyCount drops to 0 and list refreshed to serverRow
  const doneText = textOf(app.tree);
  assert.match(doneText, /迁移完成/);
  assert.match(doneText, /已迁移服务: 2 \(svc-a, svc-oauth\)/);
  assert.match(doneText, /需重新授权一次： svc-oauth/);
  assert.match(doneText, /svc-blocked · 与已有独立配置行重名/);
  assert.match(doneText, /独立配置行/);
  assert.doesNotMatch(doneText, /预览迁移/);

  app.unmount();
});

test("plugins.tab renders managed Codex plugins cleanly", async () => {
  const env = await loadClient({
    lang: "zh",
    apiHandler: async (b) => {
      if (b.action === "codexPlugins") {
        return {
          plugins: [
            {
              id: "mkt/code-tools",
              name: "code-tools",
              marketplace: "local",
              path: "/home/user/.codex/plugins/cache/local/code-tools/1.0.0",
              version: "1.0.0",
              candidate: "1.1.0",
              servers: ["code-query"],
              skills: ["code-query"],
              receiptRevision: "rcpt-1",
            },
          ],
        };
      }
      return {};
    },
  });

  const PluginManagerView = env.slots.get("plugins.tab").panel;
  const app = env.mount(() => env.React.createElement(PluginManagerView));
  await app.flush();

  const text = textOf(app.tree);
  assert.match(text, /Codex 插件/);
  assert.match(text, /code-tools/);
  assert.match(text, /1 MCP · 1 Skills/);
  assert.match(text, /本机有新版 1\.1\.0/);
  assert.match(text, /检查更新/);
  assert.match(text, /关联已有导入/);

  app.unmount();
});

test("en locale renders English labels for ConnectorActions and Panel", async () => {
  const env = await loadClient({
    lang: "en",
    apiHandler: async (b) => {
      if (b.action === "list")
        return { revision: "rev-en", legacyCount: 0, rows: [] };
      return {};
    },
  });
  const ConnectorActions = env.slots.get("connectors.actions").panel;
  const app = env.mount(() => env.React.createElement(ConnectorActions));
  await app.flush();
  const labels = findAll(app.tree, (n) => n.type === "button").map((b) =>
    textOf(b),
  );
  assert.deepEqual(labels, ["Diagnostics & OAuth", "Import from Codex"]);
  app.unmount();
});
