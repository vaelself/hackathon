// Общая часть сверки: компиляция Pole55.sol, EVM внутри процесса и перевод заявки
// из JSON в аргументы контракта. Сеть и узел не нужны.
import { readFileSync, writeFileSync } from 'node:fs'
import solc from 'solc'
import { Interface, id } from 'ethers'
import { createVM, runTx } from '@ethereumjs/vm'
import { Common, Hardfork, Mainnet } from '@ethereumjs/common'
import { createLegacyTx } from '@ethereumjs/tx'
import { bytesToHex, createAccount, createAddressFromPrivateKey, hexToBytes } from '@ethereumjs/util'
import { isDate, isText, norm } from '../src/evidence.js'
import { addWorkingDays } from '../src/calendar.js'

export const file = 'Pole55.sol'
export const settings = { optimizer: { enabled: true, runs: 200 }, viaIR: false, evmVersion: 'prague' }
export const sizeLimit = 24576

const ZERO = '0x' + '0'.repeat(64)
const OTHER = '0x' + '0'.repeat(63) + '1' // значение есть, но это не строка
const ANY = '0x' + 'f'.repeat(64) // «*», все районы региона
const MAX_U64 = 2n ** 64n - 1n

// Имена полей входа в порядке битов gaps, начиная с восьмого.
export const fields = ['policy.id', 'policy.fieldId', 'policy.region', 'policy.district', 'policy.program',
  'policy.crop', 'policy.start', 'policy.end', 'policy.issuedAt', 'policy.risks', 'policy.agriculturalUse',
  'policy.areaHa', 'policy.sumKopecks', 'policy.advanceShare', 'event.id', 'event.risk', 'event.date',
  'event.knownAt', 'event.reportedAt', 'evidence', 'asOf']

