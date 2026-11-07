# SimpleRAG: Production-Ready Document Retrieval-Augmented Generation

A modular, robust, and well-tested Retrieval-Augmented Generation (RAG) system built with **LangChain**, **Google Gemini**, **OpenAI Embeddings**, and **HNSWLib** on Node.js.

[![CI](https://github.com/EltonAseneka/simplerag/actions/workflows/ci.yml/badge.svg)](https://github.com/EltonAseneka/simplerag/actions/workflows/ci.yml)
[![Node.js Version](https://img.shields.io/badge/node-%3E%3D20-brightgreen.svg)](https://nodejs.org/)
[![License: ISC](https://img.shields.io/badge/License-ISC-blue.svg)](LICENSE)

---

## Architecture Overview

```
                      +-----------------------------+
                      |   Target Document (.pdf,    |
                      |   .docx, .txt, .md)         |
                      +--------------+--------------+
                                     |
                                     v
                      +-----------------------------+
                      | getLoaderForDocument()      |
                      | PDFLoader / Docx / Text     |
                      +--------------+--------------+
                                     |
                                     v
                      +-----------------------------+
                      | loadAndSplitDocument()      |
                      | RecursiveCharacterSplitter  |
                      +--------------+--------------+
                                     |
               +---------------------+---------------------+
               |                                           |
     (Cached on Disk?)                           (First Time Indexing)
               |                                           |
               v                                           v
      +-----------------+                         +-----------------+
      | HNSWLib.load()  |                         | HNSWLib.fromDocs|
      | from ./vector/  |                         | & save to disk  |
      +--------+--------+                         +--------+--------+
               |                                           |
               +---------------------+---------------------+
                                     |
                                     v
                      +-----------------------------+
                      |   HNSWLib Vector Retriever  |
                      +--------------+--------------+
                                     | (Top-k context chunks)
                                     v
                      +-----------------------------+
                      | createStuffDocumentsChain   |
                      | ChatGoogleGenerativeAI (LLM)|
                      +--------------+--------------+
                                     |
                                     v
                      +-----------------------------+
                      |       Synthesized Answer    |
                      |     with Source Context     |
                      +-----------------------------+
```

---

## Features

- **Multi-Format Ingestion**: Supports `.pdf`, `.docx`, `.txt`, and `.md` documents with automatic format detection.
- **Smart Vector Caching**: Automatically computes cross-platform vector store paths. Reuses existing HNSWLib vector indexes on disk to eliminate re-indexing overhead on repeat queries.
- **Provider Agnostic**: Configurable Chat LLMs (Google Gemini, OpenAI) and Embeddings models with automatic fallback.
- **Multi-Document Support (`morerag.js`)**: Batch-indexing across entire folders and cross-document querying with error isolation.
- **Responsive document-chat PWA**: Upload PDF, DOCX, text, and Markdown files, then chat about each document in an installable progressive web app.
- **Backend-only Firebase integration**: Google OAuth, Firebase Auth sessions, and Firestore user data stay in Node.js. Uploaded files and HNSW indexes are isolated per user on server storage.
- **Typed Error Hierarchy (`lib/errors.js`)**: Domain-specific error classes with machine-readable error codes (`DOCUMENT_NOT_FOUND`, `UNSUPPORTED_FORMAT`, `EMBEDDING_PROVIDER_ERROR`, `LLM_PROVIDER_ERROR`, `VECTOR_STORE_ERROR`, `VALIDATION_ERROR`).
- **Structured Logging (`lib/logger.js`)**: Structured logger supporting `DEBUG`, `INFO`, `WARN`, `ERROR` levels and JSON/human formats.
- **Zero Side-Effects on Import**: Safe to require in other projects, scripts, or test runners without triggering unprompted LLM calls or disk writes.
- **100% Offline Test Isolation (`tests/setup.js`)**: Tests run completely offline with mocked embeddings and LLMs, zero API key requirements, and zero token costs.
- **Validated Public API (`lib/schemas.js`)**: Every entry point parses its arguments with `zod` and raises `ValidationError` for bad input, such as an empty path, `k: 0`, or `chunkOverlap >= chunkSize`.
- **Enforced Test Coverage**: `c8` gates CI at >=90% lines/functions and >=80% branches.
- **CI/CD Ready**: GitHub Actions runs audit, lint, and format checks, a Node 20/22/24 test matrix, a coverage gate, and a Docker build. Dependabot handles weekly updates.

---

## Project Structure

```
simplerag/
├── .github/
│   ├── workflows/
│   │   └── ci.yml               # CI: audit/lint/format, Node 20/22/24 tests, coverage, Docker
│   └── dependabot.yml           # Automated weekly dependency updates
├── k8s/
│   └── job.yaml                 # Kubernetes Job, input/vector PVCs, and query configuration
├── public/                      # Responsive PWA frontend, manifest, and service worker
├── server.js                    # Node.js web server, OAuth, uploads, chat API
├── files/                       # Sample documents (.pdf, .docx, etc.)
├── lib/
│   ├── errors.js                # Custom typed error hierarchy
│   ├── firebase-admin.js        # Server-side Firebase Admin initialization
│   ├── logger.js                # Structured logger (JSON & text formats)
│   └── schemas.js               # zod schemas for public API input validation
├── vector/                      # Generated HNSWLib indexes (git-ignored, built on first query)
│   └── vector-db/
├── tests/                       # Comprehensive test suites
│   ├── setup.js                 # Offline deterministic test environment setup
│   ├── cli.test.js              # Subprocess smoke tests for the rag.js / morerag.js CLIs
│   ├── errors.test.js           # Tests for the error hierarchy
│   ├── logger.test.js           # Tests for log levels, formats and stream routing
│   ├── morerag.test.js          # Unit tests for path & multi-doc utils
│   ├── rag.test.js              # Unit and integration tests for RAG pipeline
│   └── schemas.test.js          # Input validation tests for public entry points
├── .env.example                 # Environment variables template
├── .npmrc                       # npm install settings (peer dependency resolution)
├── .nvmrc                       # Pinned Node.js version for development and CI
├── CHANGELOG.md                 # Release history
├── CONTRIBUTING.md              # Development workflow and commit conventions
├── Dockerfile                   # Multi-stage container image
├── eslint.config.js             # ESLint configuration
├── morerag.js                   # Document path utilities & multi-doc operations
├── package.json                 # Project dependencies, devDependencies, and npm scripts
├── rag.js                       # Core RAG pipeline & CLI runner
└── README.md                    # Project documentation
```

---

## Installation & Setup

### 1. Prerequisites

- **Node.js**: v20 or later (the repository pins v20 in `.nvmrc`; run `nvm use` if you use nvm)
- **npm**: v10 or later

### 2. Fresh Clone Installation

```bash
git clone https://github.com/EltonAseneka/simplerag.git
cd simplerag
npm ci          # reproducible install from package-lock.json
npm test        # offline test suite, no API keys required
```

The committed `.npmrc` sets `legacy-peer-deps=true`, because `@langchain/community` declares optional
peer dependencies that pin `zod@3` while this project uses `zod@4`. No extra flags are needed.

### 3. Environment Configuration

Copy `.env.example` to `.env` and provide your API keys:

```bash
cp .env.example .env
```

| Variable                                    | Required                   | Purpose                                                                             |
| ------------------------------------------- | -------------------------- | ----------------------------------------------------------------------------------- |
| `GEMINI_API_KEY` / `GOOGLE_API_KEY`         | Yes (for the Gemini LLM)   | Chat model and Google embeddings                                                    |
| `OPENAI_API_KEY`                            | Only for OpenAI embeddings | When set, OpenAI embeddings are used by default                                     |
| `LOG_LEVEL`                                 | No (default `info`)        | `silent`, `error`, `warn`, `info`, or `debug`                                       |
| `LOG_FORMAT`                                | No (default `text`)        | `text` or `json` (one JSON record per line)                                         |
| `NODE_ENV`                                  | No                         | `test` silences logs by default                                                     |
| `DEBUG_TESTS`                               | No                         | Print test-setup diagnostics                                                        |
| `FIREBASE_API_KEY`                          | Web app                    | Firebase Auth REST exchange                                                         |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Web app                    | Google OAuth client for backend sign-in                                             |
| `GOOGLE_APPLICATION_CREDENTIALS`            | Optional                   | Service-account JSON path; auto-detected if exactly one key is in `serviceaccount/` |
| `FIREBASE_PROJECT_ID`                       | Optional                   | Firebase project override                                                           |
| `APP_BASE_URL`                              | Web app                    | Public origin and OAuth callback URL                                                |
| `SIMPLERAG_DATA_DIR`                        | No (default `data`)        | Persistent local uploads and vector indexes                                         |
| `RAG_EMBEDDING_PROVIDER`                    | No (default `google`)      | Embeddings provider: `google` or `openai`                                           |

### 4. Docker

Build and run the image from the repository root:

```bash
docker build -t simplerag .
docker run --rm simplerag
```

The image is a multi-stage build: native modules (`hnswlib-node`) compile in a builder stage, and
the runtime stage runs as the unprivileged `node` user without dev dependencies. The default command
is an offline smoke test that loads the pipeline and native bindings without calling any provider.

To run a real query, pass your API keys and mount the documents. Mounting a volume at `/app/vector`
keeps generated indexes between runs:

```bash
docker run --rm --env-file .env \
  -v "$PWD/files:/app/files:ro" \
  -v simplerag-vectors:/app/vector \
  simplerag node rag.js /app/files/document.pdf "Your question"
```

### Kubernetes batch query

The manifest in `k8s/job.yaml` deploys SimpleRAG as a one-shot Kubernetes Job. It declares
document and vector-store claims, keeps the query settings in a ConfigMap, and reads provider
credentials from a Kubernetes Secret. The container runs as a non-root user with a read-only root
filesystem; vector data persists in its PVC.

Build the image and make it available to your cluster as `simplerag:1.0.0`. Create the
`simplerag-provider-credentials` Secret in the `simplerag` namespace using your cluster's
approved secret-management workflow. It may contain `GEMINI_API_KEY` or `GOOGLE_API_KEY` for
Google, and `OPENAI_API_KEY` when using OpenAI embeddings. Do not commit credentials to the
manifest. Populate the `simplerag-documents` PVC with a supported document at the path configured
by `DOC_PATH` in the ConfigMap, then run:

```bash
kubectl apply -f k8s/job.yaml
kubectl logs -n simplerag job/simplerag-query -f
```

Change `DOC_PATH` and `QUERY` in the ConfigMap for each query. Delete the previous Job before
recreating it to run a changed query; the completed Job is also removed automatically after one
hour. Vector indexes remain on the `simplerag-vectors` PVC. PVC provisioning requires a default
StorageClass in the cluster.

### Document chat PWA

The Node.js web app serves a responsive, installable PWA and performs all Firebase operations on
the server. Google sign-in uses Firebase Auth's Google provider: the backend completes Google
OAuth, exchanges the Google identity with Firebase Auth's Identity Toolkit API, verifies the
Firebase ID token with the Admin SDK, and keeps the resulting Firebase session in an HTTP-only cookie.
No Firebase client SDK or direct Firebase calls are included in the browser. Firestore stores
each user's document metadata and chat history. Original uploads and their HNSW vector indexes are
stored in per-user directories under `SIMPLERAG_DATA_DIR`; mount persistent storage there in
production. Uploaded files are limited to 25 MB and PDF, DOCX, TXT, and Markdown formats.

The service-account JSON in `serviceaccount/` is ignored by Git. Keep the key private; do not
commit it or paste its contents into chat. Firebase Console setup:

1. Enable **Authentication → Sign-in method → Google**.
2. Create a Google OAuth **Web application** client. Configure the same client ID and secret in
   Firebase Authentication's Google provider settings. Add your app origin as an authorized
   JavaScript origin and `${APP_BASE_URL}/auth/google/callback` as an authorized redirect URI.
3. Configure the Firebase project's Web API key and the same Google OAuth client values in the
   server environment. The Admin service-account key does not replace these OAuth settings.
4. Ensure Firestore is enabled and set the service account's project (or `FIREBASE_PROJECT_ID`).

Set `GOOGLE_APPLICATION_CREDENTIALS` to the service-account path if the directory does not contain
exactly one JSON key. Copy `.env.example` to `.env`, then set the Firebase API key and Google OAuth
client ID/secret. Configure `GEMINI_API_KEY` (or `GOOGLE_API_KEY`) for Gemini chat and Google
embeddings; set `OPENAI_API_KEY` and `RAG_EMBEDDING_PROVIDER=openai` to use OpenAI embeddings.
Keep Firestore's client rules closed to direct access; this application uses the Admin SDK on the
backend, which is not governed by Firebase client security rules.

Run locally:

```bash
npm ci
npm run start:web
```

Open `http://localhost:3000`. For production, serve the app over HTTPS, set `APP_BASE_URL` to the
public HTTPS origin, and mount persistent storage at the configured data directory. The service
worker caches only the public app shell; authentication, chat, and document API responses are
never cached. When containerizing, build the image and run `node server.js`, mount persistent
storage at `/app/data`, and mount the service-account key read-only with
`GOOGLE_APPLICATION_CREDENTIALS` pointing to its in-container path. The default container command
remains the offline smoke test.

---

## Usage

### 1. Command-Line Interface (CLI)

#### Run Single Document RAG

Query any document directly from the command line:

```bash
node rag.js "files/Designing_Data-Intensive_Applications_TH.pdf" "Compare B-Trees and LSM Trees according to the book."
```

If no arguments are provided, it runs a default query on the sample PDF.

#### Run Diagnostics & Path Inspection

Inspect document extensions, vector index destinations, and detect available documents in `files/`:

```bash
node morerag.js
# Or via npm script:
npm run diagnostics
```

---

### 2. Programmatic API

#### Single Document Query (`rag.js`)

```javascript
const { documentRag } = require('./rag');

async function main() {
    const response = await documentRag('files/document.pdf', 'What are the key findings?', {
        k: 4, // retrieve top 4 context chunks
        verbose: true // enable execution logging
    });

    console.log('Answer:', response.answer);
    console.log(`Execution time: ${response.executionTimeMs}ms`);
    console.log(`Retrieved chunks: ${response.context.length}`);
}

main();
```

#### Options and Validation

`documentRag(docPath, query, options)` and `loadAndIndexDocument(docPath, options)` validate their
arguments before doing any work. Invalid input throws a `ValidationError` (`code: 'VALIDATION_ERROR'`)
whose message names the offending field, for example `Invalid documentRag input at options.k: ...`.

| Option                        | Type                   | Default            | Constraint                                     |
| ----------------------------- | ---------------------- | ------------------ | ---------------------------------------------- |
| `k`                           | integer                | `3`                | > 0                                            |
| `chunkSize`                   | integer                | `1000`             | > 0                                            |
| `chunkOverlap`                | integer                | `200`              | >= 0 and smaller than `chunkSize`              |
| `temperature`                 | number                 | `0.3`              | 0 to 2                                         |
| `maxTokens`                   | integer                | `1000`             | > 0                                            |
| `provider`                    | `'openai' \| 'google'` | auto               | Embeddings provider                            |
| `inMemory`                    | boolean                | `false`            | Skip on-disk index persistence                 |
| `vectorBaseDir`               | string                 | `vector/vector-db` | Where indexes are written                      |
| `promptTemplate`              | string                 | built-in           | Must contain `{context}` and `{input}`         |
| `llm`, `embeddings`, `loader` | object                 | –                  | Injected instances (used by the offline tests) |

#### Pre-Indexing Documents

```javascript
const { loadAndIndexDocument } = require('./rag');

async function indexFile() {
    const result = await loadAndIndexDocument('files/handbook.pdf');
    console.log(`Saved ${result.chunkCount} chunks to: ${result.indexPath}`);
}
```

#### Querying Across Multiple Documents (`morerag.js`)

```javascript
const { queryMultipleDocuments } = require('./morerag');

async function queryAll() {
    const results = await queryMultipleDocuments({
        docPaths: ['files/manual_v1.pdf', 'files/manual_v2.docx'],
        query: 'What is the recommended installation procedure?'
    });

    for (const res of results) {
        if (res.success) {
            console.log(`[${res.docPath}]: ${res.answer}`);
        } else {
            console.error(`[${res.docPath}] Failed (${res.errorCode}): ${res.error}`);
        }
    }
}
```

---

## Quality, Testing & CI/CD

### 1. Run Unit & Integration Tests (Offline)

Tests run using Node.js's native test runner (`node:test` and `node:assert/strict`) via `tests/setup.js`. No network access or API keys are required:

```bash
npm test
```

### 2. Run Test Coverage Reporting

Generate statement, function, and branch coverage reports:

```bash
npm run test:coverage
```

### 3. Enforce Coverage Thresholds

Enforces **>=90% lines and functions, >=80% branches** (fails build if coverage drops):

```bash
npm run check-coverage
```

### 4. Code Quality & Linting

Run ESLint:

```bash
npm run lint
# Auto-fix code style issues:
npm run lint:fix
```

### 5. Automated CI Pipeline

On every push and pull request to `main`, `.github/workflows/ci.yml` runs four parallel jobs, each
starting from a clean `npm ci`:

| Job        | What it checks                                                         |
| ---------- | ---------------------------------------------------------------------- |
| `quality`  | `npm audit --audit-level=high`, `npm run lint`, `npm run format:check` |
| `test`     | `npm test` on Node.js 20, 22 and 24                                    |
| `coverage` | `npm run check-coverage`; uploads `coverage/lcov.info` as an artifact  |
| `docker`   | `docker build` followed by the image's offline smoke test              |

---

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for the development workflow, commit conventions and the
checks to run before opening a pull request. Notable changes are recorded in [CHANGELOG.md](CHANGELOG.md).

## License

[ISC](LICENSE)
