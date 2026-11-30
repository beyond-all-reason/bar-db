import { Static, Type } from '@sinclair/typebox';
import { paginateQuerySchema } from './pagination';

export enum ReplayPreset {
    FFA = 'ffa',
    Team = 'team',
    Duel = 'duel',
}

export const replaysQuerySchema = paginateQuerySchema(Type.Object({
    limit: Type.Optional(Type.Integer({ maximum: 250 })),
    preset: Type.Optional(Type.Array(Type.Enum(ReplayPreset))),
    endedNormally: Type.Optional(Type.Boolean()),
    hasBots: Type.Optional(Type.Boolean()),
    tsRange: Type.Optional(
        Type.Tuple([
            Type.Number(),
            Type.Number()
        ])
    ),
    reported: Type.Optional(Type.Boolean()),
    players: Type.Optional(Type.Array(Type.String(), { maxItems: 10 })),
    maps: Type.Optional(Type.Array(Type.String(), { maxItems: 20 })),
    date: Type.Optional(
        Type.Union([
            Type.Tuple([
                Type.String({ format: "date" }),
                Type.String({ format: "date" })
            ]),
            Type.Tuple([
                Type.String({ format: "date" })
            ])
        ])
    ),
    durationRangeMins: Type.Optional(
        Type.Tuple([
            Type.Number(),
            Type.Number()
        ])
    ),
}));

export type ReplaysQueryType = Static<typeof replaysQuerySchema>;