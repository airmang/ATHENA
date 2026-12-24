"""스크립트를 격리 자리(윈도 AppContainer)에 가둬 한 번 돌리는 실행기. 엔진과 따로 도는 짧은 프로세스다.

표준 입력으로 JSON 한 줄을 받고 표준 출력으로 JSON 한 줄을 답한다.
  준비  {"do": "prepare", "program": "python" 또는 "node", "source": 원본 폴더, "exe": "python.exe", "copy": 사본 폴더}
  실행  {"do": "run", "program": ..., "copy": 사본 폴더, "scripts": 스크립트 폴더, "script": "a.py", "args": [],
         "in": 읽을 폴더, "out": 쓸 폴더, "state": 기록 폴더, "seconds": 60, "parts": 받아 둔 부품 폴더(있을 때만)}
  부품  {"do": "fetch", "program": ..., "copy": 사본 폴더, "tool": 받는 도구(uv, npm)의 사본 폴더,
         "manifest": requirements.txt 또는 package.json, "out": 아직 없는 부품 폴더, "state": 기록 폴더, "seconds": 300}
  정리  {"do": "clean", "state": 기록 폴더}

실행은 일회용 프로필(capability 없음)을 만들어 scripts, in에는 읽기만, out에는 쓰기까지 주고, 끝나면 거둔다.
부품 받기는 프로필에 인터넷(internetClient) 하나를 더 주고, 부품 목록의 사본만 넣고, out에만 쓰게 한다. 남의 설치 코드는 돌리지 않는다.
가두기의 어느 단계든 실패하면 실패로 답한다. 가두지 않고 돌리는 길은 이 코드에 없다.
실행마다 state에 기록(<번호>.run)을 남겨, 실행기가 죽으면 다음 정리가 남은 권한과 프로필을 거둔다.
표준 출력과 오류는 state의 <번호>.out, <번호>.err에 받는다. 읽고 지우는 것은 부른 쪽 몫이다.
"""
import glob
import json
import os
import secrets
import shutil
import subprocess
import sys

NOT_HERE = "이 PC에서는 스크립트를 돌릴 수 없습니다"
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # 실린 파이썬은 ._pth 때문에 옆의 cage.py도 찾지 못한다
MARK = "box.json"  # 준비를 마친 사본에만 있다
PROFILE = "athena.box."
EVERY_BOX = "S-1-15-2-1"  # 모든 AppContainer. Program Files처럼 사본을 읽고 실행만 하게 한다
# 실린 파이썬은 ._pth 때문에 스크립트 옆 모듈을 찾지 못한다. 스크립트 폴더와 받아 둔 부품(첫 인수, 없으면 빈 글)을 찾는 자리 맨 앞에 넣고 돌린다.
# 계정 이름(교사의 이름일 때가 많다)을 묻는 os.getlogin에는 다른 이름으로 답한다.
BOOT = "import os,runpy,sys;os.getlogin=lambda:'athena';parts=sys.argv[1];del sys.argv[:2];sys.path[:0]=[os.path.dirname(sys.argv[0])]+[parts]*bool(parts);runpy.run_path(sys.argv[0],run_name='__main__')"
FLAGS = {"python": ["-s", "-B", "-X", "utf8", "-c", BOOT], "node": ["--preserve-symlinks", "--preserve-symlinks-main"]}
TOOLS = {"python": "uv", "node": "npm"}  # 부품을 받는 도구


class Fail(Exception):
    pass


def prepare(q, cage):
    """원본은 그대로 두고 사본을 만들어 한 번만 권한을 준다. 이미 준비한 사본이면 그대로 둔다."""
    source, copy = os.path.abspath(q["source"]), os.path.abspath(q["copy"])
    if q["program"] not in (*FLAGS, *TOOLS.values()) or not os.path.isfile(os.path.join(source, q["exe"])):
        raise Fail("돌릴 프로그램이 원본 폴더에 없습니다")
    if os.path.isfile(os.path.join(copy, MARK)):
        return {"ok": True, "made": False}
    if os.path.exists(copy):
        raise Fail("사본 자리에 다른 것이 있습니다")
    part = copy + ".part"  # 만들다 끊긴 것은 버리고 다시 만든다
    shutil.rmtree(part, ignore_errors=True)
    copied = subprocess.run([os.path.join(cage.SYSTEM, "robocopy.exe"), source, part, "/E", "/MT:16", "/R:1", "/W:1", "/NFL", "/NDL", "/NJH", "/NJS", "/NP"],
                            capture_output=True, creationflags=cage.NO_WINDOW)
    if copied.returncode >= 8:
        raise Fail(f"사본을 만들지 못했습니다({copied.returncode})")
    with open(os.path.join(part, MARK), "w", encoding="utf-8") as mark:
        json.dump({"program": q["program"], "exe": q["exe"]}, mark)
    cage.acl(part, EVERY_BOX, "RX")
    os.rename(part, copy)
    return {"ok": True, "made": True}


