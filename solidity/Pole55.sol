// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

// Поле 55 · аванс по агрострахованию при ЧС. Правила те же, что в src/contract.js, src/evidence.js
// и src/wallet.js. Контракт учебный, настоящие деньги не переводятся, баланс кошелька хранится числом в копейках.
// Названия передаются как keccak256 от нормализованного текста, а даты как число ГГГГММДД.
// Ноль означает «не заполнено». Номер акта, ссылка и риск передаются текстом, потому что по ним идёт поиск.
contract Pole55 {
    enum Decision { NOT_ENOUGH_DATA, NO_PAY, MANUAL_REVIEW, PAY_ADVANCE }
    enum State { POLICY_ACTIVE, EVENT_REPORTED, CHECKING, ADVANCE_PAID, REJECTED, WAITING_DATA, MANUAL_REVIEW }
    // Номер правила совпадает с приоритетом в таблице решений. DOUBLE_CLAIM ставит кошелёк.
    enum Rule {
        NONE, INPUT, COVERAGE, ACT_CONFLICT, ZONE, PERIOD, HAZARD, AREA, FIELD_CONFLICT,
        NO_DAMAGE, EVIDENCE_MISSING, SOURCES_MISSING, NOTICE, DOUBT, ALL_CONFIRMED, DOUBLE_CLAIM
    }
    // Итог проверки одного документа. Итог NOTICE промежуточный, сообщение ждёт сверки с актом.
    enum Check { UNVERIFIED, EXCLUDED, NOTICE, OUTSIDE_ZONE, OUTSIDE_PERIOD, NOT_COVERED, NO_DAMAGE, ACCEPTED }
    // Итог по условию U1–U3.
    enum Cond { NOT_CHECKED, MISSING, CONFIRMED, NEGATIVE, CONFLICT }

    struct Policy {
        bytes32 id; // как в заявке, для сверки с документами
        bytes32 idKey; // без крайних пробелов, для ключа заявки
        bytes32 fieldId;
        bytes32 fieldKey;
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
        bytes32 idKey;
        string risk; // нормализованный текст
        uint32 date;
        // Срок письменного уведомления. Даты необязательны, 0 означает, что дата не указана.
        uint32 knownAt; // когда страхователь узнал о событии
        uint32 reportedAt; // когда сообщил страховщику
        uint32 noticeDeadline; // последний день срока в рабочих днях от knownAt
    }

    struct Evidence {
        bytes32 id;
        uint8 condition; // 1, 2, 3 = U1, U2, U3
        bool verified;
        bytes32 issuer; // без крайних пробелов, в нижнем регистре
        bytes32 method; // код метода
        bytes32 methodKey; // без крайних пробелов, в нижнем регистре
        string origin; // нормализованный текст
        string url; // нормализованный текст
        uint32 date;
        bytes32 region;
        bytes32[] districts;
        bytes32 landUse;
        bytes32 finding;
        bytes32 policyId;
        bytes32 fieldId;
        bytes32 eventId;
        uint32 observedAt; // день съёмки или осмотра, 0 если не указан
        uint32 shotAt; // дата из имени сцены в ссылке, 0 если её нет
        // Условия договора по записи реестра (U2) и дата события по заключению (U3).
        uint64 sumKopecks;
        uint32 start;
        uint32 end;
        uint64 areaM2;
        uint32 damageDate;
    }

    struct Result {
        Decision decision;
        State state;
        Rule rule;
        uint64 amountKopecks;
        uint8 independent; // число независимых источников
        uint64 sources; // какие документы засчитаны как независимые, бит = номер в заявке
        uint32 gaps; // недостающие данные, см. GAP_*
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

    // Акт, сверенный с официальной публикацией. Реквизиты, зона и срок берутся отсюда, а не из заявки.
    struct Act {
        string key; // номер опубликования
        string[] aliases; // другие записи того же акта, например номер распоряжения
        string url;
        uint32 date;
        bytes32 region;
        bytes32[] districts;
        bytes32 landUse;
        uint32 revokedAt; // 0, если режим не отменён
        uint32 phenomenaFrom; // начало опасных явлений по преамбуле, 0 если не указано
        bytes32 level; // уровень режима ЧС, 0 если не указан
    }

    // Наблюдение гидрометслужбы по району за сезон.
    struct Hazard {
        bytes32 region;
        bytes32 district;
        string risk; // нормализованное название риска или его вариант из справочника
        uint32 from;
    }

    struct Pack {
        uint32 asOf;
        Act[] acts;
        bytes32[] origin;
        bytes32[] url;
        uint256[] act; // номер записи справочника + 1 для принятого акта
    }

    struct Flags {
        bool notCovered;
        bool noDamage;
        bool zone;
        bool period;
        bool doubt; // проверенный документ не учтён либо реестр или заключение расходятся с заявкой
        uint32 missing;
        uint32 phenomenaFrom;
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
    bytes32 constant PROGRAM = keccak256(unicode"чс");
    bytes32 constant REGIONAL = keccak256("regional");
    bytes32 constant INTERREGIONAL = keccak256("interregional");
    bytes32 constant FEDERAL = keccak256("federal");

    bytes32 constant ANY_DISTRICT = bytes32(type(uint256).max); // «*», все районы региона
    uint64 constant MAX_KOPECKS = 9007199254740991; // 2^53 − 1, предел целых в JS-версии
    uint256 constant MAX_EVIDENCE = 64;
    // Биты gaps: 0–2 для условий U1–U3, 3 для независимых источников, с 8-го для полей входа.
    uint32 constant GAP_SOURCES = 8;
    uint32 constant FIELD = 256;
    uint256 constant NOWHERE = type(uint256).max;

    address public immutable owner;
    uint64 public balanceKopecks;
    uint32 public asOfLimit; // дата среза справочника, позже неё заявки не рассматриваются
    uint8 public minSources = 2; // число независимых источников для выплаты

    Act[] public acts;
    Hazard[] private hazards;
    mapping(bytes32 => uint64) public sownAreaM2; // район или регион → посевная площадь
    mapping(bytes32 => uint64) public districtAreaM2; // район → вся территория
    mapping(bytes32 => bool) public damageMethod; // чем можно подтвердить ущерб на поле
    mapping(bytes32 => Result) private results; // ключ из полиса и события
    mapping(bytes32 => State[]) private history;
    mapping(bytes32 => bytes32) public fieldClaim; // поле и сезон → заявка, дошедшая до выплаты или человека

    event ReferenceChanged(bytes32 indexed kind, bytes32 indexed key);
    event StateChanged(bytes32 indexed claim, State state);
    event EvidenceChecked(bytes32 indexed claim, bytes32 indexed evidenceId, uint8 condition, Check result);
    event Decided(bytes32 indexed claim, bytes32 indexed policyId, bytes32 indexed eventId, uint32 asOf, Result result);
    event Credited(bytes32 indexed claim, uint64 amountKopecks, uint64 balanceKopecks);
    event Duplicate(bytes32 indexed claim, State state);
    event DoubleClaim(bytes32 indexed claim, bytes32 indexed earlier);

    modifier onlyOwner() {
        require(msg.sender == owner, "owner");
        _;
    }

    constructor() {
        owner = msg.sender;
    }

    // ── Справочник. Правила ниже не меняются, когда меняются акты и статистика.

    function setAsOf(uint32 date) external onlyOwner {
        asOfLimit = date;
        emit ReferenceChanged("asOf", bytes32(uint256(date)));
    }

    function setMinSources(uint8 count) external onlyOwner {
        minSources = count;
        emit ReferenceChanged("minSources", bytes32(uint256(count)));
    }

    // Добавляет акт или заменяет запись с тем же номером опубликования.
    function setAct(Act calldata act) external onlyOwner {
        bytes32 key = keccak256(bytes(act.key));
        uint256 i;
        while (i < acts.length && keccak256(bytes(acts[i].key)) != key) i++;
        if (i == acts.length) acts.push();
        acts[i] = act;
        emit ReferenceChanged("act", key);
    }

    function removeActs() external onlyOwner {
        delete acts;
        emit ReferenceChanged("act", 0);
    }

    // Записи просматриваются в порядке добавления.
    function addHazard(Hazard calldata hazard) external onlyOwner {
        hazards.push(hazard);
        emit ReferenceChanged("hazard", hazard.district);
    }

    function removeHazards() external onlyOwner {
        delete hazards;
        emit ReferenceChanged("hazard", 0);
    }

    // areaM2 = 0 удаляет запись. Запись района имеет приоритет над записью региона.
    function setSownArea(bytes32 territory, uint64 areaM2) external onlyOwner {
        sownAreaM2[territory] = areaM2;
        emit ReferenceChanged("sownArea", territory);
    }

    // areaM2 = 0 удаляет запись. Поле не может быть больше района.
    function setDistrictArea(bytes32 district, uint64 areaM2) external onlyOwner {
        districtAreaM2[district] = areaM2;
        emit ReferenceChanged("districtArea", district);
    }

    function setDamageMethod(bytes32 method, bool allowed) external onlyOwner {
        damageMethod[method] = allowed;
        emit ReferenceChanged("damageMethod", method);
    }

    function claimKey(bytes32 policyKey, bytes32 eventKey) public pure returns (bytes32) {
        return keccak256(abi.encode(policyKey, eventKey));
    }

    function claimOf(bytes32 policyKey, bytes32 eventKey) external view returns (Result memory, State[] memory) {
        bytes32 key = claimKey(policyKey, eventKey);
        return (results[key], history[key]);
    }

    // ── Кошелёк. Один баланс на контракт, заявка определяется полисом и событием.

    function submit(Policy memory policy, Event memory incident, Evidence[] memory evidence, uint32 asOf)
        external onlyOwner returns (Receipt memory receipt)
    {
        bytes32 key = claimKey(policy.idKey, incident.idKey);
        bool keyed = policy.idKey != 0 && incident.idKey != 0;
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
        _oncePerSeason(receipt.result, key, keyed, keccak256(abi.encode(policy.fieldKey, incident.date / 10000)));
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
            // Заявку без идентификаторов не к чему привязать. Ответ возвращается, но не сохраняется.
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

    // Одно поле получает аванс один раз за сезон. Новый номер события или второй полис
    // на то же поле не открывают вторую выплату. Такую заявку разбирает человек.
    function _oncePerSeason(Result memory result, bytes32 key, bool keyed, bytes32 season) private {
        bytes32 earlier = result.decision == Decision.PAY_ADVANCE ? fieldClaim[season] : bytes32(0);
        if (earlier != 0 && earlier != key) {
            result.decision = Decision.MANUAL_REVIEW;
            result.state = State.MANUAL_REVIEW;
            result.rule = Rule.DOUBLE_CLAIM;
            result.amountKopecks = 0;
            emit DoubleClaim(key, earlier);
        }
        if (keyed && earlier == 0 && (result.state == State.ADVANCE_PAID || result.state == State.MANUAL_REVIEW)) {
            fieldClaim[season] = key;
        }
    }

    function _move(bytes32 key, State[] storage path, State next) private {
        path.push(next);
        emit StateChanged(key, next);
    }

    // ── Решение. Расчёт без изменения баланса.

    // asOf задаёт дату рассмотрения, при 0 берётся дата среза. Перенести проверку позже среза нельзя.
    // Время блока не используется, чтобы прогон повторялся.
    function evaluate(Policy memory policy, Event memory incident, Evidence[] memory evidence, uint32 asOf)
        public view returns (Result memory result, Check[] memory checks)
    {
        require(evidence.length <= MAX_EVIDENCE, "evidence");
        Pack memory pack;
        pack.asOf = asOf != 0 && _isDate(asOf) && asOf <= asOfLimit ? asOf : asOfLimit;
        uint32 fields = _invalidFields(policy, incident, evidence, pack.asOf);
        if (asOf != 0 && asOf != pack.asOf) fields |= FIELD << 20;
        if (fields != 0) {
            result.gaps = fields;
            _decide(result, Decision.NOT_ENOUGH_DATA, Rule.INPUT, 0);
            return (result, checks);
        }
        pack.acts = acts;
        checks = _checkEvidence(pack, policy, incident, evidence);
        Flags memory flags = _summarize(result, pack, policy, incident, evidence, checks);
        (result.independent, result.sources) = _independent(pack, evidence, checks);
        _apply(result, flags, policy, incident);
    }

    // Правила применяются сверху вниз, срабатывает первое подходящее.
    function _apply(Result memory result, Flags memory flags, Policy memory policy, Event memory incident)
        private view
    {
        if (flags.notCovered) return _decide(result, Decision.NO_PAY, Rule.COVERAGE, 0);
        if (flags.zone || flags.period) {
            if (result.accepted[0] != 0) return _decide(result, Decision.MANUAL_REVIEW, Rule.ACT_CONFLICT, 0);
            return _decide(result, Decision.NO_PAY, flags.zone ? Rule.ZONE : Rule.PERIOD, 0);
        }
        if (_hazard(flags, policy, incident, result.accepted[0] > 0)) return _decide(result, Decision.MANUAL_REVIEW, Rule.HAZARD, 0);
        // Сначала вся территория района, затем посевная площадь района или региона.
        uint64 limit = districtAreaM2[policy.district];
        if (limit != 0 && policy.areaM2 > limit) return _decide(result, Decision.MANUAL_REVIEW, Rule.AREA, 0);
        limit = sownAreaM2[policy.district];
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
        if (result.independent < minSources) {
            result.gaps = GAP_SOURCES;
            return _decide(result, Decision.NOT_ENOUGH_DATA, Rule.SOURCES_MISSING, 0);
        }
        // Опоздание с письменным уведомлением не ведёт к отказу, заявку разбирает человек.
        if (incident.knownAt != 0 && incident.reportedAt != 0 && incident.reportedAt > incident.noticeDeadline) {
            return _decide(result, Decision.MANUAL_REVIEW, Rule.NOTICE, 0);
        }
        // Последняя проверка перед выплатой ищет документы, которые расчёт не учёл или не смог сверить с заявкой.
        if (flags.doubt) return _decide(result, Decision.MANUAL_REVIEW, Rule.DOUBT, 0);
        _decide(result, Decision.PAY_ADVANCE, Rule.ALL_CONFIRMED, policy.sumKopecks);
    }

    // Отдельные записи справочника задают допустимые варианты названия явления.
    function _hazard(Flags memory flags, Policy memory policy, Event memory incident, bool hasAct) private view returns (bool) {
        Hazard[] memory list = hazards;
        bool local;
        for (uint256 i = 0; i < list.length; i++) {
            if (list[i].region != policy.region || list[i].district != policy.district ||
                list[i].from / 10000 != incident.date / 10000) continue;
            local = true;
            if (keccak256(bytes(incident.risk)) != keccak256(bytes(list[i].risk))) continue;
            return policy.issuedAt > list[i].from || incident.date < list[i].from;
        }
        if (local && hasAct) return true;
        return flags.phenomenaFrom != 0 && policy.issuedAt >= flags.phenomenaFrom;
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

    // Биты идут в порядке полей JS-версии: policy.id … event.date, event.knownAt, event.reportedAt, evidence, asOf.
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
        if (bytes(incident.risk).length == 0) fields |= FIELD << 15;
        if (!_isDate(incident.date) || incident.date > asOf) fields |= FIELD << 16;
        if (incident.knownAt != 0 && (!_isDate(incident.knownAt) || incident.knownAt > asOf)) fields |= FIELD << 17;
        if (incident.reportedAt != 0 && (!_isDate(incident.reportedAt) || incident.reportedAt > asOf)) fields |= FIELD << 18;
        for (uint256 i = 0; i < evidence.length; i++) {
            bool bad = evidence[i].id == 0;
            for (uint256 j = 0; j < i && !bad; j++) bad = evidence[j].id == evidence[i].id;
            if (bad) {
                fields |= FIELD << 19;
                break;
            }
        }
    }

    // ── Проверка документов.

    function _checkEvidence(Pack memory pack, Policy memory policy, Event memory incident, Evidence[] memory evidence)
        private view returns (Check[] memory checks)
    {
        uint256 n = evidence.length;
        checks = new Check[](n);
        pack.origin = new bytes32[](n);
        pack.url = new bytes32[](n);
        pack.act = new uint256[](n);
        for (uint256 i = 0; i < n; i++) {
            pack.origin[i] = keccak256(bytes(evidence[i].origin));
            pack.url[i] = keccak256(bytes(evidence[i].url));
        }
        uint32 introduced;
        for (uint256 i = 0; i < n; i++) {
            (checks[i], pack.act[i]) = _checkRecord(pack, policy, incident, evidence, i);
            if (pack.act[i] == 0) continue;
            uint32 date = pack.acts[pack.act[i] - 1].date;
            if (introduced == 0 || date < introduced) introduced = date;
        }
        // Если покрытие началось в день введения режима ЧС или позже, риск уже известен и покрытия нет.
        if (introduced != 0 && (policy.issuedAt >= introduced || policy.start >= introduced)) {
            for (uint256 i = 0; i < n; i++) {
                if (evidence[i].condition == 2 && checks[i] == Check.ACCEPTED) checks[i] = Check.NOT_COVERED;
            }
        }
        // Сообщение засчитывается только вместе с принятым актом, на который оно ссылается.
        for (uint256 i = 0; i < n; i++) {
            if (checks[i] != Check.NOTICE) continue;
            uint256 cited = _findAct(pack.acts, bytes(evidence[i].origin));
            bool backed;
            for (uint256 j = 0; j < n && !backed; j++) {
                backed = pack.act[j] != 0 && (pack.act[j] == cited || pack.origin[j] == pack.origin[i]);
            }
            checks[i] = backed && _inZone(evidence[i].region, evidence[i].districts, policy)
                ? Check.ACCEPTED : Check.EXCLUDED;
        }
    }

    function _checkRecord(Pack memory pack, Policy memory policy, Event memory incident,
        Evidence[] memory evidence, uint256 i) private view returns (Check, uint256)
    {
        Evidence memory record = evidence[i];
        if (!record.verified) return (Check.UNVERIFIED, 0);
        if (record.issuer == 0 || record.method == 0 || bytes(record.origin).length == 0 ||
            bytes(record.url).length == 0 || record.region == 0 || record.finding == 0) return (Check.EXCLUDED, 0);
        if (!_isDate(record.date) || !_isList(record.districts)) return (Check.EXCLUDED, 0);
        if (record.date > pack.asOf) return (Check.EXCLUDED, 0);
        if (record.eventId != 0 && record.eventId != incident.id) return (Check.EXCLUDED, 0);
        bool sameSeason = record.date / 10000 == incident.date / 10000;
        if (record.condition == 1) return _checkAct(pack, policy, incident, record, sameSeason);
        if (!_inZone(record.region, record.districts, policy)) return (Check.EXCLUDED, 0);
        if (record.condition == 2) return (_checkPolicy(policy, incident, record), 0);
        if (record.condition == 3) return (_checkDamage(pack, policy, incident, evidence, i, sameSeason), 0);
        return (Check.EXCLUDED, 0);
    }

    // U1. Положительно принимается только акт из справочника.
    function _checkAct(Pack memory pack, Policy memory policy, Event memory incident,
        Evidence memory record, bool sameSeason) private pure returns (Check, uint256 found)
    {
        bool legal = record.method == LEGAL_ACT;
        if (legal) found = _findAct(pack.acts, bytes(record.origin));
        bool cited = _citesAct(pack.acts, record.url);
        // Номер публикации не совпадает со ссылкой на акт.
        if (legal && found == 0 && cited) return (Check.EXCLUDED, 0);
        bytes32 region = record.region;
        bytes32[] memory districts = record.districts;
        bytes32 landUse = record.landUse;
        uint32 revokedAt;
        if (found != 0) {
            Act memory act = pack.acts[found - 1];
            if (bytes(act.url).length != 0 && !cited) return (Check.EXCLUDED, 0);
            if (act.date != record.date || act.region != record.region) return (Check.EXCLUDED, 0);
            // Локальные и муниципальные режимы ЧС не покрываются.
            if (act.level != 0 && act.level != REGIONAL && act.level != INTERREGIONAL && act.level != FEDERAL) {
                return (Check.EXCLUDED, 0);
            }
            (region, districts, landUse, revokedAt) = (act.region, act.districts, act.landUse, act.revokedAt);
        }
        if (!sameSeason || record.finding != EMERGENCY || landUse != AGRICULTURAL) return (Check.EXCLUDED, 0);
        if (record.method == OFFICIAL_NOTICE) return (Check.NOTICE, 0);
        if (!legal) return (Check.EXCLUDED, 0);
        if (!_inZone(region, districts, policy)) return (Check.OUTSIDE_ZONE, 0);
        // Акта нет в справочнике. Его нужно сверить с первоисточником.
        if (found == 0) return (Check.EXCLUDED, 0);
        if (policy.agriculturalUse != 2) return (Check.OUTSIDE_ZONE, 0);
        if (_isDate(revokedAt) && incident.date > revokedAt) return (Check.OUTSIDE_PERIOD, 0);
        return (Check.ACCEPTED, found);
    }

    // U2. Запись о полисе и покрытие на дату события.
    function _checkPolicy(Policy memory policy, Event memory incident, Evidence memory record)
        private pure returns (Check)
    {
        if (record.finding != POLICY_RECORD || record.policyId != policy.id) return Check.EXCLUDED;
        if (policy.issuedAt > incident.date) return Check.NOT_COVERED;
        if (incident.date < policy.start || incident.date > policy.end) return Check.NOT_COVERED;
        if (policy.program != PROGRAM) return Check.NOT_COVERED;
        if (!_has(policy.risks, keccak256(bytes(incident.risk)))) return Check.NOT_COVERED;
        return Check.ACCEPTED;
    }

    // U3. Заключение по полю и событию.
    function _checkDamage(Pack memory pack, Policy memory policy, Event memory incident,
        Evidence[] memory evidence, uint256 i, bool sameSeason) private view returns (Check)
    {
        Evidence memory record = evidence[i];
        if (record.fieldId != policy.fieldId || record.eventId != incident.id) return Check.EXCLUDED;
        // Пересказ акта о ЧС не подтверждает ущерб на конкретном поле.
        for (uint256 j = 0; j < evidence.length; j++) {
            if (evidence[j].condition == 1 && (pack.origin[j] == pack.origin[i] || pack.url[j] == pack.url[i])) {
                return Check.EXCLUDED;
            }
        }
        if (_findAct(pack.acts, bytes(record.origin)) != 0 || _citesAct(pack.acts, record.url)) return Check.EXCLUDED;
        if (!damageMethod[record.method]) return Check.EXCLUDED;
        if (!sameSeason || record.date < incident.date) return Check.EXCLUDED;
        uint32 seen = record.observedAt;
        if (seen != 0 && (!_isDate(seen) || seen < incident.date || seen > record.date ||
            seen / 10000 != incident.date / 10000)) return Check.EXCLUDED;
        // В имени сцены Sentinel зашита дата съёмки. Она должна попадать в тот же период.
        seen = record.shotAt;
        if (seen != 0 && (seen < incident.date || seen / 10000 != incident.date / 10000)) return Check.EXCLUDED;
        if (record.finding == NO_DAMAGE) return Check.NO_DAMAGE;
        if (record.finding == DAMAGE) return Check.ACCEPTED;
        return Check.EXCLUDED;
    }

    function _inZone(bytes32 region, bytes32[] memory districts, Policy memory policy) private pure returns (bool) {
        return region == policy.region && (_has(districts, ANY_DISTRICT) || _has(districts, policy.district));
    }

    // Ищет акт по номеру опубликования или по номеру самого акта. Возвращает номер записи + 1.
    function _findAct(Act[] memory list, bytes memory origin) private pure returns (uint256) {
        for (uint256 i = 0; i < list.length; i++) {
            if (_find(origin, bytes(list[i].key), 0) != NOWHERE) return i + 1;
            for (uint256 j = 0; j < list[i].aliases.length; j++) {
                if (_hasWord(origin, bytes(list[i].aliases[j]))) return i + 1;
            }
        }
        return 0;
    }

    // Ссылка ведёт на публикацию одного из известных актов.
    function _citesAct(Act[] memory list, string memory url) private pure returns (bool) {
        bytes32 whole = keccak256(bytes(url));
        for (uint256 i = 0; i < list.length; i++) {
            if (_find(bytes(url), bytes(list[i].key), 0) != NOWHERE) return true;
            if (bytes(url).length != 0 && keccak256(bytes(list[i].url)) == whole) return true;
        }
        return false;
    }

    // Условия договора сверяются с реестром страховщика, дата события с обследованием. Заявка должна с ними совпасть.
    function _agrees(Evidence memory record, Policy memory policy, Event memory incident) private pure returns (bool) {
        if (record.condition == 2) {
            return record.date == policy.issuedAt && record.sumKopecks == policy.sumKopecks &&
                record.start == policy.start && record.end == policy.end && record.areaM2 == policy.areaM2;
        }
        return record.condition != 3 || record.damageDate == incident.date;
    }

    function _summarize(Result memory result, Pack memory pack, Policy memory policy, Event memory incident,
        Evidence[] memory evidence, Check[] memory checks) private pure returns (Flags memory flags)
    {
        uint256 negative;
        for (uint256 i = 0; i < checks.length; i++) {
            Check check = checks[i];
            uint256 condition = evidence[i].condition;
            if (flags.phenomenaFrom == 0 && pack.act[i] != 0) {
                flags.phenomenaFrom = pack.acts[pack.act[i] - 1].phenomenaFrom;
            }
            if (check == Check.ACCEPTED) {
                result.accepted[condition - 1]++;
                if (!_agrees(evidence[i], policy, incident)) flags.doubt = true;
            } else if (check == Check.EXCLUDED) {
                bytes32 finding = evidence[i].finding;
                if (finding != EMERGENCY && finding != POLICY_RECORD && finding != DAMAGE) flags.doubt = true;
            } else if (check >= Check.OUTSIDE_ZONE) {
                negative |= 1 << condition;
                if (check == Check.NOT_COVERED) flags.notCovered = true;
                else if (check == Check.NO_DAMAGE) flags.noDamage = true;
                else if (check == Check.OUTSIDE_ZONE) flags.zone = true;
                else flags.period = true;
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
    function _primary(Pack memory pack, Evidence[] memory evidence, Check[] memory checks, uint256 from)
        private pure returns (bool agreed, uint256 first)
    {
        bool hasAct;
        for (uint256 i = from; i < evidence.length && !hasAct; i++) {
            hasAct = evidence[i].condition == 1 && pack.origin[i] == pack.origin[from] &&
                _isSource(evidence[i], checks[i]);
        }
        first = NOWHERE;
        for (uint256 i = from; i < evidence.length; i++) {
            if (pack.origin[i] != pack.origin[from] || !_isSource(evidence[i], checks[i])) continue;
            if (hasAct && evidence[i].condition != 1) continue;
            if (first == NOWHERE) first = i;
            else if (evidence[i].issuer != evidence[first].issuer ||
                evidence[i].methodKey != evidence[first].methodKey) return (false, first);
        }
        return (true, first);
    }

    // Максимальное паросочетание организаций и методов, чтобы не зависеть
    // от первого попавшегося сочетания при выборе независимых подтверждений.
    function _independent(Pack memory pack, Evidence[] memory evidence, Check[] memory checks)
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
                repeated = pack.origin[j] == pack.origin[i] && _isSource(evidence[j], checks[j]);
            }
            if (repeated) continue;
            (bool agreed, uint256 first) = _primary(pack, evidence, checks, i);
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

    // ── Поиск по тексту. Строки уже нормализованы и записаны в UTF-8.

    // Позиция первого вхождения needle в text не раньше from или NOWHERE.
    function _find(bytes memory text, bytes memory needle, uint256 from) private pure returns (uint256) {
        uint256 size = needle.length;
        bytes32 wanted = keccak256(needle);
        for (uint256 at = from; at + size <= text.length; at++) {
            bytes32 piece;
            assembly ("memory-safe") {
                piece := keccak256(add(add(text, 32), at), size)
            }
            if (piece == wanted) return at;
        }
        return NOWHERE;
    }

    // Вхождение целым словом, если вплотную к нему нет цифры, латинской или русской буквы.
    function _hasWord(bytes memory text, bytes memory word) private pure returns (bool) {
        uint256 at = _find(text, word, 0);
        while (at != NOWHERE) {
            uint256 end = at + word.length;
            bool left = at > 0 && (_isPlain(text[at - 1]) || (at > 1 && _isRussian(text[at - 2], text[at - 1])));
            bool right = end < text.length &&
                (_isPlain(text[end]) || (end + 1 < text.length && _isRussian(text[end], text[end + 1])));
            if (!left && !right) return true;
            at = _find(text, word, at + 1);
        }
        return false;
    }

    // Цифра или a–z.
    function _isPlain(bytes1 char) private pure returns (bool) {
        return (char >= 0x30 && char <= 0x39) || (char >= 0x61 && char <= 0x7a);
    }

    // а–я в UTF-8: d0 b0–bf и d1 80–8f.
    function _isRussian(bytes1 lead, bytes1 tail) private pure returns (bool) {
        return (lead == 0xd0 && tail >= 0xb0) || (lead == 0xd1 && tail <= 0x8f);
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
}
