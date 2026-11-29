import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const std = vi.fn();

vi.mock('../../../std.ts', () => ({
    std: (...args: unknown[]) => std(...args),
    stdurl: (u: string) => new URL(u, 'http://localhost:8080'),
    getRuntimeToken: async () => 'tok',
}));

const TEMPLATES = [{
    key: 'identify', label: 'Identyfikacja', label_en: 'Identification', hint: '', hint_en: 'People, faces, plates',
    params: { objects: { type: 'words', default: [] } },
}, {
    key: 'count', label: 'Liczenie przechodniów', label_en: 'People counting', hint: '', hint_en: 'Requires a fixed camera',
    params: { line: { type: 'line', default: null, required: true } },
}];

function respond(opts: { running?: number | null; post?: () => unknown } = {}) {
    let running = opts.running ?? null;
    std.mockImplementation(async (url: string, init?: { method?: string }) => {
        const u = String(url);
        if (u === '/api/vision/status') return { enabled: true };
        if (u === '/api/vision/sources') return { live: [{ path: 'cam1', account: null, ready_time: null, analysis: running }], recordings: [] };
        if (u === '/api/vision/templates') return { templates: TEMPLATES };
        if (u === '/api/vision/analyses' && init?.method === 'POST') {
            if (opts.post) {
                running = 77;
                return opts.post();
            }
            return { id: 42, state: 'queued' };
        }
        if (u.startsWith('/api/vision/analyses/')) {
            if (u.includes('/overlay')) return { running: true, state: 'running', at: null, faces: [] };
            return { notice: null };
        }
        throw new Error(`unexpected ${u}`);
    });
}

async function mountOverlay() {
    vi.resetModules();
    const { default: LiveAnalysisOverlay } = await import('./LiveAnalysisOverlay.vue');
    const wrapper = mount(LiveAnalysisOverlay, { props: { path: 'cam1', video: undefined, latency: () => 0 } });
    await flushPromises();
    return wrapper;
}

describe('LiveAnalysisOverlay: analyse with a template', () => {
    let open: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
        vi.clearAllMocks();
        vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
        open = vi.spyOn(window, 'open').mockReturnValue(null);
    });

    afterEach(() => {
        open.mockRestore();
        vi.unstubAllGlobals();
    });

    it('starts the chosen template and opens the analysis tab', async () => {
        respond();
        const wrapper = await mountOverlay();

        await wrapper.find('[data-testid="live-analysis-analyse"]').trigger('click');
        await flushPromises();
        expect(wrapper.find('[data-testid="template-picker"]').exists()).toBe(true);
        await wrapper.find('[data-testid="live-analysis-start"]').trigger('click');
        await flushPromises();

        const post = std.mock.calls.find((c) => c[1]?.method === 'POST');
        expect(post?.[1]?.body).toEqual({ source: 'live', path: 'cam1', template: 'identify' });
        expect(open).toHaveBeenCalledWith('/analysis/42', 'cloudtak-analysis');
        wrapper.unmount();
    });

    it('a template that needs a line opens the wizard instead', async () => {
        respond();
        const wrapper = await mountOverlay();

        await wrapper.find('[data-testid="live-analysis-analyse"]').trigger('click');
        await flushPromises();
        await wrapper.find('[data-testid="analysis-template-count"]').trigger('change');
        await wrapper.find('[data-testid="live-analysis-start"]').trigger('click');
        await flushPromises();

        expect(std.mock.calls.some((c) => c[1]?.method === 'POST')).toBe(false);
        expect(open).toHaveBeenCalledWith('/analysis/new?path=cam1&template=count', 'cloudtak-analysis');
        wrapper.unmount();
    });

    it('a 409 opens the analysis already running', async () => {
        respond({ post: () => { throw Object.assign(new Error('busy'), { body: { status: 409 } }); } });
        const wrapper = await mountOverlay();

        await wrapper.find('[data-testid="live-analysis-analyse"]').trigger('click');
        await flushPromises();
        await wrapper.find('[data-testid="live-analysis-start"]').trigger('click');
        await flushPromises();

        expect(open).toHaveBeenCalledWith('/analysis/77', 'cloudtak-analysis');
        expect(wrapper.find('.alert-danger').exists()).toBe(false);
        wrapper.unmount();
    });

    it('with an analysis running, Analyse opens it', async () => {
        respond({ running: 9 });
        const wrapper = await mountOverlay();

        await wrapper.find('[data-testid="live-analysis-analyse"]').trigger('click');
        await flushPromises();

        expect(open).toHaveBeenCalledWith('/analysis/9', 'cloudtak-analysis');
        expect(wrapper.find('[data-testid="template-picker"]').exists()).toBe(false);
        wrapper.unmount();
    });

    it('another stream closes the template choice', async () => {
        respond();
        const wrapper = await mountOverlay();
        await wrapper.find('[data-testid="live-analysis-analyse"]').trigger('click');
        await flushPromises();
        expect(wrapper.find('[data-testid="template-picker"]').exists()).toBe(true);

        await wrapper.setProps({ path: 'cam2' });
        await flushPromises();

        expect(wrapper.find('[data-testid="template-picker"]').exists()).toBe(false);
        wrapper.unmount();
    });
});
