"""Template: organising a student event (meetup, contest, open day, club evening)."""

from app.templates_data import LabelDef, TaskDef, Template, Texts
from app.templates_data import TaskText as T

EN = Texts(
    name="Event organisation",
    description="A student event from the idea to the wrap-up: budget, venue, programme, "
    "promotion, volunteers and the day itself.",
    labels={
        "programme": "Programme",
        "logistics": "Logistics",
        "promotion": "Promotion",
        "finance": "Finance",
    },
    tasks={
        "concept": T(
            "Define the goal, format and audience",
            "Decide why the event is held, who it is for, how many guests you expect and "
            "how you will know it was a success.",
        ),
        "budget": T(
            "Draw up the budget",
            "Count what the event costs and where the money comes from.",
            (
                "List all expenses",
                "Find funding: the dean's office, sponsors, ticket sales",
                "Get the budget approved",
            ),
        ),
        "venue": T(
            "Book the venue and fix the date",
            "Choose a room that fits the number of guests, check that the date does not "
            "clash with exams or holidays and get the booking confirmed in writing.",
        ),
        "programme": T(
            "Put together the programme and the timing",
            "Plan the event minute by minute: opening, main part, breaks and closing, with "
            "a person in charge of every block.",
        ),
        "speakers": T(
            "Invite the speakers and guests",
            "Send personal invitations, agree on topics and time slots and collect what "
            "the speakers need: slides, microphone, transport.",
        ),
        "promotion": T(
            "Announce the event",
            "Make sure the audience hears about the event at least two weeks in advance.",
            (
                "Design the poster and write the announcement",
                "Post in social networks and student chats",
                "Open the registration form",
            ),
        ),
        "equipment": T(
            "Arrange the equipment and supplies",
            "Projector, sound, microphones, badges, water, snacks and decorations: decide "
            "who brings what and when.",
        ),
        "volunteers": T(
            "Recruit and brief the volunteers",
            "Find helpers for registration, the hall and the technical side, and explain "
            "to each of them what to do and whom to call.",
        ),
        "rehearsal": T(
            "Do a run-through at the venue",
            "Walk through the programme on site, test the equipment and check the route "
            "from the entrance to the hall.",
        ),
        "event": T(
            "Hold the event",
            "Arrive early, follow the timing, keep in touch with the team in one chat and "
            "take photos.",
        ),
        "wrap_up": T(
            "Wrap up after the event",
            "Close everything that is left once the guests have gone.",
            (
                "Thank the speakers, sponsors and volunteers",
                "Publish the photos and a short report",
                "Collect feedback and write down the lessons for next time",
            ),
        ),
    },
    note_title="Event: concept and checklist",
    note="""# Event: concept and checklist

## Goal
Why are we holding this event, and what should the guests take away?

## Key facts
- Date and time:
- Venue:
- Expected number of guests:
- Budget:

## Roles
- **Coordinator**: overall plan and decisions on the day
- **Programme**: speakers, timing and the host
- **Logistics**: venue, equipment and supplies
- **Promotion**: poster, posts and registration
- **Finance**: budget, sponsors and receipts

## Useful links
- Registration form:
- Programme with timing:
- Budget spreadsheet:
- Folder with the poster and photos:

## Definition of done
- [ ] The venue and the date are confirmed in writing
- [ ] Every block of the programme has a person in charge
- [ ] The number of registrations has reached the target
- [ ] The equipment was tested at the venue
- [ ] Thanks are sent, the photos and the report are published
""",
)

