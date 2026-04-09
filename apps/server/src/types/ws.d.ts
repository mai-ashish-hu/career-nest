import type { WebSocket } from 'ws';

declare module 'express-serve-static-core' {
    interface Request {
        ws?: WebSocket;
    }
}

export {};
