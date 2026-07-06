#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
本机 buyin 同行采集执行器。

用法：
  python scripts/buyin-competitor-runner.py --server http://127.0.0.1:27890 --once
  python scripts/buyin-competitor-runner.py --login

第一次运行会打开独立浏览器用户目录：
  .runtime/buyin-playwright-profile

在这个浏览器里手动登录 buyin 后，后续任务会复用登录态；系统后端不保存
buyin cookie。
"""

import argparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import io
import json
import os
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

if sys.platform == "win32":
    sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8")
    sys.stderr = io.TextIOWrapper(sys.stderr.buffer, encoding="utf-8")

DEFAULT_PAGE = (
    "https://buyin.jinritemai.com/dashboard/servicehall/daren-square"
    "?previous_page_name=3&previous_page_type=4"
)
DEFAULT_ASSISTANT_HOST = "127.0.0.1"
DEFAULT_ASSISTANT_PORT = 27891
LOGIN_WINDOW_SECONDS = 30 * 60
KIMI_WEBBRIDGE_BASE = "http://127.0.0.1:10086"
KIMI_WEBBRIDGE_SESSION = "competitor-buyin"

TARGET_METRICS = [
    "viewer",
    "viewer_peak",
    "exposed_num",
    "average_online_number",
    "transaction_num",
]

METRIC_VALUES = [
    "viewer",
    "viewer_peak",
    "exposed_num",
    "average_online_number",
    "transaction_num",
    "goods_main_cate",
    "main_price",
    "live_sale_settle",
    "average_watching_time",
    "live_gpm_settle",
    "engagement_sum",
]


class LoginRequired(RuntimeError):
    pass


class WebBridgeError(RuntimeError):
    pass


def api_json(server, method, path, payload=None, timeout=60):
    data = None if payload is None else json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        f"{server.rstrip('/')}{path}",
        data=data,
        headers={
            "Accept": "application/json",
            "Content-Type": "application/json",
        },
        method=method,
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        text = resp.read().decode("utf-8")
        return json.loads(text) if text else {}


def webbridge_json(action, args=None, session=KIMI_WEBBRIDGE_SESSION, timeout=120):
    payload = {
        "action": action,
        "args": args or {},
        "session": session,
    }
    req = urllib.request.Request(
        f"{KIMI_WEBBRIDGE_BASE}/command",
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Accept": "application/json",
            "Content-Type": "application/json",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            text = resp.read().decode("utf-8")
            data = json.loads(text) if text else {}
    except urllib.error.URLError as exc:
        raise WebBridgeError("Kimi WebBridge 未连接，请先启动 WebBridge 和浏览器扩展") from exc
    if data.get("success") is False:
        message = data.get("error") or data.get("message") or "Kimi WebBridge 操作失败"
        raise WebBridgeError(message)
    return data


def webbridge_value(result):
    if isinstance(result, dict) and "value" in result:
        return result["value"]
    return result


def evaluate(page, code, arg=None):
    if arg is None:
        return page.evaluate(code)
    return page.evaluate(code, arg)


def ensure_logged_in(page):
    url = page.url.lower()
    title = page.title()
    if "login" in url or "passport" in url or "登录" in title:
        raise LoginRequired("buyin 登录态失效，请在本机执行器浏览器里重新登录")


def navigate_to_square(page):
    page.goto(DEFAULT_PAGE, wait_until="domcontentloaded", timeout=60000)
    page.wait_for_timeout(5000)
    ensure_logged_in(page)


def search_keyword(page, keyword):
    page.locator("#rc_select_0").fill(keyword, timeout=15000)
    page.wait_for_timeout(800)
    clicked = evaluate(
        page,
        """
        (() => {
          const buttons = Array.from(document.querySelectorAll('button, div, span'));
          const btn = buttons.find(el => el.children.length === 0 && el.textContent.trim() === '搜索');
          if (btn) { btn.click(); return true; }
          return false;
        })()
        """,
    )
    if not clicked:
        raise RuntimeError("未找到达人广场搜索按钮")
    page.wait_for_timeout(4000)


def get_daren_list(page):
    items = evaluate(
        page,
        r"""
        (() => {
          const rows = Array.from(document.querySelectorAll('tr.auxo-table-row, tr'))
            .filter(tr => tr.getAttribute('data-row-key'));
          return rows.map((tr, i) => {
            const nameEl = tr.querySelector('.index-module__title___MZNea')
              || tr.querySelector('.auxo-dorami-info-card-title-content span');
            const avatarEl = tr.querySelector('img[alt="达人头像"]');
            const cells = Array.from(tr.querySelectorAll('td'))
              .map(td => td.textContent.trim().replace(/\s+/g, ' '))
              .filter(t => t.length > 0);
            return {
              index: i,
              uid: tr.getAttribute('data-row-key'),
              name: nameEl ? nameEl.textContent.trim() : '',
              summary: cells[1] || '',
              avatar: avatarEl ? avatarEl.src : ''
            };
          });
        })()
        """,
    )
    if not items:
        raise RuntimeError("达人广场没有搜索结果")
    return items


def open_daren(page, item):
    profile_url = (
        "https://buyin.jinritemai.com/dashboard/servicehall/daren-profile"
        f"?uid={item['uid']}&enter_from=1&scene=1&author_type=1"
    )
    page.goto(profile_url, wait_until="domcontentloaded", timeout=60000)
    page.wait_for_timeout(5000)
    ensure_logged_in(page)
    return {
        "uid": item["uid"],
        "profileUrl": profile_url,
        "name": item.get("name", ""),
        "summary": item.get("summary", ""),
        "avatar": item.get("avatar", ""),
    }


def scrape_overview(page):
    return evaluate(
        page,
        r"""
        (() => {
          const result = {};
          const matchItems = Array.from(document.querySelectorAll('[class*="index-module__match-data-item"], [class*="index-module__match-data-highlight"]'));
          result.match = matchItems.map(el => el.textContent.trim()).filter(t => t);
          const cards = Array.from(document.querySelectorAll('[class*="index-module__detail-data-container"]'));
          result.cards = cards.map(card => {
            const title = card.querySelector('.card-title');
            const num = card.querySelector('[class*="index-module__detail-data-num"]');
            const desc = card.querySelector('[class*="index-module__detail-data-desc"]');
            return {
              title: title ? title.textContent.trim() : '',
              num: num ? num.textContent.trim() : '',
              desc: desc ? desc.textContent.trim() : ''
            };
          });
          const infoCards = Array.from(document.querySelectorAll('[class*="auxo-dorami-info-card"]'));
          result.baseInfo = infoCards.map(el => el.textContent.trim()).filter(t => t.length > 0 && t.length < 300);
          return result;
        })()
        """,
    )


def click_scene_analysis(page):
    clicked = evaluate(
        page,
        r"""
        (() => {
          const el = Array.from(document.querySelectorAll('[role="tab"], button, div, span'))
            .find(e => e.textContent.trim() === '场景分析');
          if (!el) return false;
          el.click();
          return true;
        })()
        """,
    )
    if not clicked:
        raise RuntimeError("未找到场景分析 tab")
    page.wait_for_timeout(4000)


def select_target_metrics(page):
    evaluate(
        page,
        r"""
        async ({targets, all}) => {
          const wait = (ms) => new Promise(r => setTimeout(r, ms));
          const getCbs = () => Array.from(document.querySelectorAll('input[type="checkbox"]'))
            .filter(cb => all.includes(cb.value));
          const click = (cb) => {
            const label = cb.closest('label');
            const inner = cb.parentElement && cb.parentElement.querySelector('.auxo-checkbox-inner');
            (label || inner || cb).click();
          };
          for (let round = 0; round < 5; round++) {
            const cbs = getCbs();
            let changed = 0;
            for (const value of all) {
              const cb = cbs.find(item => item.value === value);
              if (!cb) continue;
              const want = targets.includes(value);
              if (cb.checked !== want) {
                click(cb);
                changed += 1;
                await wait(600);
              }
            }
            if (changed === 0) break;
            await wait(400);
          }
        }
        """,
        {"targets": TARGET_METRICS, "all": METRIC_VALUES},
    )
    page.wait_for_timeout(2000)


def scrape_scene_table(page):
    return evaluate(
        page,
        r"""
        (() => {
          const tables = Array.from(document.querySelectorAll('table'));
          const dataTable = tables.reduce((best, t) => {
            const rows = t.querySelectorAll('tbody tr').length;
            return rows > (best ? best.rows : 0) ? {el: t, rows} : best;
          }, null);
          if (!dataTable) return {headers: [], rowCount: 0, rows: []};
          const table = dataTable.el;
          const headers = Array.from(table.querySelectorAll('thead th, th')).map(th => th.textContent.trim());
          const rows = Array.from(table.querySelectorAll('tbody tr')).map(tr =>
            Array.from(tr.querySelectorAll('td')).map(td => td.textContent.trim())
          );
          return {headers, rowCount: rows.length, rows};
        })()
        """,
    )


def scrape_detail(page, keyword, item):
    opened = open_daren(page, item)
    overview = scrape_overview(page)
    click_scene_analysis(page)
    select_target_metrics(page)
    scene_table = scrape_scene_table(page)
    return {
        "keyword": keyword,
        "targetIndex": item.get("index", 0),
        "opened": opened,
        "overview": overview,
        "sceneTable": scene_table,
    }


def webbridge_search_code(keyword, limit):
    return f"""
