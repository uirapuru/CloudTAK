import { Type } from '@sinclair/typebox';
import Schema from '@openaddresses/batch-schema';
import Err from '@openaddresses/batch-error';
import Auth from '../../common/auth.js';
import { authenticatedProfile } from '../../common/control/profile.js';
import type ConfigStateless from '../config.js';
import { VisionLabControl, labRunBody, labTemplateBody } from '../lib/control/vision-lab.js';

// taklab: vision lab (separate /lab page). OTS administrators only; OTS checks the role.
// Every field of a body is listed: batch-schema drops properties the schema does not name.

const Num = Type.String({ pattern: '^[0-9]{1,9}$' });
const Obj = Type.Record(Type.String(), Type.Any());
const NullString = Type.Union([Type.Null(), Type.String()]);

const Side = Type.Object({
    engine: Type.Union([Type.Literal('worker'), Type.Literal('inference')]),
    template: Type.Optional(Type.String({ maxLength: 64 })),
    template_id: Type.Optional(Type.Integer()),
    params: Type.Optional(Obj),
});

const Run = Type.Object({
    id: Type.Integer(),
    source_kind: Type.Union([Type.Literal('recording'), Type.Literal('live')]),
    source: Obj,
    engine: Type.String(),
    template: Obj,
    params: Obj,
    pair_id: Type.Union([Type.Null(), Type.Integer()]),
    side: NullString,
    state: Type.String(),
    error: NullString,
    created_at: NullString,
    started_at: NullString,
    finished_at: NullString,
    metrics: Obj,
    created_by: Type.String(),
    notice: Type.Optional(Type.Any()),
});

const Template = Type.Object({
    id: Type.Integer(),
    engine: Type.String(),
    name: Type.String(),
    description: Type.String(),
    definition: Obj,
    params_schema: Obj,
    builtin: Type.Boolean(),
    created_by: Type.String(),
    created_at: NullString,
});

const TemplateBody = Type.Object({
    name: Type.Optional(Type.String({ maxLength: 80 })),
    description: Type.Optional(Type.String({ maxLength: 500 })),
    definition: Type.Optional(Obj),
    params_schema: Type.Optional(Obj),
});

const Box = Type.Object({
    x: Type.Number(), y: Type.Number(), w: Type.Number(), h: Type.Number(),
    class: Type.String(), confidence: Type.Number(), track: Type.Union([Type.Null(), Type.Integer()]),
});
const Frame = Type.Object({ t_ms: Type.Integer(), boxes: Type.Array(Box), engine_ms: Type.Union([Type.Null(), Type.Number()]) });

export default async function router(schema: Schema, config: ConfigStateless) {
    const control = new VisionLabControl(() => process.env.RECORDINGS_OTS_URL || config.server?.api || null);

    async function auth(req: Parameters<typeof Auth.as_user>[1]) {
        const user = await Auth.as_user(config, req);
        return (await authenticatedProfile(config, user.email)).auth;
    }

    await schema.get('/vision/lab/templates', {
        name: 'Vision Lab Templates',
        group: 'VisionLab',
        description: 'Lab templates of the environment (built-in and added) and the worker template catalogue',
        res: Type.Object({ templates: Type.Array(Template), worker_templates: Type.Array(Obj) }),
    }, async (req, res) => {
        try {
            res.json(await control.templates(await auth(req)));
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.post('/vision/lab/templates', {
        name: 'Add Vision Lab Template',
        group: 'VisionLab',
        description: 'Workflow JSON for the inference engine; the service accepts only allowed blocks and installed models',
        body: TemplateBody,
        res: Template,
    }, async (req, res) => {
        try {
            res.json(await control.addTemplate(await auth(req), labTemplateBody(req.body)));
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.patch('/vision/lab/templates/:id', {
        name: 'Update Vision Lab Template',
        group: 'VisionLab',
        params: Type.Object({ id: Num }),
        body: TemplateBody,
        res: Template,
    }, async (req, res) => {
        try {
            res.json(await control.patchTemplate(await auth(req), req.params.id, labTemplateBody(req.body, true)));
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.delete('/vision/lab/templates/:id', {
        name: 'Delete Vision Lab Template',
        group: 'VisionLab',
        params: Type.Object({ id: Num }),
        res: Type.Object({ status: Type.Integer(), message: Type.String() }),
    }, async (req, res) => {
        try {
            await control.deleteTemplate(await auth(req), req.params.id);
            res.json({ status: 200, message: 'Szablon usunięty' });
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.get('/vision/lab/runs', {
        name: 'List Vision Lab Runs',
        group: 'VisionLab',
        res: Type.Object({ runs: Type.Array(Run), notice: Type.Any() }),
    }, async (req, res) => {
        try {
            res.json(await control.runs(await auth(req)));
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.post('/vision/lab/runs', {
        name: 'Start Vision Lab Run',
        group: 'VisionLab',
        description: 'One template or two side by side (A and B) on one recording or live stream',
        body: Type.Object({
            source: Type.Object({
                kind: Type.Union([Type.Literal('recording'), Type.Literal('live')]),
                recording_id: Type.Optional(Type.String({ maxLength: 64 })),
                path: Type.Optional(Type.String({ maxLength: 256 })),
            }),
            a: Side,
            b: Type.Optional(Type.Union([Type.Null(), Side])),
            duration_s: Type.Optional(Type.Integer({ minimum: 10, maximum: 1800 })),
        }),
        res: Type.Object({ runs: Type.Array(Run) }),
    }, async (req, res) => {
        try {
            res.json(await control.startRun(await auth(req), labRunBody(req.body)));
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.get('/vision/lab/runs/:id', {
        name: 'Get Vision Lab Run',
        group: 'VisionLab',
        params: Type.Object({ id: Num }),
        res: Run,
    }, async (req, res) => {
        try {
            res.json(await control.run(await auth(req), req.params.id));
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.post('/vision/lab/runs/:id/stop', {
        name: 'Stop Vision Lab Run',
        group: 'VisionLab',
        params: Type.Object({ id: Num }),
        res: Run,
    }, async (req, res) => {
        try {
            res.json(await control.stopRun(await auth(req), req.params.id));
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.get('/vision/lab/runs/:id/frames', {
        name: 'Vision Lab Run Frames',
        group: 'VisionLab',
        params: Type.Object({ id: Num }),
        query: Type.Object({ from_ms: Type.Optional(Type.Integer({ minimum: 0 })), to_ms: Type.Optional(Type.Integer({ minimum: 0 })) }),
        res: Type.Object({ frames: Type.Array(Frame) }),
    }, async (req, res) => {
        try {
            res.json(await control.frames(await auth(req), req.params.id, req.query.from_ms ?? 0, req.query.to_ms ?? 2 ** 31));
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.get('/vision/lab/runs/:id/live', {
        name: 'Vision Lab Run Live Frame',
        group: 'VisionLab',
        params: Type.Object({ id: Num }),
        res: Type.Object({ running: Type.Boolean(), state: Type.String(), frame: Type.Union([Type.Null(), Frame]) }),
    }, async (req, res) => {
        try {
            res.json(await control.live(await auth(req), req.params.id));
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.get('/vision/lab/compare', {
        name: 'Compare Vision Lab Runs',
        group: 'VisionLab',
        query: Type.Object({ a: Num, b: Num }),
        res: Type.Object({ a: Obj, b: Obj, classes: Obj }),
    }, async (req, res) => {
        try {
            res.json(await control.compare(await auth(req), req.query.a, req.query.b));
        } catch (err) {
            Err.respond(err, res);
        }
    });
}
