import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryHistory, createRouter } from 'vue-router';

const std = vi.fn();

vi.mock('../../std.ts', () => ({
    std: (...args: unknown[]) => std(...args),
    stdurl: (u: string) => new URL(u, 'http://localhost:8080'),
    getRuntimeToken: async () => 'tok',
}));

import AnalysisView from './AnalysisView.vue';

function analysis(extra: Record<string, unknown> = {}) {
    return {
        id: 5, source: 'recording', label: 'patrol-3', account: 'ola', created_by: 'administrator',
        created_at: '2026-11-29 10:00:00', started_at: '2026-11-29 10:00:05', finished_at: '2026-11-29 10:04:00',
        state: 'done', percent: 100, elapsed_s: null, persons: 0, error: null,
        template: 'identify', template_label: 'Identyfikacja', params: {}, notice: null,
        ...extra,
    };
}

function respond(a: Record<string, unknown>) {
    std.mockImplementation(async (url: string) => {
        const u = String(url);
        if (u === '/api/vision/analyses/5') return a;
        if (u === '/api/vision/analyses/5/counts') {
            return { total: { person: { in: 4, out: 2 }, vehicle: { in: 0, out: 1 } }, series: [] };
        }
        if (u === '/api/vision/analyses/5/faces') {
            return { items: [{ id: 3, label: 'Osoba 3', count: 2, thumb_url: '/api/vision/analyses/5/persons/3/thumb.jpg', moments: [] }] };
        }
        if (u.startsWith('/api/vision/alerts')) return { alerts: [], last_id: 0 };
        throw new Error(`unexpected ${u}`);
    });
}

async function mountView() {
    const router = createRouter({
        history: createMemoryHistory(),
        routes: [{ path: '/analysis/:id', name: 'analysis-view', component: AnalysisView }],
    });
    await router.push('/analysis/5');
    await router.isReady();
    const wrapper = mount(AnalysisView, { global: { plugins: [router] } });
    await flushPromises();
    return wrapper;
}

describe('AnalysisView', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('a count analysis shows the counter tab and no faces tab', async () => {
        respond(analysis({ template: 'count', template_label: 'Liczenie przechodniów', params: { line: [[0, 0.5], [1, 0.5]], objects: [] } }));

        const wrapper = await mountView();

        expect(wrapper.find('[data-testid="analysis-tab-count"]').exists()).toBe(true);
        expect(wrapper.find('[data-testid="analysis-tab-faces"]').exists()).toBe(false);
        expect(wrapper.find('[data-testid="analysis-tab-alerts"]').exists()).toBe(true);
        expect(wrapper.find('[data-testid="analysis-tab-count"]').text()).toBe('Counter');

        const counts = wrapper.find('[data-testid="analysis-counts"]');
        expect(counts.exists()).toBe(true);
        expect(counts.text()).toContain('People');
        expect(counts.text()).toContain('4');
        expect(counts.text()).toContain('2');
        expect(std.mock.calls.some((c) => c[0] === '/api/vision/analyses/5/faces')).toBe(false);
    });

    it('an identify analysis opens on the faces of the analysis', async () => {
        respond(analysis());

        const wrapper = await mountView();

        expect(wrapper.find('[data-testid="analysis-tab-faces"]').classes()).toContain('active');
        expect(wrapper.find('[data-testid="analysis-tab-plates"]').exists()).toBe(true);
        expect(wrapper.find('[data-testid="analysis-tab-objects"]').exists()).toBe(false);
        const img = wrapper.find('[data-testid="video-analysis-faces"] img');
        expect(img.attributes('src')).toContain('/api/vision/analyses/5/persons/3/thumb.jpg');
        expect(img.attributes('src')).toContain('token=tok');
        expect(wrapper.text()).toContain('#5 Identyfikacja · patrol-3');
    });
});
