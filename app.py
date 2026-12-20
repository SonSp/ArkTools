"""ArkTools FastAPI backend + pywebview desktop launcher."""

from __future__ import annotations

import argparse
import inspect
import json
import sys
import threading
import time
import traceback
import urllib.request
import webbrowser
from pathlib import Path

import httpx
import uvicorn
from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from process_mgr import ProcessManager

if getattr(sys, "frozen", False):
    RESOURCE_DIR = Path(getattr(sys, "_MEIPASS", Path(sys.executable).resolve().parent))
    DATA_DIR = Path(sys.executable).resolve().parent
else:
    RESOURCE_DIR = Path(__file__).resolve().parent
    DATA_DIR = RESOURCE_DIR

SETTINGS_PATH = DATA_DIR / "settings.json"
EXAMPLE_SETTINGS_PATH = RESOURCE_DIR / "settings.example.json"


def _load_settings() -> dict:
    defaults = {
        "server_dir": "",
        "client_dir": "",
        "client_cmd": "main_attach_pc_py312.cmd",
        "asset_dir": "",
        "server_host": "127.0.0.1",
        "server_port": 8443,
        "gm_host": "127.0.0.1",
        "gm_port": 18443,
        "default_account": "",
    }
    if EXAMPLE_SETTINGS_PATH.is_file():
        try:
            defaults.update(json.loads(EXAMPLE_SETTINGS_PATH.read_text(encoding="utf-8")))
        except Exception:
            pass
    if SETTINGS_PATH.is_file():
        try:
            defaults.update(json.loads(SETTINGS_PATH.read_text(encoding="utf-8")))
        except Exception:
            pass
    return defaults


SETTINGS = _load_settings()
ASSET_DIR: Path | None = Path(SETTINGS["asset_dir"]) if str(SETTINGS.get("asset_dir", "")).strip() else None
PROC_MGR = ProcessManager(DATA_DIR, SETTINGS)

app = FastAPI(title="ArkTools")
app.mount("/static", StaticFiles(directory=str(RESOURCE_DIR / "static")), name="static")


def _server_base() -> str:
    return f"http://{SETTINGS.get('server_host', '127.0.0.1')}:{SETTINGS.get('server_port', 8443)}"


@app.get("/")
async def index():
    return FileResponse(str(RESOURCE_DIR / "static" / "index.html"))


@app.get("/api/assets/avatar/{char_id}")
async def asset_avatar(char_id: str):
    if ASSET_DIR is None or not ASSET_DIR.is_dir():
        return Response(status_code=204)
    av_dir = ASSET_DIR / "avatar"
    for cand in (f"{char_id}.png", f"{char_id}_2.png"):
        p = av_dir / cand
        if p.is_file():
            return FileResponse(str(p), media_type="image/png")
    return Response(status_code=204)


@app.get("/api/assets/portrait/{key:path}")
async def asset_portrait(key: str):
    if ASSET_DIR is None or not ASSET_DIR.is_dir():
        return Response(status_code=204)
    p_dir = ASSET_DIR / "portrait"
    norm = key.replace("@", "_")
    candidates = [f"{norm}.png", f"{key}.png"]
    if "_" in key and "#" not in norm and not norm.endswith("_1") and not norm.endswith("_2"):
        candidates = [f"{norm}_2.png", f"{norm}_1.png"] + candidates
    for cand in candidates:
        p = p_dir / cand
        if p.is_file():
            return FileResponse(str(p), media_type="image/png")
    return Response(status_code=204)


@app.get("/api/assets/item/{icon_id}")
async def asset_item(icon_id: str):
    if ASSET_DIR is None or not ASSET_DIR.is_dir():
        return Response(status_code=204)
    it_dir = ASSET_DIR / "item"
    for cand in (f"{icon_id}.png", f"class_{icon_id}.png"):
        p = it_dir / cand
        if p.is_file():
            return FileResponse(str(p), media_type="image/png")
    return Response(status_code=204)


@app.get("/api/system/settings")
async def system_get_settings():
    return {
        "settings": SETTINGS,
        "pathStatus": PROC_MGR.validate_paths(),
    }


@app.post("/api/system/settings")
async def system_save_settings(request: Request):
    global ASSET_DIR
    body = await request.json()
    for key in (
        "server_dir",
        "client_dir",
        "client_cmd",
        "asset_dir",
        "server_host",
        "gm_host",
        "default_account",
    ):
        if key in body:
            SETTINGS[key] = str(body[key]).strip()
    for pkey in ("server_port", "gm_port"):
        if pkey in body:
            try:
                SETTINGS[pkey] = int(body[pkey])
            except (ValueError, TypeError):
                pass

    SETTINGS_PATH.write_text(json.dumps(SETTINGS, ensure_ascii=False, indent=2), encoding="utf-8")
    PROC_MGR.reload_settings(SETTINGS)
    ASSET_DIR = Path(SETTINGS["asset_dir"]) if SETTINGS.get("asset_dir") else None
    return {
        "ok": True,
        "settings": SETTINGS,
        "pathStatus": PROC_MGR.validate_paths(),
    }


