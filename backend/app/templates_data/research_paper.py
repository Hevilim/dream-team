"""Template: a research paper for a journal or a student conference."""

from app.templates_data import LabelDef, TaskDef, Template, Texts
from app.templates_data import TaskText as T

EN = Texts(
    name="Research paper",
    description="A paper for a journal or a student conference: research question, literature "
    "review, data, analysis, draft and submission.",
    labels={
        "literature": "Literature",
        "data": "Data",
        "writing": "Writing",
        "submission": "Submission",
    },
    tasks={
        "question": T(
            "Formulate the research question and hypothesis",
            "State what exactly you want to find out and why it matters. The question must "
            "be narrow enough to answer in one paper.",
        ),
        "literature": T(
            "Review the literature",
            "Find out what is already known and where the gap is that your paper fills.",
            (
                "Search Google Scholar, Scopus and the university library",
                "Select 20 to 30 key papers",
                "Write the literature review section",
            ),
        ),
        "method": T(
            "Design the methodology",
            "Choose the method, the sample and the tools, and describe them so that someone "
            "else could repeat the study.",
        ),
        "collect": T(
            "Collect the data",
            "Run the survey, experiment or measurements according to the methodology and "
            "keep the raw data in the shared folder.",
        ),
        "analysis": T(
            "Analyse the data",
            "Process the data and check whether the result supports the hypothesis.",
            ("Clean the data", "Run the analysis", "Prepare the figures and tables"),
        ),
        "draft": T(
            "Write the first full draft",
            "Put the paper together in the usual structure. It does not have to be perfect, "
            "it has to be complete.",
            ("Introduction", "Methods", "Results", "Discussion and conclusion"),
        ),
        "abstract": T(
            "Write the abstract, keywords and title",
            "Sum up the goal, method and main result in 150 to 250 words and pick 4 to 6 keywords.",
        ),
        "feedback": T(
            "Get feedback from the supervisor and co-authors",
            "Send the draft for comments and revise the text after the discussion.",
        ),
        "venue": T(
            "Choose the journal or conference and follow its template",
            "Check the scope, deadlines and fees, then format the paper and the references "
            "exactly as the author guidelines require.",
        ),
        "proofread": T(
            "Proofread the text and check the references",
            "Read the paper aloud, fix language mistakes and make sure every citation is in "
            "the reference list.",
        ),
        "submit": T(
            "Submit the paper",
            "Upload the manuscript and the supporting files, and save the confirmation of "
            "the submission.",
        ),
    },
    note_title="Research paper: plan and agreements",
    note="""# Research paper: plan and agreements

## Research question
What do we want to find out, and what is our hypothesis?

## Roles
- **Lead author**: structure of the paper and the final text
- **Literature**: search and review of sources
- **Data**: collection, cleaning and analysis
- **Contact with the supervisor**: sends drafts and gathers comments

## Useful links
- Author guidelines of the journal or conference:
- Folder with papers and notes:
- Raw data and analysis files:

## Definition of done
- [ ] The paper answers the research question
- [ ] Every figure and table is referred to in the text
- [ ] All citations are in the reference list
- [ ] The supervisor and all co-authors have approved the final version
- [ ] The paper is submitted and the confirmation is saved
""",
)

