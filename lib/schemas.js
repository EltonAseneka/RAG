/**
 * @fileoverview Zod schemas for public SimpleRAG API inputs.
 *
 * Every exported entry point parses its arguments through these schemas so that
 * bad input fails fast with a {@link ValidationError} instead of surfacing as an
 * opaque error from deep inside LangChain.
 *
 * @module lib/schemas
 */

const { z } = require('zod');
const { ValidationError } = require('./errors');

const DEFAULT_QUERY = 'Compare B-Trees and LSM Trees according to the book.';
const DEFAULT_CHUNK_SIZE = 1000;
const DEFAULT_CHUNK_OVERLAP = 200;

/**
 * Tuning options shared by documentRag and loadAndIndexDocument.
 * Unknown keys (e.g. injected `llm`, `embeddings`, `loader`) pass through untouched.
 */
const ragOptionsSchema = z
    .object({
        k: z.number().int().positive().optional(),
        chunkSize: z.number().int().positive().optional(),
        chunkOverlap: z.number().int().nonnegative().optional(),
        temperature: z.number().min(0).max(2).optional(),
        maxTokens: z.number().int().positive().optional(),
        modelName: z.string().trim().min(1).optional(),
        provider: z.enum(['openai', 'google']).optional(),
        vectorBaseDir: z.string().trim().min(1).optional(),
        inMemory: z.boolean().optional(),
        verbose: z.boolean().optional(),
        promptTemplate: z
            .string()
            .refine((tpl) => tpl.includes('{context}') && tpl.includes('{input}'), {
                message: 'promptTemplate must contain {context} and {input} placeholders'
            })
            .optional()
    })
    .passthrough()
    .superRefine((opts, ctx) => {
        const size = opts.chunkSize ?? DEFAULT_CHUNK_SIZE;
        const overlap = opts.chunkOverlap ?? DEFAULT_CHUNK_OVERLAP;
        if (overlap >= size) {
            ctx.addIssue({
                code: 'custom',
                path: ['chunkOverlap'],
                message: `chunkOverlap (${overlap}) must be smaller than chunkSize (${size})`
            });
        }
    });

const documentRagSchema = z.object({
    docPath: z.string().trim().min(1),
    query: z.string().trim().min(1).default(DEFAULT_QUERY),
    options: ragOptionsSchema.default({})
});

const indexDocumentSchema = z.object({
    docPath: z.string().trim().min(1),
    options: ragOptionsSchema.default({})
});

const queryMultipleDocumentsSchema = z.object({
    docPaths: z.array(z.string().trim().min(1)).min(1),
    query: z.string().trim().min(1),
    ragFunction: z.function().optional(),
    options: z.record(z.string(), z.any()).default({})
});

const FIELD_MESSAGES = Object.freeze({
    docPath: 'docPath must be a non-empty string.',
    docPaths: 'docPaths must be a non-empty array of file paths.',
    query: 'query must be a non-empty string.'
});

/**
 * Parses input against a schema, converting zod failures into ValidationError.
 *
 * @param {import('zod').ZodTypeAny} schema - Schema to validate against.
 * @param {unknown} input - Raw input.
 * @param {string} name - Entry point name used in fallback messages.
 * @returns {any} Parsed data with defaults applied.
 * @throws {ValidationError} When the input does not satisfy the schema.
 */
function parseSchema(schema, input, name) {
    const result = schema.safeParse(input);
    if (!result.success) {
        const issue = result.error.issues[0];
        const field = issue?.path[0];
        const message =
            FIELD_MESSAGES[field] ||
            (issue && issue.path.length > 0
                ? `Invalid ${name} input at ${issue.path.join('.')}: ${issue.message}`
                : `Invalid ${name} input.`);
        throw new ValidationError(message, { issues: result.error.issues });
    }
    return result.data;
}

function parseDocumentRagInput(docPath, query, options) {
    return parseSchema(documentRagSchema, { docPath, query, options }, 'documentRag');
}

function parseIndexDocumentInput(docPath, options) {
    return parseSchema(indexDocumentSchema, { docPath, options }, 'loadAndIndexDocument');
}

function parseQueryMultipleDocumentsInput(params) {
    return parseSchema(queryMultipleDocumentsSchema, params, 'queryMultipleDocuments');
}

module.exports = {
    DEFAULT_QUERY,
    DEFAULT_CHUNK_SIZE,
    DEFAULT_CHUNK_OVERLAP,
    ragOptionsSchema,
    documentRagSchema,
    indexDocumentSchema,
    queryMultipleDocumentsSchema,
    parseDocumentRagInput,
    parseIndexDocumentInput,
    parseQueryMultipleDocumentsInput
};
