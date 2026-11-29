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
    default: { name: 'VideoPlayer', props: ['url'], template: '<div class="player-stub" />' },
}));

import AnalysisNew from './AnalysisNew.vue';

const TEMPLATES = [{
    key: 'identify', label: 'Identyfikacja', label_en: 'Identification',
    hint: 'Osoby, twarze, tablice', hint_en: 'People, faces, plates',
    params: {
        objects: { type: 'words', default: [], max: 10 },
        object_conf: { type: 'number', default: 0.25, min: 0.05, max: 0.9 },
    },
}, {
    key: 'count', label: 'Liczenie przechodniów', label_en: 'People counting',
    hint: 'Wymaga nieruchomej kamery albo telefonu na statywie', hint_en: 'Requires a fixed camera or a phone on a tripod',
    params: {
        objects: { type: 'words', default: [], max: 10 },
        object_conf: { type: 'number', default: 0.25, min: 0.05, max: 0.9 },
        line: { type: 'line', default: null, required: true },
        classes: { type: 'classes', default: ['person'] },
        alert_threshold: { type: 'number', default: 0, min: 0, max: 10000, integer: true },
    },
}, {
    key: 'motion', label: 'Wykrywanie ruchu', label_en: 'Motion detection',
    hint: 'Wymaga nieruchomej kamery albo telefonu na statywie', hint_en: 'Requires a fixed camera or a phone on a tripod',
    params: {
        zone: { type: 'zone', default: [], min: 3, max: 20 },
        sensitivity: { type: 'number', default: 0.02, min: 0.001, max: 0.5 },
        alert: { type: 'bool', default: true },
    },
}];

type Live = { path: string; account: string | null; ready_time: string | null; analysis: number | null };

function respond(opts: { live?: Live[]; post?: (body: unknown) => unknown } = {}) {
    const live = opts.live ?? [{ path: 'cam1', account: 'ola', ready_time: null, analysis: null }];
    std.mockImplementation(async (url: string, init?: { method?: string; body?: unknown }) => {
        const u = String(url);
        if (u === '/api/vision/templates') return { templates: TEMPLATES };
        if (u === '/api/vision/sources') {
            return { live, recordings: [{ id: 'rec-7', name: 'patrol-3', account: 'ola', started_at: '2026-11-29T10:00:00Z', duration_s: 60 }] };
        }
        if (u === '/api/marti/video') return { videoConnections: [] };
        if (u === '/api/vision/analyses' && init?.method === 'POST') {
            if (opts.post) return opts.post(init.body);
            return { id: 42 };
        }
        throw new Error(`unexpected ${u}`);
    });
}

async function mountNew(query: string) {
    const router = createRouter({
        history: createMemoryHistory(),
        routes: [
            { path: '/analysis/new', name: 'analysis-new', component: AnalysisNew },
            { path: '/analysis/:id(\\d+)', name: 'analysis-view', component: { template: '<div />' } },
        ],
    });
    await router.push(`/analysis/new${query}`);
    await router.isReady();
    const wrapper = mount(AnalysisNew, { global: { plugins: [router] } });
    await flushPromises();
    return { wrapper, router };
}

function posted(): Record<string, unknown> | undefined {
    const call = std.mock.calls.find((c) => c[0] === '/api/vision/analyses' && c[1]?.method === 'POST');
    return call?.[1]?.body as Record<string, unknown> | undefined;
}

async function drawLine(wrapper: Awaited<ReturnType<typeof mountNew>>['wrapper']) {
    const surface = wrapper.find('[data-testid="frame-draw-surface"]');
    (surface.element as HTMLElement).getBoundingClientRect = () => ({
        left: 0, top: 0, width: 200, height: 100, right: 200, bottom: 100, x: 0, y: 0, toJSON: () => ({}),
    });
    await surface.trigger('click', { clientX: 0, clientY: 50 });
    await surface.trigger('click', { clientX: 200, clientY: 50 });
}

