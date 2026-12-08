"""Template: coursework (term paper) written by a small team."""

from app.templates_data import LabelDef, TaskDef, Template, Texts
from app.templates_data import TaskText as T

EN = Texts(
    name="Coursework",
    description="A term paper from choosing the topic to the defence: sources, theory, "
    "practical part, formatting and slides.",
    labels={
        "research": "Research",
        "writing": "Writing",
        "formatting": "Formatting",
        "defence": "Defence",
    },
    tasks={
        "topic": T(
            "Agree on the topic and scope with the supervisor",
            "Word the topic, the goal and the research questions. Get the supervisor's "
            "approval in writing so nobody has to redo work later.",
        ),
        "outline": T(
            "Draw up the outline and split the chapters",
            "List the chapters and sections, estimate the page count of each and decide who "
            "writes what.",
        ),
        "sources": T(
            "Collect and review the sources",
            "Find books, articles and data on the topic and note the main ideas of each "
            "source right away.",
            (
                "Find 15 to 20 relevant sources",
                "Write a short summary of every source",
                "Start the reference list",
            ),
        ),
        "theory": T(
            "Write the theoretical chapter",
            "Describe the key concepts, existing approaches and what other authors have "
            "found. Every claim needs a reference.",
        ),
        "practice": T(
            "Carry out the practical part",
            "Do the calculation, experiment, survey or analysis the topic requires and "
            "describe the result.",
            ("Collect the data", "Analyse the data", "Describe the results with tables and charts"),
        ),
        "intro": T(
            "Write the introduction and the conclusion",
            "The introduction explains relevance, goal and tasks. The conclusion answers "
            "every task set in the introduction.",
        ),
        "review": T(
            "Send the draft to the supervisor and apply the feedback",
            "Put all chapters into one file, send it for review and fix every remark.",
        ),
        "formatting": T(
            "Format the paper to the university requirements",
            "Bring the text in line with the department's guidelines.",
            (
                "Title page and table of contents",
                "References and in-text citations",
                "Numbering of figures, tables and pages",
            ),
        ),
        "originality": T(
            "Check the originality of the text",
            "Run the paper through the plagiarism checker and rewrite the passages that "
            "lower the score.",
        ),
        "slides": T(
            "Prepare the slides and the defence speech",
            "Make 8 to 10 slides with the goal, method and results, and rehearse a talk of "
            "5 to 7 minutes.",
        ),
        "submit": T(
            "Submit the final version",
            "Print and bind the paper if required, upload the file to the university portal "
            "and confirm that the department has received it.",
        ),
    },
    note_title="Coursework: goals and agreements",
    note="""# Coursework: goals and agreements

## Goal
Describe in one or two sentences what the paper has to prove or produce.

## Roles
- **Coordinator**: keeps the deadlines and talks to the supervisor
- **Theory**: sources and the theoretical chapter
- **Practice**: data, calculations and results
- **Editor**: one style, formatting, reference list

## Useful links
- Department guidelines for formatting:
- Shared folder with sources:
- Draft of the paper:

## Definition of done
- [ ] The supervisor has approved the final text
- [ ] The originality score meets the department's requirement
- [ ] Formatting follows the guidelines
- [ ] Slides and speech are rehearsed
- [ ] The paper is submitted before the deadline
""",
)

