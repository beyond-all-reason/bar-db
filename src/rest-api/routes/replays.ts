import {FastifyPluginCallback} from "fastify";
import {FindOptions, Op, Sequelize, WhereAttributeHash} from "sequelize";

import {DBSchema} from "~/model/db";
import {PaginateReplyType} from "~/model/rest-api/pagination";
import {replaysQuerySchema, ReplaysQueryType} from "~/model/rest-api/replays";
import {PluginOptions} from "~/rest-api";
import {isTuple} from "~/utils/tuple-check";

const MAX_OFFSET = 10000;

const plugin: FastifyPluginCallback<PluginOptions> = async function (app, {db, schemaManager}) {
    app.route<{ Querystring: ReplaysQueryType; Reply: PaginateReplyType<DBSchema.Demo.Schema> }>({
        method: "GET",
        url: "/replays",
        schema: {
            querystring: replaysQuerySchema,
            response: {
                //200: paginateReplySchema(demoSchema)
            }
        },
        handler: async (request, reply) => {
            const {
                page,
                limit,
                preset,
                endedNormally,
                hasBots,
                date: dateRangeStr,
                durationRangeMins,
                maps, players,
                reported,
                tsRange,
            } = request.query;

            // OFFSET makes Postgres read and discard every row before the page, so deep pages get slow
            if ((page - 1) * limit >= MAX_OFFSET) {
                throw app.httpErrors.badRequest(`Only the first ${MAX_OFFSET} results can be paged through, use the date filter to narrow down the search`);
            }

            // Unsupported filters are rejected, not ignored, so clients sending them notice instead of getting unfiltered results
            if (tsRange !== undefined) {
                throw app.httpErrors.badRequest("tsRange filter is no longer supported");
            }

            if (reported !== undefined) {
                throw app.httpErrors.badRequest("reported filter is no longer supported");
            }

            const demoWhere: WhereAttributeHash<DBSchema.Demo.Instance> = {};

            if (preset !== undefined) {
                demoWhere.preset = preset;
            }

            if (endedNormally !== undefined) {
                demoWhere.gameEndedNormally = endedNormally;
            }

            if (hasBots !== undefined) {
                demoWhere.hasBots = hasBots;
            }

            const dateRange = dateRangeStr?.map(str => new Date(str)).sort((a, b) => a.valueOf() - b.valueOf());
            if (dateRange) {
                if (dateRange?.length === 1) {
                    const sameDay = new Date(dateRange[0].getTime());
                    sameDay.setDate(sameDay.getDate() + 1);
                    dateRange.push(sameDay);
                }
                if (isTuple(dateRange)) {
                    demoWhere.startTime = {[Op.between]: dateRange};
                }
            }

            if (durationRangeMins) {
                const durationRangeMs = durationRangeMins.map(min => min * 1000 * 60);
                if (isTuple(durationRangeMs)) {
                    demoWhere.durationMs = {[Op.between]: durationRangeMs};
                }
            }

            if (players) {
                demoWhere.id = {[Op.in]: await playerDemoIdsSubquery(players)};
            }

            if (maps) {
                // Constant map ids let Postgres use the (mapId, startTime) index for rare maps, which a condition on the
                // joined Maps row doesn't
                const mapIds = (await db.schema.map.findAll({
                    attributes: ["id"],
                    where: {
                        scriptName: {
                            [Op.in]: maps
                        }
                    },
                    raw: true
                })).map(map => map.id);

                demoWhere.mapId = {[Op.in]: mapIds};
            }

            const query: FindOptions<DBSchema.Demo.Schema> = {
                offset: (page - 1) * limit,
                limit,
                attributes: ["id", "startTime", "durationMs"],
                where: demoWhere,
                order: [["startTime", "DESC"]],
                include: [
                    {
                        model: db.schema.map,
                        attributes: ["fileName", "scriptName"],
                        required: true,
                    },
                    {
                        model: db.schema.allyTeam, // TODO: only include total player counts instead of objects
                        attributes: ["winningTeam"],
                        separate: true,
                        include: [
                            {
                                model: db.schema.player,
                                attributes: ["name"],
                                subQuery: false,
                                separate: true,
                            },
                            {
                                model: db.schema.ai,
                                attributes: ["shortName"],
                                subQuery: false,
                                separate: true,
                            }
                        ],
                        required: true,
                    }
                ],
            };

            try {
                const data = await db.schema.demo.findAll(query);
                // Counting all matches is too slow on large result sets, so the total is never computed
                return {totalResults: -1, page, limit, data};
            } catch (err) {
                console.log(err);
                // 57014 = query_canceled, raised when the statement_timeout is hit
                if ((err as { parent?: { code?: string } }).parent?.code === "57014") {
                    throw app.httpErrors.serviceUnavailable("Search took too long, try narrowing it down");
                }
                throw err;
            }
        }
    });

    async function playerDemoIdsSubquery(players: string[]) {
        const users = await db.schema.user.findAll({
            attributes: ["id"],
            where: {
                username: {
                    [Op.in]: players
                }
            },
            raw: true
        });
        const userIds = Array.from(new Set(users.map(user => user.id)));

        if (userIds.length === 0) {
            return [];
        }

        if (!userIds.every(id => Number.isInteger(id))) {
            throw new Error("Unexpected non-integer user id");
        }

        // A subquery, so the matching demo ids stay in Postgres
        return Sequelize.literal(`(
            SELECT "PlayerFilterAllyTeams"."demoId"
            FROM "AllyTeams" AS "PlayerFilterAllyTeams"
            INNER JOIN "Players" AS "PlayerFilterPlayers" ON "PlayerFilterAllyTeams"."id" = "PlayerFilterPlayers"."allyTeamId"
            WHERE "PlayerFilterPlayers"."userId" IN (${userIds.join(", ")})
            GROUP BY "PlayerFilterAllyTeams"."demoId"
            HAVING COUNT(*) >= ${players.length}
        )`);
    }
};

export default plugin;
