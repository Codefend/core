import { getObfuscatedWordsCount, stats } from "../../core/debug/stats.js";
import { copyFolder } from "../../core/generation/copy.js";
import { getAllFileNamesInDir, readFileContent } from "../../core/generation/read.js";
import { removeFolder } from "../../core/generation/remove.js";
import { writeFile } from "../../core/generation/write.js";
import { validateGenerationPaths } from "../../core/generation/path-validation.js";
import {
  buildDebugOptions,
  buildGenerationOptions,
  buildParserOptions,
  buildTransformationOptions,
} from "../../core/options/options.js";
import { obfuscate } from "../../core/process/obfuscate.js";
import { buildRuntimeOptions } from "../../core/process/runtime.js";
import { getFileReadErrorMessage, getUnsupportedFileContentWarningMessage } from "../../core/utils/constants.js";
import { IOptions } from "../../models/options.js";
import { printCheckResults } from "../output/checkResults.js";

export function obfuscateCommand(options: IOptions | null): void {
  if (!options) {
    process.exitCode = 1;
    console.warn("Obfuscation process canceled due to unresolved errors.");
    return;
  }

  const generationErrors = validateGenerationPaths(options.generation);
  if (generationErrors.length > 0) {
    printCheckResults({ errors: generationErrors, warnings: [] }, options);
    process.exitCode = 1;
    return;
  }

  const generationOptions = buildGenerationOptions(options);
  const transformationOptions = buildTransformationOptions(options.transformation);
  const parserOptionsResponse = buildParserOptions(options.parser);
  if (parserOptionsResponse.error) {
    process.exitCode = 1;
    console.warn(parserOptionsResponse.error.errorDescription);
    return;
  }
  const parserOptions = parserOptionsResponse.data;
  const debugOptions = buildDebugOptions(options.debug);
  const runtimeOptions = buildRuntimeOptions();

  removeFolder(generationOptions.outputDir);
  copyFolder(
    generationOptions.inputDir,
    generationOptions.outputDir,
    generationOptions.ignore,
    transformationOptions,
    parserOptions!,
    runtimeOptions,
  );

  const fileNames = getAllFileNamesInDir(generationOptions.outputDir);
  let textFiles = 0;
  let binaryFiles = 0;
  let unsupportedFiles = 0;

  fileNames.forEach((fileName) => {
    const content = readFileContent(fileName);
    if (content === null) {
      throw new Error(getFileReadErrorMessage(fileName));
    }
    if (content.kind === "unsupported") {
      console.warn(getUnsupportedFileContentWarningMessage(fileName, content.reason));
      unsupportedFiles++;
      return;
    }
    if (content.kind === "binary") {
      binaryFiles++;
      return;
    }
    writeFile(fileName, obfuscate(content.text, transformationOptions, parserOptions!, runtimeOptions));
    textFiles++;
  });
  console.warn(`Obfuscated ${textFiles} file(s)\n`);
  if (binaryFiles > 0) console.warn(`Copied ${binaryFiles} binary file(s) unchanged.`);
  if (unsupportedFiles > 0)
    console.warn(`Copied ${unsupportedFiles} unsupported file(s) unchanged without obfuscation.`);
  stats({ stats: debugOptions.stats }, runtimeOptions);
  console.warn(`Obfuscated ${getObfuscatedWordsCount(runtimeOptions)} word(s)`);
  console.warn(`Obfuscation completed.`);
}
