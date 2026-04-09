import { Router } from 'express';
import { authMiddleware } from '../middleware/auth.middleware';
import { tenantMiddleware } from '../middleware/tenant.middleware';
import { requireTenantMatch } from '../middleware/permission.middleware';
import { requireTPOOrAssistant } from '../middleware/role.middleware';
import { campusChatService } from '../services/campus-chat.service';
import { sendCreated, sendSuccess } from '../utils/response';

const router = Router();

router.use(authMiddleware, tenantMiddleware, requireTenantMatch, requireTPOOrAssistant);

router.get('/channels', async (req, res, next) => {
    try {
        const channels = await campusChatService.listChannelsAdmin(req.tenantId!);
        sendSuccess(res, channels);
    } catch (error) {
        next(error);
    }
});

router.get('/messages', async (req, res, next) => {
    try {
        const messages = await campusChatService.listMessagesAdmin(
            req.tenantId!,
            String(req.query.channelId || ''),
        );
        sendSuccess(res, messages);
    } catch (error) {
        next(error);
    }
});

router.post('/channels', async (req, res, next) => {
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
});

export default router;
