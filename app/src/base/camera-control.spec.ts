import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Remote } from 'comlink';
import type Atlas from '../workers/atlas.ts';
import {
    cameraCapabilities, canControl, canStartStop, cameraResultOf, isCameraMarkerUid, isCameraOffAir,
    newCommandId, sendCameraCommand,
    HoldRepeater, CLICK_MS, HOLD_MS
} from './camera-control.ts';
import type { CameraCapabilities } from './camera-control.ts';

const caps: CameraCapabilities = {
    control: true, remote: false, streaming: true, pan: true, tilt: true, zoom: false, audio: true, audioOn: false,
    resolution: 'low',
    resolutions: [{ name: 'low', width: 720, height: 480 }, { name: 'high', width: 1440, height: 1080 }]
};

describe('camera-control', () => {
    beforeEach(() => { vi.useFakeTimers(); });
    afterEach(() => { vi.useRealTimers(); });

    it('cameraCapabilities reads the contract element', () => {
        expect(cameraCapabilities({ taklab_camera: caps })).toEqual(caps);
        expect(cameraCapabilities({})).toBeNull();
        expect(cameraCapabilities(null)).toBeNull();
    });

    it('cameraCapabilities reads remote and streaming, defaults for older markers', () => {
        expect(cameraCapabilities({ taklab_camera: { ...caps, remote: true, streaming: false } }))
            .toMatchObject({ remote: true, streaming: false });
        const old: Record<string, unknown> = { ...caps };
        delete old.remote;
        delete old.streaming;
        expect(cameraCapabilities({ taklab_camera: old })).toMatchObject({ remote: false, streaming: true });
        expect(cameraCapabilities({ taklab_camera: { ...caps, remote: '1' } })).toBeNull();
        expect(cameraCapabilities({ taklab_camera: { ...caps, streaming: 0 } })).toBeNull();
    });

    it('cameraCapabilities rejects wrong field types', () => {
        expect(cameraCapabilities({ taklab_camera: { ...caps, control: 'yes' } })).toBeNull();
        expect(cameraCapabilities({ taklab_camera: { ...caps, resolutions: 'low' } })).toBeNull();
        expect(cameraCapabilities({ taklab_camera: { ...caps, resolution: 5 } })).toBeNull();
        expect(cameraCapabilities({ taklab_camera: { ...caps, resolutions: [{ name: 'x' }] } })).toBeNull();
    });

    it('canControl needs control and camera_control or administrator', () => {
        expect(canControl(caps, ['camera_control'])).toBe(true);
        expect(canControl(caps, ['administrator'])).toBe(true);
        expect(canControl(caps, ['other'])).toBe(false);
        expect(canControl({ ...caps, control: false }, ['administrator'])).toBe(false);
        expect(canControl(null, ['administrator'])).toBe(false);
    });

    it('canStartStop needs remote and camera_control or administrator, not control', () => {
        const remote = { ...caps, control: false, remote: true };
        expect(canStartStop(remote, ['camera_control'])).toBe(true);
        expect(canStartStop(remote, ['administrator'])).toBe(true);
        expect(canStartStop(remote, ['other'])).toBe(false);
        expect(canStartStop({ ...caps, remote: false }, ['administrator'])).toBe(false);
        expect(canStartStop(null, ['administrator'])).toBe(false);
        expect(canControl(remote, ['administrator'])).toBe(false);
    });

    it('isCameraOffAir is true only for streaming false', () => {
        expect(isCameraOffAir({ taklab_camera: { ...caps, streaming: false } })).toBe(true);
        expect(isCameraOffAir({ taklab_camera: caps })).toBe(false);
        expect(isCameraOffAir({})).toBe(false);
        expect(isCameraOffAir(null)).toBe(false);
    });

    it('isCameraMarkerUid needs the -taklab-video suffix after a device uid', () => {
        expect(isCameraMarkerUid('ANDROID-abc-taklab-video')).toBe(true);
        expect(isCameraMarkerUid('-taklab-video')).toBe(false);
        expect(isCameraMarkerUid('ANDROID-abc')).toBe(false);
    });

    it('cameraResultOf ignores other task types', () => {
        const result = { id: 'c1', camera: 'u-taklab-video', result: 'ok', reason: '' };
        expect(cameraResultOf({ properties: { type: 't-x-d-d', metadata: { taklab_camera_result: result } } })).toBeNull();
        expect(cameraResultOf({ properties: { type: 't-x-taklab-camera-r', metadata: { taklab_camera_result: result } } })).toEqual(result);
        expect(cameraResultOf({ properties: { type: 't-x-taklab-camera-r', metadata: {} } })).toBeNull();
        expect(cameraResultOf({ properties: { type: 't-x-taklab-camera-r', metadata: { taklab_camera_result: { ...result, result: 'maybe' } } } })).toBeNull();
        expect(cameraResultOf({})).toBeNull();
    });

    it('newCommandId returns unique ids', () => {
        expect(newCommandId()).not.toEqual(newCommandId());
    });

    it('HoldRepeater click sends one 500 ms move', () => {
        const send = vi.fn(), stop = vi.fn();
        const r = new HoldRepeater(send, stop);
        r.press();
        vi.advanceTimersByTime(100);
        r.release();
        vi.advanceTimersByTime(5000);
        expect(send).toHaveBeenCalledTimes(1);
        expect(send).toHaveBeenCalledWith(CLICK_MS);
        expect(stop).not.toHaveBeenCalled();
    });

    it('HoldRepeater hold repeats 1000 ms moves every 500 ms and stops on release', () => {
        const send = vi.fn(), stop = vi.fn();
        const r = new HoldRepeater(send, stop);
        r.press();
        vi.advanceTimersByTime(1300);
        expect(send).toHaveBeenCalledTimes(3);
        expect(send).toHaveBeenCalledWith(HOLD_MS);
        r.release();
        expect(stop).toHaveBeenCalledTimes(1);
        vi.advanceTimersByTime(5000);
        expect(send).toHaveBeenCalledTimes(3);
        expect(stop).toHaveBeenCalledTimes(1);
    });

    it('HoldRepeater sends stop on cancel and on dispose while holding', () => {
        for (const method of ['cancel', 'dispose'] as const) {
            const send = vi.fn(), stop = vi.fn();
            const r = new HoldRepeater(send, stop);
            r.press();
            vi.advanceTimersByTime(400);
            r[method]();
            expect(stop).toHaveBeenCalledTimes(1);
            vi.advanceTimersByTime(5000);
            expect(send).toHaveBeenCalledTimes(1);
        }
    });

    it('HoldRepeater cancel before hold sends nothing', () => {
        const send = vi.fn(), stop = vi.fn();
        const r = new HoldRepeater(send, stop);
        r.press();
        r.cancel();
        vi.advanceTimersByTime(5000);
        expect(send).not.toHaveBeenCalled();
        expect(stop).not.toHaveBeenCalled();
    });

    it('sendCameraCommand sends taklab_camera', async () => {
        const sendCOT = vi.fn().mockResolvedValue(true);
        const worker = { conn: { sendCOT } } as unknown as Remote<Atlas>;
        const command = { id: 'c1', action: 'stop' as const };
        expect(await sendCameraCommand(worker, 'u-taklab-video', command)).toBe(true);
        expect(sendCOT).toHaveBeenCalledWith({ camera: 'u-taklab-video', command }, 'taklab_camera');
    });
});
