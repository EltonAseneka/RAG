# Changelog

All notable changes to this project are documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres
to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- `documentRag` options are validated with zod (`k`, `chunkSize`, `chunkOverlap`, `temperature`,
  `maxTokens`, `provider`, `inMemory`, `vectorBaseDir`, `promptTemplate`). The `ValidationError` message
  names the offending option.
- `loadAndIndexDocument` validates its input through the same schema.
- `DEFAULT_VECTOR_BASE_DIR` export in `morerag.js`, shared with `rag.js`.
- Tests for the logger, the CLI entry points, and HNSWLib persistence and fallback. Coverage gate
  raised to 90% lines/functions and 80% branches.
- CI matrix for Node.js 20, 22 and 24, a coverage artifact, and a Docker build job.
- `.npmrc`, `.nvmrc`, `engines.node >= 20`, `LICENSE`, `CONTRIBUTING.md` and this changelog.

### Fixed

- A vector directory that holds only the in-memory fallback's JSON metadata is no longer treated as
  a cached HNSWLib index, which used to make the next `documentRag` call crash.
- `batchIndexDocuments` now writes indexes to the `vectorPath` it reports when `baseDir` is given.
- Logger metadata can no longer overwrite the `timestamp`, `level` or `message` record fields.
- `npm ci` works from a fresh clone without `--legacy-peer-deps`.
- The Docker image builds again: native modules compile in a builder stage, and the runtime runs as
  a non-root user.

### Removed

- Unused `readline` npm dependency.
- Stale `README copy.md` and `readme` files, plus tracked generated vector indexes (`vector/`,
  `vector_index/`).

## [1.0.0]

### Added

- Single-document RAG pipeline (`rag.js`) for `.pdf`, `.docx`, `.txt` and `.md` files, using Gemini
  chat, OpenAI or Google embeddings, and HNSWLib vector indexes cached on disk.
- Multi-document querying and batch indexing utilities (`morerag.js`).
- Typed error hierarchy (`lib/errors.js`) and structured logger (`lib/logger.js`).
- Offline `node:test` suite with c8 coverage, ESLint, Prettier, GitHub Actions CI and Dependabot.
