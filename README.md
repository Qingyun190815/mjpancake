# 松饼麻将 · Node.js / Browser 重写版

这是 [rolevax/mjpancake](https://github.com/rolevax/mjpancake) 的浏览器重写：牌局规则、随机数、角色能力、AI、房间与牌谱全部运行在 Node.js 权威服务端，React 前端只展示脱敏快照并提交合法操作。

本项目覆盖原作已实现的用户功能面：四人日麻、26 名角色、规则配置、角色专用 AI、国标角色、牌效与国标练习、手役生成、牌形分解、牌谱回放、人物编辑器，以及 2–4 人联机房间和断线恢复。详细映射见 [docs/parity.md](docs/parity.md)。

## 运行

需要 Node.js 22 或更高版本。

```bash
npm install
npm run dev
```

- 浏览器前端：<http://localhost:5173>
- Node.js API：<http://localhost:4310>

生产模式：

```bash
npm run build
npm start
```

打开 <http://localhost:4310>。可通过 `PORT` 环境变量修改端口。

## 功能

- 完整四人牌局：吃、碰、明杠、暗杠、加杠、抢杠、立直、一发、岭上、海底、振听、多家和牌与途中流局。
- 标准日麻计分：使用 MIT 许可的 `@kobalab/majiang-core` 作为役种、符数和支付计算内核，并叠加本场、立直棒、包牌及终局规则。
- 可配置比赛：东风/东南及自定义局数、击飞、头跳、流局满贯、一发、里宝牌、杠宝牌、大明杠责任、赤牌、起始点、返还点与头名赏。
- 26 名内置角色：物理牌山权重、配牌约束、跨玩家干涉、持续状态、9 套上游专用 AI 决策，以及霞/淡的开局 IRS、爽的云牌/神威和怜的分支未来视等真人操作。
- 郝慧宇国标规则：禁立直；自摸、荣和和抢杠均执行八番门槛；支持国标番表、等待形、杠、海底、绝张等上下文。
- 工具中心：牌形分解、向听/有效牌、符番手役生成、27 巡牌效练习、国标练习、牌谱时间线与声明式人物编辑器。
- 可重放牌谱：固定种子、环境时间、规则、参与者、自定义角色和全部玩家动作均写入 JSON，可导入、导出并定位任意动作。
- 联机房间：公开房间列表、房间码、角色唯一性、2–4 名真人、AI 补位、座位令牌、隐藏手牌、乐观版本控制和刷新后恢复。
- 响应式界面：桌面与移动端牌桌、动作区、结算层、规则表单、联机大厅和工具中心。

## 质量命令

```bash
npm run typecheck
npm test
npm run build
```

## 目录

```text
apps/
  server/         Express API、单机牌局存储与多人房间
  web/            React + Vite 浏览器客户端
packages/
  core/           牌、牌形、计分、规则、角色能力、AI 与牌局状态机
docs/
  architecture.md 分层、状态流和安全边界
  parity.md       上游功能覆盖矩阵与有意适配项
```

## 主要 API

- `GET /api/characters`
- `POST /api/games`
- `POST /api/games/:id/actions`
- `POST /api/games/:id/predictions`
- `GET /api/games/:id/replay`
- `POST /api/replays`、`POST /api/replays/snapshot`
- `GET /api/rooms`、`POST /api/rooms`、`POST /api/rooms/:id/join`
- `POST /api/rooms/:id/start`、`POST /api/rooms/:id/actions`
- `POST /api/tools/analyze`、`/generate`、`/practice/deal`、`/score-gb`

所有动作都必须匹配当前快照的 `actions`，并携带当前 `version`。过期版本返回 HTTP 409，非法动作返回 HTTP 422。

## 许可与素材

本重写代码使用 MIT License。没有复制原 Qt/QML 客户端的人物头像、音频或背景素材；界面使用原创 CSS。牌面图集从本机 `majsoul-local-mahjong` 的既有提取结果复用，仅限本地研究/个人使用，不属于本项目 MIT 许可内容，也不应随 MIT 代码再分发。日麻计分依赖 `@kobalab/majiang-core`（MIT）。详见 [NOTICE](NOTICE) 与 [LICENSE](LICENSE)。
