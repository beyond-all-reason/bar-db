import {FastifyPluginCallback} from "fastify";
import {AndOperator, FindAndCountOptions, Op, OrOperator, Sequelize, WhereAttributeHash} from "sequelize";

import {DBSchema} from "~/model/db";
import {PaginateReplyType} from "~/model/rest-api/pagination";
import {replaysQuerySchema, ReplaysQueryType} from "~/model/rest-api/replays";
import {PluginOptions} from "~/rest-api";
import {isTuple} from "~/utils/tuple-check";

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
                computeTotalResults,
            } = request.query;

            const demoWhere: WhereAttributeHash<DBSchema.Demo.Schema> | AndOperator<DBSchema.Demo.Schema> | OrOperator<DBSchema.Demo.Schema> = {};
            const mapWhere: WhereAttributeHash<DBSchema.SpringMap.Schema> | AndOperator<DBSchema.SpringMap.Schema> | OrOperator<DBSchema.SpringMap.Schema> = {};

            if (preset !== undefined) {
                demoWhere.preset = preset;
            }

            if (endedNormally !== undefined) {
                demoWhere.gameEndedNormally = endedNormally;
            }

            if (hasBots !== undefined) {
                demoWhere.hasBots = hasBots;
            }

            if (reported !== undefined) {
                demoWhere.reported = reported;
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

            const demoIds: Array<string[] | ReturnType<typeof Sequelize.literal>> = [];

            if (tsRange) {
                const tsRangeDemoIds = await getTrueSkillDemoIds(tsRange[0], tsRange[1]);
                demoIds.push(tsRangeDemoIds);
            }

            if (players) {
                const playerDemoIds = await playerDemoIdsSubquery(players);
                demoIds.push(playerDemoIds);
            }

            if (demoIds.length) {
                demoWhere.id = {
                    [Op.and]: demoIds.map((ids) => {
                        return {[Op.in]: ids};
                    })
                };
            }

            if (maps) {
                mapWhere.scriptName = {[Op.or]: maps};
            }

            const query: FindAndCountOptions<DBSchema.Demo.Schema> = {
                offset: (page - 1) * limit,
                limit,
                attributes: ["id", "startTime", "durationMs"],
                distinct: true,
                where: demoWhere,
                order: [["startTime", "DESC"]],
                include: [
                    {
                        model: db.schema.map,
                        attributes: ["fileName", "scriptName"],
                        where: mapWhere,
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
                let data, totalResults;
                if (computeTotalResults) {
                    ({count: totalResults, rows: data} = await db.schema.demo.findAndCountAll(query));
                } else {
                    data = await db.schema.demo.findAll(query);
                    totalResults = -1;
                }
                return {totalResults, page, limit, data};
            } catch (err) {
                console.log(err);
                throw err;
            }
        }
    });

    async function getTrueSkillDemoIds(trueSkillMin: number, trueSkillMax: number) {
        const foundDemos = await db.schema.demo.findAll({
            attributes: ["id"],
            include: [{
                model: db.schema.allyTeam,
                attributes: [],
                include: [{
                    model: db.schema.player,
                    attributes: []
                }]
            }],
            group: ["Demo.id"],
            having: Sequelize.literal(`COUNT(*) = COUNT(CASE WHEN "AllyTeams->Players"."trueSkill" BETWEEN ${trueSkillMin} AND ${trueSkillMax} THEN 1 END)`)
        });

        return foundDemos.map(demo => demo.id);
    }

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
