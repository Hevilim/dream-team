"""Template: a semester-long software project (web or mobile application)."""

from app.templates_data import LabelDef, TaskDef, Template, Texts
from app.templates_data import TaskText as T

EN = Texts(
    name="Software project",
    description="A team application over a semester: requirements, architecture, backend, "
    "frontend, testing, deployment and the final demo.",
    labels={
        "analysis": "Analysis",
        "design": "Design",
        "backend": "Backend",
        "frontend": "Frontend",
        "testing": "Testing",
    },
    tasks={
        "requirements": T(
            "Gather the requirements and write user stories",
            "Describe who the users are and what they need to do in the app. Agree on the "
            "list of features for the first version.",
            (
                "Describe the user roles",
                "Write the user stories",
                "Mark what is in the first version and what is postponed",
            ),
        ),
        "architecture": T(
            "Choose the architecture and the technology stack",
            "Decide how the system is split into parts, which languages, frameworks and "
            "database you use, and write down why.",
        ),
        "repository": T(
            "Set up the repository, CI and code conventions",
            "Prepare the ground so that the whole team works in the same way.",
            (
                "Repository, branches and review rules",
                "Linter and formatter",
                "CI that runs the tests on every push",
            ),
        ),
        "prototype": T(
            "Design the interface prototype",
            "Draw the main screens and the transitions between them, and show the "
            "prototype to a few potential users.",
        ),
        "data_model": T(
            "Design the data model",
            "Define the entities, their fields and relations, and create the first "
            "database migration.",
        ),
        "auth": T(
            "Implement registration and login",
            "Users can sign up, log in and log out; passwords are stored only as hashes "
            "and private pages are closed to guests.",
        ),
        "api": T(
            "Implement the core API",
            "Build the endpoints for the main features with validation, access checks and "
            "clear error messages.",
        ),
        "screens": T(
            "Implement the main screens",
            "Build the screens from the prototype, including loading, empty and error states.",
        ),
        "integration": T(
            "Connect the frontend to the backend",
            "Replace mock data with real requests and walk through every user story from "
            "start to finish.",
        ),
        "tests": T(
            "Write the tests",
            "Cover what would hurt most if it broke.",
            (
                "Unit tests for the business logic",
                "API tests for the main endpoints",
                "A manual checklist for the main scenarios",
            ),
        ),
        "deploy": T(
            "Deploy the application to a server",
            "Set up the server, the database, the domain and HTTPS, and describe how to "
            "release a new version.",
        ),
        "docs": T(
            "Write the documentation",
            "Prepare the README with the setup steps, a short user guide and the "
            "architecture overview for the report.",
        ),
        "demo": T(
            "Prepare the demo and the final presentation",
            "Fill the app with demo data, rehearse the live demo and make slides about the "
            "problem, the solution and each member's contribution.",
        ),
    },
    note_title="Project: goals, stack and agreements",
    note="""# Project: goals, stack and agreements

## Goal
Which problem does the application solve, and for whom?

## First version
List the features without which the product makes no sense.

## Roles
- **Team lead**: plan, deadlines and code review
- **Backend**: API, database and deployment
- **Frontend**: interface and integration with the API
- **Design and testing**: prototype, test cases and demo data

## Working agreements
- One task is one branch and one pull request
- Nobody merges their own code without a review
- The main branch always builds and passes the tests

## Useful links
- Repository:
- Prototype:
- API documentation:
- Deployed application:

## Definition of done
- [ ] The feature works on the server, not only on a laptop
- [ ] The code has passed a review and the tests
- [ ] Errors and empty states are handled
- [ ] The README describes how to run the project
""",
)

