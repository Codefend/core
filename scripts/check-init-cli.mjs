import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";

const require = createRequire(import.meta.url);
const packageRoot = path.resolve(path.dirname(require.resolve("codefend")), "..");
const manifest = JSON.parse(fs.readFileSync(path.join(packageRoot, "package.json"), "utf8"));
const cli = path.join(packageRoot, "bin/index.js");
const parent = fs.realpathSync.native(process.env.CODEFEND_TEST_TMPDIR ?? os.tmpdir());
const temporary = fs.mkdtempSync(path.join(parent, "codefend-init-cli-"));
const traversalGuard = path.join(temporary, "traversal-guard.cjs");
const parserWarning = "@parser/deprecated-default-parser-warning";
let initChecks = 0;

function insideTemporary(directory) {
  const relative = path.relative(temporary, path.resolve(directory));
  return relative === "" || (relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}

function run(project, argument) {
  assert.ok(insideTemporary(project.directory), "CLI working directory escapes the owned fixture");
  if (argument === "--obfuscate") {
    assert.ok(insideTemporary(path.resolve(project.directory, project.options.generation.outputDir)), "Mutating CLI output escapes the owned fixture");
  }
  const result = spawnSync(process.execPath, ["--require", traversalGuard, cli, argument], { cwd: project.directory, encoding: "utf8", timeout: 15000 });
  assert.ifError(result.error);
  initChecks++;
  return result;
}

function expectInitializedProject(argument) {
  const project = {
    directory: path.join(temporary, argument === "-i" ? "init-short" : "init-long"),
    options: { generation: { inputDir: ".", outputDir: "codefend-output" } },
  };
  fs.mkdirSync(project.directory);
  const source = `const m_total = 2 + 3;
const l_total = 1;
const LED_BUILTIN = 13;
const external_value = 99;
const data = {"lib-value": 4};
function l_read(value) {
  return value + l_total - l_total + LED_BUILTIN - LED_BUILTIN + external_value - external_value + data["lib-value"] - data["lib-value"];
}
console.log(l_read(m_total));
`;
  const sourceFile = path.join(project.directory, "app.cjs");
  const configurationFile = path.join(project.directory, ".codefendrc.json");
  fs.writeFileSync(sourceFile, source);
  assert.deepEqual(fs.readdirSync(project.directory), ["app.cjs"], "Init must start without an existing configuration");

  const initialized = run(project, argument);
  assert.equal(initialized.status, 0, `${argument}: ${initialized.stdout + initialized.stderr}`);
  const initializedFiles = [".codefendrc.json", "app.cjs"];
  assert.deepEqual(fs.readdirSync(project.directory).sort(), initializedFiles, "Init must only create the configuration file");
  assert.equal(fs.readFileSync(sourceFile, "utf8"), source, `${argument}: init changed the source`);
  const configuration = fs.readFileSync(configurationFile, "utf8");
  const options = JSON.parse(configuration);
  assert.deepEqual(options.parser, { name: "startWithMAndUnderscore" }, `${argument}: init must select the m_ preset without custom regexes`);
  assert.deepEqual(options.generation, {
    inputDir: ".",
    outputDir: "codefend-output",
    ignore: ["codefend-output", ".codefendrc.json", "node_modules", ".git", ".github", ".gitignore", ".vscode", "build", "dist", "README.md", "package-lock.json"],
  });
  assert.deepEqual(options.transformation, { prefix: "Ox", static: [], ignore: ["node_modules"], pool: [] });
  assert.deepEqual(options.debug, { stats: true, ignoredWarnings: [] });
  assert.equal(options.__meta.projectName, path.basename(project.directory));
  assert.equal(options.__meta.rc.version, "0.0.1");
  assert.equal(options.__meta.rc.generatedBy, `codefend@${manifest.version}`);
  assert.equal(new Date(options.__meta.rc.generatedAt).toISOString(), options.__meta.rc.generatedAt);
  project.options = options;

  for (const nextArgument of ["--check", "--obfuscate"]) {
    const result = run(project, nextArgument);
    const output = result.stdout + result.stderr;
    assert.equal(result.status, 0, `${argument} then ${nextArgument}: ${output}`);
    assert.ok(!output.includes(parserWarning), `${argument} then ${nextArgument}: unexpected legacy parser warning\n${output}`);
    assert.ok(output.includes("Check completed. 0 error(s)  0 warning(s)"), output);
    assert.equal(fs.readFileSync(sourceFile, "utf8"), source, `${argument} then ${nextArgument}: original source changed`);
    assert.equal(fs.readFileSync(configurationFile, "utf8"), configuration, `${argument} then ${nextArgument}: configuration changed`);

    if (nextArgument === "--check") {
      assert.deepEqual(fs.readdirSync(project.directory).sort(), initializedFiles, "--check must not create or remove files or directories");
    } else {
      const outputDirectory = path.join(project.directory, options.generation.outputDir);
      assert.deepEqual(fs.readdirSync(outputDirectory), ["app.cjs"]);
      const generatedFile = path.join(outputDirectory, "app.cjs");
      const generated = fs.readFileSync(generatedFile, "utf8");
      assert.doesNotMatch(generated, /\bm_total\b/, `${argument}: the initialized preset must rename m_total`);
      for (const word of ["l_total", "l_read", "lib-value", "LED_BUILTIN", "external_value"]) {
        assert.equal(generated.split(word).length, source.split(word).length, `${argument}: unrelated name or field changed: ${word}\n${generated}`);
      }
      const executed = spawnSync(process.execPath, [generatedFile], { encoding: "utf8", timeout: 15000 });
      assert.ifError(executed.error);
      assert.equal(executed.status, 0, executed.stdout + executed.stderr);
      assert.equal(executed.stdout.trim(), "5");
    }
  }
}

try {
  // Bound filesystem growth even if output-exclusion regresses. --require works on Node.js 18 too.
  fs.writeFileSync(traversalGuard, `const fs = require("node:fs");
const readDirectory = fs.readdirSync;
let reads = 0;
fs.readdirSync = function (...args) {
  if (++reads > 40) throw new Error("Bounded init CLI fixture exceeded 40 directory reads; probable output recursion.");
  return Reflect.apply(readDirectory, fs, args);
};
`);
  for (const argument of ["-i", "--init"]) expectInitializedProject(argument);
  assert.equal(initChecks, 6, "Initialization CLI coverage changed");
  console.log(JSON.stringify({ node: process.version, platform: process.platform, initChecks, result: "CLI initialization defaults, source preservation, m_ matching, unrelated names, and generated execution passed" }));
} finally {
  assert.ok(temporary.startsWith(parent + path.sep), "Cleanup escapes the allocated temporary parent");
  fs.rmSync(temporary, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
}
