"""Template: a group presentation for a seminar or a course."""

from app.templates_data import LabelDef, TaskDef, Template, Texts
from app.templates_data import TaskText as T

EN = Texts(
    name="Group presentation",
    description="A team talk for a seminar: split the topic, gather material, make the slides "
    "in one style and rehearse together.",
    labels={"content": "Content", "design": "Slides", "rehearsal": "Rehearsal"},
    tasks={
        "brief": T(
            "Clarify the assignment and the grading criteria",
            "Find out the time limit, the required format and what the teacher will grade, "
            "and write it down in the project note.",
        ),
        "roles": T(
            "Split the topic into parts and assign speakers",
            "Divide the talk into logical parts so that everyone presents and the parts are "
            "about equal.",
        ),
        "research": T(
            "Gather material for every part",
            "Each speaker collects facts, examples and figures for their part and saves the "
            "sources.",
        ),
        "storyline": T(
            "Build the storyline and the slide plan",
            "Agree on the main message, the order of the parts and what goes on each slide "
            "before anyone opens the editor.",
        ),
        "slides": T(
            "Make the slides in one style",
            "Put everything into a single deck that looks like one person made it.",
            (
                "Choose the template, fonts and colours",
                "Make the slides for every part",
                "Add charts and images with their sources",
            ),
        ),
        "notes": T(
            "Write the speaker notes",
            "Write short notes for every slide: what to say, not what is already written on it.",
        ),
        "rehearsal": T(
            "Rehearse together with a timer",
            "Go through the whole talk at least twice, the second time without stopping.",
            (
                "Time every part",
                "Practise the handovers between speakers",
                "Prepare answers to likely questions",
            ),
        ),
        "tech": T(
            "Check the equipment and make a backup",
            "Test the projector, the clicker and the sound in the room, and keep a copy of "
            "the deck as a PDF and on a flash drive.",
        ),
        "present": T(
            "Give the presentation",
            "Arrive 15 minutes early, present, answer the questions and write down the "
            "feedback from the teacher.",
        ),
    },
    note_title="Presentation: plan and roles",
    note="""# Presentation: plan and roles

## Goal
Which one idea should the audience remember after our talk?

## Format
- Time limit:
- Date and room:
- Grading criteria:

## Parts and speakers
1. Opening and the problem:
2. Main part:
3. Examples and figures:
4. Conclusions and questions:

## Useful links
- Shared deck:
- Folder with materials and sources:

## Definition of done
- [ ] The talk fits into the time limit
- [ ] All slides share one style and have no typos
- [ ] Everyone has rehearsed their part aloud
- [ ] The deck opens on the computer in the room, a backup copy exists
""",
)

RU = Texts(
    name="Групповая презентация",
    description="Командное выступление на семинаре: разделить тему, собрать материал, сделать "
    "слайды в едином стиле и отрепетировать вместе.",
    labels={"content": "Содержание", "design": "Слайды", "rehearsal": "Репетиция"},
    tasks={
        "brief": T(
            "Уточнить задание и критерии оценки",
            "Узнайте регламент, требуемый формат и то, что будет оценивать преподаватель, и "
            "запишите это в заметку проекта.",
        ),
        "roles": T(
            "Разделить тему на части и назначить выступающих",
            "Разбейте доклад на логические части так, чтобы выступал каждый, а части были "
            "примерно равными.",
        ),
        "research": T(
            "Собрать материал по каждой части",
            "Каждый выступающий собирает факты, примеры и цифры для своей части и сохраняет "
            "источники.",
        ),
        "storyline": T(
            "Выстроить логику выступления и план слайдов",
            "Договоритесь о главной мысли, порядке частей и содержании каждого слайда до "
            "того, как кто-то откроет редактор.",
        ),
        "slides": T(
            "Сделать слайды в едином стиле",
            "Соберите всё в одну презентацию, которая выглядит так, будто её делал один человек.",
            (
                "Выбрать шаблон, шрифты и цвета",
                "Сделать слайды для каждой части",
                "Добавить графики и изображения с источниками",
            ),
        ),
        "notes": T(
            "Написать заметки докладчика",
            "Напишите короткие заметки к каждому слайду: что сказать, а не то, что на нём "
            "уже написано.",
        ),
        "rehearsal": T(
            "Отрепетировать вместе с таймером",
            "Пройдите всё выступление минимум дважды, второй раз без остановок.",
            (
                "Засечь время каждой части",
                "Отработать переходы между выступающими",
                "Подготовить ответы на вероятные вопросы",
            ),
        ),
        "tech": T(
            "Проверить технику и сделать резервную копию",
            "Проверьте проектор, кликер и звук в аудитории и сохраните копию презентации в "
            "PDF и на флешке.",
        ),
        "present": T(
            "Выступить с презентацией",
            "Придите за 15 минут до начала, выступите, ответьте на вопросы и запишите "
            "замечания преподавателя.",
        ),
    },
    note_title="Презентация: план и роли",
    note="""# Презентация: план и роли

## Цель
Какую одну мысль слушатели должны запомнить после нашего выступления?

## Формат
- Регламент:
- Дата и аудитория:
- Критерии оценки:

## Части и выступающие
1. Вступление и проблема:
2. Основная часть:
3. Примеры и цифры:
4. Выводы и вопросы:

## Полезные ссылки
- Общая презентация:
- Папка с материалами и источниками:

## Критерии готовности
- [ ] Выступление укладывается в регламент
- [ ] Все слайды в едином стиле и без опечаток
- [ ] Каждый отрепетировал свою часть вслух
- [ ] Презентация открывается на компьютере в аудитории, есть резервная копия
""",
)

