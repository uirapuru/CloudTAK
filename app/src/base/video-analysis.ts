/**
 * taklab: on-demand video analysis of the environment (OTS fork, routes
 * /api/taklab/vision, proxied by CloudTAK under /api/vision). For the OTS
 * administrator of an environment with video analysis only; OTS decides.
 */
import { std, stdurl } from '../std.ts';
import { urlMatchesPath } from './live-video.ts';
import type { VideoConnectionList } from '../types.ts';

export type AnalysisState = 'queued' | 'running' | 'done' | 'stopped' | 'error';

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
    /** Template key (identify, plates, count, motion, terrain, drone); older analyses are identify. */
    template: string;
    template_label: string;
    params: Record<string, unknown>;
};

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
    /** CloudTAK path of the plate crop (empty when none); the browser adds its token. */
    thumb_url: string;
    moments: FaceMoment[];
};

export type AnalysisChoice = (
    | { source: 'live'; path: string }
    | { source: 'recording'; recording_id: string }
) & { template?: string; params?: Record<string, unknown> };

export type ParamType = 'line' | 'zone' | 'words' | 'number' | 'classes' | 'bool';

/** One parameter of a template as the vision service describes it. */
export type TemplateParam = {
    type: ParamType;
    default: unknown;
    min?: number;
    max?: number;
    integer?: boolean;
    required?: boolean;
};

/** What an analysis looks for, with the parameters it takes (GET /vision/templates). */
export type AnalysisTemplate = {
    key: string;
    label: string;
    hint: string;
    label_en: string;
    hint_en: string;
    params: Record<string, TemplateParam>;
};

/** Longest word and most words of a "words" parameter (vision templates.py). */
export const MAX_WORDS = 10;
export const MAX_WORD_LEN = 40;

/** How often an open analysis and the list with a running analysis refresh. */
export const POLL_MS = 4000;

export function isActive(a: Pick<Analysis, 'state'>): boolean {
    return a.state === 'queued' || a.state === 'running';
}

/** Progress after the state label: percent of the film or time on a live stream. */
export function progressDetail(a: Analysis): string | null {
    if (a.state !== 'running') return null;
    if (a.source === 'recording' && a.percent !== null) return `${Math.round(a.percent)}%`;
    if (a.source === 'live' && a.elapsed_s !== null) {
        const total = Math.max(0, Math.round(a.elapsed_s));
        const h = Math.floor(total / 3600);
        const m = Math.floor((total % 3600) / 60);
        const s = total % 60;
        const pad = (n: number) => String(n).padStart(2, '0');
        return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
    }
    return null;
}

/** Image address for <img> (it cannot send headers): the CloudTAK path plus the session token. */
export function imageSrc(path: string, token: string | undefined): string {
    if (!path) return '';
    const url = stdurl(path);
    if (token) url.searchParams.set('token', token);
    return url.toString();
}

/** Thumbnail address for <img>: the CloudTAK path plus the session token. */
export function thumbSrc(face: AnalysisFace, token: string | undefined): string {
    return imageSrc(face.thumb_url, token);
}

let enabledOnce: Promise<boolean> | null = null;

/** Any failure (feature off, not an administrator, older OTS) means "hide it"; asked once per page load. */
export function videoAnalysisEnabled(): Promise<boolean> {
    if (!enabledOnce) {
        enabledOnce = std('/api/vision/status')
            .then((s) => (s as { enabled?: unknown }).enabled === true)
            .catch(() => false);
    }
    return enabledOnce;
}

/** Why analysis does not run right now (GPU machine down, no worker, budget, starting). */
export type AnalysisNotice = {
    level: 'warning' | 'info';
    text: string;
};

export async function listAnalyses(): Promise<{ analyses: Analysis[]; notice: AnalysisNotice | null }> {
    const body = await std('/api/vision/analyses') as { analyses?: Analysis[]; notice?: AnalysisNotice | null };
    return {
        analyses: Array.isArray(body.analyses) ? body.analyses : [],
        notice: body.notice ?? null,
    };
}

export async function getSources(): Promise<{ live: LiveSource[]; recordings: RecordingSource[] }> {
    const body = await std('/api/vision/sources') as { live?: LiveSource[]; recordings?: RecordingSource[] };
    return {
        live: Array.isArray(body.live) ? body.live : [],
        recordings: Array.isArray(body.recordings) ? body.recordings : [],
    };
}

export async function getTemplates(): Promise<AnalysisTemplate[]> {
    const body = await std('/api/vision/templates') as { templates?: AnalysisTemplate[] };
    return Array.isArray(body.templates) ? body.templates : [];
}

