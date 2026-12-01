import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryHistory, createRouter } from 'vue-router';

const std = vi.fn();
vi.mock('../../std.ts', () => ({
    std: (...args: unknown[]) => std(...args),
    stdurl: (u: string) => new URL(u, 'http://localhost:8080'),
    getRuntimeToken: async () => 'tok',
}));

import LabSnapshot from './LabSnapshot.vue';
import i18n from '../../i18n.ts';
import { resetLabEnabled } from '../../base/vision-lab.ts';

const SIGHTINGS = [1, 2, 3, 4, 5].map((i) => ({ id: i, stream: `cam${i}`, stream_account: null,
    started_at: '2026-11-30T14:02:00Z', ended_at: '2026-11-30T14:03:00Z', stream_offset_s: null, analysis_id: null }));

function snapshot(extra: Record<string, unknown> = {}) {
    return { id: 5, state: 'done', error: null, width: 640, height: 480,
        source: { kind: 'recording', recording_id: 'r1', t_ms: 12000, label: 'Patrol' },
        captured_at: null, created_by: 'admin', created_at: '2026-12-01T10:00:00Z',
        persons: [[0.1, 0.1, 0.3, 0.9]], persons_count: 1,
        faces: [
            { index: 0, box: [0.15, 0.1, 0.25, 0.25], quality: 0.9, weak: false, watched: false,
                match: { person_id: 3, number: 7, name: null, percent: 82, thumb_sighting: 1 }, sightings: SIGHTINGS },
            { index: 1, box: [0.5, 0.1, 0.55, 0.2], quality: 0.4, weak: true, watched: false, match: null, sightings: [] },
        ],
        plates: [{ index: 0, box: [0.6, 0.6, 0.7, 0.65], text: 'WX1234A', confidence: 0.91, vehicle: null, sightings: [], watched: false }],
        ocr: { state: null, text: null, error: null, job: null }, notice: null, ...extra };
}

function respond(view: Record<string, unknown>, ocr = true) {
    std.mockImplementation(async (url: string, init?: { method?: string; body?: unknown }) => {
        if (url === '/api/vision/status') return { enabled: true, lab: true, ocr };
        if (url === '/api/vision/lab/snapshots/5' && !init?.method) return view;
        if (url === '/api/vision/lab/snapshots/5/ocr') return { ...view, ocr: { state: 'pending', text: null, error: null, job: 'j' } };
        if (url === '/api/vision/lab/snapshots/5/watch') return { id: 1 };
        if (url === '/api/vision/lab/snapshots/5' && init?.method === 'DELETE') return { status: 200 };
        throw new Error(`unexpected ${url}`);
    });
}

async function mountView() {
    const router = createRouter({ history: createMemoryHistory(), routes: [
        { path: '/lab/snapshots', component: { template: '<div />' } },
        { path: '/lab/snapshots/:id', component: LabSnapshot },
    ] });
    await router.push('/lab/snapshots/5');
    const w = mount(LabSnapshot, { global: { plugins: [router, i18n] } });
    await flushPromises();
    return { w, router };
}

