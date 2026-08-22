# 文件责任清单

更新日期：2026-08-11<br>
判定规则：行数只决定审查深度。是否拆分必须在所属 Wave 根据独立变化轴、副作用、状态所有权与可测试性决定。

| 文件 | 行数 | 所属 Wave | 当前职责假设 | 测试/验证入口 | 拆分结论 |
| --- | ---: | --- | --- | --- | --- |
| `extensions/qianchuan-material-capture/content-script.js` | 4009 | W3/W5 | 多页面采集与消息协议入口 | 插件真实 DOM/fixture gate | 待 W3/W5 |
| `src/db/migrations.js` | 2451 | W8 | migration 历史与注册入口 | migration groups/replay gate | 待 W8 |
| `extensions/qianchuan-material-capture/background.js` | 1822 | W3 | 浏览器生命周期、消息与任务路由 | 插件契约测试 | 待 W3 |
| `extensions/qianchuan-material-capture/popup.js` | 1605 | W3 | 插件展示、表单与连接诊断 | 浏览器/契约测试 | 待 W3 |
| `desktop/collector/collector-runtime.js` | 1554 | W3 | 终端生命周期、任务调度和上报 | collector runtime tests | 待 W3 |
| `src/services/schedule-service.js` | 1226 | W1 | 排班编排、导入、复制与下游同步 | schedule service tests | 待 W1 |
| `extensions/qianchuan-material-capture/capture-lab-page-adapter.js` | 1090 | W4 | 页面 DOM 适配与采集编排 | adapter fixture/DOM gate | 待 W4 |
| `scripts/browser-session-launcher.js` | 1041 | W3 | 本机进程、Profile、Native Host 与安装 | launcher/package tests | 待 W3 |
| `src/services/browser-session-container-service.js` | 961 | W3 | 容器、连接、设备、授权与租约 | browser session service tests | 待 W3 |
| `src/db/repositories/browser-session-container-repository.js` | 940 | W3 | 容器、连接与设备 SQL | repository/PostgreSQL gate | 待 W3 |
| `frontend/dashboard/src/views/QianchuanMaterialsView.jsx` | 929 | W5 | 页面、筛选、详情与弹窗 | frontend contract/browser gate | 待 W5 |
| `frontend/dashboard/src/views/BrowserSessionsView.jsx` | 906 | W3 | 容器、连接、授权、诊断与引导 | frontend contract/browser gate | 待 W3 |
| `frontend/dashboard/src/comparison/components/DataTable.jsx` | 899 | W8 | 通用表格与业务特例 | component/consumer tests | 待 W8 |
| `src/db/repositories/schedule-repository.js` | 896 | W1 | 排班、房间、主播与批量替换 SQL | repository/PostgreSQL gate | 待 W1 |
| `src/services/live-data-sheet-service.js` | 805 | W2 | 直播数据单生命周期编排 | service/workflow tests | 待 W2 |
| `src/services/sheet-workflow.js` | 788 | W2 | 两类数据单共享生命周期 | workflow tests | 待 W2 |
| `frontend/dashboard/src/schedule/components/TimelineGrid.jsx` | 787 | W1 | pointer 状态机与时间轴展示 | timeline interaction tests/browser gate | 待 W1 |