(async () => {{
  const keyword = {json.dumps(keyword, ensure_ascii=False)};
  const limit = {int(limit)};
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const isLogin = () => /login|passport/i.test(location.href) || document.title.includes('登录');
  const setValue = (el, value) => {{
    const proto = Object.getPrototypeOf(el);
    const desc = Object.getOwnPropertyDescriptor(proto, 'value');
    if (desc && desc.set) desc.set.call(el, value);
    else el.value = value;
    el.dispatchEvent(new Event('input', {{ bubbles: true }}));
    el.dispatchEvent(new Event('change', {{ bubbles: true }}));
  }};
  if (isLogin()) return {{ loginRequired: true, url: location.href, title: document.title, items: [] }};
  const inputs = Array.from(document.querySelectorAll('input'));
  const input = document.querySelector('#rc_select_0')
    || inputs.find((el) => /搜索|达人|请输入|昵称|关键词/.test(el.placeholder || ''))
    || inputs[0];
  if (!input) return {{ error: '未找到达人广场搜索输入框', url: location.href, title: document.title, items: [] }};
  input.focus();
  setValue(input, keyword);
  await wait(800);
  const searchEl = Array.from(document.querySelectorAll('button, div, span'))
    .find((el) => el.children.length === 0 && el.textContent.trim() === '搜索');
  if (!searchEl) return {{ error: '未找到达人广场搜索按钮', url: location.href, title: document.title, items: [] }};
  searchEl.click();
  await wait(5000);
  const rows = Array.from(document.querySelectorAll('tr.auxo-table-row, tr'))
    .filter((tr) => tr.getAttribute('data-row-key'));
  const items = rows.slice(0, limit).map((tr, index) => {{
    const nameEl = tr.querySelector('.index-module__title___MZNea')
      || tr.querySelector('.auxo-dorami-info-card-title-content span');
    const avatarEl = tr.querySelector('img[alt="达人头像"]');
    const cells = Array.from(tr.querySelectorAll('td'))
      .map((td) => td.textContent.trim().replace(/\\s+/g, ' '))
      .filter(Boolean);
    return {{
      index,
      uid: tr.getAttribute('data-row-key'),
      name: nameEl ? nameEl.textContent.trim() : '',
      summary: cells[1] || '',
      avatar: avatarEl ? avatarEl.src : ''
    }};
  }});
  return {{ loginRequired: false, url: location.href, title: document.title, items }};
}})()
"""


def webbridge_detail_code(keyword, item):
    opened = {
        "uid": item["uid"],
        "profileUrl": (
            "https://buyin.jinritemai.com/dashboard/servicehall/daren-profile"
            f"?uid={item['uid']}&enter_from=1&scene=1&author_type=1"
        ),
        "name": item.get("name", ""),
        "summary": item.get("summary", ""),
        "avatar": item.get("avatar", ""),
    }
    return f"""
