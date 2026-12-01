import Err from '@openaddresses/batch-error';
import { Readable } from 'node:stream';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';
import type { Response as ExpressResponse } from 'express';
import { certTransport, type CertAuth, type OtsTransport } from './recordings.js';

const TIMEOUT_MS = 15_000;

export const ANALYSIS_STATES = ['queued', 'running', 'done', 'stopped', 'error'] as const;
export type AnalysisState = typeof ANALYSIS_STATES[number];

export type Analysis = {
    id: number;
    source: 'live' | 'recording';
    label: string;
    account: string | null;
    created_by: string;
    created_at: string;
    started_at: string | null;
    finished_at: string | null;
    state: AnalysisState;
    percent: number | null;
    elapsed_s: number | null;
    persons: number;
    error: string | null;
    template: string;
    template_label: string;
    params: Record<string, unknown>;
};

/** Why analysis does not run (GPU machine down, no worker, budget, starting), from the vision service. */
export type Notice = {
    level: 'warning' | 'info';
    text: string;
};

export function normalizeNotice(raw: unknown): Notice | null {
    if (!raw || typeof raw !== 'object') return null;
    const r = raw as Record<string, unknown>;
    if (r.level !== 'warning' && r.level !== 'info') return null;
    if (typeof r.text !== 'string' || !r.text.trim() || r.text.length > 500) return null;
    return { level: r.level, text: r.text };
}

export type OverlayFace = {
    box: [number, number, number, number];
    state: 'recognized' | 'new' | 'pending';
    label: string | null;
    person_id: number | null;
    confidence: number | null;
    previous: { sighting_id: number; at: string; where: string; analysis_id: number | null } | null;
};

export type Overlay = {
    running: boolean;
    state: AnalysisState;
    at: number | null;
    faces: OverlayFace[];
};

const MAX_OVERLAY_FACES = 50;

function fraction(v: unknown): number | null {
    return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1 ? v : null;
}

function shortText(v: unknown, max = 200): string | null {
    return typeof v === 'string' && v.length <= max ? v : null;
}

function wholeNumber(v: unknown): number | null {
    return typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : null;
}

/** Overlay from OTS, every field checked: it ends up drawn over the video and in a link. */
export function normalizeOverlay(raw: unknown): Overlay {
    const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const state = ANALYSIS_STATES.includes(r.state as AnalysisState) ? r.state as AnalysisState : 'error';
    const faces: OverlayFace[] = [];
    for (const f of (Array.isArray(r.faces) ? r.faces : []).slice(0, MAX_OVERLAY_FACES)) {
        if (!f || typeof f !== 'object') continue;
        const o = f as Record<string, unknown>;
        const box = Array.isArray(o.box) && o.box.length === 4 ? o.box.map(fraction) : null;
        if (!box || box.some((v) => v === null)) continue;
        const [x1, y1, x2, y2] = box as number[];
        if (x2 <= x1 || y2 <= y1) continue;
        const kind = o.state === 'recognized' || o.state === 'new' ? o.state : 'pending';
        let previous: OverlayFace['previous'] = null;
        const p = o.previous as Record<string, unknown> | null | undefined;
        if (kind === 'recognized' && p && typeof p === 'object') {
            const sighting = wholeNumber(p.sighting_id);
            const at = shortText(p.at, 40);
            const where = shortText(p.where, 256);
            if (sighting !== null && at !== null && where !== null) {
                previous = { sighting_id: sighting, at, where, analysis_id: wholeNumber(p.analysis_id) };
            }
        }
        const conf = typeof o.confidence === 'number' && Number.isFinite(o.confidence)
            ? Math.max(0, Math.min(100, Math.round(o.confidence))) : null;
        faces.push({
            box: [x1, y1, x2, y2],
            state: kind,
            label: kind === 'pending' ? null : shortText(o.label, 120),
            person_id: kind === 'pending' ? null : wholeNumber(o.person_id),
            confidence: kind === 'recognized' ? conf : null,
            previous,
        });
    }
    return {
        running: r.running === true,
        state,
        at: typeof r.at === 'number' && Number.isFinite(r.at) ? r.at : null,
        faces,
    };
}

