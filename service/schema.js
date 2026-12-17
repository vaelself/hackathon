// Таблицы сервиса. Тот же состав описан на SQL в docs/schema.sql; тест сверяет оба описания.
// Запись «имя: таблица» в refs задаёт внешний ключ на первичный ключ id другой таблицы.
// В json перечислены столбцы со списком или объектом (в SQL хранятся текстом JSON), в bool признаки да или нет (в SQL 0 и 1).
export const schema = {
  sources: { columns: ['id', 'system', 'owner', 'access', 'mode', 'holds'], refs: {} },
  farms: { columns: ['id', 'name', 'region', 'district', 'simulated'], refs: {}, bool: ['simulated'] },
  fields: { columns: ['id', 'farm_id', 'source_id', 'cadastral', 'crop', 'area_ha', 'region', 'district'],
    refs: { farm_id: 'farms', source_id: 'sources' } },
  policies: { columns: ['id', 'farm_id', 'field_id', 'source_id', 'insurer', 'program', 'risk', 'issued_at', 'start_date',
    'end_date', 'sum_kopecks', 'advance_share', 'premium_kopecks', 'subsidy_kopecks'],
  refs: { farm_id: 'farms', field_id: 'fields', source_id: 'sources' } },
  claims: { columns: ['id', 'policy_id', 'event_id', 'event_date', 'risk', 'known_at', 'reported_at', 'status', 'opened_at'],
    refs: { policy_id: 'policies' } },
  documents: { columns: ['id', 'claim_id', 'source_id', 'condition', 'external_id', 'issuer', 'method', 'doc_date',
    'status', 'finding', 'url', 'simulated', 'payload', 'payload_hash'], refs: { claim_id: 'claims', source_id: 'sources' },
  json: ['payload'], bool: ['simulated'] },
  checks: { columns: ['id', 'claim_id', 'step', 'source_ids', 'result', 'note', 'at'], refs: { claim_id: 'claims' }, json: ['source_ids'] },
  decisions: { columns: ['id', 'claim_id', 'after_step', 'decision', 'state', 'rule', 'amount_kopecks',
    'independent_count', 'reasons', 'missing', 'at'], refs: { claim_id: 'claims' }, json: ['reasons', 'missing'] },
  wallets: { columns: ['id', 'owner', 'kind', 'balance_kopecks'], refs: {} },
  sellers: { columns: ['id', 'name', 'wallet_id', 'categories', 'simulated'], refs: { wallet_id: 'wallets' },
    json: ['categories'], bool: ['simulated'] },
  batches: { columns: ['id', 'source_id', 'seller_id', 'category', 'product', 'used_by_transfer'],
    refs: { source_id: 'sources', seller_id: 'sellers' } },
  transfers: { columns: ['id', 'seq', 'from_wallet', 'to_wallet', 'amount_kopecks', 'purpose', 'category',
    'claim_id', 'batch_id', 'at', 'prev_hash', 'hash'],
  refs: { from_wallet: 'wallets', to_wallet: 'wallets', claim_id: 'claims', batch_id: 'batches' } },
  refusals: { columns: ['id', 'wallet_id', 'seller_id', 'category', 'amount_kopecks', 'batch_id', 'reason', 'at'],
    refs: { wallet_id: 'wallets' } },
  // Заявки, введённые вручную в разделе «Проверка заявки». Решение сервис пересчитывает сам, форма хранится целиком.
  assessments: { columns: ['id', 'policy_id', 'region', 'district', 'event_date', 'decision', 'rule', 'amount_kopecks', 'form', 'weather', 'history', 'saved_at'],
    refs: {}, json: ['form', 'weather', 'history'] },
}
