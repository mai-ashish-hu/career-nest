import { z } from 'zod';

const MAX_INLINE_VIDEO_BASE64_LENGTH = 800_000_000;

export const createSectionSchema = z.object({
    title: z.string().trim().min(1, 'Section title is required').max(255),
    description: z.string().trim().max(4000).optional().default(''),
    order: z.coerce.number().int().min(0).optional().default(0),
    duration: z.coerce.number().int().min(0).optional().default(0),
    videoFileId: z.string().trim().max(255).optional().default(''),
    videoFileName: z.string().trim().max(500).optional().default(''),
    videoFileType: z.string().trim().max(120).optional().default(''),
    videoBase64: z.string().max(MAX_INLINE_VIDEO_BASE64_LENGTH).optional().default(''),
});

export const updateSectionSchema = z.object({
    title: z.string().trim().min(1).max(255).optional(),
    description: z.string().trim().max(4000).optional(),
    order: z.coerce.number().int().min(0).optional(),
    duration: z.coerce.number().int().min(0).optional(),
    videoFileId: z.string().trim().max(255).optional(),
    videoFileName: z.string().trim().max(500).optional(),
    videoFileType: z.string().trim().max(120).optional(),
    videoBase64: z.string().max(MAX_INLINE_VIDEO_BASE64_LENGTH).optional(),
});

export const reorderSectionsSchema = z.object({
    sections: z.array(z.object({
        sectionId: z.string().trim().min(1, 'Section ID is required'),
        order: z.number().int().min(0),
    })).min(1, 'At least one section is required').max(500),
});

export type CreateSectionInput = z.infer<typeof createSectionSchema>;
export type UpdateSectionInput = z.infer<typeof updateSectionSchema>;
export type ReorderSectionsInput = z.infer<typeof reorderSectionsSchema>;
