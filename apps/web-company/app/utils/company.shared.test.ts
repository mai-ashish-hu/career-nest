import { describe, expect, it, vi } from 'vitest';
import {
    formatJobLevelLabel,
    formatJobTypeLabel,
    formatSalaryDisplay,
    getDaysUntil,
} from './company.shared';

describe('company shared utils', () => {
    it('formats salaries for monthly and annual roles', () => {
        expect(formatSalaryDisplay(0, 'annual')).toBe('Not disclosed');
        expect(formatSalaryDisplay(45000, 'monthly')).toBe('Rs 45,000/mo');
        expect(formatSalaryDisplay(1200000, 'annual')).toBe('Rs 12.0 LPA');
    });

    it('maps known labels and preserves unknown values', () => {
        expect(formatJobLevelLabel('mid')).toBe('Mid-level');
        expect(formatJobTypeLabel('full_time')).toBe('Full-time');
        expect(formatJobTypeLabel('custom')).toBe('custom');
    });

    it('calculates days remaining from the current date', () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-04-04T00:00:00.000Z'));

        expect(getDaysUntil('2026-04-06T00:00:00.000Z')).toBe(2);

        vi.useRealTimers();
    });
});
