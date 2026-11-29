import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryHistory, createRouter } from 'vue-router';

const std = vi.fn();
vi.mock('../../std.ts', () => ({ std: (...args: unknown[]) => std(...args) }));

import LabNew from './LabNew.vue';
import i18n from '../../i18n.ts';

const LAB_TEMPLATES = {
    templates: [{ id: 2, engine: 'inference', name: 'rfdetr', description: 'RF-DETR', definition: {}, params_schema: {},
        builtin: true, created_by: 'system', created_at: null },
    { id: 3, engine: 'inference', name: 'words', description: 'Słowa', definition: {},
        params_schema: { classes: { type: 'list[str]', max: 20 } }, builtin: true, created_by: 'system', created_at: null }],
    worker_templates: [
        { key: 'identify', label: 'Identyfikacja', label_en: 'Identification', hint: '', hint_en: '',
            params: { objects: { type: 'words', default: [], max: 10 } } },
        { key: 'count', label: 'Liczenie', label_en: 'Counting', hint: '', hint_en: '',
            params: { line: { type: 'line', default: null, required: true } } },
    ],
};

function respond(post = vi.fn(async (body: unknown): Promise<unknown> => { void body; return { runs: [{ id: 11 }] }; })) {
    std.mockImplementation(async (url: string, init?: { method?: string; body?: unknown }) => {
        if (url === '/api/vision/lab/templates') return LAB_TEMPLATES;
        if (url === '/api/vision/sources') {
            return { live: [{ path: 'cam1', account: 'ola', ready_time: null, analysis: null }],
                recordings: [{ id: 'rec-7', name: 'patrol-3', account: 'ola', started_at: '2026-11-29T10:00:00Z', duration_s: 60 }] };
        }
        if (url === '/api/vision/lab/runs' && init?.method === 'POST') return post(init.body);
        throw new Error(`unexpected ${url}`);
    });
    return post;
}

async function mountNew() {
    const router = createRouter({ history: createMemoryHistory(), routes: [
        { path: '/lab/new', name: 'lab-new', component: LabNew },
        { path: '/lab/:id', name: 'lab-run', component: { template: '<div />' } },
    ] });
    await router.push('/lab/new');
    const w = mount(LabNew, { global: { plugins: [router, i18n] } });
    await flushPromises();
    return { w, router };
}

describe('LabNew', () => {
    beforeEach(() => {
        std.mockReset();
        (i18n.global.locale as unknown as { value: string }).value = "pl";
    });

    it('sends a recording pair with the worker template and an inference template with words', async () => {
        const post = respond();
        const { w, router } = await mountNew();
        await w.get('[data-testid="lab-source"]').setValue('recording:rec-7');
        await w.get('[data-testid="lab-a"]').setValue('worker:identify');
        await w.get('[data-testid="lab-b"]').setValue('inference:3');
        await w.get('[data-testid="lab-b-classes"]').setValue('plecak, dron');
        await w.get('[data-testid="lab-start"]').trigger('click');
        await flushPromises();
        expect(post).toHaveBeenCalledWith({
            source: { kind: 'recording', recording_id: 'rec-7' },
            a: { engine: 'worker', template: 'identify', params: {} },  // bez słów: puste objects nie idzie
            b: { engine: 'inference', template_id: 3, params: { classes: ['plecak', 'dron'] } },
        });
        expect(router.currentRoute.value.fullPath).toBe('/lab/11');
    });

    it('worker template words go as objects, so YOLOE and YOLO-World get the same words', async () => {
        const post = respond();
        const { w } = await mountNew();
        await w.get('[data-testid="lab-source"]').setValue('recording:rec-7');
        await w.get('[data-testid="lab-a"]').setValue('worker:identify');
        await w.get('[data-testid="lab-a-classes"]').setValue('plecak, dron');
        await w.get('[data-testid="lab-start"]').trigger('click');
        await flushPromises();
        expect(post.mock.calls[0][0]).toMatchObject({ a: { engine: 'worker', template: 'identify',
            params: { objects: ['plecak', 'dron'] } } });
    });

    it('hides worker templates with parameters the lab cannot collect (count needs a line)', async () => {
        respond();
        const { w } = await mountNew();
        const values = w.get('[data-testid="lab-a"]').findAll('option').map((o) => o.attributes('value'));
        expect(values).toContain('worker:identify');
        expect(values).not.toContain('worker:count');
    });

    it('live source shows the duration field with 10 minutes by default and a shared-GPU note', async () => {
        const post = respond();
        const { w } = await mountNew();
        expect(w.find('[data-testid="lab-duration"]').exists()).toBe(false);
        await w.get('[data-testid="lab-source"]').setValue('live:cam1');
        await w.get('[data-testid="lab-a"]').setValue('worker:identify');
        await w.get('[data-testid="lab-b"]').setValue('inference:2');
        const minutes = w.get('[data-testid="lab-duration"]');
        expect((minutes.element as HTMLInputElement).value).toBe('10');
        expect(minutes.attributes('max')).toBe('30');
        expect(w.text()).toContain('dzielą kartę GPU');
        await w.get('[data-testid="lab-start"]').trigger('click');
        await flushPromises();
        expect(post.mock.calls[0][0]).toMatchObject({ source: { kind: 'live', path: 'cam1' }, duration_s: 600 });
    });

    it('shows the service message when the start is refused', async () => {
        respond(vi.fn(async (body: unknown): Promise<unknown> => { void body; throw new Error('Budżet analizy na ten miesiąc się wyczerpał.'); }));
        const { w } = await mountNew();
        await w.get('[data-testid="lab-source"]').setValue('recording:rec-7');
        await w.get('[data-testid="lab-a"]').setValue('worker:identify');
        await w.get('[data-testid="lab-start"]').trigger('click');
        await flushPromises();
        expect(w.text()).toContain('Budżet analizy');
    });
});
