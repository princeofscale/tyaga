import { appendFileSync } from "node:fs";

export default class E2EArtifactReporter {
  #suite;

  onBegin(_config, suite) {
    this.#suite = suite;
  }

  onEnd() {
    const output = process.env.GITHUB_OUTPUT;
    if (output && this.#suite?.allTests().some((test) => test.outcome() === "flaky")) {
      appendFileSync(output, "has_flaky_tests=true\n");
    }
  }
}
