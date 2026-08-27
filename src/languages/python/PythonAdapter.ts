import * as fs from 'fs';
import * as path from 'path';
import { LanguageAdapter, LanguageCapabilities } from '../LanguageAdapter';
import { DependencyGraph } from '../../analyzer/DependencyGraph';
import { computeRisk, riskRank } from '../../analyzer/RiskEngine';
import { AnalysisCache } from '../../cache/AnalysisCache';
import { FileRef, ImpactResult, ImpactSignals, ProjectSummaryEntry, SymbolUsage, TestRef, UncertaintyFlag } from '../../analyzer/types';
import { isTestFile, toDisplayPath } from '../../utils/pathAliases';
import { parseDefinitions, parseImports, resolveImportTargets } from './pythonParsing';
import { scanPythonUncertainty } from './pythonUncertainty';

const SUPPORTED_EXTENSIONS = new Set(['.py']);
const SKIP_DIR_NAMES = new Set(['__pycache__', '.git', 'node_modules', 'venv', '.venv', 'env', '.mypy_cache', '.pytest_cache']);

export function isSupportedPythonFile(filePath: string): boolean {
  return SUPPORTED_EXTENSIONS.has(path.extname(filePath).toLowerCase());
}

/**
 * Honest capability declaration -- see docs/languages.md for what each `false` means in
 * practice. This adapter is text/regex-based (no embedded Python interpreter), so it is
 * deliberately more conservative than the ts-morph-backed JavaScriptTypeScriptAdapter.
 */
const PYTHON_CAPABILITIES: LanguageCapabilities = {
  references: true, // project-wide word-boundary search -- reliable for distinctive names, noisier for common ones
  definitions: true, // def/class regex detection
  imports: true,
  exports: true, // approximated: any non-underscore-prefixed top-level def/class
  calls: false, // cannot reliably distinguish a call from any other identifier usage via regex
  classes: true,
  functions: true,
  variables: false, // module-level variable definitions are too ambiguous to detect reliably via regex
  dependencyGraph: true,
  impactAnalysis: true,
  deleteImpact: true,
};

export interface PythonAdapterOptions {
  workspaceRoot: string;
  excludeGlobs: string[];
  criticalDependentThreshold: number;
}

