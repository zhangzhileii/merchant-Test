# GTT 商户接入测试

本服务在商户侧签名调用 GTT 网关，供开发人员核对授权目录、钱包玩家和游戏启动地址。页面默认监听本机 `127.0.0.1:18120`，可连接远程 HTTPS 测试网关。

## 启动

安装 Node.js 24.17 或更高版本，在本仓库执行以下命令。

```sh
npm ci
npm start
```

在浏览器打开 <http://127.0.0.1:18120/>。如需更换端口，可以在本目录的私有 `.env` 中设置 `MERCHANT_TEST_PORT`。

## 联调步骤

1. 填写 GTT 网关地址、商户号和后台发放的密钥，点击“连接并加载目录”。服务向 `POST /gtt/v1/games/list` 发送带时间戳、随机 nonce 和 HMAC-SHA256 签名的请求。页面按网关实际返回的数字 ID 展示游戏。
2. 填写商户钱包中已存在的玩家 ID，选择客户端语言。商户已启用预派彩且玩家尚未绑定时，填写对应的外部账号。
3. 按厂牌筛选或按中英文名称、编号、代码搜索，点击游戏卡片。服务调用 `POST /gtt/v1/games/launch`，由网关校验开放状态并回调该商户已登记的钱包。
4. 核对游戏编号、玩家、钱包余额和到期时间。点击“复制地址”交给同环境的测试浏览器，或点击“打开游戏”进入原客户端。启动地址含短期会话凭据，接收端需要能够访问地址中的游戏域名。

密钥在连接成功后从输入框清空。服务端在内存中保存本次连接，空闲两小时失效。“更换商户”会释放当前连接。刷新页面后需重新连接。

网关、商户号、商户密钥、玩家 ID、外部账号和搜索框均支持下拉历史。可点击右侧箭头，或用上下方向键和回车选择。每项最多保留最近 12 条，语言和厂牌会记住上次选择。浏览器按网关区分商户，按网关与商户区分玩家、密钥、外部账号及游戏筛选记录。手动连接成功后，密钥以 AES-GCM 密文写入 localStorage，解密材料存放在当前系统用户的 `.gtt/merchant-test/history.key`。清理站点数据可移除该浏览器的记录。游戏地址带有会话令牌，仅展示在当前页面。

## 线上模拟钱包

工作台的“玩家钱包”入口指向商户测试站的共享钱包页面。已配置本机商户后台登录文件时，也可以直接加载线上测试商户。下列命令用于运行和登记独立的回调钱包。

1. 在私有 `.env` 设置 `MERCHANT_TEST_PG_SOURCE`，指向本机隔离 PostgreSQL 测试连接 JSON，设置下文所述的线上测试商户登录资料。在 `merchant-Test` 执行 `npm run wallet`。服务运行仓库自带的模拟钱包及版本化迁移，使用独立 schema `merchant_test_online_wallet`。玩家 `gtt-merchant-test-player` 首次初始化为 2000.0000 USD，再次启动保留余额。
2. 使用 HTTPS 反向代理或 Cloudflare Tunnel 对接回环端口 18121。例如执行 `cloudflared tunnel --no-autoupdate --protocol http2 --edge-ip-version 4 --metrics 127.0.0.1:0 --url http://127.0.0.1:18121`。公开路径为健康检查与六个 HMAC 签名接口，18120 为本机工作台，18122 为钱包内部服务。
3. 在 `merchant-Test` 执行 `npm run wallet:register -- https://实际公网域名`。程序比对本机和公网服务实例、查询测试玩家签名余额，再用商户后台版本号保存默认钱包地址，回读确认后更新工作台入口。只接管占位地址或此前由本机登记的地址。临时隧道重开后须用新地址重新登记，然后刷新联调台。

## 共享钱包服务

需要自建共享钱包时，配置 MERCHANT_TEST_WALLET_DATA（私有数据目录）、MERCHANT_TEST_WALLET_PROFILE（含 merchant、gateway、currency、minor_unit、secret 的私有测试商户 JSON）和 MERCHANT_TEST_PG_SOURCE，再运行 `npm run wallet:shared`。服务默认监听本机 18123，以 `/test-wallet/` 提供商户会话授权和玩家查询页面，以 `/wallet/v1/` 提供签名回调。商户门户和反向代理需由对应环境提供。

## 本机测试配置与封面

要在本机工作台使用公网测试商户，在私有 `.env` 中将 `MERCHANT_TEST_ONLINE_LOGIN` 指向该商户已有的私有登录 JSON（字段为 `url`、`username`、`password`）。重启后点击“接入线上测试商户”。服务端向 `merchant-test.gttgames.com` 登录，核对接入文档指定的 `api-test.gttgames.com`，读取本商户当前签名密钥并退出后台会话。页面只展示签名目录中实际返回的游戏，启动游戏需填写线上测试钱包已有的玩家 ID。

可在本目录的私有 `.env` 设置 `MERCHANT_TEST_LOCAL_CONFIG`，指向正在运行的本机开发网关配置 JSON 的绝对路径。同目录需要有该测试商户的 `merchant-demo-bootstrap.json`。服务核对开发环境、回环网关地址及商户号后，页面提供“使用本机测试商户”。密钥重置后可直接使用新的密钥手动连接。

默认封面随仓库保存在 frontend/game-covers/images，可用 MERCHANT_TEST_COVERS 指定优先读取的封面目录。文件以游戏代码命名（`<游戏代码>.png`），使用 Adam7 PNG。中英文名称回退数据保存在 catalog-data.json，游戏授权、编号和可启动状态以已连接网关返回的目录为准。

## 按失败环节定位

| 现象 | 核对内容 |
| --- | --- |
| 目录返回 `AUTH_INVALID` | 网关环境、商户号和当前生效密钥是否配套 |
| 目录成功但缺少游戏 | 商户授权、平台开放状态和钱包精度 |
| 获取地址时报钱包或玩家错误 | 玩家是否存在，网关能否访问商户登记的钱包回调，双方签名密钥是否一致 |
| 已取得链接，打开时报 `GAME_UNAVAILABLE` | 对应游戏的激活版本、计算服务及网关到游戏服务的连接 |
