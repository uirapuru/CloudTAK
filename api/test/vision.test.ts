import test from 'node:test';
import assert from 'node:assert';
import {
    VisionControl,
    normalizeAnalysis,
    normalizeFaces,
    normalizePlates,
    normalizeNotice,
    normalizeOverlay,
    normalizeSources,
    choiceBody,
    safeNumber,
    normalizeTemplates,
    normalizeObjects,
    normalizeCounts,
    normalizeMotions,
    normalizeWatchEntry,
    normalizeAlerts,
    readRawBody,
    MAX_PHOTO_BYTES,
} from '../stateless/lib/control/vision.js';
import { Readable } from 'node:stream';
import type { OtsTransport } from '../stateless/lib/control/recordings.js';

const AUTH = { cert: 'CERT-admin', key: 'KEY-admin' };

type Seen = { url: string; method: string; body?: string | Uint8Array; headers: Record<string, string> };

function fake(routes: (s: Seen) => Response): { control: VisionControl; seen: Seen[] } {
    const seen: Seen[] = [];
    const control = new VisionControl(() => 'https://public-ots:8443/');
    const transport: OtsTransport = async (url, init) => {
        const s = { url, method: init.method, body: init.body, headers: init.headers };
        seen.push(s);
        return routes(s);
    };
    control.transport = transport;
    return { control, seen };
}

