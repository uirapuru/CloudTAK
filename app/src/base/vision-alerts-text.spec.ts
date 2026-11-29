import { describe, expect, it } from 'vitest';
import { alertText, alertUrl } from './vision-alerts.ts';

const t = (key: string, params?: Record<string, unknown>) => `${key}|${JSON.stringify(params ?? {})}`;
const base = {
    id: 1, kind: 'watch_alert', label: 'WA12345', analysis_id: 5, stream: null,
    at: '2026-11-26T13:32:05Z', sighting_id: 2, from_recording: false,
};

describe('alert text', () => {
    it('titles with the label and names the kind and analysis', () => {
        const text = alertText(base, t);
        expect(text.title).toBe('videoAnalysis.alertTitle|{"label":"WA12345"}');
        expect(text.body).toContain('videoAnalysis.alertKind.watch_alert');
        expect(text.body).toContain('"id":5');
    });

    it('falls back to the kind for an alert without label and keeps unknown kinds as is', () => {
        const text = alertText({ ...base, kind: 'other', label: null, analysis_id: null }, t);
        expect(text.title).toBe('videoAnalysis.alertTitle|{"label":"other"}');
        expect(text.body).toContain('"id":"-"');
    });

    it('marks an alert from a recording', () => {
        expect(alertText(base, t).body).not.toContain('videoAnalysis.fromRecording');
        expect(alertText({ ...base, from_recording: true }, t).body).toContain('videoAnalysis.fromRecording');
    });

    it('links to the analysis, or to the list when there is none', () => {
        expect(alertUrl(base)).toBe('/analysis/5');
        expect(alertUrl({ ...base, analysis_id: null })).toBe('/analysis');
    });
});
