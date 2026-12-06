import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { checkCommand } from "../../cli/commands/check.js";
import { readFile } from "../../core/generation/read.js";
import { validateGenerationPaths } from "../../core/generation/path-validation.js";
import { CODEFEND_CHECK_ERROR, CODEFEND_CHECK_WARNING, PARSER_MIGRATION_GUIDES } from "../../core/utils/constants.js";

vi.mock("../../core/generation/read.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../core/generation/read.js")>()),
  readFile: vi.fn(),
}));
vi.mock("../../core/generation/path-validation.js", () => ({ validateGenerationPaths: vi.fn() }));

describe("Check command", () => {
  const originalExitCode = process.exitCode;
  const options = { generation: { inputDir: "source", outputDir: "release" }, debug: { ignoredWarnings: "all" } };

  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(readFile).mockReturnValue(JSON.stringify(options));
    vi.mocked(validateGenerationPaths).mockReturnValue([]);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    process.exitCode = originalExitCode;
    vi.restoreAllMocks();
  });

  it("reports path validation errors even when warnings are suppressed", () => {
    vi.mocked(validateGenerationPaths).mockReturnValue([CODEFEND_CHECK_ERROR.generationUnsafeOutput]);
    expect(checkCommand()).toBeNull();
    expect(process.exitCode).toBe(1);
    expect(console.warn).toHaveBeenCalledWith(
      expect.stringContaining(CODEFEND_CHECK_ERROR.generationUnsafeOutput.code),
    );
  });

  it("retains valid options and the existing diagnostic summary", () => {
    expect(checkCommand()).toEqual(options);
    expect(validateGenerationPaths).toHaveBeenCalledWith(options.generation);
    expect(console.warn).toHaveBeenCalledWith("Check completed. 0 error(s)  0 warning(s) ");
  });

  it("returns a failure status for missing configuration", () => {
    vi.mocked(readFile).mockReturnValue(null);
    expect(checkCommand()).toBeNull();
    expect(process.exitCode).toBe(1);
  });

  it("returns a failure status for malformed configuration", () => {
    vi.mocked(readFile).mockReturnValue("{");
    expect(checkCommand()).toBeNull();
    expect(process.exitCode).toBe(1);
  });

  const warningCode = CODEFEND_CHECK_WARNING.deprecatedDefaultParser.code;
  function output(): string {
    return vi.mocked(console.warn).mock.calls.flat().join("\n");
  }

  it.each(["default", "codeOnly", "fileOnly", "Parser_A"])(
    "warns once for the accepted %s preset without failing",
    (name) => {
      const configured = { ...options, parser: { name }, debug: { ignoredWarnings: [] } };
      vi.mocked(readFile).mockReturnValue(JSON.stringify(configured));

      expect(checkCommand()).toEqual(configured);
      expect(process.exitCode).toBe(originalExitCode);
      expect(output().split(warningCode)).toHaveLength(2);
      expect(output()).toContain(`Parser '${name}'`);
      expect(output()).toContain("will be removed in Codefend v4");
      expect(output()).toContain("Changing parser.name alone does not migrate source code");
      expect(output()).toContain(PARSER_MIGRATION_GUIDES.naming);
      expect(output()).toContain(PARSER_MIGRATION_GUIDES.ai);
      expect(output()).not.toContain("'N/A'");
      expect(output()).not.toContain("only a name update");
    },
  );

  it.each([undefined, {}, { name: "" }, null])("warns for the effective default when parser is %j", (parser) => {
    vi.mocked(readFile).mockReturnValue(JSON.stringify({ ...options, parser, debug: { ignoredWarnings: [] } }));
    expect(checkCommand()).not.toBeNull();
    expect(process.exitCode).toBe(originalExitCode);
    expect(output()).toContain("Parser 'default'");
    expect(output().split(warningCode)).toHaveLength(2);
  });

  it.each([
    { name: "startWithMAndUnderscore" },
    { name: "custom", regexList: [{ name: "owned", value: "m_[A-Za-z]+" }] },
    { name: "unsupported-preset" },
  ])("does not label %j as a deprecated preset", (parser) => {
    vi.mocked(readFile).mockReturnValue(JSON.stringify({ ...options, parser, debug: { ignoredWarnings: [] } }));
    checkCommand();
    expect(output()).not.toContain(warningCode);
    expect(output()).not.toContain(PARSER_MIGRATION_GUIDES.naming);
    expect(output()).not.toContain(PARSER_MIGRATION_GUIDES.ai);
  });

  it.each(["all", [warningCode]])("honors warning suppression %j while retaining errors", (ignoredWarnings) => {
    vi.mocked(readFile).mockReturnValue(JSON.stringify({ ...options, debug: { ignoredWarnings } }));
    vi.mocked(validateGenerationPaths).mockReturnValue([CODEFEND_CHECK_ERROR.generationUnsafeOutput]);
    expect(checkCommand()).toBeNull();
    expect(process.exitCode).toBe(1);
    expect(output()).toContain(CODEFEND_CHECK_ERROR.generationUnsafeOutput.code);
    expect(output()).not.toContain(warningCode);
    expect(output()).not.toContain(PARSER_MIGRATION_GUIDES.ai);
  });

  it("does not suppress parser warnings when an unrelated code is ignored", () => {
    vi.mocked(readFile).mockReturnValue(
      JSON.stringify({ ...options, debug: { ignoredWarnings: [CODEFEND_CHECK_WARNING.version.code] } }),
    );
    checkCommand();
    expect(output()).toContain(warningCode);
  });
});
