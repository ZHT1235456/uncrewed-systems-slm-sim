import argparse
import hashlib
import json
import random
import re
import unicodedata
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SCHEMA = json.loads((ROOT / 'configs/tasks.json').read_text(encoding='utf-8'))
TASKS = [task['id'] for task in SCHEMA['tasks']]
CLASSES = (TASKS, SCHEMA['platforms'], list(range(1, 7)), SCHEMA['priorities'], [False, True], SCHEMA['diagnoses'])
FIELDS = ('task', 'platform', 'count', 'priority', 'returnHome', 'diagnosis')
SPLITS = ('train', 'validation', 'test')
TOKEN = re.compile(r'[a-z]+|\d+|[\u3400-\u9fff]|[^\s]')
SPECIAL = ['<pad>', '<unk>', '<cls>']
TASK_PHRASES = {
    'survey': ('测绘', '正射制图', '走航制图', 'mapping', 'orthomosaic'),
    'sample': ('水质采样', '采集水样', '取样', 'collect water samples', 'water sample'),
    'inspect': ('设施巡检', '巡检桩基', '检查泊位', 'inspect the pier', 'infrastructure inspection'),
    'ecology': ('生态观测', '湿地监测', '记录红树林', 'wildlife observation', 'wetland ecology'),
    'debris': ('漂浮物追踪', '定位塑料碎片', '观测漂浮垃圾', 'track drifting debris', 'locate litter'),
    'flow': ('潮流剖面', '测量流速', '重复断面观测', 'current transect', 'current profile'),
    'energy': ('续航验证', '检查返航余量', '节能试验', 'endurance trial', 'reserve exercise'),
    'recovery': ('通信故障恢复', '设备重连演练', '链路恢复演练', 'link recovery trial', 'reconnect exercise'),
    'airmail': ('离岛送货', '空运邮包', '空中配送物资', 'air delivery', 'fly supplies to the islands'),
    'freight': ('港内运货', '码头送货', '船运补给', 'dock delivery', 'water freight'),
    'farm': ('喷洒农药与补播', '按作业带植保', '农田喷药', 'spray crop rows', 'farm spraying and seeding'),
    'mountain': ('林场补给与巡护', '巡查林道', '把工具吊运到林间', 'patrol forest trails', 'carry forestry tools'),
    'windfarm': ('风机巡检', '到塔基送备件', '检查风场机位', 'inspect wind turbines', 'service wind farm stations'),
    'pasture': ('吊运饲料', '牧场送料巡栏', '给坡顶饮水槽补给', 'carry fodder to pastures', 'supply livestock'),
    'orchard': ('果树局部植保并保留开花草带', '补播花带保护野蜂', '给果园运物料，避开授粉带', 'protect wild bees in the orchard', 'spot spray apple rows with flower buffers'),
    'grazing': ('按草高轮牧并补播白三叶', '巡视休牧围栏与豆科混播', '给轮休草场补给并保护留茬', 'reseed clover and rotate grazing', 'rest recovering paddocks'),
    'woodland': ('运输树苗并补植', '保护菌根和林地表土', '向幼林送苗盘并巡查裸露坡面', 'carry seedlings for woodland restoration', 'protect the forest floor'),
    'ricefish': ('稻田养鱼并疏通鱼沟', '给稻鱼田运饵料检查水闸', '保护稻田里的鱼类避暑深沟', 'inspect sluices for rice fish co-culture', 'supply paddy fish refuge'),
    'mulberry': ('把桑叶送到蚕房并回运塘泥', '转运蚕沙和桑园肥料', '安排桑基鱼塘循环补给', 'cycle mulberry leaves and pond silt', 'deliver feed to silkworm houses'),
}
TEMPLATES = {
    'train': [
        ('zh', '{site}安排{p}做{t}，{n}个目标，{r}，{h}。'),
        ('zh', '{h}，请在{site}用{p}{t}；{r}；目标数{n}。'),
        ('zh', '{t}实验，{p}执行{n}处，地点{site}，{h}，{r}。'),
        ('zh', '用{p}对{site}的{n}个点开展{t}。{r}，{h}。'),
        ('en', 'At {site}, use {p} for {t} with {n} targets. Set {h} and {r}.'),
        ('en', '{h}: {p} should perform {t} at {site}. {r} after {n} stations.'),
        ('zh', '派{p}{t}，{n}个。到{site}后{r}，{h}。'),
        ('zh', '{p}编队前往{site}{t}，处理{n}处，{r}。{h}。'),
        ('en', 'Send {p} to {site} for {t}. Do {n} jobs, {h}, then {r}.'),
    ],
    'validation': [
        ('zh', '在{site}，将{t}交给{p}，设置{n}个站点。{h}，{r}。'),
        ('en', '{t} assignment at {site}: {h}; {n} stations using {p}; {r}.'),
        ('zh', '{p}出发前往{site}，完成{n}项{t}。{h}，{r}。'),
    ],
    'test': [
        ('zh', '{r}。{site}的{t}任务给{p}，覆盖{n}个区，列为{h}。'),
        ('zh', '把{site}的{n}处交由{p}{t}。执行要求为{h}与{r}。'),
        ('en', '{r}. Commission {p} to visit {n} targets for {t} in {site} under {h}.'),
        ('zh', '这次请{p}在{site}{t}，要完成{n}项，{r}，定为{h}。'),
    ],
}
SITES = {
    'train': [('白沙湾', 'White Bay'), ('林溪口', 'Pine Inlet'), ('深水港', 'Deep Harbor'), ('东汀', 'East Shoal')],
    'validation': [('小鹿湾', 'Deer Bay'), ('珊瑚滩', 'Coral Flat')],
    'test': [('月牙港', 'Crescent Port'), ('南礁', 'South Reef'), ('蓝沙口', 'Blue Inlet')],
}
LAND_SITES = {
    'farm': [('平原农田', 'flat farmland'), ('连片耕地', 'open fields'), ('农机库旁', 'by the farm shed'), ('田间', 'crop land')],
    'mountain': [('山地林场', 'mountain forest'), ('密林山径', 'woodland path'), ('林间岔路', 'forest junction'), ('乱石林道', 'rocky trail')],
    'windfarm': [('草原风场', 'grassland wind farm'), ('机位营地', 'turbine camp'), ('风机基座', 'turbine base'), ('开阔风场', 'open wind farm')],
    'pasture': [('丘陵牧场', 'hilly pasture'), ('围栏草地', 'fenced meadow'), ('牲畜饮水点', 'livestock watering site'), ('丘坡牧栏', 'upland paddocks')],
    'orchard': [('花带果园', 'flower-strip orchard'), ('开花的果树林', 'flowering fruit rows'), ('野蜂栖息带', 'wild bee habitat'), ('开花行间', 'orchard alleys')],
    'grazing': [('混播轮牧草场', 'rotational paddocks'), ('三叶混播草丘', 'clover hillside'), ('轮休坡地', 'rested range'), ('新草围栏', 'mixed-forage pens')],
    'woodland': [('林地更新样地', 'forest renewal plots'), ('山坡育苗间', 'hillside nursery'), ('有菌根的幼林', 'mycorrhizal young woodland'), ('新苗恢复点', 'woodland replanting sites')],
    'ricefish': [('稻鱼共作田', 'rice-fish paddy'), ('有鱼沟的水田', 'terraced paddy refuge'), ('鱼苗水埂', 'rice fish levees'), ('稻田浅沟', 'fish bearing rice paddies')],
    'mulberry': [('桑蚕鱼循环', 'mulberry-silkworm ponds'), ('有蚕房的桑园', 'mulberry and silkworm plots'), ('蚕沙回流作业点', 'pond nutrient loop'), ('桑基鱼塘', 'mulberry dike fish pond')],
}
DEVICE_WORDS = {
    'uav': ('架无人机', 'drones'), 'usv': ('艘无人艇', 'boats'),
    'ugv': ('辆无人车', 'rovers'), 'dog': ('只机器狗', 'robot dogs'),
}
PLATFORM_NAMES = {
    'uav': ('无人机', 'drone'), 'usv': ('无人艇', 'boat'), 'both': ('空水协同', 'drone and boat'),
    'ugv': ('无人车', 'rover'), 'dog': ('机器狗', 'robot dog'), 'airCar': ('无人机和无人车', 'drone and rover'),
    'airDog': ('无人机和机器狗', 'drone and robot dog'), 'ground': ('无人车和机器狗', 'rover and robot dog'),
    'land': ('无人机、无人车和机器狗', 'drone, rover and robot dog'),
}
PRIORITY = {'low': ('低优先级', 'low priority'), 'normal': ('常规优先级', 'normal priority'), 'high': ('高优先级', 'high priority')}
RETURN = {False: ('就地结束', 'hold on site'), True: ('完成后返航', 'return to base')}


