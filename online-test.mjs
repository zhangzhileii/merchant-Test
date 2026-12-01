import { readFile } from 'node:fs/promises';
import { check, ServiceError } from './lib/shared/core.js';

export const onlineGateway = 'https://api-test.gttgames.com';
const portal = 'https://merchant-test.gttgames.com';

// 现有的商户登录资料仅用于其所属测试后台。会话与签名密钥都保存在内存中。
export async function withOnlineMerchant(action) {
  const file = process.env.MERCHANT_TEST_ONLINE_LOGIN;
  check(file, 'ONLINE_PROFILE', '尚未配置线上测试商户。');
  let login;
  try { login = JSON.parse(await readFile(file, 'utf8')); } catch {
    throw new ServiceError('ONLINE_PROFILE', '无法读取线上测试商户的登录配置。', 400);
  }
  check(login.url === portal + '/' || login.url === portal, 'ONLINE_PORTAL', '商户登录地址与线上测试后台不匹配。');
  check(typeof login.username === 'string' && login.username && typeof login.password === 'string' && login.password,
    'ONLINE_PROFILE', '商户登录配置缺少账号或密码。');
  let cookie = '', csrf = '';
  async function request(path, payload = {}) {
    let response, result;
    try {
      response = await fetch(portal + '/api/merchant/' + path, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
        headers: { 'Content-Type': 'application/json', Origin: portal, Cookie: cookie, 'X-GTT-CSRF': csrf },
        body: JSON.stringify(payload),
      });
      result = await response.json();
    } catch { throw new ServiceError('ONLINE_PORTAL_UNAVAILABLE', '线上测试商户后台不可达或响应无效。', 502); }
    check(response.ok && result?.data && !result.error, result?.error?.code || 'ONLINE_PORTAL_ERROR',
      '线上测试商户后台 ' + path + ' 返回 HTTP ' + response.status, response.ok ? 502 : response.status);
    if (path === 'login') {
      cookie = response.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
      csrf = result.data.csrf_token;
      check(cookie && csrf, 'ONLINE_PORTAL_SESSION', '线上测试后台登录响应缺少会话。', 502);
    }
    return result.data;
  }
  try {
    await request('login', { username: login.username, password: login.password });
    const [list, docs] = await Promise.all([request('merchants/list'), request('integration/docs')]);
    check(docs.gateway_origin === onlineGateway && list.merchants?.length === 1,
      'ONLINE_PROFILE_MISMATCH', '后台返回的网关或商户范围与线上测试配置不符。', 409);
    const merchant = list.merchants[0];
    return await action(merchant, request);
  } finally {
    if (cookie) await request('logout').catch(() => {});
  }
}

export function onlineProfile() {
  return withOnlineMerchant(async (merchant, request) => {
    const { keys } = await request('merchants/signing/view', { id: merchant.id });
    return { gateway:onlineGateway, merchant:merchant.id, secret:keys.merchant_secret, currency:merchant.currency, minor_unit:merchant.minor_unit };
  });
}
