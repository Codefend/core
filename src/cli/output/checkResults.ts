import Table from "cli-table3";

import {
  CHECK_MAX_TABLE_COLUMN_WIDTH,
  CODEFEND_CHECK_WARNING,
  OPTIONS_FILE_NAME,
  PARSER_MIGRATION_GUIDES,
} from "../../core/utils/constants.js";
import { ICheckResults } from "../../models/ICheck.js";
import { IOptions } from "../../models/options.js";

const RED = "\x1b[31m";
const ORANGE = "\x1b[33m";
const WHITE = "\x1b[37m";
const RESET = "\x1b[0m";

function wrapText(text: string, width: number): string {
  const lines = [];
  const words = text.split(" ");
  let line = words.shift() || "";

  for (const word of words) {
    if (line.length + word.length + 1 <= width) {
      line += " " + word;
    } else {
      lines.push(line);
      line = word;
    }
  }
  lines.push(line);
  return lines.join("\n");
}

export function printCheckResults(checkResults: ICheckResults, options: IOptions | null): void {
  const hasIgnoredAllWarnings = options?.debug?.ignoredWarnings == "all";
  const visibleResults = hasIgnoredAllWarnings
    ? checkResults.errors
    : [...checkResults.errors, ...checkResults.warnings];
  const codeColumnWidth = visibleResults.reduce((width, result) => Math.max(width, result.code.length + 2), 20);
  const errorRows = checkResults.errors.map((error) => [
    `${RED}${error.code}${RESET}`,
    wrapText(`${WHITE}${error.message}${RESET}`, CHECK_MAX_TABLE_COLUMN_WIDTH),
  ]);
  const warningRows = !hasIgnoredAllWarnings
    ? checkResults.warnings.map((warning) => [
        `${ORANGE}${warning.code}${RESET}`,
        wrapText(`${WHITE}${warning.message}${RESET}`, CHECK_MAX_TABLE_COLUMN_WIDTH),
      ])
    : [];

  const errorTable = new Table({
    head: ["Error Code", "Error Message"],
    colWidths: [codeColumnWidth, CHECK_MAX_TABLE_COLUMN_WIDTH],
    style: { "padding-left": 1, "padding-right": 1 },
  });
  const warningTable = new Table({
    head: [`${ORANGE}Warning Code${RESET}`, `${ORANGE}Warning Message${RESET}`],
    colWidths: [codeColumnWidth, CHECK_MAX_TABLE_COLUMN_WIDTH],
    style: { "padding-left": 1, "padding-right": 1 },
  });
  errorRows.forEach((row) => errorTable.push(row));
  warningRows.forEach((row) => warningTable.push(row));

  console.warn(
    `Check completed. ${checkResults.errors.length} error(s)  ${hasIgnoredAllWarnings ? 0 : checkResults.warnings.length} warning(s) `,
  );
  if (checkResults.errors.length > 0) console.warn(errorTable.toString());
  if (!hasIgnoredAllWarnings && checkResults.warnings.length > 0) {
    console.warn(warningTable.toString());
    if (checkResults.warnings.some((warning) => warning.code === CODEFEND_CHECK_WARNING.deprecatedDefaultParser.code)) {
      // Keep URLs outside the fixed-width table so they remain complete and copyable.
      console.warn(
        `Naming guide: ${PARSER_MIGRATION_GUIDES.naming}\nAI migration prompt: ${PARSER_MIGRATION_GUIDES.ai}`,
      );
    }
    console.warn(
      `To hide a warning, add its code from the 'Warning Code' column to debug.ignoredWarnings, or set debug.ignoredWarnings to 'all' in ${OPTIONS_FILE_NAME}.\nFor more information, visit: https://codefend.github.io/docs/references/configuration#debug.`,
    );
  }
}
