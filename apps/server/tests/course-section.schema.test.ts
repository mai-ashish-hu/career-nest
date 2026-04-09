import { describe, expect, it } from 'vitest';
import {
    createSectionSchema,
    updateSectionSchema,
} from '../src/validators/course-section.schema';

describe('course-section schema', () => {
    it('coerces multipart form numeric fields into numbers', () => {
        const result = createSectionSchema.parse({
            title: 'Lecture 1',
            description: 'Intro',
            order: '2',
            duration: '15',
            videoFileId: 'video-file-1',
        });

        expect(result.order).toBe(2);
        expect(result.duration).toBe(15);
        expect(result.videoFileId).toBe('video-file-1');
    });

    it('rejects negative ordering values', () => {
        expect(() => createSectionSchema.parse({
            title: 'Lecture 1',
            order: '-1',
            videoFileId: 'video-file-1',
        })).toThrow();
    });

    it('supports metadata-only updates without a replacement upload', () => {
        const result = updateSectionSchema.parse({
            title: 'Updated lecture',
            order: '3',
        });

        expect(result.title).toBe('Updated lecture');
        expect(result.order).toBe(3);
    });
});
