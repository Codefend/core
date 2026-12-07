import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { obfuscateCommand } from "../../cli/commands/obfuscate.js";
import { getAllFileNamesInDir, readFileContent } from "../../core/generation/read.js";
import { writeFile } from "../../core/generation/write.js";
import { validateGenerationPaths } from "../../core/generation/path-validation.js";
import { copyFolder } from "../../core/generation/copy.js";
import { removeFolder } from "../../core/generation/remove.js";
import {
  CODEFEND_CHECK_ERROR,
  getFileReadErrorMessage,
  getUnsupportedFileContentErrorMessage,
} from "../../core/utils/constants.js";
import { IOptions } from "../../models/options.js";

vi.mock("../../core/generation/copy.js", () => ({ copyFolder: vi.fn() }));
vi.mock("../../core/generation/remove.js", () => ({ removeFolder: vi.fn() }));
vi.mock("../../core/generation/read.js", () => ({ getAllFileNamesInDir: vi.fn(), readFileContent: vi.fn() }));
vi.mock("../../core/generation/write.js", () => ({ writeFile: vi.fn() }));
vi.mock("../../core/generation/path-validation.js", () => ({ validateGenerationPaths: vi.fn() }));

describe("Obfuscate command", () => {
  const originalExitCode = process.exitCode;
  const firstFile = "output/first.txt";
  const secondFile = "output/second.txt";
  const options: IOptions = {
    generation: { inputDir: "input", outputDir: "output" },
    debug: { stats: false },
  };

  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(validateGenerationPaths).mockReturnValue([]);
    vi.mocked(getAllFileNamesInDir).mockReturnValue([firstFile, secondFile]);
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    process.exitCode = originalExitCode;
    vi.restoreAllMocks();
  });

  it("rejects unsafe paths before removing or copying any files", () => {
    vi.mocked(validateGenerationPaths).mockReturnValue([CODEFEND_CHECK_ERROR.generationUnsafeOutput]);

    obfuscateCommand(options);

    expect(process.exitCode).toBe(1);
    expect(removeFolder).not.toHaveBeenCalled();
    expect(copyFolder).not.toHaveBeenCalled();
    expect(writeFile).not.toHaveBeenCalled();
    expect(getAllFileNamesInDir).not.toHaveBeenCalled();
  });

  it("stops without writing when a file cannot be read", () => {
    vi.mocked(readFileContent).mockReturnValue(null);

    expect(() => obfuscateCommand(options)).toThrow(getFileReadErrorMessage(firstFile));

    expect(readFileContent).toHaveBeenCalledTimes(1);
    expect(writeFile).not.toHaveBeenCalled();
    expect(console.warn).not.toHaveBeenCalledWith("Obfuscation completed.");
  });

  it("accepts an empty file as a successful read", () => {
    vi.mocked(getAllFileNamesInDir).mockReturnValue([firstFile]);
    vi.mocked(readFileContent).mockReturnValue({ kind: "text", text: "" });

    obfuscateCommand(options);

    expect(writeFile).toHaveBeenCalledWith(firstFile, "");
  });

  it("leaves copied binary bytes unwritten and continues transforming source", () => {
    vi.mocked(readFileContent)
      .mockReturnValueOnce({ kind: "binary" })
      .mockReturnValueOnce({ kind: "text", text: "const l_total = 5;" });

    obfuscateCommand(options);

    expect(writeFile).toHaveBeenCalledTimes(1);
    expect(writeFile).toHaveBeenCalledWith(secondFile, "const Ox0 = 5;");
    expect(console.warn).toHaveBeenCalledWith("Copied 1 binary file(s) unchanged.");
    expect(console.warn).toHaveBeenCalledWith("Obfuscated 1 file(s)\n");
  });

  it("stops on unsupported content before writing it or processing later files", () => {
    const reason = "UTF-16 text is not supported";
    vi.mocked(readFileContent).mockReturnValue({ kind: "unsupported", reason });

    expect(() => obfuscateCommand(options)).toThrow(getUnsupportedFileContentErrorMessage(firstFile, reason));

    expect(readFileContent).toHaveBeenCalledTimes(1);
    expect(writeFile).not.toHaveBeenCalled();
    expect(console.warn).not.toHaveBeenCalledWith("Obfuscation completed.");
    expect(console.warn).not.toHaveBeenCalledWith("Obfuscated 2 file(s)\n");
  });
});