KK = Texts(
    name="Топтық презентация",
    description="Семинардағы командалық баяндама: тақырыпты бөлісу, материал жинау, "
    "слайдтарды бір стильде жасау және бірге дайындалу.",
    labels={"content": "Мазмұн", "design": "Слайдтар", "rehearsal": "Дайындық"},
    tasks={
        "brief": T(
            "Тапсырма мен бағалау өлшемдерін нақтылау",
            "Уақыт регламентін, талап етілетін форматты және оқытушының нені бағалайтынын "
            "біліп, жоба жазбасына түртіп қойыңыз.",
        ),
        "roles": T(
            "Тақырыпты бөліктерге бөліп, баяндамашыларды белгілеу",
            "Баяндаманы логикалық бөліктерге бөліңіз: әркім сөз сөйлейтін және бөліктер "
            "шамамен тең болатындай болсын.",
        ),
        "research": T(
            "Әр бөлікке материал жинау",
            "Әр баяндамашы өз бөлігіне дәйектер, мысалдар мен сандар жинап, дереккөздерін "
            "сақтайды.",
        ),
        "storyline": T(
            "Баяндаманың желісі мен слайдтар жоспарын құру",
            "Редакторды ашпас бұрын негізгі ой, бөліктердің реті және әр слайдтың мазмұны "
            "туралы келісіп алыңыз.",
        ),
        "slides": T(
            "Слайдтарды бір стильде жасау",
            "Барлығын бір адам жасағандай көрінетін бір презентацияға жинаңыз.",
            (
                "Үлгіні, қаріптерді және түстерді таңдау",
                "Әр бөлікке слайдтар жасау",
                "Графиктер мен суреттерді дереккөзін көрсетіп қосу",
            ),
        ),
        "notes": T(
            "Баяндамашыға арналған жазбаларды дайындау",
            "Әр слайдқа қысқа жазба жазыңыз: слайдта жазылғанды емес, айтатын сөзіңізді.",
        ),
        "rehearsal": T(
            "Таймермен бірге дайындалу",
            "Бүкіл баяндаманы кемінде екі рет айтып шығыңыз, екінші рет тоқтамай.",
            (
                "Әр бөліктің уақытын өлшеу",
                "Баяндамашылар арасындағы сөз кезегін пысықтау",
                "Қойылуы мүмкін сұрақтарға жауап дайындау",
            ),
        ),
        "tech": T(
            "Техниканы тексеріп, сақтық көшірме жасау",
            "Аудиториядағы проекторды, кликерді және дыбысты тексеріп, презентацияның "
            "көшірмесін PDF түрінде және флешкада сақтаңыз.",
        ),
        "present": T(
            "Презентацияны қорғау",
            "Басталуына 15 минут қалғанда келіп, баяндама жасаңыз, сұрақтарға жауап беріңіз "
            "және оқытушының ескертулерін жазып алыңыз.",
        ),
    },
    note_title="Презентация: жоспар мен рөлдер",
    note="""# Презентация: жоспар мен рөлдер

## Мақсат
Баяндамамыздан кейін тыңдаушылардың есінде қандай бір ой қалуы керек?

## Формат
- Уақыт регламенті:
- Күні мен аудиториясы:
- Бағалау өлшемдері:

## Бөліктер мен баяндамашылар
1. Кіріспе және мәселе:
2. Негізгі бөлім:
3. Мысалдар мен сандар:
4. Қорытынды және сұрақтар:

## Пайдалы сілтемелер
- Ортақ презентация:
- Материалдар мен дереккөздер қалтасы:

## Дайындық өлшемдері
- [ ] Баяндама регламентке сыяды
- [ ] Барлық слайд бір стильде және қатесіз
- [ ] Әркім өз бөлігін дауыстап айтып, пысықтады
- [ ] Презентация аудиториядағы компьютерде ашылады, сақтық көшірмесі бар
""",
)

TEMPLATE = Template(
    key="group_presentation",
    icon="presentation",
    duration_days=14,
    labels=(
        LabelDef("content", "#6366f1"),
        LabelDef("design", "#ec4899"),
        LabelDef("rehearsal", "#10b981"),
    ),
    tasks=(
        TaskDef("brief", "high", 0.08, 1, ("content",)),
        TaskDef("roles", "high", 0.15, 1, ("content",)),
        TaskDef("research", "medium", 0.4, 6, ("content",)),
        TaskDef("storyline", "high", 0.5, 2, ("content",)),
        TaskDef("slides", "medium", 0.7, 6, ("design",)),
        TaskDef("notes", "medium", 0.78, 3, ("content",)),
        TaskDef("rehearsal", "high", 0.9, 2, ("rehearsal",)),
        TaskDef("tech", "low", 0.96, 1, ("rehearsal",)),
        TaskDef("present", "high", 1.0, 1, ("rehearsal",)),
    ),
    texts={"en": EN, "ru": RU, "kk": KK},
)
