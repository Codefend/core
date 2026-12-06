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
const traversalGuard = path.join(temporary, "traversal-guard.cjs");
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
  const result = spawnSync(process.execPath, ["--require", traversalGuard, cli, argument], { cwd: project.directory, encoding: "utf8", timeout: 15000 });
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

function relativeFiles(directory, root = directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(directory, entry.name);
    return entry.isDirectory() ? relativeFiles(file, root) : [path.relative(root, file).split(path.sep).join("/")];
  }).sort();
}

try {
  // Bound filesystem growth even if output-exclusion regresses. --require works on Node.js 18 too.
  fs.writeFileSync(traversalGuard, `const fs = require("node:fs");
const readDirectory = fs.readdirSync;
let reads = 0;
fs.readdirSync = function (...args) {
  if (++reads > 40) throw new Error("Bounded CLI fixture exceeded 40 directory reads; probable output recursion.");
  return Reflect.apply(readDirectory, fs, args);
};
`);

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

  for (const [name, configuredOutput] of [
    ["relative-output", "./source/release"],
    ["absolute-output", null],
    ["nested-output", "./source/stage/release"],
  ]) {
    const project = fixture(name, { inputDir: "source", outputDir: configuredOutput ?? "source/release", ignore: [] });
    if (configuredOutput === null) project.options.generation.outputDir = path.join(project.directory, "source/release");
    fs.writeFileSync(path.join(project.directory, ".codefendrc.json"), JSON.stringify(project.options));
    const source = path.join(project.directory, "source");
    const output = path.resolve(project.directory, project.options.generation.outputDir);
    assert.ok(insideTemporary(output), "Output-exclusion fixture escapes the owned temporary directory");
    fs.mkdirSync(path.join(source, "release-extra"));
    fs.mkdirSync(path.join(source, "stage"));
    const originals = new Map([
      ["app.cjs", original],
      ["release-extra/kept.txt", "ordinary sibling\n"],
      ["stage/kept.txt", "ordinary stage contents\n"],
    ]);
    for (const [file, contents] of originals) fs.writeFileSync(path.join(source, file), contents);
    fs.mkdirSync(output, { recursive: true });

    for (let attempt = 0; attempt < 2; attempt++) {
      fs.writeFileSync(path.join(output, "stale.txt"), "previous generated output");
      const generatedResult = run(project, "--obfuscate");
      assert.equal(generatedResult.status, 0, generatedResult.stdout + generatedResult.stderr);
      assert.deepEqual(relativeFiles(output), [...originals.keys()].sort(), "Output contains recursively copied generation or lost ordinary source files");
      for (const [file, contents] of originals) {
        assert.equal(fs.readFileSync(path.join(source, file), "utf8"), contents, "Original source changed during generation");
        if (file !== "app.cjs") assert.equal(fs.readFileSync(path.join(output, file), "utf8"), contents);
      }
      assert.doesNotMatch(fs.readFileSync(path.join(output, "app.cjs"), "utf8"), /\bm_total\b/);
      const executed = spawnSync(process.execPath, [path.join(output, "app.cjs")], { encoding: "utf8", timeout: 15000 });
      assert.ifError(executed.error);
      assert.equal(executed.status, 0, executed.stderr);
      assert.equal(executed.stdout.trim(), "5");
    }
  }

  if (process.platform === "win32") {
    const project = fixture("windows-case");
    project.options.generation.outputDir = path.join(project.directory, "SOURCE").replaceAll("\\", "/");
    fs.writeFileSync(path.join(project.directory, ".codefendrc.json"), JSON.stringify(project.options));
    expectRejected(project, "--obfuscate", "@generation/unsafe-output-error");
  }
  console.log(JSON.stringify({ node: process.version, platform: process.platform, checks: checked, result: "CLI path validation, bounded output exclusion, source preservation, and generated execution passed" }));
} finally {
  assert.ok(temporary.startsWith(parent + path.sep), "Cleanup escapes the allocated temporary parent");
  fs.rmSync(temporary, { recursive: true, force: true });
}
