# 商户接入测试工作台

## 测试人员怎么用

## 测试人员启动

安装 Node.js 24.17 或更高版本。测试人员分发包解压后，双击 `start.cmd` 或在解压目录执行 `npm start`。使用本仓库源码时执行 `npm ci` 和 `npm start`。打开 <http://127.0.0.1:18120/>。

1. 点击“接入线上测试商户”。首次接入会打开公司测试钱包授权页。使用测试商户管理员或运营账号登录商户后台，再回到授权页点击“连接此工作台”。该授权最长两小时，退出商户后台后失效。
2. 填写自己的钱包玩家 ID，例如 `qa-lin-01`，再点击游戏封面获取地址。新玩家首次收到网关的有效签名余额查询时初始化为 **2000.0000 USD 模拟余额**。同一 ID 在不同电脑和游戏中沿用同一份余额和流水。建议测试人员各用一个 ID。
3. 点击“打开游戏”。操作前后点击顶栏“共享测试钱包”，核对带入的玩家 ID，点击“查询余额与流水”，根据交易号或回合号核对操作前后余额、金额和状态。钱包可单独打开 <https://merchant-test.gttgames.com/test-wallet/>，查询需要对应测试商户的交易读取权限。
4. 验收商户自行保管密钥的接入方式时，可手工填写网关、商户号和密钥并连接。标准线上测试连接由服务器代签，手动配置模式由本机服务签名。外部账号仅在相应商户启用预派彩时填写。

## 钱包部署与迁移

维护者使用 `deploy/pack.py --artifact merchant-test-wallet --build-id <版本>` 构建共享钱包，使用 `--artifact merchant-Test` 构建测试人员分发包。钱包安装脚本仅支持已引导的 GTT AWS 测试实例。运行包位于 `/srv/gtt-merchant-test/wallet-releases/<版本>`，systemd 单元为 `gtt-qa-wallet`，服务监听 `127.0.0.1:18123`。独立数据库 `gtt_qa_wallet` 按项目 mock 钱包基线迁移。测试域名路由分别转发 `/test-wallet/` 和签名接口 `/wallet/v1/`。

## 服务器与分发

测试网关 `api-test.gttgames.com` 直接回调 AWS 上的 `https://merchant-test.gttgames.com/wallet/v1/`。共享钱包使用独立数据库，测试电脑只运行工作台。线上测试商户为 `GTT000001`，钱包页面按玩家 ID 展示最近 50 笔流水。

维护者通过 `python deploy/pack-workbench.py --artifact merchant-Test --build-id <版本>` 生成测试分发 ZIP，位于 `update/merchant-Test/`。分发包仅含工作台程序、封面和名称，不包含商户凭据。AWS 钱包服务由独立的 `gtt-qa-wallet` systemd 单元运行；数据库及部署配置留在测试服务器。

## 共享钱包服务

需要自建共享钱包时，配置 MERCHANT_TEST_WALLET_DATA（私有数据目录）、MERCHANT_TEST_WALLET_PROFILE（含 merchant、gateway、currency、minor_unit、secret 的私有测试商户 JSON）和 MERCHANT_TEST_PG_SOURCE，再运行 `npm run wallet:shared`。服务默认监听本机 18123，以 `/test-wallet/` 提供商户会话授权和玩家查询页面，以 `/wallet/v1/` 提供签名回调。商户门户和反向代理需由对应环境提供。

## 本机测试配置与封面

要在本机工作台使用公网测试商户，在私有 `.env` 中将 `MERCHANT_TEST_ONLINE_LOGIN` 指向该商户已有的私有登录 JSON（字段为 `url`、`username`、`password`）。重启后点击“接入线上测试商户”。服务端向 `merchant-test.gttgames.com` 登录，核对接入文档指定的 `api-test.gttgames.com`，读取本商户当前签名密钥并退出后台会话。页面只展示签名目录中实际返回的游戏，启动游戏时填写本次测试玩家 ID。

可在本目录的私有 `.env` 设置 `MERCHANT_TEST_LOCAL_CONFIG`，指向正在运行的本机开发网关配置 JSON 的绝对路径。同目录需要有该测试商户的 `merchant-demo-bootstrap.json`。服务核对开发环境、回环网关地址及商户号后，页面提供“使用本机测试商户”。密钥重置后可直接使用新的密钥手动连接。

默认封面随仓库保存在 frontend/game-covers/images，可用 MERCHANT_TEST_COVERS 指定优先读取的封面目录。文件以游戏代码命名（`<游戏代码>.png`），使用 Adam7 PNG。中英文名称回退数据保存在 catalog-data.json，游戏授权、编号和可启动状态以已连接网关返回的目录为准。

## 按失败环节定位

| 现象 | 核对内容 |
| --- | --- |
| 目录返回 `AUTH_INVALID` | 网关环境、商户号和当前生效密钥是否配套 |
| 目录成功但缺少游戏 | 商户授权、平台开放状态和钱包精度 |
| 获取地址时报钱包或玩家错误 | 玩家是否存在，网关能否访问商户登记的钱包回调，双方签名密钥是否一致 |
| 已取得链接，打开时报 `GAME_UNAVAILABLE` | 对应游戏的激活版本、计算服务及网关到游戏服务的连接 |
