import Err from '@openaddresses/batch-error';
import { VisionControl, safeNumber } from './vision.js';
import type { CertAuth } from './recordings.js';
import type { Response as ExpressResponse } from 'express';
import type { LabCompareOut, LabFramesOut, LabLiveOut, LabRunOut, LabRunsOut, LabTemplateOut, LabTemplatesOut } from './vision-lab-types.js';

// taklab: vision lab (docs/superpowers/specs/2026-11-29-vision-lab-design.md in ~/taklab).
// Every call goes to OTS /api/taklab/vision/lab/* with the client certificate; OTS checks the
// administrator role and forwards 1:1 to the taklab-vision service.

export type LabSide = { engine: 'worker'; template: string; params: Record<string, unknown> }
    | { engine: 'inference'; template_id: number; params: Record<string, unknown> };

export type LabRunBody = {
    source: { kind: 'recording'; recording_id: string } | { kind: 'live'; path: string };
    a: LabSide;
    b: LabSide | null;
    duration_s?: number;
};

export type LabTemplateBody = {
    name: string;
    description?: string;
    definition: Record<string, unknown>;
    params_schema?: Record<string, unknown>;
};

const MAX_ERRORS_TEXT = 1000;
// zrzut klatki: JPEG do 2 MB jako base64 (o 1/3 dłuższy); usługa sprawdza rozmiar po zdekodowaniu
const MAX_SNAPSHOT_B64 = 3 * 1024 * 1024;

export type LabSnapshotSource = { kind: 'live'; path: string; label?: string }
    | { kind: 'recording'; recording_id: string; t_ms: number; label?: string };

export type LabSnapshotBody = { jpeg_b64: string; source: LabSnapshotSource; captured_at?: number };

export type LabSnapshotWatchBody = { kind: 'face' | 'plate'; index: number; label?: string; plate?: string };

/** One JSON object from OTS, passed on as is (the route schemas name the fields). */
export type Json = Record<string, unknown>;

function list(value: unknown): Json[] {
    return Array.isArray(value) ? value.filter(isObject) : [];
}

function isObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function side(raw: unknown): LabSide {
    if (!isObject(raw)) throw new Err(400, null, 'Wybierz szablon analizy');
    const params = isObject(raw.params) ? raw.params : {};
    if (raw.engine === 'worker' && typeof raw.template === 'string' && raw.template) {
        return { engine: 'worker', template: raw.template, params };
    }
    if (raw.engine === 'inference' && Number.isInteger(raw.template_id)) {
        return { engine: 'inference', template_id: raw.template_id as number, params };
    }
    throw new Err(400, null, 'Nieznany silnik albo szablon');
}

export function labRunBody(raw: unknown): LabRunBody {
    if (!isObject(raw) || !isObject(raw.source)) throw new Err(400, null, 'Wybierz transmisję albo nagranie');
    const src = raw.source;
    let source: LabRunBody['source'];
    if (src.kind === 'recording' && typeof src.recording_id === 'string' && src.recording_id) {
        source = { kind: 'recording', recording_id: src.recording_id };
    } else if (src.kind === 'live' && typeof src.path === 'string' && src.path) {
        source = { kind: 'live', path: src.path };
    } else {
        throw new Err(400, null, 'Wybierz transmisję albo nagranie');
    }
    const body: LabRunBody = { source, a: side(raw.a), b: raw.b === undefined || raw.b === null ? null : side(raw.b) };
    if (typeof raw.duration_s === 'number' && Number.isFinite(raw.duration_s)) body.duration_s = raw.duration_s;
    return body;
}

