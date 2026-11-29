import { Type, type Static } from '@sinclair/typebox';

// taklab: vision lab response shapes (routes/vision-lab.ts). Every field listed:
// batch-schema drops properties the schema does not name.

export const Num = Type.String({ pattern: '^[0-9]{1,9}$' });
export const Obj = Type.Record(Type.String(), Type.Any());
export const NullString = Type.Union([Type.Null(), Type.String()]);

export const Side = Type.Object({
    engine: Type.Union([Type.Literal('worker'), Type.Literal('inference')]),
    template: Type.Optional(Type.String({ maxLength: 64 })),
    template_id: Type.Optional(Type.Integer()),
    params: Type.Optional(Obj),
});

export const Run = Type.Object({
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

export const Template = Type.Object({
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

export const TemplateBody = Type.Object({
    name: Type.Optional(Type.String({ maxLength: 80 })),
    description: Type.Optional(Type.String({ maxLength: 500 })),
    definition: Type.Optional(Obj),
    params_schema: Type.Optional(Obj),
});

export const Box = Type.Object({
    x: Type.Number(), y: Type.Number(), w: Type.Number(), h: Type.Number(),
    class: Type.String(), confidence: Type.Number(), track: Type.Union([Type.Null(), Type.Integer()]),
});
export const Frame = Type.Object({ t_ms: Type.Integer(), boxes: Type.Array(Box), engine_ms: Type.Union([Type.Null(), Type.Number()]) });

export const Runs = Type.Object({ runs: Type.Array(Run), notice: Type.Any() });
export const Templates = Type.Object({ templates: Type.Array(Template), worker_templates: Type.Array(Obj) });
export const Frames = Type.Object({ frames: Type.Array(Frame) });
export const LiveFrame = Type.Object({ running: Type.Boolean(), state: Type.String(), frame: Type.Union([Type.Null(), Frame]) });
export const Compare = Type.Object({ a: Obj, b: Obj, classes: Obj });

export type LabRunOut = Static<typeof Run>;
export type LabTemplateOut = Static<typeof Template>;
export type LabRunsOut = Static<typeof Runs>;
export type LabTemplatesOut = Static<typeof Templates>;
export type LabFramesOut = Static<typeof Frames>;
export type LabLiveOut = Static<typeof LiveFrame>;
export type LabCompareOut = Static<typeof Compare>;
