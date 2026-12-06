import fs from "fs";
import path from "path";

import { IInternalParserOptions, IInternalTransformationOptions } from "../../models/internal.js";
import { obfuscate } from "../process/obfuscate.js";
import { IRuntimeOptions } from "../process/runtime.js";
import { isSameOrAncestor } from "./paths.js";

export function copyFolder(
  from: string,
  to: string,
  ignoredFilesInGeneration: string[],
  transformationOptions: IInternalTransformationOptions,
  parserOptions: IInternalParserOptions,
  runtimeOptions: IRuntimeOptions,
): void {
  if (!fs.existsSync(to)) fs.mkdirSync(to);
  const outputRoot = fs.realpathSync.native(to);

  function copyDirectoryContents(sourceDirectory: string, destinationDirectory: string): void {
    fs.readdirSync(sourceDirectory).forEach((element) => {
      if (ignoredFilesInGeneration.includes(element)) return;
      const source = path.join(sourceDirectory, element);
      // Keep one output identity for the whole traversal, including directory aliases.
      if (isSameOrAncestor(outputRoot, fs.realpathSync.native(source))) return;

      const isFile = fs.lstatSync(source).isFile();
      const destination = path.join(
        obfuscate(destinationDirectory, transformationOptions, parserOptions, runtimeOptions),
        obfuscate(element, transformationOptions, parserOptions, runtimeOptions),
      );
      if (isFile) {
        fs.copyFileSync(source, destination);
      } else {
        if (!fs.existsSync(destination)) fs.mkdirSync(destination);
        copyDirectoryContents(source, destination);
      }
    });
  }

  copyDirectoryContents(from, to);
}
