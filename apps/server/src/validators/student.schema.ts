import { z } from 'zod';
import { normalizeStorageProxyUrl } from '../utils/media-access';

export const createStudentSchema = z.object({
    studentId: z.string().trim().min(1, 'Student ID is required'),
    password: z.string().min(6, 'Password must be at least 6 characters').max(16),
    name: z.string().min(2, 'Name must be at least 2 characters').max(256),
    email: z.string().email('Must be a valid email'),
    department: z.string().min(1, 'Department is required'),
    enrollmentYear: z.number().int().min(2000).max(2100),
    phoneNumber: z.string().min(1, 'Phone number is required').max(32),
    address: z.string().min(1, 'Address is required').max(1024),
});

export const bulkCreateStudentSchema = z.object({
    students: z.array(createStudentSchema).min(1, 'At least one student required').max(500, 'Maximum 500 students per batch'),
});

export const updateStudentSchema = z.object({
    department: z.string().min(1).optional(),
    enrollmentYear: z.number().int().min(2000).max(2100).optional(),
    phoneNumber: z.string().max(32).optional(),
    address: z.string().max(1024).optional(),
});

const INTERNAL_STORAGE_PROXY_PATH_REGEX = /^\/api\/v1\/storage\/[^/\s]+\/[^/\s]+\/?$/;

function createStorageUrlField(allowedBuckets?: string[]) {
    return z.string().trim().transform((v) => {
        if (v === '') return v;
        const normalizedInternal = normalizeStorageProxyUrl(v);
        if (INTERNAL_STORAGE_PROXY_PATH_REGEX.test(normalizedInternal)) {
            return normalizedInternal.replace(/\/$/, '');
        }
        if (!/^https?:\/\//i.test(v)) return `https://${v}`;
        return v;
    }).pipe(z.string().refine(
        (v) => v === '' || INTERNAL_STORAGE_PROXY_PATH_REGEX.test(v) || z.string().url().safeParse(v).success,
        { message: 'Must be a valid URL' }
    ).refine(
        (v) => {
            if (v === '' || !allowedBuckets || allowedBuckets.length === 0) return true;
            // For internal storage URLs, validate the bucket is in the allowed list
            const match = v.match(/^\/api\/v1\/storage\/([^/\s]+)\/[^/\s]+$/);
            if (!match) return true; // external URLs are allowed through (validated elsewhere)
            const bucketId = decodeURIComponent(match[1]);
            return allowedBuckets.includes(bucketId);
        },
        { message: 'File is from an unauthorized storage bucket' }
    ));
}

// Generic URL field (for project URLs, repository URLs, etc.) — no bucket restriction
const optionalUrl = createStorageUrlField();

// Profile-picture URL field — only allow the profile photos bucket
const profilePictureUrl = createStorageUrlField([
    process.env.APPWRITE_BUCKET_PROFILE_PHOTOS || 'profilePhoto',
]);

// Certificate URL field — only allow the certificates bucket
const certificateUrl = createStorageUrlField([
    process.env.APPWRITE_BUCKET_CERTIFICATES || 'certificates',
]);

const profileAchievementSchema = z.object({
    title: z.string().trim().min(1, 'Achievement title is required').max(256),
    description: z.string().trim().max(2048).optional().default(''),
    certificateUrl: certificateUrl.default(''),
});

const profileEducationSchema = z.object({
    level: z.string().trim().min(1, 'Education level is required').max(64),
    institution: z.string().trim().max(256).optional().default(''),
    board: z.string().trim().max(128).optional().default(''),
    department: z.string().trim().max(128).optional().default(''),
    marks: z.string().trim().max(32).optional().default(''),
    year: z.string().trim().max(20).optional().default(''),
});

const profileExperienceSchema = z.object({
    title: z.string().trim().min(1, 'Role title is required').max(256),
    company: z.string().trim().min(1, 'Company name is required').max(256),
    description: z.string().trim().max(2048).optional().default(''),
    start: z.string().trim().max(32).optional().default(''),
    end: z.string().trim().max(32).optional().default(''),
    certificateUrl: certificateUrl.default(''),
});

const profileProjectSchema = z.object({
    title: z.string().trim().min(1, 'Project title is required').max(256),
    shortDescription: z.string().trim().max(1024).optional().default(''),
    technologiesUsed: z.array(z.string().trim().min(1).max(128)).max(20).default([]),
    projectUrl: optionalUrl.optional().default(''),
    repositoryUrl: optionalUrl.optional().default(''),
});

export const updateStudentProfileSchema = z.object({
    headline: z.string().trim().max(256).optional().default(''),
    about: z.string().trim().max(2048).optional().default(''),
    city: z.string().trim().max(128).optional().default(''),
    cgpa: z.string().trim().max(16).optional().default(''),
    profilePicture: profilePictureUrl.optional().default(''),
    skills: z.array(z.string().trim().min(1).max(128)).max(25).default([]),
    achievements: z.array(profileAchievementSchema).max(20).default([]),
    education: z.array(profileEducationSchema).max(20).default([]),
    experience: z.array(profileExperienceSchema).max(20).default([]),
    projects: z.array(profileProjectSchema).max(20).default([]),
});

export const uploadStudentProfileAssetSchema = z.object({
    assetType: z.enum(['profile_photo', 'certificate']),
    fileName: z.string().trim().min(1, 'File name is required').max(255),
    fileType: z.string().trim().min(1, 'File type is required').max(120),
    fileBase64: z.string().trim().min(1, 'File payload is required'),
});

export const sendCampusChatMessageSchema = z.object({
    channelId: z.string().trim().min(1, 'Channel ID is required'),
    body: z.string().trim().min(1, 'Message cannot be empty').max(1000),
});

export const createAnnouncementSchema = z.object({
    title: z.string().min(2, 'Title must be at least 2 characters').max(200),
    body: z.string().min(1, 'Body is required').max(5000),
});

export type UpdateStudentSchemaInput = z.infer<typeof updateStudentSchema>;
export type UpdateStudentProfileSchemaInput = z.infer<typeof updateStudentProfileSchema>;
export type UploadStudentProfileAssetSchemaInput = z.infer<typeof uploadStudentProfileAssetSchema>;
export type CreateAnnouncementSchemaInput = z.infer<typeof createAnnouncementSchema>;
export type SendCampusChatMessageSchemaInput = z.infer<typeof sendCampusChatMessageSchema>;
