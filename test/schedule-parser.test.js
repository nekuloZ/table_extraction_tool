const assert = require("node:assert/strict");
const test = require("node:test");
const ExcelJS = require("exceljs");

const {
  parseScheduleFile,
  parseScheduleText,
  parseTimeRange,
} = require("../src/domain/schedule-parser");

const pastedSchedule = `2026/6/22\t\t\t
\t华强北1号直播间\t直播帐号\t直播运营
0：00-1：00\t\t\t
1：00-2：00\t\t\t
10：00-11：00\t\t\t陈豪
11：00-12：00\t\t\t陈豪
12：00-13：00\t试播\t小号\t陈豪
13：00-14：00\t试播\t小号\t陈豪
14：00-15：00\t曾广钰\t大号\t陈豪
15：00-16：00\t曾广钰\t大号\t陈豪
16：00-17：00\t曾广钰/卢家博\t大号\t陈豪
17：00-18：00\t卢家博\t大号\t陈欣怡
18：00-19：00\t卢家博\t大号\t陈欣怡
19：00-20：00\t曾广钰\t大号\t陈欣怡
20：00-21：00\t曾广钰\t大号\t陈欣怡
21：00-22：00\t曾广钰/卢家博\t大号\t陈欣怡
22：00-23：00\t卢家博\t大号\t陈欣怡
23：00-24：00\t卢家博\t大号\t陈欣怡`;

test("解析全角时间并支持 24:00", () => {
  assert.deepEqual(parseTimeRange("23：00-24：00"), {
    startMinute: 1380,
    endMinute: 1440,
  });
});

test("解析跨日时段时将结束时间延伸到次日", () => {
  assert.deepEqual(parseTimeRange("22:00-2:00"), {
    startMinute: 1320,
    endMinute: 1560,
  });
});

test("解析粘贴排班并合并连续相同时段", async () => {
  const result = await parseScheduleText(pastedSchedule);

  assert.deepEqual(result.errors, []);
  assert.equal(result.groups.length, 1);
  assert.equal(result.groups[0].scheduleDate, "2026-06-22");
  assert.equal(result.groups[0].roomName, "华强北1号直播间");
  assert.equal(result.groups[0].entries.length, 8);
  assert.deepEqual(result.groups[0].entries[2], {
    scheduleDate: "2026-06-22",
    roomName: "华强北1号直播间",
    startMinute: 840,
    endMinute: 960,
    hostNames: ["曾广钰"],
    accountName: "大号",
    operatorName: "陈豪",
    notes: "",
  });
  assert.deepEqual(result.groups[0].entries[3].hostNames, [
    "曾广钰",
    "卢家博",
  ]);
  assert.equal(result.groups[0].entries[7].endMinute, 1440);
});

test("解析 xlsx 排班文件", async () => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("华强北1号直播间");
  sheet.addRow(["2026/6/22"]);
  sheet.addRow(["", "华强北1号直播间", "直播帐号", "直播运营"]);
  sheet.addRow(["14：00-15：00", "曾广钰", "大号", "陈豪"]);
  const buffer = await workbook.xlsx.writeBuffer();

  const result = await parseScheduleFile({
    originalname: "schedule.xlsx",
    buffer: Buffer.from(buffer),
  });

  assert.deepEqual(result.errors, []);
  assert.equal(result.groups[0].entries[0].startMinute, 840);
  assert.deepEqual(result.groups[0].entries[0].hostNames, ["曾广钰"]);
});
