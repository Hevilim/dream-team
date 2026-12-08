"""Template: a laboratory work with a written report."""

from app.templates_data import LabelDef, TaskDef, Template, Texts
from app.templates_data import TaskText as T

EN = Texts(
    name="Lab report",
    description="A laboratory work done in a small group: preparation, experiment, "
    "calculations, conclusions and the report.",
    labels={
        "preparation": "Preparation",
        "experiment": "Experiment",
        "report": "Report",
    },
    tasks={
        "theory": T(
            "Study the theory and the lab manual",
            "Read the manual and the lecture notes on the topic. Everyone should be able to "
            "explain the goal of the work and the formulas used.",
        ),
        "plan": T(
            "Plan the procedure and prepare the measurement table",
            "Write down the steps of the experiment, who does what at the bench, and draw "
            "the table for the measurements in advance.",
        ),
        "experiment": T(
            "Carry out the experiment and record the measurements",
            "Follow the procedure and the safety rules, and write every value into the "
            "table at once.",
            (
                "Check the equipment before starting",
                "Repeat every measurement at least three times",
                "Take a photo of the setup for the report",
            ),
        ),
        "calculations": T(
            "Process the results",
            "Turn the raw measurements into the quantities the work asks for.",
            (
                "Calculate the required values",
                "Estimate the measurement errors",
                "Plot the graphs",
            ),
        ),
        "analysis": T(
            "Analyse the results and write the conclusions",
            "Compare the result with the theory or the reference value, explain the "
            "difference and state what the work has shown.",
        ),
        "report": T(
            "Write the report",
            "Put together the goal, equipment, procedure, tables, calculations, graphs and "
            "conclusions in the form the department requires.",
        ),
        "check": T(
            "Check the calculations and the formatting",
            "Someone who did not do the calculations rechecks the numbers, the units and "
            "the graph labels.",
        ),
        "questions": T(
            "Prepare answers to the control questions",
            "Go through the questions at the end of the manual together so that each "
            "member can answer any of them.",
        ),
        "submit": T(
            "Submit and defend the report",
            "Hand in the report, answer the teacher's questions and record the remarks to fix.",
        ),
    },
    note_title="Lab work: plan and data",
    note="""# Lab work: plan and data

## Goal of the work
What do we measure or verify, and which law or method is behind it?

## Roles
- **Experiment**: sets up the equipment and takes the measurements
- **Records**: fills in the table and takes photos
- **Calculations**: values, errors and graphs
- **Report**: text, formatting and conclusions

## Useful links
- Lab manual:
- Table with the measurements:
- Report draft:

## Definition of done
- [ ] All measurements are in the table, with units
- [ ] Calculations are rechecked by a second person
- [ ] Graphs have titles, axis labels and units
- [ ] The conclusions answer the goal of the work
- [ ] Everyone can answer the control questions
""",
)

RU = Texts(
    name="Лабораторная работа",
    description="Лабораторная работа в небольшой группе: подготовка, эксперимент, расчёты, "
    "выводы и отчёт.",
    labels={
        "preparation": "Подготовка",
        "experiment": "Эксперимент",
        "report": "Отчёт",
    },
    tasks={
        "theory": T(
            "Изучить теорию и методичку",
            "Прочитайте методические указания и конспект лекций по теме. Каждый должен "
            "уметь объяснить цель работы и используемые формулы.",
        ),
        "plan": T(
            "Спланировать ход работы и подготовить таблицу измерений",
            "Запишите шаги эксперимента, кто что делает у установки, и заранее начертите "
            "таблицу для измерений.",
        ),
        "experiment": T(
            "Провести эксперимент и записать измерения",
            "Соблюдайте порядок работы и технику безопасности и сразу заносите каждое "
            "значение в таблицу.",
            (
                "Проверить оборудование перед началом",
                "Повторить каждое измерение не менее трёх раз",
                "Сфотографировать установку для отчёта",
            ),
        ),
        "calculations": T(
            "Обработать результаты",
            "Получите из исходных измерений величины, которые требуется найти в работе.",
            (
                "Вычислить искомые величины",
                "Оценить погрешности измерений",
                "Построить графики",
            ),
        ),
        "analysis": T(
            "Проанализировать результаты и написать выводы",
            "Сравните результат с теорией или табличным значением, объясните расхождение и "
            "сформулируйте, что показала работа.",
        ),
        "report": T(
            "Написать отчёт",
            "Соберите цель, оборудование, ход работы, таблицы, расчёты, графики и выводы в "
            "форме, которую требует кафедра.",
        ),
        "check": T(
            "Проверить расчёты и оформление",
            "Тот, кто не делал расчёты, перепроверяет числа, единицы измерения и подписи "
            "на графиках.",
        ),
        "questions": T(
            "Подготовить ответы на контрольные вопросы",
            "Разберите вместе вопросы в конце методички, чтобы каждый участник мог "
            "ответить на любой из них.",
        ),
        "submit": T(
            "Сдать и защитить отчёт",
            "Сдайте отчёт, ответьте на вопросы преподавателя и запишите замечания, которые "
            "нужно исправить.",
        ),
    },
    note_title="Лабораторная: план и данные",
    note="""# Лабораторная: план и данные

## Цель работы
Что мы измеряем или проверяем и какой закон или метод лежит в основе?

## Роли
- **Эксперимент**: настраивает оборудование и проводит измерения
- **Записи**: заполняет таблицу и делает фотографии
- **Расчёты**: величины, погрешности и графики
- **Отчёт**: текст, оформление и выводы

## Полезные ссылки
- Методические указания:
- Таблица с измерениями:
- Черновик отчёта:

## Критерии готовности
- [ ] Все измерения занесены в таблицу с единицами измерения
- [ ] Расчёты перепроверил второй человек
- [ ] У графиков есть названия, подписи осей и единицы измерения
- [ ] Выводы отвечают цели работы
- [ ] Каждый может ответить на контрольные вопросы
""",
)