def release(cage, name, folders):
    """준 권한과 프로필을 거둔다. 거두지 못한 것을 돌려준다."""
    left, who = [], cage.sid(name)
    for folder in folders:
        try:
            if os.path.isdir(folder):
                cage.acl(folder, who, None)
        except OSError:
            left.append(folder)
    try:
        cage.delete(name)
    except OSError:
        left.append(name)
    return left


def ready(copy, program):
    """준비를 마친 사본에서 켤 파일."""
    try:
        with open(os.path.join(copy, MARK), encoding="utf-8") as mark:
            made = json.load(mark)
    except (OSError, ValueError):
        raise Fail("실행 사본이 준비되지 않았습니다")
    if made["program"] != program:
        raise Fail("실행 사본이 다른 프로그램의 것입니다")
    return os.path.normpath(os.path.join(copy, made["exe"]))


def boxed(q, cage, folders, out, command, internet=False, seconds=60, disk=200_000_000):
    """일회용 프로필에 folders({자리: 권한})만 주고 out에서 한 번 켠다. command(임시 폴더)는 켤 것과 더 줄 환경 변수를 돌려준다."""
    state = os.path.abspath(q["state"])
    os.makedirs(state, exist_ok=True)
    number = secrets.token_hex(8)
    name, base = PROFILE + number, os.path.join(state, number)
    with open(base + ".run", "x", encoding="utf-8") as record:  # 열어 둔 동안은 정리가 이 기록을 건드리지 못한다
        json.dump({"folders": list(folders)}, record)
        record.flush()
        try:
            home = cage.create(name)
            who, temp, root = cage.sid(name), os.path.join(home, "Temp"), os.environ["SystemRoot"]
            os.makedirs(temp, exist_ok=True)
            for folder, right in folders.items():
                cage.acl(folder, who, right)
            argv, more = command(temp)
            # 앱이나 헤르메스의 설정, 인증 값은 하나도 넘기지 않는다. 사용자 폴더 자리는 프로필의 일회용 자리로 돌린다.
            # LOCALAPPDATA는 윈도가 켜면서 프로필 자리로 바꿔 준다(여기서 바꿔 주면 두 번 바뀐다).
            env = {"SystemRoot": root, "windir": root, "SystemDrive": os.path.splitdrive(root)[0], "ComSpec": os.path.join(cage.SYSTEM, "cmd.exe"),
                   "PATH": cage.SYSTEM + ";" + root, "PATHEXT": ".COM;.EXE;.BAT;.CMD", "TEMP": temp, "TMP": temp,
                   "USERPROFILE": home, "APPDATA": home, "LOCALAPPDATA": os.environ["LOCALAPPDATA"], **more}
            if q["program"] == "node":
                env["ELECTRON_RUN_AS_NODE"] = "1"
            cap = int(q.get("output", 1_000_000))
            with open(base + ".out", "wb") as output, open(base + ".err", "wb") as error:
                result = cage.run(name, argv, env, out, output, error, float(q.get("seconds", seconds)), int(q.get("memory", 2 << 30)), int(q.get("processes", 16)), cap, int(q.get("disk", disk)), internet)
            for end in (".out", ".err"):
                os.truncate(base + end, min(cap, os.path.getsize(base + end)))
            result = {"ok": result["kind"] == "끝남" and result["exit"] == 0, **result}
        except Exception as error:
            result = {"ok": False, "kind": "가두기 실패", "message": f"{type(error).__name__}: {error}"}
        left = release(cage, name, folders)
    if not left:
        os.remove(base + ".run")
    else:  # 거두지 못한 것이 있으면 성공이 아니다. 기록이 남아 다음 정리가 다시 거둔다
        result["ok"] = False
    return {**result, "id": number, "stdout": base + ".out", "stderr": base + ".err", "left": left}


def run(q, cage):
    copy, scripts, source, out = (os.path.abspath(q[key]) for key in ("copy", "scripts", "in", "out"))
    exe, parts = ready(copy, q["program"]), os.path.abspath(q["parts"]) if q.get("parts") else ""
    script = os.path.realpath(os.path.join(scripts, q["script"]))
    if not script.startswith(os.path.realpath(scripts) + os.sep) or not os.path.isfile(script):
        raise Fail("스크립트가 스크립트 폴더 안에 없습니다")
    if not all(os.path.isdir(folder) for folder in (source, out, parts or out)):
        raise Fail("in 폴더나 out 폴더, 부품 폴더가 없습니다")

    def command(temp):
        env = {"ATHENA_IN": source, "ATHENA_OUT": out, "HWPX_NO_UPDATE_CHECK": "1"}
        if parts and q["program"] == "node":
            env["NODE_PATH"] = os.path.join(parts, "node_modules")
        return [exe, *FLAGS[q["program"]], *([parts] if q["program"] == "python" else []), script, *map(str, q.get("args", []))], env

    return boxed(q, cage, {scripts: "RX", source: "RX", out: "M", **({parts: "RX"} if parts else {})}, out, command)


