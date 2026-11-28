import { Type } from '@sinclair/typebox';
import { eq, asc, sql } from 'drizzle-orm';
import Schema from '@openaddresses/batch-schema';
import Err from '@openaddresses/batch-error';
import Auth from '../../common/auth.js';
import { TaklabHiddenAccount } from '../../common/schema.js';
import type ConfigStateless from '../config.js';
import { otsPermissionsControl } from '../lib/control/ots-permissions.js';

/** Account name or uid; no slashes, spaces or dot-only names reach the database. */
export const HIDDEN_KEY_PATTERN = '^[\\p{L}\\p{N}_.:@-]{1,128}$';

const HiddenAccount = Type.Object({
    key: Type.String(),
    created: Type.String(),
    username: Type.String(),
});

export default async function router(schema: Schema, config: ConfigStateless) {
    const control = () => otsPermissionsControl(config.server.webtak);
    const Key = Type.String({ pattern: HIDDEN_KEY_PATTERN });

    function checkKey(key: string): void {
        if (key === '.' || key === '..') throw new Err(400, null, 'Klucz konta nie może być kropką');
    }

    await schema.get('/hidden-accounts', {
        name: 'List Hidden Accounts',
        group: 'HiddenAccounts',
        description: 'Accounts hidden on the map and in contacts; readable by every logged-in user, the browser filters',
        res: Type.Object({ items: Type.Array(HiddenAccount) }),
    }, async (req, res) => {
        try {
            await Auth.as_user(config, req);
            const items = await config.pg.select().from(TaklabHiddenAccount).orderBy(asc(TaklabHiddenAccount.key));
            res.json({ items });
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.put('/hidden-accounts/:key', {
        name: 'Hide Account',
        group: 'HiddenAccounts',
        description: 'Hide an account on the map and in contacts; only for permission managers',
        params: Type.Object({ key: Key }),
        res: HiddenAccount,
    }, async (req, res) => {
        try {
            const user = await Auth.as_user(config, req);
            await control().requireManager(user);
            checkKey(req.params.key);

            await config.pg.insert(TaklabHiddenAccount)
                .values({ key: req.params.key, username: user.email })
                .onConflictDoNothing();
            const [row] = await config.pg.select().from(TaklabHiddenAccount)
                .where(eq(TaklabHiddenAccount.key, req.params.key));
            res.json(row);
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.delete('/hidden-accounts/:key', {
        name: 'Unhide Account',
        group: 'HiddenAccounts',
        description: 'Show a hidden account again; only for permission managers',
        params: Type.Object({ key: Key }),
        res: Type.Object({ status: Type.Number(), message: Type.String() }),
    }, async (req, res) => {
        try {
            const user = await Auth.as_user(config, req);
            await control().requireManager(user);
            checkKey(req.params.key);

            // The browser compares keys case-insensitively (OTS account names are), so
            // unhiding jan also removes a row stored as Jan.
            await config.pg.delete(TaklabHiddenAccount)
                .where(sql`lower(${TaklabHiddenAccount.key}) = lower(${req.params.key})`);
            res.json({ status: 200, message: 'Konto odkryte' });
        } catch (err) {
            Err.respond(err, res);
        }
    });
}
