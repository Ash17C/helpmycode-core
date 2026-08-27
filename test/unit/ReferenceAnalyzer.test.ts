import * as assert from 'assert';
import { ReferenceAnalyzer } from '../../src/analyzer/ReferenceAnalyzer';
import { buildFixtureGraph, canonicalFixturePath, fixtureRoot } from './testUtils';

describe('ReferenceAnalyzer', () => {
  it('reports which named imports a dependent actually uses', () => {
    const root = fixtureRoot('simple-project');
    const { project } = buildFixtureGraph('simple-project');
    const util = canonicalFixturePath(project, 'simple-project', 'src/util.ts');
    const serviceSf = project.getSourceFileOrThrow(canonicalFixturePath(project, 'simple-project', 'src/service.ts'));

    const analyzer = new ReferenceAnalyzer(root);
    const ref = analyzer.buildFileRef(serviceSf, util);

    assert.strictEqual(ref.displayPath, 'src/service.ts');
    assert.strictEqual(ref.usages.length, 1);
    assert.strictEqual(ref.usages[0].name, 'formatName');
    assert.strictEqual(ref.usages[0].kind, 'import');
  });

  it('flags a re-export with no named usages as (re-export)', () => {
    const root = fixtureRoot('barrel-exports');
    const { project } = buildFixtureGraph('barrel-exports');
    const userService = canonicalFixturePath(project, 'barrel-exports', 'src/UserService.ts');
    const barrelSf = project.getSourceFileOrThrow(canonicalFixturePath(project, 'barrel-exports', 'src/index.ts'));

    const analyzer = new ReferenceAnalyzer(root);
    const ref = analyzer.buildFileRef(barrelSf, userService);

    assert.strictEqual(ref.usages.length, 1);
    assert.strictEqual(ref.usages[0].kind, 're-export');
  });
});
