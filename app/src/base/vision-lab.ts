/**
 * taklab: vision lab (/lab, its own browser tab). Runs one or two analysis engines (the worker
 * and roboflow/inference) on the same recording or live stream and compares the numbers.
 * OTS administrators of an environment with the lab only; OTS and the vision service decide.
 * API: CloudTAK /api/vision/lab/* -> OTS /api/taklab/vision/lab/* -> taklab-vision /v1/env/lab/*.
 */
import { std } from '../std.ts';

export const LAB_PATH = '/lab';
export const LAB_WINDOW = 'cloudtak-lab';
export const LIVE_DEFAULT_MIN = 10;
export const LIVE_MAX_MIN = 30;

export type LabState = 'queued' | 'running' | 'done' | 'failed' | 'stopped' | 'preempted';

export type LabSide =
    | { engine: 'worker'; template: string; params: Record<string, unknown> }
    | { engine: 'inference'; template_id: number; params: Record<string, unknown> };

export type LabRunBody = {
    source: { kind: 'recording'; recording_id: string } | { kind: 'live'; path: string };
    a: LabSide;
    b: LabSide | null;
    duration_s?: number;
};

export type LabMetrics = {
    frames?: number;
    skipped?: number;
    engine_ms_p50?: number | null;
    engine_ms_p95?: number | null;
    engine_ms_kind?: 'model' | 'roundtrip';
    gpu_util_avg?: number | null;
    gpu_util_max?: number | null;
    gpu_mem_avg_mb?: number | null;
    gpu_mem_max_mb?: number | null;
    classes?: Record<string, number>;
    count_kind?: 'tracks' | 'detections';
    shared_gpu?: boolean;
    wall_s?: number;
    cost_usd?: number;
};

export type LabRun = {
    id: number;
    source_kind: 'recording' | 'live';
    source: { recording_id?: string; label?: string; duration_s?: number | null; path?: string };
    engine: 'worker' | 'inference';
    template: { name?: string; template?: string; template_id?: number };
    params: Record<string, unknown>;
    pair_id: number | null;
    side: 'A' | 'B' | null;
    state: LabState;
    error: string | null;
    created_at: string | null;
    started_at: string | null;
    finished_at: string | null;
    metrics: LabMetrics;
    created_by: string;
};

export type LabTemplate = {
    id: number;
    engine: 'inference';
    name: string;
    description: string;
    definition: Record<string, unknown>;
    params_schema: Record<string, { type: string; max?: number; min?: number }>;
    builtin: boolean;
    created_by: string;
    created_at: string | null;
};

export type WorkerTemplate = {
    key: string; label: string; label_en: string; hint: string; hint_en: string;
    params?: Record<string, { type?: string; required?: boolean; max?: number }>;
};

/** Worker templates the lab wizard can run: no parameter it cannot collect (a line, a zone). */
export function labWorkerTemplates(list: WorkerTemplate[]): WorkerTemplate[] {
    return list.filter((tpl) => !Object.values(tpl.params ?? {}).some((p) => p?.required));
}

export type LabBox = { x: number; y: number; w: number; h: number; class: string; confidence: number; track: number | null };
export type LabFrame = { t_ms: number; boxes: LabBox[]; engine_ms: number | null };

export type LabNotice = { level: 'warning' | 'info'; text: string } | null;

let enabledOnce: Promise<boolean> | null = null;

/** Any failure means "hide it"; asked once per page load. */
export function labEnabled(): Promise<boolean> {
    if (!enabledOnce) {
        enabledOnce = std('/api/vision/status')
            .then((s) => (s as { lab?: unknown }).lab === true)
            .catch(() => false);
    }
    return enabledOnce;
}

/** For tests. */
export function resetLabEnabled(): void {
    enabledOnce = null;
}

export function labPath(id?: unknown): string {
    const value = typeof id === 'number' ? String(id) : id;
    return typeof value === 'string' && /^\d{1,9}$/.test(value) ? `${LAB_PATH}/${value}` : LAB_PATH;
}

/** Start body from the wizard choice; live duration in minutes (default 10, at most 30). */
export function buildRunBody(source: { kind: 'recording' | 'live'; id: string }, a: LabSide, b: LabSide | null,
    liveMinutes: number | null): LabRunBody {
    const body: LabRunBody = {
        source: source.kind === 'recording'
            ? { kind: 'recording', recording_id: source.id }
            : { kind: 'live', path: source.id },
        a,
        b,
    };
    if (source.kind === 'live') {
        const minutes = Math.min(LIVE_MAX_MIN, Math.max(1, Math.round(liveMinutes ?? LIVE_DEFAULT_MIN)));
        body.duration_s = minutes * 60;
    }
    return body;
}

