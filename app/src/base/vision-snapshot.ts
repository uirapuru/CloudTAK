/**
 * taklab: frame snapshot for the vision lab (docs/superpowers/specs/2026-12-01-vision-lab-snapshots-design.md
 * in ~/taklab). An OTS administrator grabs the frame shown in a player; it goes to the shared gallery
 * of the lab, where the worker finds people, faces and plates and the service compares them with known ones.
 */
import { std } from '../std.ts';
import { grabFrame } from './video-analysis.ts';

export const MAX_SNAPSHOT_BYTES = 2 * 1024 * 1024;
const STEPS: Array<[number, number | undefined]> = [[0.9, undefined], [0.75, undefined], [0.75, 1920]];

export type SnapshotSource = { kind: 'live'; path: string; label?: string }
    | { kind: 'recording'; recording_id: string; label?: string };

/** No picture in the player, or the frame does not fit in 2 MB even scaled down. */
export class NoFrame extends Error {}

function decodedBytes(b64: string): number {
    const pad = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
    return Math.floor(b64.length / 4) * 3 - pad;
}

/** JPEG of the frame as base64 (no data: prefix), at most 2 MB; null when there is no frame. */
export function snapshotJpeg(video: HTMLVideoElement): string | null {
    for (const [quality, maxSide] of STEPS) {
        const url = maxSide === undefined ? grabFrame(video, quality) : grabFrame(video, quality, maxSide);
        if (url === null) return null;
        const b64 = url.slice(url.indexOf(',') + 1);
        if (decodedBytes(b64) <= MAX_SNAPSHOT_BYTES) return b64;
    }
    return null;
}

/** Sends the frame to the lab; a recording adds the player time in ms. */
export async function takeSnapshot(video: HTMLVideoElement, source: SnapshotSource): Promise<{ id: number }> {
    const jpeg = snapshotJpeg(video);
    if (jpeg === null) throw new NoFrame();
    const src = source.kind === 'recording'
        ? { ...source, t_ms: Math.max(0, Math.floor((video.currentTime || 0) * 1000)) }
        : source;
    const body = { jpeg_b64: jpeg, source: src, captured_at: Date.now() / 1000 };
    return await std('/api/vision/lab/snapshots', { method: 'POST', body }) as { id: number };
}
