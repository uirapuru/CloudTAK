import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryHistory, createRouter } from 'vue-router';

const std = vi.fn();

vi.mock('../../std.ts', () => ({
    std: (...args: unknown[]) => std(...args),
    stdurl: (u: string) => new URL(u, 'http://localhost:8080'),
    getRuntimeToken: async () => 'tok',
}));

import Watchlist from './Watchlist.vue';

function entry(extra: Record<string, unknown> = {}) {
    return {
        id: 1, kind: 'person', label: 'Jan', person_id: null, plate: null, word: null, enabled: true,
        created_by: 'administrator', created_at: '2026-11-29 10:00:00',
        photo: { state: 'pending', error: null }, thumb_url: null, ...extra,
    };
}

async function mountList(items: unknown[]) {
    std.mockImplementation(async (url: string) => {
        if (url === '/api/vision/watchlist') return { items };
        if (url === '/api/vision/watchlist/1') return { ...(items[0] as object), enabled: false };
        return {};
    });
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: Watchlist }] });
    await router.push('/');
    await router.isReady();
    const wrapper = mount(Watchlist, { global: { plugins: [router] } });
    await flushPromises();
    return wrapper;
}

describe('Watchlist', () => {
    beforeEach(() => std.mockReset());

    it('shows that a photo waits for a GPU card (test locale is English)', async () => {
        const wrapper = await mountList([entry()]);
        expect(wrapper.text()).toContain('waiting for a GPU card');
        expect(wrapper.text()).toContain('Jan');
    });

    it('shows the error text of a photo as it came', async () => {
        const wrapper = await mountList([entry({ photo: { state: 'error', error: 'Na zdjęciu nie widać twarzy.' } })]);
        expect(wrapper.text()).toContain('Na zdjęciu nie widać twarzy.');
    });

    it('rejects a 6 MB photo before sending it', async () => {
        const wrapper = await mountList([]);
        const input = wrapper.find('[data-testid="watch-photo-file"]');
        const big = new File([new Uint8Array(6 * 1024 * 1024)], 'big.jpg', { type: 'image/jpeg' });
        Object.defineProperty(input.element, 'files', { value: [big], configurable: true });
        await wrapper.find('[data-testid="watch-photo-label"]').setValue('Ola');
        await input.trigger('change');
        await wrapper.find('[data-testid="watch-photo-form"]').trigger('submit');
        await flushPromises();
        expect(std.mock.calls.some((c) => String(c[0]).includes('/photo'))).toBe(false);
        expect(wrapper.text()).toContain('5 MB');
    });

    it('sends a photo with an encoded label', async () => {
        const wrapper = await mountList([]);
        const input = wrapper.find('[data-testid="watch-photo-file"]');
        const file = new File([new Uint8Array(10)], 'a.jpg', { type: 'image/jpeg' });
        Object.defineProperty(input.element, 'files', { value: [file], configurable: true });
        await wrapper.find('[data-testid="watch-photo-label"]').setValue('Zażółć');
        await input.trigger('change');
        await wrapper.find('[data-testid="watch-photo-form"]').trigger('submit');
        await flushPromises();
        const call = std.mock.calls.find((c) => c[0] === '/api/vision/watchlist/photo');
        expect(call?.[1].headers['X-Label']).toBe(encodeURIComponent('Zażółć'));
        expect(call?.[1].headers['Content-Type']).toBe('image/jpeg');
    });

    it('switches an entry off and deletes it', async () => {
        const wrapper = await mountList([entry({ photo: null })]);
        await wrapper.find('[data-testid="watch-enabled"]').setValue(false);
        await flushPromises();
        expect(std).toHaveBeenCalledWith('/api/vision/watchlist/1', { method: 'PATCH', body: { enabled: false } });
        await wrapper.find('[data-testid="watch-delete"]').trigger('click');
        await flushPromises();
        expect(std).toHaveBeenCalledWith('/api/vision/watchlist/1', { method: 'DELETE' });
        expect(wrapper.find('[data-testid="watch-entry"]').exists()).toBe(false);
    });

    it('says under the word form that the alert needs the word in the analysis', async () => {
        const wrapper = await mountList([]);
        expect(wrapper.find('[data-testid="watch-word-hint"]').text())
            .toBe('The alert comes only from an analysis that has this word on its object list.');
    });

    it('adds a plate by number', async () => {
        const wrapper = await mountList([]);
        await wrapper.find('[data-testid="watch-plate-input"]').setValue('wa 12345');
        await wrapper.find('[data-testid="watch-plate-form"]').trigger('submit');
        await flushPromises();
        expect(std).toHaveBeenCalledWith('/api/vision/watchlist', { method: 'POST', body: { kind: 'plate', plate: 'WA12345' } });
    });
});
