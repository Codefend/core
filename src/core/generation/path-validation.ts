import fs from "fs";
import path from "path";

import { ICheckResult } from "../../models/ICheck.js";
import { CODEFEND_CHECK_ERROR } from "../utils/constants.js";
import { getPathDependencies, isFilesystemRoot, isSameOrAncestor, resolveDestinationPath } from "./paths.js";

type GenerationPaths = { inputDir?: unknown; outputDir?: unknown };

function isPathString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && !value.includes("\0");
}

function withDetail(error: ICheckResult, detail: string): ICheckResult {
  return { code: error.code, message: `${error.message} ${detail}` };
}

export function validateGenerationPaths(generation: unknown): ICheckResult[] {
  const options: GenerationPaths = typeof generation === "object" && generation !== null ? generation : {};
  const input = options.inputDir;
  const output = options.outputDir;
  const errors: ICheckResult[] = [];

  if (!isPathString(input) || !isPathString(output)) {
    if (!isPathString(input)) {
      errors.push(
        withDetail(CODEFEND_CHECK_ERROR.generationInvalidInput, "Provide a non-empty path string without null bytes."),
      );
    }
    if (!isPathString(output)) {
      errors.push(
        withDetail(CODEFEND_CHECK_ERROR.generationInvalidOutput, "Provide a non-empty path string without null bytes."),
      );
    }
    return errors;
  }

  let protectedPaths: string[];
  try {
    const source = path.resolve(input);
    if (!fs.statSync(source).isDirectory()) throw new Error("The input is not a directory.");
    fs.readdirSync(source);
    protectedPaths = [...getPathDependencies(source), ...getPathDependencies(process.cwd())];
  } catch {
    return [
      withDetail(
        CODEFEND_CHECK_ERROR.generationInvalidInput,
        `${JSON.stringify(input)} must be an existing, readable directory with resolvable parent paths.`,
      ),
    ];
  }

  let destination: string;
  let canonicalDestination: string;
  try {
    destination = path.resolve(output);
    canonicalDestination = resolveDestinationPath(destination);
  } catch {
    return [
      withDetail(
        CODEFEND_CHECK_ERROR.generationInvalidOutput,
        `${JSON.stringify(output)} must resolve through existing directories, without dangling links or inaccessible paths.`,
      ),
    ];
  }

  if (isFilesystemRoot(destination) || isFilesystemRoot(canonicalDestination)) {
    return [
      withDetail(
        CODEFEND_CHECK_ERROR.generationUnsafeOutput,
        "The output must not be a filesystem root or an alias of one.",
      ),
    ];
  }

  if (
    protectedPaths.some(
      (protectedPath) =>
        isSameOrAncestor(destination, protectedPath) || isSameOrAncestor(canonicalDestination, protectedPath),
    )
  ) {
    return [
      withDetail(
        CODEFEND_CHECK_ERROR.generationUnsafeOutput,
        "The output must not equal or contain the input, the working directory, or a path needed to reach either directory. Choose a separate generated directory.",
      ),
    ];
  }

  return [];
}