RU = Texts(
    name="Программный проект",
    description="Командное приложение за семестр: требования, архитектура, бэкенд, фронтенд, "
    "тестирование, развёртывание и итоговое демо.",
    labels={
        "analysis": "Анализ",
        "design": "Дизайн",
        "backend": "Бэкенд",
        "frontend": "Фронтенд",
        "testing": "Тестирование",
    },
    tasks={
        "requirements": T(
            "Собрать требования и написать пользовательские истории",
            "Опишите, кто пользователи и что им нужно делать в приложении. Согласуйте "
            "список функций первой версии.",
            (
                "Описать роли пользователей",
                "Написать пользовательские истории",
                "Отметить, что входит в первую версию, а что отложено",
            ),
        ),
        "architecture": T(
            "Выбрать архитектуру и стек технологий",
            "Решите, на какие части делится система, какие языки, фреймворки и базу данных "
            "вы используете, и запишите почему.",
        ),
        "repository": T(
            "Настроить репозиторий, CI и правила оформления кода",
            "Подготовьте основу, чтобы вся команда работала одинаково.",
            (
                "Репозиторий, ветки и правила ревью",
                "Линтер и форматтер",
                "CI, который запускает тесты при каждой отправке кода",
            ),
        ),
        "prototype": T(
            "Спроектировать прототип интерфейса",
            "Нарисуйте основные экраны и переходы между ними и покажите прототип "
            "нескольким потенциальным пользователям.",
        ),
        "data_model": T(
            "Спроектировать модель данных",
            "Определите сущности, их поля и связи и создайте первую миграцию базы данных.",
        ),
        "auth": T(
            "Реализовать регистрацию и вход",
            "Пользователь может зарегистрироваться, войти и выйти; пароли хранятся только "
            "в виде хешей, а закрытые страницы недоступны гостям.",
        ),
        "api": T(
            "Реализовать основной API",
            "Сделайте эндпоинты основных функций с валидацией, проверкой прав и понятными "
            "сообщениями об ошибках.",
        ),
        "screens": T(
            "Реализовать основные экраны",
            "Сверстайте экраны по прототипу, включая состояния загрузки, пустого списка и ошибки.",
        ),
        "integration": T(
            "Подключить фронтенд к бэкенду",
            "Замените тестовые данные настоящими запросами и пройдите каждую "
            "пользовательскую историю от начала до конца.",
        ),
        "tests": T(
            "Написать тесты",
            "Покройте то, поломка чего обойдётся дороже всего.",
            (
                "Модульные тесты бизнес-логики",
                "Тесты API для основных эндпоинтов",
                "Чек-лист ручной проверки основных сценариев",
            ),
        ),
        "deploy": T(
            "Развернуть приложение на сервере",
            "Настройте сервер, базу данных, домен и HTTPS и опишите, как выпускать новую версию.",
        ),
        "docs": T(
            "Написать документацию",
            "Подготовьте README с инструкцией по запуску, краткое руководство пользователя "
            "и описание архитектуры для отчёта.",
        ),
        "demo": T(
            "Подготовить демо и итоговую презентацию",
            "Наполните приложение демо-данными, отрепетируйте живой показ и сделайте "
            "слайды о проблеме, решении и вкладе каждого участника.",
        ),
    },
    note_title="Проект: цели, стек и договорённости",
    note="""# Проект: цели, стек и договорённости

## Цель
Какую проблему решает приложение и для кого?

## Первая версия
Перечислите функции, без которых продукт не имеет смысла.

## Роли
- **Тимлид**: план, сроки и ревью кода
- **Бэкенд**: API, база данных и развёртывание
- **Фронтенд**: интерфейс и интеграция с API
- **Дизайн и тестирование**: прототип, тест-кейсы и демо-данные

## Правила работы
- Одна задача: одна ветка и один пул-реквест
- Никто не сливает свой код без ревью
- Основная ветка всегда собирается и проходит тесты

## Полезные ссылки
- Репозиторий:
- Прототип:
- Документация API:
- Развёрнутое приложение:

## Критерии готовности
- [ ] Функция работает на сервере, а не только на ноутбуке
- [ ] Код прошёл ревью и тесты
- [ ] Ошибки и пустые состояния обработаны
- [ ] В README описано, как запустить проект
""",
)