describe('LabSnapshot', () => {
    beforeEach(() => {
        std.mockReset();
        resetLabEnabled();
        vi.useFakeTimers();
        (i18n.global.locale as unknown as { value: string }).value = 'pl';
    });
    afterEach(() => vi.useRealTimers());

    it('draws boxes in their colours', async () => {
        respond(snapshot());
        const { w } = await mountView();
        expect(w.findAll('.snap-box-person')).toHaveLength(1);
        expect(w.findAll('.snap-box-face')).toHaveLength(2);
        expect(w.findAll('.snap-box-plate')).toHaveLength(1);
        expect(w.get('.snap-box-person').attributes('style')).toContain('left: 10%');
    });

    it('matched face shows the person and five sightings; weak face says so', async () => {
        respond(snapshot());
        const { w } = await mountView();
        const face = w.get('[data-testid="face-0"]');
        expect(face.text()).toContain('Osoba 7');
        expect(face.text()).toContain('82%');
        expect(face.findAll('[data-testid="sighting"]')).toHaveLength(5);
        expect(w.get('[data-testid="face-1"]').text()).toContain('za słaba do porównania');
    });

    it('shows nothing found', async () => {
        respond(snapshot({ persons: [], persons_count: 0, faces: [], plates: [] }));
        const { w } = await mountView();
        expect(w.text()).toContain('Nic nie wykryto');
    });

    it('OCR button is greyed out without OCR, and asks once with it', async () => {
        respond(snapshot(), false);
        let { w } = await mountView();
        expect(w.get('[data-testid="ocr"]').attributes('disabled')).toBeDefined();
        expect(w.text()).toContain('OCR niedostępny');
        resetLabEnabled();
        respond(snapshot());
        ({ w } = await mountView());
        await w.get('[data-testid="ocr"]').trigger('click');
        await flushPromises();
        expect(std.mock.calls.filter((c) => c[0] === '/api/vision/lab/snapshots/5/ocr')).toHaveLength(1);
    });

    it('polls every 3 s only while pending', async () => {
        respond(snapshot({ state: 'pending' }));
        await mountView();
        const gets = () => std.mock.calls.filter((c) => c[0] === '/api/vision/lab/snapshots/5').length;
        expect(gets()).toBe(1);
        await vi.advanceTimersByTimeAsync(3000);
        expect(gets()).toBe(2);
        respond(snapshot());
        await vi.advanceTimersByTimeAsync(3000);
        await vi.advanceTimersByTimeAsync(9000);
        expect(gets()).toBe(3);
    });

    it('adds a face and a corrected plate to the watch list', async () => {
        respond(snapshot());
        const { w } = await mountView();
        await w.get('[data-testid="watch-face-0"]').trigger('click');
        await flushPromises();
        const faceCall = std.mock.calls.find((c) => c[0] === '/api/vision/lab/snapshots/5/watch')!;
        expect(faceCall[1].body.kind).toBe('face');
        expect(faceCall[1].body.label).toMatch(/^Ze zrzutu /);
        std.mockClear();
        await w.get('[data-testid="plate-text-0"]').setValue('WX 1234B');
        await w.get('[data-testid="watch-plate-0"]').trigger('click');
        await flushPromises();
        const plateCall = std.mock.calls.find((c) => c[0] === '/api/vision/lab/snapshots/5/watch')!;
        expect(plateCall[1].body).toMatchObject({ kind: 'plate', index: 0, plate: 'WX 1234B' });
    });
});

describe('LabSnapshot: links and errors', () => {
    beforeEach(() => {
        std.mockReset();
        resetLabEnabled();
        vi.useFakeTimers();
        (i18n.global.locale as unknown as { value: string }).value = 'pl';
    });
    afterEach(() => vi.useRealTimers());

    it('links the person thumbnail, sighting frames, the analysis and the recording', async () => {
        const sightings = SIGHTINGS.map((s, i) => ({ ...s, analysis_id: i === 0 ? 31 : null }));
        respond(snapshot({ faces: [{ ...snapshot().faces[0], sightings }] }));
        const { w } = await mountView();
        const face = w.get('[data-testid="face-0"]');
        expect(face.get('[data-testid="person-thumb"]').attributes('src')).toContain('/api/vision/sightings/1/face.jpg?token=tok');
        const frame = face.get('[data-testid="sighting"] a[data-testid="sighting-frame"]');
        expect(frame.attributes('href')).toContain('/api/vision/sightings/1/frame.jpg?token=tok');
        expect(face.get('[data-testid="sighting-analysis"]').attributes('href')).toBe('/analysis/31');
        const rec = w.get('[data-testid="source-recording"]');
        expect(rec.attributes('href')).toBe('/menu/recordings?open=r1');
        expect(rec.text()).toContain('0:12');
    });

    it('shows the server error when OCR fails and keeps the buttons usable', async () => {
        respond(snapshot());
        const { w } = await mountView();
        std.mockImplementation(async (url: string) => {
            if (url === '/api/vision/lab/snapshots/5/ocr') throw new Error('Masz już 3 zadania w kolejce.');
            throw new Error(`unexpected ${url}`);
        });
        await w.get('[data-testid="ocr"]').trigger('click');
        await flushPromises();
        expect(w.get('[data-testid="snapshot-error"]').text()).toContain('3 zadania');
        expect(w.get('[data-testid="ocr"]').attributes('disabled')).toBeUndefined();
    });

    it('keeps polling after a failed refresh', async () => {
        respond(snapshot({ state: 'pending' }));
        await mountView();
        std.mockImplementation(async (url: string) => {
            if (url === '/api/vision/lab/snapshots/5') throw new Error('Usługa analizy wideo nie odpowiada.');
            throw new Error(`unexpected ${url}`);
        });
        await vi.advanceTimersByTimeAsync(3000);
        respond(snapshot());
        await vi.advanceTimersByTimeAsync(3000);
        // pierwszy odczyt, nieudany w 3 s i kolejny w 6 s
        expect(std.mock.calls.filter((c) => c[0] === '/api/vision/lab/snapshots/5')).toHaveLength(3);
    });
});
