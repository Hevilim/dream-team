"""Renders the project report as a PDF with fpdf2.

``render`` is pure and synchronous: it receives plain data (no ORM objects, no session) and is
called through ``asyncio.to_thread`` so that drawing never blocks the event loop.

The bundled DejaVu Sans covers Latin, Russian and Kazakh Cyrillic (ә ғ қ ң ө ұ ү һ і); fpdf2
embeds only the glyphs that are used. Characters the font does not have (emoji in a task title,
for example) are left out instead of failing the export.
"""

from dataclasses import dataclass
from datetime import date, datetime
from functools import lru_cache
from pathlib import Path

from fontTools.ttLib import TTFont
from fpdf import FPDF
from fpdf.enums import XPos, YPos
from fpdf.fonts import FontFace

from app.models.enums import TaskStatus
from app.schemas.contribution import ContributionOut
from app.schemas.projects import MemberProgress, Progress
from app.services.report_texts import EMPTY, format_date, texts_for

FONT_DIR = Path(__file__).resolve().parent.parent / "assets" / "fonts"
FONT_REGULAR = FONT_DIR / "DejaVuSans.ttf"
FONT_BOLD = FONT_DIR / "DejaVuSans-Bold.ttf"
FONT = "DejaVu"

_INK = (30, 41, 59)
_MUTED = (100, 116, 139)
_RULE = (203, 213, 225)
_HEAD_FILL = (241, 245, 249)
_DEFAULT_ACCENT = (99, 102, 241)
_STATUS_ORDER = (TaskStatus.NOT_DONE.value, TaskStatus.IN_PROGRESS.value, TaskStatus.DONE.value)


@dataclass(frozen=True, slots=True)
class ReportTask:
    title: str
    status: str
    priority: str
    deadline: date | None
    assignee: str | None


@dataclass(frozen=True, slots=True)
class ReportData:
    language: str
    project_name: str
    description: str
    start_date: date
    deadline: date
    color: str
    generated_at: datetime
    progress: Progress
    days_left: int
    expected_percent: int
    members: list[MemberProgress]
    unassigned: Progress
    tasks: list[ReportTask]
    tasks_total: int
    # Only for managers; ``None`` leaves the section out.
    contribution: ContributionOut | None = None


@lru_cache(maxsize=1)
def _supported_codepoints() -> frozenset[int]:
    """Characters both font files can draw."""
    regular = set(TTFont(str(FONT_REGULAR), lazy=True).getBestCmap())
    bold = set(TTFont(str(FONT_BOLD), lazy=True).getBestCmap())
    return frozenset(regular & bold)


def safe_text(value: str | None, limit: int | None = None) -> str:
    """One printable line the font can draw: whitespace collapsed, unknown glyphs dropped."""
    supported = _supported_codepoints()
    flat = " ".join((value or "").split())
    if limit and len(flat) > limit:
        flat = f"{flat[: limit - 3]}..."
    return " ".join("".join(char for char in flat if ord(char) in supported).split())


def _accent(color: str) -> tuple[int, int, int]:
    try:
        return (int(color[1:3], 16), int(color[3:5], 16), int(color[5:7], 16))
    except (ValueError, IndexError):
        return _DEFAULT_ACCENT


def _display_name(user) -> str:
    return safe_text(user.full_name or user.username, 60)


def _number(value: float) -> str:
    return f"{value:g}"


