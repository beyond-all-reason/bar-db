import { FastifyPluginCallback } from "fastify";

import { PluginOptions } from "~/rest-api";
import { sendMemoryStoreFile } from "~/rest-api/send-memory-store-file";

const plugin: FastifyPluginCallback<PluginOptions> = async function(app, { config }) {
    app.route({
        method: "GET",
        url: "/cached-maps",
        handler: async (request, reply) => {
            return sendMemoryStoreFile(app, request, reply, config.memoryStoreDir, "maps.json");
        },
    });
};

export default plugin;