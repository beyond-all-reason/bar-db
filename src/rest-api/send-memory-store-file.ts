import { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { promises as fs } from "fs";
import * as path from "path";

/**
 * Sends a JSON list written by MemoryStore, preferring its gzipped copy when the client accepts gzip.
 * fastify-static's sendFile handles ETag, Last-Modified and 304 responses.
 */
export async function sendMemoryStoreFile(app: FastifyInstance, request: FastifyRequest, reply: FastifyReply, dir: string, name: string) {
    try {
        await fs.access(path.join(dir, name));
    } catch {
        throw app.httpErrors.serviceUnavailable(`${name} has not been generated yet, try again later`);
    }

    reply.header("Content-Type", "application/json");
    reply.header("Vary", "Accept-Encoding");

    // MemoryStore writes name.gz before name, so it exists too
    if (/\bgzip\b/.test(String(request.headers["accept-encoding"] ?? ""))) {
        reply.header("Content-Encoding", "gzip");
        return reply.sendFile(`${name}.gz`, path.resolve(dir));
    }

    return reply.sendFile(name, path.resolve(dir));
}