def tokens(text):
    return TOKEN.findall(unicodedata.normalize('NFKC', text).lower())


def input_text(instruction, state):
    battery = state['battery']
    bucket = 'low' if battery < 20 else 'mid' if battery < 50 else 'high'
    return f"{instruction.strip()} 状态 电量 {bucket} 通信 {state['link']} 传感器 {state['sensor']} 风况 {state['wind']}"


def diagnose(state):
    if state['battery'] < 20:
        return 'energy'
    if state['link'] == 'lost':
        return 'link'
    return 'sensor' if state['sensor'] == 'degraded' else 'nominal'


def rule(instruction, state):
    text = unicodedata.normalize('NFKC', instruction).lower()
    matches = [task for task in SCHEMA['tasks'] if any(word in text for word in task['aliases'])]
    match = re.search(r'目标数\s*(\d+)|(\d+)\s*(?:个|处|件|箱|次横断|项|targets?|stations?|packages?|jobs?)', text)
    if len(matches) != 1 or not match or not 1 <= int(match.group(1) or match.group(2)) <= 6:
        return None
    devices = {name for name, cues in {
        'uav': ('无人机', 'drone'), 'usv': ('无人艇', 'boat'),
        'ugv': ('无人车', '农机', 'rover'), 'dog': ('机器狗', 'robot dog'),
    }.items() if any(word in text for word in cues)}
    if '空水协同' in text:
        devices.update(('uav', 'usv'))
    platform = next((mode for mode, members in SCHEMA['platformMembers'].items() if set(members) == devices), None)
    if platform not in matches[0]['platforms']:
        return None
    return dict(task=matches[0]['id'], platform=platform, count=int(match.group(1) or match.group(2)),
                priority='high' if re.search(r'高优先|high priority', text) else
                'low' if re.search(r'低优先|low priority', text) else 'normal',
                returnHome=bool(re.search(r'完成后返航|return to base', text)), diagnosis=diagnose(state))


