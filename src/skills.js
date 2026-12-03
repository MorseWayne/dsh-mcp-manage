import { constants } from "node:fs";
import {
  lstat,
  mkdir,
  mkdtemp,
  open,
  readdir,
  realpath,
  rename,
  stat,
  rm,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { parse } from "yaml";
import { check, plain, UserError } from "./common.js";

async function statIfPresent(file) {
  try {
    return await lstat(file);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}

function metadata(bytes) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(
    bytes.toString("utf8"),
  );
  check(match, "SKILL.md 缺少 YAML frontmatter。");
  let data;
  try {
    data = parse(match[1]);
  } catch {
    throw new UserError("SKILL.md frontmatter 无法解析。");
  }
  check(
    plain(data) &&
      typeof data.name === "string" &&
      /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(data.name) &&
      typeof data.description === "string" &&
      data.description.trim(),
    "Skill 需要 DSH 可识别的 name 和 description。",
  );
  for (const key of [
    "disableModelInvocation",
    "modelInvocable",
    "userInvocable",
  ])
    check(!Object.hasOwn(data, key), "Skill 使用 DSH 不支持的调用策略：" + key);
  for (const key of ["disable-model-invocation", "user-invocable"])
    check(
      !Object.hasOwn(data, key) ||
        (["boolean", "number", "string"].includes(typeof data[key]) &&
          /^(true|false|yes|no|on|off|0|1)$/i.test(String(data[key]))),
      "无效的 Skill 调用策略：" + key,
    );
  return { name: data.name, description: data.description };
}

// Hash exactly what will be installed. Copy only regular files below the
// selected bundle; a changed resource invalidates the earlier preview.
async function visitBundle(dir, budget, dest) {
  const hash = createHash("sha256");
  let meta;
  async function visit(rel) {
    const source = path.join(dir, rel);
    check((await realpath(source)) === source, "Skill 内含符号链接。");
    const rows = await readdir(source, { withFileTypes: true });
    rows.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const row of rows) {
      const item = path.join(rel, row.name),
        file = path.join(dir, item);
      check(++budget.entries <= 4096, "所选插件的 Skill 文件过多。");
      check(
        !row.isSymbolicLink() && (row.isFile() || row.isDirectory()),
        "Skill 内含符号链接或特殊文件。",
      );
      hash.update(JSON.stringify([item, row.isDirectory()]));
      if (row.isDirectory()) {
        if (dest) await mkdir(path.join(dest, item), { mode: 0o700 });
        await visit(item);
        continue;
      }
      const fd = await open(
        file,
        constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
      );
      try {
        const st = await fd.stat();
        const sourcePath = await realpath(file);
        const current = await stat(sourcePath);
        check(
          sourcePath === file &&
            current.dev === st.dev &&
            current.ino === st.ino,
          "Skill 资源路径已变化。",
        );
        check(
          st.isFile() &&
            st.size <= 16 * 1024 * 1024 &&
            (budget.bytes += st.size) <= 64 * 1024 * 1024,
          "Skill 路径变化或资源超出导入大小限制。",
        );
        const bytes = Buffer.alloc(st.size + 1);
        let offset = 0;
        while (offset < bytes.length) {
          const { bytesRead } = await fd.read(
            bytes,
            offset,
            bytes.length - offset,
            offset,
          );
          if (!bytesRead) break;
          offset += bytesRead;
        }
        check(offset === st.size, "Skill 文件已变化，请重新预览。");
        const contents = bytes.subarray(0, offset),
          mode = 0o600 | (st.mode & 0o100);
        hash.update(JSON.stringify([mode, offset])).update(contents);
        if (item === "SKILL.md") meta = metadata(contents);
        if (dest)
          await writeFile(path.join(dest, item), contents, {
            flag: "wx",
            mode,
          });
      } finally {
        await fd.close();
      }
    }
  }
  await visit("");
  check(meta, "目录内没有 SKILL.md。");
  return { ...meta, dir, digest: hash.digest("hex") };
}

async function managedRoot(ctx) {
  return path.join(
    await realpath(ctx.profileContext.dir),
    "dsh-mcp-manage",
    "skills",
  );
}

export async function installedSkillDigest(ctx, name) {
  check(/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name), "无效的 Skill 名称。");
  const dir = path.join(await managedRoot(ctx), name);
  if (!(await statIfPresent(dir))) return null;
  return (await visitBundle(dir, { entries: 0, bytes: 0 })).digest;
}

