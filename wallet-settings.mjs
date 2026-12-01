import {fileURLToPath} from 'node:url';
export const walletMerchant = 'GTT000001';
export const walletOrigin = 'https://merchant-test.gttgames.com';
export const walletHome = walletOrigin + '/test-wallet/';
export const walletPlayer = 'gtt-merchant-test-player';
export const walletPort = Number(process.env.MERCHANT_TEST_WALLET_PORT || 18121);
export const privatePort = Number(process.env.MERCHANT_TEST_WALLET_PRIVATE_PORT || 18122);
export const stateDir = fileURLToPath(new URL('./.state/',import.meta.url));
