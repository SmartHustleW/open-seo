# OpenSEO 月度同步与 Fly 发布

适用于 SmartHustleW/open-seo 的 main 分支和 openseo-internal。上游为 every-app/open-seo。首次切换时，先合入本次工作流并确认 GitHub Actions 的默认分支显示新版本。旧版每月可能直接发布临时合并结果。

## 每月检查

每月 1 日 09:00 UTC 或手动选择 check。工作流只读取上游 Git 对象，比较共同祖先，记录本次上游提交并预演合并。没有新提交时结束。有更新时尝试在本仓库创建或复用从 every-app:main 到 main 的草稿 PR。查看工作流摘要中的冲突路径及比较链接。此任务没有 Fly 密钥，也不执行上游代码。

- 在仓库 Actions 设置中确认允许创建 PR。GitHub 可能因跨仓库来源分支权限拒绝请求。失败时使用下面的集成分支流程，保留权限限制。
- 草稿 PR 跟随上游 main 移动。GitHub 令牌创建的 PR 可能不触发 CI。现有 PR CI 检查来源提交。即使显示绿色，也要验证本仓库与上游合并后的代码。
- 保留上游提交的父子关系。用合并提交合入更新，避免 squash 或 rebase 使下个月重复比较。发现已存在的同类 PR 时复用或在集成 PR 合入后关闭旧草稿。

## 集成分支

在干净的本地副本运行。将最后一行的分支名保留到本次验证结束。

```sh
git fetch origin main
git fetch --no-tags https://github.com/every-app/open-seo.git main
upstream=$(git rev-parse FETCH_HEAD)
git switch -c "sync/open-seo-$(git rev-parse --short "$upstream")" origin/main
git merge --no-ff --no-commit "$upstream"
```

在继续前检查差异，尤其是工作流、依赖脚本、权限、定时任务和部署文件。处理冲突，逐项暂存并提交，再在隔离环境运行以下检查。将集成分支推至自己的 fork 并创建指向 main 的 PR。

```sh
pnpm install --frozen-lockfile
pnpm ci:check
pnpm test:ci
VITE_OPENSEO_LEGACY_DOCKER=true VITE_SHOW_DEVTOOLS=false AUTH_MODE=password pnpm build
git push -u origin HEAD
```

- 数据库保留双方已经发布的迁移和数据。遇到同号迁移时，检查实际迁移记录、时间戳和表结构。禁止覆盖或重排已应用的历史。分别在空库和生产备份副本执行升级，检查外键、现有项目、队列和草稿。本版 SQLite 0096 兼容已建相同表的本地 0085/0086 原型。使用过原型 PostgreSQL 0063/0064 的环境需单独核对历史，不能直接套用本次新库路径。
- 复查关键词研究入口、部分结果提示、只读账户、嵌入报表和 GSC 机会列表。用测试项目走一遍主题图、Brief、审稿、EmDash 草稿和关闭同步的操作。检查桌面和手机、浅色和深色模式。
- 维护者须审核工作流及插件变更。保留自定义样式入口和功能组件，避免整份覆盖官方主题。不要对冲突统一选用一侧。

## 发布和回退

1. 合入 main 后等待该提交的 CI 成功。记录当前 Fly 镜像与提交，确认 openseo_data 卷有可恢复的最新备份并核对时间。容器启动会自动应用迁移。切换旧镜像无法撤销迁移。
2. 在 Actions 选择 Review upstream and deploy Fly，从 main 手动运行 deploy，勾选已核实备份。工作流会核对 main 对应的 push CI 和当前分支头。仓库的 FLY_API_TOKEN 只供最后一步使用。备份勾选是操作者确认，工作流没有创建或验证快照。
3. 检查 Fly 健康状态、/api/health、登录、项目和队列数据，再用测试项目验证草稿。首次发布保留自动同步关闭。不要在检查中发布正式文章。
4. 失败时先暂停写入和定时任务，保存日志及当前卷。若旧版兼容当前数据库，恢复上一个已验证镜像。否则在独立卷恢复发布前的备份并验证，再切回对应镜像与卷。核对备份后产生的草稿和外部 CMS 操作，避免重复交付。
