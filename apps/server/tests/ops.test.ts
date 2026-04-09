import { describe, expect, it } from 'vitest';
import app from '../src/index';

function getRouteHandler(path: string) {
    const stack = (app as any).router?.stack ?? (app as any)._router?.stack ?? [];
    const layer = stack.find((entry: any) => entry.route?.path === path && entry.route?.methods?.get);
    if (!layer) {
        throw new Error(`Route not found for ${path}`);
    }
    return layer.route.stack[layer.route.stack.length - 1].handle as (
        req: any,
        res: any,
        next?: (error?: unknown) => void,
    ) => Promise<void>;
}

function createResponseMock() {
    return {
        body: undefined as unknown,
        status(code: number) {
            this.statusCode = code;
            return this;
        },
        statusCode: 200,
        json(payload: unknown) {
            this.body = payload;
            return this;
        },
    };
}

describe('operations endpoints', () => {
    it('reports health details', async () => {
        const response = createResponseMock();
        await getRouteHandler('/api/v1/health')({}, response);

        expect([200, 207]).toContain(response.statusCode);
        expect(['healthy', 'degraded']).toContain((response.body as any).status);
        expect((response.body as any).dependencies.redis).toMatchObject({
            status: expect.stringMatching(/^(up|down)$/),
        });
    });

    it('reports readiness', async () => {
        const response = createResponseMock();
        await getRouteHandler('/api/v1/ready')({}, response);

        expect(response.statusCode).toBe(200);
        expect((response.body as any).status).toBe('ready');
        expect(typeof (response.body as any).uptimeSeconds).toBe('number');
    });

    it('exposes metrics in test mode', async () => {
        const response = createResponseMock();
        await getRouteHandler('/api/v1/metrics')(
            { header: () => undefined },
            response,
        );

        expect(response.statusCode).toBe(200);
        expect((response.body as any).process).toMatchObject({
            nodeVersion: expect.any(String),
            pid: expect.any(Number),
            uptimeSeconds: expect.any(Number),
        });
        expect((response.body as any).process.memory.rssBytes).toBeGreaterThan(0);
    });
});