export type LiveSource = {
    path: string;
    account: string | null;
    ready_time: string | null;
    analysis: number | null;
};

export type RecordingSource = {
    id: string;
    name: string;
    account: string | null;
    started_at: string;
    duration_s: number | null;
};

export type FaceMoment = { moment: string; at: string; sighting_id: number };

export type AnalysisFace = {
    id: number;
    label: string;
    count: number;
    /** CloudTAK path of the thumbnail; the browser adds its token. */
    thumb_url: string;
    moments: FaceMoment[];
};

export type AnalysisPlate = {
    id: number;
    plate: string;
    name: string | null;
    count: number;
    /** Warsaw-formatted time strings from the service. */
    first_at: string;
    last_at: string;
    /** CloudTAK path of the plate crop; the browser adds its token. */
    thumb_url: string;
    moments: FaceMoment[];
};

export type AnalysisChoice = (
    | { source: 'live'; path: string }
    | { source: 'recording'; recording_id: string }
) & { template?: string; params?: Record<string, unknown> };

const MAX_PARAMS_JSON = 20_000;
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const MAX_LABEL_HEADER = 600;

export type TemplateInfo = {
    key: string;
    label: string;
    hint: string;
    /** Parameter specs as the vision service describes them; the form is built from them. */
    params: Record<string, unknown>;
};

export type ObjectResult = {
    id: number;
    word: string;
    confidence: number | null;
    at: number | null;
    crop_url: string;
    frame_url: string;
};

export type MotionResult = {
    id: number;
    at: number | null;
    box: [number, number, number, number] | null;
    frame_url: string;
};

export type InOut = { in: number; out: number };
export type ClassCounts = { person: InOut; vehicle: InOut };
export type Counts = { total: ClassCounts; series: Array<{ at: number } & ClassCounts> };

export const WATCH_KINDS = ['person', 'plate', 'object'] as const;
export type WatchKind = typeof WATCH_KINDS[number];

export type WatchEntry = {
    id: number;
    kind: WatchKind;
    label: string;
    person_id: number | null;
    plate: string | null;
    word: string | null;
    enabled: boolean;
    created_by: string;
    created_at: string;
    photo: { state: 'pending' | 'done' | 'error'; error: string | null } | null;
    /** CloudTAK path of the thumbnail or null; the browser adds its token. */
    thumb_url: string | null;
};

export type WatchBody = {
    kind: WatchKind;
    person_id?: number;
    plate?: string;
    word?: string;
    label?: string;
};

export type Alert = {
    id: number;
    kind: string;
    label: string | null;
    analysis_id: number | null;
    stream: string | null;
    /** ISO time of the sighting (recording: the moment in the film). */
    at: string | null;
    sighting_id: number | null;
    from_recording: boolean;
};

function str(value: unknown): string {
    if (typeof value === 'string') return value;
    if (typeof value === 'number') return String(value);
    return '';
}

function strOrNull(value: unknown): string | null {
    const text = str(value);
    return text === '' ? null : text;
}

function num(value: unknown): number | null {
    if (value === null || value === undefined || value === '') return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
}

