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
        if (u === '/api/vision/templates') {
            return { templates: [{ key: 'count', label: 'Liczenie przechodniów', hint: '', label_en: 'People counting', hint_en: '', params: {} }] };
        }
        if (u === '/api/vision/analyses/5/counts') {
            return { total: { person: { in: 4, out: 2 }, vehicle: { in: 0, out: 1 } }, series: [] };
        }
        if (u === '/api/vision/analyses/5/faces') {
            return { items: [{ id: 3, label: 'Osoba 3', count: 2, thumb_url: '/api/vision/analyses/5/persons/3/thumb.jpg', moments: [] }] };
        }
        if (u === '/api/vision/analyses/5/plates') {
            return { items: [
                { id: 7, plate: 'WA12345', name: 'Skoda Jana', count: 2, first_at: '2026-11-29 10:00:05', last_at: '2026-11-29 10:03:00',
                    thumb_url: '/api/vision/sightings/99/face.jpg', moments: [] },
                { id: 8, plate: 'GD777', name: null, count: 1, first_at: '2026-11-29 10:01:00', last_at: '2026-11-29 10:01:00',
                    thumb_url: '', moments: [] },
            ] };
        }
        if (u === '/api/vision/watchlist') return { items: [{ id: 2, kind: 'plate', label: 'WA12345', person_id: null, plate: 'WA12345', word: null, enabled: true, created_by: 'a', created_at: '', photo: null, thumb_url: null }] };
        if (u === '/api/vision/alerts?analysis=5') {
            return { alerts: [{ id: 4, kind: 'watch_alert', label: 'WA12345', analysis_id: 5, stream: null, at: '2026-11-29T09:00:41Z', sighting_id: 99, from_recording: false }], last_id: 9 };
        }
        if (u === '/api/vision/alerts?after=9&analysis=5') return { alerts: [], last_id: 9 };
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
        expect(wrapper.text()).toContain('#5 People counting'); // nazwa z katalogu w języku ekranu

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

    it('the plates tab lists the plates read in the analysis', async () => {
        respond(analysis({ template: 'plates' }));

        const wrapper = await mountView();
        await wrapper.find('[data-testid="analysis-tab-plates"]').trigger('click');
        await flushPromises();

        const rows = wrapper.findAll('[data-testid="analysis-plate"]');
        expect(rows).toHaveLength(2);
        expect(rows[0].text()).toContain('WA12345');
        expect(rows[0].text()).toContain('Skoda Jana');
        expect(rows[0].text()).toContain('2026-11-29 10:00:05');
        expect(rows[0].text()).toContain('2026-11-29 10:03:00');
        expect(rows[0].find('img').attributes('src')).toContain('/api/vision/sightings/99/face.jpg');
        expect(rows[0].find('img').attributes('src')).toContain('token=tok');
        expect(rows[1].find('img').exists()).toBe(false);
        expect(rows[1].text()).toContain('GD777');
    });

    it('the plates tab shows who is watched and watches another plate on click', async () => {
        respond(analysis({ template: 'plates' }));
        const wrapper = await mountView();
        await wrapper.find('[data-testid="analysis-tab-plates"]').trigger('click');
        await flushPromises();

        const buttons = wrapper.findAll('[data-testid="watch-button"]');
        expect(buttons[0].text()).toBe('Watched');
        expect(buttons[1].text()).toBe('Alert');

        await buttons[1].trigger('click');
        await flushPromises();
        expect(std).toHaveBeenCalledWith('/api/vision/watchlist', { method: 'POST', body: { kind: 'plate', plate: 'GD777', label: 'GD777' } });
    });

    it('the alerts tab asks for the alerts of this analysis only', async () => {
        vi.useFakeTimers();
        respond(analysis({ state: 'running', template: 'plates', finished_at: null }));

        const wrapper = await mountView();
        await wrapper.find('[data-testid="analysis-tab-alerts"]').trigger('click');
        await flushPromises();

        const calls = std.mock.calls.map((c) => c[0]).filter((u) => String(u).startsWith('/api/vision/alerts'));
        expect(calls).toEqual(['/api/vision/alerts?analysis=5']);
        expect(wrapper.find('[data-testid="analysis-alerts"]').text()).toContain('WA12345');
        expect(wrapper.find('[data-testid="analysis-alerts"]').text()).toMatch(/\d{2}:\d{2}:41/); // czas ISO z usługi

        await vi.advanceTimersByTimeAsync(10_000);
        const later = std.mock.calls.map((c) => c[0]).filter((u) => String(u).startsWith('/api/vision/alerts'));
        expect(later).toContain('/api/vision/alerts?after=9&analysis=5');
        expect(wrapper.find('[data-testid="analysis-alerts"]').text()).toContain('WA12345');
    });
});
