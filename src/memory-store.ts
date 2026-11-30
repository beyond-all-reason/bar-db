import { randomBytes } from "crypto";
import { promises as fs } from "fs";
import * as path from "path";
import { promisify } from "util";
import { gzip } from "zlib";

import { Database } from "~/database";

const gzipAsync = promisify(gzip);

export class MemoryStore {
    protected db: Database;
    protected dir: string;

    constructor(db: Database, dir: string) {
        this.db = db;
        this.dir = dir;
    }

    public async init() {
        await fs.mkdir(this.dir, { recursive: true });
        await this.saveUsersToMemory();
        await this.saveMapsToMemory();
    }

    public async saveUsersToMemory() {
        console.time("save users to memory");

        const results = await this.db.schema.user.findAll({
            raw: true,
            attributes: ["id", "username", "countryCode"],
            order: [["username", "ASC"]],
        });

        await this.writeJsonFile("users.json", JSON.stringify(results));

        console.timeEnd("save users to memory");
    }

    public async saveMapsToMemory() {
        console.time("save maps to memory");

        const results = await this.db.schema.map.findAll({
            raw: true,
            attributes: ["id", "scriptName", "fileName"],
        });

        await this.writeJsonFile("maps.json", JSON.stringify(results));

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
