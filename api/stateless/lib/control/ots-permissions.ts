import Err from '@openaddresses/batch-error';
import { OtsAccountsControl, otsAccountsControl } from './ots-accounts.js';

const BASE = '/api/taklab/permissions';
const MANAGER_ROLES = ['administrator', 'role_admin'];
/** OTS 400 for an unknown account (taklab_permissions_api.py). */
const MISSING_ACCOUNT = /^Konto .* nie istnieje$/;

/** The caller as the routes know it; `email` carries the CloudTAK (= OTS) username. */
export type Caller = { email: string; is_admin(): boolean };

export type PermissionRole = { name: string; description: string };

export type AccountPermissions = {
    username: string;
    active: boolean;
    administrator: boolean;
    roles: string[];
    permissions: string[];
};

export type PermissionAccess = { system_admin: boolean; manage: boolean };

/** Access plus the caller's own active OTS permissions (`administrator` included). */
export type CallerAccess = PermissionAccess & { permissions: string[] };

const PERMISSION_NAME = /^[a-z_]{1,64}$/;

function strings(value: unknown): string[] {
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
}

/**
 * Account permissions kept in OTS (taklab routes /api/taklab/permissions).
 * Nothing is cached: the caller's rights are read from OTS on every request.
 */
export class OtsPermissionsControl {
    private accounts: OtsAccountsControl;

    constructor(accounts: OtsAccountsControl) {
        this.accounts = accounts;
    }

    /** OTS validation errors are 400 {success:false,error}; they pass through with their message. */
    private async call(path: string, init?: RequestInit): Promise<Record<string, unknown>> {
        const res = await this.accounts.adminRequest(`${BASE}${path}`, init);
        const body = await res.json().catch(() => ({})) as Record<string, unknown>;
        if (res.status === 400) {
            const message = typeof body.error === 'string' ? body.error : 'OTS odrzucił żądanie';
            throw new Err(400, null, message);
        }
        if (!res.ok) throw new Err(502, null, `OTS odpowiedział ${res.status} na uprawnienia kont`);
        return body;
    }

    async account(username: string): Promise<AccountPermissions> {
        const body = await this.call(`/users/${encodeURIComponent(username)}`);
        return {
            username: typeof body.username === 'string' ? body.username : username,
            active: body.active !== false,
            administrator: body.administrator === true,
            roles: strings(body.roles),
            permissions: strings(body.permissions),
        };
    }

    private static manages(account: AccountPermissions): boolean {
        return account.active && (account.administrator || MANAGER_ROLES.some(r => account.roles.includes(r)));
    }

    /** Never throws: an OTS error leaves only the CloudTAK system_admin with access, and no permissions. */
    async access(caller: Caller): Promise<CallerAccess> {
        const system_admin = caller.is_admin();
        try {
            const account = await this.account(caller.email);
            if (!account.active) return { system_admin, manage: system_admin, permissions: [] };
            const names = new Set(account.permissions);
            if (account.administrator) names.add('administrator');
            return {
                system_admin,
                manage: system_admin || OtsPermissionsControl.manages(account),
                permissions: [...names].filter(n => PERMISSION_NAME.test(n)).sort(),
            };
        } catch {
            return { system_admin, manage: system_admin, permissions: [] };
        }
    }

    async requireManager(caller: Caller): Promise<PermissionAccess> {
        if (caller.is_admin()) return { system_admin: true, manage: true };
        let account: AccountPermissions;
        try {
            account = await this.account(caller.email);
        } catch (err) {
            // A caller without an OTS account is simply not a manager; any other
            // OTS 400 (e.g. LDAP mode) keeps its own message.
            if (err instanceof Err && err.status === 400 && MISSING_ACCOUNT.test(err.safe || '')) {
                throw new Err(403, null, 'Uprawnieniami kont zarządza administrator albo konto z uprawnieniem role_admin');
            }
            throw err;
        }
        if (!OtsPermissionsControl.manages(account)) {
            throw new Err(403, null, 'Uprawnieniami kont zarządza administrator albo konto z uprawnieniem role_admin');
        }
        return { system_admin: false, manage: true };
    }

    async roles(caller: Caller): Promise<PermissionRole[]> {
        await this.requireManager(caller);
        const body = await this.call('/roles');
        const results = Array.isArray(body.results) ? body.results as Array<{ name?: unknown; description?: unknown }> : [];
        return results
            .filter(r => typeof r.name === 'string')
            .map(r => ({ name: r.name as string, description: typeof r.description === 'string' ? r.description : '' }));
    }

    async grant(caller: Caller, username: string, role: string): Promise<string[]> {
        await this.requireManager(caller);
        return await this.change('POST', username, role);
    }

    async revoke(caller: Caller, username: string, role: string): Promise<string[]> {
        // OTS sees only the administrator service account, so its own
        // "not from yourself" guard never fires: CloudTAK enforces it.
        if (!caller.is_admin()) {
            await this.requireManager(caller);
            // OTS (Flask-Security) matches usernames case-insensitively.
            if (role === 'role_admin' && username.toLowerCase() === caller.email.toLowerCase()) {
                const own = await this.account(caller.email);
                if (!own.administrator) throw new Err(403, null, 'Nie możesz odebrać sobie uprawnienia role_admin');
            }
        }
        return await this.change('DELETE', username, role);
    }

    private async change(method: 'POST' | 'DELETE', username: string, role: string): Promise<string[]> {
        const body = await this.call(
            `/users/${encodeURIComponent(username)}/roles/${encodeURIComponent(role)}`,
            { method },
        );
        return strings(body.permissions);
    }
}

const controls = new Map<string, OtsPermissionsControl>();

/** One control per OTS address, on the shared otsAccountsControl (one admin session). */
export function otsPermissionsControl(otsUrl: string): OtsPermissionsControl {
    let control = controls.get(otsUrl);
    if (!control) {
        control = new OtsPermissionsControl(otsAccountsControl(otsUrl));
        controls.set(otsUrl, control);
    }
    return control;
}
