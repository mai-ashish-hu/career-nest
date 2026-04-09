import { describe, it, expect } from 'vitest';

describe('Server health', () => {
    it('runs in Node.js environment', () => {
        expect(typeof process).toBe('object');
    });

    it('process.env is accessible', () => {
        expect(typeof process.env).toBe('object');
    });
});
