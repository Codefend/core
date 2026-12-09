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
const legacyOriginal = 'const data={"lib-value":5}; function l_read(){return data["lib-value"];} console.log(l_read());\n';
const parserWarning = "@parser/deprecated-default-parser-warning";
const migrationGuides = [
  "https://codefend.github.io/docs/advanced-usage/parser/presets",
  "https://codefend.github.io/docs/basic-usage/naming-conventions/ai-assisted-migration",
];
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

function run(project, argument, environment = {}) {
  assert.ok(insideTemporary(project.directory), "CLI working directory escapes the owned fixture");
  if (argument === "--obfuscate" && typeof project.options.generation?.outputDir === "string") {
    assert.ok(insideTemporary(path.resolve(project.directory, project.options.generation.outputDir)), "Mutating CLI output escapes the owned fixture");
  }
  const result = spawnSync(process.execPath, ["--require", traversalGuard, cli, argument], { cwd: project.directory, encoding: "utf8", timeout: 15000, env: { ...process.env, ...environment } });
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

function expectPrintsFive(file) {
  const result = spawnSync(process.execPath, [file], { encoding: "utf8", timeout: 15000 });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.equal(result.stdout.trim(), "5");
}

function expectParserBehavior({ name, parser, ignoredWarnings = [], warns = true, matches, source = legacyOriginal }) {
  const project = fixture(`parser-${name}`);
  if (parser === undefined) delete project.options.parser;
  else project.options.parser = parser;
  project.options.debug.ignoredWarnings = ignoredWarnings;
  const configurationFile = path.join(project.directory, ".codefendrc.json");
  const sourceFile = path.join(project.directory, "source/app.cjs");
  const outputDirectory = path.join(project.directory, "release");
  const configuration = JSON.stringify(project.options);
  fs.writeFileSync(configurationFile, configuration);
  fs.writeFileSync(sourceFile, source);
  expectPrintsFive(sourceFile);
  const originalFiles = relativeFiles(project.directory);

  for (const argument of ["--check", "--obfuscate"]) {
    const result = run(project, argument);
    const output = result.stdout + result.stderr;
    assert.equal(result.status, 0, `${name} ${argument}: ${output}`);
    assert.equal(output.split(parserWarning).length - 1, warns ? 1 : 0, `${name} ${argument}: unexpected parser warning count\n${output}`);
    assert.ok(output.includes(`Check completed. 0 error(s)  ${warns ? 1 : 0} warning(s)`), output);
    for (const guide of migrationGuides) {
      assert.equal(output.includes(guide), warns, `${name} ${argument}: expected complete migration URL visibility: ${guide}\n${output}`);
      if (warns) {
        const line = output.split(/\r?\n/).find((value) => value.includes(guide));
        assert.ok(!line.includes("│"), "Migration URLs must remain outside the fixed-width warning table");
      }
    }
    if (warns) assert.ok(output.includes(`Parser '${parser?.name || "default"}'`), output);
    assert.equal(fs.readFileSync(sourceFile, "utf8"), source, `${name} ${argument}: original source changed`);
    assert.equal(fs.readFileSync(configurationFile, "utf8"), configuration, `${name} ${argument}: configuration changed`);

    if (argument === "--check") {
      assert.deepEqual(relativeFiles(project.directory), originalFiles, "--check must not create or remove files");
      assert.equal(fs.readFileSync(path.join(outputDirectory, "previous.txt"), "utf8"), "previous output", "--check changed existing output");
    } else {
      assert.deepEqual(relativeFiles(outputDirectory), ["app.cjs"]);
      const generatedFile = path.join(outputDirectory, "app.cjs");
      const generated = fs.readFileSync(generatedFile, "utf8");
      for (const [word, transformed] of matches) {
        assert.equal(generated.includes(word), !transformed, `${name}: unexpected matching behavior for ${word}\n${generated}`);
      }
      expectPrintsFive(generatedFile);
    }
  }
}

function writeSourceFiles(project, files) {
  for (const [file, contents] of files) {
    const destination = path.join(project.directory, "source", file);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.writeFileSync(destination, contents);
  }
}

function sourceSnapshot(project) {
  const source = path.join(project.directory, "source");
  return new Map(relativeFiles(source).map((file) => [file, fs.readFileSync(path.join(source, file))]));
}

function expectSourcePreserved(project, snapshot, configuration) {
  assert.deepEqual(sourceSnapshot(project), snapshot, "Generation changed original source bytes");
  assert.equal(fs.readFileSync(path.join(project.directory, ".codefendrc.json"), "utf8"), configuration, "Generation changed the configuration");
}

function expectNoGenerationSuccess(result) {
  const output = result.stdout + result.stderr;
  assert.equal(result.status, 1, output);
  assert.ok(!output.includes("Obfuscation completed."), "Failed generation announced completion\n" + output);
  assert.doesNotMatch(output, /Obfuscated \d+ file\(s\)/, "Failed generation announced a successful file count");
  return output;
}

function expectStableOutputRoots() {
  for (const { name, outputDir, parser = "startWithMAndUnderscore", marker = "m_", transformation = {}, generatedFolder = "Ox0" } of [
    { name: "marked-output", outputDir: "m_output" },
    { name: "marked-output-ancestor", outputDir: null },
    { name: "legacy-output", outputDir: "l_output", parser: "default", marker: "l_" },
    { name: "marked-generated-parent", outputDir: "m_output", transformation: { static: [{ from: "m_folder", to: "m_generated" }] }, generatedFolder: "m_generated" },
  ]) {
    const project = fixture(name);
    project.options.generation.outputDir = outputDir ?? path.join(project.directory, "m_parent", "release");
    project.options.parser.name = parser;
    project.options.transformation = transformation;
    const output = path.resolve(project.directory, project.options.generation.outputDir);
    assert.ok(insideTemporary(output), "Output-root fixture escapes the owned temporary directory");
    fs.mkdirSync(output, { recursive: true });
    fs.writeFileSync(path.join(output, "previous.txt"), "previous output");
    const reference = `./${marker}folder/${marker}child/${marker}value.cjs`;
    writeSourceFiles(project, new Map([
      ["app.cjs", `console.log(require("${reference}"));\n`],
      [`${marker}folder/${marker}child/${marker}value.cjs`, `const ${marker}value = 5; module.exports = ${marker}value;\n`],
    ]));
    const configuration = JSON.stringify(project.options);
    fs.writeFileSync(path.join(project.directory, ".codefendrc.json"), configuration);
    const snapshot = sourceSnapshot(project);
    const previousFiles = relativeFiles(project.directory);
    const checkedProject = run(project, "--check");
    assert.equal(checkedProject.status, 0, checkedProject.stdout + checkedProject.stderr);
    assert.deepEqual(relativeFiles(project.directory), previousFiles, "--check changed the marked output fixture");
    assert.equal(fs.readFileSync(path.join(output, "previous.txt"), "utf8"), "previous output");

    const generated = run(project, "--obfuscate");
    assert.equal(generated.status, 0, generated.stdout + generated.stderr);
    const generatedApp = fs.readFileSync(path.join(output, "app.cjs"), "utf8");
    const generatedReference = generatedApp.match(/require\("([^"]+)"\)/)?.[1];
    assert.ok(generatedReference && generatedReference !== reference, "Nested source names were not renamed");
    assert.equal(generatedReference.split("/")[1], generatedFolder, "Output-only names consumed a mapping or a generated parent was renamed again");
    assert.deepEqual(relativeFiles(output), ["app.cjs", generatedReference.slice(2)].sort(), "Generated paths differ from their source references");
    expectPrintsFive(path.join(output, "app.cjs"));
    expectSourcePreserved(project, snapshot, configuration);
  }
}

function expectContentBehavior() {
  // These assets contain m_total, so byte equality detects accidental token replacement.
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAD3RFWHRDb21tZW50AG1fdG90YWwcMtiMAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==", "base64");
  const zip = Buffer.from("UEsDBBQAAAAAAAAAAAB/B1X0CAAAAAgAAAALAAAAZml4dHVyZS50eHRtX3RvdGFsClBLAQIUABQAAAAAAAAAAAB/B1X0CAAAAAgAAAALAAAAAAAAAAAAAAAAAAAAAABmaXh0dXJlLnR4dFBLBQYAAAAAAQABADkAAAAxAAAAAAA=", "base64");
  const font = Buffer.from("AAEAAAAKAIAAAwAgT1MvMlO+Ut8AAAJYAAAATmNtYXAADAAmAAAArAAAACRnbHlmAAAAAAAAANAAAAAMaGVhZF8WQOUAAADcAAAANmhoZWEDIgEuAAABFAAAACRobXR4AfQAAAAAATgAAAAEbG9jYQAAAAYAAAE8AAAABG1heHAAAgABAAABQAAAACBuYW1lpQFdJwAAAWAAAAD4cG9zdP+fADIAAAKoAAAAIAAAAAEAAwABAAAADAAEABgAAAACAAIAAAAA//8AAP//AAEAAAAAAAAAAAAAAAAAAAABAAAAAQAA7Ga4o18PPPUAAwPoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAACAAAAAAAAAAEAAAMg/zgAAAH0AAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAfQAAAAAAAYAAQAAAAEAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAYATgABAAAAAAABABAAAAADAAEECQABACAAEAADAAEECQACAA4AMAADAAEECQADAB4APgADAAEECQAEADAAXAADAAEECQAGAB4AjENvZGVmZW5kIG1fdG90YWwAQwBvAGQAZQBmAGUAbgBkACAAbQBfAHQAbwB0AGEAbABSAGUAZwB1AGwAYQByAEMAbwBkAGUAZgBlAG4AZABGAGkAeAB0AHUAcgBlAEMAbwBkAGUAZgBlAG4AZAAgAG0AXwB0AG8AdABhAGwAIABSAGUAZwB1AGwAYQByAEMAbwBkAGUAZgBlAG4AZABGAGkAeAB0AHUAcgBlAAAB9AGQAAUAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAE5PTkUAQP////8DIP84AAADIADIAAAAAwAAAAAAAP+cADIAAAAAAAAAAAAAAAAAAAAAAAAAAA==", "base64");
  const utf16le = Buffer.from(original, "utf16le");
  const utf16be = Buffer.from(utf16le).swap16();
  const utf32le = Buffer.from([...Buffer.from(original)].flatMap((byte) => [byte, 0, 0, 0]));
  const utf32be = Buffer.from([...Buffer.from(original)].flatMap((byte) => [0, 0, 0, byte]));
  const opaque = Buffer.concat([Buffer.from([0x80, 0x81, 0xfe, 0xff]), Buffer.from("m_total")]);
  const textFiles = new Map([
    ["app.cjs", original],
    ["unicode.cjs", "\uFEFFconst m_total = 2 + 3; // caf\u00e9 \u0627\u0644\u0639\u0631\u0628\u064a\u0629 \u6f22\u5b57 \ud83d\ude00 \uFFFD\r\nconsole.log(m_total);\r\n"],
    ["extensionless", original],
    ["source.unfamiliar", original],
    ["header-like.py", "GIF89a = 1\nm_total = 2\nprint(m_total)\n"],
    ["image.svg", '<svg><text>m_total</text></svg>\n'],
    ["document.xml", '<root>m_total</root>\n'],
    ["data.json", '{"value":"m_total"}\n'],
    ["index.html", '<p>m_total</p>\n'],
    ["style.css", '.m_total { color: red; }\n'],
    ["source.map", '{"names":["m_total"]}\n'],
    ["firmware.hex", 'm_total\n'],
    ["key.pem", 'm_total\n'],
    ["asset-reference.txt", 'assets/m_total.png\n'],
    ["notes.txt", "UTF-8: caf\u00e9 \u0627\u0644\u0639\u0631\u0628\u064a\u0629 \u6f22\u5b57 \ud83d\ude00 \uFFFD\r\n"],
    ["whitespace.txt", "m_total\t\v\f\r\n"],
    ["empty.dat", ""],
    ["source.dat", original],
  ]);
  const binaryFiles = new Map([
    ["assets/image.png", png],
    ["assets/archive.zip", zip],
    ["assets/font.ttf", font],
    ["assets/uppercase.PNG", png],
    ["assets/opaque.bin", opaque],
    ["assets/m_total.png", png],
    ["source.png", Buffer.from(original)],
    ["assets/utf16.png", utf16le],
    ["assets/utf16-bom.png", Buffer.concat([Buffer.from([0xff, 0xfe]), utf16le])],
    ["assets/utf8-bom.png", Buffer.from("\uFEFF" + original)],
    ["assets/invalid-utf8.png", opaque],
  ]);
  const copiedFiles = new Map([
    ["legacy/utf16.txt", Buffer.concat([Buffer.from([0xff, 0xfe]), utf16le])],
    ["m_total/opaque.unknown", opaque],
  ]);
  const mixed = fixture("content-mixed");
  writeSourceFiles(mixed, new Map([...textFiles, ...binaryFiles, ...copiedFiles]));
  const mixedSnapshot = sourceSnapshot(mixed);
  const mixedConfiguration = fs.readFileSync(path.join(mixed.directory, ".codefendrc.json"), "utf8");
  const mixedFiles = relativeFiles(mixed.directory);
  const checkedMixed = run(mixed, "--check");
  assert.equal(checkedMixed.status, 0, checkedMixed.stdout + checkedMixed.stderr);
  assert.deepEqual(relativeFiles(mixed.directory), mixedFiles, "--check changed mixed source or output files");
  assert.equal(fs.readFileSync(path.join(mixed.directory, "release/previous.txt"), "utf8"), "previous output");
  expectSourcePreserved(mixed, mixedSnapshot, mixedConfiguration);

  const generatedMixed = run(mixed, "--obfuscate");
  assert.equal(generatedMixed.status, 0, generatedMixed.stdout + generatedMixed.stderr);
  const mixedLog = generatedMixed.stdout + generatedMixed.stderr;
  assert.ok(mixedLog.includes("Obfuscation completed."));
  assert.ok(mixedLog.includes(`Obfuscated ${textFiles.size} file(s)`), mixedLog);
  assert.ok(mixedLog.includes(`Copied ${binaryFiles.size} binary file(s) unchanged.`), mixedLog);
  assert.ok(mixedLog.includes("Copied 2 unsupported file(s) unchanged without obfuscation."), mixedLog);
  assert.equal((mixedLog.match(/^warning: copied /gm) ?? []).length, 2, mixedLog);
  const mixedOutput = path.join(mixed.directory, "release");
  const generatedApp = fs.readFileSync(path.join(mixedOutput, "app.cjs"), "utf8");
  const identifier = generatedApp.match(/const ([A-Za-z_$][A-Za-z0-9_$]*) = 2 \+ 3;/)?.[1];
  assert.ok(identifier && identifier !== "m_total", "Marked UTF-8 source was not transformed");
  const outputName = (file) => file.replaceAll("m_total", identifier);
  assert.deepEqual(relativeFiles(mixedOutput), [...textFiles.keys(), ...binaryFiles.keys(), ...copiedFiles.keys()].map(outputName).sort());
  for (const [file, contents] of textFiles) {
    assert.deepEqual(fs.readFileSync(path.join(mixedOutput, file)), Buffer.from(contents.replaceAll("m_total", identifier)), `${file}: UTF-8 bytes, BOM, or line endings changed unexpectedly`);
  }
  for (const [file, contents] of binaryFiles) {
    assert.deepEqual(fs.readFileSync(path.join(mixedOutput, outputName(file))), contents, `${file}: binary asset changed`);
  }
  for (const [file, contents] of copiedFiles) {
    const outputFile = path.join(mixedOutput, outputName(file));
    assert.deepEqual(fs.readFileSync(outputFile), contents, `${file}: unsupported bytes changed`);
    assert.ok(mixedLog.includes(`warning: copied 'release/${outputName(file)}' unchanged without obfuscation:`), mixedLog);
  }
  assert.match(mixedLog, /UTF-16 text is not supported/);
  assert.match(mixedLog, /text is not valid UTF-8/);
  for (const file of ["app.cjs", "unicode.cjs", "extensionless"]) expectPrintsFive(path.join(mixedOutput, file));
  expectSourcePreserved(mixed, mixedSnapshot, mixedConfiguration);

  const unsupported = [
    ["utf16le-bom.cjs", Buffer.concat([Buffer.from([0xff, 0xfe]), utf16le]), "UTF-16 text is not supported"],
    ["utf16be-bom.cjs", Buffer.concat([Buffer.from([0xfe, 0xff]), utf16be]), "UTF-16 text is not supported"],
    ["utf32le-bom.cjs", Buffer.concat([Buffer.from([0xff, 0xfe, 0, 0]), utf32le]), "UTF-32 text is not supported"],
    ["utf32be-bom.cjs", Buffer.concat([Buffer.from([0, 0, 0xfe, 0xff]), utf32be]), "UTF-32 text is not supported"],
    ["utf16le-no-bom.cjs", utf16le, "text contains unsupported control bytes"],
    ["utf16be-no-bom.cjs", utf16be, "text contains unsupported control bytes"],
    ["utf32le-no-bom.cjs", utf32le, "text contains unsupported control bytes"],
    ["utf32be-no-bom.cjs", utf32be, "text contains unsupported control bytes"],
    ["late-invalid-utf8.cjs", Buffer.concat([Buffer.from(original.repeat(2048)), Buffer.from([0xc3, 0x28])]), "text is not valid UTF-8"],
    ["unknown-opaque.unknown", opaque, "text is not valid UTF-8"],
    ["control-character.cjs", Buffer.from("const m_total = 5;\x01\n"), "text contains unsupported control bytes"],
    ["nul-character.cjs", Buffer.from("const m_total = 5;\0\n"), "text contains unsupported control bytes"],
    ["delete-character.cjs", Buffer.from("const m_total = 5;\x7f\n"), "text contains unsupported control bytes"],
    ["binary.js", png, "text contains unsupported control bytes"],
    ["binary-extensionless", zip, "text contains unsupported control bytes"],
  ];
  for (const [index, [file, contents, reason]] of unsupported.entries()) {
    const project = fixture(`content-unsupported-${index}`);
    writeSourceFiles(project, new Map([[file, contents], ["zz-after.cjs", original]]));
    const snapshot = sourceSnapshot(project);
    const configuration = fs.readFileSync(path.join(project.directory, ".codefendrc.json"), "utf8");
    if (index === 0) {
      const files = relativeFiles(project.directory);
      const checkedUnsupported = run(project, "--check");
      assert.equal(checkedUnsupported.status, 0, "--check must remain configuration-only\n" + checkedUnsupported.stdout + checkedUnsupported.stderr);
      assert.deepEqual(relativeFiles(project.directory), files);
      assert.equal(fs.readFileSync(path.join(project.directory, "release/previous.txt"), "utf8"), "previous output");
    }
    const generated = run(project, "--obfuscate");
    const output = generated.stdout + generated.stderr;
    assert.equal(generated.status, 0, output);
    assert.ok(output.includes("Obfuscation completed."), output);
    const generatedFile = path.join(project.directory, "release", file);
    assert.ok(output.includes(`warning: copied 'release/${file}' unchanged without obfuscation: ${reason}.`), output);
    assert.equal((output.match(/^warning: copied /gm) ?? []).length, 1, output);
    assert.ok(output.includes("Obfuscated 2 file(s)"), output);
    assert.ok(output.includes("Copied 1 unsupported file(s) unchanged without obfuscation."), output);
    assert.deepEqual(fs.readFileSync(generatedFile), contents, "Unsupported file bytes were rewritten");
    const laterSource = path.join(project.directory, "release/zz-after.cjs");
    assert.ok(!fs.readFileSync(laterSource, "utf8").includes("m_total"), "Later source was not obfuscated");
    expectPrintsFive(laterSource);
    expectSourcePreserved(project, snapshot, configuration);
  }

  const ignored = fixture("content-ignored", { inputDir: "source", outputDir: "release", ignore: ["skip.cjs", "vendor"] });
  ignored.options.transformation = { ignore: ["m_kept"] };
  const ignoredConfiguration = JSON.stringify(ignored.options);
  fs.writeFileSync(path.join(ignored.directory, ".codefendrc.json"), ignoredConfiguration);
  writeSourceFiles(ignored, new Map([
    ["skip.cjs", unsupported[0][1]],
    ["nested/skip.cjs", unsupported[1][1]],
    ["nested/kept.txt", "ordinary nested source\n"],
    ["vendor/opaque.unknown", opaque],
    ["tokens.txt", "m_total m_kept\r\n"],
    ["image.png", png],
  ]));
  const ignoredSnapshot = sourceSnapshot(ignored);
  const generatedIgnored = run(ignored, "--obfuscate");
  assert.equal(generatedIgnored.status, 0, generatedIgnored.stdout + generatedIgnored.stderr);
  const ignoredOutput = path.join(ignored.directory, "release");
  assert.deepEqual(relativeFiles(ignoredOutput), ["app.cjs", "image.png", "nested/kept.txt", "tokens.txt"]);
  const ignoredIdentifier = fs.readFileSync(path.join(ignoredOutput, "app.cjs"), "utf8").match(/const ([A-Za-z_$][A-Za-z0-9_$]*) = 2 \+ 3;/)?.[1];
  assert.ok(ignoredIdentifier && ignoredIdentifier !== "m_total");
  assert.equal(fs.readFileSync(path.join(ignoredOutput, "tokens.txt"), "utf8"), `${ignoredIdentifier} m_kept\r\n`, "Generation or transformation ignore semantics changed");
  assert.deepEqual(fs.readFileSync(path.join(ignoredOutput, "image.png")), png);
  expectPrintsFive(path.join(ignoredOutput, "app.cjs"));
  expectSourcePreserved(ignored, ignoredSnapshot, ignoredConfiguration);

  for (const operation of ["read", "write"]) {
    const project = fixture(`content-${operation}-failure`);
    writeSourceFiles(project, new Map([["failure.cjs", original]]));
    const snapshot = sourceSnapshot(project);
    const configuration = fs.readFileSync(path.join(project.directory, ".codefendrc.json"), "utf8");
    const failurePath = path.join(project.directory, "release/failure.cjs");
    assert.ok(insideTemporary(failurePath), "Failure injection escapes the owned fixture");
    const output = expectNoGenerationSuccess(run(project, "--obfuscate", {
      CODEFEND_TEST_FAILURE_OPERATION: operation,
      CODEFEND_TEST_FAILURE_PATH: failurePath,
    }));
    assert.ok(output.includes(`Injected ${operation} failure`), "Generation lost the underlying filesystem failure\n" + output);
    assert.deepEqual(fs.readFileSync(failurePath), Buffer.from(original), "Failed file was rewritten");
    expectSourcePreserved(project, snapshot, configuration);
  }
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
const path = require("node:path");
for (const [operation, method] of [["read", "readFileSync"], ["write", "writeFileSync"]]) {
  const original = fs[method];
  fs[method] = function (...args) {
    if (process.env.CODEFEND_TEST_FAILURE_OPERATION === operation && typeof args[0] === "string" && path.resolve(args[0]) === process.env.CODEFEND_TEST_FAILURE_PATH) {
      const error = new Error("Injected " + operation + " failure for " + args[0]);
      error.code = operation === "read" ? "EACCES" : "EIO";
      throw error;
    }
    return Reflect.apply(original, fs, args);
  };
}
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

  expectStableOutputRoots();
  const filesystemChecks = checked;
  assert.equal(filesystemChecks, process.platform === "win32" ? 37 : 36, "Filesystem CLI coverage changed");
  for (const name of ["default", "codeOnly", "fileOnly", "Parser_A"]) {
    expectParserBehavior({
      name,
      parser: { name },
      matches: [["l_read", name !== "fileOnly"], ["lib-value", name !== "codeOnly"]],
    });
  }
  for (const [name, parser] of [["omitted-parser", undefined], ["omitted-name", {}]]) {
    expectParserBehavior({ name, parser, matches: [["l_read", true], ["lib-value", true]] });
  }
  expectParserBehavior({
    name: "m-prefix",
    parser: { name: "startWithMAndUnderscore" },
    warns: false,
    source: legacyOriginal.replaceAll("l_read", "m_read"),
    matches: [["m_read", true], ["lib-value", false]],
  });
  expectParserBehavior({
    name: "custom",
    parser: { name: "custom", regexList: [{ name: "owned", value: "\\bl_read\\b" }] },
    warns: false,
    matches: [["l_read", true], ["lib-value", false]],
  });
  for (const [name, ignoredWarnings] of [["ignored-code", [parserWarning]], ["ignored-all", "all"]]) {
    expectParserBehavior({
      name,
      parser: { name: "default" },
      ignoredWarnings,
      warns: false,
      matches: [["l_read", true], ["lib-value", true]],
    });
  }
  const parserChecks = checked - filesystemChecks;
  assert.equal(parserChecks, 20, "Parser CLI coverage changed");
  expectContentBehavior();
  const contentChecks = checked - filesystemChecks - parserChecks;
  assert.equal(contentChecks, 21, "Binary extension and encoding CLI coverage changed");
  console.log(JSON.stringify({ node: process.version, platform: process.platform, checks: checked, filesystemChecks, parserChecks, contentChecks, result: "CLI path validation, stable output roots, bounded output exclusion, parser warnings, legacy matching, binary preservation, unsupported-content copy warnings, failure reporting, source preservation, and generated execution passed" }));
} finally {
  assert.ok(temporary.startsWith(parent + path.sep), "Cleanup escapes the allocated temporary parent");
  fs.rmSync(temporary, { recursive: true, force: true });
}
