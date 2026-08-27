# helpmycode-core

Open-source (MIT), host-agnostic impact engine for **HelpMyCode**: dependency graph construction,
reference finding, and explainable risk scoring for TypeScript/JavaScript and Python.

This package has no dependency on VS Code or any other editor — it's plain TypeScript, consumed by
the [HelpMyCode VS Code extension](../helpmycode) (and usable standalone).

## Development

```bash
npm install
npm run typecheck   # tsc --noEmit
npm run lint
npm run test        # unit tests, no VS Code required
npm run build        # emits dist/ (compiled JS + .d.ts)
```

## What's here

- `src/analyzer/` — `DependencyGraph`, `RiskEngine`, and the reference/import/symbol analyzers
- `src/languages/` — `LanguageAdapter` interface, plus the TypeScript/JavaScript and Python
  implementations
- `src/cache/` — per-file mtime-based incremental analysis cache
- `src/index.ts` — the package's public API

See `test/fixtures/` for the realistic mini-projects the unit test suite runs against.
