#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
server.py —— 本地工作台服务（静态文件 + 文件读写 API）

用法：
    python server.py                # 默认 http://127.0.0.1:8765
    python server.py --port 9000    # 指定端口
    python server.py --open         # 启动后自动打开浏览器

提供的接口：
    GET  /api/ping                     健康检查
    GET  /api/list?path=pages          目录列表（JSON）
    GET  /api/file?path=pages/x.md     读取文件
    POST /api/file     {path, content} 写入文件（自动建目录）
    POST /api/move     {from, to}      重命名 / 移动
    POST /api/delete   {path}          删除文件
    POST /api/mkdir    {path}          创建目录
"""

import json
import mimetypes
import os
import sys
import webbrowser
import argparse
from datetime import datetime
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse, parse_qs, unquote

ROOT = Path(__file__).resolve().parent
MAX_BODY = 8 * 1024 * 1024  # 8MB


def safe_path(rel: str) -> Path:
    """把请求里的相对路径解析成 ROOT 内的绝对路径，越界直接抛错。"""
    if rel is None:
        rel = ""
    rel = unquote(str(rel)).replace("\\", "/").lstrip("/")
    if rel in ("", "."):
        return ROOT
    target = (ROOT / rel).resolve()
    try:
        target.relative_to(ROOT)
    except ValueError:
        raise PermissionError("路径越界: %s" % rel)
    return target


def rel_of(path: Path) -> str:
    return str(path.resolve().relative_to(ROOT)).replace(os.sep, "/")


class Handler(SimpleHTTPRequestHandler):
    server_version = "StudyDesk/1.0"

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    # ---------------- 基础 ----------------
    def log_message(self, fmt, *args):
        if self.path.startswith("/api/"):
            sys.stderr.write("[api] %s - %s\n" % (self.address_string(), fmt % args))

    def end_headers(self):
        """给 PWA 相关文件和「正在改的」源码文件加上合适的缓存策略。"""
        path = urlparse(self.path).path
        if path.endswith("/sw.js"):
            self.send_header("Cache-Control", "no-cache, no-store, must-revalidate")
            self.send_header("Service-Worker-Allowed", "/")
        elif path.lower().endswith((".html", ".js", ".mjs", ".css", ".json", ".webmanifest")):
            # 本地开发：随时改文件，禁止强缓存，只做条件请求（304 很便宜）
            self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def _json(self, obj, code=200):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()
        self.wfile.write(body)

    def _err(self, msg, code=400):
        self._json({"ok": False, "error": str(msg)}, code)

    def _body(self):
        length = int(self.headers.get("Content-Length") or 0)
        if length <= 0:
            return {}
        if length > MAX_BODY:
            raise ValueError("请求体过大")
        raw = self.rfile.read(length)
        return json.loads(raw.decode("utf-8") or "{}")

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()

    # ---------------- GET ----------------
    def do_GET(self):
        parsed = urlparse(self.path)
        if parsed.path.startswith("/api/"):
            try:
                if parsed.path == "/api/ping":
                    return self._json({"ok": True, "root": str(ROOT), "mode": "server"})
                if parsed.path == "/api/list":
                    return self._api_list(parse_qs(parsed.query).get("path", ["."])[0])
                if parsed.path == "/api/file":
                    return self._api_read(parse_qs(parsed.query).get("path", [""])[0])
                return self._err("未知接口: " + parsed.path, 404)
            except PermissionError as e:
                return self._err(e, 403)
            except Exception as e:
                return self._err(e, 500)
        return super().do_GET()

    # ---------------- POST ----------------
    def do_POST(self):
        parsed = urlparse(self.path)
        if not parsed.path.startswith("/api/"):
            return self._err("未知接口", 404)
        try:
            data = self._body()
            if parsed.path == "/api/file":
                path = safe_path(data.get("path"))
                content = data.get("content", "")
                if path.suffix.lower() in (".md", ".html", ".htm", ".css", ".js", ".json", ".txt", ".csv", ".xml", ".svg"):
                    path.parent.mkdir(parents=True, exist_ok=True)
                    path.write_text(content, encoding="utf-8")
                else:
                    path.parent.mkdir(parents=True, exist_ok=True)
                    path.write_text(content, encoding="utf-8")
                return self._json({"ok": True, "path": rel_of(path), "size": path.stat().st_size})
            if parsed.path == "/api/move":
                src = safe_path(data.get("from"))
                dst = safe_path(data.get("to"))
                if not src.exists():
                    return self._err("源文件不存在", 404)
                if dst.exists():
                    return self._err("目标已存在，未覆盖", 409)
                dst.parent.mkdir(parents=True, exist_ok=True)
                src.rename(dst)
                return self._json({"ok": True, "from": rel_of(src), "to": rel_of(dst)})
            if parsed.path == "/api/delete":
                target = safe_path(data.get("path"))
                if target.is_dir():
                    return self._err("不会删除目录，请手动处理", 400)
                if target.exists():
                    target.unlink()
                return self._json({"ok": True})
            if parsed.path == "/api/mkdir":
                target = safe_path(data.get("path"))
                target.mkdir(parents=True, exist_ok=True)
                return self._json({"ok": True, "path": rel_of(target)})
            return self._err("未知接口: " + parsed.path, 404)
        except PermissionError as e:
            return self._err(e, 403)
        except json.JSONDecodeError:
            return self._err("请求体不是合法 JSON", 400)
        except Exception as e:
            return self._err(e, 500)

    # ---------------- 具体实现 ----------------
    def _api_list(self, rel):
        target = safe_path(rel)
        if not target.exists():
            return self._json({"ok": True, "path": rel, "entries": []})
        if not target.is_dir():
            return self._err("不是目录", 400)
        entries = []
        for child in sorted(target.iterdir(), key=lambda p: (p.is_file(), p.name.lower())):
            if child.name.startswith("."):
                continue
            try:
                st = child.stat()
            except OSError:
                continue
            entries.append({
                "name": child.name + ("/" if child.is_dir() else ""),
                "path": rel_of(child),
                "type": "dir" if child.is_dir() else "file",
                "size": 0 if child.is_dir() else st.st_size,
                "mtime": int(st.st_mtime * 1000),
            })
        # 名字里多余的斜杠去掉（前端会自己加）
        for e in entries:
            e["name"] = e["name"].rstrip("/")
        return self._json({"ok": True, "path": rel, "entries": entries})

    def _api_read(self, rel):
        target = safe_path(rel)
        if not target.exists():
            return self._err("文件不存在: " + rel, 404)
        if target.is_dir():
            return self._err("是目录不是文件", 400)
        text = target.read_text(encoding="utf-8", errors="replace")
        self.send_response(200)
        self.send_header("Content-Type", "text/plain; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()
        self.wfile.write(text.encode("utf-8"))
        return None


def main():
    parser = argparse.ArgumentParser(description="学习工作台本地服务")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--open", action="store_true", help="启动后自动打开浏览器")
    args = parser.parse_args()

    mimetypes.add_type("text/markdown", ".md")
    mimetypes.add_type("application/manifest+json", ".webmanifest")
    mimetypes.add_type("image/png", ".png")
    addr = (args.host, args.port)
    httpd = ThreadingHTTPServer(addr, Handler)
    url = "http://%s:%d/" % (args.host, args.port)
    print("=" * 52)
    print(" 学习工作台已启动")
    print(" 目录：%s" % ROOT)
    print(" 地址：%s" % url)
    print(" 退出：Ctrl + C")
    print("=" * 52)
    if args.open:
        webbrowser.open(url)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\n已停止。")
    finally:
        httpd.server_close()


if __name__ == "__main__":
    main()
