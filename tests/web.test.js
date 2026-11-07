const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');
const { test } = require('node:test');

const { createApp } = require('../server');

class MemoryDocumentReference {
    constructor(db, documentPath) {
        this.db = db;
        this.path = documentPath;
        this.id = documentPath.split('/').pop();
    }

    collection(name) {
        return new MemoryCollection(this.db, `${this.path}/${name}`);
    }

    async get() {
        const data = this.db.records.get(this.path);
        return {
            id: this.id,
            exists: Boolean(data),
            data: () => data
        };
    }

    async set(data) {
        this.db.records.set(this.path, data);
    }

    async delete() {
        this.db.records.delete(this.path);
    }
}

class MemoryCollection {
    constructor(db, collectionPath) {
        this.db = db;
        this.path = collectionPath;
        this.maxResults = Infinity;
        this.sortDirection = 'asc';
    }

    doc(id = `message-${++this.db.nextId}`) {
        return new MemoryDocumentReference(this.db, `${this.path}/${id}`);
    }

    orderBy(_field, direction = 'asc') {
        this.sortDirection = direction;
        return this;
    }

    limit(count) {
        this.maxResults = count;
        return this;
    }

    async get() {
        const prefix = `${this.path}/`;
        const records = Array.from(this.db.records.entries())
            .filter(([recordPath]) => recordPath.startsWith(prefix) && !recordPath.slice(prefix.length).includes('/'))
            .map(([recordPath, data]) => ({
                id: recordPath.slice(prefix.length),
                data: () => data,
                ref: new MemoryDocumentReference(this.db, recordPath)
            }));
        records.sort((left, right) => {
            const comparison = left.data().createdAt - right.data().createdAt;
            return this.sortDirection === 'desc' ? -comparison : comparison;
        });
        const docs = records.slice(0, this.maxResults);
        return { docs, empty: docs.length === 0 };
    }
}

class MemoryFirestore {
    constructor() {
        this.records = new Map();
        this.nextId = 0;
    }

    collection(name) {
        return new MemoryCollection(this, name);
    }

    batch() {
        const operations = [];
        return {
            set: (reference, data) => operations.push(() => this.records.set(reference.path, data)),
            delete: (reference) => operations.push(() => this.records.delete(reference.path)),
            commit: async () => operations.forEach((operation) => operation())
        };
    }
}

function createTestServices() {
    const calls = [];
    const auth = {
        async verifySessionCookie(cookie) {
            calls.push(['verifySessionCookie', cookie]);
            if (cookie !== 'valid-session') throw new Error('Invalid session');
            return { uid: 'user-123', email: 'reader@example.test', name: 'Reader' };
        },
        async verifyIdToken(token) {
            calls.push(['verifyIdToken', token]);
            return { uid: 'user-123' };
        },
        async createSessionCookie(token, options) {
            calls.push(['createSessionCookie', token, options]);
            return 'valid-session';
        }
    };
    const db = new MemoryFirestore();
    const oauthClient = {
        generateAuthUrl({ state }) {
            return `https://accounts.google.test/authorize?state=${encodeURIComponent(state)}`;
        },
        async getToken({ code }) {
            calls.push(['getToken', code]);
            return { tokens: { id_token: 'google-id-token' } };
        }
    };
    return { calls, auth, db, oauthClient };
}

async function withServer(run, overrides = {}) {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'simplerag-web-'));
    const services = createTestServices();
    Object.assign(services, overrides);
    const app = createApp({
        ...services,
        firebaseApiKey: 'test-firebase-api-key',
        googleClientId: 'test-client-id',
        googleClientSecret: 'test-client-secret',
        appBaseUrl: 'http://localhost',
        dataDir: tempDir,
        ragFunction: overrides.ragFunction || (async () => ({ answer: 'A helpful answer.' })),
        indexFunction: overrides.indexFunction || (async () => {}),
        fetchFunction:
            overrides.fetchFunction ||
            (async (url, options) => {
                services.calls.push(['firebaseExchange', url, JSON.parse(options.body)]);
                return {
                    ok: true,
                    async json() {
                        return { idToken: 'firebase-id-token' };
                    }
                };
            })
    });
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();

    try {
        await run(`http://127.0.0.1:${address.port}`, services);
    } finally {
        await new Promise((resolve, reject) => {
            server.close((error) => (error ? reject(error) : resolve()));
        });
        await fs.rm(tempDir, { recursive: true, force: true });
    }
}

