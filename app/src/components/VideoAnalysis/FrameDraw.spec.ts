import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import FrameDraw from './FrameDraw.vue';

function surfaceOf(wrapper: ReturnType<typeof mount>) {
    const surface = wrapper.find('[data-testid="frame-draw-surface"]');
    (surface.element as HTMLElement).getBoundingClientRect = () => ({
        left: 10, top: 20, width: 200, height: 100, right: 210, bottom: 120, x: 10, y: 20, toJSON: () => ({}),
    });
    return surface;
}

describe('FrameDraw', () => {
    it('line mode emits the two points as fractions of the frame', async () => {
        const wrapper = mount(FrameDraw, { props: { mode: 'line', modelValue: [], image: null } });
        const surface = surfaceOf(wrapper);

        await surface.trigger('click', { clientX: 10, clientY: 70 });
        expect(wrapper.emitted('update:modelValue')).toBeUndefined();
        await surface.trigger('click', { clientX: 110, clientY: 120 });

        expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([[[0, 0.5], [0.5, 1]]]);
    });

    it('zone mode closes the polygon on a click near the first point', async () => {
        const wrapper = mount(FrameDraw, { props: { mode: 'zone', modelValue: [], image: null } });
        const surface = surfaceOf(wrapper);

        await surface.trigger('click', { clientX: 10, clientY: 20 });
        await surface.trigger('click', { clientX: 210, clientY: 20 });
        await surface.trigger('click', { clientX: 210, clientY: 120 });
        expect(wrapper.emitted('update:modelValue')).toBeUndefined();
        await surface.trigger('click', { clientX: 11, clientY: 21 });

        expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([[[0, 0], [1, 0], [1, 1]]]);
    });

    it('clear empties the drawing', async () => {
        const wrapper = mount(FrameDraw, { props: { mode: 'line', modelValue: [[0, 0], [1, 1]], image: null } });

        await wrapper.find('[data-testid="frame-draw-clear"]').trigger('click');

        expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([[]]);
    });
});
