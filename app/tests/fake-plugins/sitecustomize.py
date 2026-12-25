"""시험용 헤르메스. PYTHONPATH에 넣으면 파이썬이 켜지자마자 athena-plugins.py 대신 답한다.
받아 올 플러그인은 FAKE_PLUGINS(JSON)에 두고, 설정 서버의 일은 HERMES_HOME의 폴더와 config.yaml에 그대로 남긴다."""
import json
import os
import re
import shutil
import sys
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

if "-c" in sys.orig_argv and "HERMES_HOME" in os.environ:
    script, do, *rest = sys.orig_argv[sys.orig_argv.index("-c") + 1:]
    if do != "serve" and script != (Path(__file__).parents[2] / "hermes/athena-plugins.py").read_text("utf-8"):
        sys.exit("athena-plugins.py가 아닌 글을 받았다")
    home, shop = Path(os.environ["HERMES_HOME"]), json.loads(os.environ["FAKE_PLUGINS"])
    config, plugins = home / "config.yaml", home / "plugins"
    lists = lambda: {k: re.findall(r"\w[\w.-]*", (re.search(rf"^  {k}:(.*(?:\n    - .*)*)", config.read_text("utf-8"), re.M) or [0, ""])[1]) for k in ("enabled", "disabled")}

    def switch(name, on):
        now = lists()
        for key, want in (("enabled", on), ("disabled", not on)):
            now[key] = sorted({*now[key], name} if want else {*now[key]} - {name})
        rest = re.sub(r"^  (enabled|disabled):.*\n(    - .*\n)*", "", config.read_text("utf-8"), flags=re.M)
        config.write_text(rest.replace("plugins:\n", "plugins:\n" + "".join(f"  {k}:\n" + "".join(f"    - {n}\n" for n in v) if v else f"  {k}: []\n" for k, v in now.items())), "utf-8")

    class Server(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def reply(self):
            body = json.loads(self.rfile.read(int(self.headers.get("content-length") or 0)) or "{}")
            with open(home / "asked", "a", encoding="utf-8") as log:
                log.write(json.dumps([self.command, self.path.removeprefix("/api/dashboard/agent-plugins/"), body]) + "\n")
            name, _, act = self.path.removeprefix("/api/dashboard/agent-plugins/").partition("/")
            out, code = {"ok": True, "activation": {}}, 200
            if name == "install":
                item = shop[body["catalog_name"] or body["identifier"]]
                name = item["name"]
                if body["inspected_sha"] != item["now"]:
                    out, code = {"detail": "The source changed since you reviewed it"}, 400
                else:
                    shutil.rmtree(plugins / name, ignore_errors=True)
                    (plugins / name).mkdir()
                    for file in item["files"]:
                        (plugins / name / file).write_text(item["mcp"] if file == "mcp.json" else f"name: {name}\n", "utf-8")
                    act = "enable" if body["enable"] else ""
                    out["activation"] = item.get("activation", {}) if body["enable"] else None  # 헤르메스는 켜지 않고 설치하면 비워 답한다
            if act and code == 200:
                switch(name, act == "enable")
                if name == "breaks-guard":
                    config.write_text(config.read_text("utf-8").replace("school-guard", "gone"), "utf-8")
            if self.command == "DELETE":
                shutil.rmtree(plugins / name)
            data = json.dumps(out).encode()
            self.send_response(code)
            self.send_header("content-length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        do_POST = do_DELETE = reply

    if do == "serve":
        server = HTTPServer(("127.0.0.1", 0), Server)
        print(f"HERMES_BACKEND_READY port={server.server_port}", flush=True)
        server.serve_forever()
    blank = {"tools": [], "hooks": [], "middleware": [], "skills": [], "servers": [], "keys": [], "notes": [], "version": "1", "description": "Fake", "mcp": "",
             "capabilities": {"declared": [], "hash": "h", "descriptions": {}}}
    if do == "list":
        out = [{**blank, "key": d.name, "name": d.name, "folder": d.name, "files": [f.name for f in d.iterdir()], "mcp": (d / "mcp.json").read_text("utf-8") if (d / "mcp.json").exists() else "", "on": d.name in lists()["enabled"],
                "source": d.name, "sha": "old", "catalog": ""} for d in sorted(plugins.iterdir()) if d.is_dir()]
    elif do == "catalog":
        out = [{"name": k, **v.get("row", {})} for k, v in shop.items()]
    else:
        want = json.loads(rest[0])
        item = shop[want.get("name") or want["id"]]
        out = {**blank, "source": "x", "open": False, "needs": [], "verdict": "safe", "findings": [], **item, "sha": item.get("sha", item["now"])}
    print(json.dumps(out), flush=True)
    os._exit(0)
