import { ImpactSignals, RiskAssessment, RiskLevel } from './types';

/**
 * Pure, explainable scoring: every signal that moves the needle is echoed back in `reasons`, so
 * the panel's "Why?" popover never has to invent an explanation after the fact. No signal here is
 * a guess -- each one comes directly from graph/reference/uncertainty analysis.
 *
 * `level` is never downgraded to a bare percentage or hidden behind a single word without
 * `reasons` backing it up (spec: never mask uncertainty, never a bare "87% safe").
 */
export function computeRisk(signals: ImpactSignals): RiskAssessment {
  const reasons: string[] = [];
  let level: RiskLevel;

  if (signals.unresolvedReferenceCount > 0) {
    level = 'UNKNOWN';
    reasons.push(
      `${signals.unresolvedReferenceCount} reference(s) could not be resolved by the language service -- ` +
        'the reference set is incomplete.'
    );
  } else if (signals.isEntryPoint) {
    level = 'CRITICAL';
    reasons.push('Matches a package entry point (package.json main/module/bin field, or a root index file).');
  } else if (signals.directDependentFileCount >= signals.criticalDependentThreshold) {
    level = 'CRITICAL';
    reasons.push(
      `${signals.directDependentFileCount} files directly depend on this -- at or above the configured ` +
        `critical threshold (${signals.criticalDependentThreshold}).`
    );
  } else if (signals.directDependentSymbolUsageCount > 0) {
    level = 'HIGH';
    reasons.push(`${signals.directDependentFileCount} file(s) directly reference exported symbols from this.`);
    if (signals.testReferenceCount > 0) {
      reasons.push(`${signals.testReferenceCount} test file(s) also reference it.`);
    }
  } else if (signals.testReferenceCount > 0 || signals.directDependentFileCount > 0) {
    level = 'MEDIUM';
    if (signals.testReferenceCount > 0) {
      reasons.push(`Referenced only by ${signals.testReferenceCount} test file(s), not by application code.`);
    }
    if (signals.directDependentFileCount > 0 && signals.directDependentSymbolUsageCount === 0) {
      reasons.push('Imported by other files, but no direct symbol usage was resolved (side-effect import or re-export).');
    }
  } else {
    level = 'LOW';
    reasons.push('No direct dependents, test references, or in-project symbol usage were found.');
    // Having exports doesn't by itself mean something is "used" -- most files export something.
    // Note it for transparency without letting it override an otherwise-LOW score, since that
    // would make almost every file MEDIUM and erode what LOW means.
    if (signals.isPubliclyExported) {
      reasons.push('It is exported publicly -- if it is meant to be used outside this workspace (e.g. a published package), check for external consumers too.');
    }
  }

  let caveat: string | undefined;
  if (signals.hasDynamicRisk) {
    caveat =
      'This project contains dynamic imports, require(variable), or eval. Static analysis cannot guarantee ' +
      'this reference set is complete -- review manually before deleting.';
    if (level === 'LOW') {
      level = 'MEDIUM';
      reasons.push('Upgraded from LOW: dynamic code patterns elsewhere in the project could reference this without a static import.');
    }
  }

  return { level, reasons, caveat };
}

/** Shared sort order for anything that lists multiple risk-scored entries (project summaries,
 *  Git-changed-file lists, ...): most severe first. */
export function riskRank(level: RiskLevel): number {
  switch (level) {
    case 'CRITICAL': return 4;
    case 'HIGH': return 3;
    case 'MEDIUM': return 2;
    case 'UNKNOWN': return 1;
    case 'LOW': return 0;
  }
}
