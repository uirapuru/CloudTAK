import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h } from 'vue';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const std = vi.fn();
vi.mock('../../std.ts', () => ({
    std: (...args: unknown[]) => std(...args),
    stdurl: (u: string) => new URL(u, 'http://localhost:8080'),
    getRuntimeToken: async () => 'tok',
}));

import { createI18n } from 'vue-i18n';
import { useWatchlist, type Watchlist } from './use-watchlist.ts';
import WatchButton from './WatchButton.vue';

function entry(extra: Record<string, unknown>) {
    return { id: 1, kind: 'plate', label: 'x', person_id: null, plate: null, word: null, enabled: true,
        created_by: 'a', created_at: '', photo: null, thumb_url: null, ...extra };
}

async function setup(items: unknown[]): Promise<Watchlist> {
    std.mockImplementation(async (url: string) => (url === '/api/vision/watchlist' ? { items } : {}));
    let watch!: Watchlist;
    mount(defineComponent({ setup() { watch = useWatchlist(); return () => h('div'); } }));
    await flushPromises();
    return watch;
}

describe('useWatchlist matching', () => {
    beforeEach(() => std.mockReset());

    it('matches a plate written with spaces to the stored one', async () => {
        const watch = await setup([entry({ plate: 'WA12345' })]);
        expect(watch.find('plate', 'WA 12345')).not.toBeNull();
        expect(watch.find('plate', 'gd777')).toBeNull();
    });

    it('matches words regardless of case', async () => {
        const watch = await setup([entry({ id: 2, kind: 'object', word: 'plecak' })]);
        expect(watch.find('object', 'Plecak')).not.toBeNull();
    });

    it('deletes the entry when toggling a plate typed with spaces', async () => {
        const watch = await setup([entry({ plate: 'WA12345' })]);
        await watch.toggle('plate', 'WA 12345', 'x');
        expect(std).toHaveBeenCalledWith('/api/vision/watchlist/1', { method: 'DELETE' });
    });

    it('sends a normalised plate when creating', async () => {
        const watch = await setup([]);
        await watch.toggle('plate', 'wa 123', 'wa 123');
        expect(std).toHaveBeenCalledWith('/api/vision/watchlist', { method: 'POST', body: { kind: 'plate', plate: 'WA123', label: 'wa 123' } });
    });

    it('re-enables a disabled entry instead of deleting it', async () => {
        const watch = await setup([entry({ plate: 'WA12345', enabled: false })]);
        std.mockImplementation(async () => entry({ plate: 'WA12345', enabled: true }));
        await watch.toggle('plate', 'WA12345', 'x');
        expect(std).toHaveBeenCalledWith('/api/vision/watchlist/1', { method: 'PATCH', body: { enabled: true } });
        expect(std).not.toHaveBeenCalledWith('/api/vision/watchlist/1', { method: 'DELETE' });
        expect(watch.items.value[0].enabled).toBe(true);
    });
});

describe('WatchButton', () => {
    beforeEach(() => std.mockReset());

    const i18n = createI18n({ legacy: false, locale: 'pl', messages: { pl: { videoAnalysis: { watch: {
        alarm: 'Alarmuj', watched: 'Szukany', disabled: 'Wyłączony — włącz',
        startTitle: 's', stopTitle: 'p', enableTitle: 'e',
    } } } } });

    async function button(enabled: boolean) {
        const watch = await setup([entry({ plate: 'WA12345', enabled })]);
        return mount(WatchButton, { props: { watch, kind: 'plate', value: 'WA12345', label: 'x' },
            global: { plugins: [i18n] } });
    }

    it('shows a watched entry as watched', async () => {
        expect((await button(true)).text()).toBe('Szukany');
    });

    it('shows a disabled entry as off with a way to turn it on', async () => {
        const wrapper = await button(false);
        expect(wrapper.text()).toBe('Wyłączony — włącz');
        std.mockImplementation(async () => entry({ plate: 'WA12345', enabled: true }));
        await wrapper.find('[data-testid="watch-button"]').trigger('click');
        await flushPromises();
        expect(std).toHaveBeenCalledWith('/api/vision/watchlist/1', { method: 'PATCH', body: { enabled: true } });
        expect(wrapper.text()).toBe('Szukany');
    });
});
