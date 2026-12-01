#!/usr/bin/env node
/**
 * Generate multi-platform release promotion drafts and webhook payloads
 * from package.json, paseo-plugin.json, and release notes / git log.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PROTECTED_TOP_DIRS = new Set([
  ".git",
  ".github",
  "client",
  "scripts",
  "server",
  "shared",
  "tests",
]);
const TAG_PATTERN = /^v[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$/;

function requireValue(argv, index, flag) {
  const value = argv[index + 1];
  if (!value || value.startsWith("--")) {
    throw new Error(`Missing value for ${flag}`);
  }
  return value;
}

function parseArgs(argv) {
  const args = {
    tag: "",
    notesFile: "",
    outDir: path.join(rootDir, "dist", "promo"),
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--tag") {
      args.tag = requireValue(argv, i, "--tag");
      i++;
    } else if (arg === "--notes-file") {
      args.notesFile = requireValue(argv, i, "--notes-file");
      i++;
    } else if (arg === "--out-dir") {
      args.outDir = path.resolve(requireValue(argv, i, "--out-dir"));
      i++;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  if (args.tag && !TAG_PATTERN.test(args.tag)) {
    throw new Error(`Invalid SemVer tag '${args.tag}'. Expected vX.Y.Z`);
  }

  const relOut = path.relative(rootDir, args.outDir);
  if (relOut.startsWith("..") || path.isAbsolute(relOut)) {
    throw new Error(`--out-dir must stay inside the repository: ${args.outDir}`);
  }
  const topSegment = relOut.split(path.sep)[0];
  if (!topSegment || topSegment === "." || PROTECTED_TOP_DIRS.has(topSegment)) {
    throw new Error(`--out-dir cannot target protected directory: ${args.outDir}`);
  }

  return args;
}

function readJson(relPath) {
  return JSON.parse(readFileSync(path.join(rootDir, relPath), "utf8"));
}

function getRecentCommits(targetTag) {
  try {
    const tags = execFileSync("git", ["tag", "--list", "v*", "--sort=-v:refname"], {
      cwd: rootDir,
      encoding: "utf8",
    })
      .trim()
      .split("\n")
      .filter((t) => TAG_PATTERN.test(t));

    let logArgs = ["log", "-n", "8", "--pretty=format:- %s"];
    if (tags.length > 0) {
      const targetIndex = tags.indexOf(targetTag);
      if (targetIndex >= 0 && tags[targetIndex + 1]) {
        logArgs = ["log", `${tags[targetIndex + 1]}..${targetTag}`, "--pretty=format:- %s"];
      } else if (targetIndex === -1) {
        logArgs = ["log", `${tags[0]}..HEAD`, "--pretty=format:- %s"];
      }
    }

    const out = execFileSync("git", logArgs, { cwd: rootDir, encoding: "utf8" }).trim();
    if (out) return out;
  } catch {
    // fallback below
  }
  return "- Gitea issue-to-PR automated pipeline with an embedded DAG engine and automated quality gates.";
}

function truncateToGraphemes(text, maxGraphemes) {
  const segmenter = new Intl.Segmenter("en", { granularity: "grapheme" });
  const graphemes = Array.from(segmenter.segment(text), (s) => s.segment);
  if (graphemes.length <= maxGraphemes) return text;
  if (maxGraphemes <= 1) return "";
  return `${graphemes.slice(0, maxGraphemes - 1).join("")}…`;
}

function buildSocialPost({ name, tag, highlight, repoUrl, installCmd }) {
  const header = `${name} ${tag} for Paseo is out!`;
  const footer = [
    `GitHub & docs: ${repoUrl}`,
    `Install: ${installCmd}`,
    `#Paseo #AIAgents #Gitea`,
  ].join("\n");

  const fixedOverhead = `${header}\n\n\n\n${footer}`;
  const segmenter = new Intl.Segmenter("en", { granularity: "grapheme" });
  const fixedLen = Array.from(segmenter.segment(fixedOverhead)).length;
  const maxHighlightLen = Math.max(0, 280 - fixedLen);
  const fittedHighlight = truncateToGraphemes(highlight, maxHighlightLen);

  return [header, "", fittedHighlight, "", footer]
    .filter((line, idx) => idx !== 2 || line)
    .join("\n");
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const pkg = readJson("package.json");
  const manifest = readJson("paseo-plugin.json");

  const version = pkg.version;
  const tag = args.tag || `v${version}`;
  const paseoReq = manifest.requirements?.paseo ?? ">=0.17.3";
  const repoUrl = "https://github.com/CoDevAI-cc/paseo-gitea-workflow";
  const installCmd = "paseo plugin install git:CoDevAI-cc/paseo-gitea-workflow";

  let releaseNotes = "";
  if (args.notesFile) {
    if (!existsSync(args.notesFile)) {
      throw new Error(`--notes-file does not exist: ${args.notesFile}`);
    }
    releaseNotes = readFileSync(args.notesFile, "utf8").trim();
  }
  if (!releaseNotes) {
    releaseNotes = getRecentCommits(tag);
  }

  const shortHighlight =
    releaseNotes
      .split("\n")
      .map((line) => line.replace(/^[-*#>\s]+/, "").trim())
      .find((line) => line.length > 0 && line.length <= 120) ?? manifest.description;

  const socialEn = buildSocialPost({
    name: manifest.name,
    tag,
    highlight: shortHighlight,
    repoUrl,
    installCmd,
  });

  const communityEn = [
    `# Show HN / Reddit: ${manifest.name} ${tag} — Gitea issue-to-PR automation for Paseo`,
    "",
    `When a coding agent picks up a Gitea issue inside Paseo, three things break fast:`,
    `1. Plans and PRs ship without an independent review or verification pass.`,
    `2. Issue triage, workflow state, and approval gates live outside the agent workspace.`,
    `3. Every repo needs bespoke glue scripts for labels, credentials, and branch policies.`,
    "",
    `**${manifest.name} (${tag})** solves this inside Paseo:`,
    `- **Zero-config Gitea discovery**: Resolves hosts and \`owner/repo\` from Git \`origin\`, \`tea\` logins, \`GITEA_TOKEN*\` env, or the optional \`team-collab\` roster.`,
    `- **Embedded DAG engine**: Runs \`direct_pr\` (0-gate) and \`grill_plan\` (1-gate) presets with step attempts, approvals, and artifact retention in-process.`,
    `- **Automated quality gates**: Workspace verification (\`typecheck\` / \`go vet\` / \`cargo check\`) plus read-only independent review, with same-session automatic repair cycles and \`[WIP]\` delivery on blockers.`,
    `- **Unified workbench**: DAG workflow panel, review cards, Command Center entry, and host/per-project settings.`,
    "",
    `## What's New in ${tag}`,
    releaseNotes,
    "",
    `- GitHub & Docs: ${repoUrl}`,
    `- Install: \`${installCmd}\``,
  ].join("\n");

  const communityZh = [
    `# ${manifest.name} ${tag} 发布：面向 Paseo 的 Gitea Issue 到 PR 自动化流水线与质量门禁工作台`,
    "",
    `在 Paseo 中让编码智能体直接认领 Gitea Issue 交付 PR 时，最常见的工程痛点是：`,
    `1. **缺少独立校验**：计划与 PR 未经独立审查与工作区验证就直接交付；`,
    `2. **流程状态散落**：Issue 分诊、步骤执行与审批门禁散落在智能体工作区之外；`,
    `3. **仓库接入成本高**：每个仓库都要手写标签、凭据与分支策略的胶水脚本。`,
    "",
    `**${manifest.name} (${tag})** 在 Paseo 内提供完整的自动化研发流水线：`,
    `- **零配置 Gitea 发现与多身份凭据**：从 Git \`origin\`、\`tea\` 登录态、\`GITEA_TOKEN*\` 环境变量或可选 \`team-collab\` 名录自动解析；`,
    `- **进程内 DAG 引擎**：内置 \`direct_pr\`（0 卡点直通）与 \`grill_plan\`（1 卡点质询）预设，管理步骤重试、审批与产物留存；`,
    `- **自动质量门禁与同会话返修**：工作区验证（\`typecheck\` / \`go vet\` / \`cargo check\`）+ 只读独立审查，失败自动返修，耗尽后交付 \`[WIP]\` PR；`,
    `- **统一工作台**：DAG 工作流面板、审查卡片、Command Center 快捷入口与宿主机/项目级设置。`,
    "",
    `## ${tag} 更新摘要`,
    releaseNotes,
    "",
    `- 开源仓库：${repoUrl}`,
    `- 安装命令：\`${installCmd}\``,
  ].join("\n");

  const discordPayload = {
    username: "Gitea Workflow Release Bot",
    embeds: [
      {
        title: `${manifest.name} ${tag} Released`,
        url: `${repoUrl}/releases/tag/${tag}`,
        description: manifest.description,
        color: 0x10b981,
        fields: [
          {
            name: "Highlights",
            value: releaseNotes.slice(0, 1000) || manifest.description,
          },
          {
            name: "Install",
            value: `\`${installCmd}\``,
            inline: true,
          },
        ],
        footer: {
          text: `${pkg.name} • Paseo ${paseoReq}`,
        },
      },
    ],
  };

  mkdirSync(args.outDir, { recursive: true });
  writeFileSync(path.join(args.outDir, "social-en.md"), `${socialEn}\n`, "utf8");
  writeFileSync(path.join(args.outDir, "community-en.md"), `${communityEn}\n`, "utf8");
  writeFileSync(path.join(args.outDir, "community-zh.md"), `${communityZh}\n`, "utf8");
  writeFileSync(
    path.join(args.outDir, "discord-payload.json"),
    `${JSON.stringify(discordPayload, null, 2)}\n`,
    "utf8",
  );

  console.log(`Generated promotion assets for ${tag} in ${args.outDir}`);
}

main();
