import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { createI18n } from 'vue-i18n';
import pl from '../../../locales/pl/util.json';

const sendCameraCommand = vi.hoisted(() => vi.fn(async () => true));

vi.mock('../../../stores/map.ts', () => ({
    useMapStore: () => ({ worker: { conn: {} } })
}));

vi.mock('../../../base/camera-control.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../base/camera-control.ts')>()),
    sendCameraCommand
}));

import CameraControls from './CameraControls.vue';
import type { CameraCapabilities } from '../../../base/camera-control.ts';
import { HOLD_AFTER_MS } from '../../../base/camera-control.ts';

class FakeChannel {
    static instances: FakeChannel[] = [];
    onmessage: ((event: { data: unknown }) => void) | null = null;
    constructor() { FakeChannel.instances.push(this); }
    postMessage() {}
    close() { FakeChannel.instances = FakeChannel.instances.filter((c) => c !== this); }
}

function caps(overrides: Partial<CameraCapabilities> = {}): CameraCapabilities {
    return {
        control: true, remote: false, streaming: true,
        pan: true, tilt: true, zoom: false, audio: false, audioOn: false,
        resolution: null, resolutions: [], ...overrides
    };
}

function mountControls(capabilities: CameraCapabilities) {
    const i18n = createI18n({ legacy: false, locale: 'pl', messages: { pl: { util: pl } } });
    return mount(CameraControls, {
        props: { camera: 'cam-uid', capabilities },
        global: { plugins: [i18n] },
        attachTo: document.body
    });
}

function lastSent() {
    return sendCameraCommand.mock.calls.at(-1) as unknown as [unknown, string, Record<string, unknown>];
}

function deliver(body: unknown) {
    for (const channel of FakeChannel.instances) {
        channel.onmessage?.({ data: { type: 'camera:result', body } });
    }
}

