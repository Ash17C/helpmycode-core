import { SourceFile } from 'ts-morph';
import { DependencyGraph } from './DependencyGraph';
import { GraphNode } from './types';

/**
 * Builds File nodes and `imports` edges from ts-morph's resolved module graph. Barrel re-exports
 * (`export * from './x'`) and path aliases are both resolved for free by
 * `getModuleSpecifierSourceFile()`, since ts-morph delegates to the TypeScript language service
 * using the project's tsconfig.
 */
export class ImportAnalyzer {
  constructor(private graph: DependencyGraph) {}

  registerFile(sourceFile: SourceFile): GraphNode {
    const filePath = sourceFile.getFilePath();
    let node = this.graph.getNode(filePath);
    if (!node) {
      node = { id: filePath, kind: 'File', label: sourceFile.getBaseName(), filePath };
      this.graph.addNode(node);
    }
    return node;
  }

  /** Adds edges from `sourceFile` to every project file it imports or re-exports from. */
  linkImports(sourceFile: SourceFile): void {
    const fromId = sourceFile.getFilePath();
    this.registerFile(sourceFile);

    for (const imp of sourceFile.getImportDeclarations()) {
      const target = imp.getModuleSpecifierSourceFile();
      if (!target || target.getFilePath() === fromId) continue;
      this.registerFile(target);
      this.graph.addEdge({ from: fromId, to: target.getFilePath(), kind: 'imports' });
    }

    for (const exp of sourceFile.getExportDeclarations()) {
      const target = exp.getModuleSpecifierSourceFile();
      if (!target || target.getFilePath() === fromId) continue;
      this.registerFile(target);
      this.graph.addEdge({ from: fromId, to: target.getFilePath(), kind: 'imports' });
    }
  }

  getExportedNames(sourceFile: SourceFile): string[] {
    return [...sourceFile.getExportedDeclarations().keys()];
  }

  isPubliclyExported(sourceFile: SourceFile, symbolName: string): boolean {
    return sourceFile.getExportedDeclarations().has(symbolName);
  }
}
