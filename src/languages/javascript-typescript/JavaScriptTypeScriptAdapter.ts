import * as path from 'path';
import * as fs from 'fs';
import { Project, SourceFile, ts } from 'ts-morph';
import { LanguageAdapter, LanguageCapabilities } from '../LanguageAdapter';
import { DependencyGraph } from '../../analyzer/DependencyGraph';
import { ImportAnalyzer } from '../../analyzer/ImportAnalyzer';
import { ReferenceAnalyzer } from '../../analyzer/ReferenceAnalyzer';
import { SymbolAnalyzer } from '../../analyzer/SymbolAnalyzer';
import { UncertaintyDetector } from '../../analyzer/UncertaintyDetector';
import { computeRisk, riskRank } from '../../analyzer/RiskEngine';
import { AnalysisCache } from '../../cache/AnalysisCache';
import {
  FileRef,
  ImpactResult,
  ImpactSignals,
  ProjectSummaryEntry,
  UncertaintyFlag,
} from '../../analyzer/types';
import { findNearestTsConfig, isLikelyEntryPoint, isTestFile, toDisplayPath } from '../../utils/pathAliases';

const SUPPORTED_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx']);

export function isSupportedJsTsFile(filePath: string): boolean {
  return SUPPORTED_EXTENSIONS.has(path.extname(filePath).toLowerCase());
}

/** Every capability below is genuinely implemented and tested -- see test/unit/LanguageAdapter.test.ts. */
const JS_TS_CAPABILITIES: LanguageCapabilities = {
  references: true,
  definitions: true,
  imports: true,
  exports: true,
  calls: true,
  classes: true,
  functions: true,
  variables: true,
  dependencyGraph: true,
  impactAnalysis: true,
  deleteImpact: true,
};

export interface JavaScriptTypeScriptAdapterOptions {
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

/**
 * ts-morph-backed implementation of LanguageAdapter, covering JavaScript and TypeScript as one
 * technical family (spec: "ces deux langages doivent être considérés comme une seule famille
 * technique"). Owns one ts-morph Project + one DependencyGraph per workspace folder, built lazily
 * on first use and refreshed incrementally (per changed file, via AnalysisCache) rather than
 * rescanned from scratch on every command.
 */
export class JavaScriptTypeScriptAdapter implements LanguageAdapter {
  readonly id = 'javascript-typescript';

  private project: Project;
  private graph = new DependencyGraph();
  private importAnalyzer: ImportAnalyzer;
  private referenceAnalyzer: ReferenceAnalyzer;
  private symbolAnalyzer: SymbolAnalyzer;
  private uncertaintyDetector: UncertaintyDetector;
  private cache = new AnalysisCache();
  private graphBuilt = false;
  private uncertaintyFlags: UncertaintyFlag[] = [];

  constructor(private options: JavaScriptTypeScriptAdapterOptions) {
    const tsConfigFilePath = findNearestTsConfig(options.workspaceRoot);
    this.project = tsConfigFilePath
      ? new Project({ tsConfigFilePath })
      : new Project({
          compilerOptions: {
            allowJs: true,
            jsx: ts.JsxEmit.ReactJSX,
            target: ts.ScriptTarget.ES2022,
            module: ts.ModuleKind.CommonJS,
            moduleResolution: ts.ModuleResolutionKind.NodeJs,
          },
        });

    if (!tsConfigFilePath) {
      const pattern = path.join(options.workspaceRoot, '**/*.{ts,tsx,js,jsx}').replace(/\\/g, '/');
      this.project.addSourceFilesAtPaths(pattern);
    }

    this.importAnalyzer = new ImportAnalyzer(this.graph);
    this.referenceAnalyzer = new ReferenceAnalyzer(options.workspaceRoot);
    this.symbolAnalyzer = new SymbolAnalyzer(options.workspaceRoot);
    this.uncertaintyDetector = new UncertaintyDetector(options.workspaceRoot);
  }

  supports(filePath: string): boolean {
    return isSupportedJsTsFile(filePath);
  }

  getCapabilities(): LanguageCapabilities {
    return JS_TS_CAPABILITIES;
  }

  private projectFiles(): SourceFile[] {
    return this.project.getSourceFiles().filter((sf) => !isExcluded(sf.getFilePath(), this.options.excludeGlobs));
  }

  private ensureGraphBuilt(): void {
    if (this.graphBuilt) return;
    this.graphBuilt = true;
    const files = this.projectFiles();
    for (const sf of files) {
      this.importAnalyzer.registerFile(sf);
      this.cache.markFresh(sf.getFilePath());
    }
    for (const sf of files) {
      this.importAnalyzer.linkImports(sf);
    }
    this.rescanUncertainty(files);
  }

  private rescanUncertainty(files: SourceFile[]): void {
    this.uncertaintyFlags = [];
    for (const sf of files) {
      this.uncertaintyFlags.push(...this.uncertaintyDetector.scan(sf));
    }
  }

