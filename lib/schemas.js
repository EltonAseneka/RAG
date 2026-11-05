/**
 * @fileoverview Zod schemas for public SimpleRAG API inputs.
 */

const { z } = require('zod');
const { ValidationError } = require('./errors');

const documentRagSchema = z.object({
    docPath: z.string().trim().min(1),
    query: z.string().trim().min(1).default('Compare B-Trees and LSM Trees according to the book.'),
    options: z.record(z.any()).default({})
});

const queryMultipleDocumentsSchema = z.object({
    docPaths: z.array(z.string().trim().min(1)).min(1),
    query: z.string().trim().min(1),
    ragFunction: z.function().optional(),
    options: z.record(z.any()).default({})
});

function parseSchema(schema, input, name) {
    const result = schema.safeParse(input);
    if (!result.success) {
        const field = result.error.issues[0]?.path[0];
        const messages = {
            docPath: 'docPath must be a non-empty string.',
            docPaths: 'docPaths must be a non-empty array of file paths.',
            query: 'query must be a non-empty string.'
        };
        throw new ValidationError(messages[field] || `Invalid ${name} input.`, {
            issues: result.error.issues,
            message: messages[field]
        });
    }
    return result.data;
}

function parseDocumentRagInput(docPath, query, options) {
    return parseSchema(documentRagSchema, { docPath, query, options }, 'documentRag');
}

function parseQueryMultipleDocumentsInput(params) {
    return parseSchema(queryMultipleDocumentsSchema, params, 'queryMultipleDocuments');
}

module.exports = {
    documentRagSchema,
    queryMultipleDocumentsSchema,
    parseDocumentRagInput,
    parseQueryMultipleDocumentsInput
};
