import { z } from 'zod';

const DEGREE_OPTIONS = ['BE', 'BTech', 'ME', 'MTech', 'BCA', 'MCA', 'BSc', 'MSc', 'MBA', 'BBA', 'Other'] as const;
export const createApplicationSchema = z.object({
    driveId: z.string().min(1, 'Drive ID is required'),
    phoneNumber: z.string().min(10, 'Enter a valid phone number').max(15),
    currentCity: z.string().min(1, 'City is required').max(100),
    degree: z.enum(DEGREE_OPTIONS, { error: 'Select a valid degree' }),
    branch: z.string().min(1, 'Branch is required').max(100),
    academicYear: z.number().int().min(1).max(5, 'Select a valid year'),
    graduationYear: z.number().int().min(2020).max(2035, 'Enter a valid graduation year'),
    cgpa: z.string().max(16).optional(),
    hasBacklogs: z.boolean(),
    backlogCount: z.number().int().min(0).max(50),
    skills: z.array(z.string().max(2048)).optional(),
    coverLetter: z.string().max(4096).optional(),
    resumeFileId: z.string().max(64).optional(),
    agreedToTerms: z.literal(true, { error: 'You must agree to the terms to submit' }),
    projects: z.array(z.object({
        title: z.string().min(1).max(200),
        description: z.string().max(2000).optional().default(''),
        technologies: z.string().max(500).optional().default(''),
        projectLink: z.string().max(500).optional().default(''),
    })).optional(),
    achievements: z.array(z.object({
        title: z.string().min(1).max(200),
        description: z.string().max(2000).optional().default(''),
        date: z.string().max(50).optional().default(''),
    })).optional(),
    experiences: z.array(z.object({
        companyName: z.string().min(1).max(200),
        role: z.string().min(1).max(200),
        description: z.string().max(2000).optional().default(''),
        startDate: z.string().max(50).optional().default(''),
        endDate: z.string().max(50).optional().default(''),
    })).optional(),
});

export const updateApplicationStageSchema = z.object({
    stage: z.enum([
        'under_review',
        'shortlisted',
        'interview_scheduled',
        'selected',
        'rejected',
    ]),
});

export type CreateApplicationSchemaInput = z.infer<typeof createApplicationSchema>;
export type UpdateApplicationStageSchemaInput = z.infer<typeof updateApplicationStageSchema>;