describe('CameraControls', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        sendCameraCommand.mockClear();
        FakeChannel.instances = [];
        vi.stubGlobal('BroadcastChannel', FakeChannel);
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
        document.body.innerHTML = '';
    });

    it('shows only reported capabilities', () => {
        const wrapper = mountControls(caps());
        expect(wrapper.findAll('button')).toHaveLength(4);
        expect(wrapper.find('select').exists()).toBe(false);
    });

    it('shows zoom, resolution and audio only when reported', () => {
        const wrapper = mountControls(caps({
            zoom: true, audio: true,
            resolutions: [{ name: 'low', width: 640, height: 480 }, { name: 'high', width: 1920, height: 1080 }]
        }));
        expect(wrapper.findAll('button')).toHaveLength(7);
        expect(wrapper.find('select').exists()).toBe(true);
    });

    it('click on right arrow sends move pan 1 for 500 ms', async () => {
        const wrapper = mountControls(caps());
        const button = wrapper.find('[data-test="camera-right"]');
        await button.trigger('pointerdown');
        await button.trigger('pointerup');
        expect(sendCameraCommand).toHaveBeenCalledTimes(1);
        const [, camera, command] = lastSent();
        expect(camera).toBe('cam-uid');
        expect(command).toMatchObject({ action: 'move', pan: 1, duration: 500 });
        expect(typeof command.id).toBe('string');
    });

    it('choosing high sends resolution high', async () => {
        const wrapper = mountControls(caps({
            resolution: 'low',
            resolutions: [{ name: 'low', width: 640, height: 480 }, { name: 'high', width: 1920, height: 1080 }]
        }));
        await wrapper.find('select').setValue('high');
        expect(lastSent()[2]).toMatchObject({ action: 'resolution', name: 'high' });
    });

    it('audio toggle sends audio on and emits audio', async () => {
        const wrapper = mountControls(caps({ audio: true }));
        await wrapper.find('[data-test="camera-audio"]').trigger('click');
        expect(lastSent()[2]).toMatchObject({ action: 'audio', on: true });
        expect(wrapper.emitted('audio')).toEqual([[true]]);
    });

    it('refusal for own command shows the reason', async () => {
        const wrapper = mountControls(caps());
        const button = wrapper.find('[data-test="camera-left"]');
        await button.trigger('pointerdown');
        await button.trigger('pointerup');
        const id = lastSent()[2].id;

        deliver({ id, camera: 'cam-uid', result: 'refused', reason: 'poza zakresem' });
        await nextTick();
        expect(wrapper.text()).toContain('poza zakresem');

        vi.advanceTimersByTime(5000);
        await nextTick();
        expect(wrapper.text()).not.toContain('poza zakresem');
    });

    it('refusal for a foreign id is ignored', async () => {
        const wrapper = mountControls(caps());
        deliver({ id: 'someone-else', camera: 'cam-uid', result: 'refused', reason: 'poza zakresem' });
        await nextTick();
        expect(wrapper.text()).not.toContain('poza zakresem');
    });

    it('window blur while holding sends stop', async () => {
        const wrapper = mountControls(caps());
        await wrapper.find('[data-test="camera-up"]').trigger('pointerdown');
        vi.advanceTimersByTime(HOLD_AFTER_MS);
        expect(lastSent()[2]).toMatchObject({ action: 'move', tilt: 1, duration: 1000 });

        window.dispatchEvent(new Event('blur'));
        expect(lastSent()[2]).toMatchObject({ action: 'stop' });
    });
    it('refused audio command restores the previous state', async () => {
        const wrapper = mountControls(caps({ audio: true }));
        await wrapper.find('[data-test="camera-audio"]').trigger('click');
        const id = lastSent()[2].id;

        deliver({ id, camera: 'cam-uid', result: 'refused', reason: 'brak uprawnień' });
        await nextTick();

        expect(wrapper.emitted('audio')).toEqual([[true], [false]]);
        expect(wrapper.find('[data-test="camera-audio"]').attributes('aria-label')).toBe(pl.cameraControl.audioOn);
    });

    it('audio command that could not be sent restores the previous state', async () => {
        sendCameraCommand.mockResolvedValueOnce(false);
        const wrapper = mountControls(caps({ audio: true }));
        await wrapper.find('[data-test="camera-audio"]').trigger('click');
        await flushPromises();

        expect(wrapper.emitted('audio')).toEqual([[true], [false]]);
    });

    it('audio command that throws restores the previous state', async () => {
        sendCameraCommand.mockRejectedValueOnce(new Error('closed'));
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const wrapper = mountControls(caps({ audio: true }));
        await wrapper.find('[data-test="camera-audio"]').trigger('click');
        await flushPromises();

        expect(wrapper.emitted('audio')).toEqual([[true], [false]]);
    });

    it('accepted audio command keeps the new state', async () => {
        const wrapper = mountControls(caps({ audio: true }));
        await wrapper.find('[data-test="camera-audio"]').trigger('click');
        const id = lastSent()[2].id;

        deliver({ id, camera: 'cam-uid', result: 'ok' });
        await flushPromises();

        expect(wrapper.emitted('audio')).toEqual([[true]]);
    });

    it('refused resolution command restores the previous choice', async () => {
        const wrapper = mountControls(caps({
            resolution: 'low',
            resolutions: [{ name: 'low', width: 640, height: 480 }, { name: 'high', width: 1920, height: 1080 }]
        }));
        await wrapper.find('select').setValue('high');
        const id = lastSent()[2].id;

        deliver({ id, camera: 'cam-uid', result: 'refused', reason: 'nieobsługiwane' });
        await nextTick();

        expect((wrapper.find('select').element as HTMLSelectElement).value).toBe('low');
    });

    it('resolution command that could not be sent restores the previous choice', async () => {
        sendCameraCommand.mockResolvedValueOnce(false);
        const wrapper = mountControls(caps({
            resolution: 'low',
            resolutions: [{ name: 'low', width: 640, height: 480 }, { name: 'high', width: 1920, height: 1080 }]
        }));
        await wrapper.find('select').setValue('high');
        await flushPromises();

        expect((wrapper.find('select').element as HTMLSelectElement).value).toBe('low');
    });

    it('marker state replaces local audio and resolution', async () => {
        const resolutions = [{ name: 'low', width: 640, height: 480 }, { name: 'high', width: 1920, height: 1080 }];
        const wrapper = mountControls(caps({ audio: true, resolution: 'low', resolutions }));

        await wrapper.setProps({ capabilities: caps({ audio: true, audioOn: true, resolution: 'high', resolutions }) });

        expect(wrapper.emitted('audio')).toEqual([[true]]);
        expect((wrapper.find('select').element as HTMLSelectElement).value).toBe('high');
    });

    it('shows stop streaming with remote, also without control', async () => {
        const wrapper = mountControls(caps({ control: false, pan: false, tilt: false, remote: true }));
        expect(wrapper.findAll('button')).toHaveLength(1);
        const button = wrapper.find('[data-test="camera-stream"]');
        expect(button.text()).toBe(pl.cameraControl.streamStop);

        await button.trigger('click');
        const [, camera, command] = lastSent();
        expect(camera).toBe('cam-uid');
        expect(command).toMatchObject({ action: 'stream', on: false });
    });

    it('has no streaming button without remote', () => {
        const wrapper = mountControls(caps());
        expect(wrapper.find('[data-test="camera-stream"]').exists()).toBe(false);
    });
});