class _Report(FPDF):
    def __init__(self, data: ReportData) -> None:
        super().__init__(format="A4", unit="mm")
        self.data = data
        self.texts = texts_for(data.language)
        self.accent = _accent(data.color)
        self.add_font(FONT, "", str(FONT_REGULAR))
        self.add_font(FONT, "B", str(FONT_BOLD))
        self.set_title(data.project_name)
        self.set_creator("DreamTeam")
        self.set_margins(16, 16, 16)
        self.set_auto_page_break(True, margin=18)

    def footer(self) -> None:
        if self.page_no() == 1:  # the cover has no footer
            return
        self.set_y(-13)
        self.set_font(FONT, "", 8)
        self.set_text_color(*_MUTED)
        self.cell(0, 5, safe_text(self.data.project_name, 80), align="L")
        self.set_x(self.l_margin)
        self.cell(0, 5, self.texts["page"].format(page=self.page_no()), align="R")

    # --- building blocks ---

    def heading(self, title: str) -> None:
        if self.get_y() > self.h - 50:  # never leave a heading alone at the bottom of a page
            self.add_page()
        self.ln(4)
        self.set_font(FONT, "B", 14)
        self.set_text_color(*_INK)
        self.cell(0, 9, title, new_x=XPos.LMARGIN, new_y=YPos.NEXT)
        self.set_draw_color(*self.accent)
        self.set_line_width(0.6)
        self.line(self.l_margin, self.get_y(), self.l_margin + 18, self.get_y())
        self.ln(3)

    def subheading(self, title: str) -> None:
        if self.get_y() > self.h - 40:
            self.add_page()
        self.ln(2)
        self.set_font(FONT, "B", 10.5)
        self.set_text_color(*_INK)
        self.cell(0, 7, title, new_x=XPos.LMARGIN, new_y=YPos.NEXT)

    def paragraph(self, text: str, size: float = 9.5, muted: bool = False) -> None:
        self.set_font(FONT, "", size)
        self.set_text_color(*(_MUTED if muted else _INK))
        self.multi_cell(0, 5, text, align="L", new_x=XPos.LMARGIN, new_y=YPos.NEXT)

    def grid(
        self, headings: list[str], rows: list[list[str]], widths: tuple, aligns: tuple
    ) -> None:
        self.set_font(FONT, "", 9)
        self.set_text_color(*_INK)
        self.set_draw_color(*_RULE)
        self.set_line_width(0.2)
        with self.table(
            col_widths=widths,
            text_align=aligns,
            line_height=5.5,
            padding=1,
            borders_layout="HORIZONTAL_LINES",
            headings_style=FontFace(
                emphasis="BOLD", size_pt=7.5, fill_color=_HEAD_FILL, color=_INK
            ),
        ) as table:
            for cells in (headings, *rows):
                row = table.row()
                for cell in cells:
                    row.cell(cell)
        self.ln(2)

    # --- sections ---

    def cover(self) -> None:
        data, texts = self.data, self.texts
        self.add_page()
        self.set_fill_color(*self.accent)
        self.rect(0, 0, self.w, 62, style="F")
        self.set_xy(self.l_margin, 24)
        self.set_text_color(255, 255, 255)
        self.set_font(FONT, "", 11)
        self.cell(0, 6, "DreamTeam", new_x=XPos.LMARGIN, new_y=YPos.NEXT)
        self.set_font(FONT, "B", 20)
        self.cell(0, 12, texts["report_title"], new_x=XPos.LMARGIN, new_y=YPos.NEXT)

        self.set_xy(self.l_margin, 80)
        self.set_text_color(*_INK)
        self.set_font(FONT, "B", 26)
        self.multi_cell(
            0, 12, safe_text(data.project_name), align="L", new_x=XPos.LMARGIN, new_y=YPos.NEXT
        )
        self.ln(6)
        period = texts["period_value"].format(
            start=format_date(data.start_date, data.language),
            end=format_date(data.deadline, data.language),
        )
        for label, value in (
            (texts["period"], period),
            (texts["generated"], format_date(data.generated_at.date(), data.language)),
        ):
            self.set_font(FONT, "", 10)
            self.set_text_color(*_MUTED)
            self.cell(55, 7, label)
            self.set_font(FONT, "B", 10)
            self.set_text_color(*_INK)
            self.cell(0, 7, value, new_x=XPos.LMARGIN, new_y=YPos.NEXT)
        description = safe_text(data.description, 1200)
        if description:
            self.ln(6)
            self.paragraph(description, size=10)

    def progress_section(self) -> None:
        data, texts = self.data, self.texts
        progress = data.progress
        self.heading(texts["progress_section"])
        late = data.days_left < 0
        rows = [
            [texts["total_tasks"], str(progress.total)],
            [texts["done"], str(progress.done)],
            [texts["in_progress"], str(progress.in_progress)],
            [texts["not_done"], str(progress.not_done)],
            [texts["overdue"], str(progress.overdue)],
            [texts["progress_percent"], f"{progress.progress_percent}%"],
            [texts["days_late" if late else "days_left"], str(abs(data.days_left))],
            [texts["expected_percent"], f"{data.expected_percent}%"],
        ]
        self.set_font(FONT, "", 9.5)
        self.set_draw_color(*_RULE)
        self.set_line_width(0.2)
        with self.table(
            col_widths=(70, 30),
            text_align=("LEFT", "RIGHT"),
            line_height=6,
            padding=1,
            width=100,
            align="LEFT",
            borders_layout="HORIZONTAL_LINES",
            first_row_as_headings=False,
        ) as table:
            for label, value in rows:
                row = table.row()
                row.cell(label)
                row.cell(value)
        self.ln(2)

    def team_section(self) -> None:
        data, texts = self.data, self.texts
        self.heading(texts["team_section"])

        def numbers(progress: Progress) -> list[str]:
            return [
                str(progress.total),
                str(progress.done),
                str(progress.in_progress),
                str(progress.overdue),
                f"{progress.progress_percent}%",
            ]

        rows = [
            [_display_name(member.user), texts[f"role_{member.role}"], *numbers(member.progress)]
            for member in data.members
        ]
        if data.unassigned.total:
            rows.append([texts["unassigned"], EMPTY, *numbers(data.unassigned)])
        self.grid(
            [
                texts["member"],
                texts["role"],
                texts["tasks"],
                texts["done"],
                texts["in_progress"],
                texts["overdue"],
                texts["progress_percent"],
            ],
            rows,
            (40, 26, 24, 22, 24, 18, 24),
            ("LEFT", "LEFT", "RIGHT", "RIGHT", "RIGHT", "RIGHT", "RIGHT"),
        )

    def tasks_section(self) -> None:
        data, texts = self.data, self.texts
        self.heading(texts["tasks_section"])
        if not data.tasks:
            self.paragraph(texts["no_tasks"], muted=True)
            return
        for status in _STATUS_ORDER:
            tasks = [task for task in data.tasks if task.status == status]
            if not tasks:
                continue
            self.subheading(f"{texts[status]} ({len(tasks)})")
            self.grid(
                [texts["task"], texts["assignee"], texts["priority"], texts["deadline"]],
                [
                    [
                        safe_text(task.title, 200),
                        safe_text(task.assignee, 60) or EMPTY,
                        texts[f"priority_{task.priority}"],
                        format_date(task.deadline, data.language),
                    ]
                    for task in tasks
                ],
                (92, 44, 26, 26),
                ("LEFT", "LEFT", "LEFT", "LEFT"),
            )
        hidden = data.tasks_total - len(data.tasks)
        if hidden > 0:
            self.paragraph(texts["more_tasks"].format(count=hidden), muted=True)

    def contribution_section(self, contribution: ContributionOut) -> None:
        texts = self.texts
        self.heading(texts["contribution_section"])
        self.grid(
            [
                texts["member"],
                texts["done_of_assigned"],
                texts["on_time"],
                texts["hours"],
                texts["comments"],
                texts["messages"],
                texts["files"],
                texts["share"],
            ],
            [
                [
                    _display_name(member.user),
                    f"{member.tasks_done} / {member.tasks_total}",
                    f"{member.on_time_rate}%",
                    _number(member.estimate_hours_done),
                    str(member.comments),
                    str(member.messages),
                    str(member.files),
                    f"{_number(member.share_percent)}%",
                ]
                for member in contribution.members
            ],
            (34, 27, 21, 15, 25, 27, 17, 15),
            ("LEFT", "RIGHT", "RIGHT", "RIGHT", "RIGHT", "RIGHT", "RIGHT", "RIGHT"),
        )
        fairness = contribution.fairness
        self.set_font(FONT, "B", 9.5)
        self.set_text_color(*_INK)
        self.multi_cell(
            0,
            5.5,
            texts["fairness"].format(
                verdict=texts[f"verdict_{fairness.verdict}"], gini=f"{fairness.gini:.2f}"
            ),
            align="L",
            new_x=XPos.LMARGIN,
            new_y=YPos.NEXT,
        )
        self.ln(1)
        self.paragraph(texts["contribution_note"], size=8.5, muted=True)


def render(data: ReportData, *, compress: bool = True) -> bytes:
    """Draw the whole report and return the PDF bytes."""
    pdf = _Report(data)
    pdf.set_compression(compress)
    pdf.cover()
    pdf.add_page()
    pdf.progress_section()
    pdf.team_section()
    pdf.tasks_section()
    if data.contribution is not None:
        pdf.contribution_section(data.contribution)
    return bytes(pdf.output())
