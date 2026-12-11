#!/usr/bin/env node
// 白域 Java 单测确定性核验：解析 Surefire/JaCoCo XML 并校验 src/main/** 未变更。

import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";

function decodeXmlEntities(text) {
  return String(text || "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function parseXmlAttributes(attrText) {
  const attrs = {};
  const pattern = /([a-zA-Z0-9_:-]+)\s*=\s*"([^"]*)"/g;
  let match = pattern.exec(attrText);
  while (match !== null) {
    attrs[match[1]] = decodeXmlEntities(match[2]);
    match = pattern.exec(attrText);
  }
  return attrs;
}

export function parseSurefireXml(xmlContent, sourceFile = "unknown.xml") {
  const suiteMatch = /<testsuite\b([^>]*)>/.exec(xmlContent);
  const suiteAttrs = suiteMatch ? parseXmlAttributes(suiteMatch[1]) : {};
  const suiteName = suiteAttrs.name || NodePath.basename(sourceFile, ".xml");

  const cases = [];
  const casePattern = /<testcase\b([^>]*?)(?:\/>|>([\s\S]*?)<\/testcase>)/g;
  let match = casePattern.exec(xmlContent);
  while (match !== null) {
    const attrs = parseXmlAttributes(match[1]);
    const body = match[2] || "";
    const classname = attrs.classname || suiteName;
    const name = attrs.name || "(unnamed)";
    const timeSec = Number.parseFloat(attrs.time || "0") || 0;

    let status = "passed";
    let category = "pass";
    let message = "";

    const failureMatch = /<failure\b([^>]*)>([\s\S]*?)<\/failure>|<failure\b([^>]*)\/>/.exec(body);
    const errorMatch = /<error\b([^>]*)>([\s\S]*?)<\/error>|<error\b([^>]*)\/>/.exec(body);
    const skippedMatch = /<skipped\b([^>]*)(?:\/>|>([\s\S]*?)<\/skipped>)/.exec(body);

    if (failureMatch) {
      status = "failed";
      category = "assertion_failure";
      const fAttrs = parseXmlAttributes(failureMatch[1] || failureMatch[3] || "");
      message =
        fAttrs.message ||
        fAttrs.type ||
        decodeXmlEntities((failureMatch[2] || "").trim().split(/\r?\n/)[0] || "");
    } else if (errorMatch) {
      status = "error";
      const eAttrs = parseXmlAttributes(errorMatch[1] || errorMatch[3] || "");
      const rawType = `${eAttrs.type || ""} ${eAttrs.message || ""}`.toLowerCase();
      category = rawType.includes("timeout") ? "timeout" : "runtime_or_env_error";
      message =
        eAttrs.message ||
        eAttrs.type ||
        decodeXmlEntities((errorMatch[2] || "").trim().split(/\r?\n/)[0] || "");
    } else if (skippedMatch) {
      status = "skipped";
      category = "skipped";
      const sAttrs = parseXmlAttributes(skippedMatch[1] || "");
      message = sAttrs.message || decodeXmlEntities((skippedMatch[2] || "").trim());
    }

    cases.push({
      suite: suiteName,
      classname,
      name,
      timeSec,
      status,
      category,
      message,
    });
    match = casePattern.exec(xmlContent);
  }

  const parsedTotal = cases.length;
  const tests = parsedTotal > 0 ? parsedTotal : Number.parseInt(suiteAttrs.tests || "0", 10) || 0;
  const failures =
    parsedTotal > 0
      ? cases.filter((c) => c.status === "failed").length
      : Number.parseInt(suiteAttrs.failures || "0", 10) || 0;
  const errors =
    parsedTotal > 0
      ? cases.filter((c) => c.status === "error").length
      : Number.parseInt(suiteAttrs.errors || "0", 10) || 0;
  const skipped =
    parsedTotal > 0
      ? cases.filter((c) => c.status === "skipped").length
      : Number.parseInt(suiteAttrs.skipped || "0", 10) || 0;
  const passed = Math.max(0, tests - failures - errors - skipped);

  return {
    sourceFile,
    suiteName,
    tests,
    passed,
    failures,
    errors,
    skipped,
    cases,
  };
}

