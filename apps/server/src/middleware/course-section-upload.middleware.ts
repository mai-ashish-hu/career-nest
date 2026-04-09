import type { NextFunction, Request, Response } from 'express';
import formidable, { type File as FormidableFile } from 'formidable';
import { ValidationError } from '../utils/errors';

const MAX_MULTIPART_VIDEO_UPLOAD_BYTES = 550 * 1024 * 1024;

function pickFirstField(value: string | string[] | undefined): string | undefined {
    if (Array.isArray(value)) {
        return value[0];
    }

    return value;
}

function pickFirstFile(value: FormidableFile | FormidableFile[] | undefined): FormidableFile | undefined {
    if (Array.isArray(value)) {
        return value[0];
    }

    return value;
}

export function parseSectionMultipartForm(req: Request, _res: Response, next: NextFunction) {
    if (!req.is('multipart/form-data')) {
        next();
        return;
    }

    const form = formidable({
        multiples: false,
        allowEmptyFiles: false,
        maxFiles: 1,
        maxFileSize: MAX_MULTIPART_VIDEO_UPLOAD_BYTES,
        keepExtensions: true,
    });

    form.parse(req, (error, fields, files) => {
        if (error) {
            next(new ValidationError(error.message || 'Invalid multipart upload.'));
            return;
        }

        const uploadedVideoFile = pickFirstFile(files.videoFile) || pickFirstFile(files.video) || pickFirstFile(files.file);

        req.body = {
            ...(pickFirstField(fields.title) !== undefined ? { title: pickFirstField(fields.title) } : {}),
            ...(pickFirstField(fields.description) !== undefined ? { description: pickFirstField(fields.description) } : {}),
            ...(pickFirstField(fields.order) !== undefined ? { order: pickFirstField(fields.order) } : {}),
            ...(pickFirstField(fields.duration) !== undefined ? { duration: pickFirstField(fields.duration) } : {}),
            ...(pickFirstField(fields.videoFileId) !== undefined ? { videoFileId: pickFirstField(fields.videoFileId) } : {}),
            ...(pickFirstField(fields.videoFileName) !== undefined ? { videoFileName: pickFirstField(fields.videoFileName) } : {}),
            ...(pickFirstField(fields.videoFileType) !== undefined ? { videoFileType: pickFirstField(fields.videoFileType) } : {}),
        };

        if (uploadedVideoFile?.filepath) {
            req.uploadedVideoFile = {
                filepath: uploadedVideoFile.filepath,
                originalFilename: uploadedVideoFile.originalFilename || req.body.videoFileName || 'section-video',
                mimetype: uploadedVideoFile.mimetype || req.body.videoFileType || 'application/octet-stream',
                size: uploadedVideoFile.size,
            };
        }

        next();
    });
}
