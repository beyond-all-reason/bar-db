import { FastifyPluginCallback } from "fastify";

import { PluginOptions } from "~/rest-api";
import { sendMemoryStoreFile } from "~/rest-api/send-memory-store-file";

const plugin: FastifyPluginCallback<PluginOptions> = async function(app, { config }) {
    app.route({
        method: "GET",
        url: "/cached-users",
        handler: async (request, reply) => {
            return sendMemoryStoreFile(app, request, reply, config.memoryStoreDir, "users.json");
        },
    });
};

export default plugin;