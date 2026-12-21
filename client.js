window.__ModuleLoader__.load({
  id: "@morsewayne/dsh-mcp-manage",
  factory(require) {
    const R = require("react"),
      h = R.createElement,
      { useEffect, useState, useRef } = R;
    const {
      Button,
      Input,
      Modal,
      Switch,
      SegmentedControl,
      PluginArtworkDefault,
      IconSettingsOutlineRegular,
      IconRefreshOutlineRegular,
      IconPlusOutlineRegular,
      IconDownloadOutlineRegular,
      IconFolderOpenOutlineRegular,
      IconChevronLeftOutlineRegular,
    } = require("@deepseek-ai/dsh-client-ui-primitives/client");
    const icon = (component, size = 14) =>
      h(component, { size, "aria-hidden": true });
    const zh = {
      managedPlugins: "Codex 插件",
      linkOld: "关联已有导入",
      noManagedPlugins:
        "还没有已管理的 Codex 插件。旧版导入可通过「关联已有导入」接入。",
      unversioned: "未声明版本",
      newVersion: "本机有新版",
      missingCache: "缓存中没有对应版本",
      checkUpdate: "检查更新",
      updatePreview: "插件更新预览",
      linkHint: "选择当初导入的版本，核对内容一致的组件。确认关联会记录来源。",
      checkMatch: "比对已导入组件",
      unlinkPlugin: "解除关联",
      confirmUnlink:
        "解除这个插件的管理关联？现有 MCP、凭据和 Skills 将继续保留。",
      change_local: "保留本地修改",
      confirmLink: "确认关联",
      applyUpdate: "应用更新",
      change_available: "可选新增",
      change_match: "内容匹配，可关联",
      change_retained: "来源已移除，保留本地并解除关联",
      change_missing: "本地已移除，解除关联",
      change_conflict: "存在冲突",
      change_unavailable: "不可选",
      change_update: "将更新",
      change_unchanged: "来源内容已同步",

      nav: "MCP 管理",
      diagnostics: "运行诊断 / 远程授权",
      diagnosticsTip:
        "查看 MCP 运行状态、探测工具列表，或在远程浏览器中粘贴 OAuth 回调完成登录",
      needsAuth: "等待授权",
      closePanel: "关闭面板",
      conflict:
        "本插件与官方「连接器」不能同时启用。启用本插件前，请在实验性插件中关闭官方「连接器」。",
      unknown: "状态未知",
      source_serverRow: "独立配置行",
      source_connector: "内置连接器",
      source_legacyDict: "旧版配置",
      source_static: "静态配置",
      intro:
        "查看 MCP 运行状态、工具探测与 OAuth 诊断，并支持远程粘贴回调完成登录。新增、编辑或删除自定义 MCP 服务，请直接在官方「连接器」页面操作；更新 Codex 插件请前往「Codex 插件」。",
      reload: "刷新",
      import: "从 Codex 导入",
      importTip:
        "从本机 Codex 配置或插件导入 MCP 服务（含密钥、OAuth）和 Skills",
      all: "全部服务",
      attention: "需要处理",
      empty: "还没有可诊断的 MCP 服务。可在官方「连接器」添加或从 Codex 导入。",
      none: "当前没有需要处理的服务。",
      ready: "已连接",
      disabled: "已停用",
      waiting: "缺少凭据",
      failed: "连接失败",
      retrying: "重连中",
      connecting: "连接中",
      closed: "已关闭",
      tools: "个工具",
      details: "详情",
      less: "收起",
      restart: "重启",
      login: "发起授权",
      signOut: "退出登录",
      confirmSignOut: "确认退出",
      signedOut: "已退出 OAuth 登录。",
      enable: "启用",
      disable: "停用",
      restartHost: "启停设置已保存，重启 DSH 后生效。",
      probe: "探测工具",
      registered: "插件托管",
      authLink: "打开授权页 ↗",
      authWait: "完成浏览器授权后，面板会更新连接状态。",
      manualLogin: "粘贴回调完成登录",
      callbackLabel: "完整回调 URL",
      manualHint:
        "如果回环地址打不开，复制登录完成后地址栏中的完整 URL，只粘贴到这里。请通过 HTTPS 或可信隧道访问 DSH，不要分享此链接。",
      submitCallback: "提交回调",
      cancelAuth: "取消授权",
      cancel: "取消",
      dismiss: "关闭",
      load: "正在读取连接…",
      network: "无法访问管理接口，请刷新或检查插件状态。",
      saved: "操作已提交，以连接状态为准。",
      kind: "导入来源",
      toml: "Codex 配置 · TOML",
      plugin: "Codex Plugin · MCP 与 Skills",
      path: "宿主机上的绝对路径",
      changePath: "更改路径",
      useDefault: "使用默认路径",
      detecting: "正在检测宿主上的 Codex 配置…",
      found: "已找到 Codex 配置",
      missingFile: "未找到默认配置，可更改路径。",
      unavailable: "默认配置不可读取或不是受支持的文件，可更改路径。",
      detectFailed: "无法检测宿主路径，可手动指定。",
      customPath: "TOML 配置文件的绝对路径",
      cachedPlugins: "本机 Codex 插件",
      choosePlugin: "请选择插件",
      findingPlugins: "正在查找本机 Codex 插件…",
      noCachedPlugins: "未找到缓存插件，可以手动指定目录。",
      pluginCacheError: "无法读取插件缓存，可以手动指定目录。",
      manualPlugin: "手动指定目录",
      usePluginList: "从本机插件选择",
      pluginPath: "例如 /home/me/plugins/my-plugin",
      preview: "预览条目",
      review:
        "仅导入勾选项；MCP 以官方独立配置行保存（按需加载、初始停用），Skill 复制到当前 profile 后自动生效。启用前请核对命令、目标和凭据引用。",
      apply: "导入所选",
      zero: "没有找到 MCP 服务或 Skill。",
      skillsImported: "个 Skill 已导入并自动生效。",
      imported: "个 MCP 已导入官方配置行，启用后开始连接。",
      confirmEnable: "启用后将启动该命令或连接远端。确认信任此服务？",
      noTools: "服务未公布工具。",
      origin: "连接目标",
      keys: "变量 / 请求头",
      refs: "环境引用",
      moreTools: "仅显示前 512 项。",
      working: "处理中…",
      sourceOff: "源配置已停用",
      test: "探测会新建一次临时连接，最多返回 512 个工具。",
      migrationTitle: "一键迁移旧版配置",
      migrationDesc:
        "检测到旧版 v1.x 字典配置服务，迁移到官方独立配置行后可直接在「连接器」管理并复用原生 OAuth：",
      migrationCount: "个旧版服务",
      previewMigration: "预览迁移",
      applyMigration: "确认迁移到官方格式",
      migrationDirect: "无感迁移",
      migrationConvertOAuth: "转为原生 OAuth（迁后需重登一次）",
      migrationBlocked: "暂不可迁移",
      migrationEmpty: "没有可迁移的旧版服务。",
      migrationDone: "迁移完成",
      migrationMigrated: "已迁移服务",
      migrationReauth: "以下服务已转为原生 OAuth，需重新授权一次：",
      migrationFailed: "迁移失败：",
    };
    const en = {
      managedPlugins: "Codex plugins",
      linkOld: "Link previous import",
      noManagedPlugins:
        "No managed Codex plugins yet. Link a previous import or import a plugin.",
      unversioned: "Unversioned",
      newVersion: "Available locally",
      missingCache: "Source version unavailable",
      checkUpdate: "Check for updates",
      updatePreview: "Plugin update preview",
      linkHint:
        "Choose the previously imported version and review matching components before linking them.",
      checkMatch: "Compare components",
      unlinkPlugin: "Unlink",
      confirmUnlink:
        "Unlink this plugin? Its MCP servers, credentials and skills will remain installed.",
      change_local: "Keeping local edits",
      confirmLink: "Link selected",
      applyUpdate: "Apply update",
      change_available: "Optional addition",
      change_match: "Matching component",
      change_retained: "Removed upstream; keep locally and unlink",
      change_missing: "Removed locally; unlink",
      change_conflict: "Conflict",
      change_unavailable: "Unavailable",
      change_update: "Will update",
      change_unchanged: "Source in sync",

      nav: "MCP manager",
      diagnostics: "Diagnostics & OAuth",
      diagnosticsTip:
        "Inspect live MCP status, probe tools, or complete remote OAuth by pasting the callback URL",
      needsAuth: "Authorization required",
      closePanel: "Close panel",
      conflict:
        "MCP Manager conflicts with the official Connectors bundle. Disable Connectors in Experimental plugins before enabling MCP Manager.",
      unknown: "Unknown",
      source_serverRow: "Server row",
      source_connector: "Built-in connector",
      source_legacyDict: "Legacy config",
      source_static: "Static config",
      intro:
        "Inspect live MCP status, probe tools, and complete remote OAuth by pasting the callback URL. Add, edit, or delete custom MCP servers directly in official Connectors; update Codex plugins in Codex plugins.",
      reload: "Refresh",
      import: "Import from Codex",
      importTip:
        "Import MCP servers (with secrets & OAuth) and Skills from local Codex config or plugins",
      all: "All servers",
      attention: "Needs attention",
      empty:
        "No MCP servers to diagnose yet. Add one in official Connectors or import from Codex.",
      none: "No servers need attention.",
      ready: "Connected",
      disabled: "Disabled",
      waiting: "Missing credential",
      failed: "Failed",
      retrying: "Reconnecting",
      connecting: "Connecting",
      closed: "Closed",
      tools: "tools",
      details: "Details",
      less: "Collapse",
      restart: "Restart",
      login: "Start OAuth",
      signOut: "Sign out",
      confirmSignOut: "Confirm sign out",
      signedOut: "Signed out of OAuth.",
      enable: "Enable",
      disable: "Disable",
      restartHost: "Setting saved. Restart DSH to apply it.",
      probe: "Probe tools",
      registered: "Plugin-owned",
      authLink: "Open sign-in page ↗",
      authWait:
        "Open the sign-in page, then return here. Connection status will update.",
      manualLogin: "Paste callback to complete sign-in",
      callbackLabel: "Full callback URL",
      manualHint:
        "If the loopback page cannot open, copy the full URL from the address bar after signing in. Paste it only here, over HTTPS or a trusted tunnel. Do not share it.",
      submitCallback: "Submit callback",
      cancelAuth: "Cancel OAuth",
      cancel: "Cancel",
      dismiss: "Dismiss",
      load: "Reading connections…",
      network: "Management API unavailable. Refresh or check the plugin.",
      saved: "Request submitted. See connection status for the result.",
      kind: "Import source",
      toml: "Codex configuration · TOML",
      plugin: "Codex plugin · MCP and skills",
      path: "Absolute path on the host",
      changePath: "Change path",
      useDefault: "Use default path",
      detecting: "Looking for Codex configuration on the host…",
      found: "Codex configuration found",
      missingFile: "Default configuration not found. Choose another path.",
      unavailable:
        "The default configuration is unreadable or unsupported. Choose another path.",
      detectFailed: "Could not detect the host path. Enter one manually.",
      customPath: "Absolute path to a TOML configuration file",
      cachedPlugins: "Local Codex plugins",
      choosePlugin: "Select a plugin",
      findingPlugins: "Looking for local Codex plugins…",
      noCachedPlugins: "No cached plugins found. You can enter a directory.",
      pluginCacheError:
        "Could not read the plugin cache. You can enter a directory.",
      manualPlugin: "Enter a directory",
      usePluginList: "Choose a local plugin",
      pluginPath: "e.g. /home/me/plugins/my-plugin",
      preview: "Preview items",
      review:
        "Selected MCP servers are saved as official server rows (on-demand, initially disabled). Selected skills are copied into this profile and hot-reload automatically. Review commands, destinations, and credential references before enabling.",
      apply: "Import selected",
      zero: "No MCP servers or skills found.",
      skillsImported: "skills imported and active automatically.",
      imported:
        "MCP servers imported as official server rows. Enable them to connect.",
      confirmEnable:
        "This will launch the command or contact the remote endpoint. Trust and enable this server?",
      noTools: "No tools advertised.",
      origin: "Destination",
      keys: "Variables / headers",
      refs: "Environment references",
      moreTools: "Showing up to 512 tools.",
      working: "Working…",
      sourceOff: "Disabled at source",
      test: "Probing opens a temporary connection and returns up to 512 tools.",
      migrationTitle: "One-click legacy migration",
      migrationDesc:
        "Legacy v1.x dictionary servers found. Migrate them to official server rows to manage them in Connectors with native OAuth:",
      migrationCount: "legacy servers",
      previewMigration: "Preview migration",
      applyMigration: "Migrate to official format",
      migrationDirect: "Seamless migration",
      migrationConvertOAuth: "Convert to native OAuth (re-sign-in once)",
      migrationBlocked: "Blocked",
      migrationEmpty: "No legacy servers eligible for migration.",
      migrationDone: "Migration complete",
      migrationMigrated: "Migrated",
      migrationReauth:
        "Converted to native OAuth — please sign in once again for:",
      migrationFailed: "Failed:",
    };
    const css = `
      .mcpdesk { display: grid; gap: 16px; min-width: 0; font: inherit; font-size: 14px; line-height: 20px; color: var(--dsw-alias-label-primary); container-type: inline-size; }
      .mcpdesk *, .mcpdesk *::before { box-sizing: border-box; }
      .mcpdesk h2, .mcpdesk h3, .mcpdesk p { margin: 0; }
      .mcpdesk .bar, .mcpdesk .toolbar, .mcpdesk .actions, .mcpdesk .line { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
      .mcpdesk .toolbar { justify-content: space-between; }
      .mcpdesk .actions { margin-inline-start: auto; }
      .mcpdesk .box, .mcpdesk .sub { display: grid; gap: 12px; min-width: 0; overflow-wrap: anywhere; }
      .mcpdesk .sub > label:not(.line) { display: grid; gap: 4px; color: var(--dsw-alias-label-secondary); font-size: 13px; line-height: 18px; }
      .mcpdesk :is(h2,h3) { font-size: 16px; font-weight: 500; line-height: 24px; }
      .mcpdesk strong { font-size: 14px; font-weight: 500; }
      .mcpdesk small, .mcpdesk .muted, .mcpdesk .notice { font-size: 13px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
      .mcpdesk .muted { color: var(--dsw-alias-label-tertiary); }
      .mcpdesk .list { display: grid; gap: 2px; min-width: 0; }
      .mcpdesk .row { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 14px; padding: 8px 0; }
      .mcpdesk .art { width: 48px; height: 48px; border: .5px solid var(--dsw-alias-border-l3); border-radius: var(--dsw-radius-lg); flex: none; display: grid; place-items: center; }
      .mcpdesk .grow { flex: 1 1 180px; overflow-wrap: anywhere; min-width: 0; }
      .mcpdesk .badge { display: inline-flex; align-items: center; padding: 1px 7px; border-radius: 999px; font-size: 12px; line-height: 18px; border: .5px solid var(--dsw-alias-border-l3); color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-bg-layer-1); }
      .mcpdesk .badge-ok { color: var(--dsw-alias-state-success-primary); border-color: var(--dsw-alias-state-success-primary); }
      .mcpdesk .badge-warn { color: var(--dsw-alias-state-warn-primary); border-color: var(--dsw-alias-state-warn-primary); }
      .mcpdesk .badge-danger { color: var(--dsw-alias-state-error-primary, var(--dsw-alias-state-warn-primary)); border-color: var(--dsw-alias-state-error-primary, var(--dsw-alias-state-warn-primary)); }
      .mcpdesk .migration { padding: 12px 16px; border: .5px solid var(--dsw-alias-border-l3); border-radius: var(--dsw-radius-lg); background: var(--dsw-alias-bg-layer-1); }
      .mcpdesk .state { display: inline-flex; align-items: center; gap: 6px; color: var(--dsw-alias-label-secondary); font-size: 13px; }
      .mcpdesk .state::before { content: ''; width: 6px; height: 6px; border-radius: 50%; background: var(--dsw-alias-label-tertiary); }
      .mcpdesk .state.connected::before { background: var(--dsw-alias-state-success-primary); }
      .mcpdesk .state:is(.failed,.waiting-credentials,.waiting-authorization,.reconnecting)::before { background: var(--dsw-alias-state-warn-primary); }
      .mcpdesk .item > .sub { margin: 2px 0 12px; padding: 12px 16px; border-radius: var(--dsw-radius-lg); background: var(--dsw-alias-bg-layer-1); }
      .mcpdesk .item > .notice { margin: 0 0 8px; }
      .mcpdesk .footer { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 8px; border-top: .5px solid var(--dsw-alias-border-l3); padding-top: 12px; margin-top: 4px; }
      .mcpdesk .path { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; border: .5px solid var(--dsw-alias-border-l3); border-radius: var(--dsw-radius-lg); padding: 12px; }
      .mcpdesk .preview { padding: 8px 0; border-top: .5px solid var(--dsw-alias-border-l3); }
      .mcpdesk .preview code { display: block; margin-inline-start: 24px; }
      .mcpdesk .notice { border-inline-start: 2px solid var(--dsw-alias-border-l4); padding-inline-start: 10px; overflow-wrap: anywhere; }
      .mcpdesk .bar > label:not(.line) { flex: 1 1 120px; min-width: 0; display: grid; gap: 4px; }
      .mcpdesk select { width: 100%; min-width: 0; height: 32px; border: .5px solid var(--dsw-alias-border-l4); border-radius: var(--dsw-radius-md); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); font: inherit; }
      .mcpdesk code { font-size: 12px; white-space: pre-wrap; overflow-wrap: anywhere; }
      .mcpdesk .link { color: var(--dsw-alias-state-business-primary); }
      .mcpdesk :is(summary,input[type=checkbox]) { cursor: pointer; }
      .mcpdesk-modal[role=dialog] { width: min(720px,100%); max-height: 100%; }
      .mcpdesk-modal .mcpdesk-scroll { min-height: 0; overflow-y: auto; overscroll-behavior: contain; }
      .mcpdesk-entry[type=button] { height: 32px; padding: 0 12px; font-size: 13px; }
      @media (max-width: 640px) {
        .mcpdesk-entry .mcpdesk-entry-label { display: none; }
        .mcpdesk-entry[type=button] { width: 32px; padding: 0; }
      }
      @container (max-width: 460px) {
        .mcpdesk .row { display: grid; grid-template-columns: 40px minmax(0,1fr); gap: 4px 12px; }
        .mcpdesk .row > .art { grid-row: 1 / 3; align-self: start; }
        .mcpdesk .row > :is(.grow,.state,.actions) { grid-column: 2; }
        .mcpdesk .row > .actions { margin: 4px 0 0; }
        .mcpdesk .toolbar .actions { flex-basis: 100%; margin-inline-start: 0; }
        .mcpdesk .toolbar .actions button:not([aria-label]) > span:first-child { display: none; }
        .mcpdesk .toolbar { align-items: flex-start; }
        .mcpdesk .art { width: 40px; height: 40px; }
      }
    `;
    const api = async (b, signal) => {
      const r = await fetch(new URL("api/dsh-mcp-manage", document.baseURI), {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(b),
        signal,
      });
      let j;
      try {
        j = await r.json();
      } catch {
        throw Error(`HTTP ${r.status}`);
      }
      if (!r.ok) throw Error(j.error || `HTTP ${r.status}`);
      return j;
    };
    return {
      inject: ["slots", "locale"],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register("mcpDesk", { zh, en }));
        const t = ctx.locale.bind("mcpDesk");
        const btn = (label, click, props = {}) =>
          h(
            Button,
            { size: "sm", variant: "outline", onClick: click, ...props },
            label,
          );
        function Panel({
          view,
          initialImport = false,
          initialKind = "toml",
          onImported,
          onClose,
        }) {
          const ids = R.useId();
          const [data, setData] = useState(null),
            [message, msg] = useState(""),
            [busy, setBusy] = useState(false),
            [filter, tab] = useState(false),
            [open, setOpen] = useState(""),
            [link, setLink] = useState(null),
            [toolList, setTools] = useState(null),
            [confirmSignOut, setConfirmSignOut] = useState(""),
            [migrationPreview, setMigrationPreview] = useState(null),
            [migrationResult, setMigrationResult] = useState(null);
          const [imports, panel] = useState(initialImport),
            [kind, type] = useState(initialKind),
            [location, path] = useState(""),
            [customPath, setCustomPath] = useState(false),
            [detected, setDetected] = useState(null),
            [plan, preview] = useState(null),
            [selected, select] = useState([]);
          const life = useRef(),
            seq = useRef(0),
            lock = useRef(false);
          async function reload() {
            const id = ++seq.current,
              s = life.current.signal;
            try {
              const d = await api({ action: "list" }, s);
              if (!s.aborted && id === seq.current) {
                setData(d);
                if (!d.legacyCount) setMigrationPreview(null);
                setLink((prev) =>
                  prev &&
                  d.rows.some(
                    (r) => r.name === prev.name && r.waitingForCallback,
                  )
                    ? prev
                    : null,
                );
                setConfirmSignOut((prev) =>
                  prev &&
                  d.rows.some(
                    (r) => r.name === prev && r.nativeOAuth && r.canSignOut,
                  )
                    ? prev
                    : "",
                );
              }
            } catch (e) {
              if (!s.aborted && id === seq.current)
                msg(e.message || t("network"));
            }
          }
          useEffect(() => {
            life.current = new AbortController();
            reload();
            window.addEventListener("focus", reload);
            return () => {
              life.current.abort();
              window.removeEventListener("focus", reload);
            };
          }, []);
          useEffect(() => {
            if (!imports || customPath) return;
            const controller = new AbortController();
            api(
              {
                action:
                  kind === "toml" ? "detectCodexConfig" : "detectCodexPlugins",
              },
              controller.signal,
            ).then(
              (result) => {
                if (!controller.signal.aborted) setDetected(result);
              },
              () => {
                if (!controller.signal.aborted)
                  setDetected({ status: "error" });
              },
            );
            return () => controller.abort();
          }, [imports, kind, customPath]);
          const cachedPlugins = detected?.plugins ?? [];
          const selectedPlugin =
            cachedPlugins.find((p) => p.path === location) ??
            (cachedPlugins.length === 1 ? cachedPlugins[0] : undefined);
          const manual = customPath;
          const previewPath = manual
            ? location.trim()
            : kind === "plugin"
              ? (selectedPlugin?.path ?? "")
              : detected?.status === "found"
                ? detected.path
                : "";
          const moving = data?.rows.some(
            (r) =>
              r.waitingForCallback ||
              ["connecting", "reconnecting"].includes(r.state),
          );
          useEffect(() => {
            if (!moving) return;
            const id = setInterval(() => {
              if (!document.hidden) reload();
            }, 4000);
            return () => clearInterval(id);
          }, [moving]);
          async function act(b, then) {
            if (lock.current) return;
            lock.current = true;
            setBusy(true);
            msg("");
            try {
              const payload = { ...b };
              if (["probe", "restart", "enable"].includes(b.action)) {
                const rowRevision = data?.rows.find(
                  (r) => r.name === b.name,
                )?.rowRevision;
                if (rowRevision !== undefined)
                  payload.rowRevision = rowRevision;
              }
              if (
                b.action === "enable" &&
                payload.revision === undefined &&
                data?.revision !== undefined
              ) {
                payload.revision = data.revision;
              }
              const r = await api(payload, life.current.signal);
              if (!life.current.signal.aborted) {
                if (then) then(r);
                else msg(t("saved"));
                await reload();
              }
            } catch (e) {
              if (!life.current.signal.aborted) {
                msg(e.message || t("network"));
              }
            } finally {
              lock.current = false;
              if (!life.current.signal.aborted) setBusy(false);
            }
          }
          const button = (label, fn, props = {}) =>
              btn(label, fn, { disabled: busy, ...props }),
            clear = () => {
              preview(null);
              select([]);
            };
          const toggleRow = (n) => {
            setOpen(open === n ? "" : n);
          };
          function login(r) {
            setConfirmSignOut("");
            act({ action: "login", name: r.name }, (v) => {
              if (v.url) setLink({ name: r.name, url: v.url });
              else msg(t("saved"));
            });
          }
          const toggle = (r) => {
            if (
              !r.enabled &&
              !window.confirm(
                t("confirmEnable") +
                  "\n" +
                  r.name +
                  (r.address ? " · " + r.address : ""),
              )
            )
              return;
            act(
              { action: "enable", name: r.name, enabled: !r.enabled },
              (result) =>
                msg(t(result?.restartRequired ? "restartHost" : "saved")),
            );
          };
          const alertRow = (r) =>
            [
              "waiting-credentials",
              "waiting-authorization",
              "failed",
              "reconnecting",
              "closed",
            ].includes(r.state);
          const stateKey = {
            "waiting-authorization": "needsAuth",
            connected: "ready",
            "waiting-credentials": "waiting",
            reconnecting: "retrying",
          };
          const sourceKey = {
            serverRow: "source_serverRow",
            connector: "source_connector",
            legacyDict: "source_legacyDict",
            static: "source_static",
          };
          function row(r) {
            const name = r.name,
              details = open === name,
              srcKey = sourceKey[r.source] || (r.static ? "source_static" : "");
            const hasDetails =
              !!r.address || (r.keys && r.keys.length > 0) || !!r.note;
            return h(
              "article",
              { className: "item", key: name },
              h(
                "div",
                { className: "row" },
                h(
                  "span",
                  { className: "art", "aria-hidden": true },
                  h(PluginArtworkDefault, { size: 36 }),
                ),
                h(
                  "div",
                  { className: "grow" },
                  h(
                    "div",
                    { className: "line" },
                    h("strong", null, name),
                    srcKey &&
                      h(
                        "span",
                        {
                          className:
                            "badge" +
                            (r.source === "legacyDict" ? " badge-warn" : ""),
                        },
                        t(srcKey),
                      ),
                  ),
                  h(
                    "div",
                    { className: "muted" },
                    r.transport || t("registered"),
                    r.count != null ? " · " + r.count + " " + t("tools") : "",
                  ),
                  r.address &&
                    h(
                      "div",
                      { className: "muted" },
                      h("code", null, r.address),
                    ),
                ),
                h(
                  "span",
                  { className: "state " + r.state },
                  t(stateKey[r.state] || r.state),
                ),
                h(
                  "div",
                  { className: "actions" },
                  r.enabled !== false &&
                    r.nativeOAuth &&
                    !r.waitingForCallback &&
                    button(t("login"), () => login(r), {
                      variant: alertRow(r) ? "primary" : "outline",
                    }),
                  r.enabled !== false &&
                    button(
                      t("probe"),
                      () =>
                        act({ action: "probe", name }, (v) =>
                          setTools({ name, ...v }),
                        ),
                      { title: t("test") },
                    ),
                  r.enabled !== false &&
                    button(
                      t("restart"),
                      () => act({ action: "restart", name }),
                      {
                        variant:
                          !r.nativeOAuth && alertRow(r) && !r.waitingForCallback
                            ? "primary"
                            : "outline",
                      },
                    ),
                  r.nativeOAuth &&
                    r.canSignOut &&
                    (confirmSignOut === name
                      ? h(
                          R.Fragment,
                          null,
                          button(
                            t("confirmSignOut"),
                            () =>
                              act({ action: "signOut", name }, () => {
                                setConfirmSignOut("");
                                if (link?.name === name) setLink(null);
                                msg(t("signedOut"));
                              }),
                            { variant: "primary" },
                          ),
                          button(t("cancel"), () => setConfirmSignOut(""), {
                            variant: "ghost",
                          }),
                        )
                      : button(t("signOut"), () => setConfirmSignOut(name), {
                          variant: "ghost",
                        })),
                  hasDetails &&
                    button(null, () => toggleRow(name), {
                      variant: "ghost",
                      icon: icon(IconSettingsOutlineRegular),
                      "aria-expanded": details,
                      "aria-label": t("details") + " · " + name,
                      title: t("details"),
                    }),
                  r.toggleable &&
                    h(Switch, {
                      checked: !!r.enabled,
                      disabled: busy,
                      onChange: () => toggle(r),
                      label: t(r.enabled ? "disable" : "enable") + " · " + name,
                    }),
                ),
              ),
              r.reason && h("p", { className: "notice" }, r.reason),
              r.waitingForCallback &&
                h(
                  "div",
                  { className: "notice sub" },
                  t("authWait"),
                  h(
                    "div",
                    { className: "bar" },
                    link?.name === name &&
                      h(
                        "a",
                        {
                          className: "link",
                          href: link.url,
                          target: "_blank",
                          rel: "noopener noreferrer",
                          referrerPolicy: "no-referrer",
                        },
                        t("authLink"),
                      ),
                    button(t("cancelAuth"), () =>
                      act(
                        { action: "cancel", name, attemptId: r.attemptId },
                        () => setLink(null),
                      ),
                    ),
                  ),
                  h(
                    "details",
                    null,
                    h("summary", null, t("manualLogin")),
                    h(
                      "form",
                      {
                        className: "sub",
                        autoComplete: "off",
                        onSubmit: (event) => {
                          event.preventDefault();
                          if (lock.current) return;
                          const input =
                            event.currentTarget.elements.namedItem("callback");
                          const callbackUrl = input.value.trim();
                          input.value = "";
                          act(
                            {
                              action: "finishLogin",
                              name,
                              callbackUrl,
                              attemptId: r.attemptId,
                            },
                            () => {
                              setLink(null);
                              msg(t("saved"));
                            },
                          );
                        },
                      },
                      h("small", null, t("manualHint")),
                      h(
                        "label",
                        null,
                        t("callbackLabel"),
                        h(Input, {
                          name: "callback",
                          type: "password",
                          required: true,
                          maxLength: 16384,
                          autoComplete: "off",
                          spellCheck: false,
                          disabled: busy,
                        }),
                      ),
                      h(
                        "div",
                        { className: "bar" },
                        h(
                          Button,
                          { type: "submit", disabled: busy },
                          t("submitCallback"),
                        ),
                      ),
                    ),
                  ),
                ),
              toolList?.name === name &&
                h(
                  "div",
                  { className: "sub" },
                  h(
                    "div",
                    { className: "toolbar" },
                    h(
                      "small",
                      null,
                      toolList.tools.length +
                        " " +
                        t("tools") +
                        (toolList.truncated ? " · " + t("moreTools") : ""),
                    ),
                    button(t("less"), () => setTools(null), {
                      variant: "ghost",
                    }),
                  ),
                  h("code", null, toolList.tools.join(" · ") || t("noTools")),
                ),
              details &&
                h(
                  "div",
                  { className: "sub" },
                  r.address &&
                    h(
                      "p",
                      null,
                      t("origin") + ": ",
                      h("code", null, r.address),
                    ),
                  r.keys?.length > 0 &&
                    h("small", null, t("keys") + ": " + r.keys.join(", ")),
                  r.note && h("small", null, r.note),
                ),
            );
          }
          const migrationCard =
            !imports &&
            (data?.legacyCount > 0 || migrationResult) &&
            h(
              "section",
              { className: "migration sub" },
              data?.legacyCount > 0 &&
                h(
                  "div",
                  { className: "sub" },
                  h(
                    "div",
                    { className: "toolbar" },
                    h(
                      "div",
                      { className: "grow" },
                      h("strong", null, t("migrationTitle")),
                      h(
                        "p",
                        { className: "muted" },
                        t("migrationDesc") +
                          " " +
                          data.legacyCount +
                          " " +
                          t("migrationCount"),
                      ),
                    ),
                    !migrationPreview &&
                      button(
                        t("previewMigration"),
                        () =>
                          act({ action: "previewMigration" }, (v) => {
                            setMigrationPreview(v);
                            setMigrationResult(null);
                          }),
                        { variant: "primary" },
                      ),
                  ),
                  migrationPreview &&
                    h(
                      "div",
                      { className: "sub" },
                      migrationPreview.items.length
                        ? migrationPreview.items.map((item) =>
                            h(
                              "div",
                              { className: "preview", key: item.name },
                              h(
                                "div",
                                { className: "line" },
                                h("strong", null, item.name),
                                h(
                                  "small",
                                  null,
                                  item.transport +
                                    (item.enabled === false
                                      ? " · " + t("disabled")
                                      : ""),
                                ),
                                item.blocked
                                  ? h(
                                      "span",
                                      { className: "badge badge-danger" },
                                      t("migrationBlocked"),
                                    )
                                  : h(
                                      "span",
                                      {
                                        className:
                                          "badge " +
                                          (item.mode === "convert-oauth"
                                            ? "badge-warn"
                                            : "badge-ok"),
                                      },
                                      t(
                                        item.mode === "convert-oauth"
                                          ? "migrationConvertOAuth"
                                          : "migrationDirect",
                                      ),
                                    ),
                              ),
                              item.blocked &&
                                h("p", { className: "notice" }, item.blocked),
                            ),
                          )
                        : h("small", null, t("migrationEmpty")),
                      h(
                        "div",
                        { className: "footer" },
                        button(t("cancel"), () => setMigrationPreview(null), {
                          variant: "ghost",
                        }),
                        button(
                          t("applyMigration"),
                          () =>
                            act(
                              {
                                action: "applyMigration",
                                revision: migrationPreview.revision,
                              },
                              (res) => {
                                setMigrationPreview(null);
                                setMigrationResult(res);
                              },
                            ),
                          {
                            variant: "primary",
                            disabled: busy || !migrationPreview.canMigrate,
                          },
                        ),
                      ),
                    ),
                ),
              migrationResult &&
                h(
                  "div",
                  { className: "sub", role: "status" },
                  h(
                    "div",
                    { className: "toolbar" },
                    h("strong", null, t("migrationDone")),
                    button(t("dismiss"), () => setMigrationResult(null), {
                      variant: "ghost",
                    }),
                  ),
                  h(
                    "small",
                    null,
                    t("migrationMigrated") +
                      ": " +
                      (migrationResult.migrated?.length ?? 0) +
                      (migrationResult.migrated?.length
                        ? " (" + migrationResult.migrated.join(", ") + ")"
                        : ""),
                  ),
                  migrationResult.reauthRequired?.length > 0 &&
                    h(
                      "p",
                      { className: "notice" },
                      t("migrationReauth") +
                        " " +
                        migrationResult.reauthRequired.join(", "),
                    ),
                  migrationResult.failed?.length > 0 &&
                    h(
                      "div",
                      { className: "sub" },
                      migrationResult.failed.map((f) =>
                        h(
                          "p",
                          { className: "notice", key: f.name },
                          t("migrationFailed") +
                            " " +
                            f.name +
                            " · " +
                            f.reason,
                        ),
                      ),
                    ),
                ),
            );
          const importPanel =
            imports &&
            h(
              "section",
              { className: "box sub" },
              h(SegmentedControl, {
                id: ids + "-source",
                label: t("kind"),
                value: kind,
                disabled: busy,
                options: [
                  { value: "toml", label: t("toml") },
                  { value: "plugin", label: t("plugin") },
                ],
                onChange: (next) => {
                  type(next);
                  setCustomPath(false);
                  setDetected(null);
                  path("");
                  clear();
                },
              }),
              h(
                "div",
                {
                  className: "sub",
                  role: "tabpanel",
                  id: ids + "-source-" + kind + "-panel",
                  "aria-labelledby": ids + "-source-" + kind,
                },
                kind === "plugin" &&
                  !manual &&
                  h(
                    "div",
                    { className: "sub" },
                    cachedPlugins.length
                      ? h(
                          "label",
                          null,
                          t("cachedPlugins"),
                          h(
                            "select",
                            {
                              value: selectedPlugin?.path ?? "",
                              disabled: busy,
                              onChange: (e) => {
                                path(e.target.value);
                                clear();
                              },
                            },
                            !selectedPlugin &&
                              h("option", { value: "" }, t("choosePlugin")),
                            cachedPlugins.map((p) =>
                              h(
                                "option",
                                { key: p.path, value: p.path },
                                p.name +
                                  " · " +
                                  p.version +
                                  " · " +
                                  p.marketplace,
                              ),
                            ),
                          ),
                        )
                      : h(
                          "p",
                          { className: "muted", role: "status" },
                          t(
                            !detected
                              ? "findingPlugins"
                              : ["empty", "missing"].includes(detected.status)
                                ? "noCachedPlugins"
                                : "pluginCacheError",
                          ),
                        ),
                    h(
                      "div",
                      null,
                      button(
                        t("manualPlugin"),
                        () => {
                          path(selectedPlugin?.path ?? "");
                          setCustomPath(true);
                          clear();
                        },
                        { variant: "ghost" },
                      ),
                    ),
                  ),
                kind === "toml" &&
                  !manual &&
                  h(
                    "div",
                    { className: "path" },
                    icon(IconFolderOpenOutlineRegular, 20),
                    h(
                      "div",
                      { className: "grow", role: "status" },
                      h(
                        "strong",
                        null,
                        t(
                          {
                            found: "found",
                            missing: "missingFile",
                            unavailable: "unavailable",
                            error: "detectFailed",
                          }[detected?.status] || "detecting",
                        ),
                      ),
                      detected?.path &&
                        h(
                          "div",
                          { className: "muted" },
                          h("code", null, detected.path),
                        ),
                    ),
                    button(
                      t("changePath"),
                      () => {
                        path(detected?.path || "");
                        setCustomPath(true);
                        clear();
                      },
                      { variant: "ghost" },
                    ),
                  ),
                customPath &&
                  h(
                    "div",
                    null,
                    button(
                      t(kind === "plugin" ? "usePluginList" : "useDefault"),
                      () => {
                        setCustomPath(false);
                        setDetected(null);
                        path("");
                        clear();
                      },
                      { variant: "ghost" },
                    ),
                  ),
                manual &&
                  h(
                    "label",
                    null,
                    t("path"),
                    h(Input, {
                      value: location,
                      disabled: busy,
                      placeholder: t(
                        kind === "toml" ? "customPath" : "pluginPath",
                      ),
                      onChange: (e) => {
                        path(e.target.value);
                        clear();
                      },
                    }),
                  ),
              ),
              h(
                "div",
                { className: "footer" },
                button(
                  t("preview"),
                  () => {
                    clear();
                    act(
                      { action: "preview", kind, location: previewPath },
                      (v) => {
                        preview(v);
                        select([]);
                      },
                    );
                  },
                  {
                    variant: plan ? "outline" : "primary",
                    disabled: busy || !previewPath,
                  },
                ),
              ),
              plan &&
                h(
                  "div",
                  { className: "sub" },
                  h("small", null, plan.source),
                  h("p", null, t("review")),
                  plan.rows.length === 0 && !plan.skills?.length && t("zero"),
                  [
                    ...plan.rows.map((r) => ({ ...r, id: "mcp:" + r.name })),
                    ...(plan.skills ?? []).map((r, i) => ({
                      ...r,
                      id: "skill:" + r.name,
                      skill: true,
                      key: "skill:" + i,
                    })),
                  ].map((r) =>
                    h(
                      "div",
                      { className: "preview", key: r.key ?? r.id },
                      h(
                        "label",
                        { className: "line" },
                        h("input", {
                          type: "checkbox",
                          disabled: !!r.blocked || busy,
                          checked: selected.includes(r.id),
                          onChange: (e) =>
                            select(
                              e.target.checked
                                ? [...selected, r.id]
                                : selected.filter((x) => x !== r.id),
                            ),
                        }),
                        h("strong", null, r.name),
                        h(
                          "small",
                          null,
                          r.skill ? "Skill" : "MCP · " + (r.transport ?? ""),
                        ),
                      ),
                      h(
                        r.skill ? "p" : "code",
                        null,
                        r.blocked || r.description || r.destination,
                      ),
                      r.oauth &&
                        h(
                          "small",
                          null,
                          "OAuth" + (r.scope ? " · " + r.scope : ""),
                        ),
                      r.cwd && h("small", null, " · cwd: " + r.cwd),
                      r.sourceDisabled &&
                        h("small", null, " · " + t("sourceOff")),
                      r.keys?.length > 0 &&
                        h(
                          "div",
                          null,
                          h(
                            "small",
                            null,
                            t("keys") + ": " + r.keys.join(", "),
                          ),
                        ),
                      r.refs?.length > 0 &&
                        h("small", null, t("refs") + ": " + r.refs.join(", ")),
                    ),
                  ),
                  h(
                    "div",
                    { className: "footer" },
                    button(
                      t("apply") + " (" + selected.length + ")",
                      () =>
                        act(
                          {
                            action: "import",
                            id: plan.id,
                            names: selected
                              .filter((id) => id.startsWith("mcp:"))
                              .map((id) => id.slice(4)),
                            skills: selected
                              .filter((id) => id.startsWith("skill:"))
                              .map((id) => id.slice(6)),
                          },
                          (v) => {
                            clear();
                            panel(false);
                            tab(false);
                            msg(
                              [
                                v.count && v.count + " " + t("imported"),
                                v.skillCount &&
                                  v.skillCount + " " + t("skillsImported"),
                              ]
                                .filter(Boolean)
                                .join(" "),
                            );
                            onImported?.();
                          },
                        ),
                      {
                        disabled: busy || !selected.length,
                        variant: "primary",
                      },
                    ),
                  ),
                ),
            );
          const rows = (data?.rows || []).filter((r) => !filter || alertRow(r));
          const title = t(imports ? "import" : "diagnostics");
          const back = () => {
            panel(false);
            clear();
          };
          const content = h(
            "section",
            { className: "mcpdesk" },
            h("style", null, css),
            view !== "dialog" && h("h2", null, title),
            !imports && h("p", { className: "muted" }, t("intro")),
            view === "page" && h("p", { className: "notice" }, t("conflict")),
            imports &&
              !initialImport &&
              h(
                "div",
                null,
                button(t("diagnostics"), back, {
                  variant: "ghost",
                  icon: icon(IconChevronLeftOutlineRegular),
                }),
              ),
            !imports &&
              h(
                "div",
                { className: "toolbar" },
                h(SegmentedControl, {
                  id: ids + "-filter",
                  label: t("diagnostics"),
                  value: filter ? "attention" : "all",
                  disabled: busy,
                  onChange: (next) => tab(next === "attention"),
                  options: [
                    {
                      value: "all",
                      label: t("all") + " · " + (data?.rows.length ?? "—"),
                    },
                    {
                      value: "attention",
                      label:
                        t("attention") +
                        " · " +
                        (data?.rows.filter(alertRow).length ?? "—"),
                    },
                  ],
                }),
                h(
                  "div",
                  { className: "actions" },
                  button(null, reload, {
                    variant: "ghost",
                    icon: icon(IconRefreshOutlineRegular),
                    "aria-label": t("reload"),
                    title: t("reload"),
                  }),
                  button(
                    t("import"),
                    () => {
                      type("toml");
                      setCustomPath(false);
                      setDetected(null);
                      path("");
                      msg("");
                      panel(true);
                      clear();
                    },
                    {
                      icon: icon(IconDownloadOutlineRegular),
                      title: t("importTip"),
                    },
                  ),
                ),
              ),
            (message || busy) &&
              h(
                "p",
                { className: "notice", role: "status" },
                message || t("working"),
              ),
            migrationCard,
            importPanel,
            !imports &&
              h(
                "div",
                {
                  className: "list",
                  role: "tabpanel",
                  id:
                    ids +
                    "-filter-" +
                    (filter ? "attention" : "all") +
                    "-panel",
                  "aria-labelledby":
                    ids + "-filter-" + (filter ? "attention" : "all"),
                },
                rows.length
                  ? rows.map(row)
                  : h(
                      "p",
                      { className: "item muted" },
                      t(data ? (filter ? "none" : "empty") : "load"),
                    ),
              ),
          );
          if (view !== "dialog") return content;
          return h(
            Modal,
            {
              open: true,
              title,
              closeLabel: t("closePanel"),
              onClose,
              className: "mcpdesk-modal",
              contentClassName: "mcpdesk-scroll",
            },
            content,
          );
        }
        function PluginManagerView() {
          const [records, setRecords] = useState(null),
            [error, setError] = useState(""),
            [screen, show] = useState(null),
            [refresh, reload] = useState(0);
          useEffect(() => {
            const c = new AbortController();
            setError("");
            api({ action: "codexPlugins" }, c.signal)
              .then((v) => {
                if (!c.signal.aborted) setRecords(v.plugins);
              })
              .catch((e) => {
                if (!c.signal.aborted) setError(e.message);
              });
            return () => c.abort();
          }, [refresh]);
          const close = () => {
            show(null);
            reload((n) => n + 1);
          };
          return h(
            "section",
            { className: "mcpdesk" },
            h("style", null, css),
            h(
              "div",
              { className: "toolbar" },
              h("h2", null, t("managedPlugins")),
              h(
                "div",
                { className: "actions" },
                btn(null, () => reload((n) => n + 1), {
                  variant: "ghost",
                  icon: icon(IconRefreshOutlineRegular),
                  "aria-label": t("reload"),
                  title: t("reload"),
                }),
                btn(t("linkOld"), () => show({ mode: "link" })),
                btn(t("import"), () => show({ mode: "import" }), {
                  variant: "primary",
                  icon: icon(IconPlusOutlineRegular),
                  title: t("importTip"),
                }),
              ),
            ),
            error && h("p", { role: "alert", className: "notice" }, error),
            records === null
              ? !error && h("p", { className: "muted" }, t("load"))
              : !records.length
                ? h("p", { className: "muted" }, t("noManagedPlugins"))
                : h(
                    "div",
                    { className: "list" },
                    records.map((r) =>
                      h(
                        "article",
                        { key: r.id, className: "row" },
                        h(
                          "span",
                          { className: "art", "aria-hidden": true },
                          h(PluginArtworkDefault, { size: 32 }),
                        ),
                        h(
                          "div",
                          { className: "grow" },
                          h("strong", null, r.name),
                          h(
                            "div",
                            { className: "muted", title: r.path },
                            r.marketplace || r.path,
                            " · ",
                            r.version || t("unversioned"),
                          ),
                          h(
                            "small",
                            null,
                            r.servers.length +
                              " MCP · " +
                              r.skills.length +
                              " Skills",
                          ),
                        ),
                        r.candidate === null
                          ? h("small", null, t("missingCache"))
                          : r.candidate !== r.version &&
                              h(
                                "small",
                                null,
                                t("newVersion") + " " + r.candidate,
                              ),
                        btn(
                          t("unlinkPlugin"),
                          async () => {
                            if (
                              !window.confirm(
                                r.name + "\n" + t("confirmUnlink"),
                              )
                            )
                              return;
                            try {
                              await api({
                                action: "unlinkCodexPlugin",
                                id: r.id,
                                revision: r.receiptRevision,
                              });
                              reload((n) => n + 1);
                            } catch (e) {
                              setError(e.message);
                            }
                          },
                          { variant: "ghost" },
                        ),
                        btn(
                          t("checkUpdate"),
                          () => show({ mode: "update", id: r.id }),
                          { disabled: r.candidate === null },
                        ),
                      ),
                    ),
                  ),
            screen?.mode === "import" &&
              h(Panel, {
                view: "dialog",
                initialImport: true,
                initialKind: "plugin",
                onImported: close,
                onClose: close,
              }),
            screen &&
              screen.mode !== "import" &&
              h(PluginChangeDialog, { target: screen, onClose: close }),
          );
        }

        function PluginChangeDialog({ target, onClose }) {
          const linking = target.mode === "link";
          const [cache, setCache] = useState([]),
            [manual, setManual] = useState(false),
            [location, setLocation] = useState(""),
            [preview, setPreview] = useState(null),
            [selected, setSelected] = useState([]),
            [busy, setBusy] = useState(false),
            [error, setError] = useState("");
          const life = useRef(),
            lock = useRef(false);
          const request = { mode: target.mode, id: target.id, location };
          async function run(apply) {
            if (lock.current) return;
            const signal = life.current.signal;
            lock.current = apply ? "write" : "read";
            setBusy(true);
            setError("");
            try {
              if (apply) {
                await api(
                  {
                    action: "applyPluginChange",
                    ...request,
                    revision: preview.revision,
                    components: selected,
                  },
                  signal,
                );
                if (!signal.aborted) onClose();
              } else {
                const result = await api(
                  { action: "previewPluginChange", ...request },
                  signal,
                );
                if (!signal.aborted) {
                  setPreview(result);
                  setSelected(
                    result.rows
                      .filter((r) => r.status === "match")
                      .map((r) => r.key),
                  );
                }
              }
            } catch (e) {
              if (!signal.aborted) {
                setError(e.message);
                setPreview(null);
              }
            } finally {
              if (!signal.aborted) {
                lock.current = false;
                setBusy(false);
              }
            }
          }
          useEffect(() => {
            const controller = new AbortController();
            life.current = controller;
            if (linking) {
              api({ action: "detectCodexPlugins" }, controller.signal)
                .then((v) => {
                  if (!controller.signal.aborted) {
                    setCache(v.plugins);
                    if (v.plugins.length === 1) setLocation(v.plugins[0].path);
                  }
                })
                .catch((e) => {
                  if (!controller.signal.aborted) setError(e.message);
                });
            } else run(false);
            return () => {
              lock.current = false;
              controller.abort();
            };
          }, []);
          const choose = (next) => {
            setLocation(next);
            setPreview(null);
            setSelected([]);
            setError("");
          };
          return h(
            Modal,
            {
              open: true,
              title: t(linking ? "linkOld" : "updatePreview"),
              onClose: lock.current === "write" ? () => {} : onClose,
              closeLabel: t("closePanel"),
              className: "mcpdesk-modal",
              contentClassName: "mcpdesk-scroll",
            },
            h(
              "div",
              { className: "mcpdesk" },
              linking &&
                h(
                  "div",
                  { className: "sub" },
                  h("small", null, t("linkHint")),
                  h(
                    "label",
                    null,
                    t(manual ? "path" : "cachedPlugins"),
                    manual
                      ? h(Input, {
                          value: location,
                          disabled: busy,
                          onChange: (e) => choose(e.target.value),
                        })
                      : h(
                          "select",
                          {
                            value: location,
                            disabled: busy,
                            onChange: (e) => choose(e.target.value),
                          },
                          h("option", { value: "" }, t("choosePlugin")),
                          cache.map((p) =>
                            h(
                              "option",
                              { key: p.path, value: p.path },
                              p.name +
                                " · " +
                                p.version +
                                " · " +
                                p.marketplace,
                            ),
                          ),
                        ),
                  ),
                  h(
                    "div",
                    { className: "toolbar" },
                    btn(
                      t(manual ? "usePluginList" : "manualPlugin"),
                      () => {
                        setManual(!manual);
                        choose("");
                      },
                      { variant: "ghost", disabled: busy },
                    ),
                    btn(t("checkMatch"), () => run(false), {
                      disabled: busy || !location.trim(),
                    }),
                  ),
                ),
              error && h("p", { className: "notice", role: "alert" }, error),
              busy &&
                h("p", { className: "muted", role: "status" }, t("working")),
              !linking &&
                !preview &&
                !busy &&
                error &&
                btn(t("checkUpdate"), () => run(false)),
              preview &&
                h(
                  "div",
                  { className: "sub" },
                  h(
                    "div",
                    null,
                    h("strong", null, preview.name),
                    h(
                      "div",
                      { className: "muted" },
                      [preview.previousVersion, preview.version]
                        .filter(Boolean)
                        .join(" → ") || t("unversioned"),
                    ),
                    h("small", null, preview.source),
                  ),
                  preview.rows.map((r, i) =>
                    h(
                      "div",
                      { className: "preview", key: r.key + i },
                      h(
                        "label",
                        { className: "line" },
                        ["available", "match"].includes(r.status) &&
                          h("input", {
                            type: "checkbox",
                            disabled: busy,
                            checked: selected.includes(r.key),
                            onChange: (e) =>
                              setSelected(
                                e.target.checked
                                  ? [...selected, r.key]
                                  : selected.filter((k) => k !== r.key),
                              ),
                          }),
                        h("strong", null, r.name),
                        h("small", null, r.kind === "mcp" ? "MCP" : "Skill"),
                      ),
                      h(
                        "small",
                        null,
                        t("change_" + r.status),
                        r.reason ? " · " + r.reason : "",
                      ),
                      r.changes?.map((d) =>
                        h(
                          "code",
                          { key: d.field },
                          d.field + " · " + d.before + " → " + d.after,
                        ),
                      ),
                      r.destination && h("code", null, r.destination),
                      r.scope && h("small", null, "OAuth · " + r.scope),
                    ),
                  ),
                  !preview.rows.length &&
                    h("p", { className: "muted" }, t("zero")),
                  h(
                    "div",
                    { className: "footer" },
                    btn(
                      t(linking ? "confirmLink" : "applyUpdate"),
                      () => run(true),
                      {
                        variant: "primary",
                        disabled:
                          busy ||
                          !preview.canApply ||
                          (!preview.changed && !selected.length),
                      },
                    ),
                  ),
                ),
            ),
          );
        }
        function ConnectorActions() {
          const [mode, setMode] = useState(null);
          return h(
            R.Fragment,
            null,
            h("style", null, css),
            btn(
              h("span", { className: "mcpdesk-entry-label" }, t("diagnostics")),
              () => setMode("manage"),
              {
                "aria-label": t("diagnostics"),
                title: t("diagnosticsTip"),
                className: "mcpdesk-entry",
                icon: icon(IconSettingsOutlineRegular),
              },
            ),
            btn(
              h("span", { className: "mcpdesk-entry-label" }, t("import")),
              () => setMode("import"),
              {
                "aria-label": t("import"),
                title: t("importTip"),
                className: "mcpdesk-entry",
                icon: icon(IconDownloadOutlineRegular),
              },
            ),
            mode &&
              h(Panel, {
                view: "dialog",
                initialImport: mode === "import",
                onClose: () => setMode(null),
              }),
          );
        }
        ctx.slots.inject("plugins.tab", () =>
          ctx.slots.register(
            {
              name: "plugins.tab",
              id: "dsh-mcp-manage-codex",
              label: () => t("managedPlugins"),
              locale: "mcpDesk",
            },
            PluginManagerView,
          ),
        );
        ctx.slots.inject("connectors.actions", () =>
          ctx.slots.register(
            {
              name: "connectors.actions",
              id: "mcp-desk-managed",
              locale: "mcpDesk",
            },
            ConnectorActions,
          ),
        );
        ctx.slots.inject("plugins.bundle.config", () =>
          ctx.slots.register(
            {
              name: "plugins.bundle.config",
              key: "@morsewayne/dsh-mcp-manage",
              locale: "mcpDesk",
            },
            Panel,
          ),
        );
        ctx.slots.inject("settings.section", () =>
          ctx.slots.register(
            {
              name: "settings.section",
              id: "mcp-desk",
              order: 46,
              label: () => t("nav"),
              locale: "mcpDesk",
            },
            Panel,
          ),
        );
      },
    };
  },
});
