import { describe, expect, it } from 'vitest';
import { buildCleanupPlan } from '../src/jobs/cleanupJob';

describe('cleanup job planning', () => {
    it('keeps referenced files and recent uploads out of the deletion plan', () => {
        const nowMs = Date.parse('2026-04-04T00:00:00.000Z');
        const plan = buildCleanupPlan(
            [
                { $id: 'referenced-file', $createdAt: '2026-04-01T00:00:00.000Z' },
                { $id: 'recent-file', $createdAt: '2026-04-03T23:00:00.000Z' },
                { $id: 'orphaned-file', $createdAt: '2026-03-20T00:00:00.000Z' },
            ],
            new Set(['referenced-file']),
            24 * 60 * 60 * 1000,
            nowMs,
        );

        expect(plan.candidates).toEqual(['orphaned-file']);
        expect(plan.referencedCount).toBe(1);
        expect(plan.scannedCount).toBe(3);
        expect(plan.skippedRecentCount).toBe(1);
    });
});
