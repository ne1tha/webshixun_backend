# lms-core

核心教务与学习业务服务骨架。

当前已落地的最小运行面：

- FastAPI app factory：`services/lms-core/app.py`
- 健康端点：`/health`、`/ready`
- Sprint 0 兼容别名：`/healthz`、`/readyz`
- 指标端点：`/metrics`

本地运行：

```bash
pnpm --filter @edu/lms-core dev
```

本地验证：

```bash
pnpm --filter @edu/lms-core test
pnpm --filter @edu/lms-core build
```

说明：

- 观测初始化复用 `packages/config` 和 `packages/shared`。
- 本地没有 OTLP collector 时，测试或启动后可能看到 trace export 失败告警；这不影响当前健康接口测试通过。
