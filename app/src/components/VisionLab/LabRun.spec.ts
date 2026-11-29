import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryHistory, createRouter } from 'vue-router';

const std = vi.fn();
vi.mock('../../std.ts', () => ({
    std: (...args: unknown[]) => std(...args),
    stdurl: (u: string) => new URL(u, 'http://localhost:8080'),
    getRuntimeToken: async () => 'tok',
}));
vi.mock('../util/VideoPlayer.vue', () => ({
    default: { name: 'VideoPlayer', props: ['url', 'livePath'], template: '<div class="player-stub" v-text="url" />' },
}));
vi.mock('./LabRecordingPlayer.vue', () => ({
    default: { name: 'LabRecordingPlayer', props: ['src', 'runIds'], template: '<div class="rec-stub" v-text="src + \'|\' + runIds.join(\',\')" />' },
}));

import LabRun from './LabRun.vue';
import i18n from '../../i18n.ts';

function run(id: number, extra: Record<string, unknown> = {}) {
    return { id, source_kind: 'recording', source: { recording_id: 'rec-7', label: 'patrol-3' }, engine: 'worker',
        template: { name: 'identify' }, params: {}, pair_id: 3, side: id === 3 ? 'A' : 'B', state: 'done', error: null,
        created_at: null, started_at: null, finished_at: null, metrics: { frames: 5, classes: { person: 1 } },
        created_by: 'admin', ...extra };
}

async function mountRun(id: number) {
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/lab/:id', component: LabRun }] });
    await router.push(`/lab/${id}`);
    const w = mount(LabRun, { global: { plugins: [router, i18n] } });
    await flushPromises();
    return w;
}

describe('LabRun', () => {
    beforeEach(() => {
        std.mockReset();
        (i18n.global.locale as unknown as { value: string }).value = 'pl';
    });

    it('a recording pair plays side by side with one player and both runs', async () => {
        std.mockImplementation(async (url: string) => {
            if (url === '/api/vision/lab/runs/4') return run(4);
            if (url === '/api/vision/lab/runs') return { runs: [run(4), run(3)], notice: null };
            throw new Error(url);
        });
        const w = await mountRun(4);
        expect(w.get('.rec-stub').text()).toBe('http://localhost:8080/api/recordings/rec-7/file?token=tok|3,4');
        expect(w.findAll('[data-testid="lab-run-metrics"]')).toHaveLength(2);
    });

    it('a live run shows the stream with the latest boxes and can be stopped', async () => {
        const live = run(9, { source_kind: 'live', source: { path: 'cam1' }, pair_id: null, side: null, state: 'running' });
        std.mockImplementation(async (url: string, init?: { method?: string }) => {
            if (url === '/api/vision/lab/runs/9') return live;
            if (url === '/api/marti/video') return { videoConnections: [{ feeds: [{ url: 'rtsp://h:8554/cam1' }] }] };
            if (url === '/api/vision/lab/runs/9/live') return { running: true, state: 'running', frame: {
                t_ms: 400, boxes: [{ x: 0.1, y: 0.1, w: 0.1, h: 0.1, class: 'person', confidence: 0.8, track: 1 }], engine_ms: 5 } };
            if (url === '/api/vision/lab/runs/9/stop' && init?.method === 'POST') return { ...live, state: 'stopped' };
            throw new Error(url);
        });
        const w = await mountRun(9);
        expect(w.get('.player-stub').text()).toBe('rtsp://h:8554/cam1');
        expect(w.text()).toContain('person 80%');
        await w.get('[data-testid="lab-stop"]').trigger('click');
        await flushPromises();
        expect(std).toHaveBeenCalledWith('/api/vision/lab/runs/9/stop', { method: 'POST' });
        w.unmount();
    });

    it('shows the error of a missing run', async () => {
        std.mockRejectedValue(new Error('Nie ma takiego zasobu.'));
        const w = await mountRun(77);
        expect(w.text()).toContain('Nie ma takiego zasobu.');
    });
});