export function parseJacocoXml(xmlContent, sourceFile = "jacoco.xml") {
  // 仅统计 <report> 顶层聚合 <counter>，避免与 package/class 级 counter 重复累加。
  const withoutPackages = xmlContent.replace(/<package\b[\s\S]*?<\/package>/g, "");
  const counters = {};
  const counterPattern = /<counter\b([^>]*)\/>/g;
  let match = counterPattern.exec(withoutPackages);
  while (match !== null) {
    const attrs = parseXmlAttributes(match[1]);
    const type = attrs.type;
    if (type) {
      const missed = Number.parseInt(attrs.missed || "0", 10) || 0;
      const covered = Number.parseInt(attrs.covered || "0", 10) || 0;
      const total = missed + covered;
      counters[type] = {
        missed,
        covered,
        total,
        percent: total > 0 ? Number(((covered / total) * 100).toFixed(2)) : 0,
      };
    }
    match = counterPattern.exec(withoutPackages);
  }

  return {
    sourceFile,
    available: Object.keys(counters).length > 0,
    counters,
  };
}

export function classifyJavaChangedPath(filePath) {
  const normalized = String(filePath || "")
    .replace(/\\/g, "/")
    .replace(/^\.\//, "");
  if (!normalized) return "ignored";
  if (/(^|\/)target\//.test(normalized) || /(^|\/)build\//.test(normalized)) {
    return "build_output";
  }
  if (/(^|\/)src\/test\//.test(normalized)) {
    return "test_source";
  }
  if (/(^|\/)src\/main\//.test(normalized)) {
    return "business_source";
  }
  if (/(^|\/)pom\.xml$/.test(normalized) || /(^|\/)build\.gradle(\.kts)?$/.test(normalized)) {
    return "build_config";
  }
  return "other";
}

export function evaluateSourceGuard(changedFiles) {
  const businessSourceFiles = [];
  const testSourceFiles = [];
  const buildConfigFiles = [];
  const otherFiles = [];

  for (const rawFile of changedFiles) {
    const file = String(rawFile || "").trim();
    if (!file) continue;
    const kind = classifyJavaChangedPath(file);
    if (kind === "business_source") businessSourceFiles.push(file);
    else if (kind === "test_source") testSourceFiles.push(file);
    else if (kind === "build_config") buildConfigFiles.push(file);
    else if (kind !== "build_output" && kind !== "ignored") otherFiles.push(file);
  }

  return {
    passed: businessSourceFiles.length === 0,
    businessSourceFiles,
    testSourceFiles,
    buildConfigFiles,
    otherFiles,
  };
}

function walkFilesMatching(rootDir, predicate, maxDepth = 6) {
  const results = [];
  const visit = (dir, depth) => {
    if (depth > maxDepth || !NodeFS.existsSync(dir)) return;
    let entries;
    try {
      entries = NodeFS.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name === ".git" || entry.name === "node_modules") continue;
      const fullPath = NodePath.join(dir, entry.name);
      if (entry.isDirectory()) {
        visit(fullPath, depth + 1);
      } else if (entry.isFile() && predicate(fullPath, entry.name)) {
        results.push(fullPath);
      }
    }
  };
  visit(rootDir, 0);
  return results.sort();
}

