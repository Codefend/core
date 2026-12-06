import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";

const require = createRequire(import.meta.url);
const cli = path.resolve(path.dirname(require.resolve("codefend")), "../bin/index.js");
const parent = fs.realpathSync.native(process.env.CODEFEND_TEST_TMPDIR ?? os.tmpdir());
const temporary = fs.mkdtempSync(path.join(parent, "codefend-generation-cli-"));
const original = "const m_total = 2 + 3; console.log(m_total);\n";
let checked = 0;

function insideTemporary(directory) {
  const relative = path.relative(temporary, path.resolve(directory));
  return relative === "" || (relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}

function fixture(name, generation = { inputDir: "source", outputDir: "release" }) {
  const directory = path.join(temporary, name);
  fs.mkdirSync(path.join(directory, "source"), { recursive: true });
  fs.mkdirSync(path.join(directory, "release"));
  fs.writeFileSync(path.join(directory, "source/app.cjs"), original);
  fs.writeFileSync(path.join(directory, "release/previous.txt"), "previous output");
  const options = { generation, parser: { name: "startWithMAndUnderscore" }, debug: { stats: false, ignoredWarnings: "all" } };
  fs.writeFileSync(path.join(directory, ".codefendrc.json"), JSON.stringify(options));
  return { directory, options };
}

function run(project, argument) {
  assert.ok(insideTemporary(project.directory), "CLI working directory escapes the owned fixture");
  if (argument === "--obfuscate" && typeof project.options.generation?.outputDir === "string") {
    assert.ok(insideTemporary(path.resolve(project.directory, project.options.generation.outputDir)), "Mutating CLI output escapes the owned fixture");
  }
  const result = spawnSync(process.execPath, [cli, argument], { cwd: project.directory, encoding: "utf8", timeout: 15000 });
  assert.ifError(result.error);
  checked++;
  return result;
}

function expectRejected(project, argument, code) {
  const result = run(project, argument);
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.ok((result.stdout + result.stderr).includes(code), "Missing validation code: " + code);
  assert.equal(fs.readFileSync(path.join(project.directory, "source/app.cjs"), "utf8"), original);
  assert.equal(fs.readFileSync(path.join(project.directory, "release/previous.txt"), "utf8"), "previous output");
}

try {
  for (const [name, generation, code] of [
    ["missing-input", { inputDir: "missing", outputDir: "release" }, "@generation/invalid-input-error"],
    ["file-input", { inputDir: "source/app.cjs", outputDir: "release" }, "@generation/invalid-input-error"],
    ["same-path", { inputDir: "source", outputDir: "./source/" }, "@generation/unsafe-output-error"],
    ["normalized", { inputDir: "source", outputDir: "source/child/.." }, "@generation/unsafe-output-error"],
    ["ancestor", { inputDir: "source", outputDir: "." }, "@generation/unsafe-output-error"],
    ["missing-generation", {}, "@generation/invalid-input-error"],
    ["empty-input", { inputDir: "", outputDir: "release" }, "@generation/invalid-input-error"],
    ["empty-output", { inputDir: "source", outputDir: " " }, "@generation/invalid-output-error"],
    ["file-output", { inputDir: "source", outputDir: "release/previous.txt" }, "@generation/invalid-output-error"],
  ]) {
    const project = fixture(name, generation);
    expectRejected(project, "--check", code);
    expectRejected(project, "--obfuscate", code);
  }

  // Root checks only use --check, so a regression cannot reach a real recursive root removal.
  const root = fixture("root", { inputDir: "source", outputDir: path.parse(temporary).root });
  expectRejected(root, "--check", "@generation/unsafe-output-error");

  const valid = fixture("valid");
  assert.equal(run(valid, "--check").status, 0);
  assert.equal(fs.readFileSync(path.join(valid.directory, "release/previous.txt"), "utf8"), "previous output");
  const result = run(valid, "--obfuscate");
  assert.equal(result.status, 0, result.stderr);
  assert.equal(fs.readFileSync(path.join(valid.directory, "source/app.cjs"), "utf8"), original);
  assert.equal(fs.existsSync(path.join(valid.directory, "release/previous.txt")), false);
  const generated = fs.readFileSync(path.join(valid.directory, "release/app.cjs"), "utf8");
  assert.ok(!generated.includes("m_total"));
  const executed = spawnSync(process.execPath, [path.join(valid.directory, "release/app.cjs")], { encoding: "utf8" });
  assert.equal(executed.status, 0, executed.stderr);
  assert.equal(executed.stdout.trim(), "5");

  const defaults = fixture("defaults", { inputDir: ".", outputDir: "codefend-output", ignore: ["codefend-output", ".codefendrc.json"] });
  const defaultResult = run(defaults, "--obfuscate");
  assert.equal(defaultResult.status, 0, defaultResult.stderr);
  assert.ok(fs.existsSync(path.join(defaults.directory, "codefend-output/source/app.cjs")));

  if (process.platform === "win32") {
    const project = fixture("windows-case");
    project.options.generation.outputDir = path.join(project.directory, "SOURCE").replaceAll("\\", "/");
    fs.writeFileSync(path.join(project.directory, ".codefendrc.json"), JSON.stringify(project.options));
    expectRejected(project, "--obfuscate", "@generation/unsafe-output-error");
  }
  console.log(JSON.stringify({ node: process.version, platform: process.platform, checks: checked, result: "CLI path validation, unchanged rejected fixtures, and valid generated execution passed" }));
} finally {
  assert.ok(temporary.startsWith(parent + path.sep), "Cleanup escapes the allocated temporary parent");
  fs.rmSync(temporary, { recursive: true, force: true });
}
