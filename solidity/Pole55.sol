// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

// Поле 55 · аванс по агрострахованию при ЧС. Правила те же, что в src/contract.js и src/evidence.js.
// Учебный контракт: настоящие деньги не переводятся, баланс кошелька — число в копейках.
// Строки приходят как keccak256 от текста, даты — как число ГГГГММДД. Ноль означает «не заполнено».
contract Pole55 {
    enum Decision { NOT_ENOUGH_DATA, NO_PAY, MANUAL_REVIEW, PAY_ADVANCE }
    enum State { POLICY_ACTIVE, EVENT_REPORTED, CHECKING, ADVANCE_PAID, REJECTED, WAITING_DATA, MANUAL_REVIEW }
    // Номер правила совпадает с приоритетом в таблице решений.
    enum Rule {
        NONE, INPUT, COVERAGE, ACT_CONFLICT, ZONE, PERIOD, HAZARD, AREA,
        FIELD_CONFLICT, NO_DAMAGE, EVIDENCE_MISSING, SOURCES_MISSING, ALL_CONFIRMED
    }
    // Итог проверки одного документа. NOTICE — промежуточный: сообщение ждёт сверки с актом.
    enum Check { UNVERIFIED, EXCLUDED, NOTICE, OUTSIDE_ZONE, OUTSIDE_PERIOD, NOT_COVERED, NO_DAMAGE, ACCEPTED }
    // Итог по условию U1–U3.
    enum Cond { NOT_CHECKED, MISSING, CONFIRMED, NEGATIVE, CONFLICT }

    struct Policy {
        bytes32 id;
        bytes32 fieldId;
        bytes32 region;
        bytes32 district;
        bytes32 program;
        bytes32 crop;
        bytes32[] risks;
        uint32 issuedAt;
        uint32 start;
        uint32 end;
        uint8 agriculturalUse; // 0 не задано, 1 нет, 2 да
        uint64 areaM2; // площадь поля в квадратных метрах, 1 га = 10 000
        uint64 sumKopecks;
        uint16 advanceShareBp; // доля аванса в базисных пунктах, допустимо только 3000
    }

    struct Event {
        bytes32 id;
        bytes32 risk;
        uint32 date;
    }

    struct Evidence {
        bytes32 id;
        uint8 condition; // 1, 2, 3 = U1, U2, U3
        bool verified;
        bytes32 issuer; // без крайних пробелов, в нижнем регистре
        bytes32 method; // как в заявке
        bytes32 methodTrim; // без крайних пробелов
        bytes32 methodKey; // без крайних пробелов, в нижнем регистре
        bytes32 origin; // как в заявке
        bytes32 originKey; // без крайних пробелов
        bytes32 url;
        uint32 date;
        bytes32 region;
        bytes32[] districts;
        bytes32 landUse;
        bytes32 finding;
        bytes32 policyId;
        bytes32 fieldId;
        bytes32 eventId;
        uint32 revokedAt;
    }

    struct Result {
        Decision decision;
        State state;
        Rule rule;
        uint64 amountKopecks;
        uint8 independent; // число независимых источников
        uint64 sources; // какие документы засчитаны как независимые, бит = номер в заявке
        uint32 gaps; // чего не хватает, см. GAP_*
        uint8[3] accepted; // принято документов по U1, U2, U3
        Cond[3] conditions;
    }

    struct Receipt {
        Result result;
        State[] history;
        bool duplicate;
        uint64 creditedKopecks;
        uint64 balanceKopecks;
    }

    // Акт, сверенный с официальной публикацией. Реквизиты берутся отсюда, а не из заявки.
    struct Act {
        bool exists;
        uint32 date;
        uint32 revokedAt; // 0 — режим не отменён
        bytes32 region;
        bytes32 landUse;
        bytes32[] districts;
    }

    struct Flags {
        bool notCovered;
        bool noDamage;
        Check outside; // первое исключение из зоны или периода, UNVERIFIED — нет
        uint32 missing;
    }

    struct Graph {
        uint256 n;
        uint256[] doc;
        bytes32[] issuer;
        bytes32[] method;
        uint256[] taken; // метод → занявший его источник + 1
        bool[] seen;
    }

    bytes32 constant LEGAL_ACT = keccak256("legal_act");
    bytes32 constant OFFICIAL_NOTICE = keccak256("official_notice");
    bytes32 constant EMERGENCY = keccak256("emergency");
    bytes32 constant POLICY_RECORD = keccak256("policy_record");
    bytes32 constant DAMAGE = keccak256("damage");
    bytes32 constant NO_DAMAGE = keccak256("no_damage");
    bytes32 constant AGRICULTURAL = keccak256("agricultural_production");
    bytes32 constant ANY_DISTRICT = keccak256("*");
    bytes32 constant PROGRAM = keccak256(unicode"ЧС");

    uint64 public constant MAX_KOPECKS = 9007199254740991; // 2^53 − 1, предел целых в JS-версии
    uint256 public constant MAX_EVIDENCE = 64;
    // Биты gaps. 0–2 — условия U1–U3, 3 — независимые источники, с 8-го — поля входа.
    uint32 public constant GAP_SOURCES = 8;
    uint32 constant FIELD = 256;

    address public immutable owner;
    uint64 public balanceKopecks;

    mapping(bytes32 => Act) private acts; // ключ — номер опубликования
    mapping(bytes32 => uint32) public hazardFrom; // регион, район, риск → начало явления
    mapping(bytes32 => uint64) public sownAreaM2; // район или регион → посевная площадь
    mapping(bytes32 => bool) public damageMethod; // чем можно подтвердить ущерб на поле
    mapping(bytes32 => Result) private results; // ключ — полис и событие
    mapping(bytes32 => State[]) private history;

    event ReferenceChanged(bytes32 indexed kind, bytes32 indexed key);
    event StateChanged(bytes32 indexed claim, State state);
    event EvidenceChecked(bytes32 indexed claim, bytes32 indexed evidenceId, uint8 condition, Check result);
    event Decided(bytes32 indexed claim, bytes32 indexed policyId, bytes32 indexed eventId, uint32 asOf, Result result);
    event Credited(bytes32 indexed claim, uint64 amountKopecks, uint64 balanceKopecks);
    event Duplicate(bytes32 indexed claim, State state);

    modifier onlyOwner() {
        require(msg.sender == owner, "owner");
        _;
    }

    constructor() {
        owner = msg.sender;
    }

    // ── Справочник. Правила ниже не меняются, когда меняются акты и статистика.

    function setAct(bytes32 origin, uint32 date, bytes32 region, bytes32[] calldata districts,
        bytes32 landUse, uint32 revokedAt) external onlyOwner
    {
        acts[origin] = Act(true, date, revokedAt, region, landUse, districts);
        emit ReferenceChanged("act", origin);
    }

    function removeAct(bytes32 origin) external onlyOwner {
        delete acts[origin];
        emit ReferenceChanged("act", origin);
    }

    // from = 0 удаляет запись.
    function setHazard(bytes32 region, bytes32 district, bytes32 risk, uint32 from) external onlyOwner {
        bytes32 key = hazardKey(region, district, risk);
        hazardFrom[key] = from;
        emit ReferenceChanged("hazard", key);
    }

    // areaM2 = 0 удаляет запись. Запись района имеет приоритет над записью региона.
    function setSownArea(bytes32 territory, uint64 areaM2) external onlyOwner {
        sownAreaM2[territory] = areaM2;
        emit ReferenceChanged("sownArea", territory);
    }

    function setDamageMethod(bytes32 method, bool allowed) external onlyOwner {
        damageMethod[method] = allowed;
        emit ReferenceChanged("damageMethod", method);
    }

    function actOf(bytes32 origin) external view returns (Act memory) {
        return acts[origin];
    }

    function hazardKey(bytes32 region, bytes32 district, bytes32 risk) public pure returns (bytes32) {
        return keccak256(abi.encode(region, district, risk));
    }

    function claimKey(bytes32 policyId, bytes32 eventId) public pure returns (bytes32) {
        return keccak256(abi.encode(policyId, eventId));
    }

    function claimOf(bytes32 policyId, bytes32 eventId) external view returns (Result memory, State[] memory) {
        bytes32 key = claimKey(policyId, eventId);
        return (results[key], history[key]);
    }

    // ── Кошелёк. Один баланс на контракт, заявка определяется полисом и событием.

    // asOf — дата рассмотрения. Время блока не используется, чтобы прогон повторялся.
    function submit(Policy memory policy, Event memory incident, Evidence[] memory evidence, uint32 asOf)
        external onlyOwner returns (Receipt memory receipt)
    {
        bytes32 key = claimKey(policy.id, incident.id);
        bool keyed = policy.id != 0 && incident.id != 0;
        State[] storage path = history[key];
        if (keyed && path.length != 0 && results[key].state != State.WAITING_DATA) {
            // Заявка завершена. Повторное начисление исключено.
            emit Duplicate(key, results[key].state);
            receipt.result = results[key];
            receipt.history = path;
            receipt.duplicate = true;
            receipt.balanceKopecks = balanceKopecks;
            return receipt;
        }

        Check[] memory checks;
        (receipt.result, checks) = evaluate(policy, incident, evidence, asOf);
        receipt.creditedKopecks = receipt.result.amountKopecks;
        require(balanceKopecks + receipt.creditedKopecks <= MAX_KOPECKS, "balance");
        balanceKopecks += receipt.creditedKopecks;
        receipt.balanceKopecks = balanceKopecks;

        if (keyed) {
            if (path.length == 0) {
                _move(key, path, State.POLICY_ACTIVE);
                _move(key, path, State.EVENT_REPORTED);
            }
            _move(key, path, State.CHECKING);
            _move(key, path, receipt.result.state);
            results[key] = receipt.result;
            receipt.history = path;
        } else {
            // Без идентификаторов заявку не к чему привязать. Отвечаем, но не храним.
            receipt.history = new State[](4);
            receipt.history[1] = State.EVENT_REPORTED;
            receipt.history[2] = State.CHECKING;
            receipt.history[3] = receipt.result.state;
        }
        for (uint256 i = 0; i < checks.length; i++) {
            emit EvidenceChecked(key, evidence[i].id, evidence[i].condition, checks[i]);
        }
        emit Decided(key, policy.id, incident.id, asOf, receipt.result);
        if (receipt.creditedKopecks != 0) emit Credited(key, receipt.creditedKopecks, balanceKopecks);
    }

    function _move(bytes32 key, State[] storage path, State next) private {
        path.push(next);
        emit StateChanged(key, next);
    }

    // ── Решение. Чистый расчёт без изменения баланса.

    function evaluate(Policy memory policy, Event memory incident, Evidence[] memory evidence, uint32 asOf)
        public view returns (Result memory result, Check[] memory checks)
    {
        require(_isDate(asOf), "asOf");
        require(evidence.length <= MAX_EVIDENCE, "evidence");
        uint32 fields = _invalidFields(policy, incident, evidence, asOf);
        if (fields != 0) {
            result.gaps = fields;
            _decide(result, Decision.NOT_ENOUGH_DATA, Rule.INPUT, 0);
            return (result, checks);
        }
        checks = _checkEvidence(policy, incident, evidence, asOf);
        Flags memory flags = _summarize(result, evidence, checks);
        (result.independent, result.sources) = _independent(evidence, checks);
        _apply(result, flags, policy, incident);
    }

    // Правила применяются сверху вниз, срабатывает первое подходящее.
    function _apply(Result memory result, Flags memory flags, Policy memory policy, Event memory incident)
        private view
    {
        if (flags.notCovered) return _decide(result, Decision.NO_PAY, Rule.COVERAGE, 0);
        if (flags.outside != Check.UNVERIFIED) {
            if (result.accepted[0] != 0) return _decide(result, Decision.MANUAL_REVIEW, Rule.ACT_CONFLICT, 0);
            return _decide(result, Decision.NO_PAY,
                flags.outside == Check.OUTSIDE_ZONE ? Rule.ZONE : Rule.PERIOD, 0);
        }
        uint32 from = hazardFrom[hazardKey(policy.region, policy.district, incident.risk)];
        if (from != 0 && (policy.issuedAt > from || incident.date < from)) {
            return _decide(result, Decision.MANUAL_REVIEW, Rule.HAZARD, 0);
        }
        uint64 limit = sownAreaM2[policy.district];
        if (limit == 0) limit = sownAreaM2[policy.region];
        if (limit != 0 && policy.areaM2 > limit) return _decide(result, Decision.MANUAL_REVIEW, Rule.AREA, 0);
        if (flags.noDamage) {
            if (result.accepted[2] != 0) return _decide(result, Decision.MANUAL_REVIEW, Rule.FIELD_CONFLICT, 0);
            if (result.accepted[0] != 0) return _decide(result, Decision.MANUAL_REVIEW, Rule.NO_DAMAGE, 0);
        }
        if (flags.missing != 0) {
            result.gaps = flags.missing;
            return _decide(result, Decision.NOT_ENOUGH_DATA, Rule.EVIDENCE_MISSING, 0);
        }
        if (result.independent < 2) {
            result.gaps = GAP_SOURCES;
            return _decide(result, Decision.NOT_ENOUGH_DATA, Rule.SOURCES_MISSING, 0);
        }
        _decide(result, Decision.PAY_ADVANCE, Rule.ALL_CONFIRMED, policy.sumKopecks);
    }

    function _decide(Result memory result, Decision decision, Rule rule, uint64 sumKopecks) private pure {
        result.decision = decision;
        result.rule = rule;
        if (decision == Decision.PAY_ADVANCE) {
            result.state = State.ADVANCE_PAID;
            // 30 % по условиям кейса. Целые копейки, половину округляем вверх.
            result.amountKopecks = uint64((uint256(sumKopecks) * 3 + 5) / 10);
        } else if (decision == Decision.NO_PAY) {
            result.state = State.REJECTED;
        } else if (decision == Decision.MANUAL_REVIEW) {
            result.state = State.MANUAL_REVIEW;
        } else {
            result.state = State.WAITING_DATA;
        }
    }

    // Биты идут в порядке полей JS-версии: policy.id … event.date, evidence.
    function _invalidFields(Policy memory policy, Event memory incident, Evidence[] memory evidence, uint32 asOf)
        private pure returns (uint32 fields)
    {
        if (policy.id == 0) fields |= FIELD;
        if (policy.fieldId == 0) fields |= FIELD << 1;
        if (policy.region == 0) fields |= FIELD << 2;
        if (policy.district == 0) fields |= FIELD << 3;
        if (policy.program == 0) fields |= FIELD << 4;
        if (policy.crop == 0) fields |= FIELD << 5;
        if (!_isDate(policy.start)) fields |= FIELD << 6;
        if (!_isDate(policy.end) || (_isDate(policy.start) && policy.start > policy.end)) fields |= FIELD << 7;
        if (!_isDate(policy.issuedAt)) fields |= FIELD << 8;
        if (!_isList(policy.risks)) fields |= FIELD << 9;
        if (policy.agriculturalUse != 1 && policy.agriculturalUse != 2) fields |= FIELD << 10;
        if (policy.areaM2 == 0) fields |= FIELD << 11;
        if (policy.sumKopecks < 2 || policy.sumKopecks > MAX_KOPECKS) fields |= FIELD << 12;
        if (policy.advanceShareBp != 3000) fields |= FIELD << 13;
        if (incident.id == 0) fields |= FIELD << 14;
        if (incident.risk == 0) fields |= FIELD << 15;
        if (!_isDate(incident.date) || incident.date > asOf) fields |= FIELD << 16;
        for (uint256 i = 0; i < evidence.length; i++) {
            bool bad = evidence[i].id == 0;
            for (uint256 j = 0; j < i && !bad; j++) bad = evidence[j].id == evidence[i].id;
            if (bad) {
                fields |= FIELD << 17;
                break;
            }
        }
    }

    // ── Проверка документов.

    function _checkEvidence(Policy memory policy, Event memory incident, Evidence[] memory evidence, uint32 asOf)
        private view returns (Check[] memory checks)
    {
        uint256 n = evidence.length;
        checks = new Check[](n);
        uint32 introduced;
        for (uint256 i = 0; i < n; i++) {
            checks[i] = _checkRecord(evidence[i], policy, incident, evidence, asOf);
            if (checks[i] == Check.ACCEPTED && evidence[i].condition == 1 &&
                (introduced == 0 || evidence[i].date < introduced)) introduced = evidence[i].date;
        }
        // Режим ЧС уже введён к моменту оформления полиса. Риск известен, покрытия нет.
        if (introduced != 0 && policy.issuedAt >= introduced) {
            for (uint256 i = 0; i < n; i++) {
                if (evidence[i].condition == 2 && checks[i] == Check.ACCEPTED) checks[i] = Check.NOT_COVERED;
            }
        }
        // Сообщение засчитывается только вместе с принятым актом того же первоисточника.
        for (uint256 i = 0; i < n; i++) {
            if (checks[i] != Check.NOTICE) continue;
            bool backed;
            for (uint256 j = 0; j < n && !backed; j++) {
                backed = checks[j] == Check.ACCEPTED && evidence[j].condition == 1 &&
                    evidence[j].method == LEGAL_ACT && evidence[j].origin == evidence[i].origin;
            }
            checks[i] = backed && evidence[i].region == policy.region &&
                _covers(evidence[i].districts, policy.district) ? Check.ACCEPTED : Check.EXCLUDED;
        }
    }

    function _checkRecord(Evidence memory record, Policy memory policy, Event memory incident,
        Evidence[] memory evidence, uint32 asOf) private view returns (Check)
    {
        if (!record.verified) return Check.UNVERIFIED;
        if (record.issuer == 0 || record.method == 0 || record.origin == 0 || record.url == 0 ||
            record.region == 0 || record.finding == 0) return Check.EXCLUDED;
        if (!_isDate(record.date) || !_isList(record.districts)) return Check.EXCLUDED;
        if (record.date > asOf) return Check.EXCLUDED;
        // Реквизиты известного акта берём из официальной публикации, а не из заявки.
        Act storage act = acts[record.originKey];
        bool known = record.condition == 1 && record.method == LEGAL_ACT && act.exists;
        if (known && (act.date != record.date || act.region != record.region)) return Check.EXCLUDED;
        if (record.eventId != 0 && record.eventId != incident.id) return Check.EXCLUDED;
        bytes32[] memory zone = record.districts;
        if (known) zone = act.districts;
        bool local = record.region == policy.region && _covers(zone, policy.district);
        bool sameSeason = record.date / 10000 == incident.date / 10000;

        if (record.condition == 1) {
            if (!sameSeason || record.finding != EMERGENCY ||
                (known ? act.landUse : record.landUse) != AGRICULTURAL) return Check.EXCLUDED;
            if (record.method == OFFICIAL_NOTICE) return Check.NOTICE;
            if (record.method != LEGAL_ACT) return Check.EXCLUDED;
            if (!local || policy.agriculturalUse != 2) return Check.OUTSIDE_ZONE;
            uint32 revokedAt = known ? act.revokedAt : record.revokedAt;
            if (_isDate(revokedAt) && incident.date > revokedAt) return Check.OUTSIDE_PERIOD;
            return Check.ACCEPTED;
        }
        if (!local) return Check.EXCLUDED;
        if (record.condition == 2) {
            if (record.finding != POLICY_RECORD || record.policyId != policy.id) return Check.EXCLUDED;
            if (policy.issuedAt > incident.date) return Check.NOT_COVERED;
            if (incident.date < policy.start || incident.date > policy.end) return Check.NOT_COVERED;
            if (policy.program != PROGRAM) return Check.NOT_COVERED;
            if (!_has(policy.risks, incident.risk)) return Check.NOT_COVERED;
            return Check.ACCEPTED;
        }
        if (record.condition == 3) {
            if (record.fieldId != policy.fieldId || record.eventId != incident.id) return Check.EXCLUDED;
            // Пересказ акта о ЧС не подтверждает ущерб на конкретном поле.
            if (_isActOrigin(record.originKey, evidence)) return Check.EXCLUDED;
            if (!damageMethod[record.methodTrim]) return Check.EXCLUDED;
            if (!sameSeason || record.date < incident.date) return Check.EXCLUDED;
            if (record.finding == NO_DAMAGE) return Check.NO_DAMAGE;
            if (record.finding == DAMAGE) return Check.ACCEPTED;
        }
        return Check.EXCLUDED;
    }

    // Первоисточник акта: запись справочника или любой документ U1 из заявки.
    function _isActOrigin(bytes32 originKey, Evidence[] memory evidence) private view returns (bool) {
        if (acts[originKey].exists) return true;
        for (uint256 i = 0; i < evidence.length; i++) {
            if (evidence[i].condition == 1 && evidence[i].originKey == originKey) return true;
        }
        return false;
    }

    function _summarize(Result memory result, Evidence[] memory evidence, Check[] memory checks)
        private pure returns (Flags memory flags)
    {
        uint256 negative;
        for (uint256 i = 0; i < checks.length; i++) {
            Check check = checks[i];
            uint256 condition = evidence[i].condition;
            if (check == Check.ACCEPTED) {
                result.accepted[condition - 1]++;
            } else if (check >= Check.OUTSIDE_ZONE) {
                negative |= 1 << condition;
                if (check == Check.NOT_COVERED) flags.notCovered = true;
                else if (check == Check.NO_DAMAGE) flags.noDamage = true;
                else if (flags.outside == Check.UNVERIFIED) flags.outside = check;
            }
        }
        for (uint256 k = 0; k < 3; k++) {
            bool against = (negative & (2 << k)) != 0;
            if (result.accepted[k] != 0) {
                result.conditions[k] = against ? Cond.CONFLICT : Cond.CONFIRMED;
            } else if (against) {
                result.conditions[k] = Cond.NEGATIVE;
            } else {
                result.conditions[k] = Cond.MISSING;
                flags.missing |= uint32(1 << k);
            }
        }
    }

    // ── Независимость источников.

    function _isSource(Evidence memory record, Check check) private pure returns (bool) {
        return check == Check.ACCEPTED && !(record.condition == 1 && record.method == OFFICIAL_NOTICE);
    }

    // Автор и метод первоисточника. Если документы ссылаются на один акт, его реквизиты
    // имеют приоритет. Спорное авторство для обоснования независимости не используем.
    function _primary(Evidence[] memory evidence, Check[] memory checks, uint256 from)
        private pure returns (bool agreed, uint256 first)
    {
        bytes32 origin = evidence[from].originKey;
        bool hasAct;
        for (uint256 i = from; i < evidence.length && !hasAct; i++) {
            hasAct = evidence[i].condition == 1 && evidence[i].originKey == origin && _isSource(evidence[i], checks[i]);
        }
        first = type(uint256).max;
        for (uint256 i = from; i < evidence.length; i++) {
            if (evidence[i].originKey != origin || !_isSource(evidence[i], checks[i])) continue;
            if (hasAct && evidence[i].condition != 1) continue;
            if (first == type(uint256).max) first = i;
            else if (evidence[i].issuer != evidence[first].issuer ||
                evidence[i].methodKey != evidence[first].methodKey) return (false, first);
        }
        return (true, first);
    }

    // Максимальное паросочетание организаций и методов, чтобы не зависеть
    // от первого попавшегося сочетания при выборе независимых подтверждений.
    function _independent(Evidence[] memory evidence, Check[] memory checks)
        private pure returns (uint8 count, uint64 sources)
    {
        uint256 n = evidence.length;
        Graph memory graph;
        graph.doc = new uint256[](n);
        graph.issuer = new bytes32[](n);
        graph.method = new bytes32[](n);
        for (uint256 i = 0; i < n; i++) {
            if (!_isSource(evidence[i], checks[i])) continue;
            bool repeated;
            for (uint256 j = 0; j < i && !repeated; j++) {
                repeated = evidence[j].originKey == evidence[i].originKey && _isSource(evidence[j], checks[j]);
            }
            if (repeated) continue;
            (bool agreed, uint256 first) = _primary(evidence, checks, i);
            if (!agreed) continue;
            graph.doc[graph.n] = first;
            graph.issuer[graph.n] = evidence[first].issuer;
            graph.method[graph.n] = evidence[first].methodKey;
            graph.n++;
        }
        graph.taken = new uint256[](graph.n);
        for (uint256 s = 0; s < graph.n; s++) {
            if (_slot(graph.issuer, graph.issuer[s]) != s) continue;
            graph.seen = new bool[](graph.n);
            _pair(graph, graph.issuer[s]);
        }
        for (uint256 m = 0; m < graph.n; m++) {
            if (graph.taken[m] == 0) continue;
            count++;
            sources |= uint64(1) << uint64(graph.doc[graph.taken[m] - 1]);
        }
    }

    function _pair(Graph memory graph, bytes32 issuer) private pure returns (bool) {
        for (uint256 s = 0; s < graph.n; s++) {
            if (graph.issuer[s] != issuer) continue;
            uint256 m = _slot(graph.method, graph.method[s]);
            if (graph.seen[m]) continue;
            graph.seen[m] = true;
            uint256 previous = graph.taken[m];
            if (previous == 0 || _pair(graph, graph.issuer[previous - 1])) {
                graph.taken[m] = s + 1;
                return true;
            }
        }
        return false;
    }

    // Номер первого вхождения значения.
    function _slot(bytes32[] memory list, bytes32 value) private pure returns (uint256 i) {
        while (list[i] != value) i++;
    }

    // ── Мелкие проверки.

    function _isDate(uint32 value) private pure returns (bool) {
        uint256 year = value / 10000;
        uint256 month = (value / 100) % 100;
        uint256 day = value % 100;
        if (year > 9999 || month == 0 || month > 12 || day == 0) return false;
        uint256 last = 31;
        if (month == 2) last = year % 4 == 0 && (year % 100 != 0 || year % 400 == 0) ? 29 : 28;
        else if (month == 4 || month == 6 || month == 9 || month == 11) last = 30;
        return day <= last;
    }

    function _isList(bytes32[] memory list) private pure returns (bool) {
        return list.length != 0 && !_has(list, 0);
    }

    function _has(bytes32[] memory list, bytes32 value) private pure returns (bool) {
        for (uint256 i = 0; i < list.length; i++) {
            if (list[i] == value) return true;
        }
        return false;
    }

    function _covers(bytes32[] memory districts, bytes32 district) private pure returns (bool) {
        return _has(districts, ANY_DISTRICT) || _has(districts, district);
    }
}
