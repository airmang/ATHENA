"""격리 실행기 시험. 윈도에서만 돈다. 합성 스크립트와 합성 자료만 쓴다.

    uv run --directory app/engine python -m pytest ../box -q

실행 사본은 처음 한 번 %TEMP%\\athena-box-시험 에 만들어 다시 쓴다(지워도 된다).
Node 시험은 저장소의 node_modules/electron/dist(또는 BOX_NODE_SOURCE가 가리키는 폴더)가 있을 때만 돈다.
부품 받기 시험은 이 PC의 uv와 npm을 쓰고, pypi.org와 registry.npmjs.org에 닿을 때만 돈다.
"""
import ctypes
import http.server
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

import pytest

import box

windows = pytest.mark.skipif(sys.platform != "win32", reason="윈도에서만 가둘 수 있다")
HERE = Path(__file__).parent
COPIES = Path(tempfile.gettempdir(), "athena-box-시험")
NODE = Path(os.environ.get("BOX_NODE_SOURCE") or HERE.parents[1] / "node_modules/electron/dist")
EXE = os.environ.get("BOX_NODE_EXE", "electron.exe")
SOURCES = {"python": (Path(sys.base_prefix), "python.exe"), "node": (NODE, EXE), "uv": (Path(os.path.realpath(shutil.which("uv") or "없음")).parent, "uv.exe"),
           "npm": (Path(shutil.which("node") or "없음").parent / "node_modules/npm", "bin/npm-cli.js")}

# 두 스크립트는 같은 일을 한다: in을 읽어 out에 쓰고, 막혀야 할 것을 해 보고 그 결과를 out/probe.json에 적는다.
PY = """
import json, os, socket, sys
import helper  # 스크립트 옆 모듈
want, found = json.loads(sys.argv[1]), {}
def attempt(name, work):
    try: found[name] = work()
    except OSError as error: found[name] = f"막힘:{type(error).__name__}:{error.winerror or error.errno}"
def connect(address):
    with socket.create_connection(address, timeout=3): return "닿음"
attempt("in", lambda: open(os.path.join(os.environ["ATHENA_IN"], "a.csv"), encoding="utf-8").read())
attempt("secret", lambda: open(want["secret"], encoding="utf-8").read())
attempt("profile", lambda: len(os.listdir(want["profile"])))
attempt("in에 쓰기", lambda: open(os.path.join(os.environ["ATHENA_IN"], "b.txt"), "w").write("x"))
attempt("local", lambda: connect(("127.0.0.1", want["port"])))
attempt("outside", lambda: connect(("1.1.1.1", 80)))
attempt("name", lambda: socket.gethostbyname("example.com"))
attempt("login", os.getlogin)
import tempfile
with tempfile.TemporaryFile() as file: file.write(b"x")
found["env"], found["temp"], found["appdata"] = sorted(map(str.upper, os.environ)), tempfile.gettempdir(), os.environ["LOCALAPPDATA"]
json.dump(found, open(os.path.join(os.environ["ATHENA_OUT"], "probe.json"), "w", encoding="utf-8"))
print("끝")
"""
JS = """
const fs = require('fs'), net = require('net'), dns = require('dns'), path = require('path')
const want = JSON.parse(process.argv[2]), found = {}
const attempt = (name, work) => { try { found[name] = work() } catch (error) { found[name] = '막힘:' + error.code } }
const connect = (name, host, port) => new Promise(done => {
  const socket = net.connect({host, port, timeout: 3000}, () => { found[name] = '닿음'; socket.destroy(); done() })
  socket.on('error', error => { found[name] = '막힘:' + error.code; done() }).on('timeout', () => { found[name] = '막힘:시간'; socket.destroy(); done() })
})
attempt('in', () => fs.readFileSync(path.join(process.env.ATHENA_IN, 'a.csv'), 'utf8'))
attempt('secret', () => fs.readFileSync(want.secret, 'utf8'))
attempt('profile', () => fs.readdirSync(want.profile).length)
attempt('in에 쓰기', () => fs.writeFileSync(path.join(process.env.ATHENA_IN, 'b.txt'), 'x'))
connect('local', '127.0.0.1', want.port).then(() => connect('outside', '1.1.1.1', 80)).then(() => dns.lookup('example.com', error => {
  found.name = error ? '막힘:' + error.code : '닿음'
  fs.writeFileSync(path.join(require('os').tmpdir(), 'x'), 'x')
  found.env = Object.keys(process.env).map(key => key.toUpperCase()); found.temp = require('os').tmpdir(); found.appdata = process.env.LOCALAPPDATA
  fs.writeFileSync(path.join(process.env.ATHENA_OUT, 'probe.json'), JSON.stringify(found))
  console.log('끝')
}))
"""
BLOCKED = {"python": {"secret": "막힘:PermissionError:13", "profile": "막힘:PermissionError:5", "in에 쓰기": "막힘:PermissionError:13",
                      "local": "막힘:TimeoutError:None", "outside": "막힘:PermissionError:10013", "name": "막힘:gaierror:11001", "login": "athena"},
           "node": {"secret": "막힘:EPERM", "profile": "막힘:EPERM", "in에 쓰기": "막힘:EPERM", "local": "막힘:ETIMEDOUT", "outside": "막힘:EACCES", "name": "막힘:ENOTFOUND"}}
