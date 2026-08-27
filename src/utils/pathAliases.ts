import * as path from 'path';
import * as fs from 'fs';

/**
 * Path/project helpers. Note: tsconfig `paths`/`baseUrl` alias resolution itself is handled by
 * ts-morph's underlying TypeScript language service when the Project is constructed with
 * `tsConfigFilePath` -- `ImportDeclaration.getModuleSpecifierSourceFile()` already returns the
 * alias-resolved target. This module only needs to locate the right tsconfig and format paths.
 */

/** Walks up from `startDir` looking for the nearest tsconfig.json. Returns undefined if none found. */
export function findNearestTsConfig(startDir: string): string | undefined {
  let dir = startDir;
  for (let i = 0; i < 20; i++) {
    const candidate = path.join(dir, 'tsconfig.json');
    if (fs.existsSync(candidate)) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return undefined;
}

export function toDisplayPath(absolutePath: string, workspaceRoot: string): string {
  const rel = path.relative(workspaceRoot, absolutePath);
  return rel.split(path.sep).join('/');
}

export function isTestFile(filePath: string): boolean {
  return /\.(test|spec)\.[jt]sx?$/.test(filePath) || /(^|\/)__tests__\//.test(filePath.split(path.sep).join('/'));
}

/** Heuristic entry-point detection: package.json main/bin/module fields, or a root index file. */
export function isLikelyEntryPoint(filePath: string, workspaceRoot: string): boolean {
  const display = toDisplayPath(filePath, workspaceRoot);
  const pkgPath = path.join(workspaceRoot, 'package.json');
  if (fs.existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
      const candidates = [pkg.main, pkg.module, pkg.types, ...(pkg.bin ? Object.values(pkg.bin) : [])]
        .filter((v): v is string => typeof v === 'string')
        .map((v) => path.normalize(v).replace(/\\/g, '/'));
      const normalizedDisplay = display.replace(/\\/g, '/');
      for (const c of candidates) {
        const withoutExt = c.replace(/\.(js|ts|jsx|tsx)$/, '');
        if (normalizedDisplay.startsWith(withoutExt)) return true;
      }
    } catch {
      // malformed package.json -- ignore, fall through to filename heuristic
    }
  }
  const base = path.basename(filePath).toLowerCase();
  return base === 'index.ts' && path.dirname(filePath) === workspaceRoot;
}