  /** Refreshes a single file from disk if it changed since the last analysis, relinking its edges. */
  private refreshFile(filePath: string): SourceFile | undefined {
    let sf = this.project.getSourceFile(filePath);

    if (sf) {
      if (this.cache.hasChanged(filePath)) {
        sf.refreshFromFileSystemSync();
        this.graph.clearOutEdges(filePath);
        this.importAnalyzer.linkImports(sf);
        this.uncertaintyFlags = this.uncertaintyFlags.filter((f) => f.filePath !== filePath);
        this.uncertaintyFlags.push(...this.uncertaintyDetector.scan(sf));
        this.cache.markFresh(filePath);
      }
      return sf;
    }

    if (!fs.existsSync(filePath)) return undefined;

    sf = this.project.addSourceFileAtPath(filePath);
    this.importAnalyzer.registerFile(sf);
    this.importAnalyzer.linkImports(sf);
    this.uncertaintyFlags.push(...this.uncertaintyDetector.scan(sf));
    this.cache.markFresh(filePath);
    return sf;
  }

  async analyzeFile(filePath: string): Promise<ImpactResult> {
    this.ensureGraphBuilt();
    const sf = this.refreshFile(filePath);
    if (!sf) return this.notFoundResult(filePath);

    const targetId = sf.getFilePath();
    const dependentNodes = this.graph.getDirectDependents(targetId);
    const indirectNodes = this.graph.getIndirectPreview(targetId);

    const directDependents: FileRef[] = [];
    const tests = [] as ImpactResult['tests'];
    let symbolUsageCount = 0;

    for (const dn of dependentNodes) {
      if (!dn.filePath) continue;
      const depSf = this.project.getSourceFile(dn.filePath);
      if (!depSf) continue;
      const ref = this.referenceAnalyzer.buildFileRef(depSf, targetId);
      const importUsages = ref.usages.filter((u) => u.kind === 'import').length;
      symbolUsageCount += importUsages;

      if (isTestFile(dn.filePath)) {
        tests.push({ filePath: dn.filePath, displayPath: ref.displayPath, testCaseCount: ref.usages.length });
      } else {
        directDependents.push(ref);
      }
    }

    const indirectDependentPreview: FileRef[] = indirectNodes
      .filter((n) => n.filePath && !isTestFile(n.filePath))
      .map((n) => ({
        filePath: n.filePath!,
        displayPath: toDisplayPath(n.filePath!, this.options.workspaceRoot),
        usages: [],
      }));

    const exportedNames = this.importAnalyzer.getExportedNames(sf);
    const importedFiles = this.graph
      .getDirectDependencies(targetId)
      .filter((n) => n.filePath)
      .map((n) => toDisplayPath(n.filePath!, this.options.workspaceRoot));

    const fileFlags = this.uncertaintyFlags.filter((f) => f.filePath === targetId);
    const projectHasDynamicRisk = this.uncertaintyFlags.length > 0;

    const signals: ImpactSignals = {
      directDependentFileCount: directDependents.length,
      directDependentSymbolUsageCount: symbolUsageCount,
      testReferenceCount: tests.length,
      isPubliclyExported: exportedNames.length > 0,
      isEntryPoint: isLikelyEntryPoint(targetId, this.options.workspaceRoot),
      hasDynamicRisk: projectHasDynamicRisk,
      unresolvedReferenceCount: 0,
      criticalDependentThreshold: this.options.criticalDependentThreshold,
    };

    return {
      targetLabel: sf.getBaseName(),
      targetFilePath: targetId,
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
    const sf = this.refreshFile(filePath);
    if (!sf) return undefined;

    const identifier = this.symbolAnalyzer.findIdentifierAt(sf, line, column);
    if (!identifier) return undefined;

    const result = this.symbolAnalyzer.analyzeSymbol(identifier);
    if (!result) return undefined;

    const fileFlags = this.uncertaintyFlags.filter((f) => f.filePath === filePath);
    const projectHasDynamicRisk = this.uncertaintyFlags.length > 0;
    const isPubliclyExported = this.importAnalyzer.isPubliclyExported(sf, result.symbolName);

    const signals: ImpactSignals = {
      directDependentFileCount: result.directDependents.length,
      directDependentSymbolUsageCount: result.directDependents.reduce((sum, d) => sum + d.usages.length, 0),
      testReferenceCount: result.tests.length,
      isPubliclyExported,
      isEntryPoint: false,
      hasDynamicRisk: projectHasDynamicRisk,
      unresolvedReferenceCount: result.unresolved ? 1 : 0,
      criticalDependentThreshold: this.options.criticalDependentThreshold,
    };

    return {
      targetLabel: result.symbolName,
      targetFilePath: filePath,
      targetKind: 'symbol',
      symbolName: result.symbolName,
      risk: computeRisk(signals),
      directDependents: result.directDependents,
      indirectDependentPreview: [],
      tests: result.tests,
      routes: [],
      imports: [],
      exports: isPubliclyExported ? [result.symbolName] : [],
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

      const sf = this.project.getSourceFile(node.id);
      const exportedNames = sf ? this.importAnalyzer.getExportedNames(sf) : [];

      const signals: ImpactSignals = {
        directDependentFileCount: nonTestDependentCount,
        // Project-summary granularity doesn't enumerate per-import usages -- presence of a
        // non-test dependent is treated as symbol usage for this coarse pass.
        directDependentSymbolUsageCount: nonTestDependentCount,
        testReferenceCount: testCount,
        isPubliclyExported: exportedNames.length > 0,
        isEntryPoint: isLikelyEntryPoint(node.id, this.options.workspaceRoot),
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
      risk: { level: 'UNKNOWN', reasons: ['This file could not be read or parsed by the analyzer.'] },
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
  }
}