export async function listRuns(): Promise<{ runs: LabRun[]; notice: LabNotice }> {
    const body = await std('/api/vision/lab/runs') as { runs?: LabRun[]; notice?: LabNotice };
    return { runs: Array.isArray(body.runs) ? body.runs : [], notice: body.notice ?? null };
}

export async function startRun(body: LabRunBody): Promise<LabRun[]> {
    const out = await std('/api/vision/lab/runs', { method: 'POST', body }) as { runs?: LabRun[] };
    return Array.isArray(out.runs) ? out.runs : [];
}

export async function getRun(id: number): Promise<LabRun & { notice?: LabNotice }> {
    return await std(`/api/vision/lab/runs/${id}`) as LabRun & { notice?: LabNotice };
}

export async function stopRun(id: number): Promise<LabRun> {
    return await std(`/api/vision/lab/runs/${id}/stop`, { method: 'POST' }) as LabRun;
}

export async function frames(id: number, fromMs: number, toMs: number): Promise<LabFrame[]> {
    const lo = Math.max(0, Math.floor(fromMs)), hi = Math.max(0, Math.floor(toMs));
    const body = await std(`/api/vision/lab/runs/${id}/frames?from_ms=${lo}&to_ms=${hi}`) as { frames?: LabFrame[] };
    return Array.isArray(body.frames) ? body.frames : [];
}

export async function live(id: number): Promise<{ running: boolean; state: LabState; frame: LabFrame | null }> {
    return await std(`/api/vision/lab/runs/${id}/live`) as { running: boolean; state: LabState; frame: LabFrame | null };
}

export type LabCompareSide = { id: number; state: LabState; error: string | null; engine: string;
    template_name: string | null; metrics: LabMetrics };

export async function compare(a: number, b: number): Promise<{ a: LabCompareSide; b: LabCompareSide;
    classes: Record<string, { a: number; b: number }> }> {
    return await std(`/api/vision/lab/compare?a=${a}&b=${b}`) as { a: LabCompareSide; b: LabCompareSide;
        classes: Record<string, { a: number; b: number }> };
}

export async function listTemplates(): Promise<{ templates: LabTemplate[]; worker_templates: WorkerTemplate[] }> {
    const body = await std('/api/vision/lab/templates') as { templates?: LabTemplate[]; worker_templates?: WorkerTemplate[] };
    return { templates: Array.isArray(body.templates) ? body.templates : [],
        worker_templates: Array.isArray(body.worker_templates) ? body.worker_templates : [] };
}

export async function saveTemplate(body: { name: string; description: string; definition: Record<string, unknown>;
    params_schema: Record<string, unknown> }): Promise<LabTemplate> {
    return await std('/api/vision/lab/templates', { method: 'POST', body }) as LabTemplate;
}

export async function deleteTemplate(id: number): Promise<void> {
    await std(`/api/vision/lab/templates/${id}`, { method: 'DELETE' });
}

/** Template name of a run side for the screen. */
export function sideLabel(run: Pick<LabRun, 'engine' | 'template'>): string {
    return `${run.engine === 'worker' ? 'worker' : 'inference'} · ${run.template.name ?? run.template.template ?? '?'}`;
}

export function isActive(run: Pick<LabRun, 'state'>): boolean {
    return run.state === 'queued' || run.state === 'running';
}

export type LabSources = {
    live: Array<{ path: string; account: string | null }>;
    recordings: Array<{ id: string; name: string; account: string | null; started_at: string; duration_s: number | null }>;
};

/** The same sources as the analysis wizard (live streams and ready video recordings). */
export async function getLabSources(): Promise<LabSources> {
    const body = await std('/api/vision/sources') as Partial<LabSources>;
    return { live: Array.isArray(body.live) ? body.live : [], recordings: Array.isArray(body.recordings) ? body.recordings : [] };
}

/** Frame shown at `tMs` of the recording: the last sampled frame at or before it. */
export function frameAt(list: LabFrame[], tMs: number): LabFrame | null {
    let found: LabFrame | null = null;
    for (const f of list) {
        if (f.t_ms > tMs) break;
        found = f;
    }
    return found;
}
