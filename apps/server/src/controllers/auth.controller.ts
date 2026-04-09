import { Request, Response, NextFunction } from 'express';
import { authService } from '../services/auth.service';
import { tokenBlocklist } from '../utils/token-blocklist';
import { sendSuccess, sendMessage } from '../utils/response';

interface RequestWithTokenMeta extends Request {
    tokenMeta?: { jti?: string; exp?: number };
}

export class AuthController {
    async login(req: Request, res: Response, next: NextFunction) {
        try {
            const { email, studentId, password } = req.body;
            const result = await authService.login(email, password, studentId);
            sendSuccess(res, result);
        } catch (error) {
            next(error);
        }
    }

    async logout(req: RequestWithTokenMeta, res: Response, _next: NextFunction) {
        // Revoke the current token so it cannot be reused after logout
        const { jti, exp } = req.tokenMeta ?? {};
        if (jti && exp) {
            const ttl = Math.max(0, exp - Math.floor(Date.now() / 1000));
            await tokenBlocklist.revoke(jti, ttl);
        }
        sendMessage(res, 'Logged out successfully');
    }

    async me(req: Request, res: Response, next: NextFunction) {
        try {
            sendSuccess(res, { user: req.user });
        } catch (error) {
            next(error);
        }
    }

    async changePassword(req: Request, res: Response, next: NextFunction) {
        try {
            const { currentPassword, newPassword } = req.body;
            const result = await authService.changePassword(
                req.user!.$id,
                req.user!.role,
                currentPassword,
                newPassword,
            );
            sendSuccess(res, result);
        } catch (error) {
            next(error);
        }
    }
}

export const authController = new AuthController();