RU = Texts(
    name="Научная статья",
    description="Статья для журнала или студенческой конференции: исследовательский вопрос, "
    "обзор литературы, данные, анализ, черновик и подача.",
    labels={
        "literature": "Литература",
        "data": "Данные",
        "writing": "Текст",
        "submission": "Подача",
    },
    tasks={
        "question": T(
            "Сформулировать исследовательский вопрос и гипотезу",
            "Определите, что именно вы хотите выяснить и почему это важно. Вопрос должен "
            "быть достаточно узким, чтобы ответить на него в одной статье.",
        ),
        "literature": T(
            "Сделать обзор литературы",
            "Выясните, что уже известно и какой пробел закрывает ваша статья.",
            (
                "Поискать в Google Scholar, Scopus и библиотеке вуза",
                "Отобрать 20-30 ключевых статей",
                "Написать раздел с обзором литературы",
            ),
        ),
        "method": T(
            "Разработать методологию",
            "Выберите метод, выборку и инструменты и опишите их так, чтобы исследование "
            "можно было повторить.",
        ),
        "collect": T(
            "Собрать данные",
            "Проведите опрос, эксперимент или измерения по методологии и сохраните "
            "исходные данные в общей папке.",
        ),
        "analysis": T(
            "Проанализировать данные",
            "Обработайте данные и проверьте, подтверждает ли результат гипотезу.",
            ("Очистить данные", "Провести анализ", "Подготовить рисунки и таблицы"),
        ),
        "draft": T(
            "Написать первый полный черновик",
            "Соберите статью в привычной структуре. Она не обязана быть идеальной, она "
            "должна быть полной.",
            ("Введение", "Методы", "Результаты", "Обсуждение и выводы"),
        ),
        "abstract": T(
            "Написать аннотацию, ключевые слова и название",
            "Изложите цель, метод и главный результат в 150-250 словах и подберите 4-6 "
            "ключевых слов.",
        ),
        "feedback": T(
            "Получить замечания руководителя и соавторов",
            "Отправьте черновик на комментарии и доработайте текст после обсуждения.",
        ),
        "venue": T(
            "Выбрать журнал или конференцию и оформить статью по шаблону",
            "Проверьте тематику, сроки и взносы, затем оформите статью и список литературы "
            "строго по требованиям для авторов.",
        ),
        "proofread": T(
            "Вычитать текст и проверить ссылки",
            "Прочитайте статью вслух, исправьте языковые ошибки и убедитесь, что каждая "
            "ссылка есть в списке литературы.",
        ),
        "submit": T(
            "Подать статью",
            "Загрузите рукопись и сопроводительные файлы и сохраните подтверждение подачи.",
        ),
    },
    note_title="Научная статья: план и договорённости",
    note="""# Научная статья: план и договорённости

## Исследовательский вопрос
Что мы хотим выяснить и какова наша гипотеза?

## Роли
- **Основной автор**: структура статьи и итоговый текст
- **Литература**: поиск и обзор источников
- **Данные**: сбор, очистка и анализ
- **Связь с руководителем**: отправляет черновики и собирает замечания

## Полезные ссылки
- Требования журнала или конференции для авторов:
- Папка со статьями и конспектами:
- Исходные данные и файлы анализа:

## Критерии готовности
- [ ] Статья отвечает на исследовательский вопрос
- [ ] На каждый рисунок и таблицу есть ссылка в тексте
- [ ] Все цитируемые работы есть в списке литературы
- [ ] Руководитель и все соавторы одобрили итоговую версию
- [ ] Статья подана, подтверждение сохранено
""",
)

