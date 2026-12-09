import fs from "fs";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { copyFolder } from "../../core/generation/copy.js";
import { buildParserOptions, buildTransformationOptions } from "../../core/options/options.js";
import { buildRuntimeOptions } from "../../core/process/runtime.js";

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

describe("Generation copying", () => {
  let parent: string;
  let temporary: string;
  let source: string;

  beforeEach(() => {
    parent = fs.realpathSync.native(process.env.CODEFEND_TEST_TMPDIR ?? os.tmpdir());
    temporary = fs.mkdtempSync(path.join(parent, "codefend-copy-"));
    source = path.join(temporary, "source");
    fs.mkdirSync(source);
    fs.writeFileSync(path.join(source, "app.cjs"), "const m_total = 2 + 3; console.log(m_total);");

    // Keep an unfixed recursion regression bounded before it can create a deep tree.
    const readDirectory = fs.readdirSync;
    let reads = 0;
    vi.spyOn(fs, "readdirSync").mockImplementation(((directory: fs.PathLike) => {
      if (++reads > 16) throw new Error("Copy traversal exceeded the fixture read budget");
      return readDirectory(directory);
    }) as typeof fs.readdirSync);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    expect(temporary.startsWith(parent + path.sep)).toBe(true);
    fs.rmSync(temporary, { recursive: true, force: true });
  });

  function copy(input: string, output: string, ignore: string[] = []): void {
    const parser = buildParserOptions({ name: "startWithMAndUnderscore" });
    copyFolder(input, output, ignore, buildTransformationOptions(), parser.data!, buildRuntimeOptions());
  }

  it("excludes output inside input without relying on any ignore entry", () => {
    const output = path.join(source, "release");
    copy(source, output);
    expect(fs.readdirSync(output)).toEqual(["app.cjs"]);
    expect(fs.readFileSync(path.join(output, "app.cjs"), "utf8")).toBe(
      fs.readFileSync(path.join(source, "app.cjs"), "utf8"),
    );
  });

  it("excludes nested output while copying ordinary contents of its parent", () => {
    const stage = path.join(source, "stage");
    fs.mkdirSync(stage);
    fs.writeFileSync(path.join(stage, "keep.txt"), "keep this source");
    const output = path.join(stage, "release");
    copy(source, output);
    expect(fs.readdirSync(output).sort()).toEqual(["app.cjs", "stage"]);
    expect(fs.readdirSync(path.join(output, "stage"))).toEqual(["keep.txt"]);
    expect(fs.readFileSync(path.join(output, "stage/keep.txt"), "utf8")).toBe("keep this source");
  });

  it("excludes pre-existing output and preserves similarly named siblings", () => {
    const output = path.join(source, "release");
    fs.mkdirSync(output);
    fs.writeFileSync(path.join(output, "old.txt"), "old generated output");
    fs.mkdirSync(path.join(source, "release-extra"));
    fs.writeFileSync(path.join(source, "release-extra/keep.txt"), "ordinary source");
    copy(source, output);
    expect(fs.readdirSync(output).sort()).toEqual(["app.cjs", "old.txt", "release-extra"]);
    expect(fs.readFileSync(path.join(output, "release-extra/keep.txt"), "utf8")).toBe("ordinary source");
  });

  it("preserves basename ignore rules and the caller's ignore array", () => {
    const ignore = ["skip.txt", "vendor"];
    fs.writeFileSync(path.join(source, "skip.txt"), "ignored");
    fs.mkdirSync(path.join(source, "vendor"));
    fs.writeFileSync(path.join(source, "vendor/package.txt"), "ignored");
    const output = path.join(source, "release");
    copy(source, output, ignore);
    expect(fs.readdirSync(output)).toEqual(["app.cjs"]);
    expect(ignore).toEqual(["skip.txt", "vendor"]);
  });

  it("copies an ordinary directory with the same basename as a disjoint output", () => {
    fs.mkdirSync(path.join(source, "release"));
    fs.writeFileSync(path.join(source, "release/keep.txt"), "ordinary source");
    const output = path.join(temporary, "release");
    copy(source, output);
    expect(fs.readFileSync(path.join(output, "release/keep.txt"), "utf8")).toBe("ordinary source");
  });

  it("retains marked file/folder transformation and file contents", () => {
    fs.mkdirSync(path.join(source, "m_folder"));
    fs.writeFileSync(path.join(source, "m_folder/m_file.txt"), "m_folder m_file");
    const output = path.join(temporary, "release");
    copy(source, output);
    expect(fs.readFileSync(path.join(output, "Ox0/Ox1.txt"), "utf8")).toBe("m_folder m_file");
    expect(fs.readFileSync(path.join(source, "m_folder/m_file.txt"), "utf8")).toBe("m_folder m_file");
  });

  it.each([
    ["startWithMAndUnderscore", "m_output", "m_folder", "m_file"],
    ["default", "l_output", "l_folder", "l_file"],
  ] as const)("preserves the configured output root with the %s parser", (name, outputName, folder, file) => {
    fs.mkdirSync(path.join(source, folder));
    fs.writeFileSync(path.join(source, folder, `${file}.txt`), "source contents");
    const output = path.join(source, outputName);
    const parser = buildParserOptions({ name });
    const runtime = buildRuntimeOptions();

    copyFolder(source, output, [], buildTransformationOptions(), parser.data!, runtime);

    expect(fs.readdirSync(output).sort()).toEqual(["Ox0", "app.cjs"]);
    expect(fs.readFileSync(path.join(output, "Ox0/Ox1.txt"), "utf8")).toBe("source contents");
    expect(runtime.map).not.toHaveProperty(outputName);
    expect(fs.readFileSync(path.join(source, folder, `${file}.txt`), "utf8")).toBe("source contents");
  });

  it("preserves marked ancestor directories in an absolute output path", () => {
    const ancestor = path.join(temporary, "m_parent");
    fs.mkdirSync(ancestor);
    const output = path.join(ancestor, "release");
    const parser = buildParserOptions({ name: "startWithMAndUnderscore" });
    const runtime = buildRuntimeOptions();

    copyFolder(source, output, [], buildTransformationOptions(), parser.data!, runtime);

    expect(fs.readFileSync(path.join(output, "app.cjs"), "utf8")).toBe(
      fs.readFileSync(path.join(source, "app.cjs"), "utf8"),
    );
    expect(fs.readdirSync(ancestor)).toEqual(["release"]);
    expect(runtime.map).not.toHaveProperty("m_parent");
  });

  it("does not transform generated parent names again when they match the parser", () => {
    fs.mkdirSync(path.join(source, "m_folder/m_child"), { recursive: true });
    fs.writeFileSync(path.join(source, "m_folder/m_child/m_file.txt"), "source contents");
    const output = path.join(temporary, "release");
    const parser = buildParserOptions({ name: "startWithMAndUnderscore" });
    const runtime = buildRuntimeOptions();

    copyFolder(
      source,
      output,
      [],
      buildTransformationOptions({ static: [{ from: "m_folder", to: "m_generated" }] }),
      parser.data!,
      runtime,
    );

    expect(fs.readFileSync(path.join(output, "m_generated/Ox0/Ox1.txt"), "utf8")).toBe("source contents");
    expect(Object.keys(runtime.map).sort()).toEqual(["m_child", "m_file", "m_folder"]);
  });

  it("skips aliases to the output and any of its descendants", ({ skip }) => {
    const output = path.join(source, "release");
    fs.mkdirSync(path.join(output, "child"), { recursive: true });
    fs.writeFileSync(path.join(output, "child/old.txt"), "old output");
    linkDirectory(output, path.join(source, "output-alias"), skip);
    linkDirectory(path.join(output, "child"), path.join(source, "child-alias"), skip);
    copy(source, output);
    expect(fs.readdirSync(output).sort()).toEqual(["app.cjs", "child"]);
  });

  it("resolves source aliases before deciding whether to traverse output", ({ skip }) => {
    const alias = path.join(temporary, "source-alias");
    linkDirectory(source, alias, skip);
    const output = path.join(source, "release");
    copy(alias, output);
    expect(fs.readdirSync(output)).toEqual(["app.cjs"]);
  });

  it("resolves an output reached through a linked parent", ({ skip }) => {
    const stage = path.join(source, "stage");
    fs.mkdirSync(stage);
    const alias = path.join(temporary, "stage-alias");
    linkDirectory(stage, alias, skip);
    const output = path.join(alias, "release");
    copy(source, output);
    expect(fs.readdirSync(output).sort()).toEqual(["app.cjs", "stage"]);
    expect(fs.readdirSync(path.join(output, "stage"))).toEqual([]);
  });

  it("resolves an output directory that is itself a link", ({ skip }) => {
    const output = path.join(source, "release");
    fs.mkdirSync(output);
    const alias = path.join(temporary, "output-alias");
    linkDirectory(output, alias, skip);
    copy(source, alias);
    expect(fs.readdirSync(output)).toEqual(["app.cjs"]);
  });

  it("keeps copying disjoint directory links as before", ({ skip }) => {
    const external = path.join(temporary, "external");
    fs.mkdirSync(external);
    fs.writeFileSync(path.join(external, "keep.txt"), "linked source");
    linkDirectory(external, path.join(source, "linked"), skip);
    const output = path.join(source, "release");
    copy(source, output);
    expect(fs.readFileSync(path.join(output, "linked/keep.txt"), "utf8")).toBe("linked source");
  });

  it.skipIf(process.platform !== "win32")("excludes output through casing and separator differences", () => {
    const output = path.join(source, "release");
    copy(source.replaceAll("\\", "/").toUpperCase(), output);
    expect(fs.readdirSync(output)).toEqual(["app.cjs"]);
  });
});
