// Заявка, которую страховщик вводит в разделе «Проверка заявки», превращается во вход контракта и справочник для неё.
// Акт, которого нет в справочнике, добавляется только в справочник этой заявки.
import { reference } from '../src/reference.js'

const text = value => String(value ?? '').trim()
const list = value => text(value).split(/[,;\n]/).map(item => item.trim()).filter(Boolean)

// Обязательные поля формы. Контракт сам проверит даты и суммы, здесь только то, без чего вход не собрать.
export function missingFields(form) {
  const labels = {
    region: 'регион', district: 'район', crop: 'культура', areaHa: 'площадь поля', policyId: 'номер полиса', insurer: 'страховщик',
    issuedAt: 'дата оформления полиса', start: 'начало полиса', end: 'окончание полиса', sumRub: 'страховая сумма', eventDate: 'дата гибели посевов',
  }
  return Object.entries(labels).filter(([key]) => !text(form[key])).map(([, label]) => label)
}

export function buildCase(form, today) {
  const region = text(form.region)
  const district = text(form.district)
  const fieldId = text(form.fieldId) || 'FIELD-' + text(form.policyId)
  const eventId = 'EVENT-' + fieldId + '-' + text(form.eventDate)
  const policy = {
    id: text(form.policyId), fieldId, region, district, agriculturalUse: true, crop: text(form.crop),
    areaHa: Number(String(form.areaHa).replace(',', '.')), program: form.program ? 'ЧС' : 'другая',
    risks: [text(form.risk)], issuedAt: text(form.issuedAt), start: text(form.start), end: text(form.end),
    sumKopecks: Math.round(Number(String(form.sumRub).replace(/\s/g, '').replace(',', '.')) * 100), advanceShare: 0.3,
  }
  const event = { id: eventId, date: text(form.eventDate), risk: text(form.risk) }
  if (text(form.knownAt)) event.knownAt = text(form.knownAt)
  if (text(form.reportedAt)) event.reportedAt = text(form.reportedAt)

  const evidence = []
  const acts = { ...reference.acts }
  const actKey = text(form.actPub) || text(form.actNumber)
  if (actKey && text(form.actDate)) {
    const districts = form.actZone === 'all' ? ['*'] : list(form.actDistricts)
    const url = text(form.actPub) ? 'http://publication.pravo.gov.ru/document/' + text(form.actPub) : 'urn:act:' + text(form.actNumber)
    evidence.push({
      id: 'ACT', condition: 'U1', issuer: text(form.actSigner) || 'Орган власти: ' + region, method: 'legal_act', origin: actKey, url,
      date: text(form.actDate), region, districts, landUse: 'agricultural_production',
      status: form.actVerified ? 'verified' : 'unverified', finding: 'emergency',
    })
    // Акт, которого нет в справочнике, добавляется в справочник этой заявки со сроком и уровнем из формы.
    // Акты, уже сверенные с публикацией, справочник не перезаписывает.
    if (!acts[actKey] && text(form.actPub)) {
      acts[actKey] = {
        number: text(form.actNumber) || actKey, aliases: text(form.actNumber) ? [text(form.actNumber)] : [], level: form.actLevel,
        date: text(form.actDate), region, districts, landUse: 'agricultural_production', url,
        ...(text(form.actRevokedAt) ? { revokedAt: text(form.actRevokedAt), revokedNumber: 'отмена' } : {}),
        ...(text(form.actFrom) ? { phenomenaFrom: text(form.actFrom) } : {}),
      }
    }
  }
  evidence.push({
    id: 'POLICY', condition: 'U2', issuer: text(form.insurer), method: 'policy_register', origin: policy.id, url: 'urn:policy:' + policy.id,
    date: policy.issuedAt, region, districts: [district], policyId: policy.id, status: form.policyVerified ? 'verified' : 'unverified',
    finding: 'policy_record', sumKopecks: policy.sumKopecks, start: policy.start, end: policy.end, areaHa: policy.areaHa,
  })
  if (form.surveyState !== 'none' && text(form.surveyDate)) {
    evidence.push({
      id: 'SURVEY', condition: 'U3', issuer: text(form.surveyBy) || 'Комиссия по обследованию', method: form.surveyMethod,
      origin: 'SURVEY-' + fieldId, url: 'urn:survey:' + fieldId, date: text(form.surveyDate), region, districts: [district],
      fieldId, eventId, status: form.surveyVerified ? 'verified' : 'unverified', finding: form.surveyState,
      ...(form.surveyState === 'damage' ? { damageDate: event.date } : {}),
    })
  }
  const asOf = today > reference.asOf ? today : reference.asOf
  const ref = { ...reference, asOf, acts, minIndependentSources: Number(form.threshold) === 2 ? 2 : 3 }
  return { input: { asOf, policy, event, evidence }, ref }
}
