import * as assert from 'assert';
import * as path from 'path';
import { UncertaintyDetector } from '../../src/analyzer/UncertaintyDetector';
import { buildFixtureGraph, fixtureRoot } from './testUtils';

describe('UncertaintyDetector', () => {
  it('flags require(variable), dynamic import(), and eval separately', () => {
    const root = fixtureRoot('dynamic-imports');
    const { project } = buildFixtureGraph('dynamic-imports');
    const loaderSf = project.getSourceFileOrThrow(path.join(root, 'src/loader.ts'));

    const detector = new UncertaintyDetector(root);
    const flags = detector.scan(loaderSf);

    const kinds = flags.map((f) => f.kind).sort();
    assert.deepStrictEqual(kinds, ['dynamic-import', 'eval', 'require-variable']);
    for (const flag of flags) {
      assert.ok(flag.message.includes('loader.ts'), 'message should reference the file');
      assert.ok(flag.line > 0);
    }
  });

  it('reports no flags for a file with only static imports', () => {
    const root = fixtureRoot('simple-project');
    const { project } = buildFixtureGraph('simple-project');
    const serviceSf = project.getSourceFileOrThrow(path.join(root, 'src/service.ts'));

    const detector = new UncertaintyDetector(root);
    assert.strictEqual(detector.scan(serviceSf).length, 0);
  });
});
