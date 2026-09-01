function relativeIso(offsetMs) {
  return new Date(Date.now() + offsetMs).toISOString();
}

const devices = [
  {
    id: "installation-ops-zhou",
    label: "运营-小周 Chrome",
    status: "authorized",
    authorizedAt: "2026-07-11T01:12:00.000Z",
    lastSeenAt: relativeIso(-25_000),
    isOnline: true,
  },
  {
    id: "installation-host-backup",
    label: "主播-备用机",
    status: "pending",
    authorizedAt: null,
    lastSeenAt: relativeIso(-18 * 60_000),
    isOnline: false,
  },
  {
    id: "installation-ops-liu",
    label: "运营-小刘 Edge",
    status: "authorized",
    authorizedAt: "2026-07-10T06:30:00.000Z",
    lastSeenAt: relativeIso(-52_000),
    isOnline: true,
  },
  {
    id: "installation-studio-a",
    label: "直播间 A 采集机",
    status: "authorized",
    authorizedAt: "2026-07-09T03:08:00.000Z",
    lastSeenAt: relativeIso(-42_000),
    isOnline: true,
  },
  {
    id: "installation-studio-b",
    label: "直播间 B 采集机",
    status: "authorized",
    authorizedAt: "2026-07-08T02:16:00.000Z",
    lastSeenAt: relativeIso(-36 * 60_000),
    isOnline: false,
  },
];

const connectionScopes = [
  ["compass", "护肤直播间", "大号", "护肤罗盘大号", "isolated", 95_000],
  ["qianchuan", "护肤直播间", "小号", "护肤千川小号", "isolated", 88_000],
  ["compass", "家居直播间", "大号", "家居罗盘大号", "shared", 76_000],
  ["qianchuan", "家居直播间", "大号", "家居千川大号", "shared", 64_000],
  ["buyin", "美食直播间", "小号", "美食采集", "isolated", 52_000],
  ["compass", "美食直播间", "大号", "美食罗盘采集", "isolated", 41_000],
  ["qianchuan", "美食直播间", "大号", "美食千川采集", "isolated", -32_000],
  ["compass", "综合直播间", "小号", "综合罗盘小号", "isolated", -18 * 60_000],
];
const accountIds = [101, 102, 103, 104, 105, 106, 107, null];
const migratedConnections = new Map();

export function getBrowserSessionDevices() {
  return devices.map((device) => ({ ...device }));
}

export function updateBrowserSessionDevice(id, status) {
  const device = devices.find((item) => item.id === id);
  if (!device) return null;
  device.status = status;
  device.authorizedAt = status === "authorized" ? new Date().toISOString() : null;
  return { ...device };
}

function connectionFromScope(
  [sourceType, roomName, accountName, label, mode, leaseOffset],
  index
) {
  const connectionId = index + 1;
  const migrated = migratedConnections.get(connectionId);
  const accountId = migrated?.accountId || accountIds[index];
  return {
      ownerDeviceId:
        index % 3 === 0
          ? "installation-ops-zhou"
          : index % 3 === 1
            ? "installation-ops-liu"
            : "installation-studio-a",
      bindingStatus: "bound",
      sourceType,
      connectionId,
      roomName,
      accountName: migrated?.accountName || accountName,
      ...(accountId ? { accountId } : {}),
      containerId: `demo-container-${index + 1}`,
      container: {
        id: `demo-container-${index + 1}`,
        label,
        mode,
      },
      pageUrl: `https://example.local/${sourceType}/${index + 1}`,
      pageUpdatedAt: relativeIso(-45_000 - index * 12_000),
      leaseExpiresAt: relativeIso(leaseOffset),
  };
}

export function getBrowserSessionConnections() {
  return connectionScopes.map(connectionFromScope);
}

export function getBrowserSessionMigrationCandidates(connectionId) {
  const connection = getBrowserSessionConnections().find(
    (item) => item.connectionId === Number(connectionId)
  );
  if (!connection || connection.accountId) return [];
  return [
    {
      accountId: 108,
      displayName: "综合直播全局小号",
    },
  ];
}

export function migrateBrowserSessionConnection(connectionId, candidate) {
  const candidates = getBrowserSessionMigrationCandidates(connectionId);
  const selected = candidates.find(
    (item) => Number(item.accountId) === Number(candidate?.accountId)
  );
  if (!selected) return null;
  migratedConnections.set(Number(connectionId), {
    accountId: Number(selected.accountId),
    accountName: selected.displayName,
  });
  return getBrowserSessionConnections().find(
    (connection) => connection.connectionId === Number(connectionId)
  ) || null;
}