/** Template name and hint in the language of the screen. */
export function templateText(tpl: AnalysisTemplate, locale: string): { label: string; hint: string } {
    return locale === 'pl'
        ? { label: tpl.label, hint: tpl.hint }
        : { label: tpl.label_en || tpl.label, hint: tpl.hint_en || tpl.hint };
}

/**
 * Template name of an analysis in the language of the screen: from the catalogue when it is
 * loaded, otherwise the (Polish) label the service gives, otherwise the key.
 */
export function analysisTemplateLabel(
    a: Pick<Analysis, 'template' | 'template_label'>, templates: AnalysisTemplate[], locale: string,
): string {
    const tpl = templates.find((x) => x.key === a.template);
    return tpl ? templateText(tpl, locale).label : (a.template_label || a.template);
}

/** The template catalogue, or an empty list when it cannot be read (names then come from the service). */
export async function getTemplatesOrNone(): Promise<AnalysisTemplate[]> {
    try {
        return await getTemplates();
    } catch {
        return [];
    }
}

/** A template that cannot start without something drawn on the frame (the counting line). */
export function needsDrawing(tpl: AnalysisTemplate): boolean {
    return Object.values(tpl.params).some((p) => p.type === 'line' && p.required);
}

/** The service refused because a live analysis already runs on that stream. */
export function isConflict(err: unknown): boolean {
    return (err as { body?: { status?: unknown } } | null)?.body?.status === 409;
}

/**
 * Still frame of a playing video as a JPEG data URL, or null when there is no
 * picture yet or the canvas is tainted (a stream from another origin).
 */
export function grabFrame(video: HTMLVideoElement, quality = 0.85, maxSide?: number): string | null {
    if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) return null;
    try {
        const scale = maxSide ? Math.min(1, maxSide / Math.max(video.videoWidth, video.videoHeight)) : 1;
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(video.videoWidth * scale);
        canvas.height = Math.round(video.videoHeight * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        return canvas.toDataURL('image/jpeg', quality);
    } catch {
        return null;
    }
}

export async function startAnalysis(choice: AnalysisChoice): Promise<Analysis> {
    return await std('/api/vision/analyses', { method: 'POST', body: choice }) as Analysis;
}

export async function getAnalysis(id: number): Promise<Analysis & { notice: AnalysisNotice | null }> {
    return await std(`/api/vision/analyses/${id}`) as Analysis & { notice: AnalysisNotice | null };
}

export async function stopAnalysis(id: number): Promise<Analysis> {
    return await std(`/api/vision/analyses/${id}/stop`, { method: 'POST' }) as Analysis;
}

export async function getFaces(id: number): Promise<AnalysisFace[]> {
    const body = await std(`/api/vision/analyses/${id}/faces`) as { items?: AnalysisFace[] };
    return Array.isArray(body.items) ? body.items : [];
}

// -- live overlay (boxes drawn over a live stream while its on-demand analysis runs) ------------

