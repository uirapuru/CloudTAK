import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const std = vi.fn();
vi.mock('../../std.ts', () => ({ std: (...args: unknown[]) => std(...args) }));

import LabRecordingPlayer from './LabRecordingPlayer.vue';

const BOX = { x: 0.1, y: 0.2, w: 0.3, h: 0.4, class: 'person', confidence: 0.91, track: 1 };

describe('LabRecordingPlayer', () => {
    beforeEach(() => {
        std.mockReset();
        std.mockImplementation(async (url: string) => {
            if (url.startsWith('/api/vision/lab/runs/1/frames')) {
                return { frames: [0, 200, 1000, 1200, 1400].map((t) => ({ t_ms: t, boxes: t === 1200 ? [BOX] : [], engine_ms: 5 })) };
            }
            return { frames: [{ t_ms: 1200, boxes: [{ ...BOX, class: 'car' }], engine_ms: 7 }] };
        });
    });

    it('draws the boxes of the frame at the current time for each run', async () => {
        const w = mount(LabRecordingPlayer, { props: { src: 'https://x/rec.mp4', runIds: [1, 2] } });
        await flushPromises();
        const videos = w.findAll('video');
        expect(videos).toHaveLength(2);
        for (const v of videos) {
            Object.defineProperty(v.element, 'currentTime', { value: 1.25, writable: true, configurable: true });
        }
        await videos[0].trigger('timeupdate');
        await flushPromises();
        const boxes = w.findAll('[data-testid="lab-box"]');
        expect(boxes.map((b) => b.text())).toEqual(['person 91%', 'car 91%']);
        expect(boxes[0].attributes('style')).toContain('left: 10%');
        expect(boxes[0].attributes('style')).toContain('width: 30%');
    });

    it('one slider moves both videos', async () => {
        const w = mount(LabRecordingPlayer, { props: { src: 'https://x/rec.mp4', runIds: [1, 2] } });
        await flushPromises();
        const first = w.get('video');
        Object.defineProperty(first.element, 'duration', { value: 10, configurable: true });
        await first.trigger('loadedmetadata');
        await w.get('[data-testid="lab-seek"]').setValue('3.5');
        for (const v of w.findAll('video')) expect((v.element as HTMLVideoElement).currentTime).toBe(3.5);
    });

    it('asks for a window of frames around the time', async () => {
        mount(LabRecordingPlayer, { props: { src: 'https://x/rec.mp4', runIds: [1] } });
        await flushPromises();
        expect(std).toHaveBeenCalledWith('/api/vision/lab/runs/1/frames?from_ms=0&to_ms=10000');
    });
});
