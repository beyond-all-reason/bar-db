import { randomBytes } from "crypto";
import { promises as fs } from "fs";
import Redis from "ioredis";
import * as path from "path";
import { promisify } from "util";
import { gzip } from "zlib";

import { Database } from "~/database";

const gzipAsync = promisify(gzip);

export class MemoryStore {
    protected db: Database;
    protected redis: Redis;
    protected dir: string;

    constructor(db: Database, redisOpts: { host: string; port: number }, dir: string) {
        this.db = db;
        this.redis = new Redis({
            host: redisOpts.host,
            port: redisOpts.port,
            retryStrategy: (times) => {
                throw "Could not connect to Redis";
            },
        });
        this.dir = dir;
    }

    public async init() {
        await fs.mkdir(this.dir, { recursive: true });
        await this.saveUsersToMemory();
        await this.saveMapsToMemory();
    }

    public async get(key: string) {
        return await this.redis.get(key);
    }

    public async saveUsersToMemory() {
        console.time("save users to memory");

        const results = await this.db.schema.user.findAll({
            raw: true,
            attributes: ["id", "username", "countryCode"],
            order: [["username", "ASC"]],
        });

        const usersJson = JSON.stringify(results);
        await this.redis.set("users", usersJson);
        await this.writeJsonFile("users.json", usersJson);

        console.timeEnd("save users to memory");
    }

    public async saveMapsToMemory() {
        console.time("save maps to memory");

        const results = await this.db.schema.map.findAll({
            raw: true,
            attributes: ["id", "scriptName", "fileName"],
        });

        const mapsJson = JSON.stringify(results);
        await this.redis.set("maps", mapsJson);
        await this.writeJsonFile("maps.json", mapsJson);

        console.timeEnd("save maps to memory");
    }

    /** Writes name.gz, then name (so name.gz exists whenever name does), for /cached-* and nginx's gzip_static */
    protected async writeJsonFile(name: string, json: string) {
        await this.writeFileAtomic(`${name}.gz`, await gzipAsync(json));
        await this.writeFileAtomic(name, json);
    }

    /** Writes to a temporary file and renames it over the target, so readers never see a partially written file */
    protected async writeFileAtomic(name: string, data: string | Buffer) {
        const filePath = path.join(this.dir, name);
        const tmpPath = `${filePath}.${randomBytes(6).toString("hex")}.tmp`;
        await fs.writeFile(tmpPath, data);
        await fs.rename(tmpPath, filePath);
    }
}
