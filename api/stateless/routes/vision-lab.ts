import { Type } from '@sinclair/typebox';
import { Num, Run, Template, TemplateBody, Side, Runs, Templates, Frames, LiveFrame, Compare } from '../lib/control/vision-lab-types.js';
import Schema from '@openaddresses/batch-schema';
import Err from '@openaddresses/batch-error';
import Auth from '../../common/auth.js';
import { authenticatedProfile } from '../../common/control/profile.js';
import type ConfigStateless from '../config.js';
import { VisionLabControl, labRunBody, labTemplateBody } from '../lib/control/vision-lab.js';

// taklab: vision lab (separate /lab page). OTS administrators only; OTS checks the role.
// Every field of a body is listed: batch-schema drops properties the schema does not name.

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
        res: Templates,
    }, async (req, res) => {
        try {
            res.json(await control.labTemplates(await auth(req)));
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
            res.json(await control.addLabTemplate(await auth(req), labTemplateBody(req.body)));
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
            res.json(await control.patchLabTemplate(await auth(req), req.params.id, labTemplateBody(req.body, true)));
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
            await control.deleteLabTemplate(await auth(req), req.params.id);
            res.json({ status: 200, message: 'Szablon usunięty' });
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.get('/vision/lab/runs', {
        name: 'List Vision Lab Runs',
        group: 'VisionLab',
        res: Runs,
    }, async (req, res) => {
        try {
            res.json(await control.labRuns(await auth(req)));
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
            res.json(await control.startLabRun(await auth(req), labRunBody(req.body)));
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
            res.json(await control.labRun(await auth(req), req.params.id));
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
            res.json(await control.stopLabRun(await auth(req), req.params.id));
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.get('/vision/lab/runs/:id/frames', {
        name: 'Vision Lab Run Frames',
        group: 'VisionLab',
        params: Type.Object({ id: Num }),
        query: Type.Object({ from_ms: Type.Optional(Type.Integer({ minimum: 0 })), to_ms: Type.Optional(Type.Integer({ minimum: 0 })) }),
        res: Frames,
    }, async (req, res) => {
        try {
            res.json(await control.labFrames(await auth(req), req.params.id, req.query.from_ms ?? 0, req.query.to_ms ?? 2 ** 31));
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.get('/vision/lab/runs/:id/live', {
        name: 'Vision Lab Run Live Frame',
        group: 'VisionLab',
        params: Type.Object({ id: Num }),
        res: LiveFrame,
    }, async (req, res) => {
        try {
            res.json(await control.labLive(await auth(req), req.params.id));
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.get('/vision/lab/compare', {
        name: 'Compare Vision Lab Runs',
        group: 'VisionLab',
        query: Type.Object({ a: Num, b: Num }),
        res: Compare,
    }, async (req, res) => {
        try {
            res.json(await control.labCompare(await auth(req), req.query.a, req.query.b));
        } catch (err) {
            Err.respond(err, res);
        }
    });
}
