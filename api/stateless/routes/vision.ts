import { Type } from '@sinclair/typebox';
import Schema from '@openaddresses/batch-schema';
import Err from '@openaddresses/batch-error';
import Auth from '../../common/auth.js';
import { authenticatedProfile } from '../../common/control/profile.js';
import type ConfigStateless from '../config.js';
import { VisionControl, choiceBody, readRawBody } from '../lib/control/vision.js';

const Num = Type.String({ pattern: '^[0-9]{1,9}$' });

const State = Type.Union([
    Type.Literal('queued'), Type.Literal('running'), Type.Literal('done'), Type.Literal('stopped'), Type.Literal('error'),
]);

const NullString = Type.Union([Type.Null(), Type.String()]);
const NullNumber = Type.Union([Type.Null(), Type.Number()]);

// Every field listed: batch-schema drops properties the schema does not name.
const Analysis = Type.Object({
    id: Type.Integer(),
    source: Type.Union([Type.Literal('live'), Type.Literal('recording')]),
    label: Type.String(),
    account: NullString,
    created_by: Type.String(),
    created_at: Type.String(),
    started_at: NullString,
    finished_at: NullString,
    state: State,
    percent: NullNumber,
    elapsed_s: NullNumber,
    persons: Type.Integer(),
    error: NullString,
    template: Type.String(),
    template_label: Type.String(),
    params: Type.Record(Type.String(), Type.Any()),
});

const InOut = Type.Object({ in: Type.Integer(), out: Type.Integer() });
const ClassCounts = { person: InOut, vehicle: InOut };

const WatchEntry = Type.Object({
    id: Type.Integer(),
    kind: Type.Union([Type.Literal('person'), Type.Literal('plate'), Type.Literal('object')]),
    label: Type.String(),
    person_id: Type.Union([Type.Null(), Type.Integer()]),
    plate: NullString,
    word: NullString,
    enabled: Type.Boolean(),
    created_by: Type.String(),
    created_at: Type.String(),
    photo: Type.Union([Type.Null(), Type.Object({
        state: Type.Union([Type.Literal('pending'), Type.Literal('done'), Type.Literal('error')]),
        error: NullString,
    })]),
    thumb_url: NullString,
});

const Notice = Type.Union([Type.Null(), Type.Object({
    level: Type.Union([Type.Literal('warning'), Type.Literal('info')]),
    text: Type.String(),
})]);

const AnalysisWithNotice = Type.Object({ ...Analysis.properties, notice: Notice });

