// @effect-diagnostics nodeBuiltinImport:off globalConsole:off - Enterprise skill & report contract validator.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";

const ALLOWED_FRONTMATTER_KEYS = new Set(["name", "description"]);
const FRONTMATTER_PATTERN = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;
const SKILL_NAME_PATTERN = /^wf-[a-z0-9-]+$/;
const RELATIVE_REF_PATTERN = /\]\((references\/[^)#]+)\)/g;
const REPORT_TEMPLATE_REL_PATH = "references/report-template.md";

const REQUIRED_META_FIELDS = [
  "场景 Skill",
  "分析对象",
  "关联单据",
  "证据来源",
  "信息缺口与未判定项",
] as const;

const REQUIRED_FINDINGS_COLUMNS = ["编号", "级别", "维度", "问题描述与依据", "修改建议"] as const;

export interface ValidateEnterpriseSkillsOptions {
  readonly skillName?: string;
}

export interface ValidateEnterpriseSkillsResult {
  readonly checkedCount: number;
  readonly errors: ReadonlyArray<string>;
}

function parseSimpleFrontmatter(block: string): Record<string, string> | null {
  const result: Record<string, string> = {};
  for (const rawLine of block.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.length === 0 || line.startsWith("#")) continue;
    const colonIndex = line.indexOf(":");
    if (colonIndex <= 0) return null;
    const key = line.slice(0, colonIndex).trim();
    const rawValue = line.slice(colonIndex + 1).trim();
    const value =
      (rawValue.startsWith('"') && rawValue.endsWith('"')) ||
      (rawValue.startsWith("'") && rawValue.endsWith("'"))
        ? rawValue.slice(1, -1)
        : rawValue;
    result[key] = value;
  }
  return result;
}

function validateReportTemplate(dirName: string, templateContent: string, errors: string[]): void {
  if (!/^#\s+.+/m.test(templateContent)) {
    errors.push(`${dirName}: ${REPORT_TEMPLATE_REL_PATH} missing level-1 title (# ...)`);
  }

  if (!/^## 1\. 结论与摘要\s*$/m.test(templateContent)) {
    errors.push(`${dirName}: ${REPORT_TEMPLATE_REL_PATH} missing "## 1. 结论与摘要"`);
  }

  if (!/^- 结论[：:]/m.test(templateContent)) {
    errors.push(`${dirName}: ${REPORT_TEMPLATE_REL_PATH} missing "- 结论：" line`);
  }

  if (!/^- 摘要[：:]/m.test(templateContent)) {
    errors.push(`${dirName}: ${REPORT_TEMPLATE_REL_PATH} missing "- 摘要：" line`);
  }

  if (!/^## 2\. 报告元信息\s*$/m.test(templateContent)) {
    errors.push(`${dirName}: ${REPORT_TEMPLATE_REL_PATH} missing "## 2. 报告元信息"`);
  } else {
    const metaKeys = new Set(
      templateContent
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.startsWith("|") && line.endsWith("|"))
        .map((line) => line.slice(1, -1).split("|")[0]?.trim() ?? ""),
    );
    for (const field of REQUIRED_META_FIELDS) {
      if (!metaKeys.has(field)) {
        errors.push(
          `${dirName}: ${REPORT_TEMPLATE_REL_PATH} missing required meta field "${field}"`,
        );
      }
    }
  }

  if (!/^## 3\.\s+\S+/m.test(templateContent)) {
    errors.push(`${dirName}: ${REPORT_TEMPLATE_REL_PATH} missing "## 3. <场景专属标题>"`);
  }

  if (!/^## 4\. 问题与风险清单\s*$/m.test(templateContent)) {
    errors.push(`${dirName}: ${REPORT_TEMPLATE_REL_PATH} missing "## 4. 问题与风险清单"`);
  } else {
    const hasStandardHeader = templateContent.split(/\r?\n/).some((line) => {
      const trimmed = line.trim();
      if (!trimmed.startsWith("|") || !trimmed.endsWith("|")) return false;
      const cells = trimmed
        .slice(1, -1)
        .split("|")
        .map((cell) => cell.trim());
      return (
        cells.length === REQUIRED_FINDINGS_COLUMNS.length &&
        REQUIRED_FINDINGS_COLUMNS.every((col, index) => cells[index] === col)
      );
    });
    if (!hasStandardHeader) {
      errors.push(
        `${dirName}: ${REPORT_TEMPLATE_REL_PATH} "## 4. 问题与风险清单" missing 5-column header (${REQUIRED_FINDINGS_COLUMNS.join(" | ")})`,
      );
    }
  }

  if (!/^## 5\. 后续行动建议\s*$/m.test(templateContent)) {
    errors.push(`${dirName}: ${REPORT_TEMPLATE_REL_PATH} missing "## 5. 后续行动建议"`);
  }
}

