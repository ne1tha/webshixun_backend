# @edu/shared

A 包共享工具面。这里放跨包可复用的纯函数、边界校验、JSON 工具和 Python 可观测性启动入口。

边界：

- 可以依赖 `@edu/contracts` 的枚举和错误码做运行时校验。
- 可以提供 `packages/shared/observability.py` 作为后续 Python 服务统一导入的日志与 tracing 初始化入口。
- 不放业务服务逻辑、数据库访问、UI 组件或平台专属状态。