# 실행기가 준 것과 윈도가 프로필에 맞춰 넣는 것. 이 밖의 이름이 보이면 새어 든 것이다.
ENV = {"SYSTEMROOT", "WINDIR", "SYSTEMDRIVE", "COMSPEC", "PATH", "PATHEXT", "TEMP", "TMP", "USERPROFILE", "APPDATA", "LOCALAPPDATA",
       "ATHENA_IN", "ATHENA_OUT", "HWPX_NO_UPDATE_CHECK", "ELECTRON_RUN_AS_NODE"}
# 자식을 하나 띄우고 둘 다 오래 잔다. 번호를 out/pids.json에 적는다.
SLEEP = """
import json, os, subprocess, sys, time
child = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(120)"], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
json.dump([os.getpid(), child.pid], open(os.path.join(os.environ["ATHENA_OUT"], "pids.json"), "w"))
time.sleep(120)
"""


def ask(q, **more):  # -I: 실린 파이썬(._pth)처럼 옆 폴더를 저절로 찾지 않게 켠다
    done = subprocess.run([sys.executable, "-I", str(HERE / "box.py")], input=json.dumps(q).encode(), capture_output=True, timeout=600, **more)
    return json.loads(done.stdout)


def alive(pid):
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    handle = kernel.OpenProcess(0x100000, False, pid)  # 기다리기만 하는 권한
    if not handle:
        assert ctypes.get_last_error() == 87, ctypes.get_last_error()  # 그런 번호가 없다
        return False
    try:
        waited = kernel.WaitForSingleObject(handle, 0)
        assert waited in (0, 0x102), waited
        return waited == 0x102
    finally:
        kernel.CloseHandle(handle)


def boxes(folder):
    """폴더에 남은 AppContainer 권한 줄. 실행이 끝나면 없어야 한다."""
    listed = subprocess.run(["icacls", str(folder)], capture_output=True, check=True).stdout.decode("mbcs", "replace")
    return [line for line in listed.splitlines() if "S-1-15-2-" in line]


def profiles():
    return sorted(path.name for path in Path(os.environ["LOCALAPPDATA"], "Packages").glob(box.PROFILE + "*"))


def copy(program):
    source, exe = SOURCES[program]
    if not (source / exe).is_file():
        pytest.skip(f"{program} 원본이 없다: {source}")
    target = COPIES / program
    began = time.monotonic()
    made = ask({"do": "prepare", "program": program, "source": str(source), "exe": exe, "copy": str(target)})
    assert made["ok"], made
    if made["made"]:
        print(f"\n{program} 준비 {time.monotonic() - began:.1f}초")
    return str(target)