export function compile() {
  const source = readFileSync(new URL(file, import.meta.url), 'utf8')
  const output = JSON.parse(solc.compile(JSON.stringify({
    language: 'Solidity',
    sources: { [file]: { content: source } },
    settings: { ...settings, outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object', 'evm.deployedBytecode.object'], '': ['ast'] } } },
  })))
  const problems = (output.errors ?? []).filter(entry => entry.severity === 'error')
  if (problems.length) throw new Error(problems.map(entry => entry.formattedMessage).join('\n'))
  const contract = output.contracts[file].Pole55
  // Имена значений enum читаем из исходника, чтобы не держать второй список.
  const enums = {}
  for (const node of output.sources[file].ast.nodes.find(entry => entry.name === 'Pole55').nodes) {
    if (node.nodeType === 'EnumDefinition') enums[node.name] = node.members.map(member => member.name)
  }
  return {
    abi: contract.abi,
    bytecode: '0x' + contract.evm.bytecode.object,
    size: contract.evm.deployedBytecode.object.length / 2,
    version: solc.version(),
    warnings: (output.errors ?? []).filter(entry => entry.severity !== 'error').map(entry => entry.formattedMessage),
    enums,
  }
}

// Заменяет в README.md блок между метками <!-- name:begin --> и <!-- name:end -->.
export function embed(name, lines) {
  const path = new URL('README.md', import.meta.url)
  const [open, close] = ['<!-- ' + name + ':begin -->', '<!-- ' + name + ':end -->']
  const text = readFileSync(path, 'utf8')
  const [from, to] = [text.indexOf(open), text.indexOf(close)]
  if (from < 0 || to < from) throw new Error('В README.md нет блока ' + name)
  writeFileSync(path, text.slice(0, from + open.length) + '\n' + lines.join('\n') + '\n' + text.slice(to))
}

// ── Перевод заявки. Сравнения и поиск по тексту остаются в контракте, здесь выполняются кодирование
// и нормализация. NFKC, регистр, «ё» и пробелы в EVM не привести, поэтому их приводит norm из ядра.

const code = value => norm(value).replace(/[\s-]+/g, '_')
const hash = value => value === '' ? ZERO : id(value)
const exact = value => isText(value) ? id(value) : ZERO
const trimmed = value => isText(value) ? id(value.trim()) : ZERO
const lowered = value => isText(value) ? id(value.trim().toLowerCase()) : ZERO
const named = value => hash(norm(value))
const coded = value => hash(code(value))
const raw = value => typeof value === 'string' ? id(value) : ZERO
const names = value => Array.isArray(value) ? value.map(named) : []
const districts = value => Array.isArray(value) ? value.map(name => name === '*' ? ANY : named(name)) : []
export const date = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? Number(value.replaceAll('-', '')) : 0
// Необязательная дата кодируется числом 0, если поля нет, и числом 1, если значение есть, но это не дата.
const optionalDate = value => value === undefined ? 0 : date(value) || 1

// Дата съёмки из имени сцены Sentinel в ссылке или названии продукта. Шаблон тот же, что в ядре.
function shotAt(record) {
  if (!isText(record.url)) return 0
  const stamp = /(?<!\d)(20\d{2})(0[1-9]|1[0-2])([0-2]\d|3[01])T\d{6}/.exec(record.url + ' ' + String(record.product ?? ''))
  return stamp ? Number(stamp[1] + stamp[2] + stamp[3]) : 0
}

// Площадь в квадратных метрах. Меньше метра не различаем.
export function areaM2(hectares) {
  if (!Number.isFinite(hectares) || hectares <= 0) return 0n
  const value = hectares * 10000
  return value >= 2 ** 64 ? MAX_U64 : BigInt(Math.max(1, Math.round(value)))
}

const kopecks = value => Number.isSafeInteger(value) && value >= 0 ? BigInt(value) : 0n

function shareBp(share) {
  if (share === 0.30) return 3000
  if (typeof share !== 'number' || !(share >= 0 && share <= 6)) return 0
  const value = Math.round(share * 10000)
  return value === 3000 ? 0 : value
}

function encodeRecord(record) {
  const r = record ?? {}
  return [
    exact(r.id),
    ['u1', 'u2', 'u3'].indexOf(code(r.condition)) + 1,
    norm(r.status) === 'verified',
    lowered(r.issuer),
    coded(r.method), lowered(r.method),
    norm(r.origin),
    norm(r.url),
    date(r.date),
    named(r.region),
    districts(r.districts),
    coded(r.landUse),
    coded(r.finding),
    raw(r.policyId),
    raw(r.fieldId),
    r.eventId === undefined ? ZERO : typeof r.eventId === 'string' ? id(r.eventId) : OTHER,
    optionalDate(r.observedAt),
    shotAt(r),
    kopecks(r.sumKopecks), date(r.start), date(r.end), areaM2(r.areaHa), date(r.damageDate),
  ]
}

// Последний день срока письменного уведомления. Рабочие дни считает календарь ядра.
// В контракте праздников нет, контракт только сравнивает дату уведомления с готовым сроком.
function noticeDeadline(event, reference) {
  if (event.knownAt === undefined || event.reportedAt === undefined || !isDate(event.knownAt)) return 0
  return date(addWorkingDays(event.knownAt, reference.noticeWorkingDays ?? 3))
}

// Возвращает аргументы submit и evaluate: policy, incident, evidence, asOf.
export function encodeInput(input, reference) {
  const policy = input?.policy ?? {}
  const event = input?.event ?? {}
  return [
    [
      exact(policy.id), trimmed(policy.id), exact(policy.fieldId), trimmed(policy.fieldId),
      named(policy.region), named(policy.district), named(policy.program), exact(policy.crop), names(policy.risks),
      date(policy.issuedAt), date(policy.start), date(policy.end),
      policy.agriculturalUse === true ? 2 : policy.agriculturalUse === false ? 1 : 0,
      areaM2(policy.areaHa),
      kopecks(policy.sumKopecks),
      shareBp(policy.advanceShare),
    ],
    [exact(event.id), trimmed(event.id), norm(event.risk), date(event.date),
      optionalDate(event.knownAt), optionalDate(event.reportedAt), noticeDeadline(event, reference)],
    // Если evidence не список, передаётся одна пустая запись, и контракт возвращает правило INPUT.
    Array.isArray(input?.evidence) ? input.evidence.map(encodeRecord) : [encodeRecord({})],
    optionalDate(input?.asOf),
  ]
}

// Ключи заявки для claimOf: идентификаторы полиса и события без крайних пробелов.
export const claimArgs = input => [trimmed(input.policy.id), trimmed(input.event.id)]

// Вызовы владельца, которыми справочник из src/reference.js переносится в контракт.
// Порядок актов и наблюдений сохраняется, потому что ядро берёт первую подходящую запись.
export function referenceCalls(reference) {
  const calls = [['setAsOf', [date(reference.asOf)]], ['setMinSources', [reference.minIndependentSources ?? 2]]]
  const seen = new Set()
  for (const [key, act] of Object.entries(reference.acts)) {
    if (seen.has('act ' + norm(key))) continue
    seen.add('act ' + norm(key))
    calls.push(['setAct', [[norm(key), (act.aliases ?? []).map(norm), isText(act.url) ? norm(act.url) : '',
      date(act.date), named(act.region), districts(act.districts), coded(act.landUse),
      date(act.revokedAt), date(act.phenomenaFrom),
      !act.level ? ZERO : typeof act.level === 'string' ? id(act.level) : OTHER]]])
  }
  for (const hazard of reference.hazards) {
    for (const name of [hazard.risk, ...(hazard.aliases ?? [])]) {
      calls.push(['addHazard', [[named(hazard.region), named(hazard.district), norm(name), date(hazard.from)]]])
    }
  }
  for (const [district, entry] of Object.entries(reference.districtAreaHa ?? {})) {
    if (norm(district) === '' || seen.has('district ' + norm(district))) continue
    seen.add('district ' + norm(district))
    calls.push(['setDistrictArea', [named(district), areaM2(entry.value)]])
  }
  for (const [territory, entry] of Object.entries(reference.sownAreaHa)) {
    if (norm(territory) === '' || seen.has('area ' + norm(territory))) continue
    seen.add('area ' + norm(territory))
    calls.push(['setSownArea', [named(territory), areaM2(entry.value)]])
  }
  for (const method of reference.damageMethods) calls.push(['setDamageMethod', [id(method), true]])
  return calls
}

// ── EVM. Один процесс, один счёт владельца, каждое развёртывание создаёт новый кошелёк.

export async function createChain(compiled) {
  const iface = new Interface(compiled.abi)
  const common = new Common({ chain: Mainnet, hardfork: Hardfork.Prague })
  const vm = await createVM({ common })
  // Учебный ключ. Существует только в памяти этого процесса.
  const key = hexToBytes('0x' + '11'.repeat(32))
  const owner = createAddressFromPrivateKey(key)
  await vm.stateManager.putAccount(owner, createAccount({ nonce: 0n, balance: 10n ** 30n }))
  let nonce = 0n

  async function transact(to, data) {
    const tx = createLegacyTx({ nonce: nonce++, gasPrice: 10n ** 9n, gasLimit: 30_000_000n, to, data: hexToBytes(data) },
      { common }).sign(key)
    return runTx(vm, { tx, skipBlockGasLimitValidation: true })
  }

  function failure(execResult) {
    if (!execResult.exceptionError) return null
    try {
      return iface.parseError(bytesToHex(execResult.returnValue))?.args?.[0] ?? execResult.exceptionError.error
    } catch {
      return execResult.exceptionError.error
    }
  }

  async function deploy() {
    const created = await transact(undefined, compiled.bytecode)
    if (created.execResult.exceptionError) throw new Error('Развёртывание не удалось · ' + created.execResult.exceptionError.error)
    const address = created.createdAddress

    // Транзакция. Возвращает раскодированный ответ, журнал событий и газ вместе с базовой стоимостью.
    async function send(name, args) {
      const done = await transact(address, iface.encodeFunctionData(name, args))
      const reverted = failure(done.execResult)
      return {
        gas: Number(done.totalGasSpent),
        reverted,
        result: reverted === null ? iface.decodeFunctionResult(name, bytesToHex(done.execResult.returnValue)) : null,
        logs: (done.execResult.logs ?? []).map(([, topics, data]) =>
          iface.parseLog({ topics: topics.map(topic => bytesToHex(topic)), data: bytesToHex(data) })),
      }
    }

    // Вызов без изменения состояния.
    async function call(name, args) {
      await vm.evm.journal.checkpoint()
      const done = await vm.evm.runCall({ to: address, caller: owner, gasLimit: 30_000_000n,
        data: hexToBytes(iface.encodeFunctionData(name, args)), isStatic: true })
      await vm.evm.journal.revert()
      const reverted = failure(done.execResult)
      return { reverted, result: reverted === null ? iface.decodeFunctionResult(name, bytesToHex(done.execResult.returnValue)) : null }
    }

    async function load(reference) {
      let gas = 0
      for (const [name, args] of referenceCalls(reference)) {
        const done = await send(name, args)
        if (done.reverted !== null) throw new Error('Справочник не загружен · ' + name + ' · ' + done.reverted)
        gas += done.gas
      }
      return gas
    }

    return { address: address.toString(), gas: Number(created.totalGasSpent), send, call, load }
  }

  return { deploy, owner: owner.toString() }
}

// ── Ответ контракта в том же виде, что и квитанция JS-версии.

const gapNames = bits => {
  const names = ['U1', 'U2', 'U3', 'independentSources'].filter((_, index) => bits & (1 << index))
  return names.concat(fields.filter((_, index) => bits & (1 << (index + 8))))
}

export function readResult(result, enums) {
  return {
    decision: enums.Decision[Number(result.decision)],
    state: enums.State[Number(result.state)],
    rule: enums.Rule[Number(result.rule)],
    amountKopecks: String(result.amountKopecks),
    independentCount: Number(result.independent),
    sourcesMask: BigInt(result.sources),
    accepted: Array.from(result.accepted, Number),
    conditions: Array.from(result.conditions, value => enums.Cond[Number(value)].toLowerCase()),
    gaps: gapNames(Number(result.gaps)).sort(),
  }
}
