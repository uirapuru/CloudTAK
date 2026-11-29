import { afterEach, describe, expect, it, vi } from 'vitest';
import { openAnalysis, openNewAnalysis } from './video-wall.ts';

describe('analysis tab', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('openAnalysis reuses one named tab', () => {
        const open = vi.spyOn(window, 'open').mockReturnValue(null);

        openAnalysis(5);
        openAnalysis(9);

        expect(open).toHaveBeenCalledTimes(2);
        expect(open.mock.calls[0]).toEqual(['/analysis/5', 'cloudtak-analysis']);
        expect(open.mock.calls[1]).toEqual(['/analysis/9', 'cloudtak-analysis']);
    });

    it('openNewAnalysis opens the wizard with the source and template', () => {
        const open = vi.spyOn(window, 'open').mockReturnValue(null);

        openNewAnalysis({ recording_id: 'rec 7' });
        openNewAnalysis({ path: 'cam1', template: 'count' });

        expect(open.mock.calls[0]).toEqual(['/analysis/new?recording_id=rec+7', 'cloudtak-analysis']);
        expect(open.mock.calls[1]).toEqual(['/analysis/new?path=cam1&template=count', 'cloudtak-analysis']);
    });
});
