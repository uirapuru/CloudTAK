import { Type } from '@sinclair/typebox';
import Schema from '@openaddresses/batch-schema';
import Err from '@openaddresses/batch-error';
import Auth from '../../common/auth.js';
import type ConfigStateless from '../config.js';
import { otsPermissionsControl } from '../lib/control/ots-permissions.js';

const Username = Type.String({ minLength: 1, maxLength: 128 });
const Role = Type.String({ pattern: '^[a-z_]{1,64}$' });

const Permissions = Type.Object({ permissions: Type.Array(Type.String()) });

/** fetch resolves dot segments inside the OTS URL, so such names never reach the control. */
function checkUsername(username: string): void {
    if (username === '.' || username === '..' || username.includes('/')) {
        throw new Err(400, null, 'Nazwa konta nie może być kropką ani zawierać ukośnika');
    }
}

export default async function router(schema: Schema, config: ConfigStateless) {
    const control = () => otsPermissionsControl(config.server.webtak);

    await schema.get('/ots/permissions/access', {
        name: 'OTS Permissions Access',
        group: 'OtsPermissions',
        description: 'Whether the caller may manage account permissions, and the caller own OTS permissions; always 200',
        res: Type.Object({ system_admin: Type.Boolean(), manage: Type.Boolean(), permissions: Type.Array(Type.String()) }),
    }, async (req, res) => {
        try {
            const user = await Auth.as_user(config, req);
            res.json(await control().access(user));
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.get('/ots/permissions/roles', {
        name: 'OTS Permission Roles',
        group: 'OtsPermissions',
        description: 'Roles that can be granted to accounts; only for permission managers',
        res: Type.Object({
            items: Type.Array(Type.Object({ name: Type.String(), description: Type.String() })),
        }),
    }, async (req, res) => {
        try {
            const user = await Auth.as_user(config, req);
            res.json({ items: await control().roles(user) });
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.get('/ots/permissions/users/:username', {
        name: 'OTS Account Permissions',
        group: 'OtsPermissions',
        description: 'Roles and permissions of one OTS account; only for permission managers',
        params: Type.Object({ username: Username }),
        res: Type.Object({
            username: Type.String(),
            active: Type.Boolean(),
            administrator: Type.Boolean(),
            roles: Type.Array(Type.String()),
            permissions: Type.Array(Type.String()),
        }),
    }, async (req, res) => {
        try {
            const user = await Auth.as_user(config, req);
            checkUsername(req.params.username);
            await control().requireManager(user);
            res.json(await control().account(req.params.username));
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.put('/ots/permissions/users/:username/roles/:role', {
        name: 'OTS Grant Permission',
        group: 'OtsPermissions',
        description: 'Grant a permission role to an OTS account; only for permission managers',
        params: Type.Object({ username: Username, role: Role }),
        res: Permissions,
    }, async (req, res) => {
        try {
            const user = await Auth.as_user(config, req);
            checkUsername(req.params.username);
            res.json({ permissions: await control().grant(user, req.params.username, req.params.role) });
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.delete('/ots/permissions/users/:username/roles/:role', {
        name: 'OTS Revoke Permission',
        group: 'OtsPermissions',
        description: 'Revoke a permission role from an OTS account; only for permission managers',
        params: Type.Object({ username: Username, role: Role }),
        res: Permissions,
    }, async (req, res) => {
        try {
            const user = await Auth.as_user(config, req);
            checkUsername(req.params.username);
            res.json({ permissions: await control().revoke(user, req.params.username, req.params.role) });
        } catch (err) {
            Err.respond(err, res);
        }
    });
}
