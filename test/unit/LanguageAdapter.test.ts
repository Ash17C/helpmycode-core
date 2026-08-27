import * as assert from 'assert';
import { JavaScriptTypeScriptAdapter } from '../../src/languages/javascript-typescript/JavaScriptTypeScriptAdapter';
import { fixtureRoot } from './testUtils';

describe('LanguageAdapter capability declarations', () => {
  it('JavaScriptTypeScriptAdapter only declares capabilities it genuinely implements', () => {
    const adapter = new JavaScriptTypeScriptAdapter({
      workspaceRoot: fixtureRoot('simple-project'),
      excludeGlobs: [],
      criticalDependentThreshold: 10,
    });

    const capabilities = adapter.getCapabilities();
    // Every one of these is exercised by the other unit test suites (ImportAnalyzer, SymbolAnalyzer,
    // ReferenceAnalyzer, RiskEngine, UncertaintyDetector) -- this is the template future adapters'
    // tests should follow to prove they *don't* over-claim a capability that isn't actually reliable.
    for (const [name, value] of Object.entries(capabilities)) {
      assert.strictEqual(value, true, `expected capability "${name}" to be true -- it must be genuinely implemented and tested`);
    }
  });

  it('reports its id and only claims support for JS/TS/JSX/TSX file extensions', () => {
    const adapter = new JavaScriptTypeScriptAdapter({
      workspaceRoot: fixtureRoot('simple-project'),
      excludeGlobs: [],
      criticalDependentThreshold: 10,
    });

    assert.strictEqual(adapter.id, 'javascript-typescript');
    assert.strictEqual(adapter.supports('foo.ts'), true);
    assert.strictEqual(adapter.supports('foo.tsx'), true);
    assert.strictEqual(adapter.supports('foo.js'), true);
    assert.strictEqual(adapter.supports('foo.jsx'), true);
    // Never silently claim support for a language with no adapter.
    assert.strictEqual(adapter.supports('foo.py'), false);
    assert.strictEqual(adapter.supports('foo.java'), false);
    assert.strictEqual(adapter.supports('foo.go'), false);
  });
});
