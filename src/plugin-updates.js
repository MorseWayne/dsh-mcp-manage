import {
  findServerRow,
  listServerRows,
  occupiedNames,
  rowsRevision,
} from "./server-rows.js";
import semver from "semver";
import {
  check,
  credential,
  optionalSnapshot,
  own,
  UserError,
} from "./common.js";
import {
  applyServerRows,
  convert,
  detectCodexPlugins,
  identifyPlugin,
  loadSource,
} from "./imports.js";
import {
  installedSkillDigest,
  installSkills,
  previewSkills,
} from "./skills.js";
import {
  assertUnowned,
  changeReceipts,
  fingerprint,
  readReceipts,
  serverBaseline,
} from "./plugin-receipts.js";

function compare(a, b) {
  if (a === "local" || b === "local")
    return Number(a === "local") - Number(b === "local");
  if (semver.valid(a) && semver.valid(b)) return semver.compareBuild(a, b);
  return a < b ? -1 : a > b ? 1 : 0;
}
function candidate(record, cache) {
  if (!record.marketplace)
    return { path: record.path, version: record.version };
  return cache
    .filter(
      (p) =>
        p.marketplace === record.marketplace &&
        p.name === record.name &&
        compare(p.version, record.version) >= 0,
    )
    .sort((a, b) => compare(b.version, a.version))[0];
}

export async function listManagedPlugins(ctx) {
  const records = await readReceipts(ctx);
  if (!records.length) return [];
  const { plugins } = await detectCodexPlugins();
  const result = [];
  for (const r of records) {
    let version;
    if (r.marketplace) version = candidate(r, plugins)?.version;
    else {
      try {
        const local = await loadSource("plugin", r.path);
        if ((local.manifestName ?? r.name) === r.name)
          version = local.manifestVersion ?? "";
      } catch {
        /* A manually selected directory may have been moved. */
      }
    }
    result.push({
      id: r.id,
      receiptRevision: fingerprint(r),
      name: r.name,
      marketplace: r.marketplace,
      path: r.path,
      version: r.version,
      candidate: version ?? null,
      servers: Object.keys(r.servers),
      skills: Object.keys(r.skills),
    });
  }
  return result.sort(
    (a, b) =>
      a.name.localeCompare(b.name) ||
      String(a.marketplace).localeCompare(String(b.marketplace)),
  );
}

const hashField = (obj, k) => (own(obj, k) ? fingerprint(obj[k]) : null);
const blank = () => Object.create(null);
function checkSelection(selection, eligible) {
  check(
    Array.isArray(selection) &&
      selection.length <= 512 &&
      new Set(selection).size === selection.length &&
      selection.every((k) => eligible.has(k)),
    "组件选择已失效，请重新检查。",
  );
}

// Compare the effective header/env value so both v1 whole-header secrets
// and official token-only Bearer bindings can link to the same source.
async function matchesOld(ctx, r, local) {
  const field = r.entry.transport === "stdio" ? "env" : "headers";
  const literals = new Map(
    r.secrets.map(([ref, value]) => [credential(ref), value]),
  );
  for (const [key, configured] of Object.entries(r.entry[field])) {
    const token = configured.replace(/^Bearer /, "");
    if (!literals.has(token)) continue;
    const expected =
      configured.slice(0, configured.length - token.length) +
      literals.get(token);
    const match =
      /^(Bearer )?\$\{credential:(DSH_MCP_IMPORT_[0-9a-f]{32}|MCP_[A-Z0-9_]+)\}$/.exec(
        local[field]?.[key],
      );
    if (!match) return false;
    const resolved = await ctx.credentials.resolve(match[2]);
    if (
      typeof resolved?.value !== "string" ||
      (match[1] ?? "") + resolved.value !== expected
    )
      return false;
    r.entry[field][key] = local[field][key];
  }
  return Object.entries(r.entry).every(
    ([k, v]) =>
      k === "enabled" ||
      k === "toolLoading" ||
      hashField(local, k) === fingerprint(v),
  );
}

