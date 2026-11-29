/**
 * taklab: alerts of the video analysis (watchlist, motion, counter) for the whole environment.
 * Polled every 15 s while video analysis is on; the first call has no `after` and only learns
 * the current last_id, so alerts from before the start are not repeated.
 */
import { std } from '../std.ts';
import { videoAnalysisEnabled, analysisPath, type VisionAlert } from './video-analysis.ts';

export const VISION_ALERTS_POLL_MS = 15000;

type AlertsAnswer = { alerts?: VisionAlert[]; last_id?: number };

/** Returns a function that stops the polling. */
export function startVisionAlerts(notify: (alert: VisionAlert) => void): () => void {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let last: number | null = null;

    async function tick(): Promise<void> {
        try {
            const query = last === null ? '' : `?after=${last}`;
            const body = await std(`/api/vision/alerts${query}`) as AlertsAnswer;
            if (stopped) return;
            const first = last === null;
            if (typeof body.last_id === 'number') last = body.last_id;
            if (!first) {
                for (const alert of Array.isArray(body.alerts) ? body.alerts : []) {
                    notify(alert);
                    if (alert.id > (last ?? 0)) last = alert.id;
                }
            }
        } catch (err) {
            // A failed poll is tried again on the next beat
            console.error('Vision alerts poll failed', err);
        }
        if (!stopped) timer = setTimeout(() => { void tick(); }, VISION_ALERTS_POLL_MS);
    }

    void videoAnalysisEnabled().then((enabled) => {
        if (enabled && !stopped) void tick();
    });

    return () => {
        stopped = true;
        if (timer) clearTimeout(timer);
        timer = undefined;
    };
}

/** Notification address of an alert: the analysis that raised it (the list when it has none). */
export function alertUrl(alert: VisionAlert): string {
    return analysisPath(alert.analysis_id ?? undefined);
}

/** Title and body of the in-app notification of an alert. */
export function alertText(alert: VisionAlert, t: (key: string, params?: Record<string, unknown>) => string): { title: string; body: string } {
    const known = ['watch_alert', 'motion_alert', 'count_alert'].includes(alert.kind);
    const kind = known ? t(`videoAnalysis.alertKind.${alert.kind}`) : alert.kind;
    return {
        title: t('videoAnalysis.alertTitle', { label: alert.label || kind }),
        body: t('videoAnalysis.alertBody', { kind, id: alert.analysis_id ?? '-' })
            + (alert.from_recording ? ` · ${t('videoAnalysis.fromRecording')}` : ''),
    };
}
