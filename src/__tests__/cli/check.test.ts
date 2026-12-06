import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { checkCommand } from "../../cli/commands/check.js";
import { readFile } from "../../core/generation/read.js";
import { validateGenerationPaths } from "../../core/generation/path-validation.js";
import { CODEFEND_CHECK_ERROR } from "../../core/utils/constants.js";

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
});