describe('AnalysisNew', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('a count analysis cannot start before the line is drawn', async () => {
        respond();
        const { wrapper } = await mountNew('?path=cam1&template=count');

        expect(wrapper.text()).toContain('Requires a fixed camera or a phone on a tripod');
        const submit = wrapper.find('[data-testid="analysis-submit"]');
        expect(submit.attributes('disabled')).toBeDefined();

        await drawLine(wrapper);

        expect(wrapper.find('[data-testid="analysis-submit"]').attributes('disabled')).toBeUndefined();
    });

    it('sends the live path, the template and the drawn line, then opens the analysis', async () => {
        respond();
        const { wrapper, router } = await mountNew('?path=cam1&template=count');

        await drawLine(wrapper);
        await wrapper.find('[data-testid="analysis-submit"]').trigger('click');
        await flushPromises();

        const body = posted();
        expect(body).toMatchObject({ source: 'live', path: 'cam1', template: 'count' });
        expect((body?.params as Record<string, unknown>).line).toEqual([[0, 0.5], [1, 0.5]]);
        expect((body?.params as Record<string, unknown>).classes).toEqual(['person']);
        expect(body).not.toHaveProperty('recording_id');
        expect(router.currentRoute.value.fullPath).toBe('/analysis/42');
    });

    it('a recording from the address starts with its id', async () => {
        respond();
        const { wrapper, router } = await mountNew('?recording_id=rec-7');

        await wrapper.find('[data-testid="analysis-submit"]').trigger('click');
        await flushPromises();

        expect(posted()).toMatchObject({ source: 'recording', recording_id: 'rec-7', template: 'identify' });
        expect(posted()).not.toHaveProperty('path');
        expect(router.currentRoute.value.fullPath).toBe('/analysis/42');
    });

    it('a 409 opens the analysis already running on that stream', async () => {
        let posts = 0;
        respond({
            post: () => {
                posts++;
                throw Object.assign(new Error('Ta transmisja jest już analizowana'), { body: { status: 409 } });
            },
        });
        const { wrapper, router } = await mountNew('?path=cam1');
        // someone else started one meanwhile: the sources now name it
        const first = std.getMockImplementation()!;
        std.mockImplementation(async (url: string, init?: { method?: string; body?: unknown }) => {
            if (url === '/api/vision/sources') {
                return { live: [{ path: 'cam1', account: 'ola', ready_time: null, analysis: 77 }], recordings: [] };
            }
            return first(url, init);
        });

        await wrapper.find('[data-testid="analysis-submit"]').trigger('click');
        await flushPromises();

        expect(posts).toBe(1);
        expect(router.currentRoute.value.fullPath).toBe('/analysis/77');
        expect(wrapper.find('.alert-danger').exists()).toBe(false);
    });

    it('a stream already being analysed offers that analysis instead of a new one', async () => {
        respond({ live: [{ path: 'cam1', account: 'ola', ready_time: null, analysis: 77 }] });
        const { wrapper, router } = await mountNew('?path=cam1');

        expect(wrapper.find('[data-testid="analysis-running"]').exists()).toBe(true);
        await wrapper.find('[data-testid="analysis-open-running"]').trigger('click');
        await flushPromises();

        expect(posted()).toBeUndefined();
        expect(router.currentRoute.value.fullPath).toBe('/analysis/77');
    });

    it('motion starts without a zone (the whole frame) and keeps the bool switch', async () => {
        respond();
        const { wrapper } = await mountNew('?path=cam1&template=motion');

        expect(wrapper.find('[data-testid="analysis-submit"]').attributes('disabled')).toBeUndefined();
        await wrapper.find('[data-testid="analysis-param-alert"] input').setValue(false);
        await wrapper.find('[data-testid="analysis-submit"]').trigger('click');
        await flushPromises();

        expect(posted()?.params).toEqual({ zone: [], sensitivity: 0.02, alert: false });
    });

    it('object words are added as chips, at most ten', async () => {
        respond();
        const { wrapper } = await mountNew('?path=cam1');

        const input = wrapper.find('[data-testid="analysis-param-objects"] input');
        for (const word of ['backpack', 'rifle', 'backpack']) {
            await input.setValue(word);
            await input.trigger('keydown', { key: 'Enter' });
        }
        expect(wrapper.findAll('[data-testid="analysis-word"]').map((w) => w.text())).toEqual(['backpack', 'rifle']);

        await wrapper.find('[data-testid="analysis-submit"]').trigger('click');
        await flushPromises();
        expect((posted()?.params as Record<string, unknown>).objects).toEqual(['backpack', 'rifle']);
    });

    it('a count analysis needs at least one class', async () => {
        respond();
        const { wrapper } = await mountNew('?path=cam1&template=count');
        await drawLine(wrapper);

        await wrapper.find('[data-testid="analysis-class-person"]').setValue(false);

        expect(wrapper.find('[data-testid="analysis-submit"]').attributes('disabled')).toBeDefined();
    });

    it('a recording from the address that is not on the list is not swapped for another source', async () => {
        respond();
        const { wrapper } = await mountNew('?recording_id=rec-404');

        expect(wrapper.find('[data-testid="analysis-source-missing"]').text())
            .toBe('This recording is not on the list. It may still be processing.');
        expect((wrapper.find('[data-testid="analysis-source"]').element as HTMLSelectElement).value).toBe('');
        expect(wrapper.find('[data-testid="analysis-submit"]').attributes('disabled')).toBeDefined();

        await wrapper.find('[data-testid="analysis-source"]').setValue('recording:rec-7');

        expect(wrapper.find('[data-testid="analysis-source-missing"]').exists()).toBe(false);
        expect(wrapper.find('[data-testid="analysis-submit"]').attributes('disabled')).toBeUndefined();
    });

    it('a stream from the address that is off air leaves the source unpicked', async () => {
        respond();
        const { wrapper } = await mountNew('?path=cam9');

        expect(wrapper.find('[data-testid="analysis-source-missing"]').text()).toBe('This stream is not on air now.');
        expect((wrapper.find('[data-testid="analysis-source"]').element as HTMLSelectElement).value).toBe('');
        expect(wrapper.find('[data-testid="analysis-submit"]').attributes('disabled')).toBeDefined();
    });

    it('changing the source clears the drawn line', async () => {
        respond();
        const { wrapper } = await mountNew('?path=cam1&template=count');
        await drawLine(wrapper);
        expect(wrapper.find('[data-testid="analysis-submit"]').attributes('disabled')).toBeUndefined();

        await wrapper.find('[data-testid="analysis-source"]').setValue('recording:rec-7');
        await flushPromises();

        expect(wrapper.findAll('.frame-draw-point')).toHaveLength(0);
        expect(wrapper.find('[data-testid="analysis-submit"]').attributes('disabled')).toBeDefined();
    });

    it('number fields show their range', async () => {
        respond();
        const { wrapper } = await mountNew('?path=cam1&template=motion');

        expect(wrapper.find('[data-testid="analysis-param-sensitivity"] [data-testid="analysis-range"]').text())
            .toBe('from 0.001 to 0.5');
    });
});
