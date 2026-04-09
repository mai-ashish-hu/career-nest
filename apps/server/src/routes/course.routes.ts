import { Router } from 'express';
import { courseController } from '../controllers/course.controller';
import { authMiddleware } from '../middleware/auth.middleware';
import { tenantMiddleware } from '../middleware/tenant.middleware';
import { requireTPOOrAssistant, requireAuthenticated } from '../middleware/role.middleware';
import { requireTenantMatch } from '../middleware/permission.middleware';
import { authenticatedRateLimiter } from '../middleware/rateLimit.middleware';
import { validate } from '../middleware/validate.middleware';
import { parseSectionMultipartForm } from '../middleware/course-section-upload.middleware';
import { createCourseSchema, updateCourseSchema } from '../validators/course.schema';
import { createSectionSchema, updateSectionSchema, reorderSectionsSchema } from '../validators/course-section.schema';
import { sendChatMessageSchema } from '../validators/course-chat.schema';

const router = Router();

// ─── Video Streaming ──────────────────────────────────────────────────────────
// No authMiddleware here — the signed accessToken JWT (12h TTL, tied to fileId
// + tenantId) is the sole auth mechanism so that browser <video> elements and
// Range requests work without needing a session cookie or Authorization header.
router.get('/video/:fileId', courseController.streamVideo);

// All other course routes require authentication + tenant context
router.use(authMiddleware, tenantMiddleware, requireTenantMatch);
router.use(authenticatedRateLimiter);

// ─── Course CRUD ─────────────────────────────────────────────────────────────
router.post('/', requireTPOOrAssistant, validate(createCourseSchema), courseController.create);
router.get('/', requireAuthenticated, courseController.list);
router.get('/:id', requireAuthenticated, courseController.getById);
router.patch('/:id', requireTPOOrAssistant, validate(updateCourseSchema), courseController.update);
router.delete('/:id', requireTPOOrAssistant, courseController.delete);

// ─── Course Sections ─────────────────────────────────────────────────────────
// GET    /courses/:id/sections            — list ordered sections with video URLs
// POST   /courses/:id/sections            — create a new section (supports base64 upload)
// GET    /courses/:id/sections/:sectionId — get a single section
// PATCH  /courses/:id/sections/:sectionId — update section metadata / swap video
// DELETE /courses/:id/sections/:sectionId — delete section + its video file
// PUT    /courses/:id/sections/reorder    — reorder sections in bulk

router.get('/:id/sections', requireAuthenticated, courseController.listSections);
router.post('/:id/sections', requireTPOOrAssistant, parseSectionMultipartForm, validate(createSectionSchema), courseController.createSection);
router.put('/:id/sections/reorder', requireTPOOrAssistant, validate(reorderSectionsSchema), courseController.reorderSections);
router.get('/:id/sections/:sectionId', requireAuthenticated, courseController.getSection);
router.patch('/:id/sections/:sectionId', requireTPOOrAssistant, parseSectionMultipartForm, validate(updateSectionSchema), courseController.updateSection);
router.delete('/:id/sections/:sectionId', requireTPOOrAssistant, courseController.deleteSection);

// ─── Course Chat ────────────────────────────────────────────────────────────
// GET  /courses/:id/chat — list chat messages (polling support via ?after=ISO)
// POST /courses/:id/chat — send a chat message
router.get('/:id/chat', requireAuthenticated, courseController.listChatMessages);
router.post('/:id/chat', requireAuthenticated, validate(sendChatMessageSchema), courseController.sendChatMessage);

export default router;