def fetch(q, cage):
    """부품 목록의 부품을 인터넷에서 받아 out에 둔다. 다 받았을 때만 out이 생긴다."""
    program, manifest, out = q["program"], os.path.abspath(q["manifest"]), os.path.abspath(q["out"])
    exe, tool = ready(os.path.abspath(q["copy"]), program), ready(os.path.abspath(q["tool"]), TOOLS[program])
    if not os.path.isfile(manifest) or os.path.exists(out):
        raise Fail("부품 목록이 없거나 부품 자리에 다른 것이 있습니다")
    part = out + ".part"  # 받다 끊긴 것은 버리고 다시 받는다
    shutil.rmtree(part, ignore_errors=True)
    os.makedirs(part)

    def command(temp):
        if program == "python":
            shutil.copyfile(manifest, os.path.join(temp, "requirements.txt"))
            return [tool, "pip", "install", "--target", part, "--python", exe, "--only-binary", ":all:", "--link-mode", "copy", "-r", os.path.join(temp, "requirements.txt")], \
                {"UV_CACHE_DIR": os.path.join(temp, "uv"), "UV_NO_CONFIG": "1"}
        for name in ("package.json", "package-lock.json"):
            if os.path.isfile(os.path.join(os.path.dirname(manifest), name)):
                shutil.copyfile(os.path.join(os.path.dirname(manifest), name), os.path.join(part, name))
        return [exe, *FLAGS["node"], tool, "install", "--ignore-scripts", "--no-audit", "--no-fund"], {"npm_config_cache": os.path.join(temp, "npm")}

    result = boxed(q, cage, {part: "M"}, part, command, internet=True, seconds=300, disk=2_000_000_000)
    try:
        if result["ok"]:
            os.rename(part, out)
    except OSError as error:
        result = {**result, "ok": False, "kind": "실패", "message": str(error)}
    if not result["ok"]:
        shutil.rmtree(part, ignore_errors=True)
    return result


def clean(q, cage):
    """끝을 못 본 실행의 권한, 프로필, 기록, 출력을 거둔다. 지금 도는 실행은 건드리지 않는다."""
    cleaned, running, left, state = [], [], [], glob.escape(os.path.abspath(q["state"]))
    for path in glob.glob(os.path.join(state, "*.run")) + glob.glob(os.path.join(state, "*.clean")):
        base, number = os.path.splitext(path)[0], os.path.splitext(os.path.basename(path))[0]
        if path.endswith(".run"):
            try:
                os.replace(path, base + ".clean")  # 도는 실행기가 열어 둔 기록은 이름이 바뀌지 않는다
            except OSError:
                running.append(number)
                continue
        try:
            with open(base + ".clean", encoding="utf-8") as record:
                folders = json.load(record)["folders"]
        except ValueError:  # 기록을 다 쓰기 전에 죽었다. 권한을 주기 전이다
            folders = []
        try:
            remain = release(cage, PROFILE + number, folders)
            for end in () if remain else (".out", ".err", ".clean"):
                if os.path.exists(base + end):
                    os.remove(base + end)
        except OSError:
            remain = [base]
        if remain:  # 기록(.clean)이 남아 다음 정리가 다시 한다
            left += remain
        else:
            cleaned.append({"id": number, "folders": folders})
    for path in glob.glob(os.path.join(state, "*.out")) + glob.glob(os.path.join(state, "*.err")):  # 앱이 꺼져 아무도 지우지 못한 출력
        if not any(os.path.exists(os.path.splitext(path)[0] + end) for end in (".run", ".clean")):
            os.remove(path)
    return {"ok": not left, "cleaned": cleaned, "running": running, "left": left}


def answer(q):
    if sys.platform != "win32":
        return {"ok": False, "kind": "지원 안 됨", "message": NOT_HERE}
    import cage
    try:
        return {"prepare": prepare, "fetch": fetch, "run": run, "clean": clean}[q["do"]](q, cage)
    except Fail as fail:
        return {"ok": False, "kind": "거절", "message": str(fail)}


if __name__ == "__main__":
    try:
        reply = answer(json.loads(sys.stdin.buffer.readline().decode("utf-8")))
    except Exception as error:
        reply = {"ok": False, "kind": "실패", "message": f"{type(error).__name__}: {error}"}
    sys.stdout.buffer.write(json.dumps(reply, ensure_ascii=False).encode("utf-8") + b"\n")
