// Подписи для кодов ядра. Сами коды приходят из contract.js и не вычисляются здесь.
export const decisions = {
  PAY_ADVANCE: { title: 'Аванс перечислен', tone: 'pay', short: 'Выплата' },
  NO_PAY: { title: 'В выплате отказано', tone: 'no', short: 'Отказ' },
  NOT_ENOUGH_DATA: { title: 'Нужны данные', tone: 'wait', short: 'Ожидание' },
  MANUAL_REVIEW: { title: 'Проверка страховщика', tone: 'review', short: 'Эксперт' },
}

export const states = {
  POLICY_ACTIVE: 'Полис зарегистрирован',
  EVENT_REPORTED: 'Фермер сообщил об ущербе',
  CHECKING: 'Контракт проверяет',
  ADVANCE_PAID: 'Аванс перечислен',
  REJECTED: 'Отказ',
  WAITING_DATA: 'Ждёт данные',
  MANUAL_REVIEW: 'Передано страховщику',
}

export const stateTone = { ADVANCE_PAID: 'pay', REJECTED: 'no', WAITING_DATA: 'wait', MANUAL_REVIEW: 'review' }

// Порядок совпадает с приоритетом в contract.js: срабатывает первое подходящее правило.
export const rules = [
  ['INPUT', 'Поля заявки заполнены неверно', 'NOT_ENOUGH_DATA'],
  ['COVERAGE', 'Полис не покрывает событие', 'NO_PAY'],
  ['ACT_CONFLICT', 'В актах указаны разные территории или сроки', 'MANUAL_REVIEW'],
  ['ZONE', 'Хозяйство вне зоны ЧС', 'NO_PAY'],
  ['PERIOD', 'Событие позже отмены режима', 'NO_PAY'],
  ['HAZARD', 'Сверить риск и даты со сводкой УГМС', 'MANUAL_REVIEW'],
  ['AREA', 'Площадь больше района или посевной площади', 'MANUAL_REVIEW'],
  ['FIELD_CONFLICT', 'В одном акте указан ущерб, в другом его нет', 'MANUAL_REVIEW'],
  ['NO_DAMAGE', 'Обследование не выявило ущерба', 'MANUAL_REVIEW'],
  ['EVIDENCE_MISSING', 'Не все три условия подтверждены', 'NOT_ENOUGH_DATA'],
  ['SOURCES_MISSING', 'Независимых источников меньше, чем требует продукт', 'NOT_ENOUGH_DATA'],
  ['NOTICE', 'Письменное уведомление подано позже срока', 'MANUAL_REVIEW'],
  ['DOUBT', 'Сверить документы с заявкой и реестром', 'MANUAL_REVIEW'],
  ['ALL_CONFIRMED', 'Все условия подтверждены', 'PAY_ADVANCE'],
]

// Правила кошелька. Они срабатывают после решения контракта.
export const walletRules = {
  DUPLICATE: 'Заявка уже завершена, повтор не оплачивается',
  DOUBLE_CLAIM: 'По этому полю в сезоне уже есть аванс или ручная проверка',
}

export const conditions = {
  U1: { name: 'Режим и зона ЧС', question: 'Режим ЧС введён и охватывает землю хозяйства?' },
  U2: { name: 'Полис и покрытие', question: 'Полис действовал в день события и покрывает засуху?' },
  U3: { name: 'Ущерб на поле', question: 'Ущерб на этом поле подтверждён?' },
}

export const conditionResults = {
  confirmed: ['Подтверждено', 'pay'],
  missing: ['Нет подтверждения', 'wait'],
  negative: ['Опровергнуто', 'no'],
  conflict: ['Противоречие', 'review'],
  not_checked: ['Не проверялось', 'mute'],
}

export const evidenceResults = {
  accepted: ['принят', 'pay'],
  unverified: ['не проверен', 'wait'],
  excluded: ['не подошёл', 'mute'],
  outside_zone: ['вне зоны', 'no'],
  outside_period: ['вне срока режима', 'no'],
  not_covered: ['нет покрытия', 'no'],
  no_damage: ['ущерба нет', 'review'],
}

export const methods = {
  legal_act: 'правовой акт',
  official_notice: 'сообщение ведомства',
  policy_register: 'реестр полисов',
  satellite_assessment: 'спутниковый мониторинг',
  field_survey: 'обследование поля',
  commission_act: 'акт комиссии',
  insurer_monitoring: 'мониторинг страховщика',
  news: 'публикация СМИ',
}

// Подписи описывают вход заявки, а не ответ контракта.
export const scenarios = {
  '01': 'Все документы проверены',
  '02': 'Полис действовал до 30 июня',
  '03': 'Акт называет другой район',
  '04': 'Заключение не проверено',
  '05': 'Обследование не нашло ущерба',
}

export const documents = {
  ACT: 'Акт о режиме ЧС',
  MCHS: 'Сообщение МЧС',
  POLICY: 'Запись о полисе',
  FIELD: 'Заключение по полю',
}
