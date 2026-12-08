import type { RtcKind, RtcMessage } from './message.ts';
import { newSession } from './message.ts';

/**
 * taklab: stan wideorozmowy jeden na jeden, przeniesiony 1:1 z CallMachine.java wtyczki.
 * Dzwoniący INVITE → odbierający dzwoni → ACCEPT (odbierający włącza kamerę) → dzwoniący
 * włącza kamerę i wysyła OFFER → ANSWER → ACTIVE. Pełne SDP z kandydatami, bez trickle ICE.
 */

export const RING_MS = 30_000;
export const CONNECT_MS = 20_000;

export type Phase = 'idle' | 'calling' | 'ringing' | 'connecting' | 'active';
export type EndReason = 'hangup' | 'declined' | 'busy' | 'unavailable' | 'failed' | 'camera-busy' | 'no-server-support';

export interface CallEffects {
    send(m: RtcMessage, dest: string): void;
    startMedia(caller: boolean): void;
    applyRemote(type: 'offer' | 'answer', sdp: string): void;
    stopMedia(): void;
    ring(on: boolean): void;
    cameraBusy(): boolean;
    changed(): void;
}

export interface CallTimer {
    schedule(fn: () => void, ms: number): unknown;
    cancel(token: unknown): void;
}

export class CallMachine {
    phase: Phase = 'idle';
    session: string | null = null;
    peerUid: string | null = null;
    peerCallsign: string | null = null;
    lastEnd: EndReason | null = null;

    private mediaOn = false;
    private deadline: unknown = null;

    constructor(
        private readonly selfUid: string,
        private readonly selfCallsign: string,
        private readonly fx: CallEffects,
        private readonly timer: CallTimer,
        private readonly makeSession: () => string = newSession,
    ) {}

    dial(uid: string, callsign: string): boolean {
        if (this.phase !== 'idle') return false;
        if (this.fx.cameraBusy()) {
            this.lastEnd = 'camera-busy';
            this.fx.changed();
            return false;
        }
        this.session = this.makeSession();
        this.peerUid = uid;
        this.peerCallsign = callsign;
        this.phase = 'calling';
        this.send('invite', { mode: 'video' });
        this.deadline = this.timer.schedule(() => {
            this.deadline = null;
            if (this.phase === 'calling') this.endTellingPeer('unavailable');
        }, RING_MS);
        this.fx.changed();
        return true;
    }

    onMessage(m: RtcMessage): void {
        if (m.kind === 'invite') {
            this.onInvite(m);
            return;
        }
        if (this.phase === 'idle' || m.session !== this.session || m.from !== this.peerUid) return;
        switch (m.kind) {
            case 'accept':
                if (this.phase !== 'calling') return;
                this.phase = 'connecting';
                this.startMedia(true);
                this.fx.changed();
                break;
            case 'decline':
                if (this.phase !== 'calling') return;
                this.end(declineReason(m.data.reason));
                break;
            case 'offer':
            case 'answer':
                if (this.phase !== 'connecting') return;
                this.fx.applyRemote(m.kind, typeof m.data.sdp === 'string' ? m.data.sdp : '');
                break;
            case 'hangup':
                this.end('hangup');
                break;
            default:
                break;
        }
    }

    private onInvite(m: RtcMessage): void {
        if (this.phase === 'calling' && m.from === this.peerUid) {
            // Oboje zadzwonili naraz: zostaje mniejszy identyfikator, ustępujący odbiera sam
            if (this.session && m.session < this.session) {
                this.cancelDeadline();
                this.session = m.session;
                this.acceptNow();
            }
            return;
        }
        if (this.phase !== 'idle' || this.fx.cameraBusy()) {
            if (m.session !== this.session) {
                this.fx.send({ kind: 'decline', session: m.session, from: this.selfUid, callsign: this.selfCallsign, data: { reason: 'busy' } }, m.from);
            }
            return;
        }
        this.session = m.session;
        this.peerUid = m.from;
        this.peerCallsign = m.callsign;
        this.phase = 'ringing';
        this.fx.ring(true);
        this.deadline = this.timer.schedule(() => {
            this.deadline = null;
            if (this.phase === 'ringing') this.end('unavailable');
        }, RING_MS);
        this.fx.changed();
    }

    accept(): void {
        if (this.phase !== 'ringing') return;
        this.cancelDeadline();
        this.fx.ring(false);
        if (this.fx.cameraBusy()) {
            this.send('decline', { reason: 'busy' });
            this.end('camera-busy');
            return;
        }
        this.acceptNow();
    }

    private acceptNow(): void {
        this.phase = 'connecting';
        this.send('accept', {});
        this.startMedia(false);
        this.fx.changed();
    }

    decline(): void {
        if (this.phase !== 'ringing') return;
        this.send('decline', { reason: 'declined' });
        this.end('declined');
    }

    hangup(): void {
        if (this.phase === 'idle') return;
        if (this.phase === 'ringing') {
            this.decline();
            return;
        }
        this.endTellingPeer('hangup');
    }

    onLocalSdp(type: 'offer' | 'answer', sdp: string): void {
        if (this.phase !== 'connecting') return;
        this.send(type, { sdp });
    }

    onConnected(): void {
        if (this.phase !== 'connecting') return;
        this.cancelDeadline();
        this.phase = 'active';
        this.fx.changed();
    }

    onMediaFailed(reason: EndReason): void {
        if (this.phase === 'idle') return;
        this.endTellingPeer(reason);
    }

    onPeerLost(): void {
        if (this.phase === 'idle') return;
        this.endTellingPeer('failed');
    }

    private startMedia(caller: boolean): void {
        this.mediaOn = true;
        this.fx.startMedia(caller);
        this.cancelDeadline();
        this.deadline = this.timer.schedule(() => {
            this.deadline = null;
            if (this.phase === 'connecting') this.endTellingPeer('failed');
        }, CONNECT_MS);
    }

    private endTellingPeer(reason: EndReason): void {
        this.send('hangup', {});
        this.end(reason);
    }

    private end(reason: EndReason): void {
        this.cancelDeadline();
        this.fx.ring(false);
        if (this.mediaOn) {
            this.mediaOn = false;
            this.fx.stopMedia();
        }
        this.phase = 'idle';
        this.lastEnd = reason;
        this.fx.changed();
    }

    private cancelDeadline(): void {
        if (this.deadline !== null) {
            this.timer.cancel(this.deadline);
            this.deadline = null;
        }
    }

    private send(kind: RtcKind, data: Record<string, unknown>): void {
        if (!this.session || !this.peerUid) return;
        this.fx.send({ kind, session: this.session, from: this.selfUid, callsign: this.selfCallsign, data }, this.peerUid);
    }
}

function declineReason(reason: unknown): EndReason {
    if (reason === 'busy') return 'busy';
    if (reason === 'unavailable') return 'unavailable';
    return 'declined';
}

/** Tekst zakończenia dla człowieka; ten sam co we wtyczce (CallController.endText). */
export function endText(reason: EndReason | null): string {
    switch (reason) {
        case null: return '';
        case 'declined': return 'Rozmówca odrzucił połączenie';
        case 'busy': return 'Rozmówca jest zajęty';
        case 'unavailable': return 'Rozmówca nie odbiera';
        case 'failed': return 'Nie udało się połączyć';
        case 'camera-busy': return 'Kamera albo mikrofon są niedostępne';
        case 'no-server-support': return 'Serwer nie obsługuje rozmów bezpośrednich';
        default: return 'Rozmowa zakończona';
    }
}