@app.get("/api/system/status")
async def system_status():
    port_ready = PROC_MGR.is_port_open()
    proc_running = PROC_MGR.is_server_running()
    users = PROC_MGR.list_local_users()
    pstatus = PROC_MGR.validate_paths()
    default_acc = str(SETTINGS.get("default_account", "")).strip() or (users[0] if users else "")
    return {
        "serverRunning": proc_running,
        "serverReady": port_ready,
        "serverPort": int(SETTINGS.get("server_port", 8443)),
        "defaultUid": default_acc,
        "users": users,
        "needsSetup": pstatus["needsSetup"],
        "pathStatus": pstatus,
    }


@app.post("/api/system/server/start")
async def system_server_start():
    return PROC_MGR.start_server()


@app.post("/api/system/server/stop")
async def system_server_stop():
    return PROC_MGR.stop_server()


@app.post("/api/system/client/launch")
async def system_client_launch():
    return PROC_MGR.launch_client()


@app.get("/api/system/logs")
async def system_logs(source: str = "server", after: int = 0):
    return PROC_MGR.get_logs(source=source, after=after)


@app.post("/api/system/auto_backup/{uid}")
async def system_auto_backup(uid: str, request: Request):
    raw = await request.body()
    body = json.loads(raw) if raw else {}
    return PROC_MGR.auto_backup_if_needed(uid, reason=body.get("reason", "GM 操作前自动快照"))


@app.get("/api/system/backups/{uid}")
async def system_list_backups(uid: str):
    return {"backups": PROC_MGR.list_backups(uid)}


@app.post("/api/system/backups/{uid}")
async def system_create_backup(uid: str, request: Request):
    body = await request.json()
    return PROC_MGR.create_backup(uid, note=body.get("note", ""))


@app.post("/api/system/backups/{uid}/restore")
async def system_restore_backup(uid: str, request: Request):
    body = await request.json()
    return PROC_MGR.restore_backup(uid, backup_id=body.get("backupId", ""))


@app.api_route("/api/gm/{path:path}", methods=["GET", "POST"])
async def proxy_gm(path: str, request: Request):
    target_url = f"{_server_base()}/admin/{path}"
    params = dict(request.query_params)
    body = await request.body()
    headers = {"content-type": request.headers.get("content-type", "application/json")}
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.request(
                request.method,
                target_url,
                params=params,
                content=body if body else None,
                headers=headers,
            )
        return Response(
            content=resp.content,
            status_code=resp.status_code,
            media_type=resp.headers.get("content-type", "application/json"),
        )
    except httpx.ConnectError:
        raise HTTPException(status_code=503, detail="OpenBachelorS 服务端未启动，请先在发射台启动服务端")


def _wait_ready(url: str, timeout: float = 10.0) -> None:
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=0.5):
                return
        except Exception:
            time.sleep(0.15)


def main() -> None:
    if sys.stdout is None or sys.stderr is None:
        log_fh = open(DATA_DIR / "arktools.log", "a", encoding="utf-8")
        if sys.stdout is None:
            sys.stdout = log_fh
        if sys.stderr is None:
            sys.stderr = log_fh

    parser = argparse.ArgumentParser(description="ArkTools Desktop Launcher")
    parser.add_argument("--browser", action="store_true", help="Open in default browser instead of pywebview")
    parser.add_argument("--no-gui", action="store_true", help="Run headless server only")
    args = parser.parse_args()

    host = SETTINGS.get("gm_host", "127.0.0.1")
    port = int(SETTINGS.get("gm_port", 18443))
    url = f"http://{host}:{port}"

    server_thread = threading.Thread(
        target=uvicorn.run,
        args=(app,),
        kwargs={"host": host, "port": port, "log_config": None},
        daemon=True,
    )
    server_thread.start()
    _wait_ready(f"{url}/api/system/status")

    if args.no_gui:
        server_thread.join()
        return

    if args.browser:
        webbrowser.open(url)
        server_thread.join()
        return

    try:
        import webview

        webview.create_window(
            "ArkTools",
            url,
            width=1380,
            height=860,
            min_size=(1120, 720),
            background_color="#F2EFE9",
        )
        icon_path = RESOURCE_DIR / "assets" / "icon.ico"
        start_kwargs = {}
        if icon_path.is_file() and "icon" in inspect.signature(webview.start).parameters:
            start_kwargs["icon"] = str(icon_path)
        webview.start(**start_kwargs)
    except Exception:
        traceback.print_exc()
        webbrowser.open(url)
        server_thread.join()


if __name__ == "__main__":
    main()
