import test from 'node:test';
import assert from 'node:assert';
import CoT, { CoTParser } from '@tak-ps/node-cot';
import { buildCameraCommandCoT } from '../stateful/lib/taklab-camera.js';
import { applyCameraCapabilities, applyCameraResult, readCameraCapabilities, readCameraResult } from '../common/taklab-camera-cot.js';

const SENDER = 'ANDROID-CloudTAK-jan';
const CAMERA = 'ANDROID-abc123-taklab-video';
const NOW = new Date('2026-11-29T12:00:00.000Z');

function move(extra: Record<string, unknown> = {}): { camera: string; command: Record<string, unknown> } {
    return { camera: CAMERA, command: { id: 'c1', action: 'move', pan: 1, tilt: 0, duration: 500, ...extra } };
}

type Detail = {
    link: { _attributes: Record<string, string> };
    marti: { dest: { _attributes: Record<string, string> } };
    __taklab_camera_command: { _attributes: Record<string, string> };
};

function withDetail(detail: Record<string, unknown>): CoT {
    return new CoT({
        event: {
            _attributes: { version: '2.0', uid: CAMERA, type: 'b-m-p-s-p-loc', how: 'm-g', time: NOW.toISOString(), start: NOW.toISOString(), stale: NOW.toISOString() },
            point: { _attributes: { lat: '0', lon: '0', hae: '0', ce: '9999999', le: '9999999' } },
            detail,
        },
    } as unknown as ConstructorParameters<typeof CoT>[0]);
}

test('taklab_camera: builds a t-x-taklab-camera event addressed to the phone', () => {
    const cot = buildCameraCommandCoT(SENDER, move(), { now: NOW });
    const attrs = cot.raw.event._attributes as Record<string, string>;
    const detail = cot.raw.event.detail as unknown as Detail;
    assert.equal(attrs.type, 't-x-taklab-camera');
    assert.equal(attrs.uid, `${SENDER}.taklab-camera.c1`);
    assert.equal(attrs.time, '2026-11-29T12:00:00.000Z');
    assert.equal(attrs.stale, '2026-11-29T12:00:10.000Z');
    assert.equal(detail.marti.dest._attributes.uid, 'ANDROID-abc123');
    assert.equal(detail.link._attributes.uid, SENDER);
});

test('taklab_camera: serialises the command element to XML', () => {
    const xml = CoTParser.to_xml(buildCameraCommandCoT(SENDER, move(), { now: NOW }));
    const m = /<__taklab_camera_command[^>]*>/.exec(xml);
    assert.ok(m, xml);
    for (const part of ['id="c1"', `camera="${CAMERA}"`, 'action="move"', 'pan="1"', 'tilt="0"', 'duration="500"']) {
        assert.ok(m[0].includes(part), `${part} in ${m[0]}`);
    }
    for (const part of [' zoom=', ' name=', ' on=']) assert.ok(!m[0].includes(part), `${part} in ${m[0]}`);
});

test('taklab_camera: other actions carry only their own attributes', () => {
    const attrsOf = (command: Record<string, unknown>) => {
        const cot = buildCameraCommandCoT(SENDER, { camera: CAMERA, command: { id: 'c2', ...command } }, { now: NOW });
        return (cot.raw.event.detail as unknown as Detail).__taklab_camera_command._attributes;
    };
    assert.deepEqual(attrsOf({ action: 'stop', pan: 1, name: 'low' }), { id: 'c2', camera: CAMERA, action: 'stop' });
    assert.deepEqual(attrsOf({ action: 'zoom', zoom: -1, duration: 2000, pan: 1 }), { id: 'c2', camera: CAMERA, action: 'zoom', zoom: '-1', duration: '2000' });
    assert.deepEqual(attrsOf({ action: 'resolution', name: 'high', on: true }), { id: 'c2', camera: CAMERA, action: 'resolution', name: 'high' });
    assert.deepEqual(attrsOf({ action: 'audio', on: true }), { id: 'c2', camera: CAMERA, action: 'audio', on: '1' });
    assert.deepEqual(attrsOf({ action: 'audio', on: false }), { id: 'c2', camera: CAMERA, action: 'audio', on: '0' });
    assert.deepEqual(attrsOf({ action: 'stream', on: true, pan: 1, name: 'low' }), { id: 'c2', camera: CAMERA, action: 'stream', on: '1' });
    assert.deepEqual(attrsOf({ action: 'stream', on: false }), { id: 'c2', camera: CAMERA, action: 'stream', on: '0' });
});

test('taklab_camera: serialises a stream command to XML', () => {
    const xml = CoTParser.to_xml(buildCameraCommandCoT(SENDER, { camera: CAMERA, command: { id: 'c3', action: 'stream', on: true } }, { now: NOW }));
    const m = /<__taklab_camera_command[^>]*>/.exec(xml);
    assert.ok(m, xml);
    for (const part of ['id="c3"', `camera="${CAMERA}"`, 'action="stream"', 'on="1"']) {
        assert.ok(m[0].includes(part), `${part} in ${m[0]}`);
    }
    assert.ok(xml.includes('<dest uid="ANDROID-abc123"'), xml);
});

