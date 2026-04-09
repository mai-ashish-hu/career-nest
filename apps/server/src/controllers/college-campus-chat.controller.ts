import { NextFunction, Request, Response } from 'express';
import { sendCreated, sendSuccess } from '../utils/response';
import { campusChatService } from '../services/campus-chat.service';

export class CollegeCampusChatController {
    async listChannels(req: Request, res: Response, next: NextFunction) {
        try {
            const channels = await campusChatService.listChannelsAdmin(req.tenantId!);
            sendSuccess(res, channels);
        } catch (error) {
            next(error);
        }
    }

    async listMessages(req: Request, res: Response, next: NextFunction) {
        try {
            const channelId = String(req.query.channelId || '');
            const messages = await campusChatService.listMessagesAdmin(req.tenantId!, channelId);
            sendSuccess(res, messages);
        } catch (error) {
            next(error);
        }
    }

    async createChannel(req: Request, res: Response, next: NextFunction) {
        try {
            const channel = await campusChatService.createChannel(req.tenantId!, {
                name: String(req.body.name || ''),
                slug: String(req.body.slug || req.body.name || ''),
                description: String(req.body.description || ''),
            });
            sendCreated(res, channel);
        } catch (error) {
            next(error);
        }
    }
}

export const collegeCampusChatController = new CollegeCampusChatController();