test('web app exposes health and protects user APIs with a Firebase session cookie', async () => {
    await withServer(async (baseUrl, services) => {
        const health = await fetch(`${baseUrl}/healthz`);
        assert.equal(health.status, 200);
        assert.deepEqual(await health.json(), { status: 'ok' });
        assert.equal(health.headers.get('x-content-type-options'), 'nosniff');

        const page = await fetch(baseUrl);
        assert.match(await page.text(), /Continue with Google/);
        const worker = await fetch(`${baseUrl}/service-worker.js`);
        assert.equal(worker.headers.get('cache-control'), 'no-cache');
        assert.match(await worker.text(), /simplerag-shell-v1/);

        const unauthorized = await fetch(`${baseUrl}/api/me`);
        assert.equal(unauthorized.status, 401);
        assert.equal(unauthorized.headers.get('cache-control'), 'no-store');

        const expired = await fetch(`${baseUrl}/api/me`, {
            headers: { cookie: 'simplerag_session=expired-session' }
        });
        assert.equal(expired.status, 401);
        assert.match(expired.headers.get('set-cookie'), /simplerag_session=;/);

        const authorized = await fetch(`${baseUrl}/api/me`, {
            headers: { cookie: 'simplerag_session=valid-session' }
        });
        assert.equal(authorized.status, 200);
        assert.deepEqual(await authorized.json(), {
            uid: 'user-123',
            name: 'Reader',
            email: 'reader@example.test',
            photoURL: ''
        });

        const logout = await fetch(`${baseUrl}/auth/logout`, { method: 'POST' });
        assert.equal(logout.status, 204);
        assert.match(logout.headers.get('set-cookie'), /simplerag_session=;/);
        assert.deepEqual(services.calls, [
            ['verifySessionCookie', 'expired-session'],
            ['verifySessionCookie', 'valid-session']
        ]);
    });
});

test('Google OAuth exchanges identity with Firebase and sets an HTTP-only session cookie', async () => {
    await withServer(async (baseUrl, services) => {
        const start = await fetch(`${baseUrl}/auth/google`, { redirect: 'manual' });
        assert.equal(start.status, 302);
        assert.equal(start.headers.get('cache-control'), 'no-store');
        const authorization = new URL(start.headers.get('location'));
        const state = authorization.searchParams.get('state');
        const stateCookie = start.headers.get('set-cookie').match(/simplerag_oauth_state=([^;]+)/)[1];

        const callback = await fetch(`${baseUrl}/auth/google/callback?code=google-code&state=${state}`, {
            headers: { cookie: `simplerag_oauth_state=${stateCookie}` },
            redirect: 'manual'
        });
        assert.equal(callback.status, 302);
        assert.equal(callback.headers.get('location'), '/');
        assert.match(callback.headers.get('set-cookie'), /simplerag_session=valid-session/);
        assert.match(callback.headers.get('set-cookie'), /HttpOnly/i);

        const exchange = services.calls.find(([name]) => name === 'firebaseExchange');
        assert.equal(new URL(exchange[1]).searchParams.get('key'), 'test-firebase-api-key');
        assert.equal(exchange[2].postBody, 'id_token=google-id-token&providerId=google.com');
        assert.deepEqual(
            services.calls.filter(([name]) => ['getToken', 'verifyIdToken', 'createSessionCookie'].includes(name)),
            [
                ['getToken', 'google-code'],
                ['verifyIdToken', 'firebase-id-token'],
                ['createSessionCookie', 'firebase-id-token', { expiresIn: 432000000 }]
            ]
        );
    });
});

