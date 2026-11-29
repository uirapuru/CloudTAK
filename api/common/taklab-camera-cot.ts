import type CoT from '@tak-ps/node-cot';

/**
 * Sterowanie kamerą stacji (wtyczka ATAK TakLab) z odtwarzacza CloudTAK.
 *
 * Kontrakt komunikatów jest wspólny z wtyczką (docs/superpowers/plans/2026-11-29-camera-control.md):
 *
 *   <__taklab_camera control="1" remote="1" streaming="1" pan="1" tilt="1" zoom="0" audio="1" audioOn="0"
 *                    resolution="low" resolutions="low:720x480,high:1440x1080"/>
 *   <__taklab_camera_result id="c1" camera="<uid>-taklab-video" result="refused" reason="..."/>
 *
 * remote="1": wtyczka przyjmuje action="stream" (zdalne uruchamianie i zatrzymywanie
 * nadawania), niezależnie od control. streaming="0": znacznik kamery, która nie nadaje;
 * brak atrybutu znaczy nadaje (znaczniki wtyczki 0.9).
 *
 * node-cot gubi własne elementy, więc oba są kopiowane do properties.metadata
 * tak jak robi to applyLiveVideoRef.
 */
export const CAMERA_ELEMENT = '__taklab_camera';
export const CAMERA_COMMAND_TYPE = 't-x-taklab-camera';
export const CAMERA_RESULT_TYPE = 't-x-taklab-camera-r';
export const CAMERA_COMMAND_ELEMENT = '__taklab_camera_command';
export const CAMERA_RESULT_ELEMENT = '__taklab_camera_result';
export const CAMERA_UID_SUFFIX = '-taklab-video';
export const CAMERA_COMMAND_STALE_MS = 10_000;
export const MAX_MOVE_MS = 2000;

const MAX_REASON = 200;
const ID = /^[A-Za-z0-9-]{1,64}$/;
const RESOLUTION_NAME = /^[A-Za-z0-9_-]{1,32}$/;
const RESOLUTION_ITEM = /^([A-Za-z0-9_-]{1,32}):(\d{1,5})x(\d{1,5})$/;

export type CameraResolution = { name: string; width: number; height: number };

export type CameraCapabilities = {
    control: boolean;
    remote: boolean;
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

type Attrs = Record<string, unknown>;

function readAttributes(cot: CoT, name: string): Attrs | null {
    const detail = cot.raw.event.detail as Record<string, unknown> | undefined;
    let element = detail?.[name] as { _attributes?: Attrs } | Array<{ _attributes?: Attrs }> | undefined;
    if (Array.isArray(element)) element = element[0];
    const attrs = element?._attributes;
    return attrs && typeof attrs === 'object' ? attrs : null;
}

function mergeMetadata(feat: { properties: Record<string, unknown> }, key: string, value: unknown): void {
    const existing = feat.properties.metadata as Record<string, unknown> | undefined;
    feat.properties.metadata = { ...(existing && typeof existing === 'object' ? existing : {}), [key]: value };
}

export function parseResolutions(raw: unknown): CameraResolution[] {
    if (typeof raw !== 'string') return [];
    const out: CameraResolution[] = [];
    for (const item of raw.split(',')) {
        const m = RESOLUTION_ITEM.exec(item.trim());
        if (!m) continue;
        const width = Number(m[2]);
        const height = Number(m[3]);
        if (width < 1 || height < 1) continue;
        out.push({ name: m[1], width, height });
    }
    return out;
}

export function readCameraCapabilities(cot: CoT): CameraCapabilities | null {
    const attrs = readAttributes(cot, CAMERA_ELEMENT);
    if (!attrs) return null;

    // Bez control="1" kamera nie zgłasza żadnej możliwości
    const control = attrs.control === '1' || attrs.control === 1;
    const flag = (value: unknown): boolean => control && (value === '1' || value === 1);
    const resolution = typeof attrs.resolution === 'string' && RESOLUTION_NAME.test(attrs.resolution)
        ? attrs.resolution
        : null;

    return {
        control,
        // remote i streaming nie zależą od control
        remote: attrs.remote === '1' || attrs.remote === 1,
        streaming: !(attrs.streaming === '0' || attrs.streaming === 0),
        pan: flag(attrs.pan),
        tilt: flag(attrs.tilt),
        zoom: flag(attrs.zoom),
        audio: flag(attrs.audio),
        audioOn: flag(attrs.audioOn),
        resolution: control ? resolution : null,
        resolutions: control ? parseResolutions(attrs.resolutions) : [],
    };
}

export function applyCameraCapabilities(
    cot: CoT,
    feat: { properties: Record<string, unknown> },
): void {
    const capabilities = readCameraCapabilities(cot);
    if (!capabilities) return;
    mergeMetadata(feat, 'taklab_camera', capabilities);
}

export function readCameraResult(cot: CoT): CameraResult | null {
    const attrs = readAttributes(cot, CAMERA_RESULT_ELEMENT);
    if (!attrs) return null;

    const { id, camera, result, reason } = attrs;
    if (typeof id !== 'string' || !ID.test(id)) return null;
    if (typeof camera !== 'string' || !camera.length || camera.length > 128) return null;
    if (result !== 'ok' && result !== 'refused') return null;

    return {
        id,
        camera,
        result,
        reason: typeof reason === 'string' ? reason.slice(0, MAX_REASON) : '',
    };
}

export function applyCameraResult(
    cot: CoT,
    feat: { properties: Record<string, unknown> },
): void {
    const result = readCameraResult(cot);
    if (!result) return;
    mergeMetadata(feat, 'taklab_camera_result', result);
}
