// Справочник, с которым контракт сверяет заявку. Правила в contract.js и evidence.js
// не меняются, когда меняются акты, статистика или условия целевого кошелька.
export const reference = {
  // Акты, сверенные с официальной публикацией. Ключ — номер опубликования.
  // Реквизиты и срок действия берутся отсюда, а не из заявки.
  acts: {
    '5500202608040002': {
      number: '108-р',
      date: '2026-08-04',
      region: 'Омская область',
      districts: ['*'],
      landUse: 'agricultural_production',
      revokedAt: '2026-09-24',
      revokedBy: '5500202609250014',
      revokedNumber: '151-р',
      url: 'http://publication.pravo.gov.ru/document/5500202608040002',
      revokedUrl: 'http://publication.pravo.gov.ru/document/5500202609250014',
    },
  },
  // Наблюдения гидрометслужбы по району. Полис, оформленный после начала явления,
  // и событие раньше его начала контракт передаёт человеку.
  hazards: [
    {
      region: 'Омская область',
      district: 'Оконешниковский район',
      risk: 'Почвенная засуха',
      from: '2026-06-18',
      observedThrough: '2026-07-31',
      source: 'ФГБУ «Обь-Иртышское УГМС», обзор от 03.08.2026',
      url: 'http://www.omsk-meteo.ru/index.php/ru/novosti/arkhivnye-novosti/118-novosti/arkhiv/3469-temperatura-vozdukha-v-iyule-byla-vyshe-normy',
    },
  ],
  // Способы, которыми можно подтвердить ущерб на поле. П. 4.2 правил НСА называет акт комиссии
  // и акт страховщика по результатам мониторинга. Публикации СМИ и акты о ЧС сюда не входят.
  damageMethods: ['satellite_assessment', 'field_survey', 'commission_act', 'insurer_monitoring'],
  // Верхняя граница площади одного поля. Запись района имеет приоритет над записью региона.
  // Для района значение вносится после сверки с fedstat.ru.
  sownAreaHa: {
    'Омская область': {
      value: 2944800,
      year: 2021,
      source: 'Омскстат. Посевные площади основных сельскохозяйственных культур в Омской области в 2021 году',
      url: 'https://55.rosstat.gov.ru/storage/mediabank/posev-info_2021.pdf',
    },
  },
  // Учебные параметры целевого кошелька. Категории и продавцов задаёт банк.
  target: {
    categories: ['Семена', 'Удобрения', 'Средства защиты растений', 'Топливо'],
    sellers: [
      { id: 'DEMO-SELLER-01', name: 'Поставщик семян (учебный)', categories: ['Семена'] },
      { id: 'DEMO-SELLER-02', name: 'Агрохимия (учебная)', categories: ['Удобрения', 'Средства защиты растений'] },
      { id: 'DEMO-SELLER-03', name: 'Нефтебаза (учебная)', categories: ['Топливо'] },
    ],
    simulated: true,
  },
}
