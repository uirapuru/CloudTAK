import { describe, it, expect, beforeEach } from 'vitest';
import { CallMachine, CONNECT_MS, RING_MS, endText } from './call-machine.ts';
import type { CallEffects } from './call-machine.ts';
import { decodeData, encodeData, rtcMessageOf, wireMessage } from './message.ts';
import type { RtcKind, RtcMessage } from './message.ts';
import { FloorControl, GroupBook, MeshPolicy, createGroup, groupFromJson, withMember, withoutMember } from './groups.ts';
import type { GroupStorage, PrivateGroup } from './groups.ts';

class Clock {
    now = 0;
    tasks: Array<{ at: number; fn: () => void; id: number }> = [];
    private next = 0;
    schedule(fn: () => void, ms: number): unknown {
        const id = ++this.next;
        this.tasks.push({ at: this.now + ms, fn, id });
        return id;
    }
    cancel(token: unknown): void {
        this.tasks = this.tasks.filter((t) => t.id !== token);
    }
    advance(ms: number): void {
        this.now += ms;
        for (const t of this.tasks.filter((x) => x.at <= this.now)) {
            this.tasks = this.tasks.filter((x) => x !== t);
            t.fn();
        }
    }
}

class Fx implements CallEffects {
    sent: Array<{ m: RtcMessage; dest: string }> = [];
    media: boolean[] = [];
    remote: string[] = [];
    stopped = 0;
    ringing = false;
    busy = false;
    send(m: RtcMessage, dest: string): void { this.sent.push({ m, dest }); }
    startMedia(caller: boolean): void { this.media.push(caller); }
    applyRemote(type: 'offer' | 'answer', sdp: string): void { this.remote.push(`${type}:${sdp}`); }
    stopMedia(): void { this.stopped++; }
    ring(on: boolean): void { this.ringing = on; }
    cameraBusy(): boolean { return this.busy; }
    changed(): void { /* UI */ }
    last(): RtcMessage { return this.sent[this.sent.length - 1].m; }
}

function msg(kind: RtcKind, session: string, from: string, data: Record<string, unknown> = {}): RtcMessage {
    return { kind, session, from, callsign: from, data, account: from.toLowerCase() };
}

describe('rtc message', () => {
    it('reads data written by the ATAK plugin (base64 of UTF-8 JSON)', () => {
        const fromPlugin = Buffer.from(JSON.stringify({ reason: 'zajęty' }), 'utf8').toString('base64');
        expect(decodeData(fromPlugin)).toEqual({ reason: 'zajęty' });
        expect(decodeData(encodeData({ sdp: 'v=0 ż' }))).toEqual({ sdp: 'v=0 ż' });
        expect(decodeData('!!')).toBeNull();
    });

    it('takes only stamped signalling from a task', () => {
        const data = encodeData({ mode: 'video' });
        const task = { properties: { type: 't-x-taklab-rtc', metadata: { taklab_rtc: { kind: 'invite', session: 's1', from: 'B', callsign: 'Bob', data, account: 'bob' } } } };
        expect(rtcMessageOf(task)?.data).toEqual({ mode: 'video' });
        expect(rtcMessageOf({ properties: { type: 't-x-taklab-rtc', metadata: { taklab_rtc: { ...task.properties.metadata.taklab_rtc, account: '' } } } })).toBeNull();
        expect(rtcMessageOf({ properties: { type: 't-x-taklab-camera-r', metadata: task.properties.metadata } })).toBeNull();
        expect(rtcMessageOf({ properties: { type: 't-x-taklab-rtc', metadata: { taklab_rtc: { ...task.properties.metadata.taklab_rtc, kind: 'ring' } } } })).toBeNull();
    });

    it('wire message for the server', () => {
        const w = wireMessage({ kind: 'hangup', session: 's', from: 'A', callsign: 'Ala', data: {} }, 'B');
        expect(w).toEqual({ dest: 'B', kind: 'hangup', session: 's', from: 'A', callsign: 'Ala', data: encodeData({}) });
    });
});

