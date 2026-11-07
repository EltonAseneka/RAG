#!/usr/bin/env node

require('dotenv').config();

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const express = require('express');
const cookieParser = require('cookie-parser');
const helmet = require('helmet');
const multer = require('multer');
const { OAuth2Client } = require('google-auth-library');
const { logger } = require('./lib/logger');

const ALLOWED_EXTENSIONS = new Set(['.pdf', '.docx', '.txt', '.md']);
const SESSION_COOKIE = 'simplerag_session';
const OAUTH_STATE_COOKIE = 'simplerag_oauth_state';
const SESSION_DURATION_MS = 5 * 24 * 60 * 60 * 1000;
const OAUTH_STATE_DURATION_MS = 5 * 60 * 1000;
const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
const MAX_MESSAGE_LENGTH = 4000;

function createApp(options = {}) {
    const {
        auth,
        db,
        oauthClient,
        firebaseApiKey = process.env.FIREBASE_API_KEY,
        googleClientId = process.env.GOOGLE_CLIENT_ID,
        googleClientSecret = process.env.GOOGLE_CLIENT_SECRET,
        appBaseUrl = process.env.APP_BASE_URL || `http://localhost:${process.env.PORT || 3000}`,
        dataDir = path.resolve(process.env.SIMPLERAG_DATA_DIR || path.join(__dirname, 'data')),
        ragFunction = (...args) => require('./rag').documentRag(...args),
        indexFunction = (...args) => require('./rag').loadAndIndexDocument(...args),
        fetchFunction = globalThis.fetch
    } = options;

    if (!auth || !db) {
        throw new Error('Firebase Auth and Firestore services are required to create the web app.');
    }
    if (!firebaseApiKey || !googleClientId || !googleClientSecret) {
        throw new Error('FIREBASE_API_KEY, GOOGLE_CLIENT_ID, and GOOGLE_CLIENT_SECRET must be configured.');
    }
    if (typeof fetchFunction !== 'function') {
        throw new Error('This Node.js version must provide a global fetch implementation.');
    }

    const baseUrl = new URL(appBaseUrl);
    if (!['http:', 'https:'].includes(baseUrl.protocol)) {
        throw new Error('APP_BASE_URL must use HTTP or HTTPS.');
    }
    const callbackUrl = new URL('/auth/google/callback', baseUrl).toString();
    const googleOAuth =
        oauthClient ||
        new OAuth2Client({
            clientId: googleClientId,
            clientSecret: googleClientSecret,
            redirectUri: callbackUrl
        });
    const uploadRoot = path.join(dataDir, 'uploads');
    const tempRoot = path.join(dataDir, 'tmp');
    const vectorRoot = path.join(dataDir, 'vectors');
    for (const directory of [dataDir, uploadRoot, tempRoot, vectorRoot]) {
        fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
        fs.chmodSync(directory, 0o700);
    }

    const app = express();
    app.disable('x-powered-by');
    if (process.env.TRUST_PROXY === 'true') {
        app.set('trust proxy', 1);
    }
    app.use(
        helmet({
            contentSecurityPolicy: {
                directives: {
                    defaultSrc: ["'self'"],
                    baseUri: ["'self'"],
                    connectSrc: ["'self'"],
                    fontSrc: ["'self'"],
                    formAction: ["'self'"],
                    frameAncestors: ["'none'"],
                    imgSrc: ["'self'", 'data:', 'https://*.googleusercontent.com'],
                    objectSrc: ["'none'"],
                    scriptSrc: ["'self'"],
                    styleSrc: ["'self'"]
                }
            }
        })
    );
    app.use(express.json({ limit: '32kb' }));
    app.use(cookieParser());
    app.use(['/api', '/auth'], (_req, res, next) => {
        res.setHeader('Cache-Control', 'no-store');
        next();
    });

    const secureCookies = baseUrl.protocol === 'https:';
    const cookieOptions = {
        httpOnly: true,
        secure: secureCookies,
        sameSite: 'lax'
    };
    const upload = multer({
        dest: tempRoot,
        limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 },
        fileFilter: (_req, file, callback) => {
            if (!ALLOWED_EXTENSIONS.has(path.extname(file.originalname).toLowerCase())) {
                callback(new Error('Unsupported file type. Upload PDF, DOCX, TXT, or Markdown documents.'));
                return;
            }
            callback(null, true);
        }
    });

    function requireSession(req, res, next) {
        const sessionCookie = req.cookies[SESSION_COOKIE];
        if (!sessionCookie) {
            res.status(401).json({ error: 'Sign in to continue.' });
            return;
        }
        auth.verifySessionCookie(sessionCookie, true)
            .then((user) => {
                req.user = user;
                next();
            })
            .catch(() => {
                res.clearCookie(SESSION_COOKIE, { ...cookieOptions, path: '/' });
                res.status(401).json({ error: 'Your session has expired. Please sign in again.' });
            });
    }

    function getUserDocumentCollection(uid) {
        return db.collection('users').doc(uid).collection('documents');
    }

    function getUserDirectory(uid) {
        return crypto.createHash('sha256').update(uid).digest('hex');
    }

    function getUploadPath(uid, documentId, extension) {
        if (!/^[0-9a-f-]{36}$/i.test(documentId) || !ALLOWED_EXTENSIONS.has(extension)) {
            throw new Error('Invalid document reference.');
        }
        return path.join(uploadRoot, getUserDirectory(uid), `${documentId}${extension}`);
    }

    function requireDocumentId(req, res, next) {
        if (!/^[0-9a-f-]{36}$/i.test(req.params.documentId)) {
            res.status(400).json({ error: 'Invalid document reference.' });
            return;
        }
        next();
    }

    function toIsoDate(value) {
        if (value && typeof value.toDate === 'function') {
            return value.toDate().toISOString();
        }
        if (value instanceof Date) {
            return value.toISOString();
        }
        return typeof value === 'string' ? value : null;
    }

    function serializeDocument(snapshot) {
        const document = snapshot.data();
        return {
            id: snapshot.id,
            name: document.name,
            type: document.type,
            size: document.size,
            createdAt: toIsoDate(document.createdAt)
        };
    }

    function serializeMessage(snapshot) {
        const message = snapshot.data();
        return {
            id: snapshot.id,
            role: message.role,
            content: message.content,
            createdAt: toIsoDate(message.createdAt)
        };
    }

    app.get('/healthz', (_req, res) => {
        res.json({ status: 'ok' });
    });

    app.get('/auth/google', (_req, res, next) => {
        try {
            const state = crypto.randomBytes(32).toString('base64url');
            res.cookie(OAUTH_STATE_COOKIE, state, {
                ...cookieOptions,
                path: '/auth/google/callback',
                maxAge: OAUTH_STATE_DURATION_MS
            });
            const authorizationUrl = googleOAuth.generateAuthUrl({
                access_type: 'online',
                prompt: 'select_account',
                scope: ['openid', 'email', 'profile'],
                state
            });
            res.redirect(authorizationUrl);
        } catch (error) {
            next(error);
        }
    });

    app.get('/auth/google/callback', async (req, res, next) => {
        const stateCookie = req.cookies[OAUTH_STATE_COOKIE];
        res.clearCookie(OAUTH_STATE_COOKIE, { ...cookieOptions, path: '/auth/google/callback' });

        if (req.query.error) {
            res.redirect('/?signin=cancelled');
            return;
        }
        if (
            typeof req.query.state !== 'string' ||
            typeof stateCookie !== 'string' ||
            stateCookie.length !== req.query.state.length ||
            !crypto.timingSafeEqual(Buffer.from(stateCookie), Buffer.from(req.query.state))
        ) {
            res.status(400).send('Sign-in could not be verified. Please try again.');
            return;
        }
        if (typeof req.query.code !== 'string' || !req.query.code) {
            res.status(400).send('Google did not return a sign-in code.');
            return;
        }

        try {
            const { tokens } = await googleOAuth.getToken({
                code: req.query.code,
                redirect_uri: callbackUrl
            });
            if (!tokens.id_token) {
                throw new Error('Google did not return an ID token.');
            }

            const firebaseResponse = await fetchFunction(
                `https://identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=${encodeURIComponent(firebaseApiKey)}`,
                {
                    method: 'POST',
                    headers: { 'content-type': 'application/json' },
                    body: JSON.stringify({
                        postBody: new URLSearchParams({
                            id_token: tokens.id_token,
                            providerId: 'google.com'
                        }).toString(),
                        requestUri: callbackUrl,
                        returnIdpCredential: true,
                        returnSecureToken: true
                    })
                }
            );
            if (!firebaseResponse.ok) {
                logger.warn('Firebase rejected the Google sign-in exchange', { status: firebaseResponse.status });
                res.redirect('/?signin=failed');
                return;
            }
            const firebaseTokens = await firebaseResponse.json();
            await auth.verifyIdToken(firebaseTokens.idToken);
            const session = await auth.createSessionCookie(firebaseTokens.idToken, {
                expiresIn: SESSION_DURATION_MS
            });
            res.cookie(SESSION_COOKIE, session, {
                ...cookieOptions,
                path: '/',
                maxAge: SESSION_DURATION_MS
            });
            res.redirect('/');
        } catch (error) {
            logger.warn('Google sign-in failed', { errorCode: error.code || 'AUTHENTICATION_ERROR' });
            next(error);
        }
    });

    app.post('/auth/logout', (_req, res) => {
        res.clearCookie(SESSION_COOKIE, { ...cookieOptions, path: '/' });
        res.status(204).end();
    });

    app.get('/api/me', requireSession, (req, res) => {
        res.json({
            uid: req.user.uid,
            name: req.user.name || '',
            email: req.user.email || '',
            photoURL: req.user.picture || ''
        });
    });

    app.get('/api/documents', requireSession, async (req, res, next) => {
        try {
            const snapshot = await getUserDocumentCollection(req.user.uid)
                .orderBy('createdAt', 'desc')
                .limit(100)
                .get();
            res.json({ documents: snapshot.docs.map(serializeDocument) });
        } catch (error) {
            next(error);
        }
    });

    app.post('/api/documents', requireSession, upload.single('document'), async (req, res, next) => {
        if (!req.file) {
            res.status(400).json({ error: 'Choose a document to upload.' });
            return;
        }

        const documentId = crypto.randomUUID();
        const extension = path.extname(req.file.originalname).toLowerCase();
        const destination = getUploadPath(req.user.uid, documentId, extension);
        const vectorBaseDir = path.join(vectorRoot, getUserDirectory(req.user.uid));

        try {
            await fs.promises.mkdir(path.dirname(destination), { recursive: true });
            await fs.promises.chmod(path.dirname(destination), 0o700);
            await fs.promises.rename(req.file.path, destination);
            await fs.promises.chmod(destination, 0o600);
            await fs.promises.mkdir(vectorBaseDir, { recursive: true, mode: 0o700 });
            await fs.promises.chmod(vectorBaseDir, 0o700);
            const ragOptions = { vectorBaseDir };
            if (process.env.RAG_EMBEDDING_PROVIDER) {
                ragOptions.provider = process.env.RAG_EMBEDDING_PROVIDER;
            }
            await indexFunction(destination, ragOptions);

            const document = {
                name: path.basename(req.file.originalname).slice(0, 255),
                type: extension.slice(1),
                size: req.file.size,
                storageName: `${documentId}${extension}`,
                createdAt: new Date()
            };
            await getUserDocumentCollection(req.user.uid).doc(documentId).set(document);
            res.status(201).json({
                document: {
                    id: documentId,
                    name: document.name,
                    type: document.type,
                    size: document.size,
                    createdAt: toIsoDate(document.createdAt)
                }
            });
        } catch (error) {
            await Promise.all([
                fs.promises.rm(req.file.path, { force: true }),
                fs.promises.rm(destination, { force: true }),
                fs.promises.rm(path.join(vectorBaseDir, path.basename(destination, extension)), {
                    recursive: true,
                    force: true
                })
            ]);
            next(error);
        }
    });

    app.get('/api/documents/:documentId/messages', requireSession, requireDocumentId, async (req, res, next) => {
        try {
            const documentRef = getUserDocumentCollection(req.user.uid).doc(req.params.documentId);
            if (!(await documentRef.get()).exists) {
                res.status(404).json({ error: 'Document not found.' });
                return;
            }
            const snapshot = await documentRef.collection('messages').orderBy('createdAt', 'asc').limit(200).get();
            res.json({ messages: snapshot.docs.map(serializeMessage) });
        } catch (error) {
            next(error);
        }
    });

    app.post('/api/documents/:documentId/messages', requireSession, requireDocumentId, async (req, res, next) => {
        const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
        if (!message || message.length > MAX_MESSAGE_LENGTH) {
            res.status(400).json({ error: `Message must contain 1 to ${MAX_MESSAGE_LENGTH} characters.` });
            return;
        }

        try {
            const documentRef = getUserDocumentCollection(req.user.uid).doc(req.params.documentId);
            const documentSnapshot = await documentRef.get();
            if (!documentSnapshot.exists) {
                res.status(404).json({ error: 'Document not found.' });
                return;
            }
            const document = documentSnapshot.data();
            const extension = `.${document.type}`;
            const documentPath = getUploadPath(req.user.uid, req.params.documentId, extension);
            const ragOptions = {
                vectorBaseDir: path.join(vectorRoot, getUserDirectory(req.user.uid))
            };
            if (process.env.RAG_EMBEDDING_PROVIDER) {
                ragOptions.provider = process.env.RAG_EMBEDDING_PROVIDER;
            }
            const messages = documentRef.collection('messages');
            const historySnapshot = await messages.orderBy('createdAt', 'desc').limit(20).get();
            const history = historySnapshot.docs.map((snapshot) => snapshot.data()).reverse();
            const ragQuery = history.length
                ? `Conversation so far:\n${history
                      .map((entry) => `${entry.role === 'assistant' ? 'Assistant' : 'User'}: ${entry.content}`)
                      .join('\n')}\n\nNew question: ${message}`
                : message;
            const result = await ragFunction(documentPath, ragQuery, ragOptions);
            const batch = db.batch();
            const createdAt = new Date();
            const userMessageRef = messages.doc();
            const assistantMessageRef = messages.doc();
            batch.set(userMessageRef, { role: 'user', content: message, createdAt });
            batch.set(assistantMessageRef, {
                role: 'assistant',
                content: result.answer,
                createdAt: new Date(createdAt.getTime() + 1)
            });
            await batch.commit();
            res.json({
                userMessage: serializeMessage({
                    id: userMessageRef.id,
                    data: () => ({ role: 'user', content: message, createdAt })
                }),
                assistantMessage: serializeMessage({
                    id: assistantMessageRef.id,
                    data: () => ({
                        role: 'assistant',
                        content: result.answer,
                        createdAt: new Date(createdAt.getTime() + 1)
                    })
                })
            });
        } catch (error) {
            next(error);
        }
    });

    app.delete('/api/documents/:documentId', requireSession, requireDocumentId, async (req, res, next) => {
        try {
            const documents = getUserDocumentCollection(req.user.uid);
            const documentRef = documents.doc(req.params.documentId);
            const snapshot = await documentRef.get();
            if (!snapshot.exists) {
                res.status(404).json({ error: 'Document not found.' });
                return;
            }
            const document = snapshot.data();
            const extension = `.${document.type}`;
            const filePath = getUploadPath(req.user.uid, req.params.documentId, extension);
            const vectorBaseDir = path.join(vectorRoot, getUserDirectory(req.user.uid));
            const vectorPath = path.join(vectorBaseDir, path.basename(filePath, extension));
            const messages = documentRef.collection('messages');
            let remaining = await messages.limit(400).get();
            while (!remaining.empty) {
                const batch = db.batch();
                for (const message of remaining.docs) {
                    batch.delete(message.ref);
                }
                await batch.commit();
                remaining = await messages.limit(400).get();
            }
            await documentRef.delete();
            await Promise.all([
                fs.promises.rm(filePath, { force: true }),
                fs.promises.rm(vectorPath, { recursive: true, force: true })
            ]);
            res.status(204).end();
        } catch (error) {
            next(error);
        }
    });

    app.get('/service-worker.js', (_req, res) => {
        res.setHeader('Cache-Control', 'no-cache');
        res.sendFile(path.join(__dirname, 'public', 'service-worker.js'));
    });
    app.use(express.static(path.join(__dirname, 'public'), { index: 'index.html', maxAge: '1h' }));

    app.use((error, _req, res, _next) => {
        if (res.headersSent) {
            return;
        }
        if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
            res.status(413).json({ error: 'Files must be 25 MB or smaller.' });
            return;
        }
        if (error.type === 'entity.too.large') {
            res.status(413).json({ error: 'The request is too large.' });
            return;
        }
        if (error.message && error.message.startsWith('Unsupported file type.')) {
            res.status(415).json({ error: error.message });
            return;
        }
        logger.error('Web request failed', { errorCode: error.code || 'REQUEST_FAILED' });
        res.status(500).json({ error: 'The request could not be completed. Please try again.' });
    });

    return app;
}

async function startServer() {
    const { getFirebaseServices } = require('./lib/firebase-admin');
    const { auth, db } = getFirebaseServices();
    const app = createApp({ auth, db });
    const port = Number(process.env.PORT || 3000);
    const host = process.env.HOST || '0.0.0.0';
    app.listen(port, host, () => {
        logger.info('SimpleRAG web app listening', { host, port });
    });
}

if (require.main === module) {
    startServer().catch((error) => {
        const safeError = error.message.startsWith('FIREBASE_API_KEY, GOOGLE_CLIENT_ID, and GOOGLE_CLIENT_SECRET')
            ? error.message
            : error.message.startsWith('Set GOOGLE_APPLICATION_CREDENTIALS')
              ? error.message
              : 'Firebase startup failed. Check the service-account path, JSON validity, and Firebase project configuration.';
        logger.error('SimpleRAG web app failed to start', {
            errorCode: error.code || 'STARTUP_FAILED',
            error: safeError
        });
        process.exitCode = 1;
    });
}

module.exports = { createApp };
