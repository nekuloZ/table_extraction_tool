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

    def do_OPTIONS(self):
        self.send_response(204)
        self.end_headers()

    def do_GET(self):
        path = urllib.parse.urlparse(self.path).path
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
