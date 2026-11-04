/**
 * @fileoverview Public API input validation tests.
 */

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { documentRag } = require('../rag');
const { queryMultipleDocuments } = require('../morerag');
const { ValidationError } = require('../lib/errors');

describe('Public API input validation', () => {
    it('documentRag rejects an empty document path with a ValidationError', async () => {
        await assert.rejects(
            () => documentRag('', 'A question'),
            (err) => err instanceof ValidationError && err.code === 'VALIDATION_ERROR'
        );
    });

    it('documentRag rejects a non-string query with a ValidationError', async () => {
        await assert.rejects(
            () => documentRag('document.txt', 42),
            (err) => err instanceof ValidationError && err.code === 'VALIDATION_ERROR'
        );
    });

    it('queryMultipleDocuments rejects missing parameters with a ValidationError', async () => {
        await assert.rejects(
            () => queryMultipleDocuments(),
            (err) => err instanceof ValidationError && err.code === 'VALIDATION_ERROR'
        );
    });

    it('queryMultipleDocuments rejects invalid document paths with a ValidationError', async () => {
        await assert.rejects(
            () => queryMultipleDocuments({ docPaths: [''], query: 'A question' }),
            (err) => err instanceof ValidationError && err.code === 'VALIDATION_ERROR'
        );
    });
});
