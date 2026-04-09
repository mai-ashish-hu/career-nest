import { randomUUID } from 'crypto';
import Ably from 'ably';
import { env } from '../config/env';

export interface InterviewSignalEvent {
    id: string;
    $id: string;
    roomId: string;
    senderId: string;
    senderName: string;
    receiverId: string;
    type: string;
    payload: string;
    createdAt: string;
    $createdAt: string;
}

let ablyRest: Ably.Rest | null = null;

function getAblyClient(): Ably.Rest {
    if (!ablyRest) {
        ablyRest = new Ably.Rest({ key: env.ABLY_API_KEY });
    }
    return ablyRest;
}

export function getInterviewChannelName(roomId: string): string {
    return `interview:${roomId}`;
}

export async function publishInterviewSignal(input: {
    roomId: string;
    senderId: string;
    senderName?: string;
    receiverId?: string;
    type: string;
    payload: unknown;
}): Promise<void> {
    if (!env.ABLY_API_KEY) return;

    const now = new Date();
    const id = randomUUID();
    const createdAt = now.toISOString();
    const payload = typeof input.payload === 'string'
        ? input.payload
        : JSON.stringify(input.payload ?? {});

    const event: InterviewSignalEvent = {
        id,
        $id: id,
        roomId: input.roomId,
        senderId: input.senderId,
        senderName: input.senderName || 'System',
        receiverId: input.receiverId || 'broadcast',
        type: input.type,
        payload,
        createdAt,
        $createdAt: createdAt,
    };

    const client = getAblyClient();
    const channel = client.channels.get(getInterviewChannelName(input.roomId));
    await channel.publish(input.type, event);
}

export async function generateAblyTokenRequest(roomId: string, userId: string): Promise<object> {
    const client = getAblyClient();
    const tokenRequest = await client.auth.createTokenRequest({
        clientId: userId,
        capability: {
            [getInterviewChannelName(roomId)]: ['publish', 'subscribe', 'presence'],
        },
        ttl: 2 * 60 * 60 * 1000,
    });

    return tokenRequest as object;
}
