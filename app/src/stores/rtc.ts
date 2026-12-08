import { defineStore } from 'pinia';
import { ref, shallowRef } from 'vue';
import { std } from '../std.ts';
import { useMapStore } from './map.ts';
import { WorkerMessageType } from '../utils/events.ts';
import type { WorkerMessage } from '../utils/events.ts';
import { CallMachine, endText } from '../base/rtc/call-machine.ts';
import type { EndReason, Phase } from '../base/rtc/call-machine.ts';
import { isGroupKind, wireMessage } from '../base/rtc/message.ts';
import type { RtcKind, RtcMessage } from '../base/rtc/message.ts';
import { FloorControl, GroupBook, LocalGroupStorage, MeshPolicy, hasMember } from '../base/rtc/groups.ts';
import type { Member, PrivateGroup } from '../base/rtc/groups.ts';

/**
 * taklab: rozmowy bezpośrednie w CloudTAK (wideorozmowa jeden na jeden i prywatne grupy głosowe).
 *
 * Serwer przekazuje tylko sygnalizację (CoT t-x-taklab-rtc przez OTS); obraz i głos idą
 * bezpośrednio między urządzeniami albo przez przekaźnik TURN. Rozmowa działa tylko przy
 * otwartej karcie. Przy kilku kartach jednego konta rozmowy obsługuje jedna (Web Locks),
 * bo każda karta dostaje te same komunikaty.
 */

export const GATHER_MS = 3_000;
export const DISCONNECTED_MS = 10_000;
export const GROUP_TICK_MS = 15_000;
// Karty powtarzają tę samą wiadomość w ciągu milisekund. Dłuższe okno połknęłoby
// powtórzoną odmowę lub pożegnanie z kolejnego cyklu grupy (co 15 s).
const DEDUPE_MS = 5_000;
/** Para grupy, która nie połączyła się w tym czasie, jest zamykana i ponawiana w następnym cyklu. */
const PENDING_MS = 20_000;
const COUNT_DIRECT = 'taklab.rtc.count.direct';
const COUNT_RELAY = 'taklab.rtc.count.relay';

export type RtcContact = { uid: string; callsign: string };

type IceServers = RTCIceServer[];

type GroupPeer = {
    pc: RTCPeerConnection;
    floor: RTCDataChannel;
    audio: HTMLAudioElement | null;
    sdpSent: boolean;
    lost: ReturnType<typeof setTimeout> | null;
    closed: boolean;
};

function relayInStats(stats: RTCStatsReport): boolean {
    let pairId: string | undefined;
    stats.forEach((s) => {
        if (s.type === 'transport' && s.selectedCandidatePairId) pairId = s.selectedCandidatePairId;
    });
    let pair: RTCIceCandidatePairStats | undefined;
    stats.forEach((s) => {
        if (s.type !== 'candidate-pair') return;
        if (pairId ? s.id === pairId : (s.nominated && s.state === 'succeeded')) pair = s as RTCIceCandidatePairStats;
    });
    if (!pair) return false;
    const local = stats.get(pair.localCandidateId) as { candidateType?: string } | undefined;
    const remote = stats.get(pair.remoteCandidateId) as { candidateType?: string } | undefined;
    return local?.candidateType === 'relay' || remote?.candidateType === 'relay';
}

function waitForGathering(pc: RTCPeerConnection): Promise<void> {
    if (pc.iceGatheringState === 'complete') return Promise.resolve();
    return new Promise((resolve) => {
        const done = () => {
            clearTimeout(timer);
            pc.removeEventListener('icegatheringstatechange', check);
            resolve();
        };
        const check = () => {
            if (pc.iceGatheringState === 'complete') done();
        };
        const timer = setTimeout(done, GATHER_MS);
        pc.addEventListener('icegatheringstatechange', check);
    });
}

