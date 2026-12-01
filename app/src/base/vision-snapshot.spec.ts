import { beforeEach, describe, expect, it, vi } from 'vitest';

const grab = vi.fn();
const std = vi.fn();

vi.mock('./video-analysis.ts', () => ({ grabFrame: (...args: unknown[]) => grab(...args) }));
vi.mock('../std.ts', () => ({ std: (...args: unknown[]) => std(...args) }));

function dataUrl(bytes: number): string {
    return 'data:image/jpeg;base64,' + 'A'.repeat(Math.ceil(bytes / 3) * 4);
}

const video = { currentTime: 1.2345 } as unknown as HTMLVideoElement;

describe('snapshotJpeg', () => {
    beforeEach(() => {
        grab.mockReset();
    });

    it('keeps the first frame when it fits in 2 MB', async () => {
        const { snapshotJpeg } = await import('./vision-snapshot.ts');
        grab.mockReturnValueOnce(dataUrl(1000));
        expect(snapshotJpeg(video)).toBe('A'.repeat(1336));
        expect(grab.mock.calls).toEqual([[video, 0.9]]);
    });

    it('lowers quality, then size, when the frame is too big', async () => {
        const { snapshotJpeg, MAX_SNAPSHOT_BYTES } = await import('./vision-snapshot.ts');
        grab.mockReturnValueOnce(dataUrl(MAX_SNAPSHOT_BYTES + 10))
            .mockReturnValueOnce(dataUrl(MAX_SNAPSHOT_BYTES + 5))
            .mockReturnValueOnce(dataUrl(500));
        expect(snapshotJpeg(video)).not.toBeNull();
        expect(grab.mock.calls).toEqual([[video, 0.9], [video, 0.75], [video, 0.75, 1920]]);
    });

    it('gives null without a frame or when nothing fits', async () => {
        const { snapshotJpeg, MAX_SNAPSHOT_BYTES } = await import('./vision-snapshot.ts');
        grab.mockReturnValue(null);
        expect(snapshotJpeg(video)).toBeNull();
        grab.mockReturnValue(dataUrl(MAX_SNAPSHOT_BYTES + 1));
        expect(snapshotJpeg(video)).toBeNull();
    });
});

describe('takeSnapshot', () => {
    beforeEach(() => {
        grab.mockReset();
        std.mockReset();
    });

    it('posts the frame with the recording time in ms', async () => {
        const { takeSnapshot } = await import('./vision-snapshot.ts');
        grab.mockReturnValueOnce(dataUrl(30));
        std.mockResolvedValueOnce({ id: 7 });
        const out = await takeSnapshot(video, { kind: 'recording', recording_id: 'r1', label: 'Patrol' });
        expect(out).toEqual({ id: 7 });
        const [url, init] = std.mock.calls[0];
        expect(url).toBe('/api/vision/lab/snapshots');
        expect(init.method).toBe('POST');
        expect(init.body.source).toEqual({ kind: 'recording', recording_id: 'r1', label: 'Patrol', t_ms: 1234 });
        expect(typeof init.body.captured_at).toBe('number');
    });

    it('posts a live path as is and refuses without a frame', async () => {
        const { takeSnapshot, NoFrame } = await import('./vision-snapshot.ts');
        grab.mockReturnValueOnce(dataUrl(30));
        std.mockResolvedValueOnce({ id: 8 });
        await takeSnapshot(video, { kind: 'live', path: 'cam1' });
        expect(std.mock.calls[0][1].body.source).toEqual({ kind: 'live', path: 'cam1' });
        grab.mockReturnValueOnce(null);
        await expect(takeSnapshot(video, { kind: 'live', path: 'cam1' })).rejects.toBeInstanceOf(NoFrame);
    });
});
