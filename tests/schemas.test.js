/**
 * @fileoverview Public API input validation tests.
 */

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { documentRag } = require('../rag');
const { queryMultipleDocuments } = require('../morerag');
const { ValidationError } = require('../lib/errors');
const { parseDocumentRagInput } = require('../lib/schemas');

const isValidationError = (err) => err instanceof ValidationError && err.code === 'VALIDATION_ERROR';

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

    for (const [label, options] of [
        ['k of zero', { k: 0 }],
        ['fractional k', { k: 1.5 }],
        ['negative chunkSize', { chunkSize: -10 }],
        ['negative chunkOverlap', { chunkOverlap: -1 }],
        ['chunkOverlap not smaller than chunkSize', { chunkSize: 100, chunkOverlap: 100 }],
        ['temperature above 2', { temperature: 3 }],
        ['non-boolean inMemory', { inMemory: 'yes' }],
        ['unknown embeddings provider', { provider: 'cohere' }],
        ['prompt template without placeholders', { promptTemplate: 'Answer the question.' }]
    ]) {
        it(`documentRag options reject ${label}`, () => {
            assert.throws(() => parseDocumentRagInput('doc.txt', 'question', options), isValidationError);
        });
    }

    it('reports the offending option path in the error message', () => {
        assert.throws(
            () => parseDocumentRagInput('doc.txt', 'question', { k: -1 }),
            (err) => isValidationError(err) && /options\.k/.test(err.message)
        );
    });

    it('accepts valid tuning options and preserves injected dependencies', () => {
        const llm = { invoke: async () => 'ok' };
        const parsed = parseDocumentRagInput('doc.txt', 'question', {
            k: 4,
            chunkSize: 500,
            chunkOverlap: 50,
            temperature: 0,
            inMemory: true,
            provider: 'openai',
            promptTemplate: 'Context: {context}\nQ: {input}',
            llm
        });
        assert.equal(parsed.options.k, 4);
        assert.equal(parsed.options.llm, llm);
    });

    it('applies defaults for an omitted query and options', () => {
        const parsed = parseDocumentRagInput('doc.txt', undefined, undefined);
        assert.equal(typeof parsed.query, 'string');
        assert.ok(parsed.query.length > 0);
        assert.deepEqual(parsed.options, {});
    });
});