(async () => {{
  const keyword = {json.dumps(keyword, ensure_ascii=False)};
  const opened = {json.dumps(opened, ensure_ascii=False)};
  const targets = {json.dumps(TARGET_METRICS)};
  const all = {json.dumps(METRIC_VALUES)};
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const isLogin = () => /login|passport/i.test(location.href) || document.title.includes('登录');
  if (isLogin()) return {{ loginRequired: true, keyword, opened, overview: {{}}, sceneTable: {{ headers: [], rows: [] }} }};
  const overview = {{}};
  const matchItems = Array.from(document.querySelectorAll('[class*="index-module__match-data-item"], [class*="index-module__match-data-highlight"]'));
  overview.match = matchItems.map((el) => el.textContent.trim()).filter(Boolean);
  const cards = Array.from(document.querySelectorAll('[class*="index-module__detail-data-container"]'));
  overview.cards = cards.map((card) => {{
    const title = card.querySelector('.card-title');
    const num = card.querySelector('[class*="index-module__detail-data-num"]');
    const desc = card.querySelector('[class*="index-module__detail-data-desc"]');
    return {{
      title: title ? title.textContent.trim() : '',
      num: num ? num.textContent.trim() : '',
      desc: desc ? desc.textContent.trim() : ''
    }};
  }});
  overview.baseInfo = Array.from(document.querySelectorAll('[class*="auxo-dorami-info-card"]'))
    .map((el) => el.textContent.trim())
    .filter((text) => text.length > 0 && text.length < 300);
  const tab = Array.from(document.querySelectorAll('[role="tab"], button, div, span'))
    .find((el) => el.textContent.trim() === '场景分析');
  if (!tab) return {{ error: '未找到场景分析 tab', keyword, opened, overview, sceneTable: {{ headers: [], rows: [] }} }};
  tab.click();
  await wait(3500);
  const checkboxes = () => Array.from(document.querySelectorAll('input[type="checkbox"]'))
    .filter((cb) => all.includes(cb.value));
  const clickBox = (cb) => {{
    const label = cb.closest('label');
    const inner = cb.parentElement && cb.parentElement.querySelector('.auxo-checkbox-inner');
    (label || inner || cb).click();
  }};
  for (let round = 0; round < 4; round += 1) {{
    const cbs = checkboxes();
    let changed = 0;
    for (const value of all) {{
      const cb = cbs.find((item) => item.value === value);
      if (!cb) continue;
      const want = targets.includes(value);
      if (cb.checked !== want) {{
        clickBox(cb);
        changed += 1;
        await wait(500);
      }}
    }}
    if (changed === 0) break;
    await wait(300);
  }}
  await wait(1500);
  const tables = Array.from(document.querySelectorAll('table'));
  const dataTable = tables.reduce((best, table) => {{
    const rows = table.querySelectorAll('tbody tr').length;
    return rows > (best ? best.rows : 0) ? {{ el: table, rows }} : best;
  }}, null);
  if (!dataTable) return {{ keyword, opened, overview, sceneTable: {{ headers: [], rowCount: 0, rows: [] }} }};
  const table = dataTable.el;
  const headers = Array.from(table.querySelectorAll('thead th, th')).map((th) => th.textContent.trim());
  const rows = Array.from(table.querySelectorAll('tbody tr')).map((tr) =>
    Array.from(tr.querySelectorAll('td')).map((td) => td.textContent.trim())
  );
  return {{ keyword, opened, overview, sceneTable: {{ headers, rowCount: rows.length, rows }} }};
}})()
"""


def webbridge_open_square():
    return webbridge_json("navigate", {
        "url": DEFAULT_PAGE,
        "newTab": True,
        "group_title": "同行对比",
    })


def webbridge_search(keyword, limit):
    webbridge_open_square()
    result = webbridge_value(webbridge_json(
        "evaluate",
        {"code": webbridge_search_code(keyword, limit)},
    ))
    if result.get("loginRequired"):
        raise LoginRequired("buyin 当前浏览器未登录，请先在打开的页面完成登录")
    if result.get("error"):
        raise WebBridgeError(result["error"])
    items = result.get("items") or []
    if not items:
        raise WebBridgeError("达人广场没有搜索结果")
    return items


def webbridge_scrape_detail(keyword, item):
    profile_url = (
        "https://buyin.jinritemai.com/dashboard/servicehall/daren-profile"
        f"?uid={item['uid']}&enter_from=1&scene=1&author_type=1"
    )
    webbridge_json("navigate", {
        "url": profile_url,
        "newTab": False,
        "group_title": "同行对比",
    })
    result = webbridge_value(webbridge_json(
        "evaluate",
        {"code": webbridge_detail_code(keyword, item)},
    ))
    if result.get("loginRequired"):
        raise LoginRequired("buyin 当前浏览器未登录，请先在打开的页面完成登录")
    if result.get("error"):
        raise WebBridgeError(result["error"])
    return result


def run_webbridge_capture(server, keyword, limit, mode):
    keyword = str(keyword or "").strip()
    if not keyword:
        raise WebBridgeError("请输入同行搜索关键词")
    limit = max(1, min(int(limit or 1), 50))
    mode = mode if mode in {"search_only", "search_and_detail"} else "search_and_detail"
    items = webbridge_search(keyword, limit)
    if mode == "search_only":
        imported = api_json(server, "POST", "/api/competitors/import", {
            "keyword": keyword,
            "count": len(items),
            "items": items,
        })
        return {
            "profileCount": imported.get("data", {}).get("summary", {}).get("profileCount", len(items)),
            "sessionCount": 0,
            "mode": mode,
        }
    profile_count = 0
    session_count = 0
    for item in items:
        detail = webbridge_scrape_detail(keyword, item)
        imported = api_json(server, "POST", "/api/competitors/import", detail)
        summary = imported.get("data", {}).get("summary", {})
        profile_count += summary.get("profileCount", 1)
        session_count += summary.get("sessionCount", 0)
    return {
        "profileCount": profile_count,
        "sessionCount": session_count,
        "mode": mode,
    }


def process_run(server, run, user_data_dir, headless):
    try:
        from playwright.sync_api import sync_playwright
    except ImportError as exc:
        raise RuntimeError("缺少 playwright：请先执行 python -m pip install playwright && python -m playwright install chromium") from exc

    keyword = run["keyword"]
    limit = int(run.get("limit") or 1)
    imported = 0
    with sync_playwright() as playwright:
      context = playwright.chromium.launch_persistent_context(
          user_data_dir=user_data_dir,
          headless=headless,
          viewport={"width": 1440, "height": 960},
      )
      page = context.pages[0] if context.pages else context.new_page()
      try:
          navigate_to_square(page)
          search_keyword(page, keyword)
          items = get_daren_list(page)[:limit]
          if run.get("mode") == "search_only":
              api_json(server, "POST", "/api/competitors/import", {
                  "keyword": keyword,
                  "count": len(items),
                  "items": items,
              })
              api_json(server, "POST", f"/api/competitors/scrape-runs/{run['id']}/complete", {
                  "executorId": run.get("executorId") or "local-playwright",
                  "summary": {"profileCount": len(items), "sessionCount": 0},
              })
              return
          api_json(server, "PATCH", f"/api/competitors/scrape-runs/{run['id']}/progress", {
              "current": 0,
              "total": len(items),
          })
          for index, item in enumerate(items, start=1):
              result = scrape_detail(page, keyword, item)
              api_json(server, "POST", "/api/competitors/import", result)
              imported += 1
              api_json(server, "PATCH", f"/api/competitors/scrape-runs/{run['id']}/progress", {
                  "current": index,
                  "total": len(items),
              })
          api_json(server, "POST", f"/api/competitors/scrape-runs/{run['id']}/complete", {
              "executorId": run.get("executorId") or "local-playwright",
              "summary": {"profileCount": imported, "requestedCount": len(items)},
          })
      finally:
          context.close()


def open_login_window(user_data_dir):
    try:
        from playwright.sync_api import sync_playwright
    except ImportError as exc:
        raise RuntimeError("缺少 playwright：请先执行 python -m pip install playwright && python -m playwright install chromium") from exc

    with sync_playwright() as playwright:
        context = playwright.chromium.launch_persistent_context(
            user_data_dir=user_data_dir,
            headless=False,
            viewport={"width": 1440, "height": 960},
        )
        page = context.pages[0] if context.pages else context.new_page()
        page.goto(DEFAULT_PAGE, wait_until="domcontentloaded", timeout=60000)
        print("[INFO] 请在打开的浏览器里完成 buyin 登录。登录完成后回到终端按 Enter 关闭窗口。")
        input()
        context.close()


def open_login_window_until_closed(user_data_dir, seconds):
    try:
        from playwright.sync_api import sync_playwright
    except ImportError as exc:
        raise RuntimeError("缺少 playwright：请先执行 python -m pip install playwright && python -m playwright install chromium") from exc

    with sync_playwright() as playwright:
        context = playwright.chromium.launch_persistent_context(
            user_data_dir=user_data_dir,
            headless=False,
            viewport={"width": 1440, "height": 960},
        )
        page = context.pages[0] if context.pages else context.new_page()
        page.goto(DEFAULT_PAGE, wait_until="domcontentloaded", timeout=60000)
        print("[INFO] buyin 登录窗口已打开。登录完成后可以直接关闭窗口。")
        deadline = time.time() + seconds
        while time.time() < deadline:
            live_pages = [item for item in context.pages if not item.is_closed()]
            if not live_pages:
                break
            time.sleep(1)
        context.close()


def spawn_runner(args, *, cwd=None):
    command = [sys.executable, os.path.abspath(__file__), *args]
    popen_kwargs = {
        "cwd": cwd or os.getcwd(),
        "stdin": subprocess.DEVNULL,
        "stdout": subprocess.DEVNULL,
        "stderr": subprocess.DEVNULL,
    }
    if sys.platform == "win32":
        popen_kwargs["creationflags"] = subprocess.CREATE_NEW_PROCESS_GROUP
    return subprocess.Popen(command, **popen_kwargs)


class BuyinAssistantHandler(BaseHTTPRequestHandler):
    server_version = "BuyinCompetitorAssistant/1.0"

    def end_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Accept")
        self.send_header("Access-Control-Allow-Private-Network", "true")
        super().end_headers()

    def send_json(self, status, payload):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def read_json(self):
        length = int(self.headers.get("Content-Length") or 0)
        if length <= 0:
            return {}
        body = self.rfile.read(length).decode("utf-8")
        return json.loads(body) if body else {}

    def do_OPTIONS(self):
        self.send_response(204)
        self.end_headers()

    def do_GET(self):
        path = urllib.parse.urlparse(self.path).path
        if path == "/webbridge/health":
            try:
                result = webbridge_json("list_tabs", {})
                tabs = result.get("tabs") or []
                self.send_json(200, {
                    "status": "ok",
                    "tabCount": len(tabs),
                    "webbridge": KIMI_WEBBRIDGE_BASE,
                })
            except Exception as exc:
                self.send_json(503, {"error": str(exc)})
            return
        if path != "/health":
            self.send_json(404, {"error": "not_found"})
            return
        self.send_json(200, {
            "status": "ok",
            "server": self.server.remote_server,
            "userDataDir": self.server.user_data_dir,
            "executorId": self.server.executor_id,
        })

    def do_POST(self):
        path = urllib.parse.urlparse(self.path).path
        if path == "/login":
            process = spawn_runner([
                "--user-data-dir",
                self.server.user_data_dir,
                "--login-window",
                "--login-window-seconds",
                str(LOGIN_WINDOW_SECONDS),
            ])
            self.send_json(202, {
                "status": "started",
                "pid": process.pid,
                "message": "buyin 登录窗口已打开",
            })
            return
        if path == "/webbridge/open":
            try:
                webbridge_open_square()
                self.send_json(202, {
                    "status": "opened",
                    "message": "已在当前浏览器打开 buyin 达人广场",
                })
            except Exception as exc:
                self.send_json(503, {"error": str(exc)})
            return
        if path == "/webbridge/scrape":
            try:
                body = self.read_json()
                summary = run_webbridge_capture(
                    self.server.remote_server,
                    body.get("keyword"),
                    body.get("limit"),
                    body.get("mode"),
                )
                self.send_json(201, {
                    "status": "completed",
                    "summary": summary,
                    "message": (
                        f"已导入 {summary['profileCount']} 位达人、"
                        f"{summary['sessionCount']} 场直播"
                    ),
                })
            except LoginRequired as exc:
                self.send_json(409, {"error": str(exc), "code": "login_required"})
            except Exception as exc:
                self.send_json(500, {"error": str(exc)})
            return
        if path == "/run-once":
            command = [
                "--server",
                self.server.remote_server,
                "--executor-id",
                self.server.executor_id,
                "--user-data-dir",
                self.server.user_data_dir,
                "--once",
            ]
            if self.server.headless:
                command.append("--headless")
            process = spawn_runner(command)
            self.send_json(202, {
                "status": "started",
                "pid": process.pid,
                "message": "已启动一次同行采集",
            })
            return
        self.send_json(404, {"error": "not_found"})

    def log_message(self, format, *args):
        print("[ASSISTANT]", format % args)


def serve_local_assistant(args):
    server = ThreadingHTTPServer(
        (args.assistant_host, args.assistant_port),
        BuyinAssistantHandler,
    )
    server.remote_server = args.server
    server.user_data_dir = args.user_data_dir
    server.executor_id = args.executor_id
    server.headless = args.headless
    print(
        "[INFO] 本机 buyin 助手已启动："
        f"http://{args.assistant_host}:{args.assistant_port}"
    )
    print(f"[INFO] 远端任务服务：{args.server}")
    print("[INFO] 页面上的登录/执行按钮会调用这个本机助手。按 Ctrl+C 退出。")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n[INFO] 本机助手已退出")
    finally:
        server.server_close()


def run_once(args):
    run = api_json(args.server, "POST", "/api/competitors/scrape-runs/claim", {
        "executorId": args.executor_id,
    }).get("data")
    if not run:
        print("[INFO] 没有待执行的同行采集任务")
        return
    print(f"[INFO] 领取任务 #{run['id']}: {run['keyword']} x {run['limit']}")
    try:
        process_run(args.server, run, args.user_data_dir, args.headless)
        print(f"[INFO] 任务 #{run['id']} 完成")
    except LoginRequired as exc:
        api_json(args.server, "POST", f"/api/competitors/scrape-runs/{run['id']}/fail", {
            "status": "login_required",
            "message": str(exc),
        })
        print(f"[LOGIN_REQUIRED] {exc}")
    except Exception as exc:
        api_json(args.server, "POST", f"/api/competitors/scrape-runs/{run['id']}/fail", {
            "message": str(exc),
        })
        raise


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--server", default="http://127.0.0.1:27890")
    parser.add_argument("--executor-id", default="local-playwright")
    parser.add_argument(
        "--user-data-dir",
        default=os.path.abspath(".runtime/buyin-playwright-profile"),
    )
    parser.add_argument("--headless", action="store_true")
    parser.add_argument("--login", action="store_true")
    parser.add_argument("--login-window", action="store_true")
    parser.add_argument("--login-window-seconds", type=int, default=LOGIN_WINDOW_SECONDS)
    parser.add_argument("--once", action="store_true")
    parser.add_argument("--serve", action="store_true")
    parser.add_argument("--assistant-host", default=DEFAULT_ASSISTANT_HOST)
    parser.add_argument("--assistant-port", type=int, default=DEFAULT_ASSISTANT_PORT)
    parser.add_argument("--interval", type=int, default=20)
    args = parser.parse_args()

    os.makedirs(args.user_data_dir, exist_ok=True)
    if args.serve:
        serve_local_assistant(args)
        return
    if args.login:
        open_login_window(args.user_data_dir)
        return
    if args.login_window:
        open_login_window_until_closed(args.user_data_dir, args.login_window_seconds)
        return
    while True:
        run_once(args)
        if args.once:
            break
        time.sleep(args.interval)


if __name__ == "__main__":
    main()
