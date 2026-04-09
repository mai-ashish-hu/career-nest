import { Role } from '@careernest/shared';

declare global {
    namespace Express {
        interface Request {
            /** Authenticated user info from JWT */
            user?: {
                $id: string;
                email: string;
                name: string;
                role: Role;
                department?: string;
                tenantId?: string | null;
                companyId?: string | null;
            };
            /** Resolved tenant ID for the current request */
            tenantId?: string | null;
            /** Temporary uploaded course-section video file */
            uploadedVideoFile?: {
                filepath: string;
                originalFilename: string;
                mimetype: string;
                size: number;
            };
        }
    }
}

export { };
