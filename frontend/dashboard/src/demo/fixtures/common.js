export const ROOMS = [
  { slotIndex: 0, name: "护肤直播间", account: "skincare001", accountNames: ["大号", "小号"], larkChatId: "oc_demo_skincare" },
  { slotIndex: 1, name: "家居直播间", account: "home001", accountNames: ["大号", "小号"], larkChatId: "oc_demo_home" },
  { slotIndex: 2, name: "美食直播间", account: "food001", accountNames: ["大号"], larkChatId: "oc_demo_food" },
  { slotIndex: 3, name: "综合直播间", account: "general001", accountNames: ["大号", "小号"], larkChatId: "oc_demo_general" },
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

export function addRoom(data) {
  const slotIndex = ROOMS.length
    ? Math.max(...ROOMS.map((r) => r.slotIndex)) + 1
    : 0;
  const room = {
    slotIndex,
    name: data.name || `直播间 ${slotIndex + 1}`,
    account: data.account || `room${slotIndex + 1}`,
    accountNames: data.accountNames || ["大号"],
    larkChatId: data.larkChatId || "",
  };
  ROOMS.push(room);
  return room;
}

export function updateRoom(slotIndex, data) {
  const index = ROOMS.findIndex((r) => r.slotIndex === Number(slotIndex));
  if (index === -1) return null;
  const next = { ...ROOMS[index], ...data, slotIndex: ROOMS[index].slotIndex };
  // demo 模式下防止空数组导致账号下拉失效
  if (Array.isArray(next.accountNames) && next.accountNames.length === 0) {
    next.accountNames = ROOMS[index].accountNames?.length ? ROOMS[index].accountNames : ["大号"];
  }
  ROOMS[index] = next;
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
