"""Template: a hackathon project built in a day or two."""

from app.templates_data import LabelDef, TaskDef, Template, Texts
from app.templates_data import TaskText as T

EN = Texts(
    name="Hackathon",
    description="From an idea to a working demo and a pitch in a couple of days: scope, "
    "prototype, integration and presentation to the jury.",
    labels={
        "idea": "Idea",
        "design": "Design",
        "development": "Development",
        "pitch": "Pitch",
    },
    tasks={
        "idea": T(
            "Choose the idea and the problem to solve",
            "Brainstorm for half an hour, then pick one problem with a clear user. Check "
            "that it fits the hackathon track and the judging criteria.",
        ),
        "scope": T(
            "Define the minimum demo",
            "Decide which single scenario must work on stage and cut everything else. "
            "Write down what you are deliberately not building.",
        ),
        "setup": T(
            "Set up the repository and the environment",
            "Make sure everyone can run the project and push code within the first hour.",
            (
                "Create the repository and give access to everyone",
                "Agree on the stack and the branches",
                "Deploy an empty app to check the pipeline",
            ),
        ),
        "design": T(
            "Sketch the key screens",
            "Draw the two or three screens of the main scenario on paper or in Figma. "
            "Beauty comes later, the flow comes first.",
        ),
        "backend": T(
            "Build the core logic and the API",
            "Implement only what the demo scenario needs. Use ready services and mock data "
            "wherever it saves time.",
        ),
        "frontend": T(
            "Build the interface of the main scenario",
            "Make the screens of the demo scenario and connect them to mock data until the "
            "API is ready.",
        ),
        "integrate": T(
            "Connect the parts and test the main scenario",
            "Join the interface and the API, then walk through the demo from start to "
            "finish several times and fix what breaks.",
        ),
        "demo": T(
            "Prepare the demo script and the test data",
            "Write the demo step by step, fill the app with believable data and record a "
            "backup video in case the network fails.",
        ),
        "pitch": T(
            "Prepare the pitch",
            "Make a short deck and rehearse it against the timer.",
            (
                "Problem and audience",
                "Solution and live demo",
                "What comes next and who is in the team",
            ),
        ),
        "submit": T(
            "Submit the project",
            "Fill in the submission form, attach the repository link, the deck and the "
            "video before the deadline.",
        ),
    },
    note_title="Hackathon: idea and plan",
    note="""# Hackathon: idea and plan

## Idea in one sentence
We help (whom) to (do what) with (how).

## Demo scenario
1.
2.
3.

## Roles
- **Backend**:
- **Frontend**:
- **Design**:
- **Pitch and demo**:

## Useful links
- Repository:
- Design mockups:
- Hackathon rules and judging criteria:
- Submission form:

## Not doing
List what we deliberately leave out so that we finish on time.

## Definition of done
- [ ] The main scenario works from start to finish
- [ ] The backup demo video is recorded
- [ ] The pitch fits into the time limit
- [ ] The project is submitted before the deadline
""",
)

