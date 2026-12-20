"""Process, dual-channel log, port, path validation, and auto-backup manager for ArkTools."""

from __future__ import annotations

import json
import os
import re
import shutil
import socket
import subprocess
import threading
import time
from collections import deque
from datetime import datetime
from pathlib import Path

_ANSI_RE = re.compile(r"\x1B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~])")


class ProcessManager:
    def __init__(self, data_dir: Path, settings: dict) -> None:
        self.data_dir = data_dir
        self.backups_dir = data_dir / "backups"
        self.backups_dir.mkdir(parents=True, exist_ok=True)

        self._server_proc: subprocess.Popen | None = None
        self._client_proc: subprocess.Popen | None = None
        self._log_lock = threading.Lock()
        self._logs: dict[str, deque[str]] = {
            "server": deque(maxlen=600),
            "client": deque(maxlen=600),
        }
        self._log_seq: dict[str, int] = {"server": 0, "client": 0}
        self._last_auto_backup: dict[str, float] = {}

        self.settings: dict = {}
        self.server_dir: Path | None = None
        self.client_dir: Path | None = None
        self.reload_settings(settings)

    def reload_settings(self, settings: dict) -> None:
        self.settings = dict(settings)
        srv = str(settings.get("server_dir", "")).strip()
        cli = str(settings.get("client_dir", "")).strip()
        self.server_dir = Path(srv) if srv else None
        self.client_dir = Path(cli) if cli else None

    def validate_paths(self) -> dict:
        srv_ok = bool(self.server_dir and self.server_dir.is_dir() and (self.server_dir / "pyproject.toml").is_file())
        cmd_name = str(self.settings.get("client_cmd", "main_attach_pc_py312.cmd")).strip()
        cli_ok = bool(self.client_dir and self.client_dir.is_dir() and cmd_name and (self.client_dir / cmd_name).is_file())
        asset_raw = str(self.settings.get("asset_dir", "")).strip()
        asset_ok = bool(asset_raw and Path(asset_raw).is_dir())
        return {
            "serverValid": srv_ok,
            "clientValid": cli_ok,
            "assetValid": asset_ok,
            "needsSetup": not srv_ok,
        }

    def is_port_open(self, host: str = "127.0.0.1", port: int | None = None) -> bool:
        target_port = port or int(self.settings.get("server_port", 8443))
        try:
            with socket.create_connection((host, target_port), timeout=0.35):
                return True
        except OSError:
            return False

    def is_server_running(self) -> bool:
        if self._server_proc is not None and self._server_proc.poll() is None:
            return True
        return self.is_port_open()

    def _append_log(self, source: str, line: str) -> None:
        clean = _ANSI_RE.sub("", line).rstrip("\r\n")
        if not clean:
            return
        with self._log_lock:
            self._logs[source].append(clean)
            self._log_seq[source] += 1

    def _stream_reader(self, source: str, pipe) -> None:
        try:
            for line in iter(pipe.readline, ""):
                self._append_log(source, line)
        except Exception:
            pass
        finally:
            try:
                pipe.close()
            except Exception:
                pass

    def get_logs(self, source: str = "server", after: int = 0) -> dict:
        src = source if source in ("server", "client") else "server"
        with self._log_lock:
            total = self._log_seq[src]
            items = list(self._logs[src])
            start_seq = total - len(items)
            if after <= start_seq:
                out = items
            else:
                offset = after - start_seq
                out = items[offset:] if offset < len(items) else []
            return {"seq": total, "lines": out}

    def start_server(self) -> dict:
        if not self.validate_paths()["serverValid"] or self.server_dir is None:
            return {"ok": False, "message": "请先在右上角「设置」中配置有效的 OpenBachelorS 服务端目录"}
        if self.is_server_running():
            return {"ok": True, "message": "服务端已在运行"}

        cmd = [
            "poetry",
            "run",
            "uvicorn",
            "openbachelors.app:app",
            "--host",
            str(self.settings.get("server_host", "127.0.0.1")),
            "--port",
            str(self.settings.get("server_port", 8443)),
            "--reload",
        ]
        env = os.environ.copy()
        env["PYTHONUNBUFFERED"] = "1"
        creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        self._server_proc = subprocess.Popen(
            cmd,
            cwd=str(self.server_dir),
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            encoding="utf-8",
            errors="replace",
            env=env,
            creationflags=creationflags,
        )
        self._append_log("server", f"[ArkTools] 启动 OpenBachelorS 服务端 (PID={self._server_proc.pid})...")
        threading.Thread(target=self._stream_reader, args=("server", self._server_proc.stdout), daemon=True).start()
        return {"ok": True, "pid": self._server_proc.pid, "message": "服务端启动中"}

    def stop_server(self) -> dict:
        default_acc = str(self.settings.get("default_account", "")).strip()
        if not default_acc:
            users = self.list_local_users()
            default_acc = users[0] if users else ""
        if default_acc:
            self.auto_backup_if_needed(default_acc, reason="停机前自动快照", min_interval_sec=30)

        if self._server_proc is not None and self._server_proc.poll() is None:
            pid = self._server_proc.pid
            subprocess.run(["taskkill", "/F", "/T", "/PID", str(pid)], capture_output=True)
            self._server_proc = None
            self._append_log("server", f"[ArkTools] 已停止服务端 (PID={pid})")
            return {"ok": True, "message": "已自动备份并停止服务端"}

        port = int(self.settings.get("server_port", 8443))
        out = subprocess.run(["netstat", "-ano", "-p", "TCP"], capture_output=True, text=True).stdout
        killed = []
        for line in out.splitlines():
            if f":{port}" in line and "LISTENING" in line:
                parts = line.split()
                if parts and parts[-1].isdigit() and int(parts[-1]) > 0:
                    pid = parts[-1]
                    subprocess.run(["taskkill", "/F", "/T", "/PID", pid], capture_output=True)
                    killed.append(pid)
        if killed:
            self._append_log("server", f"[ArkTools] 已停止外部服务端进程 (PID={','.join(killed)})")
            return {"ok": True, "message": "已自动备份并停止外部服务端"}
        return {"ok": True, "message": "服务端未运行"}

    def launch_client(self) -> dict:
        if self.client_dir is None or not self.client_dir.is_dir():
            return {"ok": False, "message": "请先在右上角「设置」中配置有效的 OpenBachelorC 客户端目录"}
        cmd_name = str(self.settings.get("client_cmd", "main_attach_pc_py312.cmd")).strip()
        cmd_file = self.client_dir / cmd_name
        if not cmd_file.is_file():
            return {"ok": False, "message": f"未找到客户端启动脚本: {cmd_file}"}
        env = os.environ.copy()
        env["PYTHONUNBUFFERED"] = "1"
        creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        self._client_proc = subprocess.Popen(
            ["cmd.exe", "/c", str(cmd_file)],
            cwd=str(self.client_dir),
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            encoding="utf-8",
            errors="replace",
            env=env,
            creationflags=creationflags,
        )
        self._append_log("client", f"[ArkTools] 后台注入启动 PC 客户端 ({cmd_file.name}, PID={self._client_proc.pid})...")
        threading.Thread(target=self._stream_reader, args=("client", self._client_proc.stdout), daemon=True).start()
        return {"ok": True, "message": "PC 客户端已在后台注入启动（日志见「客户端」栏）"}

    def list_local_users(self) -> list[str]:
        if self.server_dir is None:
            return []
        sav_root = self.server_dir / "multi_sav"
        if not sav_root.is_dir():
            return []
        out = []
        for p in sorted(sav_root.iterdir()):
            if not p.is_dir():
                continue
            name = p.name
            if name.endswith(".bak") or name.startswith("_") or name.startswith("__pytest_"):
                continue
            if (p / "delta.json").is_file():
                out.append(name)
        return out

    def list_backups(self, uid: str) -> list[dict]:
        if not uid:
            return []
        u_dir = self.backups_dir / uid
        if not u_dir.is_dir():
            return []
        items = []
        for p in sorted(u_dir.iterdir(), reverse=True):
            if not p.is_dir():
                continue
            meta_file = p / "backup_meta.json"
            meta = {}
            if meta_file.is_file():
                try:
                    meta = json.loads(meta_file.read_text(encoding="utf-8"))
                except Exception:
                    pass
            items.append(
                {
                    "id": p.name,
                    "note": meta.get("note", ""),
                    "createdAt": meta.get("createdAt", p.name),
                    "sizeKb": round(sum(f.stat().st_size for f in p.rglob("*") if f.is_file()) / 1024, 1),
                }
            )
        return items

    def create_backup(self, uid: str, note: str = "") -> dict:
        if not uid or self.server_dir is None:
            return {"ok": False, "message": "尚未配置服务端目录或有效账号"}
        src = self.server_dir / "multi_sav" / uid
        if not src.is_dir():
            return {"ok": False, "message": f"存档目录不存在: {uid}"}
        stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
        dst = self.backups_dir / uid / stamp
        dst.mkdir(parents=True, exist_ok=True)
        for fn in ("delta.json", "extra.json", "gacha_history.jsonl"):
            f = src / fn
            if f.is_file():
                shutil.copy2(f, dst / fn)
        (dst / "backup_meta.json").write_text(
            json.dumps({"note": note.strip(), "createdAt": datetime.now().strftime("%Y-%m-%d %H:%M:%S")}, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
        self._last_auto_backup[uid] = time.time()
        self._append_log("server", f"[ArkTools] 已刻录磁带快照 {uid}/{stamp} ({note.strip() or '手动'})")
        return {"ok": True, "id": stamp}

    def auto_backup_if_needed(self, uid: str, reason: str = "GM 操作前自动快照", min_interval_sec: int = 180) -> dict:
        if not uid:
            return {"ok": True, "skipped": True}
        now = time.time()
        last = self._last_auto_backup.get(uid, 0.0)
        if now - last < min_interval_sec:
            return {"ok": True, "skipped": True}
        return self.create_backup(uid, note=reason)

    def restore_backup(self, uid: str, backup_id: str) -> dict:
        if self.is_server_running():
            return {"ok": False, "message": "请先停机再执行磁带还原"}
        if not uid or self.server_dir is None:
            return {"ok": False, "message": "尚未配置服务端目录或有效账号"}
        src = self.backups_dir / uid / backup_id
        dst = self.server_dir / "multi_sav" / uid
        if not src.is_dir():
            return {"ok": False, "message": "备份不存在"}
        if dst.is_dir():
            self.create_backup(uid, note=f"还原前自动快照 ({backup_id})")
        dst.mkdir(parents=True, exist_ok=True)
        for fn in ("delta.json", "extra.json", "gacha_history.jsonl"):
            f = src / fn
            if f.is_file():
                shutil.copy2(f, dst / fn)
        self._append_log("server", f"[ArkTools] 已还原账号 {uid} <- 磁带 {backup_id}")
        return {"ok": True, "message": "磁带快照已还原"}
