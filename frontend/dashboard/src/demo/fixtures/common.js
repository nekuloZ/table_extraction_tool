export const ROOMS = [
  { slotIndex: 0, name: "护肤直播间", productName: "护肤", account: "skincare001", accountIds: [1, 2, 3], accountNames: ["大号", "小号", "小小号"], larkChatId: "oc_demo_skincare" },
  { slotIndex: 1, name: "家居直播间", productName: "家居", account: "home001", accountIds: [1, 2], accountNames: ["大号", "小号"], larkChatId: "oc_demo_home" },
  { slotIndex: 2, name: "美食直播间", productName: "美食", account: "food001", accountIds: [1], accountNames: ["大号"], larkChatId: "oc_demo_food" },
  { slotIndex: 3, name: "综合直播间", productName: "综合", account: "general001", accountIds: [1, 2], accountNames: ["大号", "小号"], larkChatId: "oc_demo_general" },
];

export const LIVE_ACCOUNTS = [
  { id: 1, displayName: "大号", status: "confirmed", roomIds: [0, 1, 2, 3], roomNames: ["护肤直播间", "家居直播间", "美食直播间", "综合直播间"] },
  { id: 2, displayName: "小号", status: "confirmed", roomIds: [0, 1, 3], roomNames: ["护肤直播间", "家居直播间", "综合直播间"] },
  { id: 3, displayName: "小小号", status: "candidate", roomIds: [0], roomNames: ["护肤直播间"] },
];

let nextLiveAccountId = 4;
let nextSendConfigId = 2;
const SEND_CONFIGS = [
  {
    id: 1,
    name: "日常排班群",
    chatIdMasked: "oc_****care",
    roomIds: [0, 1],
    rooms: [
      { slotIndex: 0, name: "护肤直播间", productName: "护肤", accountCount: 2 },
      { slotIndex: 1, name: "家居直播间", productName: "家居", accountCount: 2 },
    ],
    enabled: true,
  },
];

export const STREAMERS = [
  {
    id: 1,
    name: "林小夕",
    cooperationStatus: "full_time",
    isActive: true,
    phone: "13800138001",
    roomNames: ["护肤直播间", "综合直播间"],
    notes: "护肤王牌主播，转化稳定",
  },
  {
    id: 2,
    name: "阿杰",
    cooperationStatus: "full_time",
    isActive: true,
    phone: "13800138002",
    roomNames: ["家居直播间", "综合直播间"],
    notes: "家居场景讲解专家，客单价高",
  },
  {
    id: 3,
    name: "小美",
    cooperationStatus: "trialing",
    isActive: true,
    phone: "13800138003",
    roomNames: ["美食直播间"],
    notes: "美食试播中，流量承接能力强",
  },
  {
    id: 4,
    name: "大壮",
    cooperationStatus: "full_time",
    isActive: true,
    phone: "13800138004",
    roomNames: ["美食直播间"],
    notes: "美食专场主播，ROI 优秀",
  },
  {
    id: 5,
    name: "晓晓",
    cooperationStatus: "trialing",
    isActive: true,
    phone: "13800138005",
    roomNames: ["护肤直播间"],
    notes: "新入职试用，护肤类目潜力股",
  },
  {
    id: 6,
    name: "老王",
    cooperationStatus: "trial_abandoned",
    isActive: false,
    phone: "13800138006",
    roomNames: [],
    notes: "已归档",
  },
  {
    id: 7,
    name: "橙子",
    cooperationStatus: "part_time",
    isActive: true,
    phone: "13800138007",
    roomNames: ["护肤直播间", "美食直播间"],
    notes: "双类目主播，灵活排班",
  },
  {
    id: 8,
    name: "豆豆",
    cooperationStatus: "trialing",
    isActive: true,
    phone: "13800138008",
    roomNames: ["综合直播间"],
    notes: "已录用，待排班",
  },
];

export const OPERATORS = ["张磊", "刘洋"];

export const ACCOUNTS = {
  "护肤直播间": ["大号", "小号"],
  "家居直播间": ["大号", "小号"],
  "美食直播间": ["大号"],
  "综合直播间": ["大号", "小号"],
};

export function getToday() {
  return new Date().toISOString().slice(0, 10);
}

export function getRoomByName(name) {
  return ROOMS.find((r) => r.name === name) || ROOMS[0];
}

export function getActiveStreamers() {
  return STREAMERS.filter((s) => s.isActive);
}

function syncLiveAccountRoomReferences() {
  LIVE_ACCOUNTS.forEach((account) => {
    const rooms = ROOMS.filter((room) => room.accountIds?.includes(account.id));
    account.roomIds = rooms.map((room) => room.slotIndex);
    account.roomNames = rooms.map((room) => room.name);
  });
}

function serializeSendConfig(config) {
  const rooms = ROOMS.filter((room) => config.roomIds.includes(room.slotIndex));
  return {
    ...config,
    roomIds: [...config.roomIds],
    rooms: rooms.map((room) => ({
      slotIndex: room.slotIndex,
      name: room.name,
      productName: room.productName || "",
      accountCount: room.accountIds?.length || 0,
    })),
  };
}

export function getLiveAccounts() {
  syncLiveAccountRoomReferences();
  return LIVE_ACCOUNTS.map((account) => ({ ...account, roomIds: [...account.roomIds], roomNames: [...account.roomNames] }));
}

