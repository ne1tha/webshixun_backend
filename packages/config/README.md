# @edu/config

A 包配置面。这里统一项目代号、运行环境、服务命名表、端口表和后续服务启动所需的配置结构。

边界：

- TypeScript 侧供前端、Edge、API client 和 Node 服务复用运行时配置类型。
- Python 侧的 `observability_config.py` 供 FastAPI 服务启动时读取 `SERVICE_NAME`、`OTLP_ENDPOINT`、`LOG_LEVEL`、`ENVIRONMENT`。
- 不放业务 DTO、错误码、数据库连接实现或具体服务启动代码。
