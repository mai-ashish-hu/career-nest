/**
 * Validation Utilities
 * 
 * Provides helper functions for consistent validation across the application.
 */

import { ValidationError, ConflictError, NotFoundError } from './errors';
import { z } from 'zod';

/**
 * Validate request data against a Zod schema.
 * Throws ValidationError if validation fails.
 */
export function validateRequest<T>(
    data: unknown,
    schema: z.ZodSchema<T>,
    context?: string
): T {
    try {
        return schema.parse(data);
    } catch (error: any) {
        if (error instanceof z.ZodError) {
            const details = (error as z.ZodError).issues.map((err: any) => ({
                field: err.path.join('.'),
                message: err.message,
                code: err.code,
            }));
            const firstError = (error as z.ZodError).issues[0]?.message || 'Validation failed';
            throw new ValidationError(
                context ? `${context}: ${firstError}` : firstError,
                details
            );
        }
        throw error;
    }
}

/**
 * Assert that a required resource exists.
 * Throws NotFoundError if resource is null/undefined.
 */
export function assertExists<T>(
    resource: T | null | undefined,
    resourceName: string = 'Resource'
): T {
    if (!resource) {
        throw new NotFoundError(resourceName);
    }
    return resource;
}

/**
 * Assert that a condition is true.
 * Throws ConflictError if condition is false.
 */
export function assertCondition(condition: boolean, message: string): void {
    if (!condition) {
        throw new ConflictError(message);
    }
}

/**
 * Validate business rule constraints for interview workflows.
 */
export const interviewValidation = {
    /**
     * Validate that a round can transition to a new status.
     */
    validateRoundStatusTransition(currentStatus: string, newStatus: string): boolean {
        const validTransitions: Record<string, string[]> = {
            planned: ['ready_to_schedule', 'cancelled'],
            ready_to_schedule: ['scheduled', 'cancelled'],
            scheduled: ['active', 'cancelled', 'ready_to_schedule', 'no_show'],
            active: ['feedback_pending', 'completed', 'no_show'],
            feedback_pending: ['completed'],
            completed: [],
            skipped: [],
            cancelled: [],
            no_show: ['ready_to_schedule'],
        };

        const allowed = validTransitions[currentStatus] || [];
        return allowed.includes(newStatus);
    },

    /**
     * Validate that a pipeline can finalize a decision.
     */
    validatePipelineCanFinalizeDecision(status: string): boolean {
        return ['active', 'hold'].includes(status);
    },

    /**
     * Validate that an interview can be scheduled.
     */
    validateCanScheduleInterview(roundStatus: string, previousRoundStatus?: string): boolean {
        // Round must be in planned or ready_to_schedule state
        if (!['planned', 'ready_to_schedule'].includes(roundStatus)) {
            return false;
        }

        // If this is not the first round, previous must be completed with pass
        // This check is done at the service level
        return true;
    },

    /**
     * Validate that an interview can be rescheduled.
     */
    validateCanRescheduleInterview(roundStatus: string): boolean {
        return ['scheduled', 'active'].includes(roundStatus);
    },

    /**
     * Validate that an interview can be cancelled.
     */
    validateCanCancelInterview(roundStatus: string): boolean {
        return ['scheduled', 'active'].includes(roundStatus);
    },

    /**
     * Validate that feedback can be submitted.
     */
    validateCanSubmitFeedback(feedbackStatus: string): boolean {
        return ['draft', 'reopened'].includes(feedbackStatus);
    },

    /**
     * Validate that feedback can be reopened.
     */
    validateCanReopenFeedback(feedbackStatus: string): boolean {
        return feedbackStatus === 'submitted';
    },

    /**
     * Validate that an outcome can be finalized.
     * Requires all feedback to be submitted.
     */
    validateOutcomeCanBeFinalized(roundStatus: string, feedbackComplete: boolean): boolean {
        if (!['feedback_pending', 'active'].includes(roundStatus)) {
            return false;
        }
        return feedbackComplete;
    },
};

/**
 * Validate common HTTP parameters.
 */
export const httpValidation = {
    /**
     * Validate pagination parameters.
     */
    validatePagination(page?: number, limit?: number): { page: number; limit: number } {
        const pageNum = page ?? 1;
        const limitNum = limit ?? 20;

        if (pageNum < 1) {
            throw new ValidationError('Page must be >= 1');
        }
        if (limitNum < 1 || limitNum > 100) {
            throw new ValidationError('Limit must be between 1 and 100');
        }

        return { page: pageNum, limit: limitNum };
    },

    /**
     * Validate ISO date string.
     */
    validateISODate(dateString: string): boolean {
        if (typeof dateString !== 'string') return false;
        try {
            const date = new Date(dateString);
            return !isNaN(date.getTime()) && dateString === date.toISOString();
        } catch {
            return false;
        }
    },

    /**
     * Validate timezone string.
     */
    validateTimezone(tz: string): boolean {
        try {
            // Try to format a date in the given timezone
            new Intl.DateTimeFormat('en-US', { timeZone: tz });
            return true;
        } catch {
            return false;
        }
    },

    /**
     * Validate UUID/ID format.
     */
    validateId(id: string): boolean {
        if (typeof id !== 'string') return false;
        return id.length > 0 && !/\s/.test(id);
    },
};

/**
 * Wrap an async route handler with error handling.
 */
export function asyncHandler(
    handler: (req: any, res: any, next: any) => Promise<any>
) {
    return (req: any, res: any, next: any) => {
        Promise.resolve(handler(req, res, next)).catch(next);
    };
}

/**
 * Create a validated request handler that:
 * 1. Validates request data against a schema
 * 2. Calls the handler function
 * 3. Returns error response if validation/execution fails
 */
export function createValidatedHandler<T>(
    schema: z.ZodSchema<T>,
    handler: (data: T, req: any, res: any) => Promise<any>
) {
    return asyncHandler(async (req: any, res: any, next: any) => {
        try {
            const validatedData = validateRequest(req.body, schema, 'Request validation');
            return handler(validatedData, req, res);
        } catch (error) {
            next(error);
        }
    });
}