KK = Texts(
    name="Бағдарламалық жоба",
    description="Бір семестрде командамен жасалатын қосымша: талаптар, архитектура, бэкенд, "
    "фронтенд, тестілеу, серверге орналастыру және қорытынды демо.",
    labels={
        "analysis": "Талдау",
        "design": "Дизайн",
        "backend": "Бэкенд",
        "frontend": "Фронтенд",
        "testing": "Тестілеу",
    },
    tasks={
        "requirements": T(
            "Талаптарды жинап, пайдаланушы оқиғаларын жазу",
            "Пайдаланушылар кім екенін және олар қосымшада не істеуі керек екенін "
            "сипаттаңыз. Бірінші нұсқаның функциялар тізімін келісіп алыңыз.",
            (
                "Пайдаланушы рөлдерін сипаттау",
                "Пайдаланушы оқиғаларын жазу",
                "Бірінші нұсқаға не кіретінін, не кейінге қалатынын белгілеу",
            ),
        ),
        "architecture": T(
            "Архитектура мен технологиялар жиынтығын таңдау",
            "Жүйе қандай бөліктерге бөлінетінін, қандай тілдер, фреймворктер және "
            "дерекқор қолданылатынын шешіп, себебін жазып қойыңыз.",
        ),
        "repository": T(
            "Репозиторийді, CI-ды және код жазу ережелерін баптау",
            "Бүкіл команда бірдей тәсілмен жұмыс істеуі үшін негіз дайындаңыз.",
            (
                "Репозиторий, тармақтар және код тексеру ережелері",
                "Линтер мен форматтер",
                "Код жіберілген сайын тесттерді іске қосатын CI",
            ),
        ),
        "prototype": T(
            "Интерфейс прототипін жобалау",
            "Негізгі экрандар мен олардың арасындағы өтулерді сызып, прототипті бірнеше "
            "әлеуетті пайдаланушыға көрсетіңіз.",
        ),
        "data_model": T(
            "Деректер моделін жобалау",
            "Нысандарды, олардың өрістері мен байланыстарын анықтап, дерекқордың алғашқы "
            "миграциясын жасаңыз.",
        ),
        "auth": T(
            "Тіркелу мен кіруді іске асыру",
            "Пайдаланушы тіркеле, жүйеге кіре және шыға алады; құпиясөздер тек хеш "
            "түрінде сақталады, ал жабық беттер қонақтарға ашылмайды.",
        ),
        "api": T(
            "Негізгі API-ді іске асыру",
            "Негізгі функциялардың эндпоинттерін валидациямен, қол жеткізу құқығын "
            "тексерумен және түсінікті қате хабарларымен жасаңыз.",
        ),
        "screens": T(
            "Негізгі экрандарды іске асыру",
            "Экрандарды прототип бойынша жасаңыз, жүктелу, бос тізім және қате күйлерін "
            "де ұмытпаңыз.",
        ),
        "integration": T(
            "Фронтендті бэкендке қосу",
            "Сынақ деректерін нақты сұраныстармен ауыстырып, әр пайдаланушы оқиғасын "
            "басынан аяғына дейін өтіп шығыңыз.",
        ),
        "tests": T(
            "Тесттер жазу",
            "Бұзылса ең көп зиян келтіретін жерлерді тестпен қамтыңыз.",
            (
                "Бизнес-логикаға арналған модульдік тесттер",
                "Негізгі эндпоинттерге арналған API тесттері",
                "Негізгі сценарийлерді қолмен тексеруге арналған чек-лист",
            ),
        ),
        "deploy": T(
            "Қосымшаны серверге орналастыру",
            "Серверді, дерекқорды, доменді және HTTPS-ті баптап, жаңа нұсқаны қалай "
            "шығару керегін сипаттаңыз.",
        ),
        "docs": T(
            "Құжаттама жазу",
            "Іске қосу нұсқаулығы бар README, қысқаша пайдаланушы нұсқаулығын және есепке "
            "арналған архитектура сипаттамасын дайындаңыз.",
        ),
        "demo": T(
            "Демо мен қорытынды презентацияны дайындау",
            "Қосымшаны демо деректермен толтырып, тікелей көрсетуді пысықтаңыз және "
            "мәселе, шешім мен әр қатысушының үлесі туралы слайдтар жасаңыз.",
        ),
    },
    note_title="Жоба: мақсаттар, технологиялар және келісімдер",
    note="""# Жоба: мақсаттар, технологиялар және келісімдер

## Мақсат
Қосымша қандай мәселені шешеді және кімге арналған?

## Бірінші нұсқа
Оларсыз өнімнің мәні болмайтын функцияларды тізіп жазыңыз.

## Рөлдер
- **Тимлид**: жоспар, мерзімдер және кодты тексеру
- **Бэкенд**: API, дерекқор және серверге орналастыру
- **Фронтенд**: интерфейс және API-мен біріктіру
- **Дизайн және тестілеу**: прототип, тест-кейстер және демо деректер

## Жұмыс ережелері
- Бір тапсырма: бір тармақ және бір пул-реквест
- Ешкім өз кодын тексерусіз негізгі тармаққа қоспайды
- Негізгі тармақ әрқашан жиналады және тесттерден өтеді

## Пайдалы сілтемелер
- Репозиторий:
- Прототип:
- API құжаттамасы:
- Серверге орналастырылған қосымша:

## Дайындық өлшемдері
- [ ] Функция тек ноутбукте емес, серверде де жұмыс істейді
- [ ] Код тексеруден және тесттерден өтті
- [ ] Қателер мен бос күйлер ескерілген
- [ ] README-де жобаны қалай іске қосу керегі жазылған
""",
)

TEMPLATE = Template(
    key="software_project",
    icon="code",
    duration_days=90,
    labels=(
        LabelDef("analysis", "#f59e0b"),
        LabelDef("design", "#ec4899"),
        LabelDef("backend", "#6366f1"),
        LabelDef("frontend", "#0ea5e9"),
        LabelDef("testing", "#10b981"),
    ),
    tasks=(
        TaskDef("requirements", "high", 0.06, 6, ("analysis",)),
        TaskDef("architecture", "high", 0.12, 5, ("analysis",)),
        TaskDef("repository", "medium", 0.16, 4, ("backend", "frontend")),
        TaskDef("prototype", "medium", 0.22, 8, ("design",)),
        TaskDef("data_model", "high", 0.26, 5, ("backend",)),
        TaskDef("auth", "high", 0.36, 10, ("backend",)),
        TaskDef("api", "high", 0.55, 30, ("backend",)),
        TaskDef("screens", "high", 0.65, 30, ("frontend",)),
        TaskDef("integration", "high", 0.72, 8, ("frontend", "backend")),
        TaskDef("tests", "medium", 0.8, 12, ("testing",)),
        TaskDef("deploy", "medium", 0.87, 6, ("backend",)),
        TaskDef("docs", "low", 0.93, 5, ("analysis",)),
        TaskDef("demo", "high", 1.0, 4, ("testing",)),
    ),
    texts={"en": EN, "ru": RU, "kk": KK},
)