RU = Texts(
    name="Хакатон",
    description="От идеи до работающего демо и питча за пару дней: рамки, прототип, "
    "интеграция и выступление перед жюри.",
    labels={
        "idea": "Идея",
        "design": "Дизайн",
        "development": "Разработка",
        "pitch": "Питч",
    },
    tasks={
        "idea": T(
            "Выбрать идею и проблему",
            "Устройте мозговой штурм на полчаса и выберите одну проблему с понятным "
            "пользователем. Проверьте, что она подходит под трек хакатона и критерии жюри.",
        ),
        "scope": T(
            "Определить минимальное демо",
            "Решите, какой один сценарий обязан работать на сцене, и уберите всё остальное. "
            "Запишите, что вы сознательно не делаете.",
        ),
        "setup": T(
            "Настроить репозиторий и окружение",
            "Добейтесь, чтобы в первый же час каждый мог запустить проект и отправить код.",
            (
                "Создать репозиторий и выдать всем доступ",
                "Договориться о стеке и ветках",
                "Развернуть пустое приложение, чтобы проверить сборку",
            ),
        ),
        "design": T(
            "Набросать ключевые экраны",
            "Нарисуйте два-три экрана основного сценария на бумаге или в Figma. Сначала "
            "логика, красота потом.",
        ),
        "backend": T(
            "Сделать основную логику и API",
            "Реализуйте только то, что нужно для демо-сценария. Используйте готовые сервисы "
            "и тестовые данные везде, где это экономит время.",
        ),
        "frontend": T(
            "Сделать интерфейс основного сценария",
            "Сверстайте экраны демо-сценария и подключите их к тестовым данным, пока API не готов.",
        ),
        "integrate": T(
            "Соединить части и проверить основной сценарий",
            "Подключите интерфейс к API, затем несколько раз пройдите демо от начала до "
            "конца и исправьте всё, что ломается.",
        ),
        "demo": T(
            "Подготовить сценарий демо и тестовые данные",
            "Распишите демо по шагам, наполните приложение правдоподобными данными и "
            "запишите резервное видео на случай проблем с сетью.",
        ),
        "pitch": T(
            "Подготовить питч",
            "Сделайте короткую презентацию и отрепетируйте её с таймером.",
            (
                "Проблема и аудитория",
                "Решение и живое демо",
                "Что дальше и кто в команде",
            ),
        ),
        "submit": T(
            "Сдать проект",
            "Заполните форму подачи, приложите ссылку на репозиторий, презентацию и видео "
            "до дедлайна.",
        ),
    },
    note_title="Хакатон: идея и план",
    note="""# Хакатон: идея и план

## Идея в одном предложении
Мы помогаем (кому) сделать (что) с помощью (чего).

## Сценарий демо
1.
2.
3.

## Роли
- **Бэкенд**:
- **Фронтенд**:
- **Дизайн**:
- **Питч и демо**:

## Полезные ссылки
- Репозиторий:
- Макеты:
- Правила хакатона и критерии жюри:
- Форма подачи:

## Чего мы не делаем
Перечислите, от чего мы сознательно отказываемся, чтобы успеть вовремя.

## Критерии готовности
- [ ] Основной сценарий работает от начала до конца
- [ ] Резервное видео с демо записано
- [ ] Питч укладывается в регламент
- [ ] Проект сдан до дедлайна
""",
)

