import * as fs from 'fs';
import * as path from 'path';

/**
 * Text/regex-based Python parsing -- no embedded interpreter, no native bindings, zero new
 * dependencies. This is deliberately less precise than the ts-morph-backed JS/TS adapter (see
 * docs/languages.md for the disclosed limitations) but is honest about what it can and can't do:
 * it never claims semantic certainty a regex can't back up.
 */

export interface ParsedImport {
  line: number;
  kind: 'absolute' | 'relative';
  /** Dotted module path for absolute imports, e.g. "foo.bar" in `import foo.bar` / `from foo.bar import x`. */
  module?: string;
  /** Leading-dot count for relative imports: `from . import x` -> 1, `from .. import x` -> 2. */
  relativeLevel?: number;
  /** Dotted module after the dots, e.g. "foo" in `from .foo import bar`. Absent for `from . import x`. */
  relativeModule?: string;
  /** Names imported, e.g. `from x import a, b as c` -> ["a", "c"]. Empty for plain `import x`. */
  importedNames: string[];
}

export interface PythonDefinition {
  kind: 'function' | 'class';
  name: string;
  /** 1-based line number. */
  line: number;
  isPrivate: boolean;
}

const FROM_IMPORT_RE = /^\s*from\s+(\.*)([\w.]*)\s+import\s+(.+?)\s*$/;
const IMPORT_RE = /^\s*import\s+(.+?)\s*$/;
const DEF_RE = /^\s*(?:async\s+)?def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/;
const CLASS_RE = /^\s*class\s+([A-Za-z_][A-Za-z0-9_]*)\s*[:(]/;

/** Joins `from x import (\n  a,\n  b,\n)` style multi-line imports into one logical line so the
 *  single-line regexes above can match them. Best-effort -- deeply nested or commented multi-line
 *  imports may not join correctly, which only means those specific imports are missed (a false
 *  negative), never a wrong file being reported as a dependent. */
export function normalizeMultilineImports(source: string): string {
  const lines = source.split('\n');
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*from\s+[.\w]*\s+import\s+\(/.test(line) && !line.includes(')')) {
      let joined = line;
      while (!joined.includes(')') && i + 1 < lines.length) {
        i++;
        joined += ' ' + lines[i].trim();
      }
      out.push(joined);
    } else {
      out.push(line);
    }
  }
  return out.join('\n');
}

export function parseImports(source: string): ParsedImport[] {
  const normalized = normalizeMultilineImports(source);
  const results: ParsedImport[] = [];
  const lines = normalized.split('\n');

  lines.forEach((rawLine, idx) => {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) return;

    const fromMatch = FROM_IMPORT_RE.exec(line);
    if (fromMatch) {
      const dots = fromMatch[1];
      const modulePath = fromMatch[2];
      const importsPart = fromMatch[3].replace(/[()]/g, '');
      const importedNames = importsPart
        .split(',')
        .map((p) => p.trim().split(/\s+as\s+/)[0].trim())
        .filter((n) => n && n !== '*');

      if (dots.length > 0) {
        results.push({
          line: idx + 1,
          kind: 'relative',
          relativeLevel: dots.length,
          relativeModule: modulePath || undefined,
          importedNames,
        });
      } else if (modulePath) {
        results.push({ line: idx + 1, kind: 'absolute', module: modulePath, importedNames });
      }
      return;
    }

    const importMatch = IMPORT_RE.exec(line);
    if (importMatch) {
      const modules = importMatch[1].split(',').map((p) => p.trim());
      for (const m of modules) {
        const moduleName = m.split(/\s+as\s+/)[0].trim();
        if (moduleName) {
          results.push({ line: idx + 1, kind: 'absolute', module: moduleName, importedNames: [] });
        }
      }
    }
  });

  return results;
}

export function parseDefinitions(source: string): PythonDefinition[] {
  const defs: PythonDefinition[] = [];
  const lines = source.split('\n');

  lines.forEach((line, idx) => {
    const defMatch = DEF_RE.exec(line);
    if (defMatch) {
      defs.push({ kind: 'function', name: defMatch[1], line: idx + 1, isPrivate: defMatch[1].startsWith('_') });
      return;
    }
    const classMatch = CLASS_RE.exec(line);
    if (classMatch) {
      defs.push({ kind: 'class', name: classMatch[1], line: idx + 1, isPrivate: classMatch[1].startsWith('_') });
    }
  });

  return defs;
}

function tryResolveModule(base: string): string | undefined {
  if (fs.existsSync(base + '.py')) return base + '.py';
  const initPath = path.join(base, '__init__.py');
  if (fs.existsSync(initPath)) return initPath;
  return undefined;
}

export function resolveModuleInDir(dir: string, dottedName: string): string | undefined {
  return tryResolveModule(path.join(dir, ...dottedName.split('.')));
}

export function resolveAbsoluteModule(workspaceRoot: string, dottedName: string): string | undefined {
  return tryResolveModule(path.join(workspaceRoot, ...dottedName.split('.')));
}

/** Every file this import statement resolves to within the workspace. External packages
 *  (numpy, requests, ...) resolve to nothing and are silently skipped, same as the JS/TS
 *  adapter skips node_modules packages -- only in-project edges are tracked. */
export function resolveImportTargets(workspaceRoot: string, fromFilePath: string, imp: ParsedImport): string[] {
  const targets: string[] = [];

  if (imp.kind === 'absolute') {
    if (imp.module) {
      const resolved = resolveAbsoluteModule(workspaceRoot, imp.module);
      if (resolved) targets.push(resolved);
    }
    return targets;
  }

  let dir = path.dirname(fromFilePath);
  for (let i = 1; i < (imp.relativeLevel ?? 1); i++) dir = path.dirname(dir);

  if (imp.relativeModule) {
    const resolved = resolveModuleInDir(dir, imp.relativeModule);
    if (resolved) targets.push(resolved);
    return targets;
  }

  // `from . import a, b` / `from .. import a` -- each imported name may itself be a submodule.
  for (const name of imp.importedNames) {
    const resolved = resolveModuleInDir(dir, name);
    if (resolved) targets.push(resolved);
  }
  return targets;
}
