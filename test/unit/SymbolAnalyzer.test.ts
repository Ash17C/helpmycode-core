import * as assert from 'assert';
import * as path from 'path';
import { SymbolAnalyzer } from '../../src/analyzer/SymbolAnalyzer';
import { buildFixtureGraph, canonicalFixturePath, fixtureRoot } from './testUtils';

describe('SymbolAnalyzer', () => {
  it('finds cross-file references to an exported function', () => {
    const root = fixtureRoot('simple-project');
    const { project } = buildFixtureGraph('simple-project');
    const servicePath = canonicalFixturePath(project, 'simple-project', 'src/service.ts');
    const utilSf = project.getSourceFileOrThrow(canonicalFixturePath(project, 'simple-project', 'src/util.ts'));

    const analyzer = new SymbolAnalyzer(root);
    const identifier = analyzer.findIdentifierAt(utilSf, 0, 16); // "formatName" in "export function formatName("
    assert.ok(identifier, 'expected to find an identifier at the declaration position');
    assert.strictEqual(identifier!.getText(), 'formatName');

    const result = analyzer.analyzeSymbol(identifier!);
    assert.ok(result);
    assert.strictEqual(result!.symbolName, 'formatName');
    assert.strictEqual(result!.unresolved, false);
    assert.strictEqual(result!.directDependents.length, 1);
    assert.strictEqual(result!.directDependents[0].filePath, servicePath);
    assert.ok(result!.totalReferenceCount >= 1);
  });

  it('returns zero dependents for a symbol nothing else uses', () => {
    const root = fixtureRoot('unused-file');
    const { project } = buildFixtureGraph('unused-file');
    const orphanPath = path.join(root, 'src/orphan.ts');
    const orphanSf = project.getSourceFileOrThrow(orphanPath);

    const analyzer = new SymbolAnalyzer(root);
    const identifier = analyzer.findIdentifierAt(orphanSf, 0, 13); // "unused" in "export const unused = 42;"
    assert.ok(identifier);

    const result = analyzer.analyzeSymbol(identifier!);
    assert.ok(result);
    assert.strictEqual(result!.directDependents.length, 0);
    assert.strictEqual(result!.tests.length, 0);
  });
});
