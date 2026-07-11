export function buildCaptureRuns() {
  const statuses = ["success", "success", "success", "partial", "failed"];
  return Array.from({ length: 8 }, (_, i) => {
    const date = new Date(Date.now() - i * 3600000).toISOString();
    return {
      id: i + 1,
      url: "https://buyin.jinritemai.com/dashboard/...",
      status: statuses[i % statuses.length],
      durationMs: Math.round(2000 + Math.random() * 5000),
      completeness: Math.round((0.6 + Math.random() * 0.4) * 100) / 100,
      capturedAt: date,
      error: i % statuses.length === 4 ? "页面加载超时" : "",
    };
  });
}

export function buildCaptureExecutors() {
  return [
    {
      id: "exec-1",
      name: "执行器-吹风机",
      roomName: "吹风机直播间",
      accountName: "大号",
      status: "online",
      lastHeartbeatAt: new Date().toISOString(),
    },
    {
      id: "exec-2",
      name: "执行器-护肤",
      roomName: "护肤直播间",
      accountName: "大号",
      status: "offline",
      lastHeartbeatAt: new Date(Date.now() - 3600000).toISOString(),
    },
  ];
}

export function buildCaptureTasks() {
  return [
    {
      id: "task-1",
      targetType: "qianchuan_material_sheet",
      targetId: 1,
      status: "completed",
      createdAt: new Date(Date.now() - 7200000).toISOString(),
      completedAt: new Date(Date.now() - 7000000).toISOString(),
    },
    {
      id: "task-2",
      targetType: "qianchuan_material_sheet",
      targetId: 2,
      status: "pending",
      createdAt: new Date(Date.now() - 1800000).toISOString(),
      completedAt: null,
    },
  ];
}
