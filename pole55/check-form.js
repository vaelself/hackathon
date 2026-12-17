// Пустая форма и пример заполнения для раздела «Проверка заявки».
export const emptyForm = {
  region: '', district: '', crop: '', areaHa: '', lat: '', lon: '', fieldId: '',
  policyId: '', insurer: '', issuedAt: '', start: '', end: '', sumRub: '', risk: 'Почвенная засуха', program: true, policyVerified: false,
  eventDate: '', knownAt: '', reportedAt: '',
  actNumber: '', actPub: '', actDate: '', actSigner: '', actLevel: 'regional', actZone: 'all', actDistricts: '', actRevokedAt: '', actFrom: '', actVerified: false,
  surveyState: 'none', surveyDate: '', surveyBy: '', surveyMethod: 'commission_act', surveyVerified: false,
  threshold: '3',
}

// Пример заполнения: учебное поле в Оконешниковском районе и настоящий акт № 108-р.
export const exampleForm = {
  ...emptyForm,
  region: 'Омская область', district: 'Оконешниковский район', crop: 'Яровая пшеница', areaHa: '80', lat: '54.7666', lon: '75.1815', fieldId: 'DEMO-FIELD-01',
  policyId: 'DEMO-55-001', insurer: 'Страховщик (учебный)', issuedAt: '2026-04-28', start: '2026-05-01', end: '2026-09-30', sumRub: '2000000', policyVerified: true,
  eventDate: '2026-07-10', knownAt: '2026-07-10', reportedAt: '2026-07-13',
  actNumber: '108-р', actPub: '5500202608040002', actDate: '2026-08-04', actSigner: 'Губернатор Омской области, и. о. Р. Р. Мингазов',
  actRevokedAt: '2026-09-24', actFrom: '2026-06-01', actVerified: true,
  surveyState: 'damage', surveyDate: '2026-08-12', surveyBy: 'Комиссия по обследованию посевов (учебная)', surveyVerified: true,
}
