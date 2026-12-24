"""윈도 AppContainer와 Job Object로 프로그램 하나를 가둬 켠다. box.py만 부른다. 관리자 권한을 쓰지 않는다."""
import ctypes
import ctypes.wintypes as wt
import msvcrt
import os
import subprocess
import time

userenv = ctypes.WinDLL("userenv", use_last_error=True)
k32 = ctypes.WinDLL("kernel32", use_last_error=True)
adv = ctypes.WinDLL("advapi32", use_last_error=True)
ole = ctypes.WinDLL("ole32")
PSID = ctypes.c_void_p
SYSTEM = os.path.join(os.environ["SystemRoot"], "System32")
NO_WINDOW = 0x08000000
INTERNET = "S-1-15-3-1"  # internetClient. 바깥으로 나가는 연결만 연다. 줄 수 있는 capability는 이것 하나다


class SID_AND_ATTRIBUTES(ctypes.Structure):
    _fields_ = [("Sid", PSID), ("Attributes", wt.DWORD)]


class SECURITY_CAPABILITIES(ctypes.Structure):
    _fields_ = [("AppContainerSid", PSID), ("Capabilities", ctypes.POINTER(SID_AND_ATTRIBUTES)),
                ("CapabilityCount", wt.DWORD), ("Reserved", wt.DWORD)]


class STARTUPINFOW(ctypes.Structure):
    _fields_ = [("cb", wt.DWORD), ("lpReserved", wt.LPWSTR), ("lpDesktop", wt.LPWSTR), ("lpTitle", wt.LPWSTR),
                ("dwX", wt.DWORD), ("dwY", wt.DWORD), ("dwXSize", wt.DWORD), ("dwYSize", wt.DWORD),
                ("dwXCountChars", wt.DWORD), ("dwYCountChars", wt.DWORD), ("dwFillAttribute", wt.DWORD),
                ("dwFlags", wt.DWORD), ("wShowWindow", wt.WORD), ("cbReserved2", wt.WORD),
                ("lpReserved2", ctypes.c_void_p), ("hStdInput", wt.HANDLE), ("hStdOutput", wt.HANDLE),
                ("hStdError", wt.HANDLE)]


class STARTUPINFOEXW(ctypes.Structure):
    _fields_ = [("StartupInfo", STARTUPINFOW), ("lpAttributeList", ctypes.c_void_p)]


class PROCESS_INFORMATION(ctypes.Structure):
    _fields_ = [("hProcess", wt.HANDLE), ("hThread", wt.HANDLE), ("dwProcessId", wt.DWORD), ("dwThreadId", wt.DWORD)]


class BASIC_LIMIT(ctypes.Structure):
    _fields_ = [("PerProcessUserTimeLimit", ctypes.c_int64), ("PerJobUserTimeLimit", ctypes.c_int64),
                ("LimitFlags", wt.DWORD), ("MinimumWorkingSetSize", ctypes.c_size_t),
                ("MaximumWorkingSetSize", ctypes.c_size_t), ("ActiveProcessLimit", wt.DWORD),
                ("Affinity", ctypes.c_size_t), ("PriorityClass", wt.DWORD), ("SchedulingClass", wt.DWORD)]


class EXTENDED_LIMIT(ctypes.Structure):
    _fields_ = [("Basic", BASIC_LIMIT), ("IoInfo", ctypes.c_uint64 * 6), ("ProcessMemoryLimit", ctypes.c_size_t),
                ("JobMemoryLimit", ctypes.c_size_t), ("PeakProcessMemoryUsed", ctypes.c_size_t),
                ("PeakJobMemoryUsed", ctypes.c_size_t)]


class ACCOUNTING(ctypes.Structure):
    _fields_ = [("Times", ctypes.c_int64 * 4), ("TotalPageFaultCount", wt.DWORD), ("TotalProcesses", wt.DWORD),
                ("ActiveProcesses", wt.DWORD), ("TotalTerminatedProcesses", wt.DWORD)]


def _sign(function, restype, *argtypes):
    function.restype, function.argtypes = restype, argtypes


