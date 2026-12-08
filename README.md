# LibreTV Server

自托管 LibreTV 网页和 API，供浏览器和[原生 Android 客户端](https://github.com/zxxklf-pixel/LibreTV-Mobile)使用。网页支持腾讯视频与 TMDB 推荐、按片名搜索点播源、聚合同名结果和换源。TMDB 推荐可按电影、剧集和制作地区筛选。

## 启动服务端

需要 Docker 和 Docker Compose。在项目根目录执行：

```sh
cp .env.example .env
```

在 `.env` 中设置站点密码 `PASSWORD`。要启用 TMDB 推荐，填写自己的 `TMDB_READ_TOKEN` 或 `TMDB_API_KEY`。影片播放来自部署者配置的点播源，推荐卡片会按片名搜索这些源。可通过 `DEFAULT_SOURCES` 预设点播源，也可通过 `DEFAULT_SUBSCRIPTIONS` 提供订阅链接。实际地址保存在部署机器的私有 `.env` 中，仓库示例里的两项均为空数组。

```sh
docker compose up -d --build
```

默认访问地址为 `http://localhost:8080/tv`。部署在域名根路径时，在 `.env` 中设置 `NEXT_PUBLIC_BASE_PATH=` 并重新构建镜像。通过自有域名对外提供服务时，把反向代理指向 8080 端口，转发时保留部署路径。

## 开发

在仓库根目录使用 Node.js 22 运行

```sh
npm ci
npm run typecheck
npm test
npm run build
```

如需在 GitHub 上自动运行测试和构建，将[构建检查示例](docs/examples/github-actions.yml)复制到 `.github/workflows/checks.yml` 并提交。

## 来源与许可

服务端基于 [LibreSpark/LibreTV](https://github.com/LibreSpark/LibreTV) 的 `ae1c250` 提交。此版本加入腾讯视频和 TMDB 推荐、地区筛选及子路径部署。本项目沿用 AGPL-3.0-or-later，完整条款见 [LICENSE](LICENSE)。

This product uses the TMDB API but is not endorsed or certified by TMDB.
