import { UncertaintyFlag } from '../../analyzer/types';

/**
 * Text-based analogue of UncertaintyDetector.ts for Python: flags eval()/exec() and dynamic
 * module loading (importlib.import_module()/__import__() with a non-literal argument). Same
 * philosophy as the JS/TS detector -- these patterns don't make the file "unsafe", they make the
 * reference set this adapter built untrustworthy, which is why RiskEngine always surfaces a
 * caveat when any of these are present anywhere in the project.
 */
export function scanPythonUncertainty(source: string, filePath: string, displayPath: string): UncertaintyFlag[] {
  const flags: UncertaintyFlag[] = [];
  const lines = source.split('\n');

  lines.forEach((line, idx) => {
    const lineNum = idx + 1;

    if (/\b(eval|exec)\s*\(/.test(line)) {
      flags.push({
        kind: 'eval',
        filePath,
        line: lineNum,
        message: `${displayPath}:${lineNum} — eval()/exec() can reference or execute arbitrary code paths invisibly.`,
      });
    }

    const importlibCall = /importlib\.import_module\s*\(/.test(line);
    const importlibLiteralArg = /importlib\.import_module\s*\(\s*['"]/.test(line);
    if (importlibCall && !importlibLiteralArg) {
      flags.push({
        kind: 'dynamic-import',
        filePath,
        line: lineNum,
        message: `${displayPath}:${lineNum} — importlib.import_module() with a non-literal argument cannot be resolved statically.`,
      });
    }

    const dunderImportCall = /\b__import__\s*\(/.test(line);
    const dunderImportLiteralArg = /\b__import__\s*\(\s*['"]/.test(line);
    if (dunderImportCall && !dunderImportLiteralArg) {
      flags.push({
        kind: 'dynamic-import',
        filePath,
        line: lineNum,
        message: `${displayPath}:${lineNum} — __import__() with a non-literal argument cannot be resolved statically.`,
      });
    }
  });

  return flags;
}
