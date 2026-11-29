import { afterEach, describe, expect, it, vi } from 'vitest';
import router from './router.ts';

describe('router: video analysis moved to /analysis', () => {
    const assign = vi.fn();

    afterEach(() => {
        assign.mockReset();
    });

    it('sends the old menu routes to the analysis screen', async () => {
        Object.assign(window.location, { assign });

        await router.push('/menu/video-analysis/7');
        expect(assign).toHaveBeenCalledWith('/analysis/7');

        await router.push('/menu/video-analysis');
        expect(assign).toHaveBeenLastCalledWith('/analysis');
    });
});
