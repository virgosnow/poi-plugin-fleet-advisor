"""Replay the reviewed encounter decisions in adjudications.json, not arbitrary old JSON.

Run after the two Wiki tables have been compared: crossCheck describes the sources,
not the corrected rows. A rule accepts only its reviewed input(s) or its exact result.
"""
from copy import deepcopy


def air(power, status='verified', **extra):
    return dict(enemyAirPower=power, airStatus=status,
                airSuperiority=None if power is None else (3 * power + 1) // 2,
                airSupremacy=None if power is None else 3 * power) | extra


def ids(row):
    return [ship.get('apiId') for ship in row.get('enemyShips') or []]


def patterns(doc, node):
    entry = doc['nodes'].get(node, {})
    if entry.get('node') != node or set(entry.get('phases', {})) != {'base'}:
        raise ValueError(f"{doc['area']} {node}/base: missing node or changed phases")
    return entry['phases']['base']['patterns']


def checked(doc, node, number, api_ids, final=None, alternate=None):
    key = f"{doc['area']} {node}/base#{number}"
    rows = [r for r in patterns(doc, node) if r['pattern'] == number]
    if len(rows) != 1:
        raise ValueError(f'{key}: expected one pattern, found {len(rows)}')
    row = rows[0]
    if (ids(row) not in (api_ids, alternate) or row.get('escortFleet') or row.get('sameAsPattern')
            or row.get('stageUncertain') or row['finalForm'] is not final or row['availability'] is not None):
        raise ValueError(f'{key}: changed composition or stage: {ids(row)}')
    return row


def revise(doc, node, row, before, after=None, *legacy):
    after = after or before
    fields = {'airSource', 'airPowerEstimated'}.union(before, after, *legacy)
    current = {k: row[k] for k in fields if k in row}
    if current == after:
        return
    if current not in (before, *legacy):
        raise ValueError(f"{doc['area']} {node}/base#{row['pattern']}: unexpected source {current}")
    for key in fields - after.keys():
        row.pop(key, None)
    row.update(after)


def correct_line(doc, node, number, api_ids, power, field, recorded, **notes):
    row = checked(doc, node, number, api_ids, True if node == 'P' else None)
    target = air(power, **notes)
    revise(doc, node, row, air(power, **{field: recorded}), target)
    for issue in doc['validation'][:]:
        if (issue.get('kind'), issue.get('node'), issue.get('pattern'), issue.get('field')) != (
                'airLineInconsistency', node, number, field):
            continue
        if (issue['recorded'], issue['expected'], issue['enemyAirPower']) != (recorded, target[field], power):
            raise ValueError(f"{doc['area']} {node}/base#{number}: changed source finding")
        if node == 'E':
            issue['message'] = '日文原表空确线 343 与敌制空 115×3=345 不符；中文表同编成记为 345，已裁定采用 345'
        elif node == 'R':
            issue.update(severity='corrected', verifiedSource='https://zh.kcwiki.cn/wiki/7-5',
                         verifiedAt='2026-10-30', message='日文 Wiki 原表记为 394；根据敌制空 264 计算及中文 Wiki 记载修正为 396。')
        else:  # P#6 retains its source on the row and in the ledger.
            doc['validation'].remove(issue)


def observed(ship):
    return dict(ship, apiIdStatus='verified(kcnav)')


def review_k1(doc):
    donor = checked(doc, 'K1', 2, [1762, 1762, 1527, 1591, 1577, 1577])
    revise(doc, 'K1', donor, air(138, formation=['輪形']))
    replacement = observed(donor['enemyShips'][0])
    before = [1616, 1764, 1527, 1591, 1577, 1577]
    after = [1616, 1762, 1527, 1591, 1577, 1577]
    row = checked(doc, 'K1', 3, before, alternate=after)
    target = air(177, formation=['輪形', '複縦'], formationStatus='observed')
    if ids(row) == after:
        if row['enemyShips'][1] != replacement:
            raise ValueError('5-6 K1/base#3: unexpected replacement ship')
        revise(doc, 'K1', row, target)
    else:
        revise(doc, 'K1', row, air(177, formation=['輪形'], formationStatus='inherited'))
        row['enemyShips'][1] = replacement
        row.update(target)


