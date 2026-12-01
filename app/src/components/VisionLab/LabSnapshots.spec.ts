import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryHistory, createRouter } from 'vue-router';

const std = vi.fn();
vi.mock('../../std.ts', () => ({
    std: (...args: unknown[]) => std(...args),
    stdurl: (u: string) => new URL(u, 'http://localhost:8080'),
    getRuntimeToken: async () => 'tok',
}));

import LabSnapshots from './LabSnapshots.vue';
import i18n from '../../i18n.ts';

function item(id: number, extra: Record<string, unknown> = {}) {
    return { id, state: 'done', source: { kind: 'live', path: 'cam1', label: 'Kamera 1' },
        created_at: '2026-12-01T10:00:00Z', created_by: 'admin', persons_count: 3, faces_count: 1, plates_count: 0,
        ocr_state: null, ...extra };
}

async function mountList() {
    const router = createRouter({ history: createMemoryHistory(), routes: [
        { path: '/lab/snapshots', component: LabSnapshots },
        { path: '/lab/snapshots/:id', component: { template: '<div />' } },
    ] });
    await router.push('/lab/snapshots');
    const w = mount(LabSnapshots, { global: { plugins: [router, i18n] } });
    await flushPromises();
    return w;
}

describe('LabSnapshots', () => {
    beforeEach(() => {
        std.mockReset();
        vi.useFakeTimers();
        (i18n.global.locale as unknown as { value: string }).value = 'pl';
    });
    afterEach(() => vi.useRealTimers());

    it('shows each snapshot with its counts, state and a link', async () => {
        std.mockResolvedValue({ snapshots: [item(5), item(4, { state: 'pending' })], notice: null });
        const w = await mountList();
        expect(w.text()).toContain('Kamera 1');
        expect(w.get('[data-testid="snapshot-5"]').text()).toContain('3');
        expect(w.get('[data-testid="snapshot-4"]').text()).toContain('analiza czeka');
        expect(w.get('[data-testid="snapshot-5"] a').attributes('href')).toBe('/lab/snapshots/5');
        expect(w.get('[data-testid="snapshot-5"] img').attributes('src')).toContain('/api/vision/lab/snapshots/5/image.jpg?token=tok');
    });

    it('refreshes every 3 s only while something waits', async () => {
        std.mockResolvedValue({ snapshots: [item(4, { state: 'pending' })], notice: { level: 'info', text: 'Maszyna GPU się uruchamia' } });
        const w = await mountList();
        expect(w.text()).toContain('Maszyna GPU się uruchamia');
        await vi.advanceTimersByTimeAsync(3000);
        expect(std).toHaveBeenCalledTimes(2);
        std.mockResolvedValue({ snapshots: [item(4)], notice: null });
        await vi.advanceTimersByTimeAsync(3000);
        await vi.advanceTimersByTimeAsync(9000);
        expect(std).toHaveBeenCalledTimes(3);
    });

    it('empty gallery says how to add a snapshot', async () => {
        std.mockResolvedValue({ snapshots: [], notice: null });
        const w = await mountList();
        expect(w.text()).toContain('Nie ma jeszcze zrzutów');
    });
});

describe('LabSnapshots: loading and errors', () => {
    beforeEach(() => {
        std.mockReset();
        vi.useFakeTimers();
        (i18n.global.locale as unknown as { value: string }).value = 'pl';
    });
    afterEach(() => vi.useRealTimers());

    it('loads thumbnails lazily', async () => {
        std.mockResolvedValue({ snapshots: [item(5)], notice: null });
        const w = await mountList();
        expect(w.get('[data-testid="snapshot-5"] img').attributes('loading')).toBe('lazy');
    });

    it('shows a failed refresh and tries again', async () => {
        std.mockRejectedValueOnce(new Error('Usługa analizy wideo nie odpowiada.'));
        const w = await mountList();
        expect(w.get('[data-testid="snapshots-error"]').text()).toContain('nie odpowiada');
        std.mockResolvedValue({ snapshots: [item(5)], notice: null });
        await vi.advanceTimersByTimeAsync(3000);
        expect(w.find('[data-testid="snapshots-error"]').exists()).toBe(false);
        expect(w.find('[data-testid="snapshot-5"]').exists()).toBe(true);
    });
});