function json(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

const ANALYSIS = {
    id: 12, source: 'recording', label: 'patrol-3', account: 'ola', created_by: 'administrator',
    created_at: '2026-11-26 14:10:00', started_at: null, finished_at: null, state: 'queued',
    percent: null, elapsed_s: null, persons: 0, error: null,
    template: 'identify', template_label: 'Rozpoznawanie osób', params: {},
};

test('normalizeAnalysis keeps the contract and refuses rows without id or source', () => {
    assert.deepEqual(normalizeAnalysis(ANALYSIS), ANALYSIS);
    assert.equal(normalizeAnalysis({ ...ANALYSIS, id: 'x' }), null);
    assert.equal(normalizeAnalysis({ ...ANALYSIS, source: 'file' }), null);
    assert.equal(normalizeAnalysis({ ...ANALYSIS, state: 'weird' })?.state, 'error');
    assert.equal(normalizeAnalysis({ ...ANALYSIS, persons: undefined })?.persons, 0);
});

test('normalizeFaces moves thumbnails to the CloudTAK proxy and drops foreign addresses', () => {
    const faces = normalizeFaces({ items: [
        { id: 3, label: 'Osoba 3', count: 5, thumb_url: '/api/taklab/vision/analyses/12/persons/3/thumb.jpg',
            moments: [{ moment: '00:41', at: '2026-11-26 14:10:41', sighting_id: 99 }, { moment: 'x' }] },
        { id: 4, label: 'Osoba 4', count: 1, thumb_url: 'https://evil.example/x.jpg', moments: [] },
        { label: 'bez id' },
    ] });
    assert.equal(faces.length, 2);
    assert.equal(faces[0].thumb_url, '/api/vision/analyses/12/persons/3/thumb.jpg');
    assert.deepEqual(faces[0].moments, [{ moment: '00:41', at: '2026-11-26 14:10:41', sighting_id: 99 }]);
    assert.equal(faces[1].thumb_url, '');
});

test('normalizeSources skips entries without path or id', () => {
    const s = normalizeSources({
        live: [{ path: 'live/jan', account: 'jan', ready_time: '2026-11-26T15:02:00Z', auto: true, analysis: null }, { account: 'x' }],
        recordings: [{ id: 'abc', name: 'patrol-3', account: 'ola', started_at: '2026-11-26T13:10:00Z', duration_s: 760 }, {}],
    });
    assert.deepEqual(s.live, [{ path: 'live/jan', account: 'jan', ready_time: '2026-11-26T15:02:00Z', analysis: null }]);
    assert.equal(s.recordings.length, 1);
    assert.equal(s.recordings[0].duration_s, 760);
});

test('choiceBody accepts one live path or one recording id', () => {
    assert.deepEqual(choiceBody({ source: 'live', path: ' live/jan ' }), { source: 'live', path: 'live/jan' });
    assert.deepEqual(choiceBody({ source: 'recording', recording_id: 'a-1_B' }), { source: 'recording', recording_id: 'a-1_B' });
    for (const bad of [{}, { source: 'live', path: '' }, { source: 'recording', recording_id: '../x' }, { source: 'file' }]) {
        assert.throws(() => choiceBody(bad), (err: { status: number }) => err.status === 400);
    }
});

test('safeNumber refuses anything but digits', () => {
    assert.equal(safeNumber(12), '12');
    for (const bad of ['1/stop', '-1', '', '1'.repeat(10), 'a']) {
        assert.throws(() => safeNumber(bad), (err: { status: number }) => err.status === 400, bad);
    }
});

test('status: enabled only when OTS says so; refusals and errors read as disabled', async () => {
    assert.deepEqual(await fake(() => json({ enabled: true })).control.status(AUTH), { enabled: true, lab: false, ocr: false });
    assert.deepEqual(await fake(() => json({ enabled: true, lab: true, ocr: true })).control.status(AUTH), { enabled: true, lab: true, ocr: true });
    assert.deepEqual(await fake(() => json({ enabled: false })).control.status(AUTH), { enabled: false, lab: false, ocr: false });
    assert.deepEqual(await fake(() => json({ error: 'x' }, 403)).control.status(AUTH), { enabled: false, lab: false, ocr: false });
    assert.deepEqual(await fake(() => json({}, 404)).control.status(AUTH), { enabled: false, lab: false, ocr: false });
    const broken = fake(() => { throw new Error('ECONNREFUSED'); });
    assert.deepEqual(await broken.control.status(AUTH), { enabled: false, lab: false, ocr: false });
});

test('start sends only the choice to OTS and returns the analysis', async () => {
    const { control, seen } = fake(() => json(ANALYSIS, 201));
    const a = await control.start(AUTH, { source: 'recording', recording_id: 'abc' });
    assert.equal(a.id, 12);
    assert.equal(seen[0].url, 'https://public-ots:8443/api/taklab/vision/analyses');
    assert.equal(seen[0].method, 'POST');
    assert.deepEqual(JSON.parse(String(seen[0].body || '{}')), { source: 'recording', recording_id: 'abc' });
});

test('errors: refusal is a fixed message, queue and stream messages from OTS pass through', async () => {
    await assert.rejects(fake(() => json({ error: 'Analiza wideo jest dostępna tylko dla administratora.' }, 403)).control.list(AUTH),
        (err: { status: number; safe: string }) => err.status === 403 && /administratora/.test(err.safe));
    await assert.rejects(fake(() => json({ error: 'Za dużo analiz naraz.' }, 429)).control.start(AUTH, { source: 'live', path: 'a' }),
        (err: { status: number; safe: string }) => err.status === 429 && err.safe === 'Za dużo analiz naraz.');
    await assert.rejects(fake(() => json({ error: 'Usługa analizy wideo nie odpowiada.' }, 503)).control.sources(AUTH),
        (err: { status: number }) => err.status === 503);
    await assert.rejects(fake(() => new Response('boom', { status: 500 })).control.get(AUTH, 1),
        (err: { status: number }) => err.status === 502);
});

test('stop and faces call the analysis paths', async () => {
    const { control, seen } = fake((s) => s.url.endsWith('/faces') ? json({ items: [] }) : json({ ...ANALYSIS, state: 'stopped' }));
    assert.equal((await control.stop(AUTH, 12)).state, 'stopped');
    assert.deepEqual(await control.faces(AUTH, '12'), []);
    assert.deepEqual(seen.map((s) => `${s.method} ${s.url}`), [
        'POST https://public-ots:8443/api/taklab/vision/analyses/12/stop',
        'GET https://public-ots:8443/api/taklab/vision/analyses/12/faces',
    ]);
});

test('no OTS address: analysis is reported as not enabled', async () => {
    const control = new VisionControl(() => null);
    assert.deepEqual(await control.status(AUTH), { enabled: false, lab: false, ocr: false });
    await assert.rejects(control.list(AUTH), (err: { status: number }) => err.status === 404);
});

test('notice: only a known level with short text passes', () => {
    assert.deepEqual(normalizeNotice({ level: 'warning', text: 'Maszyna nie działa.' }), { level: 'warning', text: 'Maszyna nie działa.' });
    assert.deepEqual(normalizeNotice({ level: 'info', text: 'Uruchamia się.', extra: 1 }), { level: 'info', text: 'Uruchamia się.' });
    assert.equal(normalizeNotice(null), null);
    assert.equal(normalizeNotice({ level: 'error', text: 'x' }), null);
    assert.equal(normalizeNotice({ level: 'warning', text: ' ' }), null);
    assert.equal(normalizeNotice({ level: 'warning', text: 'x'.repeat(501) }), null);
});

test('list and get carry the GPU notice from OTS', async () => {
    const notice = { level: 'warning', text: 'Maszyna z kartą graficzną nie działa.' };
    const { control } = fake((s) => s.url.endsWith('/analyses')
        ? json({ analyses: [ANALYSIS, { id: 'bad' }], notice })
        : json({ ...ANALYSIS, notice }));
    assert.deepEqual(await control.list(AUTH), { analyses: [ANALYSIS], notice });
    assert.deepEqual(await control.get(AUTH, 12), { ...ANALYSIS, notice });
    const old = fake(() => json({ analyses: [ANALYSIS] }));
    assert.deepEqual(await old.control.list(AUTH), { analyses: [ANALYSIS], notice: null });
});

test('overlay: boxes checked, unknown states pending, previous only for recognised', () => {
    const o = normalizeOverlay({
        running: true, state: 'running', at: 12.5, faces: [
            { box: [0.1, 0.2, 0.3, 0.9], state: 'recognized', label: '#3', person_id: 3, confidence: 87.4,
                previous: { sighting_id: 7, at: '2026-11-27 09:10:00', where: 'las', analysis_id: 2 } },
            { box: [0.4, 0.2, 0.6, 0.9], state: 'new', label: '#4', person_id: 4, confidence: 99, previous: { sighting_id: 1 } },
            { box: [0.7, 0.2, 0.8, 0.9], state: 'weird', label: 'x', person_id: 5 },
            { box: [0.5, 0.2, 0.3, 0.9], state: 'new' },
            { box: [0.1, 0.2, 1.3, 0.9], state: 'new' },
            { box: 'x', state: 'new' },
        ],
    });
    assert.equal(o.running, true);
    assert.equal(o.faces.length, 3);
    assert.deepEqual(o.faces[0], { box: [0.1, 0.2, 0.3, 0.9], state: 'recognized', label: '#3', person_id: 3, confidence: 87,
        previous: { sighting_id: 7, at: '2026-11-27 09:10:00', where: 'las', analysis_id: 2 } });
    assert.deepEqual(o.faces[1], { box: [0.4, 0.2, 0.6, 0.9], state: 'new', label: '#4', person_id: 4, confidence: null, previous: null });
    assert.deepEqual(o.faces[2], { box: [0.7, 0.2, 0.8, 0.9], state: 'pending', label: null, person_id: null, confidence: null, previous: null });
    assert.deepEqual(normalizeOverlay(null), { running: false, state: 'error', at: null, faces: [] });
});

test('overlay and sighting image call OTS paths with clamped delay', async () => {
    const { control, seen } = fake((s) => s.url.includes('/overlay')
        ? json({ running: false, state: 'stopped', at: null, faces: [] })
        : new Response('jpg', { status: 200, headers: { 'content-type': 'image/jpeg' } }));
    assert.equal((await control.overlay(AUTH, 5, 42)).state, 'stopped');
    await control.overlay(AUTH, 5, Number.NaN);
    assert.deepEqual(seen.map((s) => s.url), [
        'https://public-ots:8443/api/taklab/vision/analyses/5/overlay?delay=10.00',
        'https://public-ots:8443/api/taklab/vision/analyses/5/overlay?delay=0.00',
    ]);
    await assert.rejects(control.sightingImage(AUTH, 'x', 'frame', {} as never), (err: { status: number }) => err.status === 400);
    await assert.rejects(control.sightingImage(AUTH, 1, 'body' as never, {} as never), (err: { status: number }) => err.status === 400);
});

const WATCH = {
    id: 4, kind: 'person', label: 'Osoba 3', person_id: 3, plate: null, word: null, enabled: true,
    created_by: 'administrator', created_at: '2026-11-29 10:00:00',
    photo: { state: 'done', error: null }, thumb_url: '/api/taklab/vision/watchlist/4/thumb.jpg',
};
const WATCH_OUT = { ...WATCH, thumb_url: '/api/vision/watchlist/4/thumb.jpg' };

test('analysis carries template, label and params; old OTS rows get defaults', () => {
    const a = normalizeAnalysis({ ...ANALYSIS, template: 'count', template_label: 'Liczenie', params: { line: [[0, 0], [1, 1]] } });
    assert.equal(a?.template, 'count');
    assert.equal(a?.template_label, 'Liczenie');
    assert.deepEqual(a?.params, { line: [[0, 0], [1, 1]] });
    const old = normalizeAnalysis({ ...ANALYSIS, template: undefined, template_label: undefined, params: 'x' });
    assert.equal(old?.template, 'identify');
    assert.equal(old?.template_label, '');
    assert.deepEqual(old?.params, {});
});

test('choiceBody passes template and params only when sent and valid', () => {
    assert.deepEqual(choiceBody({ source: 'live', path: 'a', template: 'count', params: { in: true } }),
        { source: 'live', path: 'a', template: 'count', params: { in: true } });
    assert.deepEqual(choiceBody({ source: 'live', path: 'a', template: 'objects' }), { source: 'live', path: 'a', template: 'objects' });
    for (const bad of [{ template: 5 }, { template: '' }, { template: 'x'.repeat(65) }, { params: [] }, { params: 'x' }]) {
        assert.throws(() => choiceBody({ source: 'live', path: 'a', ...bad }), (err: { status: number }) => err.status === 400);
    }
});

test('templates: catalogue forwarded, broken rows dropped', async () => {
    const raw = { templates: [
        { key: 'count', label: 'Liczenie', hint: 'Ile osób przeszło.', label_en: 'Count', hint_en: 'x',
            params: { line: { type: 'line', required: true }, report: { type: 'bool', default: false } } },
        { label: 'bez klucza' },
    ] };
    const { control, seen } = fake(() => json(raw));
    const out = await control.templates(AUTH);
    assert.equal(out.templates.length, 1);
    assert.deepEqual(out.templates[0], { key: 'count', label: 'Liczenie', hint: 'Ile osób przeszło.',
        params: raw.templates[0].params });
    assert.equal(seen[0].url, 'https://public-ots:8443/api/taklab/vision/templates');
    assert.deepEqual(normalizeTemplates(null), []);
});

test('objects and motions: image addresses move to the CloudTAK proxy, foreign ones are dropped', async () => {
    const objects = normalizeObjects({ items: [
        { id: 7, word: 'plecak', confidence: 0.81, at: 1764400000.5,
            crop_url: '/api/taklab/vision/objects/7/crop.jpg', frame_url: '/api/taklab/vision/objects/7/frame.jpg' },
        { id: 8, word: 'x', confidence: 2, at: 1, crop_url: 'https://evil.example/c.jpg', frame_url: '/api/taklab/vision/objects/9/frame.jpg' },
        { word: 'bez id' },
    ] });
    assert.equal(objects.length, 2);
    assert.deepEqual(objects[0], { id: 7, word: 'plecak', confidence: 0.81, at: 1764400000.5,
        crop_url: '/api/vision/objects/7/crop.jpg', frame_url: '/api/vision/objects/7/frame.jpg' });
    assert.equal(objects[1].crop_url, '');
    assert.equal(objects[1].confidence, null);
    assert.equal(objects[1].frame_url, '', 'address of another object than the row id is not trusted');
    const motions = normalizeMotions({ items: [
        { id: 2, at: 5, box: [0.1, 0.2, 0.3, 0.4], frame_url: '/api/taklab/vision/motions/2/frame.jpg' },
        { id: 3, at: 6, box: [0.1, 0.2, 3, 0.4], frame_url: '/api/taklab/vision/motions/3/frame.jpg' },
    ] });
    assert.deepEqual(motions, [
        { id: 2, at: 5, box: [0.1, 0.2, 0.3, 0.4], frame_url: '/api/vision/motions/2/frame.jpg' },
        { id: 3, at: 6, box: null, frame_url: '/api/vision/motions/3/frame.jpg' },
    ]);
    const { control, seen } = fake(() => json({ items: [] }));
    assert.deepEqual(await control.objects(AUTH, 12), []);
    assert.deepEqual(await control.motions(AUTH, '12'), []);
    assert.deepEqual(seen.map((s) => s.url), [
        'https://public-ots:8443/api/taklab/vision/analyses/12/objects',
        'https://public-ots:8443/api/taklab/vision/analyses/12/motions',
    ]);
});

test('counts: totals and series keep person and vehicle, whole numbers only', async () => {
    const out = normalizeCounts({
        total: { person: { in: 3, out: 1 }, vehicle: { in: 0, out: 'x' } },
        series: [{ at: 10, person: { in: 1, out: 0 }, vehicle: { in: 0, out: 0 } }, { person: {} }],
        extra: 1,
    });
    assert.deepEqual(out.total, { person: { in: 3, out: 1 }, vehicle: { in: 0, out: 0 } });
    assert.deepEqual(out.series, [{ at: 10, person: { in: 1, out: 0 }, vehicle: { in: 0, out: 0 } }]);
    assert.deepEqual(normalizeCounts(null), { total: { person: { in: 0, out: 0 }, vehicle: { in: 0, out: 0 } }, series: [] });
    const { control, seen } = fake(() => json({ total: {}, series: [] }));
    await control.counts(AUTH, 12);
    assert.equal(seen[0].url, 'https://public-ots:8443/api/taklab/vision/analyses/12/counts');
});

test('result images are streamed from OTS with safe ids', async () => {
    const { control, seen } = fake(() => new Response('jpg', { status: 200, headers: { 'content-type': 'image/jpeg' } }));
    const chunks: Buffer[] = [];
    const res = {
        status() { return this; }, setHeader() { return this; }, end() { return this; },
        write(c: Buffer) { chunks.push(c); return true; },
        on() { return this; }, once() { return this; }, emit() { return true; }, removeListener() { return this; },
    };
    // Stream plumbing is covered by thumb in production; here only the OTS paths and id checks.
    await Promise.race([
        control.objectImage(AUTH, 7, 'crop', res as never),
        control.motionFrame(AUTH, 3, res as never),
        control.watchThumb(AUTH, 4, res as never),
        new Promise((resolve) => setTimeout(resolve, 50)),
    ]).catch(() => undefined);
    assert.deepEqual(seen.map((s) => s.url), [
        'https://public-ots:8443/api/taklab/vision/objects/7/crop.jpg',
        'https://public-ots:8443/api/taklab/vision/motions/3/frame.jpg',
        'https://public-ots:8443/api/taklab/vision/watchlist/4/thumb.jpg',
    ]);
    await assert.rejects(control.objectImage(AUTH, '1/x', 'crop', res as never), (err: { status: number }) => err.status === 400);
    await assert.rejects(control.objectImage(AUTH, 1, 'body' as never, res as never), (err: { status: number }) => err.status === 400);
    await assert.rejects(control.motionFrame(AUTH, 'x', res as never), (err: { status: number }) => err.status === 400);
    await assert.rejects(control.watchThumb(AUTH, '../1', res as never), (err: { status: number }) => err.status === 400);
});

test('watchlist entry: thumbnail moves to the CloudTAK proxy, unknown kind refused', () => {
    assert.deepEqual(normalizeWatchEntry(WATCH), WATCH_OUT);
    assert.equal(normalizeWatchEntry({ ...WATCH, thumb_url: null })?.thumb_url, null);
    assert.equal(normalizeWatchEntry({ ...WATCH, thumb_url: 'https://evil.example/x' })?.thumb_url, null);
    assert.equal(normalizeWatchEntry({ ...WATCH, thumb_url: '/api/taklab/vision/watchlist/9/thumb.jpg' })?.thumb_url, null);
    assert.equal(normalizeWatchEntry({ ...WATCH, kind: 'dog' }), null);
    assert.equal(normalizeWatchEntry({ ...WATCH, id: 'x' }), null);
    assert.deepEqual(normalizeWatchEntry({ ...WATCH, photo: { state: 'weird', error: 'zła' } })?.photo, { state: 'error', error: 'zła' });
    assert.equal(normalizeWatchEntry({ ...WATCH, photo: null })?.photo, null);
});

test('watchlist: list, add, patch and delete call the OTS paths', async () => {
    const { control, seen } = fake((s) => {
        if (s.method === 'DELETE') return new Response(null, { status: 204 });
        if (s.method === 'GET') return json({ items: [WATCH, { id: 'bad' }] });
        return json(WATCH, s.method === 'POST' ? 201 : 200);
    });
    assert.deepEqual(await control.watchlist(AUTH), [WATCH_OUT]);
    const added = await control.addWatch(AUTH, { kind: 'plate', plate: 'WX1234A', label: 'Furgon', created_by: 'ktos' });
    assert.deepEqual(added, WATCH_OUT);
    assert.deepEqual(await control.patchWatch(AUTH, 4, { enabled: false }), WATCH_OUT);
    await control.deleteWatch(AUTH, '4');
    assert.deepEqual(seen.map((s) => `${s.method} ${s.url}`), [
        'GET https://public-ots:8443/api/taklab/vision/watchlist',
        'POST https://public-ots:8443/api/taklab/vision/watchlist',
        'PATCH https://public-ots:8443/api/taklab/vision/watchlist/4',
        'DELETE https://public-ots:8443/api/taklab/vision/watchlist/4',
    ]);
    assert.deepEqual(JSON.parse(String(seen[1].body)), { kind: 'plate', plate: 'WX1234A', label: 'Furgon' },
        'created_by is set by OTS, never sent by CloudTAK');
    assert.deepEqual(JSON.parse(String(seen[2].body)), { enabled: false });
    await assert.rejects(control.patchWatch(AUTH, '4/x', {}), (err: { status: number }) => err.status === 400);
    await assert.rejects(control.deleteWatch(AUTH, 'x'), (err: { status: number }) => err.status === 400);
});

test('watchlist errors: 404, 422 and 409 come through with the OTS message', async () => {
    await assert.rejects(fake(() => json({ error: 'Nie ma takiej osoby.' }, 404)).control.addWatch(AUTH, { kind: 'person', person_id: 1 }),
        (err: { status: number; safe: string }) => err.status === 404 && err.safe === 'Nie ma takiej osoby.');
    await assert.rejects(fake(() => json({ error: 'Zła tablica.' }, 422)).control.addWatch(AUTH, { kind: 'plate', plate: '!' }),
        (err: { status: number; safe: string }) => err.status === 400 && err.safe === 'Zła tablica.');
});

test('photo: raw bytes, content type and label go to OTS, created_by does not', async () => {
    const { control, seen } = fake(() => json(WATCH, 201));
    const bytes = Buffer.from([0xff, 0xd8, 0xff, 0x00, 0x80]);
    const entry = await control.addWatchPhoto(AUTH, bytes, 'image/jpeg', 'Jan%20Kowalski%20%C5%81%C3%B3d%C5%BA');
    assert.deepEqual(entry, WATCH_OUT);
    assert.equal(seen[0].method, 'POST');
    assert.equal(seen[0].url, 'https://public-ots:8443/api/taklab/vision/watchlist/photo');
    assert.deepEqual(Buffer.from(seen[0].body as Uint8Array), bytes);
    assert.equal(seen[0].headers['Content-Type'], 'image/jpeg');
    assert.equal(seen[0].headers['X-Label'], 'Jan%20Kowalski%20%C5%81%C3%B3d%C5%BA');
    assert.equal(Object.keys(seen[0].headers).some((k) => /created/i.test(k)), false);
    await assert.rejects(control.addWatchPhoto(AUTH, bytes, 'image/jpeg', 'zły nagłówek ł'), (err: { status: number }) => err.status === 400);
    await assert.rejects(control.addWatchPhoto(AUTH, Buffer.alloc(0), 'image/jpeg', 'x'), (err: { status: number }) => err.status === 400);
    await assert.rejects(control.addWatchPhoto(AUTH, bytes, '', 'x'), (err: { status: number }) => err.status === 415);
    await assert.rejects(fake(() => json({ error: 'Nieobsługiwany format zdjęcia.' }, 415)).control.addWatchPhoto(AUTH, bytes, 'image/gif', 'x'),
        (err: { status: number; safe: string }) => err.status === 415 && /format/.test(err.safe));
});

test('readRawBody: up to 5 MB passes, larger is refused with 413 before and during reading', async () => {
    const small = Buffer.alloc(1000, 1);
    assert.deepEqual(await readRawBody(Object.assign(Readable.from([small]), { headers: { 'content-length': '1000' } }) as never), small);
    const exact = Buffer.alloc(MAX_PHOTO_BYTES, 2);
    assert.equal((await readRawBody(Object.assign(Readable.from([exact]), { headers: {} }) as never)).length, MAX_PHOTO_BYTES);
    const big = Buffer.alloc(MAX_PHOTO_BYTES + 1, 3);
    await assert.rejects(readRawBody(Object.assign(Readable.from([big]), { headers: { 'content-length': String(big.length) } }) as never),
        (err: { status: number }) => err.status === 413);
    await assert.rejects(readRawBody(Object.assign(Readable.from([big.subarray(0, 4_000_000), big.subarray(4_000_000)]), { headers: {} }) as never),
        (err: { status: number }) => err.status === 413, 'a missing or lying Content-Length does not help');
});

test('alerts: after goes to OTS as a number, items are normalised', async () => {
    const raw = { alerts: [
        { id: 5, kind: 'watch_alert', label: 'Osoba 3', analysis_id: 12, stream: 'live/jan', at: 1764400000, sighting_id: 99 },
        { id: 6, kind: 'count_alert', label: null, analysis_id: null, stream: 'x', at: 1, sighting_id: null },
        { id: 'bad' },
    ], last_id: 6 };
    const { control, seen } = fake(() => json(raw));
    const out = await control.alerts(AUTH, '4');
    assert.equal(out.last_id, 6);
    assert.equal(out.alerts.length, 2);
    assert.deepEqual(out.alerts[1], {
        id: 6, kind: 'count_alert', label: null, analysis_id: null, stream: 'x', at: '1970-01-01T00:00:01.000Z',
        sighting_id: null, from_recording: false,
    });
    await control.alerts(AUTH);
    assert.deepEqual(seen.map((s) => s.url), [
        'https://public-ots:8443/api/taklab/vision/alerts?after=4',
        'https://public-ots:8443/api/taklab/vision/alerts',
    ]);
    await assert.rejects(control.alerts(AUTH, '4&x=1'), (err: { status: number }) => err.status === 400);
    assert.deepEqual(normalizeAlerts({}), { alerts: [], last_id: 0 });
});

test('normalizeAlerts keeps the ISO time the service sends and the recording mark', () => {
    // kształt z GET /v1/env/alerts usługi (przez OTS bez zmian)
    const out = normalizeAlerts({ alerts: [
        { id: 2, kind: 'motion_alert', label: 'Ruch w kadrze', analysis_id: 1, stream: 'obcy',
            at: '2026-11-26T13:32:05Z', sighting_id: null, from_recording: true },
        { id: 3, kind: 'motion_alert', label: null, analysis_id: 1, stream: 'obcy', at: 'jutro', sighting_id: null },
    ], last_id: 3 });
    assert.equal(out.alerts[0].at, '2026-11-26T13:32:05Z');
    assert.equal(out.alerts[0].from_recording, true);
    assert.equal(out.alerts[1].at, null);
    assert.equal(out.alerts[1].from_recording, false);
});

test('normalizePlates moves the crop to the sightings route of CloudTAK and drops foreign addresses', () => {
    const plates = normalizePlates({ items: [
        { id: 7, plate: 'WA12345', name: 'Skoda Jana', count: 2, first_at: '2026-11-29 10:00:05', last_at: '2026-11-29 10:03:00',
            thumb_url: '/api/taklab/vision/sightings/99/face.jpg',
            moments: [{ moment: '00:41', at: '2026-11-29 10:00:46', sighting_id: 99 }, { moment: 'x', at: 'y', sighting_id: 'bad' }] },
        { id: 8, plate: 'GD777', name: null, count: 1, first_at: 'a', last_at: 'b', thumb_url: 'http://evil/x.jpg', moments: [] },
        { id: 'bad' },
        { id: 9, plate: 'KR1', name: null, count: 1, first_at: 'a', last_at: 'b', thumb_url: '/api/taklab/vision/sightings/99/frame.jpg', moments: [] },
    ] });
    assert.equal(plates.length, 3);
    assert.deepEqual(plates[0], {
        id: 7, plate: 'WA12345', name: 'Skoda Jana', count: 2,
        first_at: '2026-11-29 10:00:05', last_at: '2026-11-29 10:03:00',
        thumb_url: '/api/vision/sightings/99/face.jpg',
        moments: [{ moment: '00:41', at: '2026-11-29 10:00:46', sighting_id: 99 }],
    });
    assert.equal(plates[1].name, null);
    assert.equal(plates[1].thumb_url, '');
    assert.equal(plates[2].thumb_url, '');
    assert.deepEqual(normalizePlates(null), []);
});

test('plates calls the analysis path', async () => {
    const { control, seen } = fake(() => json({ items: [] }));
    assert.deepEqual(await control.plates(AUTH, '12'), []);
    assert.deepEqual(seen.map((s) => s.url), ['https://public-ots:8443/api/taklab/vision/analyses/12/plates']);
});

test('alerts: analysis goes to OTS as a number next to after', async () => {
    const { control, seen } = fake(() => json({ alerts: [], last_id: 3 }));
    await control.alerts(AUTH, undefined, '12');
    await control.alerts(AUTH, '4', '12');
    assert.deepEqual(seen.map((s) => s.url), [
        'https://public-ots:8443/api/taklab/vision/alerts?analysis=12',
        'https://public-ots:8443/api/taklab/vision/alerts?after=4&analysis=12',
    ]);
    await assert.rejects(control.alerts(AUTH, '4', '12&x=1'), (err: { status: number }) => err.status === 400);
    await assert.rejects(control.alerts(AUTH, undefined, 'abc'), (err: { status: number }) => err.status === 400);
});
