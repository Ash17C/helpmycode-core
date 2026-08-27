import { ImpactResult, ProjectSummaryEntry } from '../analyzer/types';

/**
 * What an adapter genuinely does -- every flag here must reflect real, tested behavior.
 * The UI/engine use this to avoid ever claiming a capability that isn't actually implemented
 * (never "Python is supported" when only reference-finding half-works, for example).
 */
export interface LanguageCapabilities {
  references: boolean;
  definitions: boolean;
  imports: boolean;
  exports: boolean;
  calls: boolean;
  classes: boolean;
  functions: boolean;
  variables: boolean;
  dependencyGraph: boolean;
  impactAnalysis: boolean;
  deleteImpact: boolean;
}

/**
 * Contract every per-language backend implements. V1 ships only JavaScriptTypeScriptAdapter
 * (covers .ts/.tsx/.js/.jsx, treated as one technical family). Adding Python/Java/etc later means
 * implementing this interface -- including an honest getCapabilities() -- and registering it in
 * ProjectAnalyzer. No changes to commands, UI, or RiskEngine are required.
 */
export interface LanguageAdapter {
  readonly id: string;

  supports(filePath: string): boolean;

  getCapabilities(): LanguageCapabilities;

  analyzeFile(filePath: string): Promise<ImpactResult>;

  /** 0-based line/column, matching vscode.Position. Returns undefined if no symbol is at that position. */
  analyzeSymbol(filePath: string, line: number, column: number): Promise<ImpactResult | undefined>;

  analyzeProjectSummary(): Promise<ProjectSummaryEntry[]>;

  dispose?(): void;
}