test('Google OAuth rejects a callback with an invalid state', async () => {
    await withServer(async (baseUrl, services) => {
        const response = await fetch(`${baseUrl}/auth/google/callback?code=google-code&state=wrong`, {
            headers: { cookie: 'simplerag_oauth_state=expected' },
            redirect: 'manual'
        });
        assert.equal(response.status, 400);
        assert.deepEqual(services.calls, []);
    });
});

test('Google OAuth handles provider cancellation, missing state, and missing code', async () => {
    await withServer(async (baseUrl) => {
        const cancelled = await fetch(`${baseUrl}/auth/google/callback?error=access_denied`, { redirect: 'manual' });
        assert.equal(cancelled.status, 302);
        assert.equal(cancelled.headers.get('location'), '/?signin=cancelled');

        const missingState = await fetch(`${baseUrl}/auth/google/callback?code=google-code`, { redirect: 'manual' });
        assert.equal(missingState.status, 400);

        const missingCode = await fetch(`${baseUrl}/auth/google/callback?state=expected`, {
            headers: { cookie: 'simplerag_oauth_state=expected' },
            redirect: 'manual'
        });
        assert.equal(missingCode.status, 400);
    });
});

test('Firebase Auth provider failures return a safe sign-in error', async () => {
    await withServer(
        async (baseUrl) => {
            const start = await fetch(`${baseUrl}/auth/google`, { redirect: 'manual' });
            const state = new URL(start.headers.get('location')).searchParams.get('state');
            const stateCookie = start.headers.get('set-cookie').match(/simplerag_oauth_state=([^;]+)/)[1];
            const response = await fetch(`${baseUrl}/auth/google/callback?code=google-code&state=${state}`, {
                headers: { cookie: `simplerag_oauth_state=${stateCookie}` },
                redirect: 'manual'
            });
            assert.equal(response.status, 302);
            assert.equal(response.headers.get('location'), '/?signin=failed');
        },
        {
            fetchFunction: async () => ({ ok: false, status: 400 })
        }
    );
});

test('document upload, chat history, and deletion are scoped to the signed-in user', async () => {
    const indexedFiles = [];
    const ragQueries = [];
    await withServer(
        async (baseUrl) => {
            const headers = { cookie: 'simplerag_session=valid-session' };
            const form = new FormData();
            form.append(
                'document',
                new Blob(['A short note about growing tomatoes.'], { type: 'text/plain' }),
                'garden.txt'
            );
            const uploaded = await fetch(`${baseUrl}/api/documents`, { method: 'POST', headers, body: form });
            assert.equal(uploaded.status, 201);
            const { document } = await uploaded.json();
            assert.equal(document.name, 'garden.txt');
            assert.equal(document.type, 'txt');
            assert.equal(indexedFiles.length, 1);
            assert.equal(await fs.readFile(indexedFiles[0].filePath, 'utf8'), 'A short note about growing tomatoes.');

            const library = await fetch(`${baseUrl}/api/documents`, { headers });
            assert.equal(library.status, 200);
            assert.deepEqual(
                (await library.json()).documents.map((item) => item.id),
                [document.id]
            );

            const invalidDocument = await fetch(`${baseUrl}/api/documents/not-a-uuid/messages`, { headers });
            assert.equal(invalidDocument.status, 400);
            const missingDocument = await fetch(
                `${baseUrl}/api/documents/01234567-89ab-cdef-0123-456789abcdef/messages`,
                { headers }
            );
            assert.equal(missingDocument.status, 404);

            const invalidMessage = await fetch(`${baseUrl}/api/documents/${document.id}/messages`, {
                method: 'POST',
                headers: { ...headers, 'content-type': 'application/json' },
                body: JSON.stringify({ message: '   ' })
            });
            assert.equal(invalidMessage.status, 400);

            const sendMessage = async (message) =>
                fetch(`${baseUrl}/api/documents/${document.id}/messages`, {
                    method: 'POST',
                    headers: { ...headers, 'content-type': 'application/json' },
                    body: JSON.stringify({ message })
                });
            const firstReply = await sendMessage('How often should I water them?');
            assert.equal(firstReply.status, 200);
            assert.equal((await firstReply.json()).assistantMessage.content, 'A helpful answer.');
            const followupReply = await sendMessage('And when should I harvest?');
            assert.equal(followupReply.status, 200);
            assert.match(ragQueries[1].query, /How often should I water them/);
            assert.match(ragQueries[1].query, /New question: And when should I harvest/);

            const conversation = await fetch(`${baseUrl}/api/documents/${document.id}/messages`, { headers });
            assert.deepEqual(
                (await conversation.json()).messages.map((message) => message.role),
                ['user', 'assistant', 'user', 'assistant']
            );

            const deleteResponse = await fetch(`${baseUrl}/api/documents/${document.id}`, {
                method: 'DELETE',
                headers
            });
            assert.equal(deleteResponse.status, 204);
            await assert.rejects(fs.access(indexedFiles[0].filePath), { code: 'ENOENT' });
            await assert.rejects(fs.access(indexedFiles[0].indexPath), { code: 'ENOENT' });
            assert.deepEqual((await (await fetch(`${baseUrl}/api/documents`, { headers })).json()).documents, []);
        },
        {
            indexFunction: async (filePath, options) => {
                indexedFiles.push({ filePath, options });
                const indexPath = path.join(options.vectorBaseDir, path.basename(filePath, path.extname(filePath)));
                indexedFiles[indexedFiles.length - 1].indexPath = indexPath;
                await fs.mkdir(indexPath, {
                    recursive: true
                });
            },
            ragFunction: async (filePath, query, options) => {
                ragQueries.push({ filePath, query, options });
                return { answer: 'A helpful answer.' };
            }
        }
    );
});