RU = Texts(
    name="Организация мероприятия",
    description="Студенческое мероприятие от идеи до подведения итогов: бюджет, площадка, "
    "программа, продвижение, волонтёры и сам день события.",
    labels={
        "programme": "Программа",
        "logistics": "Логистика",
        "promotion": "Продвижение",
        "finance": "Финансы",
    },
    tasks={
        "concept": T(
            "Определить цель, формат и аудиторию",
            "Решите, зачем проводится мероприятие, для кого оно, сколько гостей вы ждёте и "
            "как поймёте, что всё удалось.",
        ),
        "budget": T(
            "Составить бюджет",
            "Посчитайте, сколько стоит мероприятие и откуда возьмутся деньги.",
            (
                "Перечислить все расходы",
                "Найти финансирование: деканат, спонсоры, продажа билетов",
                "Согласовать бюджет",
            ),
        ),
        "venue": T(
            "Забронировать площадку и утвердить дату",
            "Выберите помещение под нужное число гостей, убедитесь, что дата не совпадает "
            "с экзаменами и праздниками, и получите письменное подтверждение брони.",
        ),
        "programme": T(
            "Составить программу и тайминг",
            "Распишите мероприятие по минутам: открытие, основная часть, перерывы и "
            "закрытие, с ответственным за каждый блок.",
        ),
        "speakers": T(
            "Пригласить спикеров и гостей",
            "Отправьте личные приглашения, согласуйте темы и время выступлений и узнайте, "
            "что нужно спикерам: слайды, микрофон, транспорт.",
        ),
        "promotion": T(
            "Анонсировать мероприятие",
            "Сделайте так, чтобы аудитория узнала о событии минимум за две недели.",
            (
                "Сделать афишу и написать анонс",
                "Опубликовать в соцсетях и студенческих чатах",
                "Открыть форму регистрации",
            ),
        ),
        "equipment": T(
            "Подготовить технику и расходные материалы",
            "Проектор, звук, микрофоны, бейджи, вода, угощение и оформление: решите, кто "
            "что приносит и когда.",
        ),
        "volunteers": T(
            "Набрать и проинструктировать волонтёров",
            "Найдите помощников на регистрацию, в зал и на техническую часть и объясните "
            "каждому, что делать и кому звонить.",
        ),
        "rehearsal": T(
            "Провести прогон на площадке",
            "Пройдите программу на месте, проверьте технику и путь от входа до зала.",
        ),
        "event": T(
            "Провести мероприятие",
            "Придите заранее, следите за таймингом, держите связь с командой в одном чате "
            "и фотографируйте.",
        ),
        "wrap_up": T(
            "Подвести итоги после мероприятия",
            "Закройте всё, что осталось после ухода гостей.",
            (
                "Поблагодарить спикеров, спонсоров и волонтёров",
                "Опубликовать фотографии и короткий отчёт",
                "Собрать отзывы и записать выводы на будущее",
            ),
        ),
    },
    note_title="Мероприятие: концепция и чек-лист",
    note="""# Мероприятие: концепция и чек-лист

## Цель
Зачем мы проводим это мероприятие и что гости должны с него унести?

## Главное
- Дата и время:
- Площадка:
- Ожидаемое число гостей:
- Бюджет:

## Роли
- **Координатор**: общий план и решения в день события
- **Программа**: спикеры, тайминг и ведущий
- **Логистика**: площадка, техника и расходные материалы
- **Продвижение**: афиша, публикации и регистрация
- **Финансы**: бюджет, спонсоры и чеки

## Полезные ссылки
- Форма регистрации:
- Программа с таймингом:
- Таблица бюджета:
- Папка с афишей и фотографиями:

## Критерии готовности
- [ ] Площадка и дата подтверждены письменно
- [ ] У каждого блока программы есть ответственный
- [ ] Число регистраций достигло цели
- [ ] Техника проверена на площадке
- [ ] Благодарности отправлены, фотографии и отчёт опубликованы
""",
)