describe('call machine', () => {
    let fx: Fx;
    let clock: Clock;
    let a: CallMachine;

    beforeEach(() => {
        fx = new Fx();
        clock = new Clock();
        a = new CallMachine('A', 'Ala', fx, clock, () => 's-a');
    });

    it('caller: invite, accept, media as caller, offer, active', () => {
        expect(a.dial('B', 'Bob')).toBe(true);
        expect(fx.last().kind).toBe('invite');
        expect(fx.sent[0].dest).toBe('B');
        a.onMessage(msg('accept', 's-a', 'B'));
        expect(a.phase).toBe('connecting');
        expect(fx.media).toEqual([true]);
        a.onLocalSdp('offer', 'O');
        expect(fx.last()).toMatchObject({ kind: 'offer', data: { sdp: 'O' } });
        a.onMessage(msg('answer', 's-a', 'B', { sdp: 'X' }));
        expect(fx.remote).toEqual(['answer:X']);
        a.onConnected();
        expect(a.phase).toBe('active');
    });

    it('callee: rings, accept starts media as answerer', () => {
        a.onMessage(msg('invite', 's-b', 'B'));
        expect(a.phase).toBe('ringing');
        expect(fx.ringing).toBe(true);
        a.accept();
        expect(fx.last().kind).toBe('accept');
        expect(fx.media).toEqual([false]);
        expect(fx.ringing).toBe(false);
    });

    it('nobody answers: unavailable after RING_MS and hangup sent', () => {
        a.dial('B', 'Bob');
        clock.advance(RING_MS);
        expect(a.phase).toBe('idle');
        expect(a.lastEnd).toBe('unavailable');
        expect(fx.last().kind).toBe('hangup');
    });

    it('media does not connect: failed after CONNECT_MS', () => {
        a.dial('B', 'Bob');
        a.onMessage(msg('accept', 's-a', 'B'));
        clock.advance(CONNECT_MS);
        expect(a.lastEnd).toBe('failed');
        expect(fx.stopped).toBe(1);
    });

    it('second caller gets busy', () => {
        a.onMessage(msg('invite', 's-b', 'B'));
        a.onMessage(msg('invite', 's-c', 'C'));
        expect(fx.last()).toMatchObject({ kind: 'decline', session: 's-c', data: { reason: 'busy' } });
        expect(fx.sent[fx.sent.length - 1].dest).toBe('C');
    });

    it('crossed invites: the smaller session wins and the other side accepts it', () => {
        a.dial('B', 'Bob');
        a.onMessage(msg('invite', 's-0', 'B'));
        expect(a.session).toBe('s-0');
        expect(fx.last().kind).toBe('accept');
        const b = new CallMachine('B', 'Bob', new Fx(), new Clock(), () => 's-0');
        b.dial('A', 'Ala');
        b.onMessage(msg('invite', 's-a', 'A'));
        expect(b.session).toBe('s-0');
        expect(b.phase).toBe('calling');
    });

    it('messages from someone else or another session are ignored', () => {
        a.dial('B', 'Bob');
        a.onMessage(msg('accept', 's-a', 'C'));
        a.onMessage(msg('accept', 'other', 'B'));
        expect(a.phase).toBe('calling');
    });

    it('declined and camera busy', () => {
        a.dial('B', 'Bob');
        a.onMessage(msg('decline', 's-a', 'B', { reason: 'declined' }));
        expect(a.lastEnd).toBe('declined');
        fx.busy = true;
        expect(a.dial('B', 'Bob')).toBe(false);
        expect(endText(a.lastEnd)).toBe('Kamera albo mikrofon są niedostępne');
    });
});

class MemStore implements GroupStorage {
    m = new Map<string, PrivateGroup>();
    all(): PrivateGroup[] { return [...this.m.values()]; }
    get(id: string): PrivateGroup | null { return this.m.get(id) || null; }
    put(g: PrivateGroup): void { this.m.set(g.id, g); }
    remove(id: string): void { this.m.delete(id); }
}

