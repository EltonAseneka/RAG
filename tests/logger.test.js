/**
 * @fileoverview Unit tests for lib/logger.js structured logger.
 */

const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');

const { logger, LOG_LEVELS } = require('../lib/logger');

/**
 * Captures writes to stdout/stderr while `fn` runs synchronously.
 * @param {Function} fn
 * @returns {{stdout: string[], stderr: string[]}}
 */
function capture(fn) {
    const out = { stdout: [], stderr: [] };
    const origOut = process.stdout.write;
    const origErr = process.stderr.write;
    process.stdout.write = (chunk) => {
        out.stdout.push(String(chunk));
        return true;
    };
    process.stderr.write = (chunk) => {
        out.stderr.push(String(chunk));
        return true;
    };
    try {
        fn();
    } finally {
        process.stdout.write = origOut;
        process.stderr.write = origErr;
    }
    return out;
}

describe('lib/logger.js', () => {
    const saved = {};

    beforeEach(() => {
        for (const key of ['LOG_LEVEL', 'LOG_FORMAT', 'NODE_ENV']) {
            saved[key] = process.env[key];
        }
    });

    afterEach(() => {
        for (const [key, value] of Object.entries(saved)) {
            if (value === undefined) {
                delete process.env[key];
            } else {
                process.env[key] = value;
            }
        }
    });

    it('exposes frozen, ordered log levels', () => {
        assert.ok(Object.isFrozen(LOG_LEVELS));
        assert.ok(LOG_LEVELS.silent < LOG_LEVELS.error);
        assert.ok(LOG_LEVELS.error < LOG_LEVELS.warn);
        assert.ok(LOG_LEVELS.warn < LOG_LEVELS.info);
        assert.ok(LOG_LEVELS.info < LOG_LEVELS.debug);
    });

    it('emits nothing when LOG_LEVEL is silent', () => {
        process.env.LOG_LEVEL = 'silent';
        const out = capture(() => {
            logger.error('boom');
            logger.info('hello');
        });
        assert.deepEqual(out, { stdout: [], stderr: [] });
    });

    it('filters messages above the configured threshold', () => {
        process.env.LOG_LEVEL = 'warn';
        process.env.LOG_FORMAT = 'text';
        const out = capture(() => {
            logger.debug('hidden debug');
            logger.info('hidden info');
            logger.warn('visible warn');
        });
        assert.equal(out.stdout.length, 1);
        assert.match(out.stdout[0], /\[WARN\] visible warn/);
    });

    it('treats LOG_LEVEL case-insensitively', () => {
        process.env.LOG_LEVEL = 'DEBUG';
        process.env.LOG_FORMAT = 'text';
        const out = capture(() => logger.debug('dbg'));
        assert.equal(out.stdout.length, 1);
    });

    it('defaults to info outside the test environment when LOG_LEVEL is unset or invalid', () => {
        process.env.NODE_ENV = 'production';
        process.env.LOG_FORMAT = 'text';
        for (const level of [undefined, 'verbose']) {
            if (level === undefined) {
                delete process.env.LOG_LEVEL;
            } else {
                process.env.LOG_LEVEL = level;
            }
            const out = capture(() => {
                logger.debug('hidden');
                logger.info('shown');
            });
            assert.equal(out.stdout.length, 1, `LOG_LEVEL=${level}`);
            assert.match(out.stdout[0], /shown/);
        }
    });

    it('defaults to silent in the test environment when LOG_LEVEL is unset', () => {
        delete process.env.LOG_LEVEL;
        process.env.NODE_ENV = 'test';
        const out = capture(() => logger.error('quiet'));
        assert.deepEqual(out, { stdout: [], stderr: [] });
    });

    it('writes text records with timestamp, level and metadata', () => {
        process.env.LOG_LEVEL = 'info';
        process.env.LOG_FORMAT = 'text';
        const out = capture(() => {
            logger.info('with meta', { docPath: 'a.pdf' });
            logger.info('no meta');
        });
        assert.match(out.stdout[0], /^\[\d{4}-\d{2}-\d{2}T[^\]]+\] \[INFO\] with meta {"docPath":"a.pdf"}\n$/);
        assert.match(out.stdout[1], /\[INFO\] no meta\n$/);
    });

    it('writes JSON records with merged metadata when LOG_FORMAT=json', () => {
        process.env.LOG_LEVEL = 'debug';
        process.env.LOG_FORMAT = 'json';
        const out = capture(() => logger.debug('json record', { chunks: 3 }));
        const record = JSON.parse(out.stdout[0]);
        assert.equal(record.level, 'DEBUG');
        assert.equal(record.message, 'json record');
        assert.equal(record.chunks, 3);
        assert.ok(!Number.isNaN(Date.parse(record.timestamp)));
    });

    it('never lets metadata overwrite the reserved timestamp, level or message fields', () => {
        process.env.LOG_LEVEL = 'info';
        process.env.LOG_FORMAT = 'json';
        const out = capture(() =>
            logger.info('real message', { message: 'meta message', level: 'DEBUG', timestamp: 'bogus', extra: 1 })
        );
        const record = JSON.parse(out.stdout[0]);
        assert.equal(record.message, 'real message');
        assert.equal(record.level, 'INFO');
        assert.notEqual(record.timestamp, 'bogus');
        assert.equal(record.extra, 1);
    });

    it('routes error records to stderr in both formats', () => {
        process.env.LOG_LEVEL = 'error';
        for (const format of ['text', 'json']) {
            process.env.LOG_FORMAT = format;
            const out = capture(() => logger.error('failure', { code: 'X' }));
            assert.equal(out.stdout.length, 0, format);
            assert.equal(out.stderr.length, 1, format);
            assert.match(out.stderr[0], /failure/);
        }
    });
});
