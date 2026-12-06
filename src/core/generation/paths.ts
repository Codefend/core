import fs from "fs";
import path from "path";

export function isSameOrAncestor(parent: string, child: string): boolean {
  const relative = path.relative(parent, child);
  return relative === "" || (relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}

export function isFilesystemRoot(directory: string): boolean {
  return path.dirname(directory) === directory;
}

export function getPathDependencies(directory: string): string[] {
  const dependencies = new Set<string>();
  let current = path.resolve(directory);

  for (;;) {
    dependencies.add(current);
    dependencies.add(fs.realpathSync.native(current));
    const parent = path.dirname(current);
    if (parent === current) return [...dependencies];

    // Protect link entries too: removing one can make the original input path unusable.
    dependencies.add(path.join(fs.realpathSync.native(parent), path.basename(current)));
    current = parent;
  }
}

export function resolveDestinationPath(directory: string): string {
  let current = path.resolve(directory);
  const missing: string[] = [];

  for (;;) {
    try {
      fs.lstatSync(current);
    } catch (error) {
      const parent = path.dirname(current);
      if (!(error instanceof Error) || !("code" in error) || error.code !== "ENOENT" || parent === current) {
        throw error;
      }
      missing.unshift(path.basename(current));
      current = parent;
      continue;
    }

    // Keep this outside the missing-path catch so dangling links fail validation.
    if (!fs.statSync(current).isDirectory()) throw new Error("The output or an existing parent is not a directory.");
    return path.resolve(fs.realpathSync.native(current), ...missing);
  }
}
