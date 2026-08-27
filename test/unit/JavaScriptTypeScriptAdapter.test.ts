import * as assert from 'assert';
import * as path from 'path';
import * as fs from 'fs';
import { JavaScriptTypeScriptAdapter } from '../../src/languages/javascript-typescript/JavaScriptTypeScriptAdapter';
import { fixtureRoot } from './testUtils';

describe('JavaScriptTypeScriptAdapter (end-to-end, no VS Code)', () => {
  it('scores an unreferenced file LOW via analyzeFile', async () => {
    const root = fixtureRoot('unused-file');
    const analyzer = new JavaScriptTypeScriptAdapter({ workspaceRoot: root, excludeGlobs: [], criticalDependentThreshold: 10 });

    const result = await analyzer.analyzeFile(path.join(root, 'src/orphan.ts'));
    assert.strictEqual(result.risk.level, 'LOW');
    assert.strictEqual(result.directDependents.length, 0);
  });

  it('scores an actively-used file HIGH and lists the dependent with its usage', async () => {
    const root = fixtureRoot('simple-project');
    const analyzer = new JavaScriptTypeScriptAdapter({ workspaceRoot: root, excludeGlobs: [], criticalDependentThreshold: 10 });

    const result = await analyzer.analyzeFile(path.join(root, 'src/util.ts'));
    assert.strictEqual(result.risk.level, 'HIGH');
    assert.strictEqual(result.directDependents.length, 1);
    assert.strictEqual(result.directDependents[0].displayPath, 'src/service.ts');
  });

  it('upgrades an otherwise-LOW file to MEDIUM and adds a caveat when the project has dynamic risk', async () => {
    const root = fixtureRoot('dynamic-imports');
    const analyzer = new JavaScriptTypeScriptAdapter({ workspaceRoot: root, excludeGlobs: [], criticalDependentThreshold: 10 });

    const result = await analyzer.analyzeFile(path.join(root, 'src/unrelated.ts'));
    assert.strictEqual(result.risk.level, 'MEDIUM');
    assert.ok(result.risk.caveat, 'expected a dynamic-risk caveat');
  });

  it('project summary sorts the highest-risk files first', async () => {
    const root = fixtureRoot('simple-project');
    const analyzer = new JavaScriptTypeScriptAdapter({ workspaceRoot: root, excludeGlobs: [], criticalDependentThreshold: 10 });

    const summary = await analyzer.analyzeProjectSummary();
    assert.strictEqual(summary.length, 3);
    const levels = summary.map((e) => e.risk.level);
    // HIGH entries (util.ts, service.ts) must sort before the LOW entry (index.ts).
    assert.strictEqual(levels[levels.length - 1], 'LOW');
  });

  it('never touches the filesystem for analyzeFile (read-only analysis)', async () => {
    const root = fixtureRoot('simple-project');
    const analyzer = new JavaScriptTypeScriptAdapter({ workspaceRoot: root, excludeGlobs: [], criticalDependentThreshold: 10 });
    const target = path.join(root, 'src/util.ts');

    const before = fs.readFileSync(target, 'utf8');
    await analyzer.analyzeFile(target);
    const after = fs.readFileSync(target, 'utf8');
    assert.strictEqual(before, after);
  });
});