export function labSnapshotBody(raw: unknown): LabSnapshotBody {
    if (!isObject(raw) || typeof raw.jpeg_b64 !== 'string' || !raw.jpeg_b64 || raw.jpeg_b64.length > MAX_SNAPSHOT_B64) {
        throw new Err(400, null, 'Złe zdjęcie zrzutu');
    }
    const src = isObject(raw.source) ? raw.source : null;
    const label = src && typeof src.label === 'string' ? { label: src.label.slice(0, 200) } : {};
    let source: LabSnapshotSource;
    if (src?.kind === 'live' && typeof src.path === 'string' && src.path) {
        source = { kind: 'live', path: src.path, ...label };
    } else if (src?.kind === 'recording' && typeof src.recording_id === 'string' && src.recording_id
        && typeof src.t_ms === 'number' && Number.isFinite(src.t_ms) && src.t_ms >= 0) {
        source = { kind: 'recording', recording_id: src.recording_id, t_ms: Math.floor(src.t_ms), ...label };
    } else {
        throw new Err(400, null, 'Wybierz transmisję albo nagranie');
    }
    const body: LabSnapshotBody = { jpeg_b64: raw.jpeg_b64, source };
    if (typeof raw.captured_at === 'number' && Number.isFinite(raw.captured_at)) body.captured_at = raw.captured_at;
    return body;
}

export function labSnapshotWatchBody(raw: unknown): LabSnapshotWatchBody {
    if (!isObject(raw) || (raw.kind !== 'face' && raw.kind !== 'plate') || !Number.isInteger(raw.index)) {
        throw new Err(400, null, 'Wybierz twarz albo tablicę');
    }
    const body: LabSnapshotWatchBody = { kind: raw.kind, index: raw.index as number };
    if (typeof raw.label === 'string') body.label = raw.label.slice(0, 200);
    if (typeof raw.plate === 'string') body.plate = raw.plate.slice(0, 20);
    return body;
}

export function labTemplateBody(raw: unknown, partial = false): Partial<LabTemplateBody> {
    if (!isObject(raw)) throw new Err(400, null, 'Złe dane szablonu');
    const out: Partial<LabTemplateBody> = {};
    if (raw.name !== undefined || !partial) {
        if (typeof raw.name !== 'string' || !raw.name.trim()) throw new Err(400, null, 'Podaj nazwę szablonu');
        out.name = raw.name;
    }
    if (raw.description !== undefined) {
        if (typeof raw.description !== 'string') throw new Err(400, null, 'Opis musi być tekstem');
        out.description = raw.description;
    }
    if (raw.definition !== undefined || !partial) {
        if (!isObject(raw.definition)) throw new Err(400, null, 'Definicja Workflow musi być obiektem JSON');
        out.definition = raw.definition;
    }
    if (raw.params_schema !== undefined) {
        if (!isObject(raw.params_schema)) throw new Err(400, null, 'Opis parametrów musi być obiektem');
        out.params_schema = raw.params_schema;
    }
    return out;
}

export class VisionLabControl extends VisionControl {
    /** Like VisionControl.check, but a 400 with `errors` (template validation) keeps the block names. */
    static async checkLab(res: Response): Promise<Response> {
        if (res.status === 400) {
            const body = await res.clone().json().catch(() => null) as { error?: unknown; errors?: unknown } | null;
            if (body && Array.isArray(body.errors)) {
                const lines = body.errors.filter((e): e is string => typeof e === 'string');
                const head = typeof body.error === 'string' ? body.error : 'Szablon odrzucony.';
                throw new Err(400, null, `${head} ${lines.join('; ')}`.slice(0, MAX_ERRORS_TEXT));
            }
        }
        return VisionControl.check(res);
    }

    private async labJson(path: string, auth: CertAuth, opts: { method?: string; body?: unknown } = {}): Promise<Json> {
        const res = await VisionLabControl.checkLab(await this.request(`/lab${path}`, auth, opts));
        const body: unknown = await res.json();
        return isObject(body) ? body : {};
    }

    /** OTS answer as the route schema type; the route validates it on the way out. */
    private async labOut<T>(path: string, auth: CertAuth, opts: { method?: string; body?: unknown } = {}): Promise<T> {
        return await this.labJson(path, auth, opts) as unknown as T;
    }

    async labTemplates(auth: CertAuth): Promise<LabTemplatesOut> {
        const body = await this.labJson('/templates', auth);
        return { templates: list(body.templates), worker_templates: list(body.worker_templates) } as unknown as LabTemplatesOut;
    }

    async addLabTemplate(auth: CertAuth, body: Partial<LabTemplateBody>): Promise<LabTemplateOut> {
        return await this.labOut<LabTemplateOut>('/templates', auth, { method: 'POST', body });
    }

