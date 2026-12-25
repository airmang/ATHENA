"""공문으로 올리지 않는 한글 문서(일지, 기준표, 명단, 안내문)를 학교에서 쓰는 양식의 모양으로 그린다.

계획을 받고 살펴보고 저장하는 일은 python-hwpx-automation의 create_document_from_plan이 그대로 한다. 여기서는 design이 든
계획을 그리는 _Report에서 머리, 소제목, 표, 이름 붙은 칸의 모양만 바꾼다. 서식은 짧은 값의 묶음(look)이다. 기본 셋은 looks.json에 있고,
교사가 만들거나 받은 것도 같은 꼴이다. 값의 뜻과 검사는 app/look.cjs에 있다. 라이브러리의 palette에는 자리가 없어 using()으로 넘긴다.
"""
import json
import re
from contextlib import contextmanager
from pathlib import Path

from hwpx_automation.office.authoring import designed_report
from hwpx_automation.office.authoring.report_design import FontPack, Palette, estimate_lines, table_cell_text, table_column_widths

BUILTIN = json.loads((Path(__file__).parent / "looks.json").read_text(encoding="utf-8"))
_now = BUILTIN["plain"]["look"]  # 지금 그리는 문서의 서식


@contextmanager
def using(look):
    """이 안에서 만드는 문서를 이 서식으로 그린다. 끝나면 되돌려 다음 문서에 남지 않게 한다."""
    global _now
    before, _now = _now, look
    try:
        yield
    finally:
        _now = before


def blend(color, white):
    """color에 흰색을 white(0~1)만큼 섞는다."""
    return "#" + "".join(f"{round(value + (255 - value) * white):02X}" for value in bytes.fromhex(color[1:]))


SUMS = {"합계", "총계", "계", "총점", "소계", "평균"}
SHORT = 12  # 이보다 짧은 값만 있는 열은 가운데에 둔다