test('document upload rejects unsupported extensions and missing files', async () => {
    await withServer(async (baseUrl) => {
        const headers = { cookie: 'simplerag_session=valid-session' };
        const missing = await fetch(`${baseUrl}/api/documents`, { method: 'POST', headers });
        assert.equal(missing.status, 400);

        const form = new FormData();
        form.append('document', new Blob(['not a PDF']), 'malware.exe');
        const rejected = await fetch(`${baseUrl}/api/documents`, { method: 'POST', headers, body: form });
        assert.equal(rejected.status, 415);
        assert.match((await rejected.json()).error, /Unsupported file type/);
    });
});

test('document upload reports indexing failures without retaining the file', async () => {
    let uploadedFile;
    let indexPath;
    await withServer(
        async (baseUrl) => {
            const form = new FormData();
            form.append('document', new Blob(['index me']), 'notes.md');
            const response = await fetch(`${baseUrl}/api/documents`, {
                method: 'POST',
                headers: { cookie: 'simplerag_session=valid-session' },
                body: form
            });
            assert.equal(response.status, 500);
            assert.deepEqual(await response.json(), {
                error: 'The request could not be completed. Please try again.'
            });
            await assert.rejects(fs.access(uploadedFile), { code: 'ENOENT' });
            await assert.rejects(fs.access(indexPath), { code: 'ENOENT' });
        },
        {
            indexFunction: async (filePath, options) => {
                uploadedFile = filePath;
                indexPath = path.join(options.vectorBaseDir, path.basename(filePath, path.extname(filePath)));
                await fs.mkdir(indexPath, {
                    recursive: true
                });
                throw new Error('embedding provider unavailable');
            }
        }
    );
});

test('web app requires Firebase and OAuth configuration', () => {
    const { auth, db } = createTestServices();
    assert.throws(() => createApp({ auth, db, firebaseApiKey: '', googleClientId: '', googleClientSecret: '' }), {
        message: 'FIREBASE_API_KEY, GOOGLE_CLIENT_ID, and GOOGLE_CLIENT_SECRET must be configured.'
    });
    assert.throws(() => createApp({ firebaseApiKey: 'key' }), {
        message: 'Firebase Auth and Firestore services are required to create the web app.'
    });
});
