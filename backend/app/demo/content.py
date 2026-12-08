"""Sample workspace cloned into every demo sandbox, in English, Russian and Kazakh.

The *structure* (who does what, statuses, deadlines relative to today) is defined once in the
blueprints; the *texts* are looked up per language, so all three sandboxes look the same and a
new language only needs a new entry in ``TEXTS`` (NFR-32).
"""

from dataclasses import dataclass

ME = "me"  # placeholder for the demo user in the blueprints


@dataclass(frozen=True, slots=True)
class Teammate:
    key: str
    username: str
    full_name: str


# Fake teammates shared by all sandboxes. They have no password and can never log in.
SAMPLE_TEAMMATES = (
    Teammate("aigerim", "aigerim_s", "Aigerim Sadykova"),
    Teammate("nurlan", "nurlan_a", "Nurlan Akhmetov"),
    Teammate("madina", "madina_zh", "Madina Zhaksybekova"),
    Teammate("arman", "arman_t", "Arman Tulegenov"),
    Teammate("sofia", "sofia_p", "Sofia Petrova"),
)
SAMPLE_EMAIL_DOMAIN = "sample.dreamteam.local"


@dataclass(frozen=True, slots=True)
class TaskBlueprint:
    key: str
    status: str
    priority: str
    assignee: str | None
    deadline_in_days: int
    completed_days_ago: int | None = None


@dataclass(frozen=True, slots=True)
class MessageBlueprint:
    key: str
    sender: str
    hours_ago: float


@dataclass(frozen=True, slots=True)
class CommentBlueprint:
    key: str
    task: str
    author: str
    hours_ago: float
    mentions: tuple[str, ...] = ()


@dataclass(frozen=True, slots=True)
class PollBlueprint:
    key: str
    sender: str
    hours_ago: float
    votes: tuple[tuple[int, tuple[str, ...]], ...]  # (option index, voters)


@dataclass(frozen=True, slots=True)
class MeetingBlueprint:
    key: str
    creator: str
    duration_minutes: int
    slots: tuple[tuple[int, int], ...]  # (days from today, hour UTC)
    answers: tuple[tuple[str, tuple[str, ...]], ...]  # (person, answer per slot)
    chosen_slot: int | None = None


@dataclass(frozen=True, slots=True)
class NoteBlueprint:
    key: str
    author: str
    days_ago: int
    pinned: bool = False


@dataclass(frozen=True, slots=True)
class ProjectBlueprint:
    key: str
    color: str
    started_days_ago: int
    deadline_in_days: int
    via_team: bool  # True: the team is assigned; False: ``direct_members`` are added one by one
    direct_members: tuple[str, ...]
    tasks: tuple[TaskBlueprint, ...]
    messages: tuple[MessageBlueprint, ...]
    file_key: str | None = None
    # v2 showcase content
    labels: tuple[tuple[str, str], ...] = ()  # (label key, colour)
    task_labels: tuple[tuple[str, tuple[str, ...]], ...] = ()  # (task key, label keys)
    subtasks: tuple[tuple[str, tuple[bool, ...]], ...] = ()  # (task key, done flag per item)
    comments: tuple[CommentBlueprint, ...] = ()
    reactions: tuple[tuple[str, str, tuple[str, ...]], ...] = ()  # (message key, emoji, users)
    replies: tuple[tuple[str, str], ...] = ()  # (message key, key of the message it answers)
    pinned_message: str | None = None
    polls: tuple[PollBlueprint, ...] = ()
    meetings: tuple[MeetingBlueprint, ...] = ()
    notes: tuple[NoteBlueprint, ...] = ()


