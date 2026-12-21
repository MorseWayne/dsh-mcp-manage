// A receipt belongs to one DSH profile and one Codex source. Store only
// fingerprints of imported fields, never literal credential values.
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { mkdir, realpath, lstat } from "node:fs/promises";
import path from "node:path";
import { check, plain, UserError } from "./common.js";

export function fingerprint(value) {
  const canonical = (v) =>
    Array.isArray(v)
      ? v.map(canonical)
      : plain(v)
        ? Object.fromEntries(
            Object.keys(v)
              .sort()
              .map((k) => [k, canonical(v[k])]),
          )
        : v;
  return createHash("sha256")
    .update(JSON.stringify(canonical(value)))
    .digest("hex");
}

export function pluginIdentity(source, cached) {
  const name =
    cached?.name ?? source.manifestName ?? path.basename(source.root);
  const marketplace = cached?.marketplace ?? null;
  return {
    id: fingerprint(
      marketplace ? ["cache", marketplace, name] : ["directory", source.root],
    ),
    marketplace,
    name,
    path: source.root,
    version: cached?.version ?? source.manifestVersion ?? "",
  };
}

export function serverBaseline(converted) {
  const source = {},
    installed = {},
    bindings = {};
  const literals = new Map(
    converted.secrets.flatMap(([ref, value]) => {
      const binding = "${credential:" + ref + "}";
      return [
        [binding, value],
        ["Bearer " + binding, "Bearer " + value],
      ];
    }),
  );
  for (const [field, value] of Object.entries(converted.entry)) {
    if (
      field === "serverName" ||
      field === "enabled" ||
      field === "toolLoading"
    )
      continue;
    installed[field] = fingerprint(value);
    const normalized =
      field === "headers" || field === "env"
        ? Object.fromEntries(
            Object.entries(value).map(([k, v]) => [
              k,
              literals.has(v)
                ? ["literal", literals.get(v)]
                : ["configured", v],
            ]),
          )
        : value;
    if (field === "headers" || field === "env")
      for (const [key, val] of Object.entries(normalized))
        bindings[key] = fingerprint(val);
    source[field] = fingerprint(normalized);
  }
  return { source, installed, bindings };
}

async function database(ctx, write) {
  const parent = path.join(
    await realpath(ctx.profileContext.dir),
    "dsh-mcp-manage",
  );
  if (write) await mkdir(parent, { recursive: true, mode: 0o700 });
  const file = path.join(parent, "plugins.sqlite");
  const info = await lstat(file).catch((e) => {
    if (e.code === "ENOENT") return null;
    throw e;
  });
  if (!info && !write) return;
  check(!info || info.isFile(), "插件管理记录必须是普通文件。");
  check((await realpath(parent)) === parent, "插件记录目录不能是符号链接。");
  const db = new DatabaseSync(file, { readOnly: !write });
  try {
    if (write)
      db.exec(
        "CREATE TABLE IF NOT EXISTS plugins (id TEXT PRIMARY KEY, receipt TEXT NOT NULL)",
      );
  } catch (error) {
    db.close();
    throw error;
  }
  return db;
}
function records(db) {
  return db
    .prepare("SELECT receipt FROM plugins ORDER BY id")
    .all()
    .map((r) => JSON.parse(r.receipt));
}
export async function readReceipts(ctx) {
  const db = await database(ctx, false);
  if (!db) return [];
  try {
    return records(db);
  } finally {
    db.close();
  }
}
export async function changeReceipts(ctx, run) {
  const db = await database(ctx, true);
  try {
    try {
      db.exec("BEGIN IMMEDIATE");
    } catch (e) {
      if (e.errcode === 5)
        throw new UserError("其他插件操作正在保存，请刷新后重试。");
      throw e;
    }
    const save = (receipt) =>
      db
        .prepare("INSERT OR REPLACE INTO plugins(id,receipt) VALUES (?,?)")
        .run(receipt.id, JSON.stringify(receipt));
    const result = await run(records(db), save, (id) =>
      db.prepare("DELETE FROM plugins WHERE id = ?").run(id),
    );
    db.exec("COMMIT");
    return result;
  } finally {
    db.close();
  }
}
export function assertUnowned(receipts, id, names, skills) {
  for (const r of receipts)
    if (r.id !== id) {
      check(
        !names.some((n) => Object.hasOwn(r.servers, n)) &&
          !skills.some((n) => Object.hasOwn(r.skills, n)),
        "所选组件已由其他 Codex 插件管理。",
      );
    }
}
