# 第二阶段本地预览

在项目根目录使用 Node.js 22.18 或更高版本。无需安装依赖。

- 生成两份独立的预览文件，运行 `node scripts/build.mjs ../preview.html ../mobile.html`。用浏览器打开其中任一文件即可。手机预览使用 390 像素宽度。
- 预览内置示例资产，刷新后恢复。显示偏好可能保留在当前浏览器。请勿输入真实密码。预览不访问 Cloudflare 或 Telegram。
- 页面源码位于 web 目录。修改后运行 `node scripts/build.mjs` 生成 Worker 使用的 worker/shell.js，再运行 `node --test test/*.test.mjs`。测试使用内存数据和模拟的 Telegram 接收器。
- 页面分别使用 demo.js 和 api.js。请勿把预览文件作为 Worker 页面部署。
- 本阶段只处理首页和资产管理。续期只更新到期日，费用统计只按币种列出本月待续费金额。新提醒流程和续费历史尚未接入。
