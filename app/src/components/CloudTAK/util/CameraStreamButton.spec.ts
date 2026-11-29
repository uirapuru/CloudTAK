import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { createI18n } from 'vue-i18n';
import pl from '../../../locales/pl/util.json';

const sendCameraCommand = vi.hoisted(() => vi.fn(async () => true));

vi.mock('../../../stores/map.ts', () => ({
    useMapStore: () => ({ worker: { conn: {} } })
}));

vi.mock('../../../base/camera-control.ts', async importOriginal => ({
    ...(await importOriginal<typeof import('../../../base/camera-control.ts')>()),
    sendCameraCommand
}));

import CameraStreamButton from './CameraStreamButton.vue';
import { STREAM_RESULT_TIMEOUT_MS } from '../../../base/camera-control.ts';

class FakeChannel {
    static instances: FakeChannel[] = [];
    onmessage: ((event: { data: unknown }) => void) | null = null;
    constructor() { FakeChannel.instances.push(this); }
    postMessage() {}
    close() { FakeChannel.instances = FakeChannel.instances.filter(c => c !== this); }
}

function mountButton(props: { streaming: boolean; allowStart?: boolean }) {
    const i18n = createI18n({ legacy: false, locale: 'pl', messages: { pl: { util: pl } } });
    return mount(CameraStreamButton, {
        props: { camera: 'cam-uid', ...props },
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

describe('CameraStreamButton', () => {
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

    it('start sends stream on and waits for the answer', async () => {
        const wrapper = mountButton({ streaming: false });
        const button = wrapper.find('[data-test="camera-stream"]');
        expect(button.text()).toBe(pl.cameraControl.streamStart);

        await button.trigger('click');
        const [, camera, command] = lastSent();
        expect(camera).toBe('cam-uid');
        expect(command).toMatchObject({ action: 'stream', on: true });
        expect(typeof command.id).toBe('string');

        expect(button.text()).toBe(pl.cameraControl.streamStarting);
        expect(button.attributes('disabled')).toBeDefined();

        deliver({ id: command.id, camera: 'cam-uid', result: 'ok', reason: '' });
        await nextTick();
        expect(button.attributes('disabled')).toBeUndefined();
        expect(wrapper.find('[data-test="camera-stream-done"]').text()).toBe(pl.cameraControl.streamStarted);
    });

    it('stop sends stream off', async () => {
        const wrapper = mountButton({ streaming: true });
        const button = wrapper.find('[data-test="camera-stream"]');
        expect(button.text()).toBe(pl.cameraControl.streamStop);
        await button.trigger('click');
        expect(lastSent()[2]).toMatchObject({ action: 'stream', on: false });
        expect(button.text()).toBe(pl.cameraControl.streamStopping);
    });

    it('shows the refusal reason for its own command', async () => {
        const wrapper = mountButton({ streaming: false });
        await wrapper.find('[data-test="camera-stream"]').trigger('click');
        const id = lastSent()[2].id;

        deliver({ id, camera: 'cam-uid', result: 'refused', reason: 'Zdalne uruchamianie jest wyłączone na telefonie' });
        await nextTick();
        expect(wrapper.text()).toContain('Zdalne uruchamianie jest wyłączone na telefonie');
        expect(wrapper.find('[data-test="camera-stream"]').text()).toBe(pl.cameraControl.streamStart);
    });

    it('ignores answers to foreign ids', async () => {
        const wrapper = mountButton({ streaming: false });
        await wrapper.find('[data-test="camera-stream"]').trigger('click');

        deliver({ id: 'someone-else', camera: 'cam-uid', result: 'refused', reason: 'obce' });
        await nextTick();
        expect(wrapper.text()).not.toContain('obce');
        expect(wrapper.find('[data-test="camera-stream"]').text()).toBe(pl.cameraControl.streamStarting);
    });

    it('gives up without an answer', async () => {
        const wrapper = mountButton({ streaming: false });
        await wrapper.find('[data-test="camera-stream"]').trigger('click');

        vi.advanceTimersByTime(STREAM_RESULT_TIMEOUT_MS);
        await nextTick();
        expect(wrapper.text()).toContain(pl.cameraControl.streamNoAnswer);
        expect(wrapper.find('[data-test="camera-stream"]').attributes('disabled')).toBeUndefined();
    });

    it('says so when the command could not be sent', async () => {
        sendCameraCommand.mockResolvedValueOnce(false);
        const wrapper = mountButton({ streaming: false });
        await wrapper.find('[data-test="camera-stream"]').trigger('click');
        await flushPromises();
        expect(wrapper.text()).toContain(pl.cameraControl.streamNotSent);
    });

    it('without allowStart shows nothing for a camera that is off air', () => {
        const wrapper = mountButton({ streaming: false, allowStart: false });
        expect(wrapper.find('[data-test="camera-stream"]').exists()).toBe(false);
    });
});
