import * as path from 'path';
import {
  JavaScriptTypeScriptAdapter,
  isSupportedJsTsFile,
} from '../languages/javascript-typescript/JavaScriptTypeScriptAdapter';
import { PythonAdapter, isSupportedPythonFile } from '../languages/python/PythonAdapter';
import { LanguageAdapter } from '../languages/LanguageAdapter';
import { ImpactResult, ProjectSummaryEntry } from './types';
import { riskRank } from './RiskEngine';

export interface AdapterConstructionOptions {
  workspaceRoot: string;
  excludeGlobs: string[];
  criticalDependentThreshold: number;
}

export interface ProjectAnalyzerOptions {
  excludeGlobs?: string[];
  criticalDependentThreshold?: number;
}

interface AdapterDefinition {
  id: string;
  matches(filePath: string): boolean;
  create(options: AdapterConstructionOptions): LanguageAdapter;
}

/**
 * One entry per language family. Adding a language (see docs/languages.md) means implementing
 * LanguageAdapter and adding one entry here -- no other change to ProjectAnalyzer or any caller
 * is required.
 */
const ADAPTER_DEFINITIONS: AdapterDefinition[] = [
  {
    id: 'javascript-typescript',
    matches: isSupportedJsTsFile,
    create: (options) => new JavaScriptTypeScriptAdapter(options),
  },
  {
    id: 'python',
    matches: isSupportedPythonFile,
    create: (options) => new PythonAdapter(options),
  },
];

/**
 * Host-agnostic orchestrator: resolves the right LanguageAdapter for a given file path (trying
 * each registered adapter's `matches()` in turn) and workspace root (one adapter instance per
 * `workspaceRoot + adapter id`, kept warm across calls). Takes plain strings/numbers rather than
 * any editor-specific types (no `vscode.Uri`/`vscode.Position`/`vscode.workspace.getConfiguration`)
 * so this package has zero dependency on VS Code, or any other host -- callers (like the VS Code
 * extension) adapt their own types into this API at the boundary.
 */
export class ProjectAnalyzer {
  private analyzers = new Map<string, LanguageAdapter>();

  constructor(private options: ProjectAnalyzerOptions = {}) {}

  private findDefinition(filePath: string): AdapterDefinition | undefined {
    return ADAPTER_DEFINITIONS.find((def) => def.matches(filePath));
  }

  private getAnalyzerFor(workspaceRoot: string, definition: AdapterDefinition): LanguageAdapter {
    const key = `${workspaceRoot}::${definition.id}`;
    let analyzer = this.analyzers.get(key);
    if (!analyzer) {
      analyzer = definition.create({
        workspaceRoot,
        excludeGlobs: this.options.excludeGlobs ?? [],
        criticalDependentThreshold: this.options.criticalDependentThreshold ?? 10,
      });
      this.analyzers.set(key, analyzer);
    }
    return analyzer;
  }

  supports(filePath: string): boolean {
    return this.findDefinition(filePath) !== undefined;
  }

  async analyzeFile(filePath: string, workspaceRoot: string): Promise<ImpactResult> {
    const definition = this.findDefinition(filePath);
    if (!definition) {
      throw new Error(`No language adapter supports this file type: ${path.basename(filePath)}`);
    }
    return this.getAnalyzerFor(workspaceRoot, definition).analyzeFile(filePath);
  }

  async analyzeSymbol(
    filePath: string,
    workspaceRoot: string,
    line: number,
    column: number
  ): Promise<ImpactResult | undefined> {
    const definition = this.findDefinition(filePath);
    if (!definition) return undefined;
    return this.getAnalyzerFor(workspaceRoot, definition).analyzeSymbol(filePath, line, column);
  }

  /** Scans across every registered adapter for the folder (e.g. both JS/TS and Python files),
   *  merged into one risk-sorted list. */
  async analyzeProject(workspaceRoot: string): Promise<ProjectSummaryEntry[]> {
    const entries: ProjectSummaryEntry[] = [];
    for (const definition of ADAPTER_DEFINITIONS) {
      const analyzer = this.getAnalyzerFor(workspaceRoot, definition);
      entries.push(...(await analyzer.analyzeProjectSummary()));
    }
    entries.sort(
      (a, b) => riskRank(b.risk.level) - riskRank(a.risk.level) || b.directDependentCount - a.directDependentCount
    );
    return entries;
  }

  dispose(): void {
    for (const analyzer of this.analyzers.values()) analyzer.dispose?.();
    this.analyzers.clear();
  }
}