describe('groups', () => {
    function book(uid: string, now = () => 0) {
        const sent: Array<{ kind: RtcKind; id: string; dest: string; data: Record<string, unknown> }> = [];
        const store = new MemStore();
        const b = new GroupBook(uid, uid, store, { send: (kind, id, dest, data) => sent.push({ kind, id, dest, data }), changed: () => {} }, now, () => 'g1');
        return { b, sent, store };
    }

    it('founder adds, member accepts only newer sync from the founder', () => {
        const f = book('A');
        const m = book('B');
        f.b.create('Zespół');
        f.b.add('g1', { uid: 'B', callsign: 'Bob' });
        const sync = f.sent.find((s) => s.dest === 'B')!;
        m.b.onMessage('group-sync', 'g1', 'X', sync.data);
        expect(m.b.get('g1')).toBeNull();
        m.b.onMessage('group-sync', 'g1', 'A', sync.data);
        expect(m.b.get('g1')?.version).toBe(2);
        m.b.onMessage('group-sync', 'g1', 'A', { group: { ...(sync.data.group as object), version: 1 } });
        expect(m.b.get('g1')?.version).toBe(2);
    });

    it('removed member drops the group; delete reaches everyone', () => {
        const f = book('A');
        const m = book('B');
        f.b.create('Z');
        f.b.add('g1', { uid: 'B', callsign: 'Bob' });
        m.b.onMessage('group-sync', 'g1', 'A', f.sent[f.sent.length - 1].data);
        f.b.remove('g1', 'B');
        m.b.onMessage('group-sync', 'g1', 'A', f.sent[f.sent.length - 1].data);
        expect(m.b.get('g1')).toBeNull();
        expect(f.b.get('g1')?.members.map((x) => x.uid)).toEqual(['A']);
    });

    it('resync at most every RESYNC_MS', () => {
        let now = 0;
        const f = book('A', () => now);
        f.b.create('Z');
        f.b.add('g1', { uid: 'B', callsign: 'Bob' });
        const n = f.sent.length;
        f.b.onSeen('B');
        expect(f.sent.length).toBe(n);
        now = 60_000;
        f.b.onSeen('B');
        expect(f.sent.length).toBe(n + 1);
    });

    it('group JSON from the plugin', () => {
        const g = groupFromJson({ id: 'g', name: 'G', founder: 'A', version: 3, members: [{ uid: 'A', callsign: 'Ala' }, { uid: 'B', callsign: 'Bob' }] });
        expect(g?.members.length).toBe(2);
        expect(groupFromJson({ id: 'g', founder: 'Z', version: 1, members: [{ uid: 'A' }] })).toBeNull();
    });

    it('mesh: offers to bigger uids, refuses older lists', () => {
        const g = withMember(withMember(createGroup('g', 'G', { uid: 'A', callsign: 'A' }), { uid: 'B', callsign: 'B' }), { uid: 'C', callsign: 'C' });
        expect(MeshPolicy.toConnect(g, 'A', new Set(), new Set(['B', 'C']))).toEqual(['B', 'C']);
        expect(MeshPolicy.toConnect(g, 'B', new Set(), new Set(['A', 'C']))).toEqual(['C']);
        expect(MeshPolicy.onOffer(g, 'B', 3)).toBe('accept');
        expect(MeshPolicy.onOffer(g, 'B', 2)).toBe('refuse');
        expect(MeshPolicy.onOffer(g, 'B', 4)).toBe('ignore');
        expect(MeshPolicy.onOffer(withoutMember(g, 'C'), 'C', 3)).toBe('ignore');
        expect(MeshPolicy.toClose(withoutMember(g, 'C'), new Set(['B', 'C']))).toEqual(['C']);
    });

    it('uid order matches Java String.compareTo (who sends the offer)', () => {
        // ANDROID-… < ANDROID-CloudTAK-… zależy od kodów znaków jak w Javie
        expect(MeshPolicy.iOffer('ANDROID-CloudTAK-jan', 'ANDROID-a1b2')).toBe(true);
        expect(MeshPolicy.iOffer('ANDROID-a1b2', 'ANDROID-CloudTAK-jan')).toBe(false);
        expect(MeshPolicy.iOffer('Z', 'a')).toBe(true);
    });

    it('floor: simultaneous presses resolve the same on both sides', () => {
        const a = new FloorControl('A');
        const b = new FloorControl('B');
        a.press(1000);
        b.press(1000);
        a.onTalk('B', true, 1000);
        b.onTalk('A', true, 1000);
        expect(a.holder()).toBe('A');
        expect(b.holder()).toBe('A');
        expect(b.lostFloor()).toBe(true);
        expect(b.press(1200)).toBe(false);
        a.release();
        b.onTalk('A', false, 0);
        expect(b.press(1300)).toBe(true);
    });
});
