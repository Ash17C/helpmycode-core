import * as assert from 'assert';
import * as path from 'path';
import { PythonAdapter } from '../../src/languages/python/PythonAdapter';
import { fixtureRoot } from './testUtils';

function newAdapter(fixture: string): PythonAdapter {
  return new PythonAdapter({
    workspaceRoot: fixtureRoot(fixture),
    excludeGlobs: [],
    criticalDependentThreshold: 10,
  });
}

describe('PythonAdapter (end-to-end, no VS Code)', () => {
  it('declares honest capabilities -- not everything is claimed as reliable', () => {
    const adapter = newAdapter('python-simple');
    const capabilities = adapter.getCapabilities();

    assert.strictEqual(capabilities.imports, true);
    assert.strictEqual(capabilities.definitions, true);
    assert.strictEqual(capabilities.references, true);
    // Deliberately NOT claimed as reliable for a regex-based adapter -- see docs/languages.md.
    assert.strictEqual(capabilities.calls, false);
    assert.strictEqual(capabilities.variables, false);
  });

  it('only claims support for .py files', () => {
    const adapter = newAdapter('python-simple');
    assert.strictEqual(adapter.supports('foo.py'), true);
    assert.strictEqual(adapter.supports('foo.ts'), false);
    assert.strictEqual(adapter.supports('foo.js'), false);
  });

  it('links a simple absolute import chain and scores the imported module HIGH', async () => {
    const root = fixtureRoot('python-simple');
    const adapter = newAdapter('python-simple');

    const result = await adapter.analyzeFile(path.join(root, 'util.py'));
    assert.strictEqual(result.risk.level, 'HIGH');
    assert.strictEqual(result.directDependents.length, 1);
    assert.strictEqual(result.directDependents[0].displayPath, 'service.py');
  });

  it('scores the entry point (if __name__ == "__main__") CRITICAL', async () => {
    const root = fixtureRoot('python-simple');
    const adapter = newAdapter('python-simple');

    const result = await adapter.analyzeFile(path.join(root, 'main.py'));
    assert.strictEqual(result.risk.level, 'CRITICAL');
  });

  it('resolves a relative import (from .helper import helper_fn) to the sibling file', async () => {
    const root = fixtureRoot('python-simple');
    const adapter = newAdapter('python-simple');

    const result = await adapter.analyzeFile(path.join(root, 'pkg', 'helper.py'));
    assert.strictEqual(result.directDependents.length, 1);
    assert.strictEqual(result.directDependents[0].displayPath, 'pkg/consumer.py');
  });

  it('finds cross-file references to a function via analyzeSymbol', async () => {
    const root = fixtureRoot('python-simple');
    const adapter = newAdapter('python-simple');
    const utilPath = path.join(root, 'util.py');

    // "def format_name(name):" -- column 4 is the start of "format_name".
    const result = await adapter.analyzeSymbol(utilPath, 0, 4);
    assert.ok(result);
    assert.strictEqual(result!.symbolName, 'format_name');
    assert.strictEqual(result!.directDependents.length, 1);
    assert.strictEqual(result!.directDependents[0].displayPath, 'service.py');
  });

  it('flags eval() and importlib.import_module(variable) as uncertainty', async () => {
    const root = fixtureRoot('python-dynamic');
    const adapter = newAdapter('python-dynamic');

    const result = await adapter.analyzeFile(path.join(root, 'loader.py'));
    const kinds = result.uncertaintyFlags.map((f) => f.kind).sort();
    assert.deepStrictEqual(kinds, ['dynamic-import', 'eval']);
  });

  it('upgrades an otherwise-LOW file to MEDIUM when the project has dynamic risk elsewhere', async () => {
    const root = fixtureRoot('python-dynamic');
    const adapter = newAdapter('python-dynamic');

    const result = await adapter.analyzeFile(path.join(root, 'unrelated.py'));
    assert.strictEqual(result.risk.level, 'MEDIUM');
    assert.ok(result.risk.caveat);
  });

  it('project summary sorts the highest-risk files first', async () => {
    const adapter = newAdapter('python-simple');

    const summary = await adapter.analyzeProjectSummary();
    assert.strictEqual(summary.length, 6); // util, service, main, pkg/__init__, pkg/helper, pkg/consumer
    const levels = summary.map((e) => e.risk.level);
    assert.strictEqual(levels[0], 'CRITICAL'); // main.py, the entry point
  });
});
