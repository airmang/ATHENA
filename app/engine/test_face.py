"""아바타 그림 자르기. 가로로 긴 움직이는 그림은 세 모습으로, 아니면 한 모습으로 나눈다."""
from pathlib import Path

import pytest
from PIL import Image

import face


def _gif(path: Path, size: tuple[int, int], frames: int = 4) -> None:
    images = []
    for i in range(frames):
        image = Image.new("RGB", size, (220, 220, 220))
        for k in range(3):
            x = size[0] * k // 3 + size[0] // 9
            image.paste((30 + 60 * k, 60, 160), (x, size[1] // 4 + i * 2, x + size[0] // 9, size[1] * 3 // 4))
        images.append(image)
    images[0].save(path, save_all=True, append_images=images[1:], duration=120, loop=0)


def test_three_poses(tmp_path):
    _gif(tmp_path / "a.gif", (600, 300))
    poses = face.cut(str(tmp_path / "a.gif"), str(tmp_path), "athena")
    assert poses == {name: {"n": 4, "ms": 120} for name in face.POSES}
    rest, done = (Image.open(tmp_path / f"athena.{name}.webp") for name in ("rest", "done"))
    assert rest.size == (face.SIZE * 4, face.SIZE)
    assert rest.getpixel((96, 96))[0] < done.getpixel((96, 96))[0]  # 왼쪽 칸과 오른쪽 칸이 따로 잘렸다


def test_one_pose_and_bad_file(tmp_path):
    Image.new("RGB", (300, 300), (200, 10, 10)).save(tmp_path / "b.png")
    assert face.cut(str(tmp_path / "b.png"), str(tmp_path), "docs") == {name: {"n": 1, "ms": 100} for name in face.POSES}
    (tmp_path / "c.png").write_text("그림 아님", encoding="utf-8")
    with pytest.raises(face.FaceError):
        face.cut(str(tmp_path / "c.png"), str(tmp_path), "docs")


def test_wide_pose_and_long_gif(tmp_path):
    image = Image.new("RGB", (300, 300), (220, 220, 220))
    image.paste((20, 20, 160), (50, 130, 250, 170))  # 옆으로 넓은 모습
    image.save(tmp_path / "w.png")
    face.cut(str(tmp_path / "w.png"), str(tmp_path), "data")
    cut = Image.open(tmp_path / "data.rest.webp")
    assert cut.getpixel((30, 96))[2] < 190 and cut.getpixel((4, 96))[0] > 200 and cut.getpixel((96, 10))[0] > 200  # 양 끝까지 들어오고 둘레에 바탕이 남는다
    _gif(tmp_path / "long.gif", (1500, 500), frames=60)  # 풀면 4천만 픽셀을 넘는다
    with pytest.raises(face.FaceError):
        face.cut(str(tmp_path / "long.gif"), str(tmp_path), "data")


def test_dots_in_background_and_pale_body():
    image = Image.new("RGB", (300, 300), "white")
    for y in range(10, 300, 24):  # GIF가 바탕에 흩어 그린 점
        for x in range(10, 300, 24):
            image.putpixel((x, y), (215, 215, 215))
    image.paste((238, 238, 238), (90, 90, 210, 210))  # 바탕과 비슷한 밝은 몸통
    left, top, right, bottom = face._box([image], 0, 300)
    assert 60 < left < 90 and 60 < top < 90 and 210 < right < 240 and 210 < bottom < 240