export function validateEnterpriseSkillsDir(
  skillsDir: string,
  options: ValidateEnterpriseSkillsOptions = {},
): ValidateEnterpriseSkillsResult {
  const errors: string[] = [];

  if (!NodeFS.existsSync(skillsDir)) {
    return {
      checkedCount: 0,
      errors: [`Missing skills directory: ${skillsDir}`],
    };
  }

  let entries = NodeFS.readdirSync(skillsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
    .sort((a, b) => a.name.localeCompare(b.name));

  if (options.skillName) {
    const requested = options.skillName.trim();
    entries = entries.filter((entry) => entry.name === requested);
    if (entries.length === 0) {
      return {
        checkedCount: 0,
        errors: [`Skill directory not found: ${requested}`],
      };
    }
  } else if (entries.length === 0) {
    errors.push("No skill directories found under enterprise-skills/");
  }

  for (const entry of entries) {
    const dirName = entry.name;
    const skillDir = NodePath.join(skillsDir, dirName);
    const skillFile = NodePath.join(skillDir, "SKILL.md");

    if (!SKILL_NAME_PATTERN.test(dirName)) {
      errors.push(`${dirName}: directory name must match ${SKILL_NAME_PATTERN}`);
    }

    if (!NodeFS.existsSync(skillFile)) {
      errors.push(`${dirName}: missing SKILL.md`);
      continue;
    }

    const content = NodeFS.readFileSync(skillFile, "utf8");
    const match = FRONTMATTER_PATTERN.exec(content);
    if (!match) {
      errors.push(`${dirName}: SKILL.md is missing YAML frontmatter`);
      continue;
    }

    const record = parseSimpleFrontmatter(match[1] ?? "");
    if (!record) {
      errors.push(`${dirName}: invalid frontmatter line syntax`);
      continue;
    }

    for (const key of Object.keys(record)) {
      if (!ALLOWED_FRONTMATTER_KEYS.has(key)) {
        errors.push(
          `${dirName}: unsupported frontmatter key "${key}" (only name, description allowed)`,
        );
      }
    }

    if (record.name !== dirName) {
      errors.push(
        `${dirName}: frontmatter name "${String(record.name)}" must match directory name`,
      );
    }

    if (typeof record.description !== "string" || record.description.trim().length === 0) {
      errors.push(`${dirName}: frontmatter description must be a non-empty string`);
    } else if (record.description.length > 1024) {
      errors.push(
        `${dirName}: frontmatter description exceeds 1024 chars (${record.description.length})`,
      );
    }

    const referencedPaths = new Set<string>();
    for (const refMatch of content.matchAll(RELATIVE_REF_PATTERN)) {
      const relPath = refMatch[1];
      if (!relPath) continue;
      referencedPaths.add(relPath);
      const targetPath = NodePath.resolve(skillDir, relPath);
      if (!NodeFS.existsSync(targetPath)) {
        errors.push(`${dirName}: broken reference link "${relPath}"`);
      }
    }

    const templatePath = NodePath.join(skillDir, REPORT_TEMPLATE_REL_PATH);
    if (!NodeFS.existsSync(templatePath)) {
      errors.push(`${dirName}: missing required ${REPORT_TEMPLATE_REL_PATH}`);
    } else {
      if (!referencedPaths.has(REPORT_TEMPLATE_REL_PATH)) {
        errors.push(
          `${dirName}: SKILL.md must link to ${REPORT_TEMPLATE_REL_PATH} via relative markdown link`,
        );
      }
      const templateContent = NodeFS.readFileSync(templatePath, "utf8");
      validateReportTemplate(dirName, templateContent, errors);
    }
  }

  return {
    checkedCount: entries.length,
    errors,
  };
}

function parseCliArgs(argv: ReadonlyArray<string>): ValidateEnterpriseSkillsOptions {
  let skillName: string | undefined;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--skill" && argv[i + 1]) {
      skillName = argv[i + 1];
      i += 1;
    } else if (arg?.startsWith("--skill=")) {
      skillName = arg.slice("--skill=".length);
    }
  }
  return skillName ? { skillName } : {};
}

const isMainModule =
  process.argv[1] !== undefined &&
  NodePath.resolve(process.argv[1]) === NodePath.resolve(NodeURL.fileURLToPath(import.meta.url));

if (isMainModule) {
  const skillsDir = NodePath.resolve(process.cwd(), "enterprise-skills");
  const options = parseCliArgs(process.argv.slice(2));
  const result = validateEnterpriseSkillsDir(skillsDir, options);

  if (result.errors.length > 0) {
    console.error("Whitefield skills check failed:");
    for (const err of result.errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }

  console.log(`Whitefield skills check passed (${result.checkedCount} skills verified).`);
}