export const useRtcStore = defineStore('rtc', () => {
    const started = ref(false);
    const leader = ref(false);
    const selfUid = ref('');
    const selfCallsign = ref('');

    // ---- wideorozmowa ----
    const phase = ref<Phase>('idle');
    const peerCallsign = ref('');
    const endMessage = ref('');
    const micOn = ref(true);
    const relayed = ref(false);
    const localStream = shallowRef<MediaStream | null>(null);
    const remoteStream = shallowRef<MediaStream | null>(null);

    // ---- obecność i licznik ----
    const contacts = ref<RtcContact[]>([]);
    const counts = ref({ direct: Number(localStorage.getItem(COUNT_DIRECT) || 0), relay: Number(localStorage.getItem(COUNT_RELAY) || 0) });

    // ---- grupy ----
    const groups = ref<PrivateGroup[]>([]);
    const activeGroupId = ref<string | null>(null);
    const connectedPeers = ref<string[]>([]);
    const talker = ref<string | null>(null);
    const talking = ref(false);
    const groupStale = ref(false);
    const groupNotice = ref('');

    let machine: CallMachine | null = null;
    let book: GroupBook | null = null;
    let pc: RTCPeerConnection | null = null;
    let pendingRemote: { type: 'offer' | 'answer'; sdp: string } | null = null;
    let disconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let ringTone: { stop: () => void } | null = null;
    let ice: { servers: IceServers; until: number } | null = null;
    const seen = new Map<string, number>();

    const peers = new Map<string, GroupPeer>();
    const pendingPeers = new Set<string>();
    const pendingSince = new Map<string, number>();
    const relayCounted = new Set<string>();
    let available = new Set<string>();
    let floor: FloorControl | null = null;
    let groupMic: MediaStream | null = null;
    let groupMicPromise: Promise<MediaStream> | null = null;

    // ------------------------------------------------------------------
    // start i komunikaty

    async function start(): Promise<void> {
        if (started.value) return;
        started.value = true;
        const mapStore = useMapStore();
        selfUid.value = await mapStore.worker.profile.uid();
        selfCallsign.value = mapStore.callsign || selfUid.value;

        machine = new CallMachine(selfUid.value, selfCallsign.value, {
            send: (m, dest) => send(m, dest),
            startMedia: (caller) => { void startMedia(caller); },
            applyRemote: (type, sdp) => { void applyRemote(type, sdp); },
            stopMedia: () => stopMedia(),
            ring: (on) => ring(on),
            cameraBusy: () => false,
            changed: () => syncCall(),
        }, {
            schedule: (fn, ms) => setTimeout(fn, ms),
            cancel: (token) => clearTimeout(token as ReturnType<typeof setTimeout>),
        });

        book = new GroupBook(selfUid.value, selfCallsign.value, new LocalGroupStorage(), {
            send: (kind, groupId, dest, data) => send({ kind, session: groupId, from: selfUid.value, callsign: selfCallsign.value, data }, dest),
            changed: () => onGroupsChanged(),
        });
        groups.value = book.groups();

        const channel = new BroadcastChannel('cloudtak');
        channel.onmessage = (event: MessageEvent<WorkerMessage>) => {
            const msg = event.data;
            if (!leader.value || !msg || msg.type !== WorkerMessageType.Rtc_Message) return;
            onMessage(msg.body as RtcMessage);
        };

        const locks = (navigator as Navigator & { locks?: LockManager }).locks;
        if (locks) {
            void locks.request('taklab-rtc', () => {
                leader.value = true;
                return new Promise<void>(() => { /* trzymane do zamknięcia karty */ });
            });
        } else {
            leader.value = true;
        }

        // Karta żyje tak długo jak strona: zegar grup nie jest nigdy zatrzymywany
        setInterval(() => { void groupTick(); }, GROUP_TICK_MS);
        void refreshContacts();
    }

    function isDuplicate(m: RtcMessage): boolean {
        const now = Date.now();
        for (const [k, at] of seen) if (now - at > DEDUPE_MS) seen.delete(k);
        const key = `${m.kind}|${m.session}|${m.from}|${JSON.stringify(m.data)}`;
        if (seen.has(key)) return true;
        seen.set(key, now);
        return false;
    }

    function onMessage(m: RtcMessage): void {
        if (!machine || !book || isDuplicate(m)) return;
        if (isGroupKind(m.kind)) onGroupMessage(m);
        else machine.onMessage(m);
    }

    function send(m: RtcMessage, dest: string): void {
        const mapStore = useMapStore();
        void mapStore.worker.conn.sendCOT(wireMessage(m, dest), 'taklab_rtc');
    }

    async function iceServers(): Promise<IceServers | null> {
        const now = Date.now() / 1000;
        if (ice && ice.until > now) return ice.servers;
        const res = await std('/api/taklab/rtc') as { rtc: { iceServers: IceServers; expires: number | null } | null };
        if (!res.rtc) return null;
        // Poświadczenie TURN odnawiane z zapasem 5 minut
        ice = { servers: res.rtc.iceServers, until: res.rtc.expires ? res.rtc.expires - 300 : now + 3600 };
        return ice.servers;
    }

    async function refreshContacts(): Promise<RtcContact[]> {
        const mapStore = useMapStore();
        const cots = await mapStore.worker.db.filter('properties.metadata.taklab_rtc_cap = true');
        const now = Date.now();
        const list: RtcContact[] = [];
        for (const cot of cots) {
            if (cot.id === selfUid.value) continue;
            if (cot.properties.stale && +new Date(cot.properties.stale) < now) continue;
            list.push({ uid: cot.id, callsign: cot.properties.callsign || cot.id });
        }
        list.sort((a, b) => a.callsign.localeCompare(b.callsign));
        contacts.value = list;
        available = new Set(list.map((c) => c.uid));
        return list;
    }

    function count(relay: boolean): void {
        const key = relay ? COUNT_RELAY : COUNT_DIRECT;
        const next = Number(localStorage.getItem(key) || 0) + 1;
        localStorage.setItem(key, String(next));
        counts.value = { ...counts.value, [relay ? 'relay' : 'direct']: next };
    }

    // ------------------------------------------------------------------
    // wideorozmowa

    function syncCall(): void {
        if (!machine) return;
        phase.value = machine.phase;
        peerCallsign.value = machine.peerCallsign || '';
        if (machine.phase === 'idle') {
            endMessage.value = endText(machine.lastEnd);
        } else {
            endMessage.value = '';
        }
        applyGroupMute();
    }

    async function dial(contact: RtcContact): Promise<void> {
        if (!machine) return;
        if (!(await iceServers())) {
            endMessage.value = endText('no-server-support');
            return;
        }
        machine.dial(contact.uid, contact.callsign);
    }

    function accept(): void { machine?.accept(); }

    function decline(): void { machine?.decline(); }

    function hangup(): void { machine?.hangup(); }

    function setMic(on: boolean): void {
        micOn.value = on;
        for (const t of localStream.value?.getAudioTracks() || []) t.enabled = on;
    }

    async function startMedia(caller: boolean): Promise<void> {
        let servers: IceServers | null;
        try {
            servers = await iceServers();
        } catch {
            servers = null;
        }
        if (!servers) {
            machine?.onMediaFailed('no-server-support');
            return;
        }
        let stream: MediaStream;
        try {
            stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 480 } }, audio: true });
        } catch {
            // Komputer bez kamery: rozmawia głosem, a obraz rozmówcy i tak odbiera
            try {
                stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
            } catch {
                machine?.onMediaFailed('camera-busy');
                return;
            }
        }
        if (!machine || machine.phase === 'idle') {
            for (const t of stream.getTracks()) t.stop();
            return;
        }
        localStream.value = stream;
        setMic(micOn.value);
        relayed.value = false;
        const conn = new RTCPeerConnection({ iceServers: servers, bundlePolicy: 'max-bundle', rtcpMuxPolicy: 'require' });
        pc = conn;
        for (const t of stream.getTracks()) conn.addTrack(t, stream);
        if (!stream.getVideoTracks().length) conn.addTransceiver('video', { direction: 'recvonly' });
        const remote = new MediaStream();
        remoteStream.value = remote;
        conn.ontrack = (e) => {
            remote.addTrack(e.track);
            remoteStream.value = new MediaStream(remote.getTracks());
        };
        conn.onconnectionstatechange = () => {
            if (pc !== conn) return;
            const s = conn.connectionState;
            if (s === 'connected') {
                if (disconnectTimer) clearTimeout(disconnectTimer);
                disconnectTimer = null;
                const wasActive = machine?.phase === 'active';
                machine?.onConnected();
                if (!wasActive) {
                    void conn.getStats().then((stats) => {
                        relayed.value = relayInStats(stats);
                        count(relayed.value);
                    });
                }
            } else if (s === 'disconnected') {
                if (disconnectTimer) clearTimeout(disconnectTimer);
                disconnectTimer = setTimeout(() => machine?.onPeerLost(), DISCONNECTED_MS);
            } else if (s === 'failed') {
                machine?.onPeerLost();
            }
        };
        if (caller) {
            await conn.setLocalDescription(await conn.createOffer());
            await waitForGathering(conn);
            if (pc === conn && conn.localDescription) machine?.onLocalSdp('offer', conn.localDescription.sdp);
        }
        if (pendingRemote) {
            const p = pendingRemote;
            pendingRemote = null;
            await applyRemote(p.type, p.sdp);
        }
    }

    async function applyRemote(type: 'offer' | 'answer', sdp: string): Promise<void> {
        const conn = pc;
        if (!conn) {
            pendingRemote = { type, sdp };
            return;
        }
        try {
            await conn.setRemoteDescription({ type, sdp });
            if (type === 'offer') {
                await conn.setLocalDescription(await conn.createAnswer());
                await waitForGathering(conn);
                if (pc === conn && conn.localDescription) machine?.onLocalSdp('answer', conn.localDescription.sdp);
            }
        } catch {
            machine?.onMediaFailed('failed');
        }
    }

    function stopMedia(): void {
        if (disconnectTimer) clearTimeout(disconnectTimer);
        disconnectTimer = null;
        pendingRemote = null;
        if (pc) {
            pc.ontrack = null;
            pc.onconnectionstatechange = null;
            pc.close();
            pc = null;
        }
        for (const t of localStream.value?.getTracks() || []) t.stop();
        localStream.value = null;
        remoteStream.value = null;
        micOn.value = true;
    }

    function ring(on: boolean): void {
        if (!on) {
            ringTone?.stop();
            ringTone = null;
            return;
        }
        if (ringTone) return;
        // Dzwonek z generatora; Firefox może go zablokować do pierwszego kliknięcia na stronie
        try {
            const ctx = new AudioContext();
            const gain = ctx.createGain();
            gain.gain.value = 0.15;
            gain.connect(ctx.destination);
            const timer = setInterval(() => {
                const osc = ctx.createOscillator();
                osc.frequency.value = 880;
                osc.connect(gain);
                osc.start();
                osc.stop(ctx.currentTime + 0.4);
            }, 1500);
            ringTone = { stop: () => { clearInterval(timer); void ctx.close(); } };
        } catch {
            ringTone = null;
        }
    }

    // ------------------------------------------------------------------
    // grupy

    function onGroupsChanged(): void {
        if (!book) return;
        groups.value = book.groups();
        const g = activeGroup();
        if (activeGroupId.value && !g) {
            deactivateGroup();
            groupNotice.value = 'Grupy już nie ma albo cię z niej usunięto';
        } else if (g) {
            groupStale.value = false;
            const all = new Set<string>([...peers.keys(), ...pendingPeers]);
            for (const uid of MeshPolicy.toClose(g, all)) {
                bye(uid);
                closePeer(uid);
            }
            void connectMissing();
        }
    }

    function activeGroup(): PrivateGroup | null {
        return book && activeGroupId.value ? book.get(activeGroupId.value) : null;
    }

    function createGroup(name: string): PrivateGroup | null {
        return book ? book.create(name.trim() || 'Grupa') : null;
    }

    function addMember(groupId: string, m: Member): void { book?.add(groupId, m); }

    function removeMember(groupId: string, uid: string): void { book?.remove(groupId, uid); }

    function deleteGroup(groupId: string): void { book?.delete(groupId); }

    function leaveGroup(groupId: string): void { book?.leave(groupId); }

    function isFounder(g: PrivateGroup): boolean { return !!book && book.isFounder(g); }

    async function activateGroup(groupId: string): Promise<void> {
        if (activeGroupId.value === groupId || !book?.get(groupId)) return;
        deactivateGroup();
        activeGroupId.value = groupId;
        floor = new FloorControl(selfUid.value);
        groupStale.value = false;
        groupNotice.value = '';
        await refreshContacts();
        await connectMissing();
    }

    function deactivateGroup(): void {
        if (!activeGroupId.value) return;
        if (talking.value) pttUp();
        for (const uid of new Set([...peers.keys(), ...pendingPeers])) {
            bye(uid);
            closePeer(uid);
        }
        relayCounted.clear();
        activeGroupId.value = null;
        floor = null;
        talker.value = null;
        if (groupMic) {
            for (const t of groupMic.getTracks()) t.stop();
            groupMic = null;
            groupMicPromise = null;
        }
    }

    function pttDown(): void {
        if (!floor || talking.value) return;
        if (machine && machine.phase !== 'idle') {
            groupNotice.value = 'Trwa wideorozmowa: grupa jest wyciszona';
            return;
        }
        if (!connectedPeers.value.length) {
            groupNotice.value = 'Nikt z grupy nie jest połączony';
            return;
        }
        const at = Date.now();
        if (!floor.press(at)) {
            groupNotice.value = `Kanał zajęty: nadaje ${talkerName()}`;
            return;
        }
        groupNotice.value = '';
        talking.value = true;
        setGroupMic(true);
        sendFloor({ t: 'talk', on: true, at });
        talker.value = talkerName();
    }

    function pttUp(): void {
        if (!talking.value) return;
        talking.value = false;
        setGroupMic(false);
        floor?.release();
        sendFloor({ t: 'talk', on: false });
        talker.value = talkerName();
    }

    function talkerName(): string | null {
        const g = activeGroup();
        const h = floor?.holder();
        if (!g || !h) return null;
        return g.members.find((m) => m.uid === h)?.callsign || h;
    }

    function setGroupMic(on: boolean): void {
        for (const t of groupMic?.getAudioTracks() || []) t.enabled = on;
    }

    function sendFloor(o: Record<string, unknown>): void {
        const json = JSON.stringify(o);
        for (const p of peers.values()) if (p.floor.readyState === 'open') p.floor.send(json);
    }

    function applyGroupMute(): void {
        const muted = !!machine && machine.phase !== 'idle';
        if (muted && talking.value) pttUp();
        for (const p of peers.values()) if (p.audio) p.audio.muted = muted;
    }

    async function micForGroup(): Promise<MediaStream> {
        if (groupMic) return groupMic;
        if (!groupMicPromise) {
            groupMicPromise = navigator.mediaDevices.getUserMedia({ audio: true, video: false }).then((s) => {
                for (const t of s.getAudioTracks()) t.enabled = talking.value;
                groupMic = s;
                return s;
            });
        }
        return groupMicPromise;
    }

    function onGroupMessage(m: RtcMessage): void {
        if (!book) return;
        if (m.kind === 'group-sync' || m.kind === 'group-leave') {
            book.onMessage(m.kind, m.session, m.from, m.data);
            return;
        }
        const g = activeGroup();
        if (!g || g.id !== m.session || !hasMember(g, m.from)) return;
        switch (m.kind) {
            case 'group-offer': {
                const d = MeshPolicy.onOffer(g, m.from, typeof m.data.version === 'number' ? m.data.version : -1);
                if (d === 'refuse') {
                    send({ kind: 'group-refuse', session: g.id, from: selfUid.value, callsign: selfCallsign.value, data: { version: g.version } }, m.from);
                } else if (d === 'accept' && typeof m.data.sdp === 'string') {
                    void answerPeer(m.from, m.data.sdp);
                }
                break;
            }
            case 'group-answer': {
                const p = peers.get(m.from);
                if (p && pendingPeers.has(m.from) && typeof m.data.sdp === 'string') {
                    void p.pc.setRemoteDescription({ type: 'answer', sdp: m.data.sdp }).catch(() => closePeer(m.from));
                }
                break;
            }
            case 'group-refuse':
                if (typeof m.data.version === 'number' && m.data.version > g.version) groupStale.value = true;
                closePeer(m.from);
                break;
            case 'group-bye':
                closePeer(m.from);
                break;
            default:
                break;
        }
    }

    async function newPeer(uid: string): Promise<GroupPeer | null> {
        const servers = await iceServers().catch(() => null);
        if (!servers) return null;
        const mic = await micForGroup().catch(() => null);
        if (!mic) {
            groupNotice.value = 'Przeglądarka nie dała dostępu do mikrofonu';
            return null;
        }
        closePeer(uid);
        const conn = new RTCPeerConnection({ iceServers: servers, bundlePolicy: 'max-bundle', rtcpMuxPolicy: 'require' });
        for (const t of mic.getAudioTracks()) conn.addTrack(t, mic);
        // Uzgodniony kanał id 0 po obu stronach, jak we wtyczce (GroupEngine)
        const dc = conn.createDataChannel('taklab-floor', { negotiated: true, id: 0, ordered: true });
        const peer: GroupPeer = { pc: conn, floor: dc, audio: null, sdpSent: false, lost: null, closed: false };
        dc.onmessage = (e) => onFloor(uid, String(e.data));
        conn.ontrack = (e) => {
            if (e.track.kind !== 'audio') return;
            const el = new Audio();
            el.autoplay = true;
            el.srcObject = new MediaStream([e.track]);
            el.muted = !!machine && machine.phase !== 'idle';
            void el.play().catch(() => {
                groupNotice.value = 'Kliknij w dowolnym miejscu strony, żeby słyszeć grupę';
            });
            peer.audio = el;
        };
        conn.onconnectionstatechange = () => {
            if (peer.closed) return;
            const s = conn.connectionState;
            if (s === 'connected') {
                if (peer.lost) clearTimeout(peer.lost);
                peer.lost = null;
                pendingPeers.delete(uid);
                if (!connectedPeers.value.includes(uid)) connectedPeers.value = [...connectedPeers.value, uid];
                if (!relayCounted.has(uid)) {
                    relayCounted.add(uid);
                    void conn.getStats().then((stats) => count(relayInStats(stats)));
                }
            } else if (s === 'disconnected') {
                if (peer.lost) clearTimeout(peer.lost);
                peer.lost = setTimeout(() => closePeer(uid), DISCONNECTED_MS);
            } else if (s === 'failed') {
                closePeer(uid);
            }
        };
        peers.set(uid, peer);
        pendingPeers.add(uid);
        pendingSince.set(uid, Date.now());
        return peer;
    }

    async function sendPeerSdp(uid: string, peer: GroupPeer, kind: 'group-offer' | 'group-answer'): Promise<void> {
        await waitForGathering(peer.pc);
        const g = activeGroup();
        if (peer.closed || peer.sdpSent || !g || !peer.pc.localDescription) return;
        peer.sdpSent = true;
        send({ kind, session: g.id, from: selfUid.value, callsign: selfCallsign.value, data: { version: g.version, sdp: peer.pc.localDescription.sdp } }, uid);
    }

    async function offerPeer(uid: string): Promise<void> {
        const peer = await newPeer(uid);
        if (!peer) return;
        try {
            await peer.pc.setLocalDescription(await peer.pc.createOffer());
            await sendPeerSdp(uid, peer, 'group-offer');
        } catch {
            closePeer(uid);
        }
    }

    async function answerPeer(uid: string, sdp: string): Promise<void> {
        const peer = await newPeer(uid);
        if (!peer) return;
        try {
            await peer.pc.setRemoteDescription({ type: 'offer', sdp });
            await peer.pc.setLocalDescription(await peer.pc.createAnswer());
            await sendPeerSdp(uid, peer, 'group-answer');
        } catch {
            closePeer(uid);
        }
    }

    function closePeer(uid: string): void {
        const p = peers.get(uid);
        if (p) {
            p.closed = true;
            if (p.lost) clearTimeout(p.lost);
            p.floor.onmessage = null;
            p.pc.ontrack = null;
            p.pc.onconnectionstatechange = null;
            p.pc.close();
            if (p.audio) {
                p.audio.pause();
                p.audio.srcObject = null;
            }
            peers.delete(uid);
        }
        pendingPeers.delete(uid);
        pendingSince.delete(uid);
        relayCounted.delete(uid);
        connectedPeers.value = connectedPeers.value.filter((x) => x !== uid);
        floor?.onPeerGone(uid);
        talker.value = talkerName();
    }

    function bye(uid: string): void {
        if (!activeGroupId.value) return;
        send({ kind: 'group-bye', session: activeGroupId.value, from: selfUid.value, callsign: selfCallsign.value, data: {} }, uid);
    }

    function onFloor(uid: string, json: string): void {
        const g = activeGroup();
        // nadawać może tylko połączony członek aktywnej grupy
        if (!floor || !g || !hasMember(g, uid) || !connectedPeers.value.includes(uid)) return;
        try {
            const o = JSON.parse(json) as { t?: string; on?: boolean; at?: number };
            if (o.t !== 'talk') return;
            const wasTalking = floor.amTalking();
            floor.onTalk(uid, o.on === true, typeof o.at === 'number' ? o.at : 0);
            if (wasTalking && !floor.amTalking()) {
                talking.value = false;
                setGroupMic(false);
                // reszta grupy musi wiedzieć, że przegrany już nie nadaje
                sendFloor({ t: 'talk', on: false });
                groupNotice.value = `Kanał zajęty: nadaje ${talkerName()}`;
            }
            talker.value = talkerName();
        } catch {
            // obcy format: pomiń
        }
    }

    async function connectMissing(): Promise<void> {
        const g = activeGroup();
        if (!g) return;
        const busy = new Set<string>([...peers.keys(), ...pendingPeers]);
        for (const uid of MeshPolicy.toConnect(g, selfUid.value, busy, available)) {
            await offerPeer(uid);
        }
    }

    async function groupTick(): Promise<void> {
        if (!leader.value || !book) return;
        await refreshContacts().catch(() => []);
        for (const uid of available) book.onSeen(uid);
        const now = Date.now();
        for (const [uid, since] of [...pendingSince]) {
            if (pendingPeers.has(uid) && now - since >= PENDING_MS) closePeer(uid);
        }
        await connectMissing();
    }

    return {
        started, leader, selfUid, phase, peerCallsign, endMessage, micOn, relayed, localStream, remoteStream,
        contacts, counts, groups, activeGroupId, connectedPeers, talker, talking, groupStale, groupNotice,
        start, refreshContacts, dial, accept, decline, hangup, setMic,
        createGroup, addMember, removeMember, deleteGroup, leaveGroup, isFounder, activateGroup, deactivateGroup,
        pttDown, pttUp,
    };
});

export type { RtcKind, EndReason };
