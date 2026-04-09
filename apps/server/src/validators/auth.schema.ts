import { z } from 'zod';

export const loginSchema = z.object({
    email: z.string().email('Invalid email address').optional(),
    studentId: z.string().trim().min(1, 'Student ID is required').optional(),
    password: z.string().min(6, 'Password must be at least 6 characters'),
}).superRefine((data, ctx) => {
    if (!data.email && !data.studentId) {
        ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['email'],
            message: 'Either email or studentId is required',
        });
    }
});

export const changePasswordSchema = z.object({
    currentPassword: z.string().min(1, 'Current password is required'),
    newPassword: z.string().min(8, 'New password must be at least 8 characters'),
});

export type LoginInput = z.infer<typeof loginSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
