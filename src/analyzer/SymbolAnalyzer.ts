import { Node, SourceFile } from 'ts-morph';
import { FileRef, SymbolUsage, TestRef } from './types';
import { toDisplayPath, isTestFile } from '../utils/pathAliases';

export interface SymbolReferenceResult {
  symbolName: string;
  directDependents: FileRef[];
  tests: TestRef[];
  totalReferenceCount: number;
  /** True when ts-morph could not resolve references at all (e.g. ambient/declaration-only symbol). */
  unresolved: boolean;
}

/**
 * Symbol-level "who uses this function/class/variable" via the TypeScript language service's
 * find-all-references, wrapped by ts-morph. This is a real semantic search (respects renames,
 * re-exports, and type positions) -- not a text grep.
 */
export class SymbolAnalyzer {
  constructor(private workspaceRoot: string) {}

  /** Resolves the identifier node at a 0-based (line, column) position, matching a VS Code Position. */
  findIdentifierAt(sourceFile: SourceFile, line: number, column: number): Node | undefined {
    const pos = sourceFile.compilerNode.getPositionOfLineAndCharacter(line, column);
    let node: Node | undefined = sourceFile.getDescendantAtPos(pos);
    while (node && !Node.isIdentifier(node)) {
      node = node.getParent();
    }
    return node;
  }

  analyzeSymbol(identifier: Node): SymbolReferenceResult | undefined {
    if (!Node.isIdentifier(identifier)) return undefined;
    const symbolName = identifier.getText();
    const declaringFilePath = identifier.getSourceFile().getFilePath();

    let referencedSymbols;
    try {
      referencedSymbols = identifier.findReferences();
    } catch {
      return { symbolName, directDependents: [], tests: [], totalReferenceCount: 0, unresolved: true };
    }

    const usagesByFile = new Map<string, SymbolUsage[]>();
    let total = 0;
    for (const ref of referencedSymbols) {
      for (const entry of ref.getReferences()) {
        if (entry.isDefinition()) continue;
        total++;
        const sf = entry.getSourceFile();
        const node = entry.getNode();
        const list = usagesByFile.get(sf.getFilePath()) ?? [];
        list.push({ name: symbolName, line: node.getStartLineNumber(), column: 0, kind: 'reference' });
        usagesByFile.set(sf.getFilePath(), list);
      }
    }

    const directDependents: FileRef[] = [];
    const tests: TestRef[] = [];
    for (const [filePath, usages] of usagesByFile) {
      const displayPath = toDisplayPath(filePath, this.workspaceRoot);
      if (isTestFile(filePath)) {
        tests.push({ filePath, displayPath, testCaseCount: usages.length });
      } else if (filePath !== declaringFilePath) {
        directDependents.push({ filePath, displayPath, usages });
      }
      // Same-file, non-test usages still count toward `total` (self-recursion, internal calls)
      // but aren't listed as an external dependent.
    }

    return { symbolName, directDependents, tests, totalReferenceCount: total, unresolved: false };
  }
}