test('taklab_camera: rejects', () => {
    const cases: Array<[string, string, unknown]> = [
        ['camera without suffix', SENDER, { camera: 'ANDROID-abc123', command: move().command }],
        ['camera only suffix', SENDER, { camera: '-taklab-video', command: move().command }],
        ['camera with quote', SENDER, { camera: 'A"B-taklab-video', command: move().command }],
        ['duration 0', SENDER, move({ duration: 0 })],
        ['duration 2001', SENDER, move({ duration: 2001 })],
        ['pan 2', SENDER, move({ pan: 2 })],
        ['move with no direction', SENDER, move({ pan: 0, tilt: 0 })],
        ['zoom 0', SENDER, { camera: CAMERA, command: { id: 'c1', action: 'zoom', zoom: 0, duration: 500 } }],
        ['unknown action', SENDER, move({ action: 'fly' })],
        ['name with markup', SENDER, { camera: CAMERA, command: { id: 'c1', action: 'resolution', name: 'x<y' } }],
        ['on not boolean', SENDER, { camera: CAMERA, command: { id: 'c1', action: 'audio', on: 1 } }],
        ['stream without on', SENDER, { camera: CAMERA, command: { id: 'c1', action: 'stream' } }],
        ['stream on as string', SENDER, { camera: CAMERA, command: { id: 'c1', action: 'stream', on: '1' } }],
        ['stream on as number', SENDER, { camera: CAMERA, command: { id: 'c1', action: 'stream', on: 1 } }],
        ['id with dot', SENDER, move({ id: 'c.1' })],
        ['sender with quote', 'jan"x', move()],
        ['data is a string', SENDER, 'move'],
        ['data is null', SENDER, null],
        ['command is an array', SENDER, { camera: CAMERA, command: [] }],
    ];
    for (const [name, sender, data] of cases) {
        assert.throws(() => buildCameraCommandCoT(sender, data, { now: NOW }), /^Error: taklab_camera: /, name);
    }
});

test('taklab_camera: never copies a sender stamp from the payload', () => {
    const cot = buildCameraCommandCoT(SENDER, move({
        __taklab_sender: { username: 'admin', permissions: 'administrator' },
    }), { now: NOW });
    const xml = CoTParser.to_xml(cot);
    assert.ok(!xml.includes('__taklab_sender'), xml);
    assert.ok(!xml.includes('administrator'), xml);
});

const CAPS = '<__taklab_camera control="1" pan="1" tilt="1" zoom="0" audio="1" audioOn="0" resolution="low" resolutions="low:720x480,high:1440x1080"/>';

function capsCot(attrs: Record<string, string>): CoT {
    return withDetail({ __taklab_camera: { _attributes: attrs } });
}

test('CoT: __taklab_camera goes to metadata.taklab_camera', () => {
    assert.ok(CAPS.includes('control="1"'));
    const cot = capsCot({ control: '1', pan: '1', tilt: '1', zoom: '0', audio: '1', audioOn: '0', resolution: 'low', resolutions: 'low:720x480,high:1440x1080' });
    const feat = { properties: { metadata: { other: 1 } } as Record<string, unknown> };
    applyCameraCapabilities(cot, feat);
    assert.deepEqual(feat.properties.metadata, {
        other: 1,
        taklab_camera: {
            control: true, remote: false, streaming: true,
            pan: true, tilt: true, zoom: false, audio: true, audioOn: false,
            resolution: 'low',
            resolutions: [{ name: 'low', width: 720, height: 480 }, { name: 'high', width: 1440, height: 1080 }],
        },
    });
});

test('CoT: remote and streaming do not depend on control', () => {
    const off = readCameraCapabilities(capsCot({ control: '0', remote: '1', streaming: '0', pan: '1' }));
    assert.equal(off?.control, false);
    assert.equal(off?.remote, true);
    assert.equal(off?.streaming, false);
    assert.equal(off?.pan, false);

    const on = readCameraCapabilities(capsCot({ control: '1', remote: '0', streaming: '1' }));
    assert.equal(on?.remote, false);
    assert.equal(on?.streaming, true);

    // Znacznik wtyczki 0.9: bez remote i streaming
    const old = readCameraCapabilities(capsCot({ control: '1' }));
    assert.equal(old?.remote, false);
    assert.equal(old?.streaming, true);

    const odd = readCameraCapabilities(capsCot({ remote: 'yes', streaming: 'no' }));
    assert.equal(odd?.remote, false);
    assert.equal(odd?.streaming, true);
});

test('CoT: broken __taklab_camera changes nothing', () => {
    const none = { properties: {} as Record<string, unknown> };
    applyCameraCapabilities(withDetail({}), none);
    applyCameraCapabilities(withDetail({ __taklab_camera: '' }), none);
    assert.deepEqual(none.properties, {});

    const partial = readCameraCapabilities(capsCot({ pan: '1' }));
    assert.deepEqual(partial, { control: false, remote: false, streaming: true, pan: false, tilt: false, zoom: false, audio: false, audioOn: false, resolution: null, resolutions: [] });

    const bad = readCameraCapabilities(capsCot({ control: '1', resolutions: 'low:axb' }));
    assert.deepEqual(bad?.resolutions, []);
    const mixed = readCameraCapabilities(capsCot({ control: '1', resolutions: 'low:axb,high:1440x1080' }));
    assert.deepEqual(mixed?.resolutions, [{ name: 'high', width: 1440, height: 1080 }]);
});

test('CoT: __taklab_camera_result goes to metadata.taklab_camera_result', () => {
    const attrs = { id: 'c1', camera: CAMERA, result: 'refused', reason: 'Brak uprawnienia camera_control' };
    const feat = { properties: {} as Record<string, unknown> };
    applyCameraResult(withDetail({ __taklab_camera_result: { _attributes: attrs } }), feat);
    assert.deepEqual(feat.properties.metadata, { taklab_camera_result: attrs });

    assert.equal(readCameraResult(withDetail({ __taklab_camera_result: { _attributes: { ...attrs, result: 'maybe' } } })), null);
    const long = readCameraResult(withDetail({ __taklab_camera_result: { _attributes: { ...attrs, reason: 'x'.repeat(500) } } }));
    assert.equal(long?.reason.length, 200);
});
