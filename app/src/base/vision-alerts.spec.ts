import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const std = vi.fn();
vi.mock('../std.ts', () => ({ std: (...args: unknown[]) => std(...args) }));

const enabled = vi.fn(async () => true);
vi.mock('./video-analysis.ts', () => ({ videoAnalysisEnabled: () => enabled() }));

import { startVisionAlerts, VISION_ALERTS_POLL_MS } from './vision-alerts.ts';

function alert(id: number) {
    return { id, kind: 'watch_alert', label: 'WA12345', analysis_id: 5, stream: null, at: '2026-11-29T09:00:03Z', sighting_id: 1, from_recording: false };
}

async function flush(): Promise<void> {
    for (let i = 0; i < 8; i++) await Promise.resolve();
}

describe('vision alerts poller', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        std.mockReset();
        enabled.mockReset();
        enabled.mockResolvedValue(true);
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('does not report alerts from before the start, only new ones', async () => {
        std.mockImplementation(async (url: string) => {
            if (url === '/api/vision/alerts') return { alerts: [alert(7)], last_id: 7 };
            if (url === '/api/vision/alerts?after=7') return { alerts: [alert(8)], last_id: 8 };
            if (url === '/api/vision/alerts?after=8') return { alerts: [], last_id: 8 };
            throw new Error(`unexpected ${url}`);
        });
        const notify = vi.fn();
        const stop = startVisionAlerts(notify);
        await flush();
        expect(notify).not.toHaveBeenCalled();

        await vi.advanceTimersByTimeAsync(VISION_ALERTS_POLL_MS);
        expect(notify).toHaveBeenCalledTimes(1);
        expect(notify.mock.calls[0][0].id).toBe(8);

        await vi.advanceTimersByTimeAsync(VISION_ALERTS_POLL_MS);
        expect(notify).toHaveBeenCalledTimes(1);
        stop();
    });

    it('stops polling after the stop function is called', async () => {
        std.mockResolvedValue({ alerts: [], last_id: 1 });
        const stop = startVisionAlerts(vi.fn());
        await flush();
        expect(std).toHaveBeenCalledTimes(1);
        stop();
        await vi.advanceTimersByTimeAsync(VISION_ALERTS_POLL_MS * 3);
        expect(std).toHaveBeenCalledTimes(1);
    });

    it('does not ask when video analysis is off', async () => {
        enabled.mockResolvedValue(false);
        startVisionAlerts(vi.fn());
        await vi.advanceTimersByTimeAsync(VISION_ALERTS_POLL_MS * 2);
        expect(std).not.toHaveBeenCalled();
    });
});
