export type SentryPortal = 'admin' | 'college' | 'company' | 'student' | 'server';

export interface SentryScopedUser {
    id?: string | null;
    role?: string | null;
    tenantId?: string | null;
    companyId?: string | null;
    department?: string | null;
}

const REDACTED_VALUE = '[REDACTED]';
const SENSITIVE_KEY_PATTERN = /(authorization|password|passwd|pwd|token|secret|cookie|session|jwt|api[-_]?key|set-cookie)/i;
const BEARER_TOKEN_PATTERN = /\bBearer\s+[A-Za-z0-9._-]+\b/gi;

export function firstNonEmptyValue(...values: Array<string | null | undefined>): string | undefined {
    for (const value of values) {
        if (typeof value === 'string' && value.trim() !== '') {
            return value.trim();
        }
    }

    return undefined;
}

export function normalizeSentryEnvironment(value: string | null | undefined): string {
    return firstNonEmptyValue(value)?.toLowerCase() || 'development';
}

function sanitizeString(value: string): string {
    return value.replace(BEARER_TOKEN_PATTERN, REDACTED_VALUE);
}

function sanitizeUnknown(value: unknown): unknown {
    if (Array.isArray(value)) {
        return value.map((entry) => sanitizeUnknown(entry));
    }

    if (!value || typeof value !== 'object') {
        return typeof value === 'string' ? sanitizeString(value) : value;
    }

    const sanitized: Record<string, unknown> = {};

    for (const [key, entry] of Object.entries(value)) {
        if (SENSITIVE_KEY_PATTERN.test(key)) {
            sanitized[key] = REDACTED_VALUE;
            continue;
        }

        sanitized[key] = sanitizeUnknown(entry);
    }

    return sanitized;
}

export function sanitizeSentryPayload<T>(payload: T): T {
    return sanitizeUnknown(payload) as T;
}