async function prepare(ctx, request, records) {
  const linking = request.mode === "link";
  const prior = records.find((r) => r.id === request.id);
  let target = request.location;
  if (!linking) {
    check(prior, "找不到已管理的插件。");
    target = candidate(prior, (await detectCodexPlugins()).plugins)?.path;
    check(target, "本机没有对应版本的来源，请先更新 Codex 缓存。");
  }
  const source = await loadSource("plugin", target);
  const origin = await identifyPlugin(source);
  check(
    linking
      ? !records.some((r) => r.id === origin.id)
      : origin.id === prior.id && origin.name === prior.name,
    "插件来源或关联已变化。",
  );
  const current = linking ? undefined : prior,
    legacy = optionalSnapshot(ctx);
  const taken = occupiedNames(ctx, legacy);
  const skillSource = await previewSkills(
    ctx,
    source.root,
    source.skillPaths,
    true,
  );
  const rows = [],
    choices = new Set(),
    operations = new Map(),
    next = { ...origin, servers: blank(), skills: blank() };
  const witnesses = [];
  function add(kind, name, status, details = {}, work) {
    const key = kind + ":" + name;
    rows.push({ kind, name, key, status, ...details });
    if (status === "available" || status === "match") choices.add(key);
    if (work) operations.set(key, work);
  }
  const foreign = (group, n) =>
    records.some((r) => r.id !== origin.id && own(r[group], n));
  check(
    source.servers &&
      typeof source.servers === "object" &&
      !Array.isArray(source.servers),
    "MCP 声明无效。",
  );
  check(
    Object.keys(source.servers).length <= 256,
    "一次最多检查 256 个 MCP 服务。",
  );
  for (const name of new Set([
    ...Object.keys(source.servers),
    ...Object.keys(current?.servers ?? {}),
  ])) {
    const base = own(current?.servers, name) ? current.servers[name] : null;
    const row = findServerRow(ctx, name);
    if (!linking && !row && own(legacy?.rawServers, name)) {
      add("mcp", name, "conflict", {
        reason:
          "此服务仍在旧版配置中，请先在运行诊断面板完成一键迁移后再更新插件。",
      });
      continue;
    }
    if (!own(source.servers, name)) {
      add("mcp", name, "retained");
      continue;
    }
    let r;
    try {
      r = convert(name, source.servers[name], source.root);
    } catch (e) {
      add("mcp", name, base ? "conflict" : "unavailable", {
        reason: e instanceof UserError ? e.message : "MCP 声明无效。",
      });
      continue;
    }
    const desired = serverBaseline(r),
      local = row?.config;
    witnesses.push([
      "mcp",
      name,
      desired.source,
      local ? fingerprint(local) : null,
    ]);
    const details = {
      destination: r.summary.destination,
      scope: r.summary.scope,
    };
    if (!base) {
      if (foreign("servers", name)) {
        add("mcp", name, "unavailable", { reason: "其他插件已管理此服务。" });
        continue;
      }
      if (linking) {
        if (!local || !row.inserted || !(await matchesOld(ctx, r, local))) {
          add("mcp", name, "unavailable", {
            reason: "没有可核实匹配的用户配置。",
          });
          continue;
        }
        for (const field of Object.keys(desired.installed))
          desired.installed[field] = hashField(local, field);
        add("mcp", name, "match", details, { baseline: desired });
      } else if (taken.has(name))
        add("mcp", name, "unavailable", { reason: "同名服务已被占用。" });
      else
        add("mcp", name, "available", details, {
          baseline: desired,
          write: {
            name,
            config: r.entry,
            secrets: r.secrets,
            disabled: r.disabled,
          },
        });
      continue;
    }
    if (!local) {
      add("mcp", name, "missing");
      continue;
    }
    if (!row.inserted) {
      add("mcp", name, "conflict", {
        reason: "服务已不属于当前 profile 的用户配置。",
      });
      continue;
    }
    const fields = [
      ...new Set([...Object.keys(base.source), ...Object.keys(desired.source)]),
    ].filter((k) => base.source[k] !== desired.source[k]);
    next.servers[name] = {
      source: desired.source,
      installed: { ...base.installed },
      bindings: desired.bindings,
    };
    if (!fields.length) {
      add(
        "mcp",
        name,
        Object.keys(base.installed).some(
          (k) => hashField(local, k) !== base.installed[k],
        )
          ? "local"
          : "unchanged",
      );
      continue;
    }
    // A credential change must not send the package's secrets to a locally
    // substituted endpoint or executable (and vice versa).
    const binding = r.entry.transport === "stdio" ? "env" : "headers";
    const connection = [
      "transport",
      "command",
      "args",
      "cwd",
      "url",
      "oauth",
      binding,
    ];
    const checked = fields.some((k) => connection.includes(k))
      ? new Set([...fields, ...connection])
      : fields;
    const conflicting = [...checked].filter(
      (k) => hashField(local, k) !== (base.installed[k] ?? null),
    );
    if (fields.includes("transport") || conflicting.length) {
      add("mcp", name, "conflict", {
        reason: fields.includes("transport")
          ? "传输方式发生变化。"
          : "本地配置已修改：" + [...new Set(conflicting)].join(", "),
      });
      continue;
    }
    let secrets = [];
    if (fields.includes(binding) && r.entry[binding]) {
      const changed = new Set();
      for (const key of Object.keys(r.entry[binding])) {
        if (
          own(base.bindings, key) &&
          base.bindings[key] === desired.bindings[key]
        )
          r.entry[binding][key] = local[binding][key];
        else changed.add(r.entry[binding][key].replace(/^Bearer /, ""));
      }
      secrets = r.secrets.filter(([ref]) => changed.has(credential(ref)));
      desired.installed[binding] = fingerprint(r.entry[binding]);
    }
    const config = { ...local };
    for (const field of fields) {
      if (own(r.entry, field)) config[field] = r.entry[field];
      else delete config[field];
    }
    for (const k of fields) {
      if (own(r.entry, k))
        next.servers[name].installed[k] = desired.installed[k];
      else delete next.servers[name].installed[k];
    }
    const changes = fields.map((k) => {
      const display = (value) => {
        if (value === undefined) return "—";
        if (k === "env" || k === "headers")
          return Object.keys(value).join(", ") || "—";
        if (k === "oauth") return value?.scope || "OAuth";
        return Array.isArray(value) ? JSON.stringify(value) : String(value);
      };
      return {
        field: k,
        before: display(local[k]),
        after: display(r.entry[k]),
      };
    });
    add(
      "mcp",
      name,
      "update",
      { changes },
      { write: { name, row, config, secrets } },
    );
  }

  const skillNames = new Set(skillSource.rows.map((r) => r.name));
  for (const name of new Set([
    ...skillNames,
    ...Object.keys(current?.skills ?? {}),
  ])) {
    const owned = own(current?.skills, name),
      base = owned ? current.skills[name] : null;
    const item = skillSource.eligible.get(name);
    if (!item) {
      const reason = skillSource.rows.find(
        (s) => s.blocked && s.name === name,
      )?.blocked;
      const unreadable = skillSource.rows.some((s) => s.blocked);
      add(
        "skill",
        name,
        owned ? (unreadable ? "conflict" : "retained") : "unavailable",
        {
          reason:
            reason ?? (unreadable ? "部分 Skill 来源无法核实。" : undefined),
        },
      );
      continue;
    }
    let digest;
    try {
      digest = await installedSkillDigest(ctx, name);
    } catch {
      add("skill", name, owned ? "conflict" : "unavailable", {
        reason: "无法核实本地 Skill。",
      });
      continue;
    }
    witnesses.push(["skill", name, item.digest, digest]);
    if (!owned) {
      if (foreign("skills", name)) {
        add("skill", name, "unavailable", {
          reason: "其他插件已管理此 Skill。",
        });
        continue;
      }
      if (linking && digest === item.digest)
        add("skill", name, "match", {}, { baseline: item.digest });
      else if (!linking && digest === null)
        add("skill", name, "available", {}, { baseline: item.digest, item });
      else
        add("skill", name, "unavailable", {
          reason: linking
            ? "没有内容一致的本地 Skill。"
            : "同名 Skill 已存在。",
        });
    } else if (digest === null) add("skill", name, "missing");
    else if (item.digest !== base && digest !== base && digest !== item.digest)
      add("skill", name, "conflict", {
        reason: "本地和来源都修改了此 Skill。",
      });
    else {
      next.skills[name] = item.digest;
      if (item.digest === base || digest === item.digest)
        add("skill", name, digest === item.digest ? "unchanged" : "local");
      else
        add(
          "skill",
          name,
          "update",
          {},
          { item: { ...item, previousDigest: base } },
        );
    }
  }
  const revision = fingerprint([
    origin,
    current ?? null,
    legacy?.revision ?? null,
    rowsRevision(listServerRows(ctx)),
    rows,
    witnesses,
  ]);
  const preview = {
    revision,
    rows,
    source: origin.path,
    name: origin.name,
    version: origin.version,
    previousVersion: current?.version,
    canApply: !rows.some((r) => r.status === "conflict"),
    changed:
      !linking &&
      (current.version !== origin.version ||
        current.path !== origin.path ||
        rows.some((r) => ["update", "missing", "retained"].includes(r.status))),
  };
  return { preview, next, choices, operations };
}