def review_k(doc):
    rows = patterns(doc, 'K')
    if len(rows) not in (5, 6, 7) or [r['pattern'] for r in rows] != list(range(1, len(rows) + 1)):
        raise ValueError('6-4 K/base: changed pattern numbering')
    first = checked(doc, 'K', 1, [1528, 1542, 1527, 1554, 1575, 1575])
    second = checked(doc, 'K', 2, [1614, 1542, 1527, 1554, 1576, 1576])
    fifth = checked(doc, 'K', 5, [1617, 1543, 1527, 1554, 1576, 1576], True)
    j4 = checked(doc, 'J', 4, [1618, 1567, 1595, 1592, 1576, 1576])
    for donor, power in [(first, 28), (second, 100), (fifth, 126)]:
        revise(doc, 'K', donor, air(power, formation=['輪形']))
    revise(doc, 'J', j4, air(132, formation=['輪形']))
    for number, template, ships, power in [
        (6, fifth, [j4['enemyShips'][0], *fifth['enemyShips'][1:]], 132),
        (7, second, [*second['enemyShips'][:4], *first['enemyShips'][4:]], 100),
    ]:
        row = deepcopy(template)
        row.update(pattern=number, rowRef=None, source='kcnav', stageUncertain=True,
                   enemyShips=list(map(observed, ships)), formation=['輪形'], formationStatus='observed',
                   exp=None, hqLevelRange=None, appearanceRate=None, finalForm=None, availability=None,
                   **air(power, 'computed'))
        if any(ids(r) == ids(row) and r['pattern'] != number for r in rows):
            raise ValueError(f'6-4 K/base#{number}: composition already present elsewhere')
        if len(rows) < number:
            rows.append(row)
            doc['apiIdBackfill']['resolved'] += len(ships)
        elif rows[number - 1] != row:
            raise ValueError(f'6-4 K/base#{number}: unexpected existing pattern')


def apply_reviewed(doc):
    area = doc['area']
    if area == '7-4':
        correct_line(doc, 'E', 1, [1777, 1510, 1591, 1575, 1575, 1575], 115, 'airSupremacy', 343)
        source = 'https://m.kcwiki.cn/wiki/7-4'
        correct_line(doc, 'P', 6, [2062, 1592, 1622, 1622, 1572, 1571], 157, 'airSuperiority', 234,
                     airSource=source)
        p = checked(doc, 'P', 5, [2061, 1592, 1575, 1575, 1572, 1571], True)
        revise(doc, 'P', p, air(154), air(136, 'estimated', airPowerEstimated=True),
               air(160, airSource=source), air(160))
        m = checked(doc, 'M', 5, [2061, 1765, 1765, 1592, 1575, 1575], True)
        revise(doc, 'M', m, air(366), air(348, 'estimated', airPowerEstimated=True))
    elif area == '7-5':
        correct_line(doc, 'R', 4, [1778, 1778, 1595, 1592, 1622, 1622], 264, 'airSuperiority', 394,
                     airSuperioritySourceNote='日文 Wiki 原表记为 394；按敌制空 264×1.5 修正为 396，与中文 Wiki 一致。')
    elif area == '5-6':
        review_k1(doc)
    elif area == '6-4':
        h = checked(doc, 'H', 1, [1529, 1529, 1555, 1575, 1575, 1523])
        revise(doc, 'H', h, air(None, 'absent', formation=['単縦'], formationStatus='verified'),
               air(24, 'computed', formation=['単縦', '複縦'], formationStatus='observed'))
        for number, destroyer in [(4, 1577), (5, 1578)]:
            row = checked(doc, 'H', number, [1529, 1529, 1555, destroyer, destroyer, 1560], True)
            revise(doc, 'H', row, air(23))
        review_k(doc)
    elif area == '2-5':  # Keep the Japanese values; the contrary evidence must still be the reviewed pair.
        for node, api_ids, power, other in [
            ('C', [1523, 1522, 1576, 1576, 1502, 1502], 24, 23),
            ('L', [1525, 1523, 1524, 1576, 1502, 1502], 51, 52),
        ]:
            row = checked(doc, node, 1, api_ids)
            revise(doc, node, row, air(power))
            variants = doc['crossCheck']['nodes'][node]['kcwikiVariants'] or []
            if [v['air'] for v in variants if v['apiIds'] == api_ids] != [other]:
                raise ValueError(f'2-5 {node}/base#1: changed kcwiki evidence')
