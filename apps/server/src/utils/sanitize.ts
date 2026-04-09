function stripHtml(value: string): string {
    return value
        .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
        .replace(/<style[\s\S]*?>[\s\S]*?<\/style>/gi, '')
        .replace(/<[^>]+>/g, '')
        .replace(/\u0000/g, '');
}

export function sanitizeText(value: unknown): string {
    if (typeof value !== 'string') return '';
    return stripHtml(value).trim();
}

export function sanitizeObject<T>(value: T): T {
    if (typeof value === 'string') {
        return sanitizeText(value) as T;
    }

    if (Array.isArray(value)) {
        return value.map((item) => sanitizeObject(item)) as T;
    }

    if (value && typeof value === 'object') {
        const entries = Object.entries(value as Record<string, unknown>).map(([key, entry]) => [
            key,
            sanitizeObject(entry),
        ]);
        return Object.fromEntries(entries) as T;
    }

    return value;
}
