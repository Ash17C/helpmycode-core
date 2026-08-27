import { Node, SourceFile, SyntaxKind } from 'ts-morph';
import { UncertaintyFlag } from './types';
import { toDisplayPath } from '../utils/pathAliases';

/**
 * Flags the patterns static analysis fundamentally cannot see through: eval, require() with a
 * non-literal argument, and dynamic import() with a non-literal specifier. These don't make the
 * file "safe to delete" or "unsafe to delete" -- they make the analysis itself untrustworthy,
 * which is why RiskEngine treats `hasDynamicRisk` as an override that always surfaces a caveat.
 */
export class UncertaintyDetector {
  constructor(private workspaceRoot: string) {}

  scan(sourceFile: SourceFile): UncertaintyFlag[] {
    const flags: UncertaintyFlag[] = [];
    const filePath = sourceFile.getFilePath();
    const displayPath = toDisplayPath(filePath, this.workspaceRoot);

    for (const call of sourceFile.getDescendantsOfKind(SyntaxKind.CallExpression)) {
      const expression = call.getExpression();
      const line = call.getStartLineNumber();

      if (expression.getKind() === SyntaxKind.ImportKeyword) {
        const [firstArg] = call.getArguments();
        if (!firstArg || !Node.isStringLiteral(firstArg)) {
          flags.push({
            kind: 'dynamic-import',
            filePath,
            line,
            message: `${displayPath}:${line} — dynamic import() with a non-literal specifier. Static analysis cannot follow it.`,
          });
        }
        continue;
      }

      if (Node.isIdentifier(expression)) {
        const name = expression.getText();
        if (name === 'eval') {
          flags.push({
            kind: 'eval',
            filePath,
            line,
            message: `${displayPath}:${line} — eval() can reference or execute arbitrary code paths invisibly.`,
          });
        } else if (name === 'require') {
          const [firstArg] = call.getArguments();
          if (firstArg && !Node.isStringLiteral(firstArg)) {
            flags.push({
              kind: 'require-variable',
              filePath,
              line,
              message: `${displayPath}:${line} — require(variable) cannot be resolved statically.`,
            });
          }
        }
      }
    }

    return flags;
  }
}
