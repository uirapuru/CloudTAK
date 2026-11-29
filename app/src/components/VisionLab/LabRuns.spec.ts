import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryHistory, createRouter } from 'vue-router';

const std = vi.fn();
vi.mock('../../std.ts', () => ({ std: (...args: unknown[]) => std(...args) }));

import LabRuns from './LabRuns.vue';
import i18n from '../../i18n.ts';

function run(id: number, extra: Record<string, unknown> = {}) {
    return { id, source_kind: 'recording', source: { recording_id: 'r1', label: 'patrol-3' }, engine: 'worker',
        template: { name: 'identify' }, params: {}, pair_id: null, side: null, state: 'done', error: null,
        created_at: '2026-11-29T10:00:00Z', started_at: null, finished_at: null, metrics: {}, created_by: 'admin', ...extra };
}

async function mountRuns() {
    const router = createRouter({ history: createMemoryHistory(), routes: [
        { path: '/lab', component: LabRuns },
        { path: '/lab/compare', component: { template: '<div />' } },
        { path: '/lab/:id', component: { template: '<div />' } },
    ] });
    await router.push('/lab');
    const w = mount(LabRuns, { global: { plugins: [router, i18n] } });
    await flushPromises();
    return { w, router };
}

describe('LabRuns', () => {
    beforeEach(() => {
        std.mockReset();
        (i18n.global.locale as unknown as { value: string }).value = 'pl';
    });

    it('lists runs with source, engine and state, and the GPU notice', async () => {
        std.mockResolvedValue({ runs: [run(2, { state: 'preempted', engine: 'inference', template: { name: 'rfdetr' } }), run(1)],
            notice: { level: 'warning', text: 'Maszyna GPU się uruchamia' } });
        const { w } = await mountRuns();
        expect(w.text()).toContain('patrol-3');
        expect(w.text()).toContain('inference · rfdetr');
        expect(w.text()).toContain('przerwany');
        expect(w.text()).toContain('Maszyna GPU się uruchamia');
    });

    it('compares exactly two selected runs', async () => {
        std.mockResolvedValue({ runs: [run(3), run(2), run(1)], notice: null });
        const { w, router } = await mountRuns();
        const compare = w.get('[data-testid="lab-compare"]');
        expect(compare.attributes('disabled')).toBeDefined();
        await w.get('[data-testid="lab-select-3"]').setValue(true);
        await w.get('[data-testid="lab-select-1"]').setValue(true);
        expect(compare.attributes('disabled')).toBeUndefined();
        await compare.trigger('click');
        await flushPromises();
        expect(router.currentRoute.value.fullPath).toBe('/lab/compare?a=3&b=1');
    });

    it('empty list says so', async () => {
        std.mockResolvedValue({ runs: [], notice: null });
        const { w } = await mountRuns();
        expect(w.text()).toContain('Nie ma jeszcze przebiegów');
    });
});
