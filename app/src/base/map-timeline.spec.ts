import { describe, expect, it } from 'vitest';
import { ageLabel, clamp, frameFeatures, HISTORY_PREFIX, incomplete, stateAt } from './map-timeline.ts';
import type { TimelineBody } from './map-timeline.ts';
import type { Feature } from '../types.ts';

const T0 = 1_797_163_200_000;

function feat(id: string, callsign: string): Feature {
    return {
        id, type: 'Feature', path: '/',
        properties: { id, type: 'a-f-G-U-C', how: 'm-g', callsign, center: [20, 50] },
        geometry: { type: 'Point', coordinates: [20, 50] },
    } as unknown as Feature;
}

function body(): TimelineBody {
    return {
        since: T0, until: T0 + 3_600_000, step: 5, data_complete_since: null, truncated: false,
        tracks: [{
            uid: 'ANDROID-1', callsign: 'Piter', account: 'piter', feature: feat('ANDROID-1', 'Piter'),
            points: [[T0, 50.0, 20.0], [T0 + 10_000, 50.001, 20.002], [T0 + 1_000_000, 51, 21]],
        }],
        objects: [
            { uid: 'm1', versions: [{ t: T0 + 5_000, stale: null, feature: feat('m1', 'Punkt') }, { t: T0 + 20_000, stale: null, deleted: true }] },
            { uid: 'old', versions: [{ t: T0 - 5_000, stale: T0 + 30_000, feature: feat('old', 'Stary') }] },
        ],
    };
}

describe('map timeline', () => {
    it('moves a device along its track and rests it across gaps', () => {
        expect(stateAt(body(), T0 - 1).people).toEqual([]);
        const mid = stateAt(body(), T0 + 5_000).people[0];
        expect(mid.lat).toBeCloseTo(50.0005, 9);
        expect(mid.lastContact).toBe(T0 + 5_000);
        const rest = stateAt(body(), T0 + 500_000).people[0];
        expect(rest.lat).toBeCloseTo(50.001, 9);
        expect(rest.lastContact).toBe(T0 + 10_000);
    });

    it('shows the newest version, not deleted and not stale', () => {
        const uids = (t: number) => stateAt(body(), t).objects.map((o) => o.uid).sort();
        expect(uids(T0)).toEqual(['old']);
        expect(uids(T0 + 6_000)).toEqual(['m1', 'old']);
        expect(uids(T0 + 40_000)).toEqual([]);
    });

    it('prefixes ids and labels old positions', () => {
        const t = T0 + 500_000;
        const features = frameFeatures(stateAt(body(), t), t);
        const person = features.find((f) => f.id === `${HISTORY_PREFIX}ANDROID-1`);
        expect(person?.properties.callsign).toBe('Piter (8 min)');
        expect(person?.geometry).toEqual({ type: 'Point', coordinates: [20.002, 50.001] });
        expect(ageLabel(65 * 60_000)).toBe(' (1 h 5 min)');
        expect(ageLabel(60_000)).toBe('');
    });

    it('flags missing history and clamps the cursor', () => {
        expect(incomplete(body())).toBe(false);
        expect(incomplete({ ...body(), data_complete_since: T0 + 1 })).toBe(true);
        expect(incomplete({ ...body(), truncated: true })).toBe(true);
        expect(clamp(T0 - 5, body())).toBe(T0);
    });
});
