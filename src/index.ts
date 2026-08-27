// Public API of helpmycode-core -- the MIT-licensed, host-agnostic impact engine.
// A host (the HelpMyCode VS Code extension, or anything else) imports from here.

export { ProjectAnalyzer } from './analyzer/ProjectAnalyzer';
export type { ProjectAnalyzerOptions, AdapterConstructionOptions } from './analyzer/ProjectAnalyzer';

export { DependencyGraph } from './analyzer/DependencyGraph';
export { computeRisk, riskRank } from './analyzer/RiskEngine';
export * from './analyzer/types';

export type { LanguageAdapter, LanguageCapabilities } from './languages/LanguageAdapter';
export {
  JavaScriptTypeScriptAdapter,
  isSupportedJsTsFile,
} from './languages/javascript-typescript/JavaScriptTypeScriptAdapter';
export type { JavaScriptTypeScriptAdapterOptions } from './languages/javascript-typescript/JavaScriptTypeScriptAdapter';
export { PythonAdapter, isSupportedPythonFile } from './languages/python/PythonAdapter';
export type { PythonAdapterOptions } from './languages/python/PythonAdapter';

export { AnalysisCache } from './cache/AnalysisCache';
export { findNearestTsConfig, isLikelyEntryPoint, isTestFile, toDisplayPath } from './utils/pathAliases';