    async patchLabTemplate(auth: CertAuth, id: string | number, body: Partial<LabTemplateBody>): Promise<LabTemplateOut> {
        return await this.labOut<LabTemplateOut>(`/templates/${safeNumber(id)}`, auth, { method: 'PATCH', body });
    }

    async deleteLabTemplate(auth: CertAuth, id: string | number): Promise<Json> {
        return this.labJson(`/templates/${safeNumber(id)}`, auth, { method: 'DELETE' });
    }

    async labRuns(auth: CertAuth): Promise<LabRunsOut> {
        const body = await this.labJson('/runs', auth);
        return { runs: list(body.runs), notice: body.notice ?? null } as unknown as LabRunsOut;
    }

    async startLabRun(auth: CertAuth, body: LabRunBody): Promise<{ runs: LabRunOut[] }> {
        const out = await this.labJson('/runs', auth, { method: 'POST', body });
        return { runs: list(out.runs) as unknown as LabRunOut[] };
    }

    async labRun(auth: CertAuth, id: string | number): Promise<LabRunOut> {
        return await this.labOut<LabRunOut>(`/runs/${safeNumber(id)}`, auth);
    }

    async stopLabRun(auth: CertAuth, id: string | number): Promise<LabRunOut> {
        return await this.labOut<LabRunOut>(`/runs/${safeNumber(id)}/stop`, auth, { method: 'POST' });
    }

    async labFrames(auth: CertAuth, id: string | number, fromMs: number, toMs: number): Promise<LabFramesOut> {
        const lo = Math.max(0, Math.floor(fromMs)), hi = Math.max(0, Math.floor(toMs));
        const body = await this.labJson(`/runs/${safeNumber(id)}/frames?from_ms=${lo}&to_ms=${hi}`, auth);
        return { frames: list(body.frames) } as unknown as LabFramesOut;
    }

    async labLive(auth: CertAuth, id: string | number): Promise<LabLiveOut> {
        return await this.labOut<LabLiveOut>(`/runs/${safeNumber(id)}/live`, auth);
    }

    async labCompare(auth: CertAuth, a: string | number, b: string | number): Promise<LabCompareOut> {
        return await this.labOut<LabCompareOut>(`/compare?a=${safeNumber(a)}&b=${safeNumber(b)}`, auth);
    }

    // -- zrzuty klatek (spec 2026-12-01-vision-lab-snapshots) ----------------------------
    async labSnapshots(auth: CertAuth): Promise<Json> {
        const body = await this.labJson('/snapshots', auth);
        return { snapshots: list(body.snapshots), notice: body.notice ?? null };
    }

    async labSnapshotAdd(auth: CertAuth, body: LabSnapshotBody): Promise<Json> {
        return this.labJson('/snapshots', auth, { method: 'POST', body });
    }

    async labSnapshot(auth: CertAuth, id: string | number): Promise<Json> {
        return this.labJson(`/snapshots/${safeNumber(id)}`, auth);
    }

    async labSnapshotOcr(auth: CertAuth, id: string | number): Promise<Json> {
        return this.labJson(`/snapshots/${safeNumber(id)}/ocr`, auth, { method: 'POST' });
    }

    async labSnapshotWatch(auth: CertAuth, id: string | number, body: LabSnapshotWatchBody): Promise<Json> {
        return this.labJson(`/snapshots/${safeNumber(id)}/watch`, auth, { method: 'POST', body });
    }

    async labSnapshotDelete(auth: CertAuth, id: string | number): Promise<void> {
        const res = await VisionLabControl.checkLab(await this.request(`/lab/snapshots/${safeNumber(id)}`, auth,
            { method: 'DELETE' }));
        await res.body?.cancel().catch(() => undefined);
    }

    async labSnapshotImage(auth: CertAuth, id: string | number, res: ExpressResponse): Promise<void> {
        await this.pipeJpeg(`/lab/snapshots/${safeNumber(id)}/image.jpg`, auth, res);
    }

    async labSnapshotFace(auth: CertAuth, id: string | number, index: string | number, res: ExpressResponse): Promise<void> {
        await this.pipeJpeg(`/lab/snapshots/${safeNumber(id)}/faces/${safeNumber(index)}.jpg`, auth, res);
    }
}