KK = Texts(
    name="Хакатон",
    description="Бір-екі күнде идеядан жұмыс істейтін демоға және питчке дейін: жұмыс көлемі, "
    "прототип, біріктіру және қазылар алдында қорғау.",
    labels={
        "idea": "Идея",
        "design": "Дизайн",
        "development": "Әзірлеу",
        "pitch": "Питч",
    },
    tasks={
        "idea": T(
            "Идея мен шешетін мәселені таңдау",
            "Жарты сағат миға шабуыл жасап, пайдаланушысы анық бір мәселені таңдаңыз. Оның "
            "хакатон бағытына және қазылардың бағалау өлшемдеріне сай екенін тексеріңіз.",
        ),
        "scope": T(
            "Ең шағын демоны анықтау",
            "Сахнада міндетті түрде жұмыс істеуі керек бір сценарийді таңдап, қалғанын алып "
            "тастаңыз. Әдейі жасамайтын нәрселеріңізді жазып қойыңыз.",
        ),
        "setup": T(
            "Репозиторий мен жұмыс ортасын баптау",
            "Алғашқы сағаттың ішінде әркім жобаны іске қосып, кодын жібере алатын болсын.",
            (
                "Репозиторий ашып, бәріне рұқсат беру",
                "Технологиялар мен тармақтар туралы келісу",
                "Жинақтауды тексеру үшін бос қосымшаны серверге шығару",
            ),
        ),
        "design": T(
            "Негізгі экрандардың нобайын салу",
            "Басты сценарийдің екі-үш экранын қағазға немесе Figma-да сызыңыз. Алдымен "
            "логика, әдемілік кейін.",
        ),
        "backend": T(
            "Негізгі логика мен API жасау",
            "Тек демо сценарийіне қажет нәрсені ғана іске асырыңыз. Уақыт үнемдейтін "
            "жерде дайын сервистер мен сынақ деректерін қолданыңыз.",
        ),
        "frontend": T(
            "Басты сценарийдің интерфейсін жасау",
            "Демо сценарийінің экрандарын жасап, API дайын болғанша оларды сынақ "
            "деректеріне қосыңыз.",
        ),
        "integrate": T(
            "Бөліктерді біріктіріп, басты сценарийді тексеру",
            "Интерфейсті API-ге қосып, демоны басынан аяғына дейін бірнеше рет өтіп "
            "шығыңыз және бұзылған жерлерін түзетіңіз.",
        ),
        "demo": T(
            "Демо сценарийі мен сынақ деректерін дайындау",
            "Демоны қадам-қадаммен жазып, қосымшаны шынайы көрінетін деректермен "
            "толтырыңыз және желі істемей қалған жағдайға қосалқы бейнежазба түсіріңіз.",
        ),
        "pitch": T(
            "Питч дайындау",
            "Қысқа презентация жасап, оны таймермен пысықтаңыз.",
            (
                "Мәселе және аудитория",
                "Шешім және тікелей демо",
                "Әрі қарай не болады және командада кім бар",
            ),
        ),
        "submit": T(
            "Жобаны тапсыру",
            "Өтінім формасын толтырып, репозиторий сілтемесін, презентацияны және "
            "бейнежазбаны соңғы мерзімге дейін тіркеңіз.",
        ),
    },
    note_title="Хакатон: идея мен жоспар",
    note="""# Хакатон: идея мен жоспар

## Идея бір сөйлеммен
Біз (кімге) (нені) (не арқылы) жасауға көмектесеміз.

## Демо сценарийі
1.
2.
3.

## Рөлдер
- **Бэкенд**:
- **Фронтенд**:
- **Дизайн**:
- **Питч және демо**:

## Пайдалы сілтемелер
- Репозиторий:
- Дизайн макеттері:
- Хакатон ережелері мен бағалау өлшемдері:
- Өтінім формасы:

## Жасамайтын нәрселеріміз
Уақытында үлгеру үшін әдейі бас тартатын нәрселерді тізіп жазыңыз.

## Дайындық өлшемдері
- [ ] Басты сценарий басынан аяғына дейін жұмыс істейді
- [ ] Қосалқы демо бейнежазбасы түсірілді
- [ ] Питч регламентке сыяды
- [ ] Жоба соңғы мерзімге дейін тапсырылды
""",
)

TEMPLATE = Template(
    key="hackathon",
    icon="zap",
    duration_days=2,
    labels=(
        LabelDef("idea", "#f59e0b"),
        LabelDef("design", "#ec4899"),
        LabelDef("development", "#6366f1"),
        LabelDef("pitch", "#10b981"),
    ),
    tasks=(
        TaskDef("idea", "high", 0.08, 1.5, ("idea",)),
        TaskDef("scope", "high", 0.14, 1, ("idea",)),
        TaskDef("setup", "medium", 0.18, 1, ("development",)),
        TaskDef("design", "medium", 0.3, 2, ("design",)),
        TaskDef("backend", "high", 0.6, 8, ("development",)),
        TaskDef("frontend", "high", 0.65, 8, ("development", "design")),
        TaskDef("integrate", "high", 0.78, 3, ("development",)),
        TaskDef("demo", "medium", 0.86, 1.5, ("pitch",)),
        TaskDef("pitch", "high", 0.93, 2, ("pitch",)),
        TaskDef("submit", "high", 1.0, 0.5, ("pitch",)),
    ),
    texts={"en": EN, "ru": RU, "kk": KK},
)