function readGitChangedFiles(repoDir) {
  try {
    const raw = NodeChildProcess.execFileSync(
      "git",
      ["-C", repoDir, "status", "--porcelain=v1", "-uall"],
      {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    const files = [];
    for (const line of raw.split(/\r?\n/)) {
      if (!line.trim()) continue;
      const body = line.slice(3).trim();
      const target = body.includes(" -> ") ? body.split(" -> ").pop() : body;
      if (target) {
        files.push(target.replace(/^"|"$/g, ""));
      }
    }
    return { gitAvailable: true, files };
  } catch (err) {
    return {
      gitAvailable: false,
      files: [],
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export function verifyJavaTestArtifacts({
  repoDir,
  surefireDirs = [],
  jacocoFiles = [],
  changedFiles = null,
}) {
  const resolvedRepo = NodePath.resolve(repoDir);
  const surefireXmlPaths =
    surefireDirs.length > 0
      ? surefireDirs.flatMap((dir) =>
          walkFilesMatching(
            NodePath.resolve(resolvedRepo, dir),
            (_full, name) => /^TEST-.*\.xml$/i.test(name),
            2,
          ),
        )
      : walkFilesMatching(
          resolvedRepo,
          (full, name) =>
            /^TEST-.*\.xml$/i.test(name) &&
            full.replace(/\\/g, "/").includes("/target/surefire-reports/"),
          5,
        );

  const suites = surefireXmlPaths.map((filePath) =>
    parseSurefireXml(
      NodeFS.readFileSync(filePath, "utf8"),
      NodePath.relative(resolvedRepo, filePath).replace(/\\/g, "/"),
    ),
  );

  const totals = {
    suites: suites.length,
    tests: suites.reduce((acc, s) => acc + s.tests, 0),
    passed: suites.reduce((acc, s) => acc + s.passed, 0),
    failures: suites.reduce((acc, s) => acc + s.failures, 0),
    errors: suites.reduce((acc, s) => acc + s.errors, 0),
    skipped: suites.reduce((acc, s) => acc + s.skipped, 0),
  };

  const failureBreakdown = {
    assertion_failure: 0,
    runtime_or_env_error: 0,
    timeout: 0,
    skipped: 0,
  };
  const failedCases = [];
  for (const suite of suites) {
    for (const c of suite.cases) {
      if (c.category in failureBreakdown) {
        failureBreakdown[c.category] += 1;
      }
      if (c.status === "failed" || c.status === "error") {
        failedCases.push(c);
      }
    }
  }

  const jacocoXmlPaths =
    jacocoFiles.length > 0
      ? jacocoFiles
          .map((f) => NodePath.resolve(resolvedRepo, f))
          .filter((f) => NodeFS.existsSync(f))
      : walkFilesMatching(
          resolvedRepo,
          (full, name) =>
            name === "jacoco.xml" && full.replace(/\\/g, "/").includes("/target/site/jacoco"),
          6,
        );

  const jacocoReports = jacocoXmlPaths.map((filePath) =>
    parseJacocoXml(
      NodeFS.readFileSync(filePath, "utf8"),
      NodePath.relative(resolvedRepo, filePath).replace(/\\/g, "/"),
    ),
  );

  const gitInfo =
    changedFiles !== null
      ? { gitAvailable: true, files: changedFiles }
      : readGitChangedFiles(resolvedRepo);
  const sourceGuard = evaluateSourceGuard(gitInfo.files);

  const ok = totals.tests > 0 && totals.failures === 0 && totals.errors === 0 && sourceGuard.passed;

  return {
    ok,
    repoDir: resolvedRepo,
    totals,
    failureBreakdown,
    failedCases,
    jacoco: {
      status: jacocoReports.length > 0 ? "parsed" : "not_generated",
      reports: jacocoReports,
    },
    sourceGuard: {
      ...sourceGuard,
      gitAvailable: gitInfo.gitAvailable,
    },
  };
}

export function formatVerificationMarkdown(result) {
  const lines = [
    "### Java 单元测试确定性核验摘要",
    `- 仓库路径：\`${result.repoDir}\``,
    `- Surefire 报告：${result.totals.suites} 个测试套，总计 ${result.totals.tests}，通过 ${result.totals.passed}，失败 ${result.totals.failures}，错误 ${result.totals.errors}，跳过 ${result.totals.skipped}`,
    `- 失败分类：断言失败 ${result.failureBreakdown.assertion_failure} / 运行或环境错误 ${result.failureBreakdown.runtime_or_env_error} / 超时 ${result.failureBreakdown.timeout} / 跳过 ${result.failureBreakdown.skipped}`,
    `- 业务源码保护（\`src/main/**\` 未变更）：${result.sourceGuard.passed ? "通过" : `不通过（改动了：${result.sourceGuard.businessSourceFiles.join(", ")}）`}`,
  ];
  if (result.jacoco.status === "parsed") {
    for (const rep of result.jacoco.reports) {
      const lineCov = rep.counters.LINE
        ? `${rep.counters.LINE.percent}% (${rep.counters.LINE.covered}/${rep.counters.LINE.total})`
        : "N/A";
      const branchCov = rep.counters.BRANCH
        ? `${rep.counters.BRANCH.percent}% (${rep.counters.BRANCH.covered}/${rep.counters.BRANCH.total})`
        : "N/A";
      lines.push(`- JaCoCo（\`${rep.sourceFile}\`）：行覆盖率 ${lineCov}，分支覆盖率 ${branchCov}`);
    }
  } else {
    lines.push("- JaCoCo：未生成（项目未产出 `target/site/jacoco/jacoco.xml`，不进行估算）");
  }
  return lines.join("\n");
}

function parseCliArgs(argv) {
  const args = {
    repoDir: process.cwd(),
    surefireDirs: [],
    jacocoFiles: [],
    json: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === "--repo" && argv[i + 1]) {
      args.repoDir = argv[++i];
    } else if (token === "--surefire-dir" && argv[i + 1]) {
      args.surefireDirs.push(argv[++i]);
    } else if (token === "--jacoco" && argv[i + 1]) {
      args.jacocoFiles.push(argv[++i]);
    } else if (token === "--json") {
      args.json = true;
    }
  }
  return args;
}

if (import.meta.url === NodeURL.pathToFileURL(process.argv[1] || "").href) {
  const cli = parseCliArgs(process.argv.slice(2));
  const result = verifyJavaTestArtifacts(cli);
  if (cli.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(formatVerificationMarkdown(result));
  }
  if (!result.ok) {
    process.exit(1);
  }
}