_sign(userenv.CreateAppContainerProfile, ctypes.c_long, wt.LPCWSTR, wt.LPCWSTR, wt.LPCWSTR, ctypes.c_void_p, wt.DWORD, ctypes.POINTER(PSID))
_sign(userenv.DeriveAppContainerSidFromAppContainerName, ctypes.c_long, wt.LPCWSTR, ctypes.POINTER(PSID))
_sign(userenv.DeleteAppContainerProfile, ctypes.c_long, wt.LPCWSTR)
_sign(userenv.GetAppContainerFolderPath, ctypes.c_long, wt.LPCWSTR, ctypes.POINTER(ctypes.c_void_p))
_sign(adv.ConvertSidToStringSidW, wt.BOOL, PSID, ctypes.POINTER(ctypes.c_void_p))
_sign(adv.ConvertStringSidToSidW, wt.BOOL, wt.LPCWSTR, ctypes.POINTER(PSID))
_sign(adv.FreeSid, ctypes.c_void_p, PSID)
_sign(ole.CoTaskMemFree, None, ctypes.c_void_p)
_sign(k32.LocalFree, ctypes.c_void_p, ctypes.c_void_p)
_sign(k32.InitializeProcThreadAttributeList, wt.BOOL, ctypes.c_void_p, wt.DWORD, wt.DWORD, ctypes.POINTER(ctypes.c_size_t))
_sign(k32.UpdateProcThreadAttribute, wt.BOOL, ctypes.c_void_p, wt.DWORD, ctypes.c_size_t, ctypes.c_void_p, ctypes.c_size_t, ctypes.c_void_p, ctypes.c_void_p)
_sign(k32.DeleteProcThreadAttributeList, None, ctypes.c_void_p)
_sign(k32.CreateProcessW, wt.BOOL, wt.LPCWSTR, wt.LPWSTR, ctypes.c_void_p, ctypes.c_void_p, wt.BOOL, wt.DWORD, ctypes.c_void_p, wt.LPCWSTR, ctypes.c_void_p, ctypes.POINTER(PROCESS_INFORMATION))
_sign(k32.CreateJobObjectW, wt.HANDLE, ctypes.c_void_p, wt.LPCWSTR)
_sign(k32.SetInformationJobObject, wt.BOOL, wt.HANDLE, ctypes.c_int, ctypes.c_void_p, wt.DWORD)
_sign(k32.QueryInformationJobObject, wt.BOOL, wt.HANDLE, ctypes.c_int, ctypes.c_void_p, wt.DWORD, ctypes.c_void_p)
_sign(k32.TerminateJobObject, wt.BOOL, wt.HANDLE, wt.UINT)
_sign(k32.WaitForSingleObject, wt.DWORD, wt.HANDLE, wt.DWORD)
_sign(k32.GetExitCodeProcess, wt.BOOL, wt.HANDLE, ctypes.POINTER(wt.DWORD))
_sign(k32.CloseHandle, wt.BOOL, wt.HANDLE)


def _must(ok, what):
    if not ok:
        raise OSError(f"{what}: {ctypes.FormatError(ctypes.get_last_error())}")


def _hresult(code, what):
    if code:
        raise OSError(f"{what}: 0x{code & 0xFFFFFFFF:08X}")


def _text(pointer, free):
    try:
        return ctypes.wstring_at(pointer)
    finally:
        free(pointer)


def _sid(name):
    sid = PSID()
    _hresult(userenv.DeriveAppContainerSidFromAppContainerName(name, ctypes.byref(sid)), "SID 구하기")
    return sid


def sid(name):
    """프로필 이름에서 정해지는 SID 글. 프로필이 없어도 구해진다."""
    raw, text = _sid(name), ctypes.c_void_p()
    try:
        _must(adv.ConvertSidToStringSidW(raw, ctypes.byref(text)), "SID 글")
        return _text(text, k32.LocalFree)
    finally:
        adv.FreeSid(raw)


def create(name):
    """capability가 하나도 없는 AppContainer 프로필을 만들고, 그 프로필만 쓰는 자리(임시 폴더로 줄 곳)를 돌려준다."""
    raw, path = PSID(), ctypes.c_void_p()
    _hresult(userenv.CreateAppContainerProfile(name, name, name, None, 0, ctypes.byref(raw)), "프로필 만들기")
    adv.FreeSid(raw)
    _hresult(userenv.GetAppContainerFolderPath(sid(name), ctypes.byref(path)), "프로필 자리")
    return _text(path, ole.CoTaskMemFree)


def delete(name):
    """프로필과 그 자리를 지운다. 없는 프로필이어도 실패가 아니다."""
    _hresult(userenv.DeleteAppContainerProfile(name), "프로필 지우기")


def acl(folder, who, right):
    """폴더와 그 아래에 who(SID 글)의 권한을 준다. right는 RX(읽기·실행), M(쓰기까지), None(거두기)."""
    change = ["/grant", f"*{who}:(OI)(CI){right}"] if right else ["/remove", f"*{who}"]
    done = subprocess.run([os.path.join(SYSTEM, "icacls.exe"), folder, *change, "/Q"], capture_output=True, creationflags=NO_WINDOW)
    if done.returncode:
        raise OSError(f"권한 바꾸기 실패({done.returncode}): {folder}")


def _end(job):
    """Job의 프로세스를 모두 끝내고, 하나도 남지 않은 것을 본 뒤에 돌아온다."""
    _must(k32.TerminateJobObject(job, 1), "Job 끝내기")
    count, until = ACCOUNTING(), time.monotonic() + 10
    while True:
        _must(k32.QueryInformationJobObject(job, 1, ctypes.byref(count), ctypes.sizeof(count), None), "Job 살피기")
        if not count.ActiveProcesses:
            return
        if time.monotonic() > until:
            raise OSError("가둔 프로그램이 끝나지 않았습니다")
        time.sleep(0.02)


def _size(folder):
    total = 0
    for root, _, files in os.walk(folder):
        for file in files:
            try:
                total += os.lstat(os.path.join(root, file)).st_size
            except OSError:
                pass
    return total


