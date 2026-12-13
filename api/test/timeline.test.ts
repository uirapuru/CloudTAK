import test from 'node:test';
import assert from 'node:assert';
import { toBrowser, trackXml } from '../stateless/lib/control/timeline.js';

const MARKER = '<event version="2.0" uid="m1" type="b-m-p-s-m" how="h-g-i-g-o" time="2026-12-13T10:00:00Z"'
    + ' start="2026-12-13T10:00:00Z" stale="2027-12-13T10:00:00Z"><point lat="50.1" lon="20.2" hae="0" ce="0" le="0"/>'
    + '<detail><contact callsign="Punkt A"/></detail></event>';

const RAW = {
    since: 1, until: 2, step: 5, data_complete_since: null, truncated: false,
    tracks: [{
        uid: 'ANDROID-1', callsign: 'Piter & syn', account: 'piter', type: 'a-f-G-U-C', team: 'Cyan', role: 'Team Member',
        points: [[1797163200000, 50.0, 20.0], [1797163205000, 50.1, 20.1]],
    }, { uid: 'EMPTY', callsign: 'x', account: null, type: 'a-f-G', team: null, role: null, points: [] }],
    objects: [
        { uid: 'm1', versions: [{ t: 10, xml: MARKER, stale: 99 }, { t: 20, deleted: true }] },
        { uid: 'broken', versions: [{ t: 10, xml: '<event', stale: null }] },
    ],
};

test('Timeline: versions become Features, deletes stay, unreadable objects go', async () => {
    const body = await toBrowser(RAW) as {
        objects: { uid: string; versions: { t: number; stale: number | null; deleted?: boolean; feature?: { id: string; properties: { callsign: string }; geometry: { coordinates: number[] } } }[] }[];
        tracks: { uid: string; feature: { properties: { callsign: string; group?: { name: string } } }; points: number[][] }[];
        step: number;
    };
    assert.deepEqual(body.objects.map((o) => o.uid), ['m1']);
    const [first, deleted] = body.objects[0].versions;
    assert.equal(first.feature?.id, 'm1');
    assert.equal(first.feature?.properties.callsign, 'Punkt A');
    assert.deepEqual(first.feature?.geometry.coordinates.slice(0, 2), [20.2, 50.1]);
    assert.equal(first.stale, 99);
    assert.deepEqual(deleted, { t: 20, stale: null, deleted: true });

    assert.deepEqual(body.tracks.map((t) => t.uid), ['ANDROID-1']);
    assert.equal(body.tracks[0].feature.properties.callsign, 'Piter & syn');
    assert.equal(body.tracks[0].feature.properties.group?.name, 'Cyan');
    assert.equal(body.tracks[0].points.length, 2);
    assert.equal(body.step, 5);
});

test('Timeline: track CoT escapes text', () => {
    const xml = trackXml({ ...RAW.tracks[0], callsign: '<a href="x">', points: [[0, 1, 2]] } as Parameters<typeof trackXml>[0]);
    assert.ok(xml.includes('callsign="&lt;a href=&quot;x&quot;&gt;"'));
});
