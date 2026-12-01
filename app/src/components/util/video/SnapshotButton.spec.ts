import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const take = vi.fn();
let enabled = true;

vi.mock('../../../base/vision-lab.ts', () => ({
    labEnabled: async () => enabled,
    LAB_PATH: '/lab',
    LAB_WINDOW: 'cloudtak-lab',
}));
vi.mock('../../../base/vision-snapshot.ts', () => {
    class NoFrame extends Error {}
    return { takeSnapshot: (...a: unknown[]) => take(...a), NoFrame };
});

const video = {} as HTMLVideoElement;

async function mountButton(source: { kind: 'live'; path: string } | null = { kind: 'live', path: 'cam1' }) {
    const { default: SnapshotButton } = await import('./SnapshotButton.vue');
    const wrapper = mount(SnapshotButton, { props: { video, source } });
    await flushPromises();
    return wrapper;
}

describe('SnapshotButton', () => {
    beforeEach(() => {
        take.mockReset();
        enabled = true;
    });

    it('is hidden outside the lab', async () => {
        enabled = false;
        const w = await mountButton();
        expect(w.find('[data-testid="snapshot-take"]').exists()).toBe(false);
    });

    it('is hidden without a source', async () => {
        const w = await mountButton(null);
        expect(w.find('[data-testid="snapshot-take"]').exists()).toBe(false);
    });

    it('takes a snapshot and links to it in the lab', async () => {
        take.mockResolvedValueOnce({ id: 12 });
        const w = await mountButton();
        await w.find('[data-testid="snapshot-take"]').trigger('click');
        await flushPromises();
        expect(take).toHaveBeenCalledWith(video, { kind: 'live', path: 'cam1' });
        const link = w.find('[data-testid="snapshot-link"]');
        expect(link.attributes('href')).toBe('/lab/snapshots/12');
        expect(link.attributes('target')).toBe('cloudtak-lab');
    });

    it('says when the frame cannot be taken', async () => {
        const { NoFrame } = await import('../../../base/vision-snapshot.ts');
        take.mockRejectedValueOnce(new NoFrame());
        const w = await mountButton();
        await w.find('[data-testid="snapshot-take"]').trigger('click');
        await flushPromises();
        expect(w.find('[data-testid="snapshot-message"]').text()).toContain('This frame cannot be captured');
    });
});