KK = Texts(
    name="Ғылыми мақала",
    description="Журналға немесе студенттік конференцияға арналған мақала: зерттеу сұрағы, "
    "әдебиетке шолу, деректер, талдау, қаралама нұсқа және жіберу.",
    labels={
        "literature": "Әдебиет",
        "data": "Деректер",
        "writing": "Мәтін",
        "submission": "Жіберу",
    },
    tasks={
        "question": T(
            "Зерттеу сұрағы мен болжамды тұжырымдау",
            "Нақты нені анықтағыңыз келетінін және оның неліктен маңызды екенін жазыңыз. "
            "Сұрақ бір мақалада жауап беруге болатындай тар болуы керек.",
        ),
        "literature": T(
            "Әдебиетке шолу жасау",
            "Бұл тақырыпта не белгілі екенін және мақалаңыз қандай олқылықты толтыратынын "
            "анықтаңыз.",
            (
                "Google Scholar, Scopus және университет кітапханасынан іздеу",
                "20-30 негізгі мақаланы іріктеу",
                "Әдебиетке шолу бөлімін жазу",
            ),
        ),
        "method": T(
            "Зерттеу әдістемесін әзірлеу",
            "Әдісті, іріктемені және құралдарды таңдап, зерттеуді басқа адам қайталай "
            "алатындай етіп сипаттаңыз.",
        ),
        "collect": T(
            "Деректерді жинау",
            "Әдістемеге сай сауалнама, тәжірибе немесе өлшеулер жүргізіп, бастапқы "
            "деректерді ортақ қалтада сақтаңыз.",
        ),
        "analysis": T(
            "Деректерді талдау",
            "Деректерді өңдеп, нәтиженің болжамды растайтынын тексеріңіз.",
            ("Деректерді тазалау", "Талдау жүргізу", "Суреттер мен кестелерді дайындау"),
        ),
        "draft": T(
            "Алғашқы толық қаралама нұсқаны жазу",
            "Мақаланы үйреншікті құрылым бойынша жинаңыз. Ол мінсіз болуға міндетті емес, "
            "бірақ толық болуы керек.",
            ("Кіріспе", "Әдістер", "Нәтижелер", "Талқылау және қорытынды"),
        ),
        "abstract": T(
            "Аннотация, түйін сөздер және тақырып жазу",
            "Мақсатты, әдісті және негізгі нәтижені 150-250 сөзбен баяндап, 4-6 түйін сөз "
            "таңдаңыз.",
        ),
        "feedback": T(
            "Жетекші мен бірлескен авторлардан пікір алу",
            "Қаралама нұсқаны пікір білдіруге жіберіп, талқылаудан кейін мәтінді жетілдіріңіз.",
        ),
        "venue": T(
            "Журнал немесе конференция таңдап, мақаланы үлгі бойынша рәсімдеу",
            "Тақырыптық бағытын, мерзімдерін және жарнасын тексеріңіз, содан кейін мақала "
            "мен әдебиеттер тізімін авторларға қойылатын талаптарға сай рәсімдеңіз.",
        ),
        "proofread": T(
            "Мәтінді оқып шығып, сілтемелерді тексеру",
            "Мақаланы дауыстап оқып, тілдік қателерді түзетіңіз және әр сілтеменің "
            "әдебиеттер тізімінде бар екеніне көз жеткізіңіз.",
        ),
        "submit": T(
            "Мақаланы жіберу",
            "Қолжазба мен ілеспе файлдарды жүктеп, жіберілгенін растайтын хабарды сақтап қойыңыз.",
        ),
    },
    note_title="Ғылыми мақала: жоспар мен келісімдер",
    note="""# Ғылыми мақала: жоспар мен келісімдер

## Зерттеу сұрағы
Біз нені анықтағымыз келеді және болжамымыз қандай?

## Рөлдер
- **Негізгі автор**: мақаланың құрылымы және соңғы мәтін
- **Әдебиет**: дереккөздерді іздеу және шолу
- **Деректер**: жинау, тазалау және талдау
- **Жетекшімен байланыс**: қаралама нұсқаларды жіберіп, ескертулерді жинайды

## Пайдалы сілтемелер
- Журналдың немесе конференцияның авторларға қоятын талаптары:
- Мақалалар мен конспектілер сақталған қалта:
- Бастапқы деректер мен талдау файлдары:

## Дайындық өлшемдері
- [ ] Мақала зерттеу сұрағына жауап береді
- [ ] Әр сурет пен кестеге мәтінде сілтеме бар
- [ ] Дәйексөз келтірілген барлық еңбек әдебиеттер тізімінде бар
- [ ] Жетекші мен барлық бірлескен автор соңғы нұсқаны мақұлдады
- [ ] Мақала жіберілді, растау хабары сақталды
""",
)

TEMPLATE = Template(
    key="research_paper",
    icon="file-text",
    duration_days=84,
    labels=(
        LabelDef("literature", "#8b5cf6"),
        LabelDef("data", "#0ea5e9"),
        LabelDef("writing", "#6366f1"),
        LabelDef("submission", "#10b981"),
    ),
    tasks=(
        TaskDef("question", "high", 0.06, 3, ("literature",)),
        TaskDef("literature", "high", 0.22, 14, ("literature",)),
        TaskDef("method", "high", 0.3, 6, ("data",)),
        TaskDef("collect", "high", 0.5, 20, ("data",)),
        TaskDef("analysis", "high", 0.62, 12, ("data",)),
        TaskDef("draft", "high", 0.76, 16, ("writing",)),
        TaskDef("abstract", "medium", 0.8, 2, ("writing",)),
        TaskDef("feedback", "medium", 0.88, 4, ("writing",)),
        TaskDef("venue", "medium", 0.93, 4, ("submission",)),
        TaskDef("proofread", "low", 0.97, 3, ("writing", "submission")),
        TaskDef("submit", "high", 1.0, 1, ("submission",)),
    ),
    texts={"en": EN, "ru": RU, "kk": KK},
)
