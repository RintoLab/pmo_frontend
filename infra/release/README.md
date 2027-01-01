# PMO 前端正式构建与发布

本目录存放前端正式镜像的构建定义、Nginx 运行模板与发布脚本，与开发、测试、独立 QA 和 Sandbox 部件隔离。`.gitea/workflows/build.yml` 只负责触发条件、runner 边界与凭据注入，具体步骤调用本目录脚本：

| 文件 | 用途 |
| --- | --- |
| [`Dockerfile`](Dockerfile) | 正式多阶段镜像定义（以仓库根目录为构建上下文） |
| [`check-version.sh`](check-version.sh) | 在 `compile` job 中校验 `HEAD`、`VERSION`、`package.json` 与 Git ref，输出镜像 `version` 和 `tag` |
| [`compile.sh`](compile.sh) | 在 `compile` job 中安装依赖、运行测试与构建，打包仅含编译产物和打包输入的 `image-input.tar` |
| [`publish.sh`](publish.sh) | 在 `build` job（`image_builder-x86_64`）中核对检出提交与 `main` 最新提交、登录仓库并推送镜像，输出不可变 digest |
| [`nginx/`](nginx/) | 正式 Nginx 镜像使用的站点模板、上游配置及 `/config.json` 生成脚本 |

从仓库根目录本地构建正式镜像：

```sh
docker build -f infra/release/Dockerfile -t pmo-frontend:trial .
```

前后端共用的 `infra/release/compose.yaml`、Actions 配置项、隔离复验与部署／回退步骤见后端仓库的 [`infra/release/README.md`](https://gitea.kenton.wang/Rinto/pmo_backend/src/branch/main/infra/release/README.md)。