KK = Texts(
    name="Іс-шара ұйымдастыру",
    description="Идеядан қорытындылауға дейінгі студенттік іс-шара: бюджет, өтетін орын, "
    "бағдарлама, жарнамалау, еріктілер және іс-шара күні.",
    labels={
        "programme": "Бағдарлама",
        "logistics": "Логистика",
        "promotion": "Жарнамалау",
        "finance": "Қаржы",
    },
    tasks={
        "concept": T(
            "Мақсатты, форматты және аудиторияны анықтау",
            "Іс-шара не үшін өткізілетінін, кімге арналғанын, қанша қонақ күтетініңізді "
            "және оның сәтті өткенін қалай білетініңізді шешіңіз.",
        ),
        "budget": T(
            "Бюджет құру",
            "Іс-шараға қанша қаражат кететінін және ол қайдан алынатынын есептеңіз.",
            (
                "Барлық шығынды тізіп жазу",
                "Қаржы көзін табу: деканат, демеушілер, билет сату",
                "Бюджетті бекіттіру",
            ),
        ),
        "venue": T(
            "Өтетін орынды брондап, күнін бекіту",
            "Қонақтар санына сай келетін залды таңдаңыз, күннің емтихандармен және "
            "мерекелермен сәйкес келмейтінін тексеріп, брондалғаны туралы жазбаша растау "
            "алыңыз.",
        ),
        "programme": T(
            "Бағдарлама мен уақыт кестесін құру",
            "Іс-шараны минуттап жоспарлаңыз: ашылуы, негізгі бөлімі, үзілістері және "
            "жабылуы, әр блоктың жауапты адамы көрсетілсін.",
        ),
        "speakers": T(
            "Спикерлер мен қонақтарды шақыру",
            "Жеке шақырту жіберіп, тақырыптары мен сөйлейтін уақытын келісіңіз және "
            "спикерлерге не қажет екенін біліңіз: слайд, микрофон, көлік.",
        ),
        "promotion": T(
            "Іс-шара туралы хабарландыру",
            "Аудитория іс-шара туралы кемінде екі апта бұрын білетіндей етіңіз.",
            (
                "Афиша жасап, хабарландыру мәтінін жазу",
                "Әлеуметтік желілер мен студенттік чаттарда жариялау",
                "Тіркелу формасын ашу",
            ),
        ),
        "equipment": T(
            "Техника мен қажетті заттарды дайындау",
            "Проектор, дыбыс, микрофондар, бейдждер, су, жеңіл тағам және безендіру: кім нені "
            "қашан әкелетінін шешіңіз.",
        ),
        "volunteers": T(
            "Еріктілерді жинап, нұсқау беру",
            "Тіркеуге, залға және техникалық бөлікке көмекшілер тауып, әрқайсысына не "
            "істеу керегін және кімге хабарласу керегін түсіндіріңіз.",
        ),
        "rehearsal": T(
            "Өтетін орында дайындық жүргізу",
            "Бағдарламаны орнында бір өтіп шығып, техниканы және кіреберістен залға "
            "дейінгі жолды тексеріңіз.",
        ),
        "event": T(
            "Іс-шараны өткізу",
            "Ертерек келіп, уақыт кестесін қадағалаңыз, командамен бір чатта байланыста "
            "болыңыз және суретке түсіріңіз.",
        ),
        "wrap_up": T(
            "Іс-шарадан кейін қорытынды жасау",
            "Қонақтар кеткеннен кейін қалған жұмыстарды аяқтаңыз.",
            (
                "Спикерлерге, демеушілерге және еріктілерге алғыс айту",
                "Фотосуреттер мен қысқаша есепті жариялау",
                "Пікірлерді жинап, келесі жолға сабақ болатын ойларды жазу",
            ),
        ),
    },
    note_title="Іс-шара: тұжырымдама және чек-лист",
    note="""# Іс-шара: тұжырымдама және чек-лист

## Мақсат
Бұл іс-шараны не үшін өткіземіз және қонақтар одан не алып кетуі керек?

## Негізгі мәліметтер
- Күні мен уақыты:
- Өтетін орны:
- Күтілетін қонақтар саны:
- Бюджет:

## Рөлдер
- **Үйлестіруші**: жалпы жоспар және іс-шара күнгі шешімдер
- **Бағдарлама**: спикерлер, уақыт кестесі және жүргізуші
- **Логистика**: өтетін орын, техника және қажетті заттар
- **Жарнамалау**: афиша, жарияланымдар және тіркеу
- **Қаржы**: бюджет, демеушілер және чектер

## Пайдалы сілтемелер
- Тіркелу формасы:
- Уақыт кестесі бар бағдарлама:
- Бюджет кестесі:
- Афиша мен фотосуреттер қалтасы:

## Дайындық өлшемдері
- [ ] Өтетін орын мен күні жазбаша расталды
- [ ] Бағдарламаның әр блогының жауапты адамы бар
- [ ] Тіркелгендер саны межеге жетті
- [ ] Техника өтетін орында тексерілді
- [ ] Алғыс хаттар жіберілді, фотосуреттер мен есеп жарияланды
""",
)

TEMPLATE = Template(
    key="event_organisation",
    icon="calendar-check",
    duration_days=30,
    labels=(
        LabelDef("programme", "#6366f1"),
        LabelDef("logistics", "#0ea5e9"),
        LabelDef("promotion", "#ec4899"),
        LabelDef("finance", "#f59e0b"),
    ),
    tasks=(
        TaskDef("concept", "high", 0.07, 2, ("programme",)),
        TaskDef("budget", "high", 0.14, 3, ("finance",)),
        TaskDef("venue", "high", 0.2, 3, ("logistics",)),
        TaskDef("programme", "high", 0.35, 4, ("programme",)),
        TaskDef("speakers", "high", 0.42, 4, ("programme",)),
        TaskDef("promotion", "medium", 0.55, 5, ("promotion",)),
        TaskDef("equipment", "medium", 0.7, 3, ("logistics",)),
        TaskDef("volunteers", "medium", 0.8, 2, ("logistics",)),
        TaskDef("rehearsal", "medium", 0.9, 2, ("logistics", "programme")),
        TaskDef("event", "high", 0.96, 6, ("programme",)),
        TaskDef("wrap_up", "low", 1.0, 3, ("promotion", "finance")),
    ),
    texts={"en": EN, "ru": RU, "kk": KK},
)
