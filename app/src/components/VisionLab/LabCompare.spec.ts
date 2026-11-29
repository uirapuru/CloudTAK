import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryHistory, createRouter } from 'vue-router';

const std = vi.fn();
vi.mock('../../std.ts', () => ({ std: (...args: unknown[]) => std(...args) }));

import LabCompare from './LabCompare.vue';
import i18n from '../../i18n.ts';

const SIDE = { state: 'done', error: null, engine: 'worker', template_name: 'identify',
    metrics: { frames: 10, classes: { person: 2 }, engine_ms_p50: 30, engine_ms_p95: 40, engine_ms_kind: 'model' } };

async function mountCompare(query: string) {
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/lab/compare', component: LabCompare }] });
    await router.push(`/lab/compare${query}`);
    const w = mount(LabCompare, { global: { plugins: [router, i18n] } });
    await flushPromises();
    return w;
}

describe('LabCompare', () => {
    beforeEach(() => {
        std.mockReset();
        (i18n.global.locale as unknown as { value: string }).value = 'pl';
    });

    it('shows both runs and the difference per class', async () => {
        std.mockResolvedValue({ a: { ...SIDE, id: 3 }, b: { ...SIDE, id: 4, engine: 'inference', template_name: 'rfdetr' },
            classes: { person: { a: 2, b: 5 }, plecak: { a: 0, b: 3 } } });
        const w = await mountCompare('?a=3&b=4');
        expect(std).toHaveBeenCalledWith('/api/vision/lab/compare?a=3&b=4');
        const rows = w.findAll('[data-testid="lab-diff-row"]').map((r) => r.findAll('td').map((td) => td.text()).join(' '));
        expect(rows).toEqual(['person 2 5 +3', 'plecak 0 3 +3']);
        expect(w.text()).toContain('inference · rfdetr');
    });

    it('different sources give the service message', async () => {
        std.mockRejectedValue(new Error('Przebiegi mają różne źródła.'));
        const w = await mountCompare('?a=3&b=9');
        expect(w.text()).toContain('Przebiegi mają różne źródła');
    });

    it('missing ids do not call the API', async () => {
        const w = await mountCompare('?a=3');
        expect(std).not.toHaveBeenCalled();
        expect(w.find('[data-testid="lab-compare-error"]').exists()).toBe(true);
    });
});