PROJECTS = (
    ProjectBlueprint(
        key="market",
        color="#6366f1",
        started_days_ago=18,
        deadline_in_days=24,
        via_team=True,
        direct_members=(),
        tasks=(
            TaskBlueprint("m_survey", "done", "high", "aigerim", -10, completed_days_ago=11),
            TaskBlueprint("m_competitors", "done", "medium", "nurlan", -6, completed_days_ago=7),
            TaskBlueprint("m_interviews", "in_progress", "high", ME, 2),
            TaskBlueprint("m_data", "in_progress", "medium", "madina", 5),
            TaskBlueprint("m_swot", "not_done", "medium", "arman", -1),
            TaskBlueprint("m_pricing", "not_done", "low", "sofia", 10),
            TaskBlueprint("m_slides", "not_done", "high", ME, 18),
            TaskBlueprint("m_report", "not_done", "medium", None, 22),
        ),
        messages=(
            MessageBlueprint("m_msg1", "aigerim", 52),
            MessageBlueprint("m_msg2", "nurlan", 30),
            MessageBlueprint("m_msg3", "madina", 21),
            MessageBlueprint("m_msg4", "arman", 5),
            MessageBlueprint("m_msg5", "sofia", 1.5),
        ),
        file_key="survey",
        labels=(
            ("research", "#6366f1"),
            ("analysis", "#f59e0b"),
            ("report", "#10b981"),
            ("urgent", "#ef4444"),
        ),
        task_labels=(
            ("m_survey", ("research",)),
            ("m_competitors", ("research", "analysis")),
            ("m_interviews", ("research", "urgent")),
            ("m_data", ("analysis",)),
            ("m_swot", ("analysis",)),
            ("m_pricing", ("analysis",)),
            ("m_slides", ("report",)),
            ("m_report", ("report",)),
        ),
        subtasks=(
            ("m_interviews", (True, True, False, False)),
            ("m_slides", (False, False)),
        ),
        comments=(
            CommentBlueprint("c_volunteers", "m_interviews", "aigerim", 20, mentions=(ME,)),
            CommentBlueprint("c_room", "m_interviews", ME, 18),
            CommentBlueprint("c_charts", "m_swot", "arman", 5, mentions=("madina",)),
        ),
        reactions=(
            ("m_msg1", "👍", ("nurlan", "madina")),
            ("m_msg1", "🎉", ("arman",)),
            ("m_msg2", "🔥", ("aigerim", ME)),
        ),
        replies=(("m_msg5", "m_msg3"),),
        pinned_message="m_msg1",
        polls=(
            PollBlueprint(
                "p_rehearsal",
                "aigerim",
                19,
                votes=((0, ("nurlan",)), (2, ("aigerim", "madina", "sofia"))),
            ),
        ),
        meetings=(
            MeetingBlueprint(
                "mt_report",
                "aigerim",
                45,
                slots=((4, 11), (4, 14), (5, 9)),
                answers=(
                    ("aigerim", ("yes", "yes", "maybe")),
                    ("nurlan", ("no", "yes", "yes")),
                    ("madina", ("maybe", "yes", "no")),
                    ("sofia", ("yes", "yes", "no")),
                ),
                chosen_slot=1,
            ),
        ),
        notes=(
            NoteBlueprint("n_plan", "aigerim", 15, pinned=True),
            NoteBlueprint("n_kickoff", "nurlan", 9),
        ),
    ),
    ProjectBlueprint(
        key="app",
        color="#10b981",
        started_days_ago=30,
        deadline_in_days=12,
        via_team=False,
        direct_members=("nurlan", "sofia", "arman"),
        tasks=(
            TaskBlueprint("a_requirements", "done", "high", "sofia", -20, completed_days_ago=21),
            TaskBlueprint("a_wireframes", "done", "medium", ME, -12, completed_days_ago=13),
            TaskBlueprint("a_map", "in_progress", "high", "nurlan", 0),
            TaskBlueprint("a_prototype", "in_progress", "high", ME, 4),
            TaskBlueprint("a_testing", "not_done", "medium", "arman", 8),
            TaskBlueprint("a_demo", "not_done", "low", None, 11),
        ),
        messages=(
            MessageBlueprint("a_msg1", "sofia", 70),
            MessageBlueprint("a_msg2", "nurlan", 26),
            MessageBlueprint("a_msg3", "arman", 7),
            MessageBlueprint("a_msg4", "sofia", 2),
        ),
        labels=(("design", "#ec4899"), ("data", "#0ea5e9"), ("testing", "#8b5cf6")),
        task_labels=(
            ("a_requirements", ("data",)),
            ("a_wireframes", ("design",)),
            ("a_map", ("data",)),
            ("a_prototype", ("design",)),
            ("a_testing", ("testing",)),
            ("a_demo", ("design",)),
        ),
        subtasks=(("a_prototype", (True, False, False)),),
        comments=(CommentBlueprint("c_entrance", "a_map", "nurlan", 6),),
        reactions=(("a_msg3", "👍", ("sofia", "nurlan")),),
        replies=(("a_msg4", "a_msg3"),),
        meetings=(
            MeetingBlueprint(
                "mt_walkthrough",
                "sofia",
                30,
                slots=((2, 10), (2, 13), (3, 6)),
                answers=(
                    ("sofia", ("yes", "yes", "maybe")),
                    ("nurlan", ("yes", "no", "yes")),
                    ("arman", ("maybe", "yes", "no")),
                ),
            ),
        ),
        notes=(NoteBlueprint("n_findings", "sofia", 20),),
    ),
)

