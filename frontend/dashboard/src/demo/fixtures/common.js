export const ROOMS = [
  { slotIndex: 0, name: "吹风机直播间", account: "blower001", larkChatId: "" },
  { slotIndex: 1, name: "护肤直播间", account: "skincare001", larkChatId: "" },
  { slotIndex: 2, name: "家居直播间", account: "home001", larkChatId: "" },
  { slotIndex: 3, name: "美食直播间", account: "food001", larkChatId: "" },
  { slotIndex: 4, name: "综合直播间", account: "general001", larkChatId: "" },
];

export const STREAMERS = [
  {
    id: 1,
    name: "林小夕",
    cooperationStatus: "full_time",
    isActive: true,
    phone: "13800138001",
    roomNames: ["吹风机直播间", "综合直播间"],
    notes: "主讲吹风机，转化稳定",
  },
  {
    id: 2,
    name: "阿杰",
    cooperationStatus: "full_time",
    isActive: true,
    phone: "13800138002",
    roomNames: ["护肤直播间", "综合直播间"],
    notes: "擅长护肤类目",
  },
  {
    id: 3,
    name: "小美",
    cooperationStatus: "trialing",
    isActive: true,
    phone: "13800138003",
    roomNames: ["家居直播间"],
    notes: "试用期，家居类目",
  },
  {
    id: 4,
    name: "大壮",
    cooperationStatus: "full_time",
    isActive: true,
    phone: "13800138004",
    roomNames: ["美食直播间"],
    notes: "美食专场主播",
  },
  {
    id: 5,
    name: "晓晓",
    cooperationStatus: "trialing",
    isActive: true,
    phone: "13800138005",
    roomNames: ["吹风机直播间"],
    notes: "新入职试用",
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
    notes: "双类目主播",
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

export const OPERATORS = ["陈豪", "陈欣怡", "张磊", "刘洋"];

export const ACCOUNTS = {
  "吹风机直播间": ["大号", "小号"],
  "护肤直播间": ["大号", "小号"],
  "家居直播间": ["大号"],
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
