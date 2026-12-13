import { CoTParser } from '@tak-ps/node-cot';
import type { Feature as FeatureNS } from '@tak-ps/node-cot';
import type { Static } from '@sinclair/typebox';

type Feature = Static<typeof FeatureNS.Feature>;

/**
 * Map timeline for the browser: the taklab report service sends CoT XML for
 * every version of a marker, route or shape; the browser draws CloudTAK
 * Features, so the XML becomes a Feature here, where node-cot runs anyway.
 * A device track gets one Feature as a template (type, callsign, team); the
 * browser moves it along the track.
 */

type RawVersion = { t: number; xml?: string; stale?: number | null; deleted?: boolean };
type RawObject = { uid: string; versions: RawVersion[] };
type RawTrack = {
    uid: string;
    callsign: string;
    account: string | null;
    type: string;
    team: string | null;
    role: string | null;
    points: [number, number, number][];
};
type RawTimeline = {
    since: number;
    until: number;
    step: number;
    data_complete_since: number | null;
    truncated: boolean;
    tracks: RawTrack[];
    objects: RawObject[];
};

export type TimelineVersion = { t: number; stale: number | null; deleted?: true; feature?: Feature };

function esc(value: string): string {
    return value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c] as string));
}

function iso(ms: number): string {
    return new Date(ms).toISOString();
}

/** CoT of a device at its first position, so node-cot styles it like a live contact. */
export function trackXml(track: RawTrack): string {
    const [t, lat, lon] = track.points[0];
    const group = track.team || track.role
        ? `<__group${track.team ? ` name="${esc(track.team)}"` : ''}${track.role ? ` role="${esc(track.role)}"` : ''}/>`
        : '';
    return `<event version="2.0" uid="${esc(track.uid)}" type="${esc(track.type || 'a-f-G-U-C')}" how="m-g"`
        + ` time="${iso(t)}" start="${iso(t)}" stale="${iso(t + 3_600_000)}">`
        + `<point lat="${lat}" lon="${lon}" hae="9999999.0" ce="9999999.0" le="9999999.0"/>`
        + `<detail><contact callsign="${esc(track.callsign)}"/>${group}</detail></event>`;
}

async function feature(xml: string): Promise<Feature | null> {
    try {
        return await CoTParser.to_geojson(CoTParser.from_xml(xml));
    } catch {
        return null;
    }
}

export async function toBrowser(raw: unknown): Promise<Record<string, unknown>> {
    const body = raw as RawTimeline;
    const objects = [];
    for (const object of body.objects || []) {
        const versions: TimelineVersion[] = [];
        for (const v of object.versions || []) {
            if (v.deleted) {
                versions.push({ t: v.t, stale: null, deleted: true });
                continue;
            }
            const feat = v.xml ? await feature(v.xml) : null;
            // An unreadable version is left out; the previous one stays on the map until the next.
            if (feat) versions.push({ t: v.t, stale: v.stale ?? null, feature: feat });
        }
        if (versions.some((v) => !v.deleted)) objects.push({ uid: object.uid, versions });
    }

    const tracks = [];
    for (const track of body.tracks || []) {
        if (!track.points?.length) continue;
        const feat = await feature(trackXml(track));
        if (!feat) continue;
        tracks.push({
            uid: track.uid,
            callsign: track.callsign,
            account: track.account,
            feature: feat,
            points: track.points,
        });
    }

    return {
        since: body.since,
        until: body.until,
        step: body.step,
        data_complete_since: body.data_complete_since ?? null,
        truncated: !!body.truncated,
        tracks,
        objects,
    };
}
