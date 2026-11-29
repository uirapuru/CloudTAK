import { beforeEach, describe, expect, it, vi } from 'vitest';

const std = vi.fn();
vi.mock('../std.ts', () => ({ std: (...args: unknown[]) => std(...args) }));

import { buildRunBody, labEnabled, labPath, LAB_PATH, LAB_WINDOW, LIVE_DEFAULT_MIN, LIVE_MAX_MIN, resetLabEnabled,
    startRun, frames, compare } from './vision-lab.ts';

describe('vision lab client', () => {
    beforeEach(() => { std.mockReset(); resetLabEnabled(); });

    it('builds a recording pair body', () => {
        expect(buildRunBody({ kind: 'recording', id: 'rec-7' },
            { engine: 'worker', template: 'identify', params: {} },
            { engine: 'inference', template_id: 2, params: { classes: ['plecak'] } }, null)).toEqual({
            source: { kind: 'recording', recording_id: 'rec-7' },
            a: { engine: 'worker', template: 'identify', params: {} },
            b: { engine: 'inference', template_id: 2, params: { classes: ['plecak'] } },
        });
    });

    it('builds a live body with minutes as seconds, clamped to 30 minutes', () => {
        const a = { engine: 'worker' as const, template: 'identify', params: {} };
        expect(buildRunBody({ kind: 'live', id: 'cam1' }, a, null, 10)).toEqual({
            source: { kind: 'live', path: 'cam1' }, a, b: null, duration_s: 600 });
        expect(buildRunBody({ kind: 'live', id: 'cam1' }, a, null, 99).duration_s).toBe(LIVE_MAX_MIN * 60);
        expect(LIVE_DEFAULT_MIN).toBe(10);
        expect(LIVE_MAX_MIN).toBe(30);
    });

    it('labEnabled reads status.lab once', async () => {
        std.mockResolvedValue({ enabled: true, lab: true });
        expect(await labEnabled()).toBe(true);
        expect(await labEnabled()).toBe(true);
        expect(std).toHaveBeenCalledTimes(1);
    });

    it('labEnabled is false when status fails or lab missing', async () => {
        std.mockResolvedValue({ enabled: true });
        expect(await labEnabled()).toBe(false);
        resetLabEnabled();
        std.mockRejectedValue(new Error('403'));
        expect(await labEnabled()).toBe(false);
    });

    it('calls the API paths', async () => {
        std.mockResolvedValue({ runs: [], frames: [] });
        await startRun({ source: { kind: 'live', path: 'p' }, a: { engine: 'worker', template: 'identify', params: {} }, b: null });
        await frames(4, 1200.7, 6200);
        await compare(4, 5);
        expect(std.mock.calls.map((c) => c[0])).toEqual([
            '/api/vision/lab/runs', '/api/vision/lab/runs/4/frames?from_ms=1200&to_ms=6200', '/api/vision/lab/compare?a=4&b=5']);
        expect(std.mock.calls[0][1]).toMatchObject({ method: 'POST' });
    });

    it('paths and window name', () => {
        expect(LAB_PATH).toBe('/lab');
        expect(LAB_WINDOW).toBe('cloudtak-lab');
        expect(labPath(7)).toBe('/lab/7');
        expect(labPath('x')).toBe('/lab');
    });
});

describe('frameAt', () => {
    it('picks the last frame at or before the time', async () => {
        const { frameAt } = await import('./vision-lab.ts');
        const list = [0, 200, 400, 1200, 1400].map((t) => ({ t_ms: t, boxes: [], engine_ms: 1 }));
        expect(frameAt(list, 1250)?.t_ms).toBe(1200);
        expect(frameAt(list, 0)?.t_ms).toBe(0);
        expect(frameAt(list, 5000)?.t_ms).toBe(1400);
        expect(frameAt([], 100)).toBeNull();
        expect(frameAt([{ t_ms: 500, boxes: [], engine_ms: 1 }], 100)).toBeNull();
    });
});