export function addLiveAccount(displayName) {
  const account = {
    id: nextLiveAccountId++,
    displayName: String(displayName || "").trim(),
    status: "confirmed",
    roomIds: [],
    roomNames: [],
  };
  LIVE_ACCOUNTS.push(account);
  return { ...account };
}

export function confirmLiveAccount(id) {
  const account = LIVE_ACCOUNTS.find((item) => item.id === Number(id));
  if (!account) return null;
  account.status = "confirmed";
  return { ...account };
}

export function renameLiveAccount(id, displayName) {
  const account = LIVE_ACCOUNTS.find((item) => item.id === Number(id));
  const nextName = String(displayName || "").trim();
  if (!account || !nextName) return null;
  account.displayName = nextName;
  ROOMS.forEach((room) => {
    room.accountNames = (room.accountIds || [])
      .map((accountId) => LIVE_ACCOUNTS.find((item) => item.id === accountId)?.displayName)
      .filter(Boolean);
  });
  syncLiveAccountRoomReferences();
  return { ...account, roomIds: [...account.roomIds], roomNames: [...account.roomNames] };
}

export function mergeLiveAccount(sourceId, targetId) {
  const source = LIVE_ACCOUNTS.find((item) => item.id === Number(sourceId));
  const target = LIVE_ACCOUNTS.find((item) => item.id === Number(targetId));
  if (!source || !target || source.status !== "candidate" || target.status !== "confirmed") return null;
  ROOMS.forEach((room) => {
    if (!room.accountIds?.includes(source.id)) return;
    room.accountIds = [...new Set(room.accountIds.map((id) => id === source.id ? target.id : id))];
    room.accountNames = room.accountIds.map((id) => LIVE_ACCOUNTS.find((account) => account.id === id)?.displayName).filter(Boolean);
  });
  const index = LIVE_ACCOUNTS.indexOf(source);
  LIVE_ACCOUNTS.splice(index, 1);
  syncLiveAccountRoomReferences();
  return { ...target };
}

export function getSendConfigs() {
  return SEND_CONFIGS.map(serializeSendConfig);
}

export function addSendConfig(data) {
  const config = {
    id: nextSendConfigId++,
    name: String(data?.name || "").trim(),
    chatIdMasked: "oc_****demo",
    roomIds: Array.isArray(data?.roomIds) ? data.roomIds.map(Number) : [],
    enabled: data?.enabled !== false,
  };
  SEND_CONFIGS.push(config);
  return serializeSendConfig(config);
}

export function updateSendConfig(id, data) {
  const config = SEND_CONFIGS.find((item) => item.id === Number(id));
  if (!config) return null;
  if (data?.name !== undefined) config.name = String(data.name).trim();
  if (Array.isArray(data?.roomIds)) config.roomIds = data.roomIds.map(Number);
  if (data?.enabled !== undefined) config.enabled = Boolean(data.enabled);
  if (data?.chatId) config.chatIdMasked = "oc_****demo";
  return serializeSendConfig(config);
}

export function addRoom(data) {
  const slotIndex = ROOMS.length
    ? Math.max(...ROOMS.map((r) => r.slotIndex)) + 1
    : 0;
  const room = {
    slotIndex,
    name: data.name || `直播间 ${slotIndex + 1}`,
    account: data.account || `room${slotIndex + 1}`,
    productName: data.productName || "",
    accountIds: data.accountIds || [],
    accountNames: data.accountNames || [],
    larkChatId: data.larkChatId || "",
  };
  ROOMS.push(room);
  return room;
}

export function updateRoom(slotIndex, data) {
  const index = ROOMS.findIndex((r) => r.slotIndex === Number(slotIndex));
  if (index === -1) return null;
  const next = { ...ROOMS[index], ...data, slotIndex: ROOMS[index].slotIndex };
  if (Array.isArray(data.accountIds)) {
    next.accountIds = data.accountIds.map(Number);
    next.accountNames = next.accountIds
      .map((accountId) => LIVE_ACCOUNTS.find((account) => account.id === accountId)?.displayName)
      .filter(Boolean);
  }
  ROOMS[index] = next;
  syncLiveAccountRoomReferences();
  return ROOMS[index];
}

export function removeRoom(slotIndex) {
  const index = ROOMS.findIndex((r) => r.slotIndex === Number(slotIndex));
  if (index === -1) return null;
  return ROOMS.splice(index, 1)[0];
}

export function addStreamer(data) {
  const id = Math.max(...STREAMERS.map((s) => s.id), 0) + 1;
  const streamer = {
    id,
    name: data.name || `主播${id}`,
    cooperationStatus: data.cooperationStatus || "full_time",
    isActive: data.isActive !== undefined ? data.isActive : true,
    phone: data.phone || "",
    roomNames: data.roomNames || [],
    notes: data.notes || "",
  };
  STREAMERS.push(streamer);
  return streamer;
}

export function updateStreamer(id, data) {
  const index = STREAMERS.findIndex((s) => s.id === Number(id));
  if (index === -1) return null;
  STREAMERS[index] = { ...STREAMERS[index], ...data, id: STREAMERS[index].id };
  return STREAMERS[index];
}

export function removeStreamer(id) {
  const index = STREAMERS.findIndex((s) => s.id === Number(id));
  if (index === -1) return null;
  return STREAMERS.splice(index, 1)[0];
}
