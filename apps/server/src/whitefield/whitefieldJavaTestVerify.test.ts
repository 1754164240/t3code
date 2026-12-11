// @effect-diagnostics nodeBuiltinImport:off - Temp-directory tests for Java test verifier script.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";
import {
  evaluateSourceGuard,
  formatVerificationMarkdown,
  parseJacocoXml,
  parseSurefireXml,
  verifyJavaTestArtifacts,
  // @ts-expect-error -- standalone .mjs CLI script without .d.mts declaration
} from "../../../../scripts/whitefield-java-test-verify.mjs";

const tempDirs: Array<string> = [];

function createTempDir(): string {
  const dir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "wf-java-verify-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0, tempDirs.length)) {
    NodeFS.rmSync(dir, { recursive: true, force: true });
  }
});

describe("whitefield-java-test-verify", () => {
  it("parses Maven Surefire XML and classifies assertions, errors, timeouts, and skipped cases", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<testsuite name="io.perceptor.ai.SampleTest" tests="5" failures="1" errors="2" skipped="1">
  <testcase classname="io.perceptor.ai.SampleTest" name="passes" time="0.01"/>
  <testcase classname="io.perceptor.ai.SampleTest" name="assertionFail" time="0.02">
    <failure message="expected 200 but got 403" type="org.opentest4j.AssertionFailedError">stack</failure>
  </testcase>
  <testcase classname="io.perceptor.ai.SampleTest" name="runtimeErr" time="0.03">
    <error message="NullPointerException" type="java.lang.NullPointerException">stack</error>
  </testcase>
  <testcase classname="io.perceptor.ai.SampleTest" name="timedOut" time="1.00">
    <error message="execution timed out" type="java.util.concurrent.TimeoutException">stack</error>
  </testcase>
  <testcase classname="io.perceptor.ai.SampleTest" name="skipDb" time="0.00">
    <skipped message="no test db"/>
  </testcase>
</testsuite>`;

    const parsed = parseSurefireXml(xml, "TEST-SampleTest.xml");
    expect(parsed.tests).toBe(5);
    expect(parsed.passed).toBe(1);
    expect(parsed.failures).toBe(1);
    expect(parsed.errors).toBe(2);
    expect(parsed.skipped).toBe(1);
    expect(parsed.cases.map((c: { category: string }) => c.category)).toEqual([
      "pass",
      "assertion_failure",
      "runtime_or_env_error",
      "timeout",
      "skipped",
    ]);
  });

  it("parses top-level JaCoCo XML counters without double-counting package counters", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<report name="execute">
  <package name="io/perceptor/ai">
    <counter type="LINE" missed="2" covered="8"/>
  </package>
  <counter type="LINE" missed="10" covered="40"/>
  <counter type="BRANCH" missed="3" covered="7"/>
</report>`;

    const parsed = parseJacocoXml(xml, "execute/target/site/jacoco/jacoco.xml");
    expect(parsed.available).toBe(true);
    expect(parsed.counters.LINE).toEqual({ missed: 10, covered: 40, total: 50, percent: 80 });
    expect(parsed.counters.BRANCH).toEqual({ missed: 3, covered: 7, total: 10, percent: 70 });
  });

  it("blocks modifications to business source files while allowing test files and build outputs", () => {
    const ok = evaluateSourceGuard([
      "execute/src/test/java/io/perceptor/ai/AiClientConfigServiceTest.java",
      "execute/target/surefire-reports/TEST-AiClientConfigServiceTest.xml",
    ]);
    expect(ok.passed).toBe(true);
    expect(ok.businessSourceFiles).toEqual([]);
    expect(ok.testSourceFiles).toHaveLength(1);

    const blocked = evaluateSourceGuard([
      "execute/src/main/java/io/perceptor/ai/AiClientConfigService.java",
      "execute/src/test/java/io/perceptor/ai/AiClientConfigServiceTest.java",
    ]);
    expect(blocked.passed).toBe(false);
    expect(blocked.businessSourceFiles).toEqual([
      "execute/src/main/java/io/perceptor/ai/AiClientConfigService.java",
    ]);
  });

  it("verifies surefire + jacoco + source guard end-to-end and formats markdown summary", () => {
    const dir = createTempDir();
    const surefireDir = NodePath.join(dir, "execute", "target", "surefire-reports");
    const jacocoDir = NodePath.join(dir, "execute", "target", "site", "jacoco");
    NodeFS.mkdirSync(surefireDir, { recursive: true });
    NodeFS.mkdirSync(jacocoDir, { recursive: true });

    NodeFS.writeFileSync(
      NodePath.join(surefireDir, "TEST-io.perceptor.ai.AiClientConfigServiceTest.xml"),
      `<testsuite name="io.perceptor.ai.AiClientConfigServiceTest" tests="3" failures="0" errors="0" skipped="0">
        <testcase classname="io.perceptor.ai.AiClientConfigServiceTest" name="t1" time="0.1"/>
        <testcase classname="io.perceptor.ai.AiClientConfigServiceTest" name="t2" time="0.1"/>
        <testcase classname="io.perceptor.ai.AiClientConfigServiceTest" name="t3" time="0.1"/>
      </testsuite>`,
      "utf8",
    );
    NodeFS.writeFileSync(
      NodePath.join(jacocoDir, "jacoco.xml"),
      `<report name="execute"><counter type="LINE" missed="5" covered="45"/><counter type="BRANCH" missed="2" covered="18"/></report>`,
      "utf8",
    );

    const result = verifyJavaTestArtifacts({
      repoDir: dir,
      changedFiles: ["execute/src/test/java/io/perceptor/ai/AiClientConfigServiceTest.java"],
    });
    expect(result.ok).toBe(true);
    expect(result.totals).toEqual({
      suites: 1,
      tests: 3,
      passed: 3,
      failures: 0,
      errors: 0,
      skipped: 0,
    });
    expect(result.jacoco.status).toBe("parsed");
    const md = formatVerificationMarkdown(result);
    expect(md).toContain("行覆盖率 90% (45/50)");
    expect(md).toContain("分支覆盖率 90% (18/20)");
    expect(md).toContain("业务源码保护（`src/main/**` 未变更）：通过");
  });
});
