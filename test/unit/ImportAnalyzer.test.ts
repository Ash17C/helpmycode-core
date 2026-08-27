import * as assert from 'assert';
import { buildFixtureGraph, canonicalFixturePath } from './testUtils';

describe('ImportAnalyzer', () => {
  it('links a simple direct import chain', () => {
    const { graph, project } = buildFixtureGraph('simple-project');
    const util = canonicalFixturePath(project, 'simple-project', 'src/util.ts');
    const service = canonicalFixturePath(project, 'simple-project', 'src/service.ts');
    const index = canonicalFixturePath(project, 'simple-project', 'src/index.ts');

    assert.deepStrictEqual(graph.getDirectDependents(util).map((n) => n.id), [service]);
    assert.deepStrictEqual(graph.getDirectDependents(service).map((n) => n.id), [index]);
    assert.strictEqual(graph.getDirectDependents(index).length, 0, 'index.ts should have no dependents');
  });

  it('does not crash or duplicate edges on circular imports', () => {
    const { graph, project } = buildFixtureGraph('circular-deps');
    const a = canonicalFixturePath(project, 'circular-deps', 'src/a.ts');
    const b = canonicalFixturePath(project, 'circular-deps', 'src/b.ts');

    assert.deepStrictEqual(graph.getDirectDependents(a).map((n) => n.id), [b]);
    assert.deepStrictEqual(graph.getDirectDependents(b).map((n) => n.id), [a]);
    assert.strictEqual(graph.getIndirectPreview(a).length, 0, 'a and b only reference each other -- one hop out returns nothing new');
  });

  it('treats a barrel re-export as a direct edge, and the barrel consumer as indirect', () => {
    const { graph, project } = buildFixtureGraph('barrel-exports');
    const userService = canonicalFixturePath(project, 'barrel-exports', 'src/UserService.ts');
    const barrel = canonicalFixturePath(project, 'barrel-exports', 'src/index.ts');
    const authController = canonicalFixturePath(project, 'barrel-exports', 'src/AuthController.ts');

    assert.deepStrictEqual(graph.getDirectDependents(userService).map((n) => n.id), [barrel]);
    assert.deepStrictEqual(
      graph.getIndirectPreview(userService).map((n) => n.id),
      [authController]
    );
  });

  it('resolves tsconfig path aliases the same as relative imports', () => {
    const { graph, project } = buildFixtureGraph('path-aliases');
    const util = canonicalFixturePath(project, 'path-aliases', 'src/util.ts');
    const consumer = canonicalFixturePath(project, 'path-aliases', 'src/consumer.ts');

    assert.deepStrictEqual(graph.getDirectDependents(util).map((n) => n.id), [consumer]);
  });

  it('parses and links TSX files', () => {
    const { graph, project } = buildFixtureGraph('jsx-tsx');
    const button = canonicalFixturePath(project, 'jsx-tsx', 'src/Button.tsx');
    const app = canonicalFixturePath(project, 'jsx-tsx', 'src/App.tsx');

    assert.deepStrictEqual(graph.getDirectDependents(button).map((n) => n.id), [app]);
  });
});
