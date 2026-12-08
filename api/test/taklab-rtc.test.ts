import test from 'node:test';
import assert from 'node:assert';
import CoT, { CoTParser } from '@tak-ps/node-cot';
import { applyRtcCap, applyRtcMessage, attachRtcCap, buildRtcCoT, readRtcMessage } from '../common/taklab-rtc-cot.js';

const NOW = new Date('2026-12-08T12:00:00.000Z');
const FROM = 'ANDROID-CloudTAK-jan';
const DEST = 'ANDROID-abc123';
const DATA = Buffer.from(JSON.stringify({ mode: 'video' })).toString('base64');

function msg(extra: Record<string, unknown> = {}): Record<string, unknown> {
    return { dest: DEST, kind: 'invite', session: 'a1-b2', from: FROM, callsign: 'Jan', data: DATA, ...extra };
}

function incoming(detail: Record<string, unknown>, type = 't-x-taklab-rtc'): CoT {
    return new CoT({
        event: {
            _attributes: { version: '2.0', uid: 'x', type, how: 'h-g-i-g-o', time: NOW.toISOString(), start: NOW.toISOString(), stale: NOW.toISOString() },
            point: { _attributes: { lat: '0', lon: '0', hae: '0', ce: '9999999', le: '9999999' } },
            detail,
        },
    } as unknown as ConstructorParameters<typeof CoT>[0]);
}

const BODY = { _attributes: { v: '1', kind: 'offer', session: 's1', from: DEST, callsign: 'Ola', data: DATA } };
const STAMP = { _attributes: { username: 'ola' } };

test('taklab_rtc: builds an event addressed only to dest, without a sender stamp', async () => {
    const cot = buildRtcCoT(FROM, msg(), { now: NOW });
    const xml = await CoTParser.to_xml(cot);
    assert.match(xml, /type="t-x-taklab-rtc"/);
    assert.match(xml, /<dest uid="ANDROID-abc123"\/>/);
    assert.match(xml, /kind="invite"/);
    assert.match(xml, /from="ANDROID-CloudTAK-jan"/);
    assert.doesNotMatch(xml, /__taklab_sender/);
    assert.equal((cot.raw.event._attributes as Record<string, string>).stale, '2026-12-08T12:01:00.000Z');
});

test('taklab_rtc: rejects bad input', () => {
    assert.throws(() => buildRtcCoT(FROM, msg({ kind: 'ring' })), /kind/);
    assert.throws(() => buildRtcCoT(FROM, msg({ session: 'a b' })), /session/);
    assert.throws(() => buildRtcCoT(FROM, msg({ dest: 'x"y' })), /dest/);
    assert.throws(() => buildRtcCoT(FROM, msg({ dest: FROM })), /dest/);
    assert.throws(() => buildRtcCoT(FROM, msg({ data: '<x>' })), /data/);
    assert.throws(() => buildRtcCoT(FROM, msg({ data: 'A'.repeat(40000) })), /data/);
    assert.throws(() => buildRtcCoT(FROM, null), /object/);
});

test('taklab_rtc: reads a stamped message', () => {
    const m = readRtcMessage(incoming({ __taklab_rtc: BODY, __taklab_sender: STAMP }));
    assert.deepEqual(m, { kind: 'offer', session: 's1', from: DEST, callsign: 'Ola', data: DATA, account: 'ola' });
});

test('taklab_rtc: no stamp, two stamps, wrong type or version - nothing', () => {
    assert.equal(readRtcMessage(incoming({ __taklab_rtc: BODY })), null);
    assert.equal(readRtcMessage(incoming({ __taklab_rtc: BODY, __taklab_sender: [STAMP, STAMP] })), null);
    assert.equal(readRtcMessage(incoming({ __taklab_rtc: BODY, __taklab_sender: STAMP }, 't-x-taklab-camera')), null);
    assert.equal(readRtcMessage(incoming({ __taklab_rtc: { _attributes: { ...BODY._attributes, v: '2' } }, __taklab_sender: STAMP })), null);
    assert.equal(readRtcMessage(incoming({ __taklab_rtc: { _attributes: { ...BODY._attributes, kind: 'x' } }, __taklab_sender: STAMP })), null);
});

test('taklab_rtc: metadata for the browser', () => {
    const feat = { properties: { metadata: { a: 1 } } as Record<string, unknown> };
    applyRtcMessage(incoming({ __taklab_rtc: BODY, __taklab_sender: STAMP }), feat);
    assert.equal((feat.properties.metadata as Record<string, { kind: string }>).taklab_rtc.kind, 'offer');
    assert.equal((feat.properties.metadata as Record<string, number>).a, 1);
});

test('taklab_rtc: capability marker round trip', () => {
    const cot = incoming({}, 'a-f-G-U-C');
    attachRtcCap(cot);
    assert.deepEqual((cot.raw.event.detail as Record<string, unknown>).__taklab_rtc_cap, { _attributes: { v: '1', video: '1', group: '1' } });
    const feat = { properties: {} as Record<string, unknown> };
    applyRtcCap(cot, feat);
    assert.deepEqual(feat.properties.metadata, { taklab_rtc_cap: true });
    const none = { properties: {} as Record<string, unknown> };
    applyRtcCap(incoming({}, 'a-f-G-U-C'), none);
    assert.equal(none.properties.metadata, undefined);
});

test('taklab_rtc: ICE section from the OTS plugin settings', async () => {
    const { rtcSection } = await import('../stateless/routes/taklab-rtc.js');
    assert.equal(rtcSection({ rtc: null }), null);
    assert.equal(rtcSection({}), null);
    assert.deepEqual(rtcSection({ rtc: { iceServers: [
        { urls: ['stun:turn.taklab.eu:3478'] },
        { urls: ['turn:turn.taklab.eu:3478?transport=udp'], username: '1:public:jan', credential: 'c' },
        { urls: 5 },
    ], expires: 1 } }), { iceServers: [
        { urls: ['stun:turn.taklab.eu:3478'] },
        { urls: ['turn:turn.taklab.eu:3478?transport=udp'], username: '1:public:jan', credential: 'c' },
    ], expires: 1 });
});

test('taklab_rtc: the sender comes from the connection, not from the browser payload', async () => {
    const cot = buildRtcCoT(FROM, msg({ from: 'ANDROID-founder' }), { now: NOW });
    const xml = await CoTParser.to_xml(cot);
    assert.match(xml, /from="ANDROID-CloudTAK-jan"/);
    assert.doesNotMatch(xml, /ANDROID-founder/);
});