def valid_label(label):
    if not isinstance(label, dict) or set(label) != set(FIELDS):
        return False
    if type(label['returnHome']) is not bool or type(label['count']) is not int:
        return False
    return all(label[field] in values for field, values in zip(FIELDS, CLASSES)) and any(
        task['id'] == label['task'] and label['platform'] in task['platforms'] for task in SCHEMA['tasks'])


def generate(split, per_task, rng):
    rows = []
    for task in SCHEMA['tasks']:
        candidates = []
        delivery = task['id'] in ('airmail', 'freight')
        land_sites = LAND_SITES.get(task['id'])
        delivery_forms = {
            'train': [('zh', '派{p}把{n}箱货送到{site}，{t}，{r}，{h}。'),
                      ('zh', '用{p}给{site}{t}，一共{n}件，{r}，{h}。'),
                      ('en', '{p}: deliver {n} packages to {site} by {t}, {h}, {r}.')],
            'validation': [('zh', '{t}去{site}送{n}件货，调{p}。{h}，{r}。')],
            'test': [('zh', '{site}需要{n}箱补给，安排{p}{t}。{r}，{h}。'),
                     ('en', '{site} needs {n} packages. Assign {p} for {t}, {h}; {r}.')],
        }
        land_forms = {
            'train': [('zh', '调{p}去{site}{t}，管{n}块，{r}，{h}'), ('zh', '{site}这次{t}覆盖{n}片，{p}上，{h}，{r}'),
                      ('zh', '让{p}{t}，做{n}处，{r}，{h}'), ('zh', '{p}{t}，一共{n}处，{r}，{h}')],
            'validation': [('zh', '麻烦{p}去{site}{t}，{n}个点，{r}，{h}')],
            'test': [('zh', '{site}这{n}处都要{t}，派{p}，按{h}，{r}')],
        }
        templates = TEMPLATES[split] + (delivery_forms[split] if delivery else land_forms[split] if land_sites else [])
        places = SITES[split]
        if land_sites:
            places = {'train': land_sites[:2], 'validation': land_sites[2:3], 'test': land_sites[3:]}[split]
        for i, (language, template) in enumerate(templates):
            lang = int(language == 'en')
            phrases = TASK_PHRASES[task['id']][3:] if lang else TASK_PHRASES[task['id']][:3]
            for site in places:
                for platform in task['platforms']:
                    for count in range(1, 7):
                        for priority in SCHEMA['priorities']:
                            held_pair = (count == 5 and priority == 'high') or (count == 2 and priority == 'low')
                            if held_pair and split == 'train':
                                continue
                            for return_home in (False, True):
                                phrase = rng.choice(phrases)
                                fleet = PLATFORM_NAMES[platform][lang]
                                if rng.random() < .62:
                                    fleet = (' and ' if lang else '和').join(
                                        f'{rng.randint(1, 6)}{" " if lang else ""}{DEVICE_WORDS[device][lang]}'
                                        for device in SCHEMA['platformMembers'][platform])
                                instruction = template.format(site=site[lang], p=fleet, t=phrase,
                                                              n=count, h=PRIORITY[priority][lang], r=RETURN[return_home][lang])
                                state = {'battery': rng.choice([12, 18, 36, 64, 78, 94]),
                                         'link': rng.choice(['ok', 'ok', 'lost']),
                                         'sensor': rng.choice(['ok', 'ok', 'degraded']),
                                         'wind': rng.choice(['calm', 'windy'])}
                                label = dict(task=task['id'], platform=platform, count=count, priority=priority,
                                             returnHome=return_home, diagnosis=diagnose(state))
                                candidates.append(dict(instruction=instruction, state=state, label=label, lang=language,
                                                       split=split, template=f'{split}-{i}', site=site[1], heldPair=held_pair))
        rng.shuffle(candidates)
        if split == 'test':
            held = [row for row in candidates if row['heldPair']][:per_task // 3]
            candidates = held + [row for row in candidates if not row['heldPair']]
        seen = set()
        for row in candidates:
            if row['instruction'] in seen:
                continue
            seen.add(row['instruction'])
            row['id'] = hashlib.sha256(row['instruction'].encode()).hexdigest()[:16]
            rows.append(row)
            if len(seen) == per_task:
                break
        if len(seen) < per_task:
            raise ValueError(f'Only {len(seen)} unique {split} examples for {task["id"]}')
    rng.shuffle(rows)
    return rows


def validate(splits):
    seen = set()
    seen_groups = set()
    for split, records in splits.items():
        groups = {(row['site'], row['template']) for row in records}
        if seen_groups & groups:
            raise ValueError('Site/template group leaked across splits')
        seen_groups |= groups
        if {row['label']['task'] for row in records} != set(TASKS):
            raise ValueError(f'{split} is missing a task class')
        for row in records:
            normalized = tuple(tokens(row['instruction']))
            if normalized in seen or not valid_label(row['label']) or row['label']['diagnosis'] != diagnose(row['state']):
                raise ValueError(f'Invalid, mislabeled or duplicate example {row["id"]}')
            seen.add(normalized)


def read_rows(directory, split):
    with (directory / f'{split}.jsonl').open(encoding='utf-8') as handle:
        return [json.loads(line) for line in handle if line.strip()]


def build_vocab(records, size):
    histogram = Counter(token for row in records for token in tokens(input_text(row['instruction'], row['state'])))
    return {token: i for i, token in enumerate(SPECIAL + [token for token, _ in histogram.most_common(size - len(SPECIAL))])}


def encode(row, vocab, length):
    items = tokens(input_text(row['instruction'], row['state']))
    if len(items) >= length:
        items = items[:length - 25] + items[-24:]
    ids = [2, *[vocab.get(token, 1) for token in items]]
    return ids + [0] * (length - len(ids))


def write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(path.suffix + '.tmp')
    temporary.write_text(json.dumps(value, ensure_ascii=False, allow_nan=False, indent=2) + '\n', encoding='utf-8')
    temporary.replace(path)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--output', type=Path, default=ROOT / 'ml/data/v5')
    parser.add_argument('--publish', type=Path)
    parser.add_argument('--seed', type=int, default=20261207)
    args = parser.parse_args()
    randomizer = random.Random(args.seed)
    splits = {split: generate(split, size, randomizer) for split, size in zip(SPLITS, [640, 48, 72])}
    validate(splits)
    args.output.mkdir(parents=True, exist_ok=True)
    checksums = {}
    for split, rows in splits.items():
        content = ''.join(json.dumps(row, ensure_ascii=False, separators=(',', ':')) + '\n' for row in rows)
        data = content.encode('utf-8')
        (args.output / f'{split}.jsonl').write_bytes(data)
        checksums[split] = hashlib.sha256(data).hexdigest()
    metadata = {'version': 'v5', 'seed': args.seed, 'counts': {split: len(rows) for split, rows in splits.items()},
                'sha256': checksums, 'kind': 'programmatic-synthetic', 'testHeldPairs': sum(row['heldPair'] for row in splits['test'])}
    write_json(args.output / 'manifest.json', metadata)
    if args.publish:
        write_json(args.publish / 'manifest.json', metadata)
        for split in SPLITS:
            (args.publish / f'{split}.jsonl').write_bytes((args.output / f'{split}.jsonl').read_bytes())
    print(json.dumps(metadata, ensure_ascii=False), flush=True)


if __name__ == '__main__':
    main()