RU = Texts(
    name="Курсовая работа",
    description="Курсовая от выбора темы до защиты: источники, теория, практическая часть, "
    "оформление и презентация.",
    labels={
        "research": "Исследование",
        "writing": "Текст",
        "formatting": "Оформление",
        "defence": "Защита",
    },
    tasks={
        "topic": T(
            "Согласовать тему и рамки работы с руководителем",
            "Сформулируйте тему, цель и исследовательские вопросы. Получите письменное "
            "согласие руководителя, чтобы потом ничего не переделывать.",
        ),
        "outline": T(
            "Составить план и распределить главы",
            "Перечислите главы и разделы, прикиньте объём каждой части и решите, кто что пишет.",
        ),
        "sources": T(
            "Собрать и изучить источники",
            "Найдите книги, статьи и данные по теме и сразу выписывайте основные идеи "
            "каждого источника.",
            (
                "Найти 15-20 подходящих источников",
                "Написать краткий конспект каждого источника",
                "Начать список литературы",
            ),
        ),
        "theory": T(
            "Написать теоретическую главу",
            "Опишите ключевые понятия, существующие подходы и выводы других авторов. "
            "К каждому утверждению нужна ссылка.",
        ),
        "practice": T(
            "Выполнить практическую часть",
            "Проведите расчёт, эксперимент, опрос или анализ, которого требует тема, и "
            "опишите результат.",
            (
                "Собрать данные",
                "Проанализировать данные",
                "Описать результаты в таблицах и графиках",
            ),
        ),
        "intro": T(
            "Написать введение и заключение",
            "Во введении объясните актуальность, цель и задачи. Заключение должно отвечать "
            "на каждую задачу из введения.",
        ),
        "review": T(
            "Отправить черновик руководителю и внести правки",
            "Соберите все главы в один файл, отправьте на проверку и исправьте каждое замечание.",
        ),
        "formatting": T(
            "Оформить работу по требованиям вуза",
            "Приведите текст в соответствие с методическими указаниями кафедры.",
            (
                "Титульный лист и содержание",
                "Список литературы и ссылки в тексте",
                "Нумерация рисунков, таблиц и страниц",
            ),
        ),
        "originality": T(
            "Проверить текст на оригинальность",
            "Проверьте работу в системе антиплагиата и перепишите фрагменты, которые "
            "снижают процент.",
        ),
        "slides": T(
            "Подготовить презентацию и речь для защиты",
            "Сделайте 8-10 слайдов с целью, методом и результатами и отрепетируйте "
            "выступление на 5-7 минут.",
        ),
        "submit": T(
            "Сдать итоговую версию",
            "Распечатайте и сшейте работу, если это требуется, загрузите файл на портал "
            "вуза и убедитесь, что кафедра её получила.",
        ),
    },
    note_title="Курсовая: цели и договорённости",
    note="""# Курсовая: цели и договорённости

## Цель
Опишите в одном-двух предложениях, что работа должна доказать или дать на выходе.

## Роли
- **Координатор**: следит за сроками и общается с руководителем
- **Теория**: источники и теоретическая глава
- **Практика**: данные, расчёты и результаты
- **Редактор**: единый стиль, оформление, список литературы

## Полезные ссылки
- Методические указания кафедры по оформлению:
- Общая папка с источниками:
- Черновик работы:

## Критерии готовности
- [ ] Руководитель одобрил итоговый текст
- [ ] Процент оригинальности соответствует требованию кафедры
- [ ] Оформление соответствует методическим указаниям
- [ ] Презентация и речь отрепетированы
- [ ] Работа сдана до дедлайна
""",
)

