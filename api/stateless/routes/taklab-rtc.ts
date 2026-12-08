import { Type } from '@sinclair/typebox';
import Schema from '@openaddresses/batch-schema';
import Err from '@openaddresses/batch-error';
import Auth from '../../common/auth.js';
import { authenticatedProfile } from '../../common/control/profile.js';
import TAKServerControl from '../../common/control/takserver.js';
import type ConfigStateless from '../config.js';

const IceServer = Type.Object({
    urls: Type.Array(Type.String()),
    username: Type.Optional(Type.String()),
    credential: Type.Optional(Type.String()),
});

/** Sekcja "rtc" z ustawień wtyczki OTS: null, gdy środowisko nie ma STUN ani TURN. */
export function rtcSection(body: unknown): { iceServers: Array<{ urls: string[]; username?: string; credential?: string }>; expires: number | null } | null {
    if (!body || typeof body !== 'object') return null;
    const rtc = (body as { rtc?: unknown }).rtc;
    if (!rtc || typeof rtc !== 'object') return null;
    const raw = (rtc as { iceServers?: unknown }).iceServers;
    if (!Array.isArray(raw)) return null;
    const iceServers = [];
    for (const s of raw) {
        if (!s || typeof s !== 'object') continue;
        const urls = (s as { urls?: unknown }).urls;
        const list = Array.isArray(urls) ? urls.filter((u): u is string => typeof u === 'string') : typeof urls === 'string' ? [urls] : [];
        if (!list.length) continue;
        const { username, credential } = s as { username?: unknown; credential?: unknown };
        iceServers.push({
            urls: list,
            ...(typeof username === 'string' ? { username } : {}),
            ...(typeof credential === 'string' ? { credential } : {}),
        });
    }
    if (!iceServers.length) return null;
    const expires = (rtc as { expires?: unknown }).expires;
    return { iceServers, expires: typeof expires === 'number' ? expires : null };
}

export default async function router(schema: Schema, config: ConfigStateless) {
    const takserver = new TAKServerControl(config);

    await schema.get('/taklab/rtc', {
        name: 'Direct Call ICE Servers',
        group: 'Taklab',
        description: 'STUN/TURN servers with short-lived TURN credentials for direct calls, from the OTS plugin settings of this account; rtc is null when the environment has none',
        res: Type.Object({
            rtc: Type.Union([Type.Null(), Type.Object({
                iceServers: Type.Array(IceServer),
                expires: Type.Union([Type.Null(), Type.Number()]),
            })]),
        }),
    }, async (req, res) => {
        try {
            const user = await Auth.as_user(config, req);
            const profile = await authenticatedProfile(config, user.email);
            const api = await takserver.withAuth(profile.auth);
            // The answer holds a TURN credential: nothing here is cached or logged
            res.setHeader('Cache-Control', 'no-store');
            const body = await api.fetch(new URL('/Marti/api/taklab/config', api.url), { method: 'GET' });
            res.json({ rtc: rtcSection(body) });
        } catch (err) {
            Err.respond(err, res);
        }
    });
}
