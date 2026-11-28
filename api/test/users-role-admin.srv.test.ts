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
const asked: string[] = [];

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
            asked.push(name);
            const roles = accounts[name] || ['user'];
            return json({ success: true, username: name, active: true, administrator: false, roles, permissions: roles.filter(r => r !== 'user') });
        }
        return json({ success: false }, 404);
    }) as typeof fetch;
});

const call = (method: string, path: string, who: string, body?: object) =>
    flight.fetch(path, { method, auth: { bearer: flight.token[who] }, body }, false);

test('role_admin lists users and reads a user card', async () => {
    const list = await call('GET', '/api/user', 'ra');
    assert.equal(list.status, 200, JSON.stringify(list.body));
    const card = await call('GET', '/api/user/plain@example.com', 'ra');
    assert.equal(card.status, 200, JSON.stringify(card.body));
});

test('plain user gets 403 on both', async () => {
    assert.equal((await call('GET', '/api/user', 'plain')).status, 403);
    assert.equal((await call('GET', '/api/user/plain@example.com', 'plain')).status, 403);
});

test('role_admin cannot PATCH system_admin, disabled or tak_callsign, nor DELETE', async () => {
    for (const body of [{ system_admin: true }, { disabled: true }, { tak_callsign: 'X' }]) {
        const res = await call('PATCH', '/api/user/plain@example.com', 'ra', body);
        assert.equal(res.status, 401, JSON.stringify(res.body));
    }
    assert.equal((await call('DELETE', '/api/user/plain@example.com', 'ra')).status, 401);
    const card = await call('GET', '/api/user/plain@example.com', 'admin');
    assert.equal(card.status, 200);
    assert.notEqual(card.body.system_admin, true);
    assert.notEqual(card.body.disabled, true);
    assert.notEqual(card.body.tak_callsign, 'X');
});

test('role_admin cannot list sessions of another user', async () => {
    assert.equal((await call('GET', '/api/user/plain@example.com/session', 'ra')).status, 403);
});

test('role_admin loses GET /api/user right after OTS revokes it', async () => {
    accounts['ra@example.com'] = ['user'];
    assert.equal((await call('GET', '/api/user', 'ra')).status, 403);
    accounts['ra@example.com'] = ['user', 'role_admin'];
});

test('system_admin is not asked about in OTS', async () => {
    asked.length = 0;
    assert.equal((await call('GET', '/api/user', 'admin')).status, 200);
    assert.equal(asked.includes('admin@example.com'), false);
});

test('user list and card never carry auth (certificate and key)', async () => {
    for (const who of ['ra', 'admin']) {
        const list = await call('GET', '/api/user', who);
        assert.equal(list.status, 200);
        assert.ok(list.body.items.length > 0);
        for (const item of list.body.items) assert.equal('auth' in item, false, `${who}: list item has auth`);
        const card = await call('GET', '/api/user/plain@example.com', who);
        assert.equal(card.status, 200);
        assert.equal('auth' in card.body, false, `${who}: card has auth`);
    }
    const patched = await call('PATCH', '/api/user/plain@example.com', 'admin', { tak_remarks: 'x' });
    assert.equal('auth' in patched.body, false, 'PATCH response has auth');
});

flight.landing();