def run(name, argv, env, cwd, out, err, seconds, memory, processes, cap, disk, internet=False):
    """프로필 name 안에서 argv를 켜고 끝나기를 기다린다. out과 err는 쓰려고 연 파일이다.

    Job Object로 묶어 켜므로 자식까지 함께 세고 함께 죽는다. 이 실행기가 죽어도 Job이 닫히며 모두 죽는다.
    internet이 참일 때만 internetClient를 준다. 넘겨주는 핸들은 빈 입력과 out, err 셋뿐이다. 가두지 못하면 켜지 않고 OSError를 낸다."""
    raw, job, attributes, client = _sid(name), None, None, PSID()
    try:
        job = k32.CreateJobObjectW(None, None)
        _must(job, "Job 만들기")
        limit = EXTENDED_LIMIT()
        limit.Basic.LimitFlags = 0x8 | 0x200 | 0x400 | 0x2000  # 프로세스 수, Job 메모리, 오류 창 없이 죽기, Job이 닫히면 모두 죽기
        limit.Basic.ActiveProcessLimit, limit.JobMemoryLimit = processes, memory
        _must(k32.SetInformationJobObject(job, 9, ctypes.byref(limit), ctypes.sizeof(limit)), "Job 제한")
        screen = wt.DWORD(0xFF)  # 클립보드, 다른 창, 화면 설정, 로그오프를 모두 막는다
        _must(k32.SetInformationJobObject(job, 4, ctypes.byref(screen), ctypes.sizeof(screen)), "Job 화면 제한")

        with open(os.devnull, "rb") as nothing:
            handles = (wt.HANDLE * 3)(*(msvcrt.get_osfhandle(file.fileno()) for file in (nothing, out, err)))
            for handle in handles:
                os.set_handle_inheritable(handle, True)
            box, jobs, size = SECURITY_CAPABILITIES(AppContainerSid=raw), (wt.HANDLE * 1)(job), ctypes.c_size_t()
            if internet:
                _must(adv.ConvertStringSidToSidW(INTERNET, ctypes.byref(client)), "인터넷 SID")
                box.Capabilities, box.CapabilityCount = ctypes.pointer(SID_AND_ATTRIBUTES(client, 4)), 1  # 4: 켜 둠
            k32.InitializeProcThreadAttributeList(None, 3, 0, ctypes.byref(size))
            buffer = ctypes.create_string_buffer(size.value)
            _must(k32.InitializeProcThreadAttributeList(buffer, 3, 0, ctypes.byref(size)), "속성 목록")
            attributes = buffer
            for key, value in ((0x00020009, box), (0x00020002, handles), (0x0002000D, jobs)):  # AppContainer, 넘길 핸들, Job
                _must(k32.UpdateProcThreadAttribute(attributes, 0, key, ctypes.byref(value), ctypes.sizeof(value), None, None), "속성")
            start = STARTUPINFOEXW(lpAttributeList=ctypes.addressof(attributes))
            start.StartupInfo.cb, start.StartupInfo.dwFlags = ctypes.sizeof(start), 0x100  # 표준 입출력을 정해 준다
            start.StartupInfo.hStdInput, start.StartupInfo.hStdOutput, start.StartupInfo.hStdError = handles
            block = ctypes.create_unicode_buffer("".join(f"{key}={value}\0" for key, value in sorted(env.items(), key=lambda item: item[0].upper())) + "\0")
            line, made, began = ctypes.create_unicode_buffer(subprocess.list2cmdline(argv)), PROCESS_INFORMATION(), time.monotonic()
            # 창 없이, 유니코드 환경으로, 위 속성 목록대로
            _must(k32.CreateProcessW(argv[0], line, None, None, True, NO_WINDOW | 0x400 | 0x80000, block, cwd, ctypes.byref(start), ctypes.byref(made)), "켜기")
        k32.CloseHandle(made.hThread)
        try:
            kind, looked = None, time.monotonic()
            while not kind:
                waited = k32.WaitForSingleObject(made.hProcess, 50)
                if waited == 0:
                    kind = "끝남"
                elif waited != 0x102:
                    raise OSError("기다리기 실패")
                elif time.monotonic() - began >= seconds:
                    kind = "시간 초과"
                elif max(os.fstat(file.fileno()).st_size for file in (out, err)) > cap:
                    kind = "출력 초과"
                elif time.monotonic() - looked > 1:  # 쓸 수 있는 두 자리(cwd는 out, 그리고 임시 폴더)의 합. 1초마다 잰다
                    looked = time.monotonic()
                    if _size(cwd) + _size(env["TEMP"]) > disk:
                        kind = "출력 초과"
            _end(job)  # 남은 자식까지
            code = wt.DWORD()
            _must(k32.GetExitCodeProcess(made.hProcess, ctypes.byref(code)), "종료 코드")
            return {"kind": kind, "exit": code.value, "ms": round((time.monotonic() - began) * 1000)}
        finally:
            k32.CloseHandle(made.hProcess)
    finally:
        if job:
            k32.TerminateJobObject(job, 1)
            k32.CloseHandle(job)
        if attributes:
            k32.DeleteProcThreadAttributeList(attributes)
        k32.LocalFree(client)
        adv.FreeSid(raw)
