import test from 'node:test';
import assert from 'node:assert';
import { OtsAccountsControl } from '../stateless/lib/control/ots-accounts.js';
import { OtsPermissionsControl, type Caller } from '../stateless/lib/control/ots-permissions.js';

const OTS = 'http://ots.test:8081';
const LDAP = 'LDAP is enabled, please use your LDAP server to assign roles';

function json(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

type Call = { method: string; url: string; headers: Record<string, string> };

function fakeOts(roles: Record<string, string[]>, opts: { ldap?: boolean; inactive?: string[]; grant400?: string } = {}) {
    const calls: Call[] = [];
    const counts: Record<string, number> = {};
    let session = 0;
    const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
        const href = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        const url = new URL(href);
        const method = init?.method || 'GET';
        calls.push({ method, url: href, headers: (init?.headers || {}) as Record<string, string> });
        const key = `${method} ${url.pathname}`;
        counts[key] = (counts[key] || 0) + 1;
        if (key === 'POST /api/login') {
            session++;
            return json({ response: { user: { authentication_token: `SESSION${session}` } } });
        }
        if (!(init?.headers as Record<string, string>)?.['Authentication-Token']?.startsWith('SESSION')) return json({}, 401);
        if (opts.ldap) return json({ success: false, error: LDAP }, 400);
        let m = url.pathname.match(/^\/api\/taklab\/permissions\/users\/([^/]+)$/);
        if (m && method === 'GET') {
            const name = decodeURIComponent(m[1]);
            if (!roles[name]) return json({ success: false, error: `Konto ${name} nie istnieje` }, 400);
            return json({
                success: true, username: name, active: !opts.inactive?.includes(name),
                administrator: roles[name].includes('administrator'), roles: roles[name],
                permissions: roles[name].filter(r => r !== 'administrator' && r !== 'user'),
            });
        }
        m = url.pathname.match(/^\/api\/taklab\/permissions\/users\/([^/]+)\/roles\/([^/]+)$/);
        if (m && (method === 'POST' || method === 'DELETE')) {
            if (opts.grant400) return json({ success: false, error: opts.grant400 }, 400);
            const [name, role] = [decodeURIComponent(m[1]), decodeURIComponent(m[2])];
            const set = new Set(roles[name]);
            if (method === 'POST') set.add(role); else set.delete(role);
            roles[name] = [...set];
            return json({ success: true, permissions: roles[name].filter(r => r !== 'administrator' && r !== 'user') });
        }
        if (key === 'GET /api/taklab/permissions/roles') {
            return json({ success: true, results: [{ name: 'camera_control', description: 'Kamery' }] });
        }
        return json({ success: false }, 404);
    }) as typeof fetch;
    return { fetch: fetchImpl, calls, counts };
}

function make(ots: ReturnType<typeof fakeOts>) {
    const accounts = new OtsAccountsControl(OTS);
    accounts.fetch = ots.fetch;
    return { accounts, perms: new OtsPermissionsControl(accounts) };
}

const caller = (email: string, admin = false): Caller => ({ email, is_admin: () => admin });
const status = (code: number) => (err: { status: number }) => err.status === code;

test.beforeEach(() => { process.env.OTS_ADMIN_PASSWORD = 'adminpass'; });

test('adminRequest sends the admin session token', async () => {
    const ots = fakeOts({});
    const { accounts } = make(ots);
    await accounts.adminRequest('/api/taklab/permissions/roles');
    assert.equal(ots.calls[1].headers['Authentication-Token'], 'SESSION1');

    delete process.env.OTS_ADMIN_PASSWORD;
    const none = fakeOts({});
    await assert.rejects(make(none).accounts.adminRequest('/x'), status(404));
    assert.equal(none.calls.length, 0);
});

test('system_admin manages even when OTS fails', async () => {
    const ots = fakeOts({});
    const { accounts, perms } = make(ots);
    accounts.fetch = (async () => json({}, 500)) as typeof fetch;
    assert.deepEqual(await perms.access(caller('x', true)), { system_admin: true, manage: true, permissions: [] });
});

