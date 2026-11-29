import { afterEach, describe, expect, it, vi } from 'vitest';
import { openAnalysis, openNewAnalysis, openNotificationUrl } from './video-wall.ts';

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

    it('openNotificationUrl sends analysis links to the analysis tab and the rest to the router', () => {
        const open = vi.spyOn(window, 'open').mockReturnValue(null);
        const push = vi.fn();

        openNotificationUrl('/analysis/5', push);
        expect(open).toHaveBeenCalledWith('/analysis/5', 'cloudtak-analysis');
        expect(push).not.toHaveBeenCalled();

        openNotificationUrl('/menu/videos', push);
        expect(push).toHaveBeenCalledWith('/menu/videos');
        expect(open).toHaveBeenCalledTimes(1);
    });

    it('openNewAnalysis opens the wizard with the source and template', () => {
        const open = vi.spyOn(window, 'open').mockReturnValue(null);

        openNewAnalysis({ recording_id: 'rec 7' });
        openNewAnalysis({ path: 'cam1', template: 'count' });

        expect(open.mock.calls[0]).toEqual(['/analysis/new?recording_id=rec+7', 'cloudtak-analysis']);
        expect(open.mock.calls[1]).toEqual(['/analysis/new?path=cam1&template=count', 'cloudtak-analysis']);
    });
});
