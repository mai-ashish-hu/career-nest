import { z } from 'zod';

const MAX_INLINE_VIDEO_BASE64_LENGTH = 30_000_000;

const optionalUrl = z.string().trim().refine(
    (v) => v === '' || z.string().url().safeParse(v).success,
    { message: 'Must be a valid URL' }
);

/** contentLink can be a URL (single link), a JSON array string (multi-link), or empty */
const contentLinkField = z.string().trim().refine(
    (v) => {
        if (v === '') return true;
        // Accept valid URL
        if (z.string().url().safeParse(v).success) return true;
        // Accept JSON array of link objects
        try {
            const parsed = JSON.parse(v);
            return Array.isArray(parsed) && parsed.every((item: any) => typeof item?.url === 'string');
        } catch {
            return false;
        }
    },
    { message: 'Must be a valid URL or JSON array of links' }
);

export const createCourseSchema = z.object({
    name: z.string().min(2, 'Course name must be at least 2 characters').max(200),
    department: z.union([z.string().max(100), z.array(z.string().max(100))]).optional().default(''),
    courseType: z.enum(['video', 'link']).default('link'),
    contentLink: contentLinkField.optional().default(''),
    videoFileId: z.string().max(255).optional().default(''),
    videoFileName: z.string().max(500).optional().default(''),
    videoFileType: z.string().max(120).optional().default(''),
    videoBase64: z.string().max(MAX_INLINE_VIDEO_BASE64_LENGTH).optional().default(''),
    thumbnailUrl: z.union([z.string().url('Must be a valid URL'), z.literal('')]).optional().default(''),
    instructor: z.string().max(255).optional().default(''),
    isPublished: z.boolean().optional().default(true),
});

export const updateCourseSchema = z.object({
    name: z.string().min(2).max(200).optional(),
    department: z.string().max(100).optional(),
    instructor: z.string().max(255).optional(),
    isPublished: z.boolean().optional(),
    contentLink: optionalUrl.optional(),
    thumbnailUrl: z.union([z.string().url(), z.literal('')]).optional(),
});

export type CreateCourseSchemaInput = z.infer<typeof createCourseSchema>;
export type UpdateCourseSchemaInput = z.infer<typeof updateCourseSchema>;
