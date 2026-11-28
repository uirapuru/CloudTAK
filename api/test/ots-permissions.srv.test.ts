import test from 'node:test';
import assert from 'node:assert';
import http from 'node:http';
import Flight from './flight.js';
import { otsAccountsControl } from '../stateless/lib/control/ots-accounts.js';

const flight = new Flight();

flight.init({ takserver: true });
flight.takeoff();
flight.user();
flight.user({ username: 'ra', admin: false });
flight.user({ username: 'plain', admin: false });

const ROLES = [
    'camera_control', 'video_analysis', 'gpu_control', 'bot_chat', 'bot_control',
    'stream_publish', 'recordings', 'voice_listen_all', 'mission_report', 'role_admin',
];
const accounts: Record<string, string[]> = {
    'ra@example.com': ['user', 'role_admin'],
    'plain@example.com': ['user'],
};
let calls: Array<{ method: string; path: string }> = [];
let grant400: string | null = null;

function json(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

test('Stub OTS', async () => {
    process.env.OTS_ADMIN_PASSWORD = 'x';
    const ctl = otsAccountsControl(flight.config!.server.webtak);
    ctl.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
        const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, 'http://ots.test');
        const method = init?.method || 'GET';
        if (url.pathname === '/api/login') return json({ response: { user: { authentication_token: 'SESSION' } } });
        calls.push({ method, path: url.pathname });
        let m = url.pathname.match(/^\/api\/taklab\/permissions\/users\/([^/]+)$/);
        if (m) {
            const name = decodeURIComponent(m[1]);
            const roles = accounts[name] || ['user'];
            return json({ success: true, username: name, active: true, administrator: false, roles, permissions: roles.filter(r => r !== 'user') });
        }
        m = url.pathname.match(/^\/api\/taklab\/permissions\/users\/([^/]+)\/roles\/([^/]+)$/);
        if (m) {
            if (grant400) return json({ success: false, error: grant400 }, 400);
            return json({ success: true, permissions: [decodeURIComponent(m[2])] });
        }
        if (url.pathname === '/api/taklab/permissions/roles') {
            return json({ success: true, results: ROLES.map(name => ({ name, description: name })) });
        }
        return json({ success: false }, 404);
    }) as typeof fetch;

    // The stub must be reached by the server under test.
    const res = await flight.fetch('/api/ots/permissions/roles', { method: 'GET', auth: { bearer: flight.token.ra } }, false);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.ok(calls.some(c => c.path === '/api/taklab/permissions/roles'), 'stub was called');
    calls = [];
});

const get = (path: string, who: string) =>
    flight.fetch(path, { method: 'GET', auth: { bearer: flight.token[who] } }, false);

test('GET access: admin, role_admin, plain', async () => {
    assert.deepEqual((await get('/api/ots/permissions/access', 'admin')).body, { system_admin: true, manage: true, permissions: [] });
    assert.deepEqual((await get('/api/ots/permissions/access', 'ra')).body, { system_admin: false, manage: true, permissions: ['role_admin'] });
    assert.deepEqual((await get('/api/ots/permissions/access', 'plain')).body, { system_admin: false, manage: false, permissions: [] });
});

test('GET roles: plain user 403, role_admin 200 with 10 items', async () => {
    assert.equal((await get('/api/ots/permissions/roles', 'plain')).status, 403);
    const res = await get('/api/ots/permissions/roles', 'ra');
    assert.equal(res.status, 200);
    assert.equal(res.body.items.length, 10);
});

test('GET user permissions as role_admin', async () => {
    const res = await get('/api/ots/permissions/users/' + encodeURIComponent('plain@example.com'), 'ra');
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.username, 'plain@example.com');
    assert.equal((await get('/api/ots/permissions/users/jan', 'plain')).status, 403);
});

// fetch() normalizes dot segments, so these go out as raw request paths
function raw(method: string, path: string, who: string): Promise<number> {
    return new Promise((resolve, reject) => {
        const url = new URL(flight.base!);
        const req = http.request({
            host: url.hostname, port: url.port, method, path,
            headers: { Authorization: `Bearer ${flight.token[who]}` },
        }, (res) => { res.resume(); resolve(res.statusCode as number); });
        req.on('error', reject);
        req.end();
    });
}

test('rejects dot segments and slashes in the username', async () => {
    calls = [];
    for (const name of ['.', '..', 'a%2Fb', '%2e%2e']) {
        assert.equal(await raw('GET', `/api/ots/permissions/users/${name}`, 'ra'), 400, name);
        assert.equal(await raw('PUT', `/api/ots/permissions/users/${name}/roles/camera_control`, 'ra'), 400, name);
        assert.equal(await raw('DELETE', `/api/ots/permissions/users/${name}/roles/camera_control`, 'ra'), 400, name);
    }
    assert.deepEqual(calls, []);
    assert.equal(await raw('PUT', '/api/ots/permissions/users/jan/roles/..', 'ra'), 400);
});

test('PUT role camera_control as role_admin proxies to OTS', async () => {
    calls = [];
    const res = await flight.fetch('/api/ots/permissions/users/jan/roles/camera_control', { method: 'PUT', auth: { bearer: flight.token.ra } }, false);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual(res.body, { permissions: ['camera_control'] });
    assert.ok(calls.some(c => c.method === 'POST' && c.path === '/api/taklab/permissions/users/jan/roles/camera_control'));
});

test('PUT role by plain user is 403', async () => {
    const res = await flight.fetch('/api/ots/permissions/users/jan/roles/camera_control', { method: 'PUT', auth: { bearer: flight.token.plain } }, false);
    assert.equal(res.status, 403);
});

test('PUT role administrator passes OTS 400 through', async () => {
    grant400 = 'Rola administrator nie podlega nadawaniu';
    const res = await flight.fetch('/api/ots/permissions/users/jan/roles/administrator', { method: 'PUT', auth: { bearer: flight.token.ra } }, false);
    grant400 = null;
    assert.equal(res.status, 400, JSON.stringify(res.body));
    assert.equal(res.body.message, 'Rola administrator nie podlega nadawaniu');
});

test('DELETE own role_admin as role_admin is 403', async () => {
    const res = await flight.fetch('/api/ots/permissions/users/' + encodeURIComponent('ra@example.com') + '/roles/role_admin', { method: 'DELETE', auth: { bearer: flight.token.ra } }, false);
    assert.equal(res.status, 403, JSON.stringify(res.body));
});

flight.landing();
