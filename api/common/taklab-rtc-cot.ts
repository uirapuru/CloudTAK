import CoT from '@tak-ps/node-cot';

/**
 * Taklab: sygnalizacja rozmów bezpośrednich (wideorozmowy i prywatne grupy głosowe).
 *
 * Kontrakt wspólny z wtyczką ATAK (RtcMessage.java) i OTS (taklab_rtc.py):
 *   <event type="t-x-taklab-rtc"> ... <detail>
 *     <__taklab_rtc v="1" kind="invite" session="<id>" from="<uid>" callsign="..." data="<base64 JSON>"/>
 *     <marti><dest uid="<adresat>"/></marti>
 *   </detail>
 * OTS doręcza go tylko adresatowi ze wspólnej grupy, nie zapisuje i dopisuje
 * <__taklab_sender username="..."/>. Odbiorca wierzy tylko temu podpisowi.
 *
 * Obecność: położenie urządzenia, które umie rozmawiać, niesie <__taklab_rtc_cap v="1"/>.
 */

export const RTC_TYPE = 't-x-taklab-rtc';
export const RTC_ELEMENT = '__taklab_rtc';
export const RTC_SENDER_ELEMENT = '__taklab_sender';
export const RTC_CAP_ELEMENT = '__taklab_rtc_cap';
export const RTC_VERSION = '1';
export const RTC_STALE_MS = 60_000;
/** Pełne SDP z kandydatami i wideo mieści się w kilku KB; zapas na base64. */
export const RTC_MAX_DATA = 32_768;

export const RTC_KINDS = [
    'invite', 'accept', 'decline', 'offer', 'answer', 'hangup',
    'group-sync', 'group-leave', 'group-offer', 'group-answer', 'group-refuse', 'group-bye',
] as const;

export type RtcKind = typeof RTC_KINDS[number];

export type RtcOutgoing = {
    dest: string;
    kind: RtcKind;
    session: string;
    from: string;
    callsign: string;
    data: string;
};

export type RtcIncoming = {
    kind: RtcKind;
    session: string;
    from: string;
    callsign: string;
    data: string;
    account: string;
};

const SESSION = /^[A-Za-z0-9-]{1,64}$/;
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;
const MAX_UID = 128;
const MAX_CALLSIGN = 64;

type Attrs = Record<string, unknown>;

function isObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function fail(message: string): never {
    throw new Error(`taklab_rtc: ${message}`);
}

function isKind(value: unknown): value is RtcKind {
    return typeof value === 'string' && (RTC_KINDS as readonly string[]).includes(value);
}

function uidOk(value: unknown): value is string {
    return typeof value === 'string' && value.length > 0 && value.length <= MAX_UID && !/[<>"&\s]/.test(value);
}

function elements(cot: CoT, name: string): Array<{ _attributes?: Attrs }> {
    const detail = cot.raw.event.detail as Record<string, unknown> | undefined;
    const element = detail?.[name] as { _attributes?: Attrs } | Array<{ _attributes?: Attrs }> | undefined;
    if (element === undefined) return [];
    return Array.isArray(element) ? element : [element];
}

function mergeMetadata(feat: { properties: Record<string, unknown> }, key: string, value: unknown): void {
    const existing = feat.properties.metadata as Record<string, unknown> | undefined;
    feat.properties.metadata = { ...(existing && typeof existing === 'object' ? existing : {}), [key]: value };
}

/**
 * Sprawdź komunikat z przeglądarki i zbuduj CoT. Nadawcę (`from`) wyznacza połączenie,
 * nie przeglądarka: pole `from` z wiadomości jest pomijane. Podpis konta dokłada OTS.
 */
export function buildRtcCoT(from: string, raw: unknown, opts: { now?: Date } = {}): CoT {
    if (!isObject(raw)) fail('message must be an object');
    const { dest, kind, session, callsign, data } = raw;
    if (!uidOk(dest)) fail('dest is invalid');
    if (!uidOk(from)) fail('from is invalid');
    if (dest === from) fail('dest equals from');
    if (!isKind(kind)) fail('kind is invalid');
    if (typeof session !== 'string' || !SESSION.test(session)) fail('session is invalid');
    if (typeof callsign !== 'string' || callsign.length > MAX_CALLSIGN) fail('callsign is invalid');
    if (typeof data !== 'string' || data.length > RTC_MAX_DATA || !BASE64.test(data)) fail('data is invalid');

    const now = opts.now || new Date();
    return new CoT({
        event: {
            _attributes: {
                version: '2.0',
                uid: `${from}.taklab-rtc.${session}.${kind}.${now.getTime()}`,
                type: RTC_TYPE,
                how: 'h-g-i-g-o',
                time: now.toISOString(),
                start: now.toISOString(),
                stale: new Date(now.getTime() + RTC_STALE_MS).toISOString(),
            },
            point: {
                _attributes: { lat: '0', lon: '0', hae: '0', ce: '9999999', le: '9999999' },
            },
            detail: {
                [RTC_ELEMENT]: {
                    _attributes: { v: RTC_VERSION, kind, session, from, callsign, data },
                },
                marti: {
                    dest: { _attributes: { uid: dest } },
                },
            },
        },
    } as unknown as ConstructorParameters<typeof CoT>[0]);
}

/** Null, gdy to nie sygnalizacja albo brak dokładnie jednego podpisu serwera. */
export function readRtcMessage(cot: CoT): RtcIncoming | null {
    if (cot.type() !== RTC_TYPE) return null;
    const senders = elements(cot, RTC_SENDER_ELEMENT);
    const bodies = elements(cot, RTC_ELEMENT);
    if (senders.length !== 1 || bodies.length !== 1) return null;
    const account = senders[0]._attributes?.username;
    const b = bodies[0]._attributes || {};
    if (typeof account !== 'string' || !account.length) return null;
    if (b.v !== RTC_VERSION || !isKind(b.kind)) return null;
    if (typeof b.session !== 'string' || !SESSION.test(b.session)) return null;
    if (!uidOk(b.from)) return null;
    if (typeof b.data !== 'string' || b.data.length > RTC_MAX_DATA || !BASE64.test(b.data)) return null;
    return {
        kind: b.kind,
        session: b.session,
        from: b.from,
        callsign: typeof b.callsign === 'string' ? b.callsign.slice(0, MAX_CALLSIGN) : '',
        data: b.data,
        account,
    };
}

export function applyRtcMessage(cot: CoT, feat: { properties: Record<string, unknown> }): void {
    const msg = readRtcMessage(cot);
    if (msg) mergeMetadata(feat, 'taklab_rtc', msg);
}

export function hasRtcCap(cot: CoT): boolean {
    return elements(cot, RTC_CAP_ELEMENT).some((e) => e._attributes?.v === RTC_VERSION);
}

export function applyRtcCap(cot: CoT, feat: { properties: Record<string, unknown> }): void {
    if (hasRtcCap(cot)) mergeMetadata(feat, 'taklab_rtc_cap', true);
}

/** Własne położenie karty CloudTAK: znacznik „umiem rozmawiać”. */
export function attachRtcCap(cot: CoT): void {
    const detail = (cot.raw.event.detail || {}) as Record<string, unknown>;
    // CloudTAK umie i wideorozmowę, i grupę: wtyczka pokazuje kontakt tylko z video="1"
    detail[RTC_CAP_ELEMENT] = { _attributes: { v: RTC_VERSION, video: '1', group: '1' } };
    cot.raw.event.detail = detail as typeof cot.raw.event.detail;
}
