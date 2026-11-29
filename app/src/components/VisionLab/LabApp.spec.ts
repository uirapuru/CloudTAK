import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryHistory, createRouter } from 'vue-router';

const std = vi.fn();
vi.mock('../../std.ts', () => ({ std: (...args: unknown[]) => std(...args) }));
vi.mock('../util/NavHeader.vue', () => ({ default: { name: 'NavHeader', props: ['title'], template: '<h1 v-text="title" />' } }));

import LabApp from './LabApp.vue';
import i18n from '../../i18n.ts';
import { resetLabEnabled } from '../../base/vision-lab.ts';

async function mountApp() {
    const router = createRouter({ history: createMemoryHistory(), routes: [
        { path: '/lab', component: LabApp, children: [{ path: '', component: { template: '<div data-testid="child" />' } }] },
    ] });
    await router.push('/lab');
    const w = mount({ template: '<RouterView />' }, { global: { plugins: [router, i18n] } });
    await flushPromises();
    return w;
}

describe('LabApp', () => {
    beforeEach(() => {
        std.mockReset();
        resetLabEnabled();
        (i18n.global.locale as unknown as { value: string }).value = 'pl';
    });

    it('shows the lab when OTS says lab', async () => {
        std.mockResolvedValue({ enabled: true, lab: true });
        const w = await mountApp();
        expect(w.find('[data-testid="child"]').exists()).toBe(true);
        expect(w.text()).toContain('Laboratorium wizji');
    });

    it('shows a refusal without lab', async () => {
        std.mockResolvedValue({ enabled: true, lab: false });
        const w = await mountApp();
        expect(w.find('[data-testid="child"]').exists()).toBe(false);
        expect(w.text()).toContain('nie jest włączone');
    });
});
