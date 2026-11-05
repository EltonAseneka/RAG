/**
 * @fileoverview Smoke tests for the `node rag.js` and `node morerag.js` command-line entry points.
 *
 * Each script runs in a child process with provider keys blanked out and the working
 * directory set to a temp folder, so no local .env file can trigger network calls.
 */

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');

const ROOT = path.join(__dirname, '..');

function runScript(script, args, cwd) {
    return spawnSync(process.execPath, [path.join(ROOT, script), ...args], {
        cwd,
        encoding: 'utf-8',
        timeout: 60000,
        env: {
            ...process.env,
            NODE_ENV: 'production',
            LOG_LEVEL: 'info',
            LOG_FORMAT: 'json',
            OPENAI_API_KEY: '',
            GOOGLE_API_KEY: '',
            GEMINI_API_KEY: ''
        }
    });
}

function parseRecords(stream) {
    return stream
        .split('\n')
        .filter((line) => line.startsWith('{'))
        .map((line) => JSON.parse(line));
}

describe('CLI entry points', () => {
    let workDir;

    before(() => {
        workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'simplerag-cli-'));
    });

    after(() => {
        fs.rmSync(workDir, { recursive: true, force: true });
    });

    it('rag.js exits 1 and prints usage when the document does not exist', () => {
        const res = runScript('rag.js', [path.join(workDir, 'missing.pdf')], workDir);
        assert.equal(res.status, 1);
        assert.match(res.stdout, /Usage: node rag\.js <path-to-document> \[question\]/);
        assert.match(res.stderr, /File not found/);
    });

    it('rag.js exits 1 with a typed error code when no provider credentials are set', () => {
        const doc = path.join(workDir, 'notes.txt');
        fs.writeFileSync(doc, 'Some notes to query.');

        const res = runScript('rag.js', [doc, 'What do the notes say?'], workDir);
        assert.equal(res.status, 1);

        const failure = parseRecords(res.stderr).find((r) => r.message === 'Execution failed');
        assert.ok(failure, `expected an "Execution failed" record, got: ${res.stderr}`);
        assert.equal(failure.errorCode, 'EMBEDDING_PROVIDER_ERROR');
    });

    it('morerag.js runs its diagnostics and exits 0', () => {
        const res = runScript('morerag.js', [], workDir);
        assert.equal(res.status, 0, res.stderr);

        const messages = parseRecords(res.stdout).map((r) => r.message);
        assert.ok(messages.includes('=== MoreRAG Diagnostic & Utility Inspection ==='));
        assert.ok(messages.includes('=== Inspection Complete ==='));
    });
});