export type OverlayFace = {
    box: [number, number, number, number]; // fractions of the frame: x1, y1, x2, y2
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

/** How often the player asks for boxes; the worker sends 5 frames per second. */
export const OVERLAY_POLL_MS = 500;

export async function getOverlay(id: number, delay: number): Promise<Overlay> {
    const d = Number.isFinite(delay) ? Math.max(0, Math.min(10, delay)) : 0;
    return await std(`/api/vision/analyses/${id}/overlay?delay=${d.toFixed(2)}`) as Overlay;
}

/** Active analysis of a live path (from the sources list), or null. */
export async function liveAnalysisOf(path: string): Promise<number | null> {
    const sources = await getSources();
    return sources.live.find((s) => s.path === path)?.analysis ?? null;
}

export function sightingSrc(id: number, image: 'face' | 'frame', token: string | undefined): string {
    const url = stdurl(`/api/vision/sightings/${id}/${image}.jpg`);
    if (token) url.searchParams.set('token', token);
    return url.toString();
}

/** Where the video content sits inside its element (object-fit: contain), in element pixels. */
export function contentRect(
    box: { width: number; height: number },
    media: { width: number; height: number },
): { left: number; top: number; width: number; height: number } {
    if (box.width <= 0 || box.height <= 0 || media.width <= 0 || media.height <= 0) {
        return { left: 0, top: 0, width: box.width, height: box.height };
    }
    const scale = Math.min(box.width / media.width, box.height / media.height);
    const width = media.width * scale;
    const height = media.height * scale;
    return { left: (box.width - width) / 2, top: (box.height - height) / 2, width, height };
}

// -- analysis screen (/analysis, its own browser tab) ------------------------------------------

export const ANALYSIS_PATH = '/analysis';
/** One browser tab for all analyses: the menu and the video wall reuse it by name. */
export const ANALYSIS_WINDOW = 'cloudtak-analysis';

/** Address of the analysis screen, or of one analysis when the id is a number. */
export function analysisPath(id?: unknown): string {
    const value = typeof id === 'number' ? String(id) : id;
    return typeof value === 'string' && /^\d{1,9}$/.test(value) ? `${ANALYSIS_PATH}/${value}` : ANALYSIS_PATH;
}

export type TabKey = 'faces' | 'plates' | 'objects' | 'count' | 'motion' | 'alerts';

const TEMPLATE_TABS: Record<string, TabKey[]> = {
    identify: ['faces', 'plates', 'objects', 'alerts'],
    plates: ['plates', 'alerts'],
    count: ['count', 'objects', 'alerts'],
    motion: ['motion', 'alerts'],
    terrain: ['faces', 'objects', 'alerts'],
    drone: ['objects', 'alerts'],
};

/**
 * Result tabs of an analysis; objects only when it looks for object words,
 * except drone, which always stores its tracked persons and vehicles as objects.
 */
export function tabsFor(template: string, params: Record<string, unknown> = {}): TabKey[] {
    const tabs = TEMPLATE_TABS[template] ?? TEMPLATE_TABS.identify;
    const words = params.objects;
    const looksForObjects = template === 'drone' || (Array.isArray(words) && words.length > 0);
    return tabs.filter((tab) => tab !== 'objects' || looksForObjects);
}

/**
 * Time of a result: a unix time (live streams) as a clock, a position in a
 * film (seconds) as minutes and seconds.
 */
export function formatAt(at: number | null, locale = 'pl'): string {
    if (at === null || !Number.isFinite(at)) return '';
    if (at > 1e9) {
        return new Date(at * 1000).toLocaleTimeString(locale === 'pl' ? 'pl-PL' : 'en-GB', {
            hour: '2-digit', minute: '2-digit', second: '2-digit',
        });
    }
    const total = Math.max(0, Math.round(at));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    const pad = (n: number) => String(n).padStart(2, '0');
    return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

/** Alert time (ISO from the service) as day and clock; empty when unreadable. */
export function formatAlertAt(at: string | null, locale = 'pl'): string {
    const ms = at ? Date.parse(at) : NaN;
    if (!Number.isFinite(ms)) return '';
    return new Date(ms).toLocaleString(locale === 'pl' ? 'pl-PL' : 'en-GB', {
        day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
}

export type AnalysisObject = {
    id: number;
    word: string;
    confidence: number | null;
    at: number | null;
    crop_url: string;
    frame_url: string;
};

export async function getObjects(id: number): Promise<AnalysisObject[]> {
    const body = await std(`/api/vision/analyses/${id}/objects`) as { items?: AnalysisObject[] };
    return Array.isArray(body.items) ? body.items : [];
}

export type InOut = { in: number; out: number };
export type CountClass = 'person' | 'vehicle';
export const COUNT_CLASSES: CountClass[] = ['person', 'vehicle'];

/**
 * People and vehicles that crossed the counting line. Direction as supervision
 * counts it: for a line drawn left to right, moving up is "in", down is "out".
 */
export type AnalysisCounts = {
    total: Record<CountClass, InOut>;
    series: Array<{ at: number } & Record<CountClass, InOut>>;
};

export async function getCounts(id: number): Promise<AnalysisCounts> {
    const body = await std(`/api/vision/analyses/${id}/counts`) as Partial<AnalysisCounts>;
    const zero = (): InOut => ({ in: 0, out: 0 });
    return {
        total: { person: body.total?.person ?? zero(), vehicle: body.total?.vehicle ?? zero() },
        series: Array.isArray(body.series) ? body.series : [],
    };
}

export type AnalysisMotion = {
    id: number;
    at: number | null;
    box: number[] | null;
    frame_url: string;
};

export async function getMotions(id: number): Promise<AnalysisMotion[]> {
    const body = await std(`/api/vision/analyses/${id}/motions`) as { items?: AnalysisMotion[] };
    return Array.isArray(body.items) ? body.items : [];
}

export async function getPlates(id: number): Promise<AnalysisPlate[]> {
    const body = await std(`/api/vision/analyses/${id}/plates`) as { items?: AnalysisPlate[] };
    return Array.isArray(body.items) ? body.items : [];
}

export type VisionAlert = {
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

/**
 * Alerts of one analysis (watchlist, motion, count). Without `after` the service gives the
 * newest ones of that analysis; with it only those newer than `after`.
 */
export async function getAlerts(analysis: number, after: number | null): Promise<{ alerts: VisionAlert[]; last_id: number }> {
    const query = after === null ? '' : `after=${Math.max(0, Math.floor(after))}&`;
    const body = await std(`/api/vision/alerts?${query}analysis=${Math.floor(analysis)}`) as { alerts?: VisionAlert[]; last_id?: number };
    return {
        alerts: Array.isArray(body.alerts) ? body.alerts : [],
        last_id: typeof body.last_id === 'number' ? body.last_id : 0,
    };
}

/** Player address of a live OTS path: the OTS HLS bridge from /api/marti/video, or null. */
export async function liveStreamUrl(path: string): Promise<string | null> {
    const list = await std('/api/marti/video') as VideoConnectionList;
    for (const connection of list.videoConnections || []) {
        const feed = (connection.feeds || []).find((f) => urlMatchesPath(f.url, path));
        if (feed?.url) return feed.url;
    }
    return null;
}

/** Badge colour of an analysis state. */
export function stateBadge(state: AnalysisState): string {
    if (state === 'running') return 'bg-blue text-white';
    if (state === 'queued') return 'bg-yellow text-dark';
    if (state === 'error') return 'bg-red text-white';
    return 'bg-secondary text-white';
}

/** Date and time of an analysis; the vision service gives Europe/Warsaw time already, shown as is. */
export function when(iso: string, locale = 'pl'): string {
    if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(iso)) return iso.slice(0, 16);
    const d = new Date(iso);
    if (!Number.isFinite(d.getTime())) return iso;
    return d.toLocaleString(locale === 'pl' ? 'pl-PL' : 'en-GB', { dateStyle: 'short', timeStyle: 'short' });
}

export type WatchKind = 'person' | 'plate' | 'object';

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
    thumb_url: string | null;
};

/** Largest photo the service takes for a watched person. */
export const WATCH_PHOTO_MAX_BYTES = 5 * 1024 * 1024;

/** Plate as the service stores it: letters and digits only, upper case (normalise_plate). */
export function normalisePlate(text: string): string {
    return text.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/** Object word as the service compares it: trimmed, lower case. */
export function normaliseWord(text: string): string {
    return text.trim().toLowerCase();
}

/** One comparable form of a watched value, whatever its kind. */
export function watchKey(kind: WatchKind, value: string | number | null): string | number | null {
    if (value === null) return null;
    if (kind === 'plate') return normalisePlate(String(value));
    if (kind === 'object') return normaliseWord(String(value));
    return value;
}

export async function listWatchlist(): Promise<WatchEntry[]> {
    const body = await std('/api/vision/watchlist') as { items?: WatchEntry[] };
    return Array.isArray(body.items) ? body.items : [];
}

/** Watch a person (person_id), a plate or an object word; a duplicate gives back the existing entry. */
export async function addWatch(entry: { kind: WatchKind; person_id?: number; plate?: string; word?: string; label?: string }): Promise<WatchEntry> {
    return await std('/api/vision/watchlist', { method: 'POST', body: entry }) as WatchEntry;
}

/** Watch a person known only from a photo; the service reads the face when a GPU card is free. */
export async function addWatchPhoto(file: File, label: string): Promise<WatchEntry> {
    if (file.size > WATCH_PHOTO_MAX_BYTES) throw new Error('photo-too-large');
    return await std('/api/vision/watchlist/photo', {
        method: 'POST',
        body: file,
        headers: { 'Content-Type': file.type, 'X-Label': encodeURIComponent(label) },
    }) as WatchEntry;
}

export async function patchWatch(id: number, change: { enabled?: boolean; label?: string }): Promise<WatchEntry> {
    return await std(`/api/vision/watchlist/${id}`, { method: 'PATCH', body: change }) as WatchEntry;
}

export async function deleteWatch(id: number): Promise<void> {
    await std(`/api/vision/watchlist/${id}`, { method: 'DELETE' });
}

/** Thumbnail of a watchlist entry for <img>, or '' when it has none. */
export function watchThumbSrc(entry: WatchEntry, token: string | undefined): string {
    return entry.thumb_url ? imageSrc(entry.thumb_url, token) : '';
}