export async function previewSkills(
  ctx,
  root,
  declared,
  includeInstalled = false,
) {
  const paths =
    declared === undefined
      ? ["skills"]
      : Array.isArray(declared)
        ? declared
        : [declared];
  const candidates = new Set(),
    rows = [],
    eligible = new Map();
  check(paths.length <= 256, "Skill 来源过多。");
  for (const rel of paths) {
    try {
      check(
        typeof rel === "string" &&
          rel &&
          !path.isAbsolute(rel) &&
          !rel.split(/[\\/]/).includes(".."),
        "Skill 声明须位于插件目录内。",
      );
      let dir = path.resolve(root, rel);
      if (path.basename(dir) === "SKILL.md") dir = path.dirname(dir);
      const info = await statIfPresent(dir);
      if (!info && declared === undefined) continue;
      check(
        info?.isDirectory() && (await realpath(dir)) === dir,
        "Skill 声明不是插件内的普通目录。",
      );
      if (await statIfPresent(path.join(dir, "SKILL.md"))) candidates.add(dir);
      else
        for (const row of await readdir(dir, { withFileTypes: true })) {
          if (
            row.isDirectory() &&
            (await statIfPresent(path.join(dir, row.name, "SKILL.md")))
          )
            candidates.add(path.join(dir, row.name));
          if (row.isSymbolicLink())
            rows.push({ name: row.name, blocked: "不导入符号链接。" });
        }
    } catch (error) {
      rows.push({
        name: typeof rel === "string" ? rel : "Skills",
        blocked:
          error instanceof UserError
            ? error.message
            : "无法读取 Skill 声明目录。",
      });
    }
  }
  check(candidates.size <= 256, "一次最多预览 256 个 Skill。");
  const budget = { bytes: 0, entries: 0 },
    seen = new Map();
  const destination = candidates.size ? await managedRoot(ctx) : undefined;
  for (const dir of candidates) {
    try {
      const item = await visitBundle(dir, budget);
      const summary = { name: item.name, description: item.description };
      const previous = seen.get(item.name);
      if (previous) {
        previous.blocked = summary.blocked = "插件中有多个同名 Skill。";
        eligible.delete(item.name);
      } else if (
        !includeInstalled &&
        (await statIfPresent(path.join(destination, item.name)))
      )
        summary.blocked = "同名 Skill 已导入。";
      else eligible.set(item.name, item);
      seen.set(item.name, summary);
      rows.push(summary);
    } catch (error) {
      rows.push({
        name: path.basename(dir),
        blocked:
          error instanceof UserError ? error.message : "无法读取 Skill 目录。",
      });
    }
  }
  return { rows, eligible };
}

async function registerRoot(ctx, root) {
  const presets = ctx.configEditor
    .entries()
    .filter(
      (r) =>
        r.options.name === "@deepseek-ai/dsh-agent-preset" &&
        r.options.config?.id === "standard",
    );
  check(presets.length === 1, "找不到唯一的 Standard 预设。");
  function provider(config) {
    const matches = config.plugins?.filter(
      (p) => p.name === "@deepseek-ai/dsh-skill-filesystem" && !p.disabled,
    );
    check(
      matches?.length === 1,
      "Standard 预设需要一个启用的文件系统 Skill 提供方。",
    );
    const p = matches[0];
    check(
      !p.config || (plain(p.config) && !Object.hasOwn(p.config, "__jsExpr")),
      "无法修改动态 Skill 配置。",
    );
    check(
      p.config?.customSkillDirs === undefined ||
        Array.isArray(p.config.customSkillDirs),
      "无法追加到动态 Skill 目录。",
    );
    return p;
  }
  const row = presets[0];
  if (provider(row.options.config).config?.customSkillDirs?.includes(root))
    return;
  await ctx.configEditor.edit(row, (current) => {
    const p = provider(current),
      dirs = p.config?.customSkillDirs ?? [];
    if (dirs.includes(root)) return current;
    return {
      ...current,
      plugins: current.plugins.map((item) =>
        item === p
          ? { ...p, config: { ...p.config, customSkillDirs: [...dirs, root] } }
          : item,
      ),
    };
  });
}

export async function installSkills(ctx, items, saveServers) {
  if (!items.length) return saveServers();
  const root = await managedRoot(ctx),
    parent = path.dirname(root);
  await mkdir(parent, { recursive: true, mode: 0o700 });
  check((await realpath(parent)) === parent, "Skill 目标目录不能是符号链接。");
  await mkdir(root, { recursive: true, mode: 0o700 });
  check((await realpath(root)) === root, "Skill 目标目录不能是符号链接。");
  const stage = await mkdtemp(path.join(parent, ".import-")),
    published = [],
    backups = [];
  let preserveBackups = false;
  try {
    const budget = { bytes: 0, entries: 0 };
    for (const item of items) {
      const dst = path.join(stage, item.name);
      await mkdir(dst, { mode: 0o700 });
      const copied = await visitBundle(item.dir, budget, dst);
      check(copied.digest === item.digest, "Skill 内容已变化，请重新预览。");
    }
    for (const item of items) {
      const dst = path.join(root, item.name);
      if (item.previousDigest) {
        const backup = path.join(stage, ".previous-" + item.name);
        await rename(dst, backup);
        backups.push({ backup, dst });
        check(
          (await visitBundle(backup, { entries: 0, bytes: 0 })).digest ===
            item.previousDigest,
          "已安装的 Skill 已变化，请重新预览。",
        );
      }
      // mkdir exclusively reserves the name across concurrent imports.
      try {
        await mkdir(dst, { mode: 0o700 });
      } catch (error) {
        if (error.code === "EEXIST")
          throw new UserError("同名 Skill 已导入，请重新预览。");
        throw error;
      }
      published.push(dst);
      await rename(path.join(stage, item.name), dst);
    }
    await registerRoot(ctx, root);
    await saveServers();
  } catch (error) {
    preserveBackups = backups.length > 0;
    for (const dst of published.reverse())
      await rm(dst, { recursive: true, force: true });
    for (const { backup, dst } of backups.reverse()) await rename(backup, dst);
    preserveBackups = false;
    throw error;
  } finally {
    if (!preserveBackups) await rm(stage, { recursive: true, force: true });
  }
}
