/**
 * taklab: komunikat sygnalizacji rozmów bezpośrednich (kontrakt z wtyczką ATAK, RtcMessage.java).
 * Treść (data) to JSON w base64 UTF-8. Odebrany komunikat ma konto nadawcy z podpisu OTS.
 */

export const RTC_TASK_TYPE = 't-x-taklab-rtc';

export const RTC_KINDS = [
    'invite', 'accept', 'decline', 'offer', 'answer', 'hangup',
    'group-sync', 'group-leave', 'group-offer', 'group-answer', 'group-refuse', 'group-bye',
] as const;

export type RtcKind = typeof RTC_KINDS[number];

export type RtcMessage = {
    kind: RtcKind;
    session: string;
    from: string;
    callsign: string;
    data: Record<string, unknown>;
    /** Konto z podpisu serwera; brak w komunikacie budowanym lokalnie. */
    account?: string;
};

export function isGroupKind(kind: RtcKind): boolean {
    return kind.startsWith('group-');
}

export function encodeData(data: Record<string, unknown>): string {
    const bytes = new TextEncoder().encode(JSON.stringify(data));
    let bin = '';
    for (const b of bytes) bin += String.fromCharCode(b);
    return btoa(bin);
}

export function decodeData(b64: string): Record<string, unknown> | null {
    try {
        const bin = atob(b64);
        const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
        const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes));
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null;
    } catch {
        return null;
    }
}

/** Komunikat z zadania (task) robotnika; null, gdy to nie sygnalizacja albo coś się nie zgadza. */
export function rtcMessageOf(task: { properties?: { type?: string; metadata?: unknown } }): RtcMessage | null {
    if (task.properties?.type !== RTC_TASK_TYPE) return null;
    const metadata = task.properties.metadata as Record<string, unknown> | undefined;
    const raw = metadata?.taklab_rtc as Record<string, unknown> | undefined;
    if (!raw || typeof raw !== 'object') return null;
    const { kind, session, from, callsign, data, account } = raw;
    if (typeof kind !== 'string' || !(RTC_KINDS as readonly string[]).includes(kind)) return null;
    if (typeof session !== 'string' || typeof from !== 'string' || typeof account !== 'string' || !account) return null;
    if (typeof data !== 'string') return null;
    const decoded = decodeData(data);
    if (!decoded) return null;
    return {
        kind: kind as RtcKind,
        session,
        from,
        callsign: typeof callsign === 'string' ? callsign : '',
        data: decoded,
        account,
    };
}

/** Ładunek WebSocketu 'taklab_rtc' dla serwera CloudTAK. */
export function wireMessage(m: RtcMessage, dest: string): Record<string, string> {
    return { dest, kind: m.kind, session: m.session, from: m.from, callsign: m.callsign, data: encodeData(m.data) };
}

export function newSession(): string {
    return crypto.randomUUID();
}
