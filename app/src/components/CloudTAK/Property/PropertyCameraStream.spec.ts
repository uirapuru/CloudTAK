import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createI18n } from 'vue-i18n';
import pl from '../../../locales/pl/util.json';

const std = vi.hoisted(() => vi.fn());
vi.mock('../../../std.ts', () => ({ std }));

vi.mock('../../../stores/map.ts', () => ({
    useMapStore: () => ({ worker: { conn: {} } })
}));

import PropertyCameraStream from './PropertyCameraStream.vue';
import type { CameraCapabilities } from '../../../base/camera-control.ts';

class FakeChannel {
    onmessage: ((event: { data: unknown }) => void) | null = null;
    postMessage() {}
    close() {}
}

const CAMERA = 'ANDROID-abc-taklab-video';

function caps(overrides: Partial<CameraCapabilities> = {}): CameraCapabilities {
    return {
        control: false, remote: true, streaming: false,
        pan: false, tilt: false, zoom: false, audio: false, audioOn: false,
        resolution: null, resolutions: [], ...overrides
    };
}

async function mountView(uid: string, metadata: unknown) {
    const i18n = createI18n({ legacy: false, locale: 'pl', messages: { pl: { util: pl } } });
    const wrapper = mount(PropertyCameraStream, {
        props: { uid, metadata },
        global: { plugins: [i18n] }
    });
    await flushPromises();
    return wrapper;
}

describe('PropertyCameraStream', () => {
    beforeEach(() => {
        std.mockReset();
        std.mockResolvedValue({ permissions: ['camera_control'] });
        vi.stubGlobal('BroadcastChannel', FakeChannel);
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('offers start for a camera that is off air', async () => {
        const wrapper = await mountView(CAMERA, { taklab_camera: caps() });
        expect(std).toHaveBeenCalledWith('/api/ots/permissions/access');
        expect(wrapper.text()).toContain(pl.cameraControl.offAir);
        expect(wrapper.find('[data-test="camera-stream"]').text()).toBe(pl.cameraControl.streamStart);
    });

    it('offers stop for a camera that streams', async () => {
        const wrapper = await mountView(CAMERA, { taklab_camera: caps({ streaming: true }) });
        expect(wrapper.text()).not.toContain(pl.cameraControl.offAir);
        expect(wrapper.find('[data-test="camera-stream"]').text()).toBe(pl.cameraControl.streamStop);
    });

    it('administrator sees the button too', async () => {
        std.mockResolvedValue({ permissions: ['administrator'] });
        const wrapper = await mountView(CAMERA, { taklab_camera: caps() });
        expect(wrapper.find('[data-test="camera-stream"]').exists()).toBe(true);
    });

    it('shows nothing without the permission', async () => {
        std.mockResolvedValue({ permissions: ['other'] });
        const wrapper = await mountView(CAMERA, { taklab_camera: caps() });
        expect(wrapper.find('[data-test="property-camera-stream"]').exists()).toBe(false);
    });

    it('shows nothing when permissions cannot be read', async () => {
        std.mockRejectedValue(new Error('403'));
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        const wrapper = await mountView(CAMERA, { taklab_camera: caps() });
        expect(wrapper.find('[data-test="property-camera-stream"]').exists()).toBe(false);
    });

    it('does not ask for permissions without remote or outside a camera marker', async () => {
        const noRemote = await mountView(CAMERA, { taklab_camera: caps({ remote: false }) });
        expect(noRemote.find('[data-test="property-camera-stream"]').exists()).toBe(false);

        const otherUid = await mountView('ANDROID-abc', { taklab_camera: caps() });
        expect(otherUid.find('[data-test="property-camera-stream"]').exists()).toBe(false);

        const noCaps = await mountView(CAMERA, { other: 1 });
        expect(noCaps.find('[data-test="property-camera-stream"]').exists()).toBe(false);

        expect(std).not.toHaveBeenCalled();
    });
});
