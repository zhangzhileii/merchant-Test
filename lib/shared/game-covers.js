import { createHash } from "node:crypto";
import { lstatSync, realpathSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const ui = fileURLToPath(new URL("../../frontend/game-covers/", import.meta.url));
const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const gameCode = /^[a-z0-9][a-z0-9_-]{0,120}$/;
const brandCode = /^[A-Z0-9][A-Z0-9_-]{0,31}$/;
export function createPlatformCovers(publishedRoot) {
    const dynamic = resolve(publishedRoot || join(ui, "images"));
    function image(code, brand = false) {
        if (typeof code !== "string" || !(brand ? brandCode : gameCode).test(code))
            return null;
        for (const root of brand ? [join(dynamic, "brands")] : [dynamic, join(ui, "images")]) {
            const file = join(root, code + ".png");
            const info = lstatSync(file, { throwIfNoEntry: false });
            if (info?.isFile() && info.size > 32 && info.size <= 12 * 1024 * 1024 &&
                relative(realpathSync(root), realpathSync(file)) === code + ".png")
                return file;
        }
        return null;
    }
    return {
        forGame(code, brand) {
            const logo_url = image(code) ? "/game-covers/" + code + ".png" : null;
            const brand_logo_url = !logo_url && image(brand, true) ? "/game-covers/brands/" + brand + ".png" : null;
            return { logo_url, brand_logo_url };
        },
        async serve(request, response, path) {
            if (!path.startsWith("/game-covers/"))
                return false;
            const name = path.slice("/game-covers/".length);
            const asset = name === "game-cover.js" || name === "game-cover.css";
            const brand = name.startsWith("brands/");
            const file = asset ? join(ui, name) : name.endsWith(".png") ? image(name.slice(brand ? 7 : 0, -4), brand) : null;
            if (!file) {
                response.writeHead(404, { "Cache-Control": "no-store" }).end();
                return true;
            }
            const bytes = await readFile(file);
            if (!asset && (!bytes.subarray(0, 8).equals(png) || bytes[28] !== 1)) {
                response.writeHead(404, { "Cache-Control": "no-store" }).end();
                return true;
            }
            const etag = '"' + createHash("sha256").update(bytes).digest("hex") + '"';
            const headers = { "ETag": etag, "Cache-Control": "private, no-cache", "X-Content-Type-Options": "nosniff" };
            if (request.headers["if-none-match"] === etag)
                response.writeHead(304, headers).end();
            else
                response.writeHead(200, { ...headers, "Content-Length": bytes.length,
                    "Content-Type": asset ? name.endsWith(".js") ? "text/javascript; charset=utf-8" : "text/css; charset=utf-8" : "image/png" }).end(bytes);
            return true;
        },
    };
}
