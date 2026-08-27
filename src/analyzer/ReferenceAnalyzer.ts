import { SourceFile } from 'ts-morph';
import { FileRef, SymbolUsage } from './types';
import { toDisplayPath } from '../utils/pathAliases';

/**
 * Given a file that directly imports the analysis target, works out *which* named/default/
 * namespace bindings it actually pulled in -- so the panel can show "imports { UserService }"
 * rather than just "imports this file".
 */
export class ReferenceAnalyzer {
  constructor(private workspaceRoot: string) {}

  buildFileRef(dependentSourceFile: SourceFile, targetFilePath: string): FileRef {
    const usages: SymbolUsage[] = [];

    for (const imp of dependentSourceFile.getImportDeclarations()) {
      const target = imp.getModuleSpecifierSourceFile();
      if (!target || target.getFilePath() !== targetFilePath) continue;

      const names: string[] = [];
      const defaultImport = imp.getDefaultImport();
      if (defaultImport) names.push(defaultImport.getText());
      const nsImport = imp.getNamespaceImport();
      if (nsImport) names.push(`* as ${nsImport.getText()}`);
      for (const named of imp.getNamedImports()) names.push(named.getName());

      const line = imp.getStartLineNumber();
      if (names.length === 0) {
        usages.push({ name: '(side-effect import)', line, column: 0, kind: 'side-effect' });
      } else {
        for (const name of names) usages.push({ name, line, column: 0, kind: 'import' });
      }
    }

    for (const exp of dependentSourceFile.getExportDeclarations()) {
      const target = exp.getModuleSpecifierSourceFile();
      if (!target || target.getFilePath() !== targetFilePath) continue;
      usages.push({ name: '(re-export)', line: exp.getStartLineNumber(), column: 0, kind: 're-export' });
    }

    return {
      filePath: dependentSourceFile.getFilePath(),
      displayPath: toDisplayPath(dependentSourceFile.getFilePath(), this.workspaceRoot),
      usages,
    };
  }
}
