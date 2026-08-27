import * as assert from 'assert';
import { computeRisk } from '../../src/analyzer/RiskEngine';
import { ImpactSignals } from '../../src/analyzer/types';

function baseSignals(overrides: Partial<ImpactSignals> = {}): ImpactSignals {
  return {
    directDependentFileCount: 0,
    directDependentSymbolUsageCount: 0,
    testReferenceCount: 0,
    isPubliclyExported: false,
    isEntryPoint: false,
    hasDynamicRisk: false,
    unresolvedReferenceCount: 0,
    criticalDependentThreshold: 10,
    ...overrides,
  };
}

describe('RiskEngine.computeRisk', () => {
  it('scores LOW when nothing references the target', () => {
    const result = computeRisk(baseSignals());
    assert.strictEqual(result.level, 'LOW');
    assert.ok(result.reasons.length > 0, 'LOW must still be explained');
  });

  it('scores MEDIUM for test-only references', () => {
    const result = computeRisk(baseSignals({ testReferenceCount: 2 }));
    assert.strictEqual(result.level, 'MEDIUM');
  });

  it('scores MEDIUM for an import with no resolved symbol usage (side-effect/re-export)', () => {
    const result = computeRisk(baseSignals({ directDependentFileCount: 1, directDependentSymbolUsageCount: 0 }));
    assert.strictEqual(result.level, 'MEDIUM');
  });

  it('scores HIGH when a dependent actually uses an exported symbol', () => {
    const result = computeRisk(baseSignals({ directDependentFileCount: 1, directDependentSymbolUsageCount: 1 }));
    assert.strictEqual(result.level, 'HIGH');
  });

  it('scores CRITICAL when dependents meet the configured threshold', () => {
    const result = computeRisk(
      baseSignals({ directDependentFileCount: 10, directDependentSymbolUsageCount: 10, criticalDependentThreshold: 10 })
    );
    assert.strictEqual(result.level, 'CRITICAL');
  });

  it('scores CRITICAL for an entry-point match regardless of dependent count', () => {
    const result = computeRisk(baseSignals({ isEntryPoint: true }));
    assert.strictEqual(result.level, 'CRITICAL');
  });

  it('scores UNKNOWN when references could not be resolved, overriding other signals', () => {
    const result = computeRisk(baseSignals({ isEntryPoint: true, unresolvedReferenceCount: 3 }));
    assert.strictEqual(result.level, 'UNKNOWN');
  });

  it('upgrades a LOW score to MEDIUM and attaches a caveat when dynamic risk is present', () => {
    const result = computeRisk(baseSignals({ hasDynamicRisk: true }));
    assert.strictEqual(result.level, 'MEDIUM');
    assert.ok(result.caveat, 'expected a caveat message when hasDynamicRisk is true');
  });

  it('keeps a HIGH score at HIGH but still attaches the dynamic-risk caveat', () => {
    const result = computeRisk(
      baseSignals({ directDependentFileCount: 1, directDependentSymbolUsageCount: 1, hasDynamicRisk: true })
    );
    assert.strictEqual(result.level, 'HIGH');
    assert.ok(result.caveat);
  });

  it('never returns a level without at least one explanatory reason', () => {
    const levels: Array<Partial<ImpactSignals>> = [
      {},
      { testReferenceCount: 1 },
      { directDependentFileCount: 1, directDependentSymbolUsageCount: 1 },
      { isEntryPoint: true },
      { unresolvedReferenceCount: 1 },
    ];
    for (const overrides of levels) {
      const result = computeRisk(baseSignals(overrides));
      assert.ok(result.reasons.length > 0, `expected reasons for signals ${JSON.stringify(overrides)}`);
    }
  });
});
