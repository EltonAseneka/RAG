# Contributing to SimpleRAG

## Development setup

```bash
git clone https://github.com/EltonAseneka/simplerag.git
cd simplerag
nvm use            # optional: switches to the Node.js version in .nvmrc
npm ci
npm test
```

The test suite runs fully offline. `tests/setup.js` strips provider API keys and silences logging,
and the tests inject mock LLMs and embeddings, so you don't need a `.env` file to contribute.

## Before opening a pull request

Run the same checks CI runs:

```bash
npm run lint           # ESLint
npm run format:check   # Prettier (run `npx prettier --write .` to fix)
npm run check-coverage # tests + coverage gate (>=90% lines/functions, >=80% branches)
npm audit --audit-level=high
```

`package.json` overrides the transitive `glob` and `minimatch` versions used by the lint and
coverage tools to patched releases. Keep these overrides until their upstream dependency ranges
include the fixes.

If you touched the `Dockerfile` or dependencies, also run:

```bash
docker build -t simplerag . && docker run --rm simplerag
```

## Making changes

- **Keep each commit focused.** A commit should contain one fix or feature together with the tests
  that prove it. Don't mix refactors, formatting and behavior changes in the same commit.
- **Write the test first** for bug fixes: add a failing test that reproduces the bug, then fix it.
- **Validate public inputs** through the schemas in `lib/schemas.js`, and throw the typed errors from
  `lib/errors.js` instead of generic `Error`s.
- **Never call real providers in tests.** Inject `llm`, `embeddings` or `loader` through `options`.
- **Update the docs** (`README.md`, `.env.example`, `CHANGELOG.md`) when you change behavior,
  configuration or environment variables.

## Commit messages

This project follows [Conventional Commits](https://www.conventionalcommits.org/):

```
<type>(<optional scope>): <summary in the imperative mood>

<body: what changed and why>
```

Common types: `feat`, `fix`, `test`, `docs`, `refactor`, `ci`, `build`, `chore`.
Scopes usually match a module: `rag`, `morerag`, `schemas`, `logger`, `errors`, `docker`.

## Releases

1. Move the entries under `## [Unreleased]` in `CHANGELOG.md` into a new version section.
2. Bump `version` in `package.json` (`npm version <patch|minor|major> --no-git-tag-version`).
3. Commit as `chore(release): vX.Y.Z`, then tag the commit: `git tag -a vX.Y.Z -m "vX.Y.Z"`.