KK = Texts(
    name="Зертханалық жұмыс",
    description="Шағын топпен орындалатын зертханалық жұмыс: дайындық, тәжірибе, есептеулер, "
    "қорытынды және есеп.",
    labels={
        "preparation": "Дайындық",
        "experiment": "Тәжірибе",
        "report": "Есеп",
    },
    tasks={
        "theory": T(
            "Теория мен әдістемелік нұсқауды оқып шығу",
            "Әдістемелік нұсқауды және тақырып бойынша дәріс конспектісін оқыңыз. Әркім "
            "жұмыстың мақсатын және қолданылатын формулаларды түсіндіре алуы керек.",
        ),
        "plan": T(
            "Жұмыс барысын жоспарлап, өлшеулер кестесін дайындау",
            "Тәжірибенің қадамдарын және қондырғы жанында кім не істейтінін жазып, "
            "өлшеулер кестесін алдын ала сызып қойыңыз.",
        ),
        "experiment": T(
            "Тәжірибе жүргізіп, өлшеулерді жазу",
            "Жұмыс тәртібі мен қауіпсіздік техникасын сақтап, әр мәнді бірден кестеге "
            "енгізіп отырыңыз.",
            (
                "Бастамас бұрын жабдықты тексеру",
                "Әр өлшеуді кемінде үш рет қайталау",
                "Есепке қосу үшін қондырғыны суретке түсіру",
            ),
        ),
        "calculations": T(
            "Нәтижелерді өңдеу",
            "Бастапқы өлшеулерден жұмыста табу керек шамаларды есептеп шығарыңыз.",
            (
                "Ізделіп отырған шамаларды есептеу",
                "Өлшеу қателіктерін бағалау",
                "Графиктерді тұрғызу",
            ),
        ),
        "analysis": T(
            "Нәтижелерді талдап, қорытынды жазу",
            "Нәтижені теориямен немесе кестелік мәнмен салыстырып, айырмашылықты "
            "түсіндіріңіз және жұмыс нені көрсеткенін тұжырымдаңыз.",
        ),
        "report": T(
            "Есеп жазу",
            "Мақсатты, жабдықты, жұмыс барысын, кестелерді, есептеулерді, графиктерді және "
            "қорытындыны кафедра талап ететін үлгіде жинақтаңыз.",
        ),
        "check": T(
            "Есептеулер мен рәсімдеуді тексеру",
            "Есептеуге қатыспаған адам сандарды, өлшем бірліктерін және графиктердегі "
            "жазуларды қайта тексереді.",
        ),
        "questions": T(
            "Бақылау сұрақтарына жауап дайындау",
            "Әдістемелік нұсқаудың соңындағы сұрақтарды бірге талқылаңыз, сонда әр қатысушы "
            "кез келген сұраққа жауап бере алады.",
        ),
        "submit": T(
            "Есепті тапсырып, қорғау",
            "Есепті тапсырып, оқытушының сұрақтарына жауап беріңіз және түзету қажет "
            "ескертулерді жазып алыңыз.",
        ),
    },
    note_title="Зертханалық жұмыс: жоспар мен деректер",
    note="""# Зертханалық жұмыс: жоспар мен деректер

## Жұмыстың мақсаты
Біз нені өлшейміз немесе тексереміз және оның негізінде қандай заң немесе әдіс жатыр?

## Рөлдер
- **Тәжірибе**: жабдықты баптайды және өлшеулер жүргізеді
- **Жазбалар**: кестені толтырады және суретке түсіреді
- **Есептеулер**: шамалар, қателіктер және графиктер
- **Есеп**: мәтін, рәсімдеу және қорытынды

## Пайдалы сілтемелер
- Әдістемелік нұсқау:
- Өлшеулер кестесі:
- Есептің қаралама нұсқасы:

## Дайындық өлшемдері
- [ ] Барлық өлшеу өлшем бірліктерімен бірге кестеге енгізілді
- [ ] Есептеулерді екінші адам қайта тексерді
- [ ] Графиктердің атауы, осьтерінің белгілері және өлшем бірліктері бар
- [ ] Қорытынды жұмыстың мақсатына жауап береді
- [ ] Әркім бақылау сұрақтарына жауап бере алады
""",
)

TEMPLATE = Template(
    key="lab_report",
    icon="flask-conical",
    duration_days=10,
    labels=(
        LabelDef("preparation", "#f59e0b"),
        LabelDef("experiment", "#0ea5e9"),
        LabelDef("report", "#6366f1"),
    ),
    tasks=(
        TaskDef("theory", "medium", 0.12, 2, ("preparation",)),
        TaskDef("plan", "medium", 0.2, 1, ("preparation",)),
        TaskDef("experiment", "high", 0.4, 3, ("experiment",)),
        TaskDef("calculations", "high", 0.6, 3, ("experiment",)),
        TaskDef("analysis", "high", 0.72, 2, ("report",)),
        TaskDef("report", "medium", 0.85, 3, ("report",)),
        TaskDef("check", "medium", 0.92, 1, ("report",)),
        TaskDef("questions", "low", 0.96, 1.5, ("preparation",)),
        TaskDef("submit", "high", 1.0, 1, ("report",)),
    ),
    texts={"en": EN, "ru": RU, "kk": KK},
)