export async function pluginChange(ctx, request, apply) {
  check(["link", "update"].includes(request.mode), "无效的插件操作。");
  if (!apply)
    return (await prepare(ctx, request, await readReceipts(ctx))).preview;
  return changeReceipts(ctx, async (records, save) => {
    const { preview, next, choices, operations } = await prepare(
      ctx,
      request,
      records,
    );
    check(
      preview.revision === request.revision && preview.canApply,
      "预览已变化或存在冲突，请重新检查。",
    );
    const selected = request.components ?? [];
    checkSelection(selected, choices);
    check(preview.changed || selected.length, "没有要保存的变更。");
    const writes = [],
      skills = [];
    for (const row of preview.rows) {
      if (!selected.includes(row.key) && row.status !== "update") continue;
      const work = operations.get(row.key);
      if (work.baseline)
        next[row.kind === "mcp" ? "servers" : "skills"][row.name] =
          work.baseline;
      if (work.item) skills.push(work.item);
      if (work.write) writes.push(work.write);
    }
    assertUnowned(
      records,
      next.id,
      Object.keys(next.servers),
      Object.keys(next.skills),
    );
    save(next);
    await installSkills(ctx, skills, async () => {
      await applyServerRows(ctx, writes);
    });
    return { saved: true };
  });
}

export function unlinkPlugin(ctx, id, revision) {
  return changeReceipts(ctx, (records, _save, remove) => {
    const record = records.find((r) => r.id === id);
    check(
      record && fingerprint(record) === revision,
      "插件关联已变化，请刷新。",
    );
    remove(id);
    return {};
  });
}
