import type { Remote } from 'comlink';
import type Atlas from '../workers/atlas.ts';

/**
 * taklab: sterowanie kamerą stacji (wtyczka ATAK) z odtwarzacza.
 * Typy są kopią kontraktu z api/common/taklab-camera-cot.ts (front nie importuje z api/).
 */

export type CameraResolution = { name: string; width: number; height: number };

export type CameraCapabilities = {
    control: boolean;
    /** wtyczka przyjmuje action="stream" (uruchamianie i zatrzymywanie nadawania) */
    remote: boolean;
    /** false: znacznik kamery, która nie nadaje */
    streaming: boolean;
    pan: boolean;
    tilt: boolean;
    zoom: boolean;
    audio: boolean;
    audioOn: boolean;
    resolution: string | null;
    resolutions: CameraResolution[];
};

export type CameraResult = { id: string; camera: string; result: 'ok' | 'refused'; reason: string };

export type CameraCommand = {
    id: string;
    action: 'move' | 'zoom' | 'stop' | 'resolution' | 'audio' | 'stream';
    pan?: number;
    tilt?: number;
    zoom?: number;
    duration?: number;
    name?: string;
    on?: boolean;
};

export const CLICK_MS = 500;
export const HOLD_MS = 1000;
export const HOLD_REPEAT_MS = 500;
export const HOLD_AFTER_MS = 300;

export const CAMERA_RESULT_TASK_TYPE = 't-x-taklab-camera-r';
export const CAMERA_UID_SUFFIX = '-taklab-video';

/**
 * Wtyczka odpowiada na uruchomienie najpóźniej po 20 s. Po tym czasie bez
 * odpowiedzi polecenie nie dotarło do telefonu albo odpowiedź zginęła.
 */
export const STREAM_RESULT_TIMEOUT_MS = 30_000;

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function cameraCapabilities(metadata: unknown): CameraCapabilities | null {
    if (!isRecord(metadata)) return null;
    const raw = metadata.taklab_camera;
    if (!isRecord(raw)) return null;

    for (const key of ['control', 'pan', 'tilt', 'zoom', 'audio', 'audioOn']) {
        if (typeof raw[key] !== 'boolean') return null;
    }
    // Starsze zapisy znacznika nie mają remote ani streaming
    if (raw.remote !== undefined && typeof raw.remote !== 'boolean') return null;
    if (raw.streaming !== undefined && typeof raw.streaming !== 'boolean') return null;
    if (raw.resolution !== null && typeof raw.resolution !== 'string') return null;
    if (!Array.isArray(raw.resolutions)) return null;

    const resolutions: CameraResolution[] = [];
    for (const item of raw.resolutions) {
        if (!isRecord(item)) return null;
        if (typeof item.name !== 'string' || typeof item.width !== 'number' || typeof item.height !== 'number') return null;
        resolutions.push({ name: item.name, width: item.width, height: item.height });
    }

    return {
        control: raw.control as boolean,
        remote: raw.remote === true,
        streaming: raw.streaming !== false,
        pan: raw.pan as boolean,
        tilt: raw.tilt as boolean,
        zoom: raw.zoom as boolean,
        audio: raw.audio as boolean,
        audioOn: raw.audioOn as boolean,
        resolution: raw.resolution as string | null,
        resolutions
    };
}

function hasCameraPermission(permissions: string[]): boolean {
    return permissions.includes('camera_control') || permissions.includes('administrator');
}

export function canControl(caps: CameraCapabilities | null, permissions: string[]): boolean {
    return !!caps?.control && hasCameraPermission(permissions);
}

/** Uruchamianie i zatrzymywanie nadawania; nie zależy od control */
export function canStartStop(caps: CameraCapabilities | null, permissions: string[]): boolean {
    return !!caps?.remote && hasCameraPermission(permissions);
}

/** Znacznik kamery wtyczki TakLab, która teraz nie nadaje (streaming="0") */
export function isCameraOffAir(metadata: unknown): boolean {
    return cameraCapabilities(metadata)?.streaming === false;
}

export function isCameraMarkerUid(uid: string): boolean {
    return uid.endsWith(CAMERA_UID_SUFFIX) && uid.length > CAMERA_UID_SUFFIX.length;
}

// Czysty parser: wyniki może podrobić każdy klient TAK, więc UI filtruje je po własnym id
export function cameraResultOf(task: { properties?: { type?: string; metadata?: unknown } }): CameraResult | null {
    if (task.properties?.type !== CAMERA_RESULT_TASK_TYPE) return null;
    const metadata = task.properties.metadata;
    if (!isRecord(metadata)) return null;
    const raw = metadata.taklab_camera_result;
    if (!isRecord(raw)) return null;
    if (typeof raw.id !== 'string' || typeof raw.camera !== 'string' || typeof raw.reason !== 'string') return null;
    if (raw.result !== 'ok' && raw.result !== 'refused') return null;
    return { id: raw.id, camera: raw.camera, result: raw.result, reason: raw.reason };
}

export function newCommandId(): string {
    return crypto.randomUUID();
}

export async function sendCameraCommand(worker: Remote<Atlas>, camera: string, command: CameraCommand): Promise<boolean> {
    return await worker.conn.sendCOT({ camera, command }, 'taklab_camera');
}

/**
 * Przycisk strzałki: krótkie kliknięcie to jeden ruch CLICK_MS,
 * przytrzymanie powtarza ruchy HOLD_MS i kończy się stop przy puszczeniu.
 */
export class HoldRepeater {
    private send: (durationMs: number) => void;
    private stop: () => void;
    private afterTimer: ReturnType<typeof setTimeout> | null = null;
    private repeatTimer: ReturnType<typeof setInterval> | null = null;
    private pressed = false;
    private holding = false;

    constructor(send: (durationMs: number) => void, stop: () => void) {
        this.send = send;
        this.stop = stop;
    }

    press(): void {
        if (this.pressed) return;
        this.pressed = true;
        this.afterTimer = setTimeout(() => {
            this.afterTimer = null;
            this.holding = true;
            this.send(HOLD_MS);
            this.repeatTimer = setInterval(() => this.send(HOLD_MS), HOLD_REPEAT_MS);
        }, HOLD_AFTER_MS);
    }

    release(): void {
        if (!this.pressed) return;
        const wasHolding = this.holding;
        this.clear();
        if (wasHolding) this.stop();
        else this.send(CLICK_MS);
    }

    cancel(): void {
        const wasHolding = this.holding;
        this.clear();
        if (wasHolding) this.stop();
    }

    dispose(): void {
        this.cancel();
    }

    private clear(): void {
        if (this.afterTimer) clearTimeout(this.afterTimer);
        if (this.repeatTimer) clearInterval(this.repeatTimer);
        this.afterTimer = null;
        this.repeatTimer = null;
        this.pressed = false;
        this.holding = false;
    }
}
