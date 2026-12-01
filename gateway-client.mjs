import {check, signedHeaders, ServiceError} from './lib/shared/core.js';
import {fetchBounded} from './lib/shared/http.js';

export async function gatewayPost(config, operation, payload) {
  const path = '/gtt/v1/games/' + operation;
  const body = JSON.stringify(payload);
  let response;
  try {
    response = await fetchBounded(config.gateway + path, {
      method: 'POST', headers: signedHeaders(config.merchant, config.secret, path, body), body, timeout: 15000,
    }, 2 * 1024 * 1024);
  } catch {
    throw new ServiceError('GATEWAY_UNREACHABLE', '网关连接失败或超时，请核对地址、网络及网关运行状态。', 502);
  }
  let result;
  try { result = JSON.parse(response.body); } catch { /* 后续按状态及响应结构提示。 */ }
  const status = response.status;
  if (status < 200 || status >= 300 || result?.error) {
    const code = String(result?.error?.code || 'GATEWAY_HTTP');
    const reason = String(result?.error?.message || '网关未返回成功的 GTT 响应');
    throw new ServiceError(code, operation + ' · HTTP ' + status + ' · ' + reason, status >= 400 ? status : 502);
  }
  check(result?.data && typeof result.data === 'object', 'GATEWAY_RESPONSE', '网关响应缺少 data。', 502);
  return result.data;
}

