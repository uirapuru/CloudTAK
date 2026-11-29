import { mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it } from 'vitest';

import LabMetrics from './LabMetrics.vue';
import type { LabRun } from '../../base/vision-lab.ts';
import i18n from '../../i18n.ts';

function run(extra: Record<string, unknown> = {}) {
    return { id: 1, source_kind: 'recording', source: {}, engine: 'inference', template: { name: 'rfdetr' }, params: {},
        pair_id: null, side: null, state: 'done', error: null, created_at: null, started_at: null, finished_at: null,
        created_by: 'admin',
        metrics: { frames: 300, engine_ms_p50: 31.5, engine_ms_p95: 52, engine_ms_kind: 'model', gpu_util_avg: 61,
            gpu_util_max: 90, classes: { person: 4, car: 1 }, count_kind: 'tracks', shared_gpu: false, cost_usd: 0.0411 },
        ...extra };
}

function mountMetrics(r: ReturnType<typeof run>) {
    return mount(LabMetrics, { props: { run: r as unknown as LabRun }, global: { plugins: [i18n] } });
}

describe('LabMetrics', () => {
    beforeEach(() => { (i18n.global.locale as unknown as { value: string }).value = 'pl'; });

    it('shows classes, times, GPU and cost', () => {
        const text = mountMetrics(run()).text();
        expect(text).toContain('person');
        expect(text).toContain('4');
        expect(text).toContain('31.5 / 52');
        expect(text).toContain('61% / 90%');
        expect(text).toContain('0.04 USD');
        expect(text).toContain('unikalne ślady');
        expect(text).not.toContain('czas z narzutem');
    });

    it('marks round-trip times and a shared GPU', () => {
        const text = mountMetrics(run({ metrics: { ...run().metrics, engine_ms_kind: 'roundtrip', shared_gpu: true,
            count_kind: 'detections' } })).text();
        expect(text).toContain('czas z narzutem');
        expect(text).toContain('silniki dzieliły kartę');
        expect(text).toContain('suma wykryć');
    });

    it('a failed run shows its state and error instead of an empty table', () => {
        const w = mountMetrics(run({ state: 'failed', error: 'inference: consume odpowiedział 500', metrics: {} }));
        expect(w.text()).toContain('błąd');
        expect(w.text()).toContain('consume odpowiedział 500');
        expect(w.find('table').exists()).toBe(false);
    });
});
