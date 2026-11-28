import type { Reporter, TestCase, TestResult } from "@playwright/test/reporter";

export default class SafeReporter implements Reporter {
  onTestEnd(test: TestCase, result: TestResult) {
    const project = test.parent.project()?.name;
    const id = (project === "QA" || project === "qa-audit") ? test.title.split(" ")[0] : project + "-L" + test.location.line;
    const line = result.errors[0]?.location?.line;
    console.log([id, result.status, result.duration + "ms", line ? "assertion-line=" + line : ""].filter(Boolean).join(" "));
  }
  onError() { console.log("QA runner error"); }
}