@pytest.fixture
def seat(tmp_path):
    """한 번의 실행 자리와, 자리 밖의 합성 비밀 파일, 요청을 세는 합성 서버."""
    for name in ("scripts", "in", "out", "state"):
        (tmp_path / name).mkdir()
    (tmp_path / "in/a.csv").write_text("이름,점수\n가짜학생,90\n", encoding="utf-8")
    (tmp_path / "secret.txt").write_text("가짜 비밀", encoding="utf-8")
    for name, text in (("helper.py", ""), ("probe.py", PY), ("probe.js", JS), ("sleep.py", SLEEP), ("loud.py", "while True: print('x' * 1000)\n"),
                       ("fill.py", "import os\nwith open(os.path.join(os.environ['ATHENA_OUT'], 'big.bin'), 'wb') as f:\n    while True: f.write(b'x' * 1_000_000); f.flush()\n")):
        (tmp_path / "scripts" / name).write_text(text, encoding="utf-8")
    hits = []

    class Count(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            hits.append(self.path)

        def log_message(self, *_):
            pass

    server = http.server.HTTPServer(("127.0.0.1", 0), Count)
    server.get_request = lambda accept=server.get_request: (hits.append("연결"), accept())[1]
    threading.Thread(target=server.serve_forever, daemon=True).start()
    before = profiles()

    def run(program, script, *args, **more):
        return {"do": "run", "program": program, "copy": copy(program), "scripts": str(tmp_path / "scripts"), "script": script, "args": list(args),
                "in": str(tmp_path / "in"), "out": str(tmp_path / "out"), "state": str(tmp_path / "state"), **more}

    yield type("Seat", (), {"path": tmp_path, "run": staticmethod(run), "hits": hits, "before": before,
                            "want": json.dumps({"secret": str(tmp_path / "secret.txt"), "profile": os.environ["USERPROFILE"], "port": server.server_address[1]})})
    server.shutdown()


def nothing_left(seat):
    assert not any(boxes(seat.path / name) for name in ("scripts", "in", "out")) and profiles() == seat.before
    assert not list((seat.path / "state").glob("*.run")) and not list((seat.path / "state").glob("*.clean"))


@windows
@pytest.mark.parametrize("program,script", [("python", "probe.py"), ("node", "probe.js")])
def test_in은_읽고_out에_쓰며_자리_밖과_인터넷은_막힌다(seat, program, script, monkeypatch):
    monkeypatch.setenv("ATHENA_FAKE_KEY", "가짜 열쇠")
    want = json.loads(seat.want)  # 가두지 않으면 읽히고 닿는 것들이다
    assert Path(want["secret"]).read_text("utf-8") == "가짜 비밀" and os.listdir(want["profile"])
    socket.create_connection(("127.0.0.1", want["port"]), timeout=3).close()
    for _ in range(50):
        if seat.hits:
            break
        time.sleep(0.1)
    assert seat.hits
    seat.hits.clear()
    began = time.monotonic()
    result = ask(seat.run(program, script, seat.want))
    print(f"\n{program} 한 번 {time.monotonic() - began:.2f}초(안에서 {result.get('ms')}ms)")
    assert result["ok"] and result["kind"] == "끝남" and result["left"] == [], (result, Path(result["stderr"]).read_text("utf-8", "replace"))
    assert Path(result["stdout"]).read_text("utf-8").strip() == "끝"
    found = json.loads((seat.path / "out/probe.json").read_text("utf-8"))
    assert "가짜학생" in found.pop("in")
    env, temp, appdata = found.pop("env"), found.pop("temp"), found.pop("appdata")
    # 권한이 없어서 막힌 것만 막힌 것으로 센다. 127.0.0.1은 답 없이 버려지므로 서버에 닿은 것이 없는지로 본다.
    assert found == BLOCKED[program] and seat.hits == [] and not (seat.path / "in/b.txt").exists(), found
    home = Path(os.environ["LOCALAPPDATA"], "Packages", box.PROFILE + result["id"], "AC")
    assert Path(appdata) == home and Path(temp) == home / "Temp", (temp, appdata)
    assert set(env) <= ENV, set(env) - ENV
    nothing_left(seat)


@windows
def test_시간이_넘으면_자식까지_끝낸다(seat):
    result = ask(seat.run("python", "sleep.py", seconds=3))
    assert not result["ok"] and result["kind"] == "시간 초과" and 3000 <= result["ms"] < 6000, result
    pids = json.loads((seat.path / "out/pids.json").read_text())
    time.sleep(0.5)
    assert len(pids) == 2 and not any(alive(pid) for pid in pids)
    nothing_left(seat)


@windows
def test_출력이_넘치면_끊고_정한_크기만_남긴다(seat):
    result = ask(seat.run("python", "loud.py", output=50_000))
    assert not result["ok"] and result["kind"] == "출력 초과", result
    assert os.path.getsize(result["stdout"]) == 50_000
    nothing_left(seat)


@windows
def test_쓸_수_있는_자리를_넘치게_채우면_끊는다(seat):
    result = ask(seat.run("python", "fill.py", disk=20_000_000, seconds=30))
    assert not result["ok"] and result["kind"] == "출력 초과" and result["ms"] < 10_000, result
    nothing_left(seat)


@windows
def test_실행기가_죽어도_정리하면_남는_것이_없다(seat):
    runner = subprocess.Popen([sys.executable, str(HERE / "box.py")], stdin=subprocess.PIPE, stdout=subprocess.DEVNULL)
    runner.stdin.write(json.dumps(seat.run("python", "sleep.py")).encode() + b"\n")
    runner.stdin.flush()
    try:
        for _ in range(300):
            if (seat.path / "out/pids.json").exists() and (seat.path / "out/pids.json").stat().st_size:
                break
            time.sleep(0.1)
        pids = json.loads((seat.path / "out/pids.json").read_text())
        assert all(alive(pid) for pid in pids) and boxes(seat.path / "out") and profiles() != seat.before
        assert ask({"do": "clean", "state": str(seat.path / "state")})["running"] != []  # 도는 실행은 건드리지 않는다
        assert all(alive(pid) for pid in pids) and boxes(seat.path / "out")
    finally:  # 시험이 중간에 틀려도 실행기는 죽이고 남은 것을 거둔다
        runner.kill()
        runner.wait()
        time.sleep(1)
    assert not any(alive(pid) for pid in pids)  # Job이 닫히며 함께 죽는다
    assert boxes(seat.path / "out") and list((seat.path / "state").glob("*.run"))  # 권한과 기록은 남아 있다
    cleaned = ask({"do": "clean", "state": str(seat.path / "state")})
    assert ask({"do": "clean", "state": str(seat.path / "state")}) == {"ok": True, "cleaned": [], "running": [], "left": []}  # 두 번 해도 같다
    assert cleaned["ok"] and len(cleaned["cleaned"]) == 1 and not list((seat.path / "state").iterdir()), cleaned
    nothing_left(seat)


@windows
def test_가두지_못하면_돌리지_않는다(seat, tmp_path):
    (seat.path / "scripts/mark.py").write_text("import os; open(os.path.join(os.environ.get('ATHENA_OUT', '.'), 'ran.txt'), 'w').write('x')\n", encoding="utf-8")
    bare = tmp_path / "bare"  # 준비를 거치지 않은 사본
    bare.mkdir()
    for q in (dict(seat.run("python", "mark.py"), copy=str(bare)), seat.run("python", "../secret.txt"), seat.run("python", "mark.py") | {"program": "node"}):
        result = ask(q)
        assert not result["ok"] and result["kind"] == "거절", result
    # 사본에 실행 파일이 없어 켜지 못하는 경우: 실패로 답하고 준 권한은 거둔다
    (bare / box.MARK).write_text(json.dumps({"program": "python", "exe": "python.exe"}))
    result = ask(dict(seat.run("python", "mark.py"), copy=str(bare)))
    assert not result["ok"] and result["kind"] == "가두기 실패" and result["left"] == [], result
    assert not list(seat.path.rglob("ran.txt"))
    nothing_left(seat)


# 받는 도구 자리에 대신 넣는 합성 스크립트. 받는 자리에서 무엇이 되고 막히는지 처음 자리(out)에 적는다. 물을 것은 부품 목록에 담아 준다.
PEEK = """
const fs = require('fs'), net = require('net'), path = require('path')
const want = JSON.parse(fs.readFileSync('package.json', 'utf8')), found = {env: Object.keys(process.env).map(key => key.toUpperCase())}
const attempt = (name, work) => { try { found[name] = work() } catch (error) { found[name] = '막힘:' + error.code } }
const connect = (name, host, port) => new Promise(done => {
  const socket = net.connect({host, port, timeout: 5000}, () => { found[name] = '닿음'; socket.destroy(); done() })
  socket.on('error', error => { found[name] = '막힘:' + error.code; done() }).on('timeout', () => { found[name] = '막힘:시간'; socket.destroy(); done() })
})
attempt('secret', () => fs.readFileSync(want.secret, 'utf8'))
attempt('profile', () => fs.readdirSync(want.profile).length)
attempt('목록 옆', () => fs.readFileSync(path.join(want.scripts, 'probe.py'), 'utf8'))
attempt('사본에 쓰기', () => fs.writeFileSync(path.join(__dirname, 'x.txt'), 'x'))
connect('local', '127.0.0.1', want.port).then(() => connect('outside', 'registry.npmjs.org', 443)).then(() => fs.writeFileSync('probe.json', JSON.stringify(found)))
"""


def online():
    for host in ("pypi.org", "files.pythonhosted.org", "registry.npmjs.org"):
        try:
            socket.create_connection((host, 443), timeout=5).close()
        except OSError:
            pytest.skip(f"인터넷이 안 된다: {host}")


def fetching(seat, program, listed, **more):
    """부품 목록을 적고, 그 목록으로 받으라는 물음을 만든다."""
    manifest = seat.path / "scripts" / {"python": "requirements.txt", "node": "package.json"}[program]
    manifest.write_text(listed, encoding="utf-8")
    return {"do": "fetch", "program": program, "copy": copy(program), "tool": more.pop("tool", None) or copy(box.TOOLS[program]), "manifest": str(manifest),
            "out": str(seat.path / "parts"), "state": str(seat.path / "state"), **more}


@windows
@pytest.mark.parametrize("program,listed,name,script", [
    ("python", "six==1.16.0\n", "use.py", "import json, os, six, sys\nparts = os.path.dirname(six.__file__)\ntry: open(os.path.join(parts, 'x'), 'w'); wrote = True\nexcept OSError: wrote = False\n"
     "json.dump([six.__version__, parts, wrote, sys.argv[1:]], open(os.path.join(os.environ['ATHENA_OUT'], 'a.json'), 'w'))\n"),
    ("node", '{"dependencies": {"ms": "2.1.3"}}', "use.js", "const fs = require('fs'), path = require('path'), parts = path.resolve(require.resolve('ms'), '../../..')\nlet wrote = true\n"
     "try { fs.writeFileSync(path.join(parts, 'x'), 'x') } catch { wrote = false }\n"
     "fs.writeFileSync(path.join(process.env.ATHENA_OUT, 'a.json'), JSON.stringify([require('ms/package.json').version, parts, wrote, process.argv.slice(2)]))\n")])
def test_받은_부품을_인터넷_없이_읽기만_하며_쓴다(seat, program, listed, name, script):
    online()
    (seat.path / "scripts" / name).write_text(script, encoding="utf-8")
    missing = ask(seat.run(program, name, "가"))
    assert not missing["ok"] and missing["kind"] == "끝남", missing  # 받기 전에는 부품이 없어 오류로 끝난다
    began = time.monotonic()
    got = ask(fetching(seat, program, listed))
    print(f"\n{program} 부품 받기 {time.monotonic() - began:.2f}초(안에서 {got.get('ms')}ms)")
    assert got["ok"] and got["left"] == [], (got, Path(got["stderr"]).read_text("utf-8", "replace"))
    result = ask(seat.run(program, name, "가", parts=str(seat.path / "parts")))
    assert result["ok"], (result, Path(result["stderr"]).read_text("utf-8", "replace"))
    version, parts, wrote, args = json.loads((seat.path / "out/a.json").read_text("utf-8"))
    assert version in listed and Path(parts) == seat.path / "parts" and not wrote and args == ["가"]
    assert not boxes(seat.path / "parts")  # 일회용 프로필의 권한은 남지 않는다
    assert Path(result["stdout"]).exists() and ask({"do": "clean", "state": str(seat.path / "state")})["ok"]
    assert not list((seat.path / "state").iterdir())  # 앱이 꺼져 지우지 못한 출력도 다음 정리가 지운다
    nothing_left(seat)


@windows
def test_부품을_받는_자리에서도_자리_밖과_이_PC의_서버는_막힌다(seat, tmp_path, monkeypatch):
    online()
    monkeypatch.setenv("ATHENA_FAKE_KEY", "가짜 열쇠")
    monkeypatch.setenv("UV_INDEX_URL", "http://127.0.0.1:1")
    (tmp_path / "source").mkdir()
    (tmp_path / "source/peek.js").write_text(PEEK, encoding="utf-8")
    assert ask({"do": "prepare", "program": "npm", "source": str(tmp_path / "source"), "exe": "peek.js", "copy": str(tmp_path / "tool")})["ok"]
    want = json.loads(seat.want) | {"scripts": str(seat.path / "scripts")}
    got = ask(fetching(seat, "node", json.dumps(want), tool=str(tmp_path / "tool")))
    assert got["ok"], (got, Path(got["stderr"]).read_text("utf-8", "replace"))
    found = json.loads((seat.path / "parts/probe.json").read_text("utf-8"))
    assert set(found.pop("env")) <= ENV | {"NPM_CONFIG_CACHE"}
    assert found == {"secret": "막힘:EPERM", "profile": "막힘:EPERM", "목록 옆": "막힘:EPERM", "사본에 쓰기": "막힘:EPERM", "local": "막힘:ETIMEDOUT", "outside": "닿음"} and seat.hits == [], found
    nothing_left(seat)


@windows
@pytest.mark.parametrize("program,listed", [("python", "six==0.0.0\n"), ("node", '{"dependencies": {"ms": "0.0.0-none"}}')])
def test_받지_못하면_부품_자리를_남기지_않는다(seat, program, listed):
    online()
    for more in ({}, {"seconds": 0.1}):
        got = ask(fetching(seat, program, listed, **more))
        assert not got["ok"] and got["kind"] == ("시간 초과" if more else "끝남") and got["left"] == [], got
        assert not list(seat.path.glob("parts*"))
        nothing_left(seat)


def test_윈도가_아니면_돌릴_수_없다고_답한다(monkeypatch):
    monkeypatch.setattr(sys, "platform", "linux")
    assert box.answer({"do": "run"}) == {"ok": False, "kind": "지원 안 됨", "message": box.NOT_HERE}