test('access lists camera_control and administrator', async () => {
    const ots = fakeOts({ adm: ['user', 'administrator', 'camera_control'] });
    const { perms } = make(ots);
    assert.deepEqual((await perms.access(caller('adm'))).permissions, ['administrator', 'camera_control']);
});

test('access of an inactive account has no permissions', async () => {
    const ots = fakeOts({ ra: ['user', 'role_admin', 'camera_control'] }, { inactive: ['ra'] });
    const { perms } = make(ots);
    assert.deepEqual(await perms.access(caller('ra')), { system_admin: false, manage: false, permissions: [] });
});

test('role_admin and administrator manage, plain user does not', async () => {
    const ots = fakeOts({ ra: ['user', 'role_admin'], adm: ['user', 'administrator'], plain: ['user', 'camera_control'] });
    const { perms } = make(ots);
    assert.equal((await perms.access(caller('ra'))).manage, true);
    assert.equal((await perms.access(caller('adm'))).manage, true);
    assert.equal((await perms.access(caller('plain'))).manage, false);
    await assert.rejects(perms.requireManager(caller('plain')), status(403));
});

test('inactive role_admin does not manage', async () => {
    const ots = fakeOts({ ra: ['user', 'role_admin'] }, { inactive: ['ra'] });
    const { perms } = make(ots);
    assert.equal((await perms.access(caller('ra'))).manage, false);
});

test('access is checked against OTS on every call', async () => {
    const roles: Record<string, string[]> = { ra: ['user', 'role_admin'] };
    const ots = fakeOts(roles);
    const { perms } = make(ots);
    assert.equal((await perms.access(caller('ra'))).manage, true);
    roles.ra = ['user'];
    assert.equal((await perms.access(caller('ra'))).manage, false);
    assert.equal(ots.counts['GET /api/taklab/permissions/users/ra'], 2);
});

test('grant passes OTS 400 through with its message', async () => {
    const text = 'Roli administrator nie można nadać ani odebrać na karcie uprawnień';
    const ots = fakeOts({ ra: ['user', 'role_admin'], jan: ['user'] }, { grant400: text });
    const { perms } = make(ots);
    await assert.rejects(perms.grant(caller('ra'), 'jan', 'administrator'),
        (err: { status: number; safe?: string }) => err.status === 400 && err.safe === text);
    assert.equal(ots.counts['POST /api/login'], 1);
});

test('role_admin cannot revoke own role_admin, administrator can', async () => {
    const ots = fakeOts({ ra: ['user', 'role_admin'], boss: ['user', 'administrator', 'role_admin'] });
    const { perms } = make(ots);
    await assert.rejects(perms.revoke(caller('ra'), 'ra', 'role_admin'), status(403));
    assert.equal(ots.counts['DELETE /api/taklab/permissions/users/ra/roles/role_admin'], undefined);
    const left = await perms.revoke(caller('boss'), 'boss', 'role_admin');
    assert.ok(!left.includes('role_admin'));
});

test('caller without an OTS account is not a manager (403)', async () => {
    const ots = fakeOts({});
    const { perms } = make(ots);
    await assert.rejects(perms.requireManager(caller('ghost')), status(403));
});

test('role_admin cannot revoke own role_admin typed in another case', async () => {
    const ots = fakeOts({ ra: ['user', 'role_admin'], RA: ['user', 'role_admin'] });
    const { perms } = make(ots);
    await assert.rejects(perms.revoke(caller('ra'), 'RA', 'role_admin'), status(403));
    assert.equal(ots.counts['DELETE /api/taklab/permissions/users/RA/roles/role_admin'], undefined);
});

test('LDAP: non-admin gets the OTS LDAP message, not the manager 403', async () => {
    const ots = fakeOts({ plain: ['user'] }, { ldap: true });
    const { perms } = make(ots);
    await assert.rejects(perms.requireManager(caller('plain')),
        (err: { status: number; safe?: string }) => err.status === 400 && err.safe === LDAP);
    await assert.rejects(perms.account('jan'),
        (err: { status: number; safe?: string }) => err.status === 400 && err.safe === LDAP);
    await assert.rejects(perms.roles(caller('boss', true)),
        (err: { status: number; safe?: string }) => err.status === 400 && err.safe === LDAP);
});