function isExcluded(filePath: string, excludeGlobs: string[]): boolean {
  const normalized = filePath.replace(/\\/g, '/');
  for (const glob of excludeGlobs) {
    const core = glob.replace(/^\*\*\//, '').replace(/\/\*\*$/, '');
    if (core && normalized.includes(`/${core}/`)) return true;
  }
  return false;
}

function walkPythonFiles(dir: string, excludeGlobs: string[], out: string[] = []): string[] {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (SKIP_DIR_NAMES.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (isExcluded(full, excludeGlobs)) continue;
    if (entry.isDirectory()) {
      walkPythonFiles(full, excludeGlobs, out);
    } else if (entry.isFile() && isSupportedPythonFile(full)) {
      out.push(full);
    }
  }
  return out;
}

function wordAt(lineText: string, column: number): string | undefined {
  const isWordChar = (c: string | undefined) => !!c && /[A-Za-z0-9_]/.test(c);
  if (!isWordChar(lineText[column]) && !isWordChar(lineText[column - 1])) return undefined;
  let start = column;
  let end = column;
  while (start > 0 && isWordChar(lineText[start - 1])) start--;
  while (end < lineText.length && isWordChar(lineText[end])) end++;
  const word = lineText.slice(start, end);
  return /^[A-Za-z_]/.test(word) ? word : undefined;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isLikelyPythonEntryPoint(filePath: string, source: string): boolean {
  const base = path.basename(filePath);
  if (base === 'main.py' || base === '__main__.py' || base === 'manage.py') return true;
  return /if\s+__name__\s*==\s*['"]__main__['"]\s*:/.test(source);
}

/**
 * Regex/text-based Python adapter -- no embedded interpreter, no native bindings, zero new
 * dependencies. Reuses the same language-agnostic DependencyGraph and RiskEngine the JS/TS
 * adapter uses; only import/definition/reference detection is Python-specific. See
 * docs/languages.md for the disclosed limitations of a purely text-based approach.
 */
export class PythonAdapter implements LanguageAdapter {
  readonly id = 'python';

  private graph = new DependencyGraph();
  private cache = new AnalysisCache();
  private discoveredFiles: string[] = [];
  private graphBuilt = false;
  private uncertaintyFlags: UncertaintyFlag[] = [];
  private sourceCache = new Map<string, string>();

  constructor(private options: PythonAdapterOptions) {}

  supports(filePath: string): boolean {
    return isSupportedPythonFile(filePath);
  }

  getCapabilities(): LanguageCapabilities {
    return PYTHON_CAPABILITIES;
  }

  private readFile(filePath: string): string | undefined {
    if (this.cache.hasChanged(filePath) || !this.sourceCache.has(filePath)) {
      try {
        const content = fs.readFileSync(filePath, 'utf8');
        this.sourceCache.set(filePath, content);
        this.cache.markFresh(filePath);
      } catch {
        this.sourceCache.delete(filePath);
        return undefined;
      }
    }
    return this.sourceCache.get(filePath);
  }

  private ensureGraphBuilt(): void {
    if (this.graphBuilt) return;
    this.graphBuilt = true;
    this.discoveredFiles = walkPythonFiles(this.options.workspaceRoot, this.options.excludeGlobs);

    for (const filePath of this.discoveredFiles) {
      this.graph.addNode({ id: filePath, kind: 'File', label: path.basename(filePath), filePath });
    }

    this.uncertaintyFlags = [];
    for (const filePath of this.discoveredFiles) {
      const source = this.readFile(filePath);
      if (source === undefined) continue;

      const displayPath = toDisplayPath(filePath, this.options.workspaceRoot);
      this.uncertaintyFlags.push(...scanPythonUncertainty(source, filePath, displayPath));

      for (const imp of parseImports(source)) {
        for (const target of resolveImportTargets(this.options.workspaceRoot, filePath, imp)) {
          if (target === filePath || !this.graph.hasNode(target)) continue;
          this.graph.addEdge({ from: filePath, to: target, kind: 'imports' });
        }
      }
    }
  }

  private refreshFile(filePath: string): boolean {
    this.ensureGraphBuilt();
    if (!fs.existsSync(filePath)) return false;

    if (!this.graph.hasNode(filePath)) {
      this.graph.addNode({ id: filePath, kind: 'File', label: path.basename(filePath), filePath });
      this.discoveredFiles.push(filePath);
    }

    if (this.cache.hasChanged(filePath)) {
      const source = this.readFile(filePath);
      if (source !== undefined) {
        this.graph.clearOutEdges(filePath);
        for (const imp of parseImports(source)) {
          for (const target of resolveImportTargets(this.options.workspaceRoot, filePath, imp)) {
            if (target === filePath || !this.graph.hasNode(target)) continue;
            this.graph.addEdge({ from: filePath, to: target, kind: 'imports' });
          }
        }
        this.uncertaintyFlags = this.uncertaintyFlags.filter((f) => f.filePath !== filePath);
        const displayPath = toDisplayPath(filePath, this.options.workspaceRoot);
        this.uncertaintyFlags.push(...scanPythonUncertainty(source, filePath, displayPath));
      }
    }
    return true;
  }

  async analyzeFile(filePath: string): Promise<ImpactResult> {
    const exists = this.refreshFile(filePath);
    if (!exists) return this.notFoundResult(filePath);

    const dependentNodes = this.graph.getDirectDependents(filePath);
    const indirectNodes = this.graph.getIndirectPreview(filePath);

    const directDependents: FileRef[] = [];
    const tests: TestRef[] = [];
    for (const dn of dependentNodes) {
      if (!dn.filePath) continue;
      const displayPath = toDisplayPath(dn.filePath, this.options.workspaceRoot);
      const usages: SymbolUsage[] = [{ name: '(import)', line: 0, column: 0, kind: 'import' }];
      if (isTestFile(dn.filePath)) {
        tests.push({ filePath: dn.filePath, displayPath, testCaseCount: 1 });
      } else {
        directDependents.push({ filePath: dn.filePath, displayPath, usages });
      }
    }

    const indirectDependentPreview: FileRef[] = indirectNodes
      .filter((n) => n.filePath && !isTestFile(n.filePath))
      .map((n) => ({ filePath: n.filePath!, displayPath: toDisplayPath(n.filePath!, this.options.workspaceRoot), usages: [] }));

    const source = this.readFile(filePath) ?? '';
    const definitions = parseDefinitions(source);
    const exportedNames = definitions.filter((d) => !d.isPrivate).map((d) => d.name);
    const importedFiles = this.graph
      .getDirectDependencies(filePath)
      .filter((n) => n.filePath)
      .map((n) => toDisplayPath(n.filePath!, this.options.workspaceRoot));

    const fileFlags = this.uncertaintyFlags.filter((f) => f.filePath === filePath);
    const projectHasDynamicRisk = this.uncertaintyFlags.length > 0;

    const signals: ImpactSignals = {
      directDependentFileCount: directDependents.length,
      directDependentSymbolUsageCount: directDependents.length, // file-level import edge presence stands in for usage -- see class doc
      testReferenceCount: tests.length,
      isPubliclyExported: exportedNames.length > 0,
      isEntryPoint: isLikelyPythonEntryPoint(filePath, source),
      hasDynamicRisk: projectHasDynamicRisk,
      unresolvedReferenceCount: 0,
      criticalDependentThreshold: this.options.criticalDependentThreshold,
    };

    return {
      targetLabel: path.basename(filePath),
      targetFilePath: filePath,
      targetKind: 'file',
      risk: computeRisk(signals),
      directDependents,
      indirectDependentPreview,
      tests,
      routes: [],
      imports: importedFiles,
      exports: exportedNames,
      uncertaintyFlags: fileFlags,
      analyzedAt: Date.now(),
    };
  }

  async analyzeSymbol(filePath: string, line: number, column: number): Promise<ImpactResult | undefined> {
    this.ensureGraphBuilt();
    const source = this.readFile(filePath);
    if (source === undefined) return undefined;

    const lines = source.split('\n');
    const targetLine = lines[line];
    if (targetLine === undefined) return undefined;

    const identifier = wordAt(targetLine, column);
    if (!identifier) return undefined;

    const regex = new RegExp(`\\b${escapeRegExp(identifier)}\\b`, 'g');
    const directDependents: FileRef[] = [];
    const tests: TestRef[] = [];

    for (const candidateFile of this.discoveredFiles) {
      if (candidateFile === filePath) continue;
      const candidateSource = this.readFile(candidateFile);
      if (candidateSource === undefined) continue;

      const usages: SymbolUsage[] = [];
      candidateSource.split('\n').forEach((lineText, idx) => {
        regex.lastIndex = 0;
        let match: RegExpExecArray | null;
        while ((match = regex.exec(lineText))) {
          usages.push({ name: identifier, line: idx + 1, column: match.index, kind: 'reference' });
        }
      });
      if (usages.length === 0) continue;

      const displayPath = toDisplayPath(candidateFile, this.options.workspaceRoot);
      if (isTestFile(candidateFile)) {
        tests.push({ filePath: candidateFile, displayPath, testCaseCount: usages.length });
      } else {
        directDependents.push({ filePath: candidateFile, displayPath, usages });
      }
    }

    const definitions = parseDefinitions(source);
    const isPubliclyExported = definitions.some((d) => d.name === identifier && !d.isPrivate);
    const fileFlags = this.uncertaintyFlags.filter((f) => f.filePath === filePath);

    const signals: ImpactSignals = {
      directDependentFileCount: directDependents.length,
      directDependentSymbolUsageCount: directDependents.reduce((sum, d) => sum + d.usages.length, 0),
      testReferenceCount: tests.length,
      isPubliclyExported,
      isEntryPoint: false,
      hasDynamicRisk: this.uncertaintyFlags.length > 0,
      unresolvedReferenceCount: 0,
      criticalDependentThreshold: this.options.criticalDependentThreshold,
    };

    return {
      targetLabel: identifier,
      targetFilePath: filePath,
      targetKind: 'symbol',
      symbolName: identifier,
      risk: computeRisk(signals),
      directDependents,
      indirectDependentPreview: [],
      tests,
      routes: [],
      imports: [],
      exports: isPubliclyExported ? [identifier] : [],
      uncertaintyFlags: fileFlags,
      analyzedAt: Date.now(),
    };
  }

  async analyzeProjectSummary(): Promise<ProjectSummaryEntry[]> {
    this.ensureGraphBuilt();
    const entries: ProjectSummaryEntry[] = [];

    for (const node of this.graph.nodesByKind('File')) {
      if (!node.filePath) continue;
      const dependents = this.graph.getDirectDependents(node.id);
      const testCount = dependents.filter((d) => d.filePath && isTestFile(d.filePath)).length;
      const nonTestDependentCount = dependents.length - testCount;

      const source = this.readFile(node.id) ?? '';
      const definitions = parseDefinitions(source);
      const hasPublicDefinition = definitions.some((d) => !d.isPrivate);

      const signals: ImpactSignals = {
        directDependentFileCount: nonTestDependentCount,
        directDependentSymbolUsageCount: nonTestDependentCount,
        testReferenceCount: testCount,
        isPubliclyExported: hasPublicDefinition,
        isEntryPoint: isLikelyPythonEntryPoint(node.id, source),
        hasDynamicRisk: this.uncertaintyFlags.length > 0,
        unresolvedReferenceCount: 0,
        criticalDependentThreshold: this.options.criticalDependentThreshold,
      };

      entries.push({
        filePath: node.id,
        displayPath: toDisplayPath(node.id, this.options.workspaceRoot),
        risk: computeRisk(signals),
        directDependentCount: dependents.length,
      });
    }

    entries.sort(
      (a, b) => riskRank(b.risk.level) - riskRank(a.risk.level) || b.directDependentCount - a.directDependentCount
    );
    return entries;
  }

  private notFoundResult(filePath: string): ImpactResult {
    return {
      targetLabel: path.basename(filePath),
      targetFilePath: filePath,
      targetKind: 'file',
      risk: { level: 'UNKNOWN', reasons: ['This file could not be read by the analyzer.'] },
      directDependents: [],
      indirectDependentPreview: [],
      tests: [],
      routes: [],
      imports: [],
      exports: [],
      uncertaintyFlags: [],
      analyzedAt: Date.now(),
    };
  }

  dispose(): void {
    this.graph.clear();
    this.cache.clear();
    this.sourceCache.clear();
  }
}
