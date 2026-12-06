import fs from "fs";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { validateGenerationPaths } from "../../core/generation/path-validation.js";
import { CODEFEND_CHECK_ERROR } from "../../core/utils/constants.js";

function linkDirectory(target: string, alias: string, skip: (reason: string) => void): void {
  try {
    fs.symlinkSync(target, alias, "junction");
  } catch (error) {
    if (
      error instanceof Error &&
      "code" in error &&
      ["EPERM", "EACCES", "ENOTSUP", "ENOSYS"].includes(String(error.code))
    ) {
      skip("Directory links are unavailable on this host");
      return;
    }
    throw error;
  }
}

describe("Generation path validation", () => {
  let temporary: string;
  let parent: string;
  let source: string;
  let output: string;

  beforeEach(() => {
    parent = fs.realpathSync.native(process.env.CODEFEND_TEST_TMPDIR ?? os.tmpdir());
    temporary = fs.mkdtempSync(path.join(parent, "codefend-generation-"));
    source = path.join(temporary, "source");
    output = path.join(temporary, "release");
    fs.mkdirSync(source);
    fs.mkdirSync(output);
    fs.writeFileSync(path.join(source, "original.txt"), "original source");
    fs.writeFileSync(path.join(output, "previous.txt"), "previous output");
  });

  afterEach(() => {
    vi.restoreAllMocks();
    expect(temporary.startsWith(parent + path.sep)).toBe(true);
    fs.rmSync(temporary, { recursive: true, force: true });
  });

  const invalidInput = CODEFEND_CHECK_ERROR.generationInvalidInput.code;
  const invalidOutput = CODEFEND_CHECK_ERROR.generationInvalidOutput.code;
  const unsafeOutput = CODEFEND_CHECK_ERROR.generationUnsafeOutput.code;

  it.each([undefined, null, {}, { inputDir: "" }, { outputDir: "" }])(
    "rejects missing required paths: %j",
    (generation) => {
      expect(validateGenerationPaths(generation).length).toBeGreaterThan(0);
    },
  );

  it.each(["", "   ", 12, null, {}, "bad\0path"])("rejects an invalid input value: %j", (inputDir) => {
    expect(validateGenerationPaths({ inputDir, outputDir: output })[0]?.code).toBe(invalidInput);
  });

  it.each(["", "   ", 12, null, {}, "bad\0path"])("rejects an invalid output value: %j", (outputDir) => {
    expect(validateGenerationPaths({ inputDir: source, outputDir })[0]?.code).toBe(invalidOutput);
  });

  it("preserves existing output when the input is missing", () => {
    expect(validateGenerationPaths({ inputDir: path.join(temporary, "missing"), outputDir: output })[0]?.code).toBe(
      invalidInput,
    );
    expect(fs.readFileSync(path.join(output, "previous.txt"), "utf8")).toBe("previous output");
  });

  it("rejects a file used as the input or output directory", () => {
    expect(validateGenerationPaths({ inputDir: path.join(source, "original.txt"), outputDir: output })[0]?.code).toBe(
      invalidInput,
    );
    expect(validateGenerationPaths({ inputDir: source, outputDir: path.join(output, "previous.txt") })[0]?.code).toBe(
      invalidOutput,
    );
  });

  it("reports an unreadable input before considering output removal", () => {
    vi.spyOn(fs, "readdirSync").mockImplementation(() => {
      throw new Error("Access denied");
    });
    expect(validateGenerationPaths({ inputDir: source, outputDir: output })[0]?.code).toBe(invalidInput);
    expect(fs.readFileSync(path.join(output, "previous.txt"), "utf8")).toBe("previous output");
  });

  it("rejects equal and normalized-equal paths without changing the source", () => {
    for (const outputDir of [source, source + path.sep, path.join(source, "child", "..")]) {
      expect(validateGenerationPaths({ inputDir: source, outputDir })[0]?.code).toBe(unsafeOutput);
    }
    expect(fs.readFileSync(path.join(source, "original.txt"), "utf8")).toBe("original source");
  });

  it("rejects output ancestors, roots, and the current working directory", () => {
    for (const outputDir of [temporary, path.parse(source).root, process.cwd(), path.dirname(process.cwd())]) {
      expect(validateGenerationPaths({ inputDir: source, outputDir })[0]?.code).toBe(unsafeOutput);
    }
  });

  it("accepts siblings, similarly named siblings, and an empty input", () => {
    expect(validateGenerationPaths({ inputDir: source, outputDir: output })).toEqual([]);
    expect(validateGenerationPaths({ inputDir: source, outputDir: source + "-copy" })).toEqual([]);
    const empty = path.join(temporary, "empty");
    fs.mkdirSync(empty);
    expect(validateGenerationPaths({ inputDir: empty, outputDir: output })).toEqual([]);
  });

  it("retains default-style output inside the source and does not create missing output", () => {
    const outputDir = path.join(source, "codefend-output");
    expect(validateGenerationPaths({ inputDir: source, outputDir })).toEqual([]);
    expect(fs.existsSync(outputDir)).toBe(false);
    expect(validateGenerationPaths({ inputDir: ".", outputDir: "codefend-output" })).toEqual([]);
  });

  it("resolves existing parents of an output that does not exist yet", () => {
    const outputDir = path.join(temporary, "new", "nested", "release");
    expect(validateGenerationPaths({ inputDir: source, outputDir })).toEqual([]);
    expect(fs.existsSync(path.join(temporary, "new"))).toBe(false);
  });

  it.skipIf(process.platform !== "win32")("handles Windows casing, separators, and namespace aliases", () => {
    for (const outputDir of [source.toUpperCase(), source.replaceAll("\\", "/"), path.toNamespacedPath(source)]) {
      expect(validateGenerationPaths({ inputDir: source, outputDir })[0]?.code).toBe(unsafeOutput);
    }
  });

  it("rejects equal destinations through directory links", ({ skip }) => {
    const alias = path.join(temporary, "alias");
    linkDirectory(source, alias, skip);
    expect(validateGenerationPaths({ inputDir: source, outputDir: alias })[0]?.code).toBe(unsafeOutput);
    expect(validateGenerationPaths({ inputDir: alias, outputDir: source })[0]?.code).toBe(unsafeOutput);
  });

  it("protects a source link entry even when its target is outside the output", ({ skip }) => {
    const container = path.join(temporary, "container");
    fs.mkdirSync(container);
    const sourceLink = path.join(container, "input");
    const containerAlias = path.join(temporary, "container-alias");
    linkDirectory(source, sourceLink, skip);
    linkDirectory(container, containerAlias, skip);
    expect(
      validateGenerationPaths({ inputDir: path.join(containerAlias, "input"), outputDir: container })[0]?.code,
    ).toBe(unsafeOutput);
  });

  it("protects links in the route to the source, including intermediate aliases", ({ skip }) => {
    const nested = path.join(source, "nested");
    const container = path.join(temporary, "container");
    const alias = path.join(temporary, "alias");
    fs.mkdirSync(nested);
    fs.mkdirSync(container);
    linkDirectory(source, path.join(container, "link"), skip);
    linkDirectory(container, alias, skip);
    expect(
      validateGenerationPaths({ inputDir: path.join(alias, "link", "nested"), outputDir: container })[0]?.code,
    ).toBe(unsafeOutput);
  });

  it("accepts disjoint output parents reached through a directory link", ({ skip }) => {
    const alias = path.join(temporary, "output-alias");
    linkDirectory(output, alias, skip);
    expect(validateGenerationPaths({ inputDir: source, outputDir: path.join(alias, "new") })).toEqual([]);
  });

  it("rejects dangling output links", ({ skip }) => {
    const dangling = path.join(temporary, "dangling");
    linkDirectory(path.join(temporary, "missing"), dangling, skip);
    expect(validateGenerationPaths({ inputDir: source, outputDir: dangling })[0]?.code).toBe(invalidOutput);
  });

  it("rejects inaccessible output paths without assuming they are missing", () => {
    vi.spyOn(fs, "lstatSync").mockImplementationOnce(() => {
      throw new Error("Access denied");
    });
    expect(validateGenerationPaths({ inputDir: source, outputDir: output })[0]?.code).toBe(invalidOutput);
  });
});
