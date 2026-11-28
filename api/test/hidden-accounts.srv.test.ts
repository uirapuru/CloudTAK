import test from 'node:test';
import assert from 'node:assert';
import Flight from './flight.js';
import { otsAccountsControl } from '../stateless/lib/control/ots-accounts.js';

const flight = new Flight();

flight.init({ takserver: true });
flight.takeoff();
flight.user();
flight.user({ username: 'ra', admin: false });
flight.user({ username: 'plain', admin: false });

const accounts: Record<string, string[]> = {
    'ra@example.com': ['user', 'role_admin'],
    'plain@example.com': ['user'],
};

function json(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

test('Stub OTS', async () => {
    process.env.OTS_ADMIN_PASSWORD = 'x';
    const ctl = otsAccountsControl(flight.config!.server.webtak);
    ctl.fetch = (async (input: string | URL | Request) => {
        const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, 'http://ots.test');
        if (url.pathname === '/api/login') return json({ response: { user: { authentication_token: 'SESSION' } } });
        const m = url.pathname.match(/^\/api\/taklab\/permissions\/users\/([^/]+)$/);
        if (m) {
            const name = decodeURIComponent(m[1]);
            const roles = accounts[name] || ['user'];
            return json({ success: true, username: name, active: true, administrator: false, roles, permissions: roles.filter(r => r !== 'user') });
        }
        return json({ success: false }, 404);
    }) as typeof fetch;
});

const call = (method: string, path: string, who: string) =>
    flight.fetch(path, { method, auth: { bearer: flight.token[who] } }, false);

test('GET is empty for every logged-in user', async () => {
    const res = await call('GET', '/api/hidden-accounts', 'plain');
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { items: [] });
});

test('plain user cannot hide (403), role_admin and admin can', async () => {
    assert.equal((await call('PUT', '/api/hidden-accounts/jan', 'plain')).status, 403);
    const res = await call('PUT', '/api/hidden-accounts/jan', 'ra');
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.key, 'jan');
    assert.equal(res.body.username, 'ra@example.com');
    const list = await call('GET', '/api/hidden-accounts', 'plain');
    assert.deepEqual(list.body.items.map((i: { key: string }) => i.key), ['jan']);
    assert.equal((await call('PUT', '/api/hidden-accounts/ola', 'admin')).status, 200);
    await call('DELETE', '/api/hidden-accounts/ola', 'admin');
});

test('PUT twice keeps one row', async () => {
    const first = await call('PUT', '/api/hidden-accounts/jan', 'ra');
    const second = await call('PUT', '/api/hidden-accounts/jan', 'admin');
    assert.equal(second.status, 200);
    assert.equal(second.body.created, first.body.created);
    assert.equal(second.body.username, 'ra@example.com');
    const list = await call('GET', '/api/hidden-accounts', 'plain');
    assert.equal(list.body.items.length, 1);
});

test('DELETE removes, second DELETE is 200; plain is 403', async () => {
    assert.equal((await call('DELETE', '/api/hidden-accounts/jan', 'plain')).status, 403);
    const res = await call('DELETE', '/api/hidden-accounts/jan', 'ra');
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { status: 200, message: 'Konto odkryte' });
    assert.equal((await call('DELETE', '/api/hidden-accounts/jan', 'ra')).status, 200);
    assert.deepEqual((await call('GET', '/api/hidden-accounts', 'plain')).body, { items: [] });
});

test('DELETE matches the key case-insensitively', async () => {
    assert.equal((await call('PUT', '/api/hidden-accounts/Jan', 'ra')).status, 200);
    assert.equal((await call('DELETE', '/api/hidden-accounts/jan', 'ra')).status, 200);
    assert.deepEqual((await call('GET', '/api/hidden-accounts', 'plain')).body, { items: [] });
});

test('uid key with dashes and colon is accepted', async () => {
    assert.equal((await call('PUT', '/api/hidden-accounts/ANDROID-abc:1', 'ra')).status, 200);
    assert.equal((await call('PUT', '/api/hidden-accounts/a%20b', 'ra')).status, 400);
    await call('DELETE', '/api/hidden-accounts/ANDROID-abc:1', 'ra');
});

test('role_admin loses hide right after OTS revokes role_admin', async () => {
    accounts['ra@example.com'] = ['user'];
    assert.equal((await call('PUT', '/api/hidden-accounts/jan', 'ra')).status, 403);
    accounts['ra@example.com'] = ['user', 'role_admin'];
});

flight.landing();