function plainObject(value: unknown): Record<string, unknown> {
    return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function int(value: unknown): number | null {
    const n = num(value);
    return n !== null && Number.isInteger(n) && n >= 0 ? n : null;
}

/** Analysis and person ids go into the OTS path: whole numbers only. */
export function safeNumber(value: string | number): string {
    const text = String(value);
    if (!/^[0-9]{1,9}$/.test(text)) throw new Err(400, null, 'Nieprawidłowy identyfikator analizy');
    return text;
}

export function normalizeAnalysis(raw: unknown): Analysis | null {
    if (!raw || typeof raw !== 'object') return null;
    const r = raw as Record<string, unknown>;
    const id = int(r.id);
    const source = r.source === 'live' || r.source === 'recording' ? r.source : null;
    if (id === null || source === null) return null;
    const state = ANALYSIS_STATES.includes(r.state as AnalysisState) ? r.state as AnalysisState : 'error';
    return {
        id,
        source,
        label: str(r.label),
        account: strOrNull(r.account),
        created_by: str(r.created_by),
        created_at: str(r.created_at),
        started_at: strOrNull(r.started_at),
        finished_at: strOrNull(r.finished_at),
        state,
        percent: num(r.percent),
        elapsed_s: num(r.elapsed_s),
        persons: int(r.persons) ?? 0,
        error: strOrNull(r.error),
        template: str(r.template) || 'identify',
        template_label: str(r.template_label),
        params: plainObject(r.params),
    };
}

export function normalizeSources(body: unknown): { live: LiveSource[]; recordings: RecordingSource[] } {
    const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
    const live: LiveSource[] = [];
    for (const raw of Array.isArray(b.live) ? b.live : []) {
        if (!raw || typeof raw !== 'object') continue;
        const s = raw as Record<string, unknown>;
        const path = str(s.path);
        if (!path) continue;
        live.push({ path, account: strOrNull(s.account), ready_time: strOrNull(s.ready_time), analysis: int(s.analysis) });
    }
    const recordings: RecordingSource[] = [];
    for (const raw of Array.isArray(b.recordings) ? b.recordings : []) {
        if (!raw || typeof raw !== 'object') continue;
        const r = raw as Record<string, unknown>;
        const id = str(r.id);
        if (!id) continue;
        recordings.push({
            id,
            name: str(r.name),
            account: strOrNull(r.account),
            started_at: str(r.started_at),
            duration_s: num(r.duration_s),
        });
    }
    return { live, recordings };
}

const OTS_THUMB = /^\/api\/taklab\/vision\/analyses\/([0-9]{1,9})\/persons\/([0-9]{1,9})\/thumb\.jpg$/;

export function normalizeFaces(body: unknown): AnalysisFace[] {
    const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
    const out: AnalysisFace[] = [];
    for (const raw of Array.isArray(b.items) ? b.items : []) {
        if (!raw || typeof raw !== 'object') continue;
        const f = raw as Record<string, unknown>;
        const id = int(f.id);
        if (id === null) continue;
        // The thumbnail goes through this proxy; any other address from OTS is dropped.
        const match = OTS_THUMB.exec(str(f.thumb_url));
        const moments: FaceMoment[] = [];
        for (const m of Array.isArray(f.moments) ? f.moments : []) {
            if (!m || typeof m !== 'object') continue;
            const mm = m as Record<string, unknown>;
            const sighting = int(mm.sighting_id);
            if (sighting === null) continue;
            moments.push({ moment: str(mm.moment), at: str(mm.at), sighting_id: sighting });
        }
        out.push({
            id,
            label: str(f.label),
            count: int(f.count) ?? 0,
            thumb_url: match ? `/api/vision/analyses/${match[1]}/persons/${match[2]}/thumb.jpg` : '',
            moments,
        });
    }
    return out;
}

const OTS_SIGHTING_FACE = /^\/api\/taklab\/vision\/sightings\/([0-9]{1,9})\/face\.jpg$/;

export function normalizePlates(body: unknown): AnalysisPlate[] {
    const out: AnalysisPlate[] = [];
    for (const raw of items(body)) {
        const p = plainObject(raw);
        const id = int(p.id);
        if (id === null) continue;
        // The crop goes through this proxy; any other address from OTS is dropped.
        const match = OTS_SIGHTING_FACE.exec(str(p.thumb_url));
        const moments: FaceMoment[] = [];
        for (const m of Array.isArray(p.moments) ? p.moments : []) {
            const mm = plainObject(m);
            const sighting = int(mm.sighting_id);
            if (sighting === null) continue;
            moments.push({ moment: str(mm.moment), at: str(mm.at), sighting_id: sighting });
        }
        out.push({
            id,
            plate: str(p.plate),
            name: strOrNull(p.name),
            count: int(p.count) ?? 0,
            first_at: str(p.first_at),
            last_at: str(p.last_at),
            thumb_url: match ? `/api/vision/sightings/${match[1]}/face.jpg` : '',
            moments,
        });
    }
    return out;
}

export function choiceBody(body: unknown): AnalysisChoice {
    const b = plainObject(body);
    let choice: AnalysisChoice;
    if (b.source === 'live' && typeof b.path === 'string' && b.path.trim() && b.path.length <= 256) {
        choice = { source: 'live', path: b.path.trim() };
    } else if (b.source === 'recording' && typeof b.recording_id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(b.recording_id)) {
        choice = { source: 'recording', recording_id: b.recording_id };
    } else {
        throw new Err(400, null, 'Wybierz transmisję albo nagranie');
    }
    if (b.template !== undefined) {
        if (typeof b.template !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(b.template)) {
            throw new Err(400, null, 'Nieprawidłowy szablon analizy');
        }
        choice.template = b.template;
    }
    if (b.params !== undefined) {
        if (!b.params || typeof b.params !== 'object' || Array.isArray(b.params) || JSON.stringify(b.params).length > MAX_PARAMS_JSON) {
            throw new Err(400, null, 'Nieprawidłowe parametry analizy');
        }
        choice.params = b.params as Record<string, unknown>;
    }
    return choice;
}

function items(body: unknown): unknown[] {
    const b = plainObject(body);
    return Array.isArray(b.items) ? b.items : [];
}

export function normalizeTemplates(body: unknown): TemplateInfo[] {
    const out: TemplateInfo[] = [];
    for (const raw of Array.isArray(plainObject(body).templates) ? plainObject(body).templates as unknown[] : []) {
        const t = plainObject(raw);
        const key = str(t.key);
        if (!key) continue;
        out.push({ key, label: str(t.label), hint: str(t.hint), params: plainObject(t.params) });
    }
    return out;
}

/** Image address from OTS to the CloudTAK proxy; only the row's own image, anything else is dropped. */
function ownImage(url: unknown, kind: 'objects' | 'motions' | 'watchlist', id: number, file: string): string {
    return str(url) === `/api/taklab/vision/${kind}/${id}/${file}` ? `/api/vision/${kind}/${id}/${file}` : '';
}

export function normalizeObjects(body: unknown): ObjectResult[] {
    const out: ObjectResult[] = [];
    for (const raw of items(body)) {
        const o = plainObject(raw);
        const id = int(o.id);
        if (id === null) continue;
        const confidence = num(o.confidence);
        out.push({
            id,
            word: str(o.word),
            confidence: confidence !== null && confidence >= 0 && confidence <= 1 ? confidence : null,
            at: num(o.at),
            crop_url: ownImage(o.crop_url, 'objects', id, 'crop.jpg'),
            frame_url: ownImage(o.frame_url, 'objects', id, 'frame.jpg'),
        });
    }
    return out;
}

export function normalizeMotions(body: unknown): MotionResult[] {
    const out: MotionResult[] = [];
    for (const raw of items(body)) {
        const m = plainObject(raw);
        const id = int(m.id);
        if (id === null) continue;
        const box = Array.isArray(m.box) && m.box.length === 4 ? m.box.map(fraction) : null;
        const valid = box !== null && !box.some((v) => v === null);
        out.push({
            id,
            at: num(m.at),
            box: valid ? box as [number, number, number, number] : null,
            frame_url: ownImage(m.frame_url, 'motions', id, 'frame.jpg'),
        });
    }
    return out;
}

function inOut(raw: unknown): InOut {
    const r = plainObject(raw);
    return { in: int(r.in) ?? 0, out: int(r.out) ?? 0 };
}

function classCounts(raw: unknown): ClassCounts {
    const r = plainObject(raw);
    return { person: inOut(r.person), vehicle: inOut(r.vehicle) };
}

export function normalizeCounts(body: unknown): Counts {
    const b = plainObject(body);
    const series: Counts['series'] = [];
    for (const raw of Array.isArray(b.series) ? b.series : []) {
        const at = num(plainObject(raw).at);
        if (at === null) continue;
        series.push({ at, ...classCounts(raw) });
    }
    return { total: classCounts(b.total), series };
}

export function normalizeWatchEntry(raw: unknown): WatchEntry | null {
    const e = plainObject(raw);
    const id = int(e.id);
    const kind = WATCH_KINDS.find((k) => k === e.kind);
    if (id === null || !kind) return null;
    const p = e.photo && typeof e.photo === 'object' ? e.photo as Record<string, unknown> : null;
    const state = p?.state === 'pending' || p?.state === 'done' ? p.state : 'error';
    return {
        id,
        kind,
        label: str(e.label),
        person_id: int(e.person_id),
        plate: strOrNull(e.plate),
        word: strOrNull(e.word),
        enabled: e.enabled === true,
        created_by: str(e.created_by),
        created_at: str(e.created_at),
        photo: p ? { state, error: strOrNull(p.error) } : null,
        thumb_url: ownImage(e.thumb_url, 'watchlist', id, 'thumb.jpg') || null,
    };
}

/** Alert time as ISO: the service sends an ISO string; a unix time in seconds becomes ISO too. */
function isoAt(value: unknown): string | null {
    if (typeof value === 'number') return Number.isFinite(value) ? new Date(value * 1000).toISOString() : null;
    if (typeof value !== 'string' || value === '') return null;
    return Number.isFinite(Date.parse(value)) ? value : null;
}

export function normalizeAlerts(body: unknown): { alerts: Alert[]; last_id: number } {
    const b = plainObject(body);
    const alerts: Alert[] = [];
    for (const raw of Array.isArray(b.alerts) ? b.alerts : []) {
        const a = plainObject(raw);
        const id = int(a.id);
        if (id === null) continue;
        alerts.push({
            id,
            kind: str(a.kind),
            label: strOrNull(a.label),
            analysis_id: int(a.analysis_id),
            stream: strOrNull(a.stream),
            at: isoAt(a.at),
            sighting_id: int(a.sighting_id),
            from_recording: a.from_recording === true,
        });
    }
    return { alerts, last_id: int(b.last_id) ?? 0 };
}

/** Raw request body (photo) up to MAX_PHOTO_BYTES; refused with 413 by header and again while reading. */
export async function readRawBody(req: AsyncIterable<Buffer | Uint8Array> & { headers: Record<string, unknown> }): Promise<Buffer> {
    const tooLarge = () => new Err(413, null, 'Zdjęcie jest za duże (najwyżej 5 MB)');
    const declared = Number(req.headers['content-length']);
    if (Number.isFinite(declared) && declared > MAX_PHOTO_BYTES) throw tooLarge();
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
        size += chunk.length;
        if (size > MAX_PHOTO_BYTES) throw tooLarge();
        chunks.push(Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
}

/**
 * Proxy to on-demand video analysis of the environment's OpenTAK Server
 * (/api/taklab/vision, fork taklab). Like the recordings proxy it calls OTS
 * with the caller's client certificate through marti-tls, so OTS decides who
 * is an administrator; CloudTAK adds no access rule of its own.
 */
export class VisionControl {
    transport: OtsTransport = certTransport;

    constructor(private baseUrl: () => string | null) {}

    private base(): string {
        const base = (this.baseUrl() || '').trim().replace(/\/+$/, '');
        if (!base) throw new Err(404, null, 'Analiza wideo nie jest włączona na tym serwerze');
        return `${base}/api/taklab/vision`;
    }

    protected async request(path: string, auth: CertAuth, opts: { method?: string; body?: unknown; accept?: string; raw?: Uint8Array; headers?: Record<string, string> } = {}): Promise<Response> {
        const headers: Record<string, string> = { Accept: opts.accept || 'application/json' };
        let body: string | Uint8Array | undefined;
        if (opts.raw !== undefined) {
            body = opts.raw;
            Object.assign(headers, opts.headers);
        } else if (opts.body !== undefined) {
            headers['Content-Type'] = 'application/json';
            body = JSON.stringify(opts.body);
        }
        try {
            return await this.transport(`${this.base()}${path}`, {
                method: opts.method || 'GET',
                headers,
                body,
                signal: AbortSignal.timeout(TIMEOUT_MS),
            }, auth);
        } catch (err) {
            if (err instanceof Err) throw err;
            throw new Err(502, err instanceof Error ? err : new Error(String(err)), 'Serwer TAK nie odpowiada');
        }
    }

    /**
     * OTS status to a CloudTAK error. OTS and the vision service answer with
     * short Polish messages about the analysis itself (queue full, stream not
     * live), so those pass through; anything long or odd gets a default.
     */
    static async check(res: Response): Promise<Response> {
        if (res.ok) return res;
        const status = res.status;
        let message: string | null = null;
        try {
            const body = await res.json() as { error?: unknown };
            if (typeof body?.error === 'string' && body.error.length > 0 && body.error.length <= 300) message = body.error;
        } catch {
            // not JSON
        }
        if (status === 401 || status === 403) throw new Err(403, null, 'Analiza wideo jest dostępna tylko dla administratora');
        if (status === 404) throw new Err(404, null, message || 'Nie ma takiej analizy');
        if (status === 400 || status === 409 || status === 413 || status === 415 || status === 422 || status === 429) {
            throw new Err(status === 422 ? 400 : status, null, message || 'Serwer TAK odrzucił żądanie');
        }
        if (status === 503) throw new Err(503, null, message || 'Usługa analizy wideo nie odpowiada');
        throw new Err(502, null, `Serwer TAK odpowiedział ${status}`);
    }

    /**
     * enabled=false for anyone who cannot use it: feature off, not an administrator, older OTS.
     * lab=true only when OTS says the vision lab is on for this environment (taklab, 2026-11-29).
     */
    async status(auth: CertAuth): Promise<{ enabled: boolean; lab: boolean; ocr: boolean }> {
        let res: Response;
        try {
            res = await this.request('/status', auth);
        } catch {
            return { enabled: false, lab: false, ocr: false };
        }
        if (!res.ok) {
            await res.body?.cancel().catch(() => undefined);
            return { enabled: false, lab: false, ocr: false };
        }
        const body = await res.json().catch(() => null) as { enabled?: unknown; lab?: unknown; ocr?: unknown } | null;
        const enabled = body?.enabled === true;
        return { enabled, lab: enabled && body?.lab === true, ocr: enabled && body?.ocr === true };
    }

    async sources(auth: CertAuth): Promise<{ live: LiveSource[]; recordings: RecordingSource[] }> {
        const res = await VisionControl.check(await this.request('/sources', auth));
        return normalizeSources(await res.json());
    }

    async list(auth: CertAuth): Promise<{ analyses: Analysis[]; notice: Notice | null }> {
        const res = await VisionControl.check(await this.request('/analyses', auth));
        const body = await res.json() as { analyses?: unknown; notice?: unknown };
        return {
            analyses: (Array.isArray(body?.analyses) ? body.analyses : [])
                .map(normalizeAnalysis)
                .filter((a): a is Analysis => a !== null),
            notice: normalizeNotice(body?.notice),
        };
    }

    private static one(raw: unknown): Analysis {
        const a = normalizeAnalysis(raw);
        if (!a) throw new Err(502, null, 'Serwer TAK zwrócił nieprawidłową analizę');
        return a;
    }

    async start(auth: CertAuth, choice: AnalysisChoice): Promise<Analysis> {
        const res = await VisionControl.check(await this.request('/analyses', auth, { method: 'POST', body: choice }));
        return VisionControl.one(await res.json());
    }

    async get(auth: CertAuth, id: string | number): Promise<Analysis & { notice: Notice | null }> {
        const res = await VisionControl.check(await this.request(`/analyses/${safeNumber(id)}`, auth));
        const raw = await res.json() as { notice?: unknown };
        return { ...VisionControl.one(raw), notice: normalizeNotice(raw?.notice) };
    }

    async stop(auth: CertAuth, id: string | number): Promise<Analysis> {
        const res = await VisionControl.check(await this.request(`/analyses/${safeNumber(id)}/stop`, auth, { method: 'POST' }));
        return VisionControl.one(await res.json());
    }

    async faces(auth: CertAuth, id: string | number): Promise<AnalysisFace[]> {
        const res = await VisionControl.check(await this.request(`/analyses/${safeNumber(id)}/faces`, auth));
        return normalizeFaces(await res.json());
    }

    async plates(auth: CertAuth, id: string | number): Promise<AnalysisPlate[]> {
        const res = await VisionControl.check(await this.request(`/analyses/${safeNumber(id)}/plates`, auth));
        return normalizePlates(await res.json());
    }

    async templates(auth: CertAuth): Promise<{ templates: TemplateInfo[] }> {
        const res = await VisionControl.check(await this.request('/templates', auth));
        return { templates: normalizeTemplates(await res.json()) };
    }

    async objects(auth: CertAuth, id: string | number): Promise<ObjectResult[]> {
        const res = await VisionControl.check(await this.request(`/analyses/${safeNumber(id)}/objects`, auth));
        return normalizeObjects(await res.json());
    }

    async counts(auth: CertAuth, id: string | number): Promise<Counts> {
        const res = await VisionControl.check(await this.request(`/analyses/${safeNumber(id)}/counts`, auth));
        return normalizeCounts(await res.json());
    }

    async motions(auth: CertAuth, id: string | number): Promise<MotionResult[]> {
        const res = await VisionControl.check(await this.request(`/analyses/${safeNumber(id)}/motions`, auth));
        return normalizeMotions(await res.json());
    }

    async objectImage(auth: CertAuth, id: string | number, image: 'crop' | 'frame', res: ExpressResponse): Promise<void> {
        if (image !== 'crop' && image !== 'frame') throw new Err(400, null, 'Nieprawidłowy obraz');
        await this.pipeJpeg(`/objects/${safeNumber(id)}/${image}.jpg`, auth, res);
    }

    async motionFrame(auth: CertAuth, id: string | number, res: ExpressResponse): Promise<void> {
        await this.pipeJpeg(`/motions/${safeNumber(id)}/frame.jpg`, auth, res);
    }

    private static entry(raw: unknown): WatchEntry {
        const e = normalizeWatchEntry(raw);
        if (!e) throw new Err(502, null, 'Serwer TAK zwrócił nieprawidłowy wpis listy szukanych');
        return e;
    }

    async watchlist(auth: CertAuth): Promise<WatchEntry[]> {
        const res = await VisionControl.check(await this.request('/watchlist', auth));
        return items(await res.json()).map(normalizeWatchEntry).filter((e): e is WatchEntry => e !== null);
    }

    /** created_by is set by OTS from the certificate; whatever the client sends is not forwarded. */
    async addWatch(auth: CertAuth, body: WatchBody & Record<string, unknown>): Promise<WatchEntry> {
        const { kind, person_id, plate, word, label } = body;
        const res = await VisionControl.check(await this.request('/watchlist', auth, {
            method: 'POST',
            body: { kind, person_id, plate, word, label },
        }));
        return VisionControl.entry(await res.json());
    }

    async addWatchPhoto(auth: CertAuth, bytes: Uint8Array, contentType: string, label: string): Promise<WatchEntry> {
        if (bytes.length === 0) throw new Err(400, null, 'Brak zdjęcia');
        if (!contentType) throw new Err(415, null, 'Nieobsługiwany format zdjęcia');
        // X-Label travels percent-encoded, so it must be plain ASCII.
        if (label.length > MAX_LABEL_HEADER || !/^[\x20-\x7e]*$/.test(label)) throw new Err(400, null, 'Nieprawidłowa etykieta zdjęcia');
        const res = await VisionControl.check(await this.request('/watchlist/photo', auth, {
            method: 'POST',
            raw: bytes,
            headers: { 'Content-Type': contentType, 'X-Label': label },
        }));
        return VisionControl.entry(await res.json());
    }

    async patchWatch(auth: CertAuth, id: string | number, body: { enabled?: boolean; label?: string }): Promise<WatchEntry> {
        const res = await VisionControl.check(await this.request(`/watchlist/${safeNumber(id)}`, auth, {
            method: 'PATCH',
            body: { enabled: body.enabled, label: body.label },
        }));
        return VisionControl.entry(await res.json());
    }

    async deleteWatch(auth: CertAuth, id: string | number): Promise<void> {
        const res = await VisionControl.check(await this.request(`/watchlist/${safeNumber(id)}`, auth, { method: 'DELETE' }));
        await res.body?.cancel().catch(() => undefined);
    }

    async watchThumb(auth: CertAuth, id: string | number, res: ExpressResponse): Promise<void> {
        await this.pipeJpeg(`/watchlist/${safeNumber(id)}/thumb.jpg`, auth, res);
    }

    async alerts(auth: CertAuth, after?: string | number, analysis?: string | number): Promise<{ alerts: Alert[]; last_id: number }> {
        const params: string[] = [];
        if (after !== undefined) {
            if (!/^[0-9]{1,12}$/.test(String(after))) throw new Err(400, null, 'Parametr after musi być liczbą');
            params.push(`after=${String(after)}`);
        }
        if (analysis !== undefined) {
            if (!/^[0-9]{1,12}$/.test(String(analysis))) throw new Err(400, null, 'Parametr analysis musi być liczbą');
            params.push(`analysis=${String(analysis)}`);
        }
        const query = params.length ? `?${params.join('&')}` : '';
        const res = await VisionControl.check(await this.request(`/alerts${query}`, auth));
        return normalizeAlerts(await res.json());
    }

    async overlay(auth: CertAuth, id: string | number, delay = 0): Promise<Overlay> {
        const d = Number.isFinite(delay) ? Math.max(0, Math.min(10, delay)) : 0;
        const res = await VisionControl.check(await this.request(`/analyses/${safeNumber(id)}/overlay?delay=${d.toFixed(2)}`, auth));
        return normalizeOverlay(await res.json());
    }

    async sightingImage(auth: CertAuth, id: string | number, image: 'face' | 'frame', res: ExpressResponse): Promise<void> {
        if (image !== 'face' && image !== 'frame') throw new Err(400, null, 'Nieprawidłowy obraz');
        await this.pipeJpeg(`/sightings/${safeNumber(id)}/${image}.jpg`, auth, res);
    }

    async thumb(auth: CertAuth, id: string | number, person: string | number, res: ExpressResponse): Promise<void> {
        await this.pipeJpeg(`/analyses/${safeNumber(id)}/persons/${safeNumber(person)}/thumb.jpg`, auth, res);
    }

    protected async pipeJpeg(path: string, auth: CertAuth, res: ExpressResponse): Promise<void> {
        const upstream = await VisionControl.check(await this.request(path, auth, { accept: 'image/jpeg' }));
        res.status(200);
        res.setHeader('content-type', 'image/jpeg');
        res.setHeader('cache-control', 'private, no-store');
        if (!upstream.body) {
            res.end();
            return;
        }
        await new Promise<void>((resolve, reject) => {
            const stream = Readable.fromWeb(upstream.body as WebReadableStream<Uint8Array>);
            stream.on('error', (err) => (res.headersSent ? resolve() : reject(err)));
            res.on('finish', () => resolve());
            res.on('close', () => {
                stream.destroy();
                resolve();
            });
            stream.pipe(res);
        });
    }
}
