import * as path from 'path';
import { Project } from 'ts-morph';
import { DependencyGraph } from '../../src/analyzer/DependencyGraph';
import { ImportAnalyzer } from '../../src/analyzer/ImportAnalyzer';

export function fixtureRoot(name: string): string {
  return path.join(__dirname, '..', 'fixtures', name);
}

/** Builds a ts-morph Project + fully-linked DependencyGraph for a fixture, using its own tsconfig.json. */
export function buildFixtureGraph(fixtureName: string): { project: Project; graph: DependencyGraph; importAnalyzer: ImportAnalyzer } {
  const root = fixtureRoot(fixtureName);
  const project = new Project({ tsConfigFilePath: path.join(root, 'tsconfig.json') });
  const graph = new DependencyGraph();
  const importAnalyzer = new ImportAnalyzer(graph);

  const files = project.getSourceFiles();
  for (const sf of files) importAnalyzer.registerFile(sf);
  for (const sf of files) importAnalyzer.linkImports(sf);

  return { project, graph, importAnalyzer };
}

/**
 * ts-morph standardizes file paths to forward slashes internally (SourceFile#getFilePath()),
 * regardless of OS. Tests that build an "expected" path with `path.join` (which yields backslash
 * paths on Windows) must go through this helper -- or compare against another
 * `sourceFile.getFilePath()` call -- rather than comparing raw path.join output directly against
 * a ts-morph-derived path.
 */
export function canonicalFixturePath(project: Project, fixtureName: string, relative: string): string {
  return project.getSourceFileOrThrow(path.join(fixtureRoot(fixtureName), relative)).getFilePath();
}