class School(designed_report._Report):
    gap = 2  # 칸 글의 위아래 여백(mm)

    def __init__(self, plan, design):
        super().__init__(plan, design)
        self.signed = {one["text"] for one in plan["blocks"] if one["type"] == "paragraph" and re.search(r"\((?:서명|인)\)\s*$", one["text"])}  # "상담자 교사 홍길동 (서명)"
        look = self.look = _now
        self.ink, self.line, self.shade = look["ink"], look["line"], look["shade"]
        series = tuple(blend(self.ink, white) for white in (0.16, 0.5, 0.8))
        self.colors = Palette(self.ink, series[0], look["text"], "#555555", "#B4B4B4", self.shade or "#FFFFFF", series)
        self.fonts = FontPack(look["body"], look["body"], look["body"], look["label"], look["label"])

    def header(self):
        title, meta = self.plan["title"], self.plan.get("metadata", {})
        date, place = (str(meta.get(key) or "") for key in ("date", "organization"))
        shape, size, align = self.look["head"], self.look["size"], self.look["align"].upper()
        near = 3 if shape in ("plain", "line") else 7  # 띠와 상자에는 다음 줄이 바짝 붙어 보인다
        solid = {"type": "SOLID", "width_mm": 0.7, "color": self.ink}
        if shape == "band":
            band = self.grid([self.WIDTH], [15])
            self.cell(band.cell(0, 0), title, size=size, role="title", bold=True, color="#FFFFFF", align=align, padding=(5, 5, 1.6, 1.6))
            band.cell(0, 0).border_fill_id_ref = self.doc.styles.ensure_border_fill(sides=dict.fromkeys(("top", "bottom", "left", "right")), fill_color=self.ink)
        elif shape in ("rails", "box"):
            only = self.grid([self.WIDTH], [16])
            self.cell(only.cell(0, 0), title, size=size, role="title", bold=True, color=self.ink, align=align, padding=(5 if shape == "box" else 1, 5, 1.8, 1.8))
            double = {**solid, "type": "DOUBLE_SLIM"}
            only.cell(0, 0).border_fill_id_ref = self.doc.styles.ensure_border_fill(sides=dict.fromkeys(("top", "bottom", "left", "right"), double) if shape == "box" else {"left": None, "right": None, "top": solid, "bottom": solid})
        elif shape in ("exam", "letter"):  # 시험지는 왼쪽에 학년도와 학기, 오른쪽에 과목이나 학년. 통신문은 왼쪽에 부서나 학교, 오른쪽에 날짜
            head = self.grid([34, 102, 34], [19])
            line = self.doc.styles.ensure_border_fill(sides={"left": None, "right": None, "top": {"type": "SOLID", "width_mm": 0.4, "color": self.ink},
                                                             "bottom": {"type": "DOUBLE_SLIM", "width_mm": 0.7, "color": self.ink}})
            fit = next((at for at in range(size, 14, -1) if estimate_lines(title, 98, at) == 1), 14)  # 긴 제목은 한 줄에 들어가게 줄인다
            date, place = (value if "\n" in value or estimate_lines(value, 26, 10) == 1 else value.replace(" ", "\n", 1) for value in (date, place))  # "2027학년도 1학기"
            for at, value in enumerate((date, title, place) if shape == "exam" else (place, title, date)):
                self._write(head.cell(0, at), value, "CENTER", size=fit if at == 1 else 10, role="title", bold=at == 1, color=self.ink if at == 1 else None)
                head.cell(0, at).border_fill_id_ref = line if shape == "exam" else self.doc.styles.ensure_border_fill(
                    sides={"top": solid, "bottom": solid, "left": {**solid, "width_mm": 0.12, "color": self.line} if at else solid, "right": solid if at == 2 else None}, fill_color=None if at == 1 else self.shade)
        else:
            self.text(title, size=size, role="title", bold=True, color=self.ink, leading=size * 1.5, align=align, before=4, after=4)
            if shape == "line":
                self.rule(color=self.ink, weight=0.7, after_mm=1)
        if self.plan.get("subtitle"):
            self.text(self.plan["subtitle"], size=10.5, leading=16, align="CENTER" if shape in ("exam", "letter") else align, before=near, after=2)
        if shape not in ("exam", "letter") and (right := "  ".join(filter(None, (date, place)))):
            self.text(right.replace("\n", " "), size=10, leading=15, align="RIGHT", before=near, after=2)
        self.space(8 if shape in ("exam", "letter") else 4)  # 아래에 날짜 줄이 없어 첫 글이 머리에 붙어 보인다

    def footer(self):
        """쪽 번호만 둔다. 제목을 쪽 머리말에 되풀이하지 않아 제목을 고칠 때 한 곳만 고치면 된다."""
        footer = self.doc.page.set_page_number(target="footer", alignment="CENTER", control=False)  # 앞뒤에 줄표를 두면 AI에게는 번호 없이 "-  -"로 보여 필요 없는 줄로 안다
        for paragraph in footer.paragraphs:
            paragraph.para_pr_id_ref = self.para(leading=11, align="CENTER")
            for run in paragraph.runs:
                run.char_pr_id_ref = self.char(size=9, color=self.colors.muted)

    def text(self, value, **given):
        if given.get("parent") is None and value in self.signed:
            given["align"] = "RIGHT"
        return super().text(value, **given)

    def _write(self, cell, value, align, **look):
        first, *rest = value.split("\n")
        self.cell(cell, first, align=align, padding=(3, 3, self.gap, self.gap), **look)
        for line in rest:
            self.text(line, parent=cell, align=align, leading=look["size"] * 1.4, **look)

    def heading(self, block):
        first = int(block.get("level", 1)) == 1
        self._section += first
        mark = self.look["mark"] if first else "□" if self.look["mark"] != "□" else "○"
        mark = {"1.": f"{self._section}.", "가.": f"{'가나다라마바사아자차카타파하'[(self._section - 1) % 14]}."}.get(mark, mark)
        self.text(f"{mark} {block['text']}", size=12 if first else 11, role="numbers", bold=True, color=self.ink,
                  leading=19, before=6, after=4, keep=True)

    def _border(self, row, column, rows, columns, shape):
        """바깥 선은 굵게, 안 선은 가늘게. 맞닿은 두 칸이 같은 선을 두 번 긋지 않게 안 선은 위와 왼쪽에만 둔다."""
        thick, thin = ({"type": "SOLID", "width_mm": width, "color": color} for width, color in ((self.look["frame"], self.ink), (0.12, self.line)))
        sides = {"top": thin if row else thick, "left": thin if column else thick,
                 "bottom": thick if row + shape[0] == rows else None, "right": thick if column + shape[1] == columns else None}
        if self.look["open"]:  # 시험지처럼 양옆을 튼다
            sides.update({"left": sides["left"] if column else None, "right": None})
        return lambda fill: self.doc.styles.ensure_border_fill(sides=sides, fill_color=fill)

    def _form(self, widths, cells, floors, *, repeat=False):
        """cells는 (줄, 칸, 줄 수, 칸 수, 글, 이름 칸인지, 자리). 줄의 높이는 글에 맞추고 floors보다 낮추지 않는다."""
        heights = list(floors)
        self.gap = 1 if len(floors) > 14 else 2  # 긴 명단은 줄을 낮춰 제목과 한 쪽에 든다
        for row, column, down, across, value, name, _ in cells:
            need = 0.8 + 2 * self.gap + sum(estimate_lines(line, sum(widths[column:column + across]) - 6, 10.3) for line in value.split("\n")) * 5.7
            if (short := need - sum(heights[row:row + down])) > 0:
                heights[row + down - 1] += short
        table = self.grid(widths, heights, repeat=repeat)
        for row, column, down, across, value, name, align in cells:
            cell = table.merge_cells(row, column, row + down - 1, column + across - 1) if down * across > 1 else table.cell(row, column)
            self._write(cell, value, align, **(dict(size=10, role="numbers", bold=bool(self.shade), color=self.ink) if name else dict(size=10.3, role="body")))
            cell.border_fill_id_ref = self._border(row, column, len(heights), len(widths), (down, across))(self.shade if name else None)
        return table

    def _after(self, block):
        """이름 붙은 칸이 바로 이어지면 한 장의 양식처럼 붙인다."""
        blocks = self.plan["blocks"]
        at = next(index for index, one in enumerate(blocks) if one is block)
        if at + 1 == len(blocks) or blocks[at + 1]["type"] != "summary" or self.look["note"] != "side":
            self.space(4)

    def table(self, block):
        header = block["header"]
        rows = [[table_cell_text(value) for value in row] for row in block["rows"]]
        if len(header) in (2, 4) and header[:2] == ["항목", "내용"] and header[:2] * (len(header) // 2) == header:
            return self._info(block, rows, len(header))
        widths = self._widths(block, header, rows)
        middle = [max(len(line) for row in rows for line in row[at].split("\n")) <= SHORT for at in range(len(header))]
        cells = [(0, at, 1, 1, label, True, "CENTER") for at, label in enumerate(header)]
        joined = [[False] * len(header) for _ in rows]
        for r, row in enumerate(rows[1:], 1):  # 앞 열부터 이어서 빈 칸은 바로 윗줄과 같은 값이라 합친다. 모두 빈 줄은 손으로 적을 자리다
            for at, value in enumerate(row):
                if value or not any(row) or SUMS & {row[0].strip(), rows[r - 1][0].strip()} or not any(rows[r - 1]) or not (rows[r - 1][at] or joined[r - 1][at]):
                    break
                joined[r][at] = True
        wordy = [not any(re.match(r"[-\d]", row[at].strip()) for row in rows if row[0].strip() not in SUMS) for at in range(len(header))]  # 수가 없는 열의 합계에 적은 줄표는 빈칸이다
        for r, row in enumerate(rows):
            total = row[0].strip() in SUMS
            across = next((n for n in range(1, len(row)) if row[n] and not (row[n].strip() == "-" and wordy[n])), 1) if total else 1  # 합계 줄은 이름을 첫 값 앞까지 넓힌다
            for at, value in enumerate(row):
                if not joined[r][at] and not 0 < at < across:
                    down = next((n for n in range(1, len(rows) - r) if not joined[r + n][at]), len(rows) - r)
                    cells.append((r + 1, at, down, 1 if at else across, value, total, "CENTER" if middle[at] else "LEFT"))
        self._form(widths, cells, [8.5 if len(rows) > 13 else 9] * (len(rows) + 1), repeat=True)
        self._after(block)

    @staticmethod
    def _widths(block, header, rows):
        """너비를 맡긴 표에서 머리글과 짧은 값은 한 줄에 들어가게 넓히고, 그만큼 넓은 열에서 덜어 낸다."""
        widths = table_column_widths(header, block.get("widths_mm"), rows)
        if block.get("widths_mm") != "auto":
            return widths
        need = [max(10.3 * 0.3528 * sum(1.05 if ord(c) > 0x2e80 else 0.62 for c in text) + 8
                    for text in [header[at], *(row[at] for row in rows if len(row[at]) <= SHORT)]) for at in range(len(header))]
        if sum(need) > sum(widths):
            return widths
        room = [max(0, width - least) for width, least in zip(widths, need)]
        lack = sum(max(0, least - width) for width, least in zip(widths, need))
        return [max(width, least) - (lack * spare / sum(room) if lack else 0) for width, least, spare in zip(widths, need, room)]

    def _info(self, block, rows, count):
        """머리글이 "항목", "내용"인 표는 머리글 없이 이름 칸과 값 칸으로 그린다. 뒤의 짝이 빈 줄은 값 칸을 끝까지 넓힌다."""
        cells = []
        for r, row in enumerate(rows):
            wide = count == 4 and not any(row[2:])
            for at in range(0, 2 if wide else count, 2):
                cells += [(r, at, 1, 1, row[at], True, "CENTER"), (r, at + 1, 1, 3 if wide else 1, row[at + 1], False, "LEFT")]
        self._form([26, 59, 26, 59] if count == 4 else [26, 144], cells, [9.5] * len(rows))
        self._after(block)

    def summary(self, block):
        """이름 칸 하나와 글 칸 하나. 양식에 이어 붙은 것은 적을 자리를 넉넉히 둔다."""
        blocks = self.plan["blocks"]
        at = next(index for index, one in enumerate(blocks) if one is block)
        form = any(blocks[near]["type"] in ("table", "summary") for near in (at - 1, at + 1) if 0 <= near < len(blocks))
        if at and self.look["note"] != "open" and blocks[at - 1]["type"] in ("paragraph", "bullets"):
            self.space(4)
        title, floor = str(block.get("title", "요지")), 30 if form else 12
        if self.look["note"] == "side":
            table = self._form([26, 144], [(0, 0, 1, 1, title, True, "CENTER"), (0, 1, 1, 1, block["text"], False, "LEFT")], [floor])
        elif self.look["note"] == "stack":
            table = self._form([self.WIDTH], [(0, 0, 1, 1, title, True, "LEFT"), (1, 0, 1, 1, block["text"], False, "LEFT")], [9, floor])
        else:
            self.heading({"text": title})
            table = self._form([self.WIDTH], [(0, 0, 1, 1, block["text"], False, "LEFT")], [floor])
            table.cell(0, 0).border_fill_id_ref = self.doc.styles.ensure_border_fill(sides={"left": None, "right": None, "top": None, "bottom": {"type": "SOLID", "width_mm": 0.12, "color": self.line}})
        if form:
            table.cell(table.row_count - 1, table.column_count - 1).vertical_alignment = "TOP"
        self._after(block)


designed_report._Report = School