export default async function router(schema: Schema, config: ConfigStateless) {
    // taklab: same OTS address as the recordings proxy (marti-tls with the client certificate).
    const control = new VisionControl(() => process.env.RECORDINGS_OTS_URL || config.server?.api || null);

    async function auth(req: Parameters<typeof Auth.as_user>[1]) {
        const user = await Auth.as_user(config, req);
        return (await authenticatedProfile(config, user.email)).auth;
    }

    await schema.get('/vision/status', {
        name: 'Video Analysis Status',
        group: 'Vision',
        description: 'enabled=true only for an OTS administrator of an environment with video analysis',
        res: Type.Object({ enabled: Type.Boolean(), lab: Type.Boolean(), ocr: Type.Boolean() }),
    }, async (req, res) => {
        try {
            res.json(await control.status(await auth(req)));
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.get('/vision/sources', {
        name: 'Video Analysis Sources',
        group: 'Vision',
        description: 'Live streams and ready video recordings that can be analysed; OTS administrators only',
        res: Type.Object({
            live: Type.Array(Type.Object({
                path: Type.String(),
                account: NullString,
                ready_time: NullString,
                analysis: Type.Union([Type.Null(), Type.Integer()]),
            })),
            recordings: Type.Array(Type.Object({
                id: Type.String(),
                name: Type.String(),
                account: NullString,
                started_at: Type.String(),
                duration_s: NullNumber,
            })),
        }),
    }, async (req, res) => {
        try {
            res.json(await control.sources(await auth(req)));
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.get('/vision/analyses', {
        name: 'List Video Analyses',
        group: 'Vision',
        description: 'On-demand analyses of the environment, newest first; OTS administrators only',
        res: Type.Object({ analyses: Type.Array(Analysis), notice: Notice }),
    }, async (req, res) => {
        try {
            res.json(await control.list(await auth(req)));
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.post('/vision/analyses', {
        name: 'Start Video Analysis',
        group: 'Vision',
        description: 'Analyse one live stream (until stopped, at most 30 minutes) or one ready video recording',
        body: Type.Object({
            source: Type.Union([Type.Literal('live'), Type.Literal('recording')]),
            path: Type.Optional(Type.String({ maxLength: 256 })),
            recording_id: Type.Optional(Type.String({ maxLength: 64 })),
            template: Type.Optional(Type.String({ maxLength: 64 })),
            params: Type.Optional(Type.Record(Type.String(), Type.Any())),
        }),
        res: Analysis,
    }, async (req, res) => {
        try {
            const choice = choiceBody(req.body);
            res.json(await control.start(await auth(req), choice));
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.get('/vision/analyses/:id', {
        name: 'Get Video Analysis',
        group: 'Vision',
        params: Type.Object({ id: Num }),
        res: AnalysisWithNotice,
    }, async (req, res) => {
        try {
            res.json(await control.get(await auth(req), req.params.id));
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.post('/vision/analyses/:id/stop', {
        name: 'Stop Video Analysis',
        group: 'Vision',
        params: Type.Object({ id: Num }),
        res: Analysis,
    }, async (req, res) => {
        try {
            res.json(await control.stop(await auth(req), req.params.id));
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.get('/vision/analyses/:id/faces', {
        name: 'Video Analysis Faces',
        group: 'Vision',
        description: 'One entry per person recognised in this analysis, with its count and moments',
        params: Type.Object({ id: Num }),
        res: Type.Object({
            items: Type.Array(Type.Object({
                id: Type.Integer(),
                label: Type.String(),
                count: Type.Integer(),
                thumb_url: Type.String(),
                moments: Type.Array(Type.Object({
                    moment: Type.String(),
                    at: Type.String(),
                    sighting_id: Type.Integer(),
                })),
            })),
        }),
    }, async (req, res) => {
        try {
            res.json({ items: await control.faces(await auth(req), req.params.id) });
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.get('/vision/analyses/:id/plates', {
        name: 'Video Analysis Plates',
        group: 'Vision',
        description: 'One entry per licence plate read in this analysis, with its count, first and last sighting and moments',
        params: Type.Object({ id: Num }),
        res: Type.Object({
            items: Type.Array(Type.Object({
                id: Type.Integer(),
                plate: Type.String(),
                name: NullString,
                count: Type.Integer(),
                first_at: Type.String(),
                last_at: Type.String(),
                thumb_url: Type.String(),
                moments: Type.Array(Type.Object({
                    moment: Type.String(),
                    at: Type.String(),
                    sighting_id: Type.Integer(),
                })),
            })),
        }),
    }, async (req, res) => {
        try {
            res.json({ items: await control.plates(await auth(req), req.params.id) });
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.get('/vision/analyses/:id/persons/:person/thumb.jpg', {
        name: 'Video Analysis Face Thumbnail',
        group: 'Vision',
        params: Type.Object({ id: Num, person: Num }),
        query: Type.Object({ token: Type.Optional(Type.String()) }),
        security: Auth.security({ token: true }),
    }, async (req, res) => {
        try {
            // Token in the query: <img src> cannot send headers.
            await control.thumb(await auth(req), req.params.id, req.params.person, res);
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.get('/vision/analyses/:id/overlay', {
        name: 'Video Analysis Live Overlay',
        group: 'Vision',
        description: 'Boxes of people in the analysed live stream and who they are; delay = player latency in seconds',
        params: Type.Object({ id: Num }),
        query: Type.Object({ delay: Type.Optional(Type.String({ pattern: '^[0-9]{1,2}(\\.[0-9]{1,3})?$' })) }),
        res: Type.Object({
            running: Type.Boolean(),
            state: State,
            at: NullNumber,
            faces: Type.Array(Type.Object({
                box: Type.Array(Type.Number()),
                state: Type.Union([Type.Literal('recognized'), Type.Literal('new'), Type.Literal('pending')]),
                label: NullString,
                person_id: Type.Union([Type.Null(), Type.Integer()]),
                confidence: Type.Union([Type.Null(), Type.Integer()]),
                previous: Type.Union([Type.Null(), Type.Object({
                    sighting_id: Type.Integer(),
                    at: Type.String(),
                    where: Type.String(),
                    analysis_id: Type.Union([Type.Null(), Type.Integer()]),
                })]),
            })),
        }),
    }, async (req, res) => {
        try {
            res.json(await control.overlay(await auth(req), req.params.id, Number(req.query.delay ?? 0)));
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.get('/vision/sightings/:id/:image', {
        name: 'Video Analysis Sighting Image',
        group: 'Vision',
        description: 'Face crop (face.jpg) or whole frame (frame.jpg) of one earlier sighting',
        params: Type.Object({ id: Num, image: Type.Union([Type.Literal('face.jpg'), Type.Literal('frame.jpg')]) }),
        query: Type.Object({ token: Type.Optional(Type.String()) }),
        security: Auth.security({ token: true }),
    }, async (req, res) => {
        try {
            const image = req.params.image === 'face.jpg' ? 'face' : 'frame';
            await control.sightingImage(await auth(req), req.params.id, image, res);
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.get('/vision/templates', {
        name: 'Video Analysis Templates',
        group: 'Vision',
        description: 'Analysis templates (what to look for) with the parameters each one takes; OTS administrators only',
        res: Type.Object({
            templates: Type.Array(Type.Object({
                key: Type.String(),
                label: Type.String(),
                hint: Type.String(),
                params: Type.Record(Type.String(), Type.Any()),
            })),
        }),
    }, async (req, res) => {
        try {
            res.json(await control.templates(await auth(req)));
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.get('/vision/analyses/:id/objects', {
        name: 'Video Analysis Objects',
        group: 'Vision',
        description: 'Objects found by words, one entry per track with the most confident reading',
        params: Type.Object({ id: Num }),
        res: Type.Object({
            items: Type.Array(Type.Object({
                id: Type.Integer(),
                word: Type.String(),
                confidence: NullNumber,
                at: NullNumber,
                crop_url: Type.String(),
                frame_url: Type.String(),
            })),
        }),
    }, async (req, res) => {
        try {
            res.json({ items: await control.objects(await auth(req), req.params.id) });
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.get('/vision/analyses/:id/counts', {
        name: 'Video Analysis Counts',
        group: 'Vision',
        description: 'People and vehicles that crossed the counting line: totals and a series over time',
        params: Type.Object({ id: Num }),
        res: Type.Object({
            total: Type.Object(ClassCounts),
            series: Type.Array(Type.Object({ at: Type.Number(), ...ClassCounts })),
        }),
    }, async (req, res) => {
        try {
            res.json(await control.counts(await auth(req), req.params.id));
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.get('/vision/analyses/:id/motions', {
        name: 'Video Analysis Motions',
        group: 'Vision',
        description: 'Motion events, oldest first (last 200)',
        params: Type.Object({ id: Num }),
        res: Type.Object({
            items: Type.Array(Type.Object({
                id: Type.Integer(),
                at: NullNumber,
                box: Type.Union([Type.Null(), Type.Array(Type.Number())]),
                frame_url: Type.String(),
            })),
        }),
    }, async (req, res) => {
        try {
            res.json({ items: await control.motions(await auth(req), req.params.id) });
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.get('/vision/objects/:id/:image', {
        name: 'Video Analysis Object Image',
        group: 'Vision',
        description: 'Crop (crop.jpg) or whole frame (frame.jpg) of one found object',
        params: Type.Object({ id: Num, image: Type.Union([Type.Literal('crop.jpg'), Type.Literal('frame.jpg')]) }),
        query: Type.Object({ token: Type.Optional(Type.String()) }),
        security: Auth.security({ token: true }),
    }, async (req, res) => {
        try {
            const image = req.params.image === 'crop.jpg' ? 'crop' : 'frame';
            await control.objectImage(await auth(req), req.params.id, image, res);
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.get('/vision/motions/:id/frame.jpg', {
        name: 'Video Analysis Motion Frame',
        group: 'Vision',
        params: Type.Object({ id: Num }),
        query: Type.Object({ token: Type.Optional(Type.String()) }),
        security: Auth.security({ token: true }),
    }, async (req, res) => {
        try {
            await control.motionFrame(await auth(req), req.params.id, res);
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.get('/vision/watchlist', {
        name: 'Video Analysis Watchlist',
        group: 'Vision',
        description: 'People, plates and objects that raise an alert when seen; OTS administrators only',
        res: Type.Object({ items: Type.Array(WatchEntry) }),
    }, async (req, res) => {
        try {
            res.json({ items: await control.watchlist(await auth(req)) });
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.post('/vision/watchlist', {
        name: 'Add Watchlist Entry',
        group: 'Vision',
        description: 'Watch a known person (person_id), a licence plate or an object word; the author is the OTS account',
        body: Type.Object({
            kind: Type.Union([Type.Literal('person'), Type.Literal('plate'), Type.Literal('object')]),
            person_id: Type.Optional(Type.Integer()),
            plate: Type.Optional(Type.String({ maxLength: 32 })),
            word: Type.Optional(Type.String({ maxLength: 64 })),
            label: Type.Optional(Type.String({ maxLength: 120 })),
        }),
        res: WatchEntry,
    }, async (req, res) => {
        try {
            res.json(await control.addWatch(await auth(req), req.body));
        } catch (err) {
            Err.respond(err, res);
        }
    });

    // Raw image body, not JSON: read straight from the request (up to 5 MB), headers go through.
    await schema.post('/vision/watchlist/photo', {
        name: 'Add Watchlist Photo',
        group: 'Vision',
        description: 'Raw JPEG or PNG body (up to 5 MB) with Content-Type and a percent-encoded UTF-8 X-Label header; creates a person to watch',
        res: WatchEntry,
    }, async (req, res) => {
        try {
            const credentials = await auth(req);
            const bytes = await readRawBody(req);
            const label = String(req.headers['x-label'] ?? '');
            res.json(await control.addWatchPhoto(credentials, bytes, String(req.headers['content-type'] ?? ''), label));
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.patch('/vision/watchlist/:id', {
        name: 'Update Watchlist Entry',
        group: 'Vision',
        params: Type.Object({ id: Num }),
        body: Type.Object({
            enabled: Type.Optional(Type.Boolean()),
            label: Type.Optional(Type.String({ maxLength: 120 })),
        }),
        res: WatchEntry,
    }, async (req, res) => {
        try {
            res.json(await control.patchWatch(await auth(req), req.params.id, req.body));
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.delete('/vision/watchlist/:id', {
        name: 'Delete Watchlist Entry',
        group: 'Vision',
        params: Type.Object({ id: Num }),
        res: Type.Object({ status: Type.Integer(), message: Type.String() }),
    }, async (req, res) => {
        try {
            await control.deleteWatch(await auth(req), req.params.id);
            res.json({ status: 200, message: 'Wpis usunięty z listy szukanych' });
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.get('/vision/watchlist/:id/thumb.jpg', {
        name: 'Watchlist Entry Thumbnail',
        group: 'Vision',
        params: Type.Object({ id: Num }),
        query: Type.Object({ token: Type.Optional(Type.String()) }),
        security: Auth.security({ token: true }),
    }, async (req, res) => {
        try {
            await control.watchThumb(await auth(req), req.params.id, res);
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.get('/vision/alerts', {
        name: 'Video Analysis Alerts',
        group: 'Vision',
        description: 'Watchlist, motion and count alerts after the given id; without after only the current last_id; with analysis only the alerts of that analysis (without after its newest 200)',
        query: Type.Object({
            after: Type.Optional(Type.String({ pattern: '^[0-9]{1,12}$' })),
            analysis: Type.Optional(Type.String({ pattern: '^[0-9]{1,12}$' })),
        }),
        res: Type.Object({
            alerts: Type.Array(Type.Object({
                id: Type.Integer(),
                kind: Type.String(),
                label: NullString,
                analysis_id: Type.Union([Type.Null(), Type.Integer()]),
                stream: NullString,
                at: NullString,
                sighting_id: Type.Union([Type.Null(), Type.Integer()]),
                from_recording: Type.Boolean(),
            })),
            last_id: Type.Integer(),
        }),
    }, async (req, res) => {
        try {
            res.json(await control.alerts(await auth(req), req.query.after, req.query.analysis));
        } catch (err) {
            Err.respond(err, res);
        }
    });
}
