import { describe, expect, it } from 'vitest';
import {
    buildEditableProfile,
    getProfileInitials,
    normalizeProfilePictureUrl,
    parseJsonArray,
} from './student-profile';

describe('student profile utils', () => {
    it('builds editable profile state from the API payload', () => {
        const profile = buildEditableProfile({
            summary: {
                about: 'Software engineer in training',
                cgpa: '8.7',
                city: 'Pune',
                headline: 'Backend Intern',
                profilePicture: 'https://cloud.appwrite.io/v1/storage/buckets/profilePhoto/files/file-1/view?project=abc',
                skills: ['Node.js', 'TypeScript'],
            },
            achievements: [
                {
                    id: 'achievement-1',
                    title: 'Hackathon Winner',
                    description: 'Won first place',
                    certificateUrl: '/api/v1/storage/certificates/cert-1',
                },
            ],
            education: [],
            experience: [],
            projects: [],
        } as any);

        expect(profile.profilePicture).toBe('/api/v1/storage/profilePhoto/file-1');
        expect(profile.skills).toEqual(['Node.js', 'TypeScript']);
        expect('id' in profile.achievements[0]).toBe(false);
    });

    it('parses JSON array form values safely', () => {
        expect(parseJsonArray<string[]>('[["a"],["b"]]')).toEqual([['a'], ['b']]);
        expect(parseJsonArray<string[]>('not-json')).toEqual([]);
        expect(parseJsonArray<string[]>(null)).toEqual([]);
    });

    it('normalizes profile picture URLs and derives initials', () => {
        expect(normalizeProfilePictureUrl('/api/v1/storage/profilePhoto/file-2')).toBe('/api/v1/storage/profilePhoto/file-2');
        expect(normalizeProfilePictureUrl('https://example.com/photo.png')).toBe('https://example.com/photo.png');
        expect(getProfileInitials('Divya Sharma')).toBe('DS');
        expect(getProfileInitials('')).toBe('CN');
    });
});
