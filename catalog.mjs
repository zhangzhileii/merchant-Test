import { readFileSync } from 'node:fs';
import { createPlatformCovers } from './lib/shared/game-covers.js';

const catalog = JSON.parse(readFileSync(new URL('./catalog-data.json', import.meta.url), 'utf8'));
const covers = createPlatformCovers(process.env.MERCHANT_TEST_COVERS);

export function fpCatalogCodes() {
  return new Set(catalog.fp);
}

export function gameNamesByCode(code, title = '') {
  const entry = Object.hasOwn(catalog.names, code) && catalog.names[code];
  if (entry) return { title_zh: entry[0], title_en: entry[1] };
  return /[\u3400-\u9fff]/.test(title) ? { title_zh: title, title_en: '' } : { title_zh: '', title_en: title };
}

export function presentCatalog(games) {
  return games.map(game => {
    const names = gameNamesByCode(game.code, game.title);
    return {
      id: game.id, code: game.code, brand: game.brand || '未标注厂牌',
      title: game.title || game.code || String(game.id),
      zh: game.title_zh || names.title_zh, en: game.title_en || names.title_en,
      cover: covers.forGame(game.code, game.brand).logo_url,
    };
  });
}

export async function serveCover(req, res, path) {
  if (/^\/game-covers\/[a-z0-9_-]+\.png$/.test(path)) return covers.serve(req, res, path);
  return false;
}
