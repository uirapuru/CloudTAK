import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryHistory, createRouter } from 'vue-router';

const std = vi.fn();

vi.mock('../../std.ts', () => ({
    std: (...args: unknown[]) => std(...args),
    stdurl: (u: string) => new URL(u, 'http://localhost:8080'),
    getRuntimeToken: async () => 'tok',
}));

vi.mock('../util/NavHeader.vue', () => ({
    default: { name: 'NavHeader', props: ['title'], template: '<div class="nav-stub"><slot /></div>' },
}));

const Empty = { template: '<div />' };

function failing(status: number) {
    return Object.assign(new Error('nope'), { body: { status } });
}

async function mountApp() {
    vi.resetModules();
    const { default: AnalysisApp } = await import('./AnalysisApp.vue');
    const router = createRouter({
        history: createMemoryHistory(),
        routes: [{
            path: '/analysis',
            component: AnalysisApp,
            children: [
                { path: '', name: 'analysis-list', component: Empty },
                { path: 'new', name: 'analysis-new', component: Empty },
                { path: 'watchlist', name: 'analysis-watchlist', component: Empty },
                { path: ':id(\\d+)', name: 'analysis-view', component: Empty },
            ],
        }],
    });
    await router.push('/analysis');
    await router.isReady();
    const wrapper = mount(AnalysisApp, { global: { plugins: [router], stubs: { RouterView: true } } });
    await flushPromises();
    return wrapper;
}

describe('AnalysisApp', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('without access tells the account it is for the server administrator', async () => {
        std.mockImplementation(async (url: string) => {
            if (url === '/api/vision/status') return { enabled: false };
            throw failing(403);
        });

        const wrapper = await mountApp();

        expect(wrapper.text()).toContain('Video analysis is available to the server administrator only');
        expect(wrapper.find('[data-testid="analysis-list"]').exists()).toBe(false);
    });

    it('says analysis is off when the server does not have it', async () => {
        std.mockImplementation(async (url: string) => {
            if (url === '/api/vision/status') return { enabled: false };
            throw failing(404);
        });

        const wrapper = await mountApp();

        expect(wrapper.text()).toContain('Video analysis is not enabled on this server');
    });

    it('lists analyses with template, source and author, and links to new analysis', async () => {
        std.mockImplementation(async (url: string) => {
            if (url === '/api/vision/status') return { enabled: true };
            if (url === '/api/vision/analyses') {
                return {
                    notice: null,
                    analyses: [{
                        id: 12, source: 'live', label: 'operator', account: null, created_by: 'administrator',
                        created_at: '2026-11-29 10:00:00', started_at: null, finished_at: null, state: 'done',
                        percent: null, elapsed_s: null, persons: 1, error: null,
                        template: 'identify', template_label: 'Identyfikacja', params: {},
                    }],
                };
            }
            throw new Error(`unexpected ${url}`);
        });

        const wrapper = await mountApp();

        const list = wrapper.find('[data-testid="analysis-list"]');
        expect(list.text()).toContain('#12 Identyfikacja');
        expect(list.text()).toContain('operator');
        expect(list.text()).toContain('administrator');
        expect(wrapper.find('[data-testid="analysis-new"]').attributes('href')).toBe('/analysis/new');
    });

    it('names the template in the language of the screen when the catalogue is loaded', async () => {
        std.mockImplementation(async (url: string) => {
            if (url === '/api/vision/status') return { enabled: true };
            if (url === '/api/vision/templates') {
                return { templates: [{ key: 'count', label: 'Liczenie przechodniów', hint: '', label_en: 'People counting', hint_en: '', params: {} }] };
            }
            if (url === '/api/vision/analyses') {
                return {
                    notice: null,
                    analyses: [{
                        id: 12, source: 'live', label: 'operator', account: null, created_by: 'administrator',
                        created_at: '2026-11-29 10:00:00', started_at: null, finished_at: null, state: 'done',
                        percent: null, elapsed_s: null, persons: 1, error: null,
                        template: 'count', template_label: 'Liczenie przechodniów', params: {},
                    }],
                };
            }
            throw new Error(`unexpected ${url}`);
        });

        const wrapper = await mountApp();

        expect(wrapper.find('[data-testid="analysis-list"]').text()).toContain('#12 People counting');
    });
});
