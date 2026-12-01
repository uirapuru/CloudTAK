import test from 'node:test';
import assert from 'node:assert';
import { VisionLabControl, labRunBody, labTemplateBody } from '../stateless/lib/control/vision-lab.js';
import { VisionControl } from '../stateless/lib/control/vision.js';
import type { OtsTransport } from '../stateless/lib/control/recordings.js';

const AUTH = { cert: 'CERT-admin', key: 'KEY-admin' };

type Seen = { url: string; method: string; body?: string | Uint8Array };

function fake(routes: (s: Seen) => Response): { control: VisionLabControl; seen: Seen[] } {
    const seen: Seen[] = [];
    const control = new VisionLabControl(() => 'https://public-ots:8443/');
    const transport: OtsTransport = async (url, init) => {
        const s = { url, method: init.method, body: init.body };
        seen.push(s);
        return routes(s);
    };
    control.transport = transport;
    return { control, seen };
}

function json(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

const RUN = {
    id: 4, source_kind: 'recording', source: { recording_id: 'r1', duration_s: 60, label: 'patrol' },
    engine: 'inference', template: { template_id: 2, name: 'rfdetr' }, params: { confidence: 0.5 },
    pair_id: 3, side: 'B', state: 'done', error: null, created_at: '2026-11-29T10:00:00Z',
    started_at: '2026-11-29T10:00:05Z', finished_at: '2026-11-29T10:02:00Z',
    metrics: { frames: 300, classes: { person: 4 }, cost_usd: 0.02 }, created_by: 'administrator',
};

test('labRunBody keeps source, sides and live duration; refuses bad shapes', () => {
    const a = { engine: 'worker', template: 'identify', params: {} };
    const b = { engine: 'inference', template_id: 2, params: { classes: ['plecak'] } };
    assert.deepEqual(labRunBody({ source: { kind: 'recording', recording_id: 'r1' }, a, b }),
        { source: { kind: 'recording', recording_id: 'r1' }, a, b: b });
    assert.deepEqual(labRunBody({ source: { kind: 'live', path: 'alice' }, a, duration_s: 900 }),
        { source: { kind: 'live', path: 'alice' }, a, b: null, duration_s: 900 });
    assert.throws(() => labRunBody({ source: { kind: 'live' }, a }));
    assert.throws(() => labRunBody({ source: { kind: 'recording', recording_id: 'r1' } }));
    assert.throws(() => labRunBody({ source: { kind: 'x' }, a }));
    assert.throws(() => labRunBody({ source: { kind: 'live', path: 'p' }, a: { engine: 'savant' } }));
});

test('labTemplateBody passes definition as an object', () => {
    const body = { name: 'moj', description: 'x', definition: { steps: [] }, params_schema: {} };
    assert.deepEqual(labTemplateBody(body), body);
    assert.throws(() => labTemplateBody({ name: 'x', definition: 'nie-obiekt' }));
});

test('startRun posts the body to OTS and returns runs', async () => {
    const { control, seen } = fake(() => json({ runs: [RUN] }, 201));
    const body = labRunBody({ source: { kind: 'recording', recording_id: 'r1' },
        a: { engine: 'worker', template: 'identify', params: {} }, b: null });
    const out = await control.startLabRun(AUTH, body);
    assert.equal(seen[0].url, 'https://public-ots:8443/api/taklab/vision/lab/runs');
    assert.equal(seen[0].method, 'POST');
    assert.deepEqual(JSON.parse(String(seen[0].body)), body);
    assert.deepEqual(out.runs[0], RUN);
});

test('run, stop, frames, live and compare call the lab paths', async () => {
    const { control, seen } = fake((s) => {
        if (s.url.includes('/frames')) return json({ frames: [{ t_ms: 0, boxes: [], engine_ms: 3 }] });
        if (s.url.includes('/live')) return json({ running: true, state: 'running', frame: null });
        if (s.url.includes('/compare')) return json({ a: {}, b: {}, classes: {} });
        return json(RUN);
    });
    await control.labRun(AUTH, '4');
    await control.stopLabRun(AUTH, '4');
    const frames = await control.labFrames(AUTH, '4', 200, 5000);
    await control.labLive(AUTH, '4');
    await control.labCompare(AUTH, '4', '5');
    assert.deepEqual(seen.map((s) => `${s.method} ${s.url.replace('https://public-ots:8443/api/taklab/vision', '')}`), [
        'GET /lab/runs/4', 'POST /lab/runs/4/stop', 'GET /lab/runs/4/frames?from_ms=200&to_ms=5000',
        'GET /lab/runs/4/live', 'GET /lab/compare?a=4&b=5',
    ]);
    assert.equal(frames.frames.length, 1);
});

test('ids are digits only', async () => {
    const { control } = fake(() => json(RUN));
    await assert.rejects(control.labRun(AUTH, '4/../x'));
    await assert.rejects(control.labCompare(AUTH, '1', 'b'));
});

test('template validation errors reach the user with the block name', async () => {
    const { control } = fake(() => json({ error: 'Szablon odrzucony.', errors: ['krok „hook”: blok roboflow_core/webhook_sink niedozwolony'] }, 400));
    await assert.rejects(control.addLabTemplate(AUTH, labTemplateBody({ name: 'z', definition: { steps: [] } })),
        (err: { status: number; safe: string }) => err.status === 400 && /webhook_sink/.test(err.safe));
});

test('templates, patch and delete call OTS', async () => {
    const { control, seen } = fake((s) => s.method === 'GET'
        ? json({ templates: [{ id: 1, name: 'rfdetr' }], worker_templates: [{ key: 'identify' }] })
        : json({ id: 3, deleted: 3 }));
    const out = await control.labTemplates(AUTH);
    await control.patchLabTemplate(AUTH, '3', { name: 'nowy' });
    await control.deleteLabTemplate(AUTH, '3');
    assert.equal(out.templates[0].name, 'rfdetr');
    assert.deepEqual(seen.map((s) => s.method), ['GET', 'PATCH', 'DELETE']);
    assert.ok(seen[1].url.endsWith('/lab/templates/3'));
});

test('status carries lab only when OTS says so', async () => {
    const yes = new VisionControl(() => 'https://o/');
    yes.transport = async () => json({ enabled: true, lab: true, ocr: false });
    assert.deepEqual(await yes.status(AUTH), { enabled: true, lab: true, ocr: false });
    const old = new VisionControl(() => 'https://o/');
    old.transport = async () => json({ enabled: true });
    assert.deepEqual(await old.status(AUTH), { enabled: true, lab: false, ocr: false });
    const no = new VisionControl(() => 'https://o/');
    no.transport = async () => json({ error: 'x' }, 403);
    assert.deepEqual(await no.status(AUTH), { enabled: false, lab: false, ocr: false });
});

test('labSnapshotBody keeps jpeg, source and time; refuses bad shapes', async () => {
    const { labSnapshotBody } = await import('../stateless/lib/control/vision-lab.js');
    const live = { jpeg_b64: 'AAAA', source: { kind: 'live', path: 'alice', label: 'Kamera' }, captured_at: 5 };
    assert.deepEqual(labSnapshotBody(live), live);
    const rec = { jpeg_b64: 'AAAA', source: { kind: 'recording', recording_id: 'r1', t_ms: 1200 } };
    assert.deepEqual(labSnapshotBody(rec), rec);
    assert.throws(() => labSnapshotBody({ source: live.source }));
    assert.throws(() => labSnapshotBody({ jpeg_b64: 'AAAA', source: { kind: 'live' } }));
    assert.throws(() => labSnapshotBody({ jpeg_b64: 'AAAA', source: { kind: 'recording', recording_id: 'r1' } }));
    assert.throws(() => labSnapshotBody({ jpeg_b64: 'A'.repeat(3 * 1024 * 1024 + 1), source: live.source }));
});

test('snapshot calls go to the lab snapshot paths', async () => {
    const { control, seen } = fake((s) => {
        if (s.method === 'DELETE') return new Response(null, { status: 204 });
        if (s.url.endsWith('/lab/snapshots') && s.method === 'GET') return json({ snapshots: [{ id: 5 }], notice: null });
        return json({ id: 5, state: 'done' }, s.method === 'POST' && s.url.endsWith('/lab/snapshots') ? 201 : 200);
    });
    const list = await control.labSnapshots(AUTH);
    assert.deepEqual(list, { snapshots: [{ id: 5 }], notice: null });
    await control.labSnapshotAdd(AUTH, { jpeg_b64: 'AAAA', source: { kind: 'live', path: 'alice' } });
    await control.labSnapshot(AUTH, '5');
    await control.labSnapshotOcr(AUTH, '5');
    await control.labSnapshotWatch(AUTH, '5', { kind: 'plate', index: 0, label: 'Auto', plate: 'WX1' });
    await control.labSnapshotDelete(AUTH, '5');
    assert.deepEqual(seen.map((s) => `${s.method} ${s.url.replace('https://public-ots:8443/api/taklab/vision', '')}`), [
        'GET /lab/snapshots', 'POST /lab/snapshots', 'GET /lab/snapshots/5', 'POST /lab/snapshots/5/ocr',
        'POST /lab/snapshots/5/watch', 'DELETE /lab/snapshots/5',
    ]);
    assert.deepEqual(JSON.parse(String(seen[1].body)), { jpeg_b64: 'AAAA', source: { kind: 'live', path: 'alice' } });
    assert.deepEqual(JSON.parse(String(seen[4].body)), { kind: 'plate', index: 0, label: 'Auto', plate: 'WX1' });
});

test('snapshot image and face crop are piped as JPEG', async () => {
    const { control, seen } = fake(() => new Response(null, { status: 200, headers: { 'content-type': 'image/jpeg' } }));
    const headers: Record<string, string> = {};
    const res = { status() { return res; }, setHeader(k: string, v: string) { headers[k] = v; }, end() { /* */ } };
    await control.labSnapshotImage(AUTH, '5', res as never);
    await control.labSnapshotFace(AUTH, '5', '1', res as never);
    assert.deepEqual(seen.map((s) => s.url.replace('https://public-ots:8443/api/taklab/vision', '')),
        ['/lab/snapshots/5/image.jpg', '/lab/snapshots/5/faces/1.jpg']);
    assert.equal(headers['content-type'], 'image/jpeg');
});
