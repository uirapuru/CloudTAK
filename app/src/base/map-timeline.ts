/**
 * taklab map timeline: client of /api/timeline and the pure helpers that
 * rebuild the map for one moment of a downloaded window. The CloudTAK server
 * turns stored CoT into Features; here the newest version up to the moment is
 * picked, deleted and stale objects are left out and devices are moved along
 * their tracks.
 */
import { ref } from 'vue';
import type { Feature } from '../types.ts';

export const HISTORY_PREFIX = 'taklab-hist.';
export const TIMELINE_SOURCE = 'taklab-timeline';
/** Between two positions further apart than this the device stood at the older one. */
export const MIN_GAP_MS = 60_000;
/** From this age of the last position the label says how old it is. */
export const AGE_LABEL_MS = 2 * 60_000;
export const SPEEDS = [1, 10, 60, 300, 1800];
export const WINDOW_HOURS = [1, 6, 24, 72, 168];
export const DEFAULT_WINDOW_HOURS = 24;

export type TimelineVersion = { t: number; stale: number | null; deleted?: boolean; feature?: Feature };
export type TimelineObject = { uid: string; versions: TimelineVersion[] };
export type TimelineTrack = {
    uid: string;
    callsign: string;
    account: string | null;
    feature: Feature;
    points: [number, number, number][];
};
export type TimelineBody = {
    since: number;
    until: number;
    step: number;
    data_complete_since: number | null;
    truncated: boolean;
    tracks: TimelineTrack[];
    objects: TimelineObject[];
};

export type Placed = { track: TimelineTrack; lat: number; lon: number; lastContact: number };
export type TimelineState = { people: Placed[]; objects: { uid: string; feature: Feature }[] };

/** Open state of the timeline bar over the map (the menu opens it, "Na żywo" closes it). */
export const timelineOpen = ref(false);

export function incomplete(body: TimelineBody): boolean {
    return body.truncated || (body.data_complete_since !== null && body.data_complete_since > body.since);
}

function lastIndex(points: [number, number, number][], t: number): number {
    let lo = 0;
    let hi = points.length - 1;
    while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (points[mid][0] <= t) lo = mid;
        else hi = mid - 1;
    }
    return lo;
}

export function place(track: TimelineTrack, t: number, gap: number): Placed | null {
    const p = track.points;
    if (!p.length || t < p[0][0]) return null;
    const i = lastIndex(p, t);
    if (i === p.length - 1 || p[i][0] === t) return { track, lat: p[i][1], lon: p[i][2], lastContact: p[i][0] };
    const [a, la, lo] = p[i];
    const [b, lb, ob] = p[i + 1];
    if (b - a > gap) return { track, lat: la, lon: lo, lastContact: a };
    const f = (t - a) / (b - a);
    return { track, lat: la + f * (lb - la), lon: lo + f * (ob - lo), lastContact: t };
}

export function stateAt(body: TimelineBody, t: number): TimelineState {
    const gap = Math.max(MIN_GAP_MS, 3 * body.step * 1000);
    const people: Placed[] = [];
    for (const track of body.tracks) {
        const placed = place(track, t, gap);
        if (placed) people.push(placed);
    }
    const objects: { uid: string; feature: Feature }[] = [];
    for (const object of body.objects) {
        let current: TimelineVersion | null = null;
        for (const v of object.versions) {
            if (v.t > t) break;
            current = v;
        }
        if (current && !current.deleted && current.feature && (current.stale === null || current.stale >= t)) {
            objects.push({ uid: object.uid, feature: current.feature });
        }
    }
    return { people, objects };
}

/** " (16 min)" from two minutes on, " (3 h 5 min)" from an hour, nothing below. */
export function ageLabel(ageMs: number): string {
    if (ageMs < AGE_LABEL_MS) return '';
    const minutes = Math.floor(ageMs / 60_000);
    if (minutes < 60) return ` (${minutes} min)`;
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return ` (${h} h${m > 0 ? ` ${m} min` : ''})`;
}

/**
 * CloudTAK Features of one moment, ids prefixed so they never collide with
 * live objects; devices carry the age of their last position in the label.
 */
export function frameFeatures(state: TimelineState, t: number): Feature[] {
    const out: Feature[] = [];
    for (const o of state.objects) {
        out.push({ ...o.feature, id: HISTORY_PREFIX + o.uid, properties: { ...o.feature.properties, id: HISTORY_PREFIX + o.uid } } as Feature);
    }
    for (const p of state.people) {
        const f = p.track.feature;
        out.push({
            ...f,
            id: HISTORY_PREFIX + p.track.uid,
            properties: {
                ...f.properties,
                id: HISTORY_PREFIX + p.track.uid,
                callsign: p.track.callsign + ageLabel(t - p.lastContact),
                center: [p.lon, p.lat],
            },
            geometry: { type: 'Point', coordinates: [p.lon, p.lat] },
        } as Feature);
    }
    return out;
}

export function clamp(t: number, body: Pick<TimelineBody, 'since' | 'until'>): number {
    return Math.max(body.since, Math.min(body.until, t));
}

