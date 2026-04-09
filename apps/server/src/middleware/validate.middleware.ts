import { Request, Response, NextFunction } from 'express';
import { ZodType, ZodError } from 'zod';
import { ValidationError } from '../utils/errors';
import { sanitizeObject } from '../utils/sanitize';

/**
 * Validation middleware factory: Validates request body against a Zod schema.
 * @param schema - Zod schema to validate against
 */
export function validate(schema: ZodType) {
    return (req: Request, _res: Response, next: NextFunction): void => {
        try {
            const result = schema.safeParse(req.body);

            if (!result.success) {
                const errors = result.error.issues.map((issue: ZodError['issues'][0]) => ({
                    field: issue.path.join('.'),
                    message: issue.message,
                }));

                throw new ValidationError('Validation failed', errors);
            }

            // Replace body with parsed, sanitized data (XSS prevention)
            req.body = typeof result.data === 'object' && result.data !== null
                ? sanitizeObject(result.data)
                : result.data;
            next();
        } catch (error) {
            next(error);
        }
    };
}

/**
 * Validates query parameters against a Zod schema
 */
export function validateQuery(schema: ZodType) {
    return (req: Request, _res: Response, next: NextFunction): void => {
        try {
            const result = schema.safeParse(req.query);

            if (!result.success) {
                const errors = result.error.issues.map((issue: ZodError['issues'][0]) => ({
                    field: issue.path.join('.'),
                    message: issue.message,
                }));

                throw new ValidationError('Query parameter validation failed', errors);
            }

            req.query = result.data as typeof req.query;
            next();
        } catch (error) {
            next(error);
        }
    };
}
