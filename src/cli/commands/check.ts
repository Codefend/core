import { readFile, tryParse } from "../../core/generation/read.js";
import { validateGenerationPaths } from "../../core/generation/path-validation.js";
import {
  CODEFEND_CHECK_ERROR,
  CODEFEND_CHECK_WARNING,
  DEFAULT_PARSER_NAME,
  DEFAULT_PREFIX,
  OPTIONS_FILE_NAME,
  OPTIONS_FILE_PATH,
  PARSER_NAMES,
  RC_VERSION,
  VALID_VAR_REGEX,
} from "../../core/utils/constants.js";
import { ICheckResults } from "../../models/ICheck.js";
import { IOptions } from "../../models/options.js";
import { printCheckResults } from "../output/checkResults.js";

export function checkCommand(): IOptions | null {
  const checkResults = initializeCheckResults();
  const file = loadOptionsFile();

  if (!file) {
    onFileNotFoundError(checkResults);
    process.exitCode = 1;
    return null;
  }

  const options = parseOptions(file);
  if (!options) {
    onInvalidJsonError(checkResults);
    process.exitCode = 1;
    return null;
  }

  checkResults.errors.push(...validateGenerationPaths(options.generation));
  validateMetaVersion(checkResults, options);
  validateDeprecatedParser(checkResults, options);
  validateGenerationPackageLock(checkResults, options);
  validateTransformationPrefix(checkResults, options);
  validateTransformationPool(checkResults, options);

  const success = !checkResults.errors.length;
  printCheckResults(checkResults, options);
  if (!success) process.exitCode = 1;

  return success ? options : null;
}

function initializeCheckResults(): ICheckResults {
  return {
    errors: [],
    warnings: [],
  };
}

function loadOptionsFile(): string | null {
  return readFile(OPTIONS_FILE_PATH);
}

function parseOptions(file: string): IOptions | null {
  return tryParse<IOptions>(file);
}

function onFileNotFoundError(checkResults: ICheckResults): void {
  checkResults.errors.push(CODEFEND_CHECK_ERROR.configurationFileNotFound);
  printCheckResults(checkResults, null);
}

function onInvalidJsonError(checkResults: ICheckResults): void {
  checkResults.errors.push(CODEFEND_CHECK_ERROR.configurationFileInvalidJSON);
  printCheckResults(checkResults, null);
}

function validateMetaVersion(checkResults: ICheckResults, options: IOptions): void {
  if (options.debug?.ignoredWarnings?.includes(CODEFEND_CHECK_WARNING.version.code)) {
    return;
  }
  if (options.__meta?.rc?.version && options.__meta.rc.version !== RC_VERSION) {
    checkResults.warnings.push(CODEFEND_CHECK_WARNING.version);
  }
}

function validateGenerationPackageLock(checkResults: ICheckResults, options: IOptions): void {
  if (options.generation?.ignore == null) {
    return;
  }
  if (options.debug?.ignoredWarnings?.includes(CODEFEND_CHECK_WARNING.ignoreMissingPackageLock.code)) {
    return;
  }
  if (!options.generation?.ignore?.includes("package-lock.json")) {
    checkResults.warnings.push(CODEFEND_CHECK_WARNING.ignoreMissingPackageLock);
  }
}

function validateDeprecatedParser(checkResults: ICheckResults, options: IOptions): void {
  const ignoredWarnings = options.debug?.ignoredWarnings;
  const warning = CODEFEND_CHECK_WARNING.deprecatedDefaultParser;
  if (ignoredWarnings === "all" || ignoredWarnings?.includes(warning.code)) {
    return;
  }
  const parserName = options.parser?.name || DEFAULT_PARSER_NAME;
  const legacyParsers: readonly string[] = [
    PARSER_NAMES.default,
    PARSER_NAMES.codeOnly,
    PARSER_NAMES.fileOnly,
    PARSER_NAMES.Parser_A,
  ];
  if (legacyParsers.includes(parserName)) {
    checkResults.warnings.push({ ...warning, message: `Parser '${parserName}' ${warning.message}` });
  }
}

function validateTransformationPrefix(checkResults: ICheckResults, options: IOptions): void {
  if (!VALID_VAR_REGEX.test(options.transformation?.prefix ?? DEFAULT_PREFIX)) {
    checkResults.errors.push(CODEFEND_CHECK_ERROR.transformationInvalidPrefix);
  }
}

function validateTransformationPool(checkResults: ICheckResults, options: IOptions): void {
  if (!options.transformation?.pool) {
    return;
  }

  const poolArray =
    typeof options.transformation.pool === "string"
      ? options.transformation.pool.split(" ")
      : options.transformation.pool;
  const poolSet = new Set<string>(poolArray);
  poolSet.forEach((word) => {
    if (!VALID_VAR_REGEX.test(word)) {
      checkResults.errors.push({
        code: CODEFEND_CHECK_ERROR.transformationInvalidPool.code,
        message: `Invalid 'pool' in ${OPTIONS_FILE_NAME}. word:"${word}"`,
      });
    }
  });
}
