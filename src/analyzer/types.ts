export type NodeKind =
  | 'File'
  | 'Symbol'
  | 'Import'
  | 'Export'
  | 'Call'
  | 'Inheritance'
  | 'Route'
  | 'Test'
  | 'Config'
  | 'Database';

export type EdgeKind =
  | 'imports'
  | 'exports'
  | 'references'
  | 'calls'
  | 'extends'
  | 'implements'
  | 'testsFile'
  | 'routesTo';

export interface GraphNode {
  id: string;
  kind: NodeKind;
  label: string;
  filePath?: string;
}

export interface GraphEdge {
  from: string;
  to: string;
  kind: EdgeKind;
}

export type RiskLevel = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL' | 'UNKNOWN';

/** Observable signals fed into RiskEngine.computeRisk. Every field must be backed by something
 *  the analyzer actually found -- never a guess. */
export interface ImpactSignals {
  directDependentFileCount: number;
  directDependentSymbolUsageCount: number;
  testReferenceCount: number;
  isPubliclyExported: boolean;
  isEntryPoint: boolean;
  hasDynamicRisk: boolean;
  unresolvedReferenceCount: number;
  criticalDependentThreshold: number;
}

export interface RiskAssessment {
  level: RiskLevel;
  reasons: string[];
  caveat?: string;
}

export interface FileRef {
  filePath: string;
  /** Relative path for display */
  displayPath: string;
  usages: SymbolUsage[];
}

export interface SymbolUsage {
  name: string;
  line: number;
  column: number;
  kind: string;
}

export interface RouteRef {
  method: string;
  path: string;
}

export interface TestRef {
  filePath: string;
  displayPath: string;
  testCaseCount: number;
}

export interface UncertaintyFlag {
  kind: 'dynamic-import' | 'eval' | 'require-variable' | 'unresolved-reference';
  filePath: string;
  line: number;
  message: string;
}

/** Serializable result handed to the webview -- must be JSON-safe (postMessage). */
export interface ImpactResult {
  targetLabel: string;
  targetFilePath: string;
  targetKind: 'file' | 'symbol';
  symbolName?: string;
  risk: RiskAssessment;
  directDependents: FileRef[];
  indirectDependentPreview: FileRef[];
  tests: TestRef[];
  routes: RouteRef[];
  imports: string[];
  exports: string[];
  uncertaintyFlags: UncertaintyFlag[];
  analyzedAt: number;
  gitInfo?: GitFileInfo;
}

/** `available: false` means "we couldn't determine this" (no git, not a repo, file untracked,
 *  git not installed) -- never fabricated, and never something callers should treat as an error. */
export interface GitFileInfo {
  available: boolean;
  message: string;
  lastModifiedIso?: string;
  lastCommitMessage?: string;
  authorCount?: number;
  totalCommits?: number;
}

export interface ProjectSummaryEntry {
  filePath: string;
  displayPath: string;
  risk: RiskAssessment;
  directDependentCount: number;
}
