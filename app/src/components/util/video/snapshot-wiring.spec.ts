import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// taklab: every player an administrator watches video in has the frame snapshot button
// (spec 2026-12-01-vision-lab-snapshots): live players with the stream path, recordings with the id.
function source(file: string): string {
    return readFileSync(new URL(file, import.meta.url), 'utf8');
}

describe('snapshot button wiring', () => {
    it('VideoPlayer (map window, video wall, analysis, lab live) sends the live path', () => {
        const vue = source('../VideoPlayer.vue');
        expect(vue).toContain("<SnapshotButton");
        expect(vue).toMatch(/:source='snapshotSource'/);
        expect(vue).toMatch(/kind: 'live', path/);
    });

    it('lab recording player sends the recording id of the run', () => {
        expect(source('../../VisionLab/LabRecordingPlayer.vue')).toMatch(/kind: 'recording', recording_id: props\.recordingId/);
        expect(source('../../VisionLab/LabRun.vue')).toMatch(/:recording-id=/);
    });

    it('recordings menu sends the recording id', () => {
        const vue = source('../../CloudTAK/Menu/MenuRecordings.vue');
        expect(vue).toContain('<SnapshotButton');
        expect(vue).toMatch(/kind: ["']recording["'], recording_id: rec\.id/);
    });
});

describe('snapshot button position', () => {
    it('sits in the top right corner, away from player controls at the bottom', () => {
        const vue = source('./SnapshotButton.vue');
        const rule = vue.split('.snapshot {')[1].split('}')[0];
        expect(rule).toContain('top: 8px;');
        expect(rule).toContain('right: 8px;');
        expect(rule).not.toContain('bottom:');
    });
});