KK = Texts(
    name="Курстық жұмыс",
    description="Тақырып таңдаудан қорғауға дейінгі курстық жұмыс: дереккөздер, теория, "
    "практикалық бөлім, рәсімдеу және презентация.",
    labels={
        "research": "Зерттеу",
        "writing": "Мәтін",
        "formatting": "Рәсімдеу",
        "defence": "Қорғау",
    },
    tasks={
        "topic": T(
            "Тақырып пен жұмыс көлемін жетекшімен келісу",
            "Тақырыпты, мақсатты және зерттеу сұрақтарын нақтылаңыз. Кейін қайта жасамас "
            "үшін жетекшінің келісімін жазбаша алыңыз.",
        ),
        "outline": T(
            "Жоспар құрып, тарауларды бөлісу",
            "Тараулар мен бөлімдерді тізіп, әр бөліктің көлемін шамалаңыз және кім нені "
            "жазатынын шешіңіз.",
        ),
        "sources": T(
            "Дереккөздерді жинап, зерделеу",
            "Тақырып бойынша кітаптар, мақалалар мен деректерді тауып, әр дереккөздің "
            "негізгі ойларын бірден жазып отырыңыз.",
            (
                "Тақырыпқа сай 15-20 дереккөз табу",
                "Әр дереккөзге қысқаша конспект жазу",
                "Әдебиеттер тізімін бастау",
            ),
        ),
        "theory": T(
            "Теориялық тарауды жазу",
            "Негізгі ұғымдарды, қолданыстағы тәсілдерді және басқа авторлардың "
            "тұжырымдарын сипаттаңыз. Әр тұжырымға сілтеме қажет.",
        ),
        "practice": T(
            "Практикалық бөлімді орындау",
            "Тақырып талап ететін есептеуді, тәжірибені, сауалнаманы немесе талдауды "
            "жүргізіп, нәтижесін сипаттаңыз.",
            (
                "Деректерді жинау",
                "Деректерді талдау",
                "Нәтижелерді кесте және график түрінде сипаттау",
            ),
        ),
        "intro": T(
            "Кіріспе мен қорытындыны жазу",
            "Кіріспеде өзектілікті, мақсат пен міндеттерді түсіндіріңіз. Қорытынды "
            "кіріспедегі әр міндетке жауап беруі керек.",
        ),
        "review": T(
            "Қаралама нұсқаны жетекшіге жіберіп, түзетулер енгізу",
            "Барлық тарауды бір файлға жинап, тексеруге жіберіңіз және әр ескертуді түзетіңіз.",
        ),
        "formatting": T(
            "Жұмысты университет талаптарына сай рәсімдеу",
            "Мәтінді кафедраның әдістемелік нұсқауларына сәйкес келтіріңіз.",
            (
                "Титул парағы мен мазмұны",
                "Әдебиеттер тізімі мен мәтіндегі сілтемелер",
                "Суреттерді, кестелерді және беттерді нөмірлеу",
            ),
        ),
        "originality": T(
            "Мәтіннің түпнұсқалығын тексеру",
            "Жұмысты антиплагиат жүйесінен өткізіп, пайызды төмендететін үзінділерді қайта "
            "жазыңыз.",
        ),
        "slides": T(
            "Қорғауға презентация мен сөз дайындау",
            "Мақсат, әдіс және нәтижелер көрсетілген 8-10 слайд жасап, 5-7 минуттық "
            "баяндаманы пысықтап шығыңыз.",
        ),
        "submit": T(
            "Соңғы нұсқаны тапсыру",
            "Қажет болса, жұмысты басып шығарып, түптеңіз, файлды университет порталына "
            "жүктеңіз және кафедраның қабылдағанына көз жеткізіңіз.",
        ),
    },
    note_title="Курстық жұмыс: мақсаттар мен келісімдер",
    note="""# Курстық жұмыс: мақсаттар мен келісімдер

## Мақсат
Жұмыс нені дәлелдеуі немесе қандай нәтиже беруі керек екенін бір-екі сөйлеммен жазыңыз.

## Рөлдер
- **Үйлестіруші**: мерзімдерді қадағалайды және жетекшімен байланысады
- **Теория**: дереккөздер мен теориялық тарау
- **Практика**: деректер, есептеулер және нәтижелер
- **Редактор**: бірыңғай стиль, рәсімдеу, әдебиеттер тізімі

## Пайдалы сілтемелер
- Кафедраның рәсімдеу жөніндегі әдістемелік нұсқаулары:
- Дереккөздер сақталған ортақ қалта:
- Жұмыстың қаралама нұсқасы:

## Дайындық өлшемдері
- [ ] Жетекші соңғы мәтінді мақұлдады
- [ ] Түпнұсқалық пайызы кафедра талабына сай
- [ ] Рәсімдеу әдістемелік нұсқауларға сәйкес
- [ ] Презентация мен сөз пысықталды
- [ ] Жұмыс белгіленген мерзімге дейін тапсырылды
""",
)

TEMPLATE = Template(
    key="coursework",
    icon="book-open",
    duration_days=56,
    labels=(
        LabelDef("research", "#0ea5e9"),
        LabelDef("writing", "#6366f1"),
        LabelDef("formatting", "#f59e0b"),
        LabelDef("defence", "#10b981"),
    ),
    tasks=(
        TaskDef("topic", "high", 0.07, 2, ("research",)),
        TaskDef("outline", "high", 0.14, 3, ("writing",)),
        TaskDef("sources", "medium", 0.3, 10, ("research",)),
        TaskDef("theory", "high", 0.45, 12, ("writing",)),
        TaskDef("practice", "high", 0.62, 16, ("research",)),
        TaskDef("intro", "medium", 0.72, 4, ("writing",)),
        TaskDef("review", "high", 0.8, 5, ("writing",)),
        TaskDef("formatting", "medium", 0.88, 4, ("formatting",)),
        TaskDef("originality", "medium", 0.92, 2, ("formatting",)),
        TaskDef("slides", "medium", 0.97, 5, ("defence",)),
        TaskDef("submit", "high", 1.0, 1, ("defence",)),
    ),
    texts={"en": EN, "ru": RU, "kk": KK},
)
