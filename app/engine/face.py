"""아바타 그림 자르기. 교사가 Gemini 등에서 받아 올린 그림(움직이는 GIF도)을 자세별로 잘라 이 PC에 둔다.

가로로 긴 그림은 세 자세(쉴 때, 일할 때, 다 했을 때)가 나란히 있다고 보고 셋으로 나누고, 아니면 한 자세로 모든 때에 쓴다.
자세마다 192×192 칸을 옆으로 이은 WEBP 한 장으로 다시 그린다. 다시 그리면서 그림에 딸린 정보(찍은 곳, 기기)는 빠진다.
"""
from pathlib import Path

from PIL import Image, ImageFilter, ImageOps, ImageSequence

POSES = ("rest", "work", "done")
SIZE, MOST = 192, 60  # 칸 크기, 자세 하나에 둘 장 수의 한도(넘으면 고르게 건너뛴다)


class FaceError(Exception):
    pass


def _frames(path: str) -> tuple[list[Image.Image], int]:
    if Path(path).stat().st_size > 20 * 1024 * 1024:
        raise FaceError("그림이 너무 큽니다. 20MB보다 작은 그림을 골라 주세요.")
    try:
        image = Image.open(path)
        if image.format not in ("PNG", "JPEG", "GIF", "WEBP"):
            raise FaceError("PNG, JPG, GIF, WEBP 그림을 골라 주세요.")
        if image.width * image.height * getattr(image, "n_frames", 1) > 40_000_000:  # 모든 장을 풀어 놓았을 때의 크기
            raise FaceError("그림이 너무 크거나 깁니다. 더 작거나 짧은 그림을 골라 주세요.")
        if getattr(image, "n_frames", 1) == 1:
            image = ImageOps.exif_transpose(image)  # 휴대전화 사진이 눕지 않게
        frames, total = [], 0
        for frame in ImageSequence.Iterator(image):
            frame.load()  # WEBP는 풀어야 머무는 시간을 안다
            total += frame.info.get("duration") or 100
            frames.append(frame.convert("RGB"))
    except FaceError:
        raise
    except Exception as error:  # noqa: BLE001 - 깨진 그림은 한 줄로 알린다
        raise FaceError("그림을 읽지 못했습니다. PNG, JPG, GIF, WEBP 그림을 골라 주세요.") from error
    if len(frames) > MOST:  # 고르게 골라 덜어낸다. 한 장이 머무는 시간은 늘려 전체 길이를 지킨다
        frames = [frames[i * len(frames) // MOST] for i in range(MOST)]
    return frames, max(40, total // len(frames))


def _box(frames: list[Image.Image], left: int, right: int) -> tuple[int, int, int, int]:
    """한 자세의 칸에서 바탕과 다른 곳을 모든 장에 걸쳐 감싼 정사각형. 바탕은 줄마다 칸 양쪽 끝의 색으로 본다(위아래로 번지는 바탕).
    오른쪽 아래 구석(Gemini 표시)은 보지 않는다."""
    width, height = frames[0].size
    xs, ys = [], []
    step = max(1, len(frames) // 6)
    for frame in frames[::step]:
        frame = frame.filter(ImageFilter.BoxBlur(1))  # GIF가 바탕의 번짐을 점으로 흩어 그린 것은 고르게 하면 사라진다
        for y in range(0, height, 2):
            ends = frame.getpixel((left + 1, y)), frame.getpixel((right - 2, y))
            for x in range(left, right, 2):
                if x > width * 0.92 and y > height * 0.88:
                    continue
                r, g, b = frame.getpixel((x, y))
                if min(abs(r - e[0]) + abs(g - e[1]) + abs(b - e[2]) for e in ends) > 36:
                    xs.append(x); ys.append(y)
    if not xs:
        x0, y0, x1, y1 = left, 0, right, height
    else:
        x0, y0, x1, y1 = min(xs), min(ys), max(xs) + 2, max(ys) + 2
    pad = int(max(x1 - x0, y1 - y0) * 0.05) + 2
    top, bottom = max(0, y0 - pad), min(height, y1 + pad)
    side = bottom - top
    wide = min(height, x1 - x0 + 2 * pad)
    if wide > side:  # 옆으로 넓은 모습은 양옆이 잘리지 않게 위아래를 넓힌다
        top = max(0, min(height - wide, (y0 + y1) // 2 - wide // 2))
        bottom, side = top + wide, wide
    if side >= right - left:  # 칸이 좁으면 칸 너비 전체를 쓰고 모자란 옆은 _square가 바탕으로 메운다
        return left, top, right, bottom
    sx = max(left, min(right - side, (x0 + x1) // 2 - side // 2))
    return sx, top, sx + side, bottom


def _square(frame: Image.Image, box: tuple[int, int, int, int]) -> Image.Image:
    part = frame.crop(box)
    side = max(part.size)
    if part.width < side:  # 양 끝 한 줄을 옆으로 늘려 메운다. 바탕은 위아래로만 번져 이음매가 드러나지 않는다
        canvas = Image.new("RGB", (side, side))
        at = (side - part.width) // 2
        canvas.paste(part.crop((0, 0, 1, side)).resize((at, side)), (0, 0)) if at else None
        canvas.paste(part.crop((part.width - 1, 0, part.width, side)).resize((side - at - part.width, side)), (at + part.width, 0))
        canvas.paste(part, (at, 0))
        part = canvas
    return part.resize((SIZE, SIZE), Image.LANCZOS)


def cut(path: str, target: str, seat: str) -> dict:
    """자세마다 <seat>.<자세>.webp 를 쓰고 장 수와 한 장의 시간을 돌려준다."""
    frames, ms = _frames(path)
    width, height = frames[0].size
    parts = 3 if width >= height * 1.5 else 1
    out = {}
    for k in range(parts):
        left, right = width * k // parts, width * (k + 1) // parts
        if parts == 3:  # 칸 사이에 그어진 구분선이 들어오지 않게 양옆을 조금 들인다
            left, right = left + width // 90, right - width // 90
        box = _box(frames, left, right)
        strip = Image.new("RGB", (SIZE * len(frames), SIZE))
        for i, frame in enumerate(frames):
            strip.paste(_square(frame, box), (SIZE * i, 0))
        names = POSES[k:k + 1] if parts == 3 else POSES
        for name in names:
            strip.save(Path(target) / f"{seat}.{name}.webp", quality=85, method=4)
            out[name] = {"n": len(frames), "ms": ms}
    return out