TEXTS: dict[str, dict] = {
    "en": {
        "guest_name": "Guest",
        "team": ("Research Squad", "Study group for marketing and design course projects."),
        "projects": {
            "market": (
                "Marketing research: student coffee shop",
                "Coursework for “Principles of Marketing”. We find out whether there is demand "
                "for a coffee shop on campus and propose prices and a menu.",
            ),
            "app": (
                "Campus Navigator: mobile app prototype",
                "Project for the “Human-Computer Interaction” course. We are building a "
                "prototype of an app that helps first-year students find their classrooms.",
            ),
        },
        "tasks": {
            "m_survey": (
                "Design the customer survey",
                "Prepare 10 to 12 questions about students' coffee habits and move them "
                "to Google Forms.",
            ),
            "m_competitors": (
                "Analyse three competitor coffee shops",
                "Build a comparison table: prices, menu, location and opening hours.",
            ),
            "m_interviews": (
                "Interview 15 students on campus",
                "Short 5-minute interviews: where they buy coffee, how much they would pay, "
                "what is missing.",
            ),
            "m_data": (
                "Clean the survey data and build charts",
                "Clean up the answers and prepare 4 or 5 charts for the report.",
            ),
            "m_swot": (
                "Write the SWOT analysis",
                "Put strengths, weaknesses, opportunities and threats on a single page.",
            ),
            "m_pricing": (
                "Propose prices and a menu",
                "Based on the survey results, suggest prices for the main drinks and a short menu.",
            ),
            "m_slides": (
                "Prepare the presentation slides",
                "10 slides: goal, method, results, conclusions. We agree on the design as a team.",
            ),
            "m_report": (
                "Assemble the final report",
                "Merge all sections into one document, check the formatting and the "
                "reference list.",
            ),
            "a_requirements": (
                "Collect requirements from first-year students",
                "Find out what is hard about getting around campus and describe the main "
                "use cases.",
            ),
            "a_wireframes": (
                "Draw wireframes for the main screens",
                "Search, map, route and timetable screens. On paper or in Figma.",
            ),
            "a_map": (
                "Prepare the campus map data",
                "Make a table of buildings, floors and room numbers.",
            ),
            "a_prototype": (
                "Build a clickable prototype in Figma",
                "Link the screens and show the “find a classroom” flow from start to finish.",
            ),
            "a_testing": (
                "Run a usability test with 5 users",
                "Prepare the tasks, observe the sessions and write down the problems by severity.",
            ),
            "a_demo": (
                "Record the demo video",
                "A two-minute video for the defence that shows how the prototype works.",
            ),
        },
        "messages": {
            "m_msg1": "Hi everyone! The survey is ready, I put the questions in Files. "
            "We already have 42 responses.",
            "m_msg2": "Finished the competitor comparison. All three sell a cappuccino for "
            "900 to 1300 tenge, so we can be cheaper.",
            "m_msg3": "Started cleaning the data, the charts will be ready by Friday. "
            "We still need more answers from first-year students.",
            "m_msg4": "The SWOT analysis is running a bit late, I'll finish it over the weekend.",
            "m_msg5": "I'll draft the pricing as soon as Madina sends the charts.",
            "a_msg1": "The requirements summary is done: the biggest pain is finding rooms "
            "in the new building.",
            "a_msg2": "Map data for buildings A and B is ready, only C is left. I'll finish today.",
            "a_msg3": "I found five volunteers for the usability test next week.",
            "a_msg4": "Great! Let's have a short call on Thursday and walk through the prototype.",
        },
        "labels": {
            "research": "Research",
            "analysis": "Analysis",
            "report": "Report",
            "urgent": "Urgent",
            "design": "Design",
            "data": "Data",
            "testing": "Testing",
        },
        "subtasks": {
            "m_interviews": (
                "Prepare the interview guide",
                "Find 15 volunteers",
                "Hold the interviews",
                "Write down the key quotes",
            ),
            "m_slides": ("Agree on the slide structure", "Choose a template"),
            "a_prototype": ("Search screen", "Map and route screens", "Timetable screen"),
        },
        # "{me}" becomes a mention of the demo user.
        "comments": {
            "c_volunteers": "{me} I found six volunteers in my group. They are free on "
            "Wednesday after 3 pm.",
            "c_room": "Great, thank you! I will book room 204 for Wednesday.",
            "c_charts": "@madina_zh could you share the first charts? I need them for the "
            "opportunities part.",
            "c_entrance": "Building C has a second entrance that is missing from the official "
            "plan. I added it as a separate row.",
        },
        "polls": {
            "p_rehearsal": (
                "Which day suits you best for the presentation rehearsal?",
                ("Tuesday after classes", "Wednesday morning", "Thursday evening"),
            ),
        },
        "meetings": {
            "mt_report": "Final report sync",
            "mt_walkthrough": "Prototype walkthrough",
        },
        "notes": {
            "n_plan": (
                "Research plan",
                "## Goal\n"
                "Find out whether a coffee shop on campus would pay off and what it should "
                "offer.\n\n"
                "## Steps\n"
                "1. Online survey, at least 60 answers\n"
                "2. Comparison of three coffee shops nearby\n"
                "3. 15 short interviews on campus\n"
                "4. SWOT analysis, prices and menu\n"
                "5. Report and presentation\n\n"
                "## Who does what\n"
                "- Aigerim: survey\n"
                "- Nurlan: competitors\n"
                "- Madina: data and charts\n"
                "- Arman: SWOT analysis\n"
                "- Sofia: prices and menu\n",
            ),
            "n_kickoff": (
                "Meeting notes: kickoff",
                "**Present:** the whole team\n\n"
                "## Decisions\n"
                "- We survey students only, staff are out of scope\n"
                "- All files go to the Files section, not to personal chats\n"
                "- Short sync every Thursday\n\n"
                "## To do\n"
                "- Aigerim drafts the survey by Monday\n"
                "- Nurlan picks three coffee shops to compare\n"
                "- Everyone shares the survey link in their group chat\n",
            ),
            "n_findings": (
                "Interview findings",
                "We talked to 12 first-year students.\n\n"
                "## Main problems\n"
                "- Room numbers in the new building do not follow the floor numbers\n"
                "- The timetable shows the room but not the building\n"
                "- Nobody knows the shortcut between buildings A and C\n\n"
                "## Ideas for the prototype\n"
                "- Search by room number from the first screen\n"
                "- Route with photos of the turns\n"
                "- A button that opens the next class from the timetable\n",
            ),
        },
        "files": {
            "survey": (
                "survey-questions.md",
                "# Coffee on campus: survey questions\n\n"
                "1. How often do you buy coffee during the week?\n"
                "2. Where do you usually buy it?\n"
                "3. How much do you pay for one cup on average?\n"
                "4. What matters most: price, taste, speed or a place to sit?\n"
                "5. Would you visit a coffee shop inside the main building?\n"
                "6. Which drinks would you order most often?\n"
                "7. What is the highest price you would pay for a cappuccino?\n"
                "8. What do the existing places lack?\n",
            )
        },
    },
    "ru": {
        "guest_name": "Гость",
        "team": (
            "Команда исследования",
            "Учебная группа для курсовых проектов по маркетингу и дизайну.",
        ),
        "projects": {
            "market": (
                "Маркетинговое исследование: студенческая кофейня",
                "Курсовая работа по дисциплине «Основы маркетинга». Выясняем, есть ли спрос на "
                "кофейню в кампусе, и предлагаем цены и меню.",
            ),
            "app": (
                "Campus Navigator: прототип мобильного приложения",
                "Проект по дисциплине «Человеко-компьютерное взаимодействие». Делаем прототип "
                "приложения, которое помогает первокурсникам быстро находить аудитории.",
            ),
        },
        "tasks": {
            "m_survey": (
                "Составить анкету для опроса",
                "Подготовить от 10 до 12 вопросов о кофейных привычках студентов и перенести их "
                "в Google Forms.",
            ),
            "m_competitors": (
                "Проанализировать три кофейни-конкурента",
                "Сделать сравнительную таблицу: цены, меню, расположение и часы работы.",
            ),
            "m_interviews": (
                "Взять интервью у 15 студентов в кампусе",
                "Короткие интервью по 5 минут: где берут кофе, сколько готовы платить, "
                "чего не хватает.",
            ),
            "m_data": (
                "Обработать данные опроса и построить графики",
                "Очистить ответы и подготовить 4 или 5 графиков для отчёта.",
            ),
            "m_swot": (
                "Написать SWOT-анализ",
                "Собрать сильные и слабые стороны, возможности и угрозы на одной странице.",
            ),
            "m_pricing": (
                "Предложить цены и меню",
                "На основе результатов опроса предложить цены на основные напитки и короткое меню.",
            ),
            "m_slides": (
                "Подготовить презентацию к защите",
                "10 слайдов: цель, метод, результаты, выводы. Дизайн согласуем всей командой.",
            ),
            "m_report": (
                "Собрать итоговый отчёт",
                "Объединить все разделы в один документ, проверить оформление и список источников.",
            ),
            "a_requirements": (
                "Собрать требования у первокурсников",
                "Выяснить, какие сложности возникают при навигации по кампусу, и описать "
                "основные сценарии использования.",
            ),
            "a_wireframes": (
                "Нарисовать вайрфреймы основных экранов",
                "Экраны поиска, карты, маршрута и расписания. На бумаге или в Figma.",
            ),
            "a_map": (
                "Подготовить данные карты кампуса",
                "Составить таблицу с корпусами, этажами и номерами аудиторий.",
            ),
            "a_prototype": (
                "Собрать кликабельный прототип в Figma",
                "Связать экраны и показать сценарий «найти аудиторию» от начала до конца.",
            ),
            "a_testing": (
                "Провести юзабилити-тест с 5 пользователями",
                "Подготовить задания, провести наблюдение, записать проблемы по степени важности.",
            ),
            "a_demo": (
                "Записать демо-видео",
                "Двухминутное видео для защиты, которое показывает работу прототипа.",
            ),
        },
        "messages": {
            "m_msg1": "Всем привет! Анкета готова, вопросы положила в «Файлы». Уже 42 ответа.",
            "m_msg2": "Сравнение конкурентов закончил. У всех троих капучино стоит от 900 до "
            "1300 тенге, так что мы можем быть дешевле.",
            "m_msg3": "Начала чистить данные, графики будут к пятнице. Нужны ещё ответы "
            "от первокурсников.",
            "m_msg4": "SWOT-анализ немного задерживается, доделаю на выходных.",
            "m_msg5": "Набросаю вариант по ценам, как только Мадина пришлёт графики.",
            "a_msg1": "Сводка требований готова: главная проблема в том, как найти аудитории "
            "в новом корпусе.",
            "a_msg2": "Данные карты по корпусам A и B готовы, остался C. Закончу сегодня.",
            "a_msg3": "Нашёл пятерых добровольцев для юзабилити-теста на следующей неделе.",
            "a_msg4": "Отлично! Давайте в четверг коротко созвонимся и пройдёмся по прототипу.",
        },
        "labels": {
            "research": "Исследование",
            "analysis": "Анализ",
            "report": "Отчёт",
            "urgent": "Срочно",
            "design": "Дизайн",
            "data": "Данные",
            "testing": "Тестирование",
        },
        "subtasks": {
            "m_interviews": (
                "Подготовить список вопросов",
                "Найти 15 добровольцев",
                "Провести интервью",
                "Выписать главные цитаты",
            ),
            "m_slides": ("Согласовать структуру слайдов", "Выбрать шаблон"),
            "a_prototype": ("Экран поиска", "Экраны карты и маршрута", "Экран расписания"),
        },
        "comments": {
            "c_volunteers": "{me} нашла шесть добровольцев в своей группе. Они свободны в среду "
            "после 15:00.",
            "c_room": "Отлично, спасибо! Забронирую аудиторию 204 на среду.",
            "c_charts": "@madina_zh можешь прислать первые графики? Они нужны мне для раздела "
            "про возможности.",
            "c_entrance": "У корпуса C есть второй вход, которого нет на официальном плане. "
            "Добавил его отдельной строкой.",
        },
        "polls": {
            "p_rehearsal": (
                "В какой день удобнее провести репетицию презентации?",
                ("Во вторник после пар", "В среду утром", "В четверг вечером"),
            ),
        },
        "meetings": {
            "mt_report": "Сверка по итоговому отчёту",
            "mt_walkthrough": "Разбор прототипа",
        },
        "notes": {
            "n_plan": (
                "План исследования",
                "## Цель\n"
                "Выяснить, окупится ли кофейня в кампусе и что в ней стоит предлагать.\n\n"
                "## Этапы\n"
                "1. Онлайн-опрос, не меньше 60 ответов\n"
                "2. Сравнение трёх кофеен рядом с кампусом\n"
                "3. 15 коротких интервью в кампусе\n"
                "4. SWOT-анализ, цены и меню\n"
                "5. Отчёт и презентация\n\n"
                "## Кто за что отвечает\n"
                "- Айгерим: опрос\n"
                "- Нурлан: конкуренты\n"
                "- Мадина: данные и графики\n"
                "- Арман: SWOT-анализ\n"
                "- София: цены и меню\n",
            ),
            "n_kickoff": (
                "Заметки со встречи: старт проекта",
                "**Присутствовали:** вся команда\n\n"
                "## Решения\n"
                "- Опрашиваем только студентов, сотрудников не берём\n"
                "- Все файлы складываем в раздел «Файлы», а не в личные чаты\n"
                "- Короткая сверка каждый четверг\n\n"
                "## Что сделать\n"
                "- Айгерим готовит черновик анкеты к понедельнику\n"
                "- Нурлан выбирает три кофейни для сравнения\n"
                "- Каждый отправляет ссылку на опрос в чат своей группы\n",
            ),
            "n_findings": (
                "Выводы из интервью",
                "Мы поговорили с 12 первокурсниками.\n\n"
                "## Главные проблемы\n"
                "- Номера аудиторий в новом корпусе не совпадают с номерами этажей\n"
                "- В расписании указана аудитория, но не указан корпус\n"
                "- Никто не знает короткий путь между корпусами A и C\n\n"
                "## Идеи для прототипа\n"
                "- Поиск по номеру аудитории прямо на первом экране\n"
                "- Маршрут с фотографиями поворотов\n"
                "- Кнопка, которая открывает ближайшую пару из расписания\n",
            ),
        },
        "files": {
            "survey": (
                "anketa-voprosy.md",
                "# Кофе в кампусе: вопросы анкеты\n\n"
                "1. Как часто вы покупаете кофе в течение недели?\n"
                "2. Где вы обычно его покупаете?\n"
                "3. Сколько в среднем вы платите за одну чашку?\n"
                "4. Что для вас важнее всего: цена, вкус, скорость или место, где можно посидеть?\n"
                "5. Ходили бы вы в кофейню в главном корпусе?\n"
                "6. Какие напитки вы заказывали бы чаще всего?\n"
                "7. Какую максимальную цену вы готовы заплатить за капучино?\n"
                "8. Чего не хватает существующим заведениям?\n",
            )
        },
    },
    "kk": {
        "guest_name": "Қонақ",
        "team": (
            "Зерттеу тобы",
            "Маркетинг және дизайн бойынша курстық жобаларға арналған оқу тобы.",
        ),
        "projects": {
            "market": (
                "Маркетингтік зерттеу: студенттік кофехана",
                "«Маркетинг негіздері» пәні бойынша курстық жұмыс. Кампуста кофеханаға сұраныс "
                "бар-жоғын анықтап, баға мен мәзір ұсынамыз.",
            ),
            "app": (
                "Campus Navigator: мобильді қосымшаның прототипі",
                "«Адам мен компьютердің өзара әрекеттесуі» пәні бойынша жоба. Бірінші курс "
                "студенттеріне аудиторияларды тез табуға көмектесетін қосымшаның прототипін "
                "жасаймыз.",
            ),
        },
        "tasks": {
            "m_survey": (
                "Сауалнама сұрақтарын құрастыру",
                "Студенттердің кофе ішу әдеттері туралы 10-12 сұрақ дайындап, "
                "Google Forms-қа енгізу.",
            ),
            "m_competitors": (
                "Үш бәсекелес кофехананы талдау",
                "Салыстыру кестесін жасау: бағалары, мәзірі, орналасқан жері және жұмыс уақыты.",
            ),
            "m_interviews": (
                "Кампуста 15 студенттен сұхбат алу",
                "5 минуттық қысқа сұхбаттар: кофені қайдан алады, қанша төлеуге дайын, "
                "не жетіспейді.",
            ),
            "m_data": (
                "Сауалнама деректерін өңдеп, диаграммалар құру",
                "Жауаптарды тазалап, есепке арналған 4-5 диаграмма дайындау.",
            ),
            "m_swot": (
                "SWOT-талдау жазу",
                "Күшті және әлсіз жақтарды, мүмкіндіктер мен қауіптерді бір бетке жинақтау.",
            ),
            "m_pricing": (
                "Баға мен мәзір бойынша ұсыныс дайындау",
                "Сауалнама нәтижелеріне сүйеніп, негізгі сусындардың бағасын және қысқа "
                "мәзірді ұсыну.",
            ),
            "m_slides": (
                "Қорғауға арналған презентация дайындау",
                "10 слайд: мақсат, әдіс, нәтижелер, қорытынды. Дизайнын бүкіл топ болып келісеміз.",
            ),
            "m_report": (
                "Қорытынды есепті жинақтау",
                "Барлық бөлімдерді бір құжатқа біріктіріп, рәсімделуін және дереккөздер "
                "тізімін тексеру.",
            ),
            "a_requirements": (
                "Бірінші курс студенттерінен талаптар жинау",
                "Кампуста бағдарлану кезінде қандай қиындықтар туындайтынын анықтап, негізгі "
                "пайдалану сценарийлерін сипаттау.",
            ),
            "a_wireframes": (
                "Негізгі экрандардың вайрфреймдерін салу",
                "Іздеу, карта, маршрут және сабақ кестесі экрандары. Қағазда немесе Figma-да.",
            ),
            "a_map": (
                "Кампус картасының деректерін дайындау",
                "Корпустар, қабаттар және аудитория нөмірлері көрсетілген кесте құру.",
            ),
            "a_prototype": (
                "Figma-да кликабельді прототип жасау",
                "Экрандарды байланыстырып, «аудиторияны табу» сценарийін басынан аяғына "
                "дейін көрсету.",
            ),
            "a_testing": (
                "5 пайдаланушымен юзабилити-тест өткізу",
                "Тапсырмалар дайындау, бақылау жүргізу, мәселелерді маңыздылығына қарай жазып алу.",
            ),
            "a_demo": (
                "Демо-бейне түсіру",
                "Қорғауға арналған, прототиптің жұмысын көрсететін екі минуттық бейне.",
            ),
        },
        "messages": {
            "m_msg1": "Барлығына сәлем! Сауалнама дайын, сұрақтарын «Файлдар» бөліміне салдым. "
            "Қазірдің өзінде 42 жауап бар.",
            "m_msg2": "Бәсекелестерді салыстыруды аяқтадым. Үшеуінде де капучино 900-1300 теңге "
            "тұрады, сондықтан біз арзанырақ ұсына аламыз.",
            "m_msg3": "Деректерді тазалауды бастадым, диаграммалар жұмаға дейін дайын болады. "
            "Бірінші курс студенттерінен тағы жауап керек.",
            "m_msg4": "SWOT-талдау сәл кешігіп жатыр, демалыс күндері бітіремін.",
            "m_msg5": "Мадина диаграммаларды жіберген бойда баға бойынша нұсқа дайындаймын.",
            "a_msg1": "Талаптардың қысқаша жиынтығы дайын: ең үлкен мәселе: жаңа корпустағы "
            "аудиторияларды табу.",
            "a_msg2": "A және B корпустары бойынша карта деректері дайын, тек C қалды. "
            "Бүгін бітіремін.",
            "a_msg3": "Келесі аптадағы юзабилити-тестке бес ерікті таптым.",
            "a_msg4": "Керемет! Бейсенбіде қысқаша қоңырау шалып, прототипті бірге қарап шығайық.",
        },
        "labels": {
            "research": "Зерттеу",
            "analysis": "Талдау",
            "report": "Есеп",
            "urgent": "Шұғыл",
            "design": "Дизайн",
            "data": "Деректер",
            "testing": "Тестілеу",
        },
        "subtasks": {
            "m_interviews": (
                "Сұрақтар тізімін дайындау",
                "15 ерікті табу",
                "Сұхбаттарды өткізу",
                "Негізгі дәйексөздерді жазып алу",
            ),
            "m_slides": ("Слайдтардың құрылымын келісу", "Үлгі таңдау"),
            "a_prototype": ("Іздеу экраны", "Карта және маршрут экрандары", "Сабақ кестесі экраны"),
        },
        "comments": {
            "c_volunteers": "{me} өз тобымнан алты ерікті таптым. Олар сәрсенбі күні 15:00-ден "
            "кейін бос.",
            "c_room": "Керемет, рақмет! Сәрсенбіге 204-аудиторияны брондап қоямын.",
            "c_charts": "@madina_zh алғашқы диаграммаларды жібере аласың ба? Олар маған "
            "мүмкіндіктер бөлімі үшін керек.",
            "c_entrance": "C корпусында ресми жоспарда көрсетілмеген екінші кіреберіс бар. "
            "Оны бөлек жол етіп қостым.",
        },
        "polls": {
            "p_rehearsal": (
                "Презентацияның дайындық жаттығуын қай күні өткізген ыңғайлы?",
                ("Сейсенбіде сабақтан кейін", "Сәрсенбіде таңертең", "Бейсенбіде кешке"),
            ),
        },
        "meetings": {
            "mt_report": "Қорытынды есеп бойынша кездесу",
            "mt_walkthrough": "Прототипті бірге қарап шығу",
        },
        "notes": {
            "n_plan": (
                "Зерттеу жоспары",
                "## Мақсат\n"
                "Кампустағы кофехана өзін ақтай ма және онда не ұсынған дұрыс екенін анықтау.\n\n"
                "## Кезеңдер\n"
                "1. Онлайн сауалнама, кемінде 60 жауап\n"
                "2. Кампус маңындағы үш кофехананы салыстыру\n"
                "3. Кампуста 15 қысқа сұхбат\n"
                "4. SWOT-талдау, баға және мәзір\n"
                "5. Есеп пен презентация\n\n"
                "## Кім не істейді\n"
                "- Әйгерім: сауалнама\n"
                "- Нұрлан: бәсекелестер\n"
                "- Мадина: деректер мен диаграммалар\n"
                "- Арман: SWOT-талдау\n"
                "- София: баға және мәзір\n",
            ),
            "n_kickoff": (
                "Кездесу жазбалары: жобаның басталуы",
                "**Қатысқандар:** бүкіл топ\n\n"
                "## Шешімдер\n"
                "- Тек студенттерден сұраймыз, қызметкерлерді қоспаймыз\n"
                "- Барлық файлды жеке чатқа емес, «Файлдар» бөліміне саламыз\n"
                "- Әр бейсенбі сайын қысқа кездесу өткіземіз\n\n"
                "## Не істеу керек\n"
                "- Әйгерім дүйсенбіге дейін сауалнаманың алғашқы нұсқасын дайындайды\n"
                "- Нұрлан салыстыруға үш кофехана таңдайды\n"
                "- Әркім сауалнама сілтемесін өз тобының чатына жібереді\n",
            ),
            "n_findings": (
                "Сұхбат қорытындылары",
                "Біз бірінші курстың 12 студентімен сөйлестік.\n\n"
                "## Негізгі мәселелер\n"
                "- Жаңа корпустағы аудитория нөмірлері қабат нөмірлеріне сәйкес келмейді\n"
                "- Сабақ кестесінде аудитория көрсетілген, бірақ корпус көрсетілмеген\n"
                "- A және C корпустарының арасындағы төте жолды ешкім білмейді\n\n"
                "## Прототипке арналған идеялар\n"
                "- Бірінші экраннан бастап аудитория нөмірі бойынша іздеу\n"
                "- Бұрылыстардың суреттері бар маршрут\n"
                "- Кестедегі келесі сабақты ашатын түйме\n",
            ),
        },
        "files": {
            "survey": (
                "saualnama-suraqtary.md",
                "# Кампустағы кофе: сауалнама сұрақтары\n\n"
                "1. Апта ішінде кофені қаншалықты жиі сатып аласыз?\n"
                "2. Әдетте оны қайдан сатып аласыз?\n"
                "3. Бір кесе кофеге орта есеппен қанша төлейсіз?\n"
                "4. Сіз үшін ең маңыздысы не: баға, дәм, жылдамдық әлде отыратын орын ба?\n"
                "5. Бас корпустағы кофеханаға барар ма едіңіз?\n"
                "6. Қандай сусындарға жиі тапсырыс берер едіңіз?\n"
                "7. Капучино үшін ең көп дегенде қанша төлеуге дайынсыз?\n"
                "8. Қазіргі орындарда не жетіспейді?\n",
            )
        },
    },
}
