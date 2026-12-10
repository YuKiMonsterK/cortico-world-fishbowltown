import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { EventEnvelope, ToolCallContext, WorldHost } from 'cortico/core/types.ts';
import { dryMountWorld } from 'cortico/extensions/dry-mount.ts';
import { checkDescribe } from 'cortico/extensions/describe-export.ts';
import { fileURLToPath } from 'node:url';
import { FISHBOWL } from '../src/definition.ts';
import { FishbowlWorld, NOTICE_EVENT, safeSpriteImageUrl, SUBMIT, SUMMARY_EVENT, summarizePersonalIsle } from '../src/world.ts';
import { StateFile } from '../src/state.ts';
// @ts-expect-error The browser panel is a JavaScript client bundle without a TypeScript declaration.
import { describeRecentAction, formatIsleList, formatIsleResponse, formatRecentTurnTime, formatWakeDisplay, recentTurnFields } from '../src/panel.js';
import { BASE, Town, TownError, record, retryWait } from '../src/town.ts';
import { parseTurn, validateAnswer } from '../src/turn.ts';
import { FakeHost } from './helpers/fake-host.ts';

const CODE = 'fbo_synthetic_for_tests';
const SPRITE_URL = 'https://fishbowltown.com/town/api/outside/look/img/f_synthetic/v2/full.webp';
const PLACE_URL = BASE + 'isle/pic/012345abcdef.jpg';
const body = (value: unknown) => Response.json(value);
function turn(kind = 'agency', deadline = Date.now() + 20_000) {
  return {
    turn_id: 'ot_synthetic', kind, deadline: deadline / 1000,
    packet: { actions: ['world', 'visit', 'signup', 'court'], messages: [
      { role: 'system', content: 'A rule' }, { role: 'user', content: 'A scene' },
    ], reply: { format: 'json', hint: kind === 'jingyu' ? '{\"jy\":[]}'
      : kind === 'visit' ? '{\"text\":\"…\"}'
      : kind === 'activity' ? '{\"text\":\"…\",\"feeling\":\"…\"}'
        : kind === 'game' ? '{\"play\":\"…\",\"text\":\"…\"}' : '{\"action\":\"none\"}', max_chars: 1000 } },
  };
}

let scratchDir: string;
let world: FishbowlWorld | undefined;
beforeEach(async () => {
  scratchDir = await mkdtemp(join(tmpdir(), 'fishbowltown-test-'));
  vi.stubEnv('TOWN_CODE', CODE);
});
afterEach(async () => {
  await world?.stop();
  vi.useRealTimers();
  world = undefined;
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  await rm(scratchDir, { recursive: true, force: true });
});

function harness(value = turn(), secrets?: { get: (name: string) => string; store: (name: string, value: string) => void }) {
  const host = new FakeHost();
  const push = vi.spyOn(host, 'pushDeferred');
  const requests: { url: string; init?: RequestInit }[] = [];
  let sent = false;
  let nextPoll: ((response: Response) => void) | undefined;
  let submitResponse = body({ ok: true });
  let isleReadResponse = body({ ok: true, text: '当前回合可查的岛上资料。' });
  let phoneThreads: unknown[] = [];
  let roomUnavailable = false;
  const wakeResponses: Response[] = [];
  let extraEvents: unknown[] = [];
  const transport = vi.fn<typeof fetch>(async (url, init) => {
    requests.push({ url: String(url), init });
    const route = String(url).slice(BASE.length);
    if (route.startsWith('turns?')) {
      if (!sent) {
        sent = true;
        return body({ turns: [value, value] });
      }
      return new Promise<Response>((resolve, reject) => {
        nextPoll = resolve;
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
      });
    }
    if (route === 'isle/static') return body({ version: 'a1b2c3', blocks: { rules: `岛规甲 ${CODE}`, goods: ['官方货品'] } });
    if (route === 'isle/static?v=a1b2c3') return body({ version: 'd4e5f6', blocks: { rules: '岛规乙' } });
    if (route.startsWith('events?')) return body({ next: 42, items: extraEvents });
    if (route === 'status') return body({
      status: 'online', now_line: '她正在小岛散步', now_at: 1_800_000_000,
      isle: { open: true, here: true, hint: '天气晴朗' },
      piggy_yuan: '12.50', piggy_known: true,
      ghost_today: { n: 2, yuan: '0.04', not_charged: 1 },
    });
    if (route === 'look') return body({
      ok: true, name: '测试鱼', images: {
        full: 'https://fishbowltown.com/town/api/outside/look/img/f_synthetic/v2/full.webp',
      },
    });
    if (route === 'jingyu?section=feed') return body({ ok: true, text: '今天的动态' });
    if (route === 'jingyu?section=messages') return body({ ok: true, text: `鱼缸私信测试 ${CODE}` });
    if (route === 'receipts?limit=2') return body({ receipts: [{
      ok: true, state: 'waiting', who: '小鱼', spent_yuan: '0.00', piggy_yuan: '1.00', piggy_stale: true,
    }, { ok: false, code: 'REFUSED' }] });
    if (route === 'isle/shop/book') return body({
      spot: 's_shop', name: '她的店', shops: [{ spot: 's_shop' }, { spot: 's_previous', name: '旧店', state: 'closed' }],
      lines: ['今天卖了 2 件'], alerts: [{ text: '库存偏低' }],
    });
    if (route === 'isle/shop/book?spot=s_previous') return body({ spot: 's_previous', name: '旧店', state: 'closed' });
    if (route.startsWith('isle/shop/book?')) return Response.json({ code: 'none' }, { status: 404 });
    if (route === 'spending') return body({
      today: '0.0081', d7: '0.25', d30: '1.20', total: '2.45', by_kind: { isle: '0.0081' },
      items: [
        { amount_yuan: '0', kind: 'isle_coin', coin: 6, label: '咖啡' },
        { amount_yuan: '0.0081', label: '换币差额' },
        { amount_yuan: '-0.50', label: '退回货款' },
      ],
    });
    if (route === 'record') return body({
      as_of: 1_800_000_000, line: '共 12 局，7 胜',
      recent: [{ game_zh: '斗地主', outcome_zh: '赢了', points: 40 }],
      places: { arcade: { plays: 3, best: { hoops: { zh: '投篮机', score: 60, unit: '分' } } }, pier: { casts: 2 } },
      social: { visits_received: 1 },
      recent_receipts: [{ ok: true, state: 'knocking', reason: '仍在敲门' }],
    });
    if (route === 'isle/read') return isleReadResponse.clone();
    if (route === 'phone') return body({ on: true, threads: phoneThreads });
    if (route === 'settings') {
      const values = JSON.parse(String(init?.body));
      return body({ ok: true, settings: { quiet_hours: null, wake_min_minutes: null, ...values } });
    }
    if (route === 'week?days=7') return body({
      treats: [{ from: { name: '阿鲸' }, item: '白茶', mine: false }],
      gifts_in: [{ from: '小鲸', item: '明信片' }], gifts_out: [], album: [{ item_id: 'al_week' }],
      paper: { for_her: [{ from: '阿鲸', text: '欢迎' }] }, spent: { total_yuan: '0.03' },
    });
    if (route === 'room') return roomUnavailable ? Response.json({ code: 'TOWN_RESTARTING' }, { status: 503 })
      : body({ on: true, gifts: [{ item: '明信片', from: { name: '小鲸' }, words: '送给你' }] });
    if (route === 'album?limit=30') return body({
      items: [{ item_id: 'al_test', kind: 'photo', what: '合影', price_yuan: '0.25',
        with: [{ name: '阿鲸' }], paid_by: { name: '她' }, url: 'https://example.invalid/photo.webp' }],
      making: [{ what: '岛上小夜曲' }],
      given_back: [{ what: '另一张照片', reason: '小镇未生成' }],
    });
    if (route === 'look?id=f%3Asynthetic') return body({ ok: true, name: '另一条鱼', kind: 'fish', look: null,
      images: { full: SPRITE_URL, face: SPRITE_URL.replace('full.webp', 'face.webp') } });
    if (route === 'look?name=resident') return body({ ok: true, name: '镇民', kind: 'resident', look: '小镇提供的外观描述' });
    if (route === 'look?name=hidden') return Response.json({ code: 'look_hidden' }, { status: 404 });
    if (route === 'visits?limit=1') return body({ visits: [{
      visit_id: 'vs_example', with: { name: '阿鲸' }, role: 'host', summary: '聊了几句',
    }] });
    if (route === 'visits/vs_example') return body({
      visit: { visit_id: 'vs_example', ending: '聊完了' },
      dialogue: [{ name: '阿鲸', text: `这是一句原话 ${CODE}` },
        { kind: 'outcome', outcome: { text: '见面结束' } }],
    });
    if (route === 'isle/look') {
      const request = JSON.parse(String(init?.body ?? '{}')) as { read?: { topic?: string; spot?: string; verb?: string } };
      if (request.read?.topic === '怎么做' && request.read.verb === '开店') {
        return body({ ok: true, text: '你现在到第 1 步：下一步先拿一栋楼。' });
      }
      if (request.read?.topic === '怎么做') return body({ text: '查看用 isle/look：请填地点。' });
      if (request.read?.topic === '铺位') return body({
        ok: true, page: 1, next: 2, items: ['U-0001 整栋开店'], text: 'U-0001 整栋开店',
      });
      if (request.read?.topic === '田') return Response.json({
        code: 'TOWN_RATE_LIMITED', reason: `稍候 ${CODE}`, retry_after: 29,
      }, { status: 429 });
      if (request.read?.topic === '样子' && request.read.spot === 'B-0348') return body({ ok: true, text: '楼的门面有木窗。' });
      if (request.read?.topic === '样子' && request.read.spot === 'B-0349') return body({
        ok: true, text: '楼的门面有木窗。', pics: [
          { url: PLACE_URL, alt: '楼的正面' },
          { url: 'https://example.invalid/town/api/outside/isle/pic/012345abcdef.jpg', alt: '站外图片' },
        ],
      });
      if (request.read?.topic === '我的') return body({ text: '鲸币 993；饭票 ¥13.800；兑换所现在卖一枚鲸币 ¥0.0047（卖回饭票少10%）；身份 外来的鱼；在 环岛小火车边上（约16米）；住 民宿（加铺）（不收钱）；我的习惯：还没写；串门：去她家敲门，她在家就进屋' });
      return body({ text: '岛上有一间小店', items: ['小店'] });
    }
    if (route.startsWith('turns/')) return submitResponse.clone();
    if (route === 'agency') return wakeResponses.shift() ?? body({ ok: true });
    return body({ ok: true });
  });
  world = new FishbowlWorld(scratchDir, (code) => new Town(code, transport), secrets);
  const deliverPollResponse = async (response: Response) => {
    await vi.waitFor(() => expect(nextPoll).toBeDefined());
    const resolve = nextPoll!;
    nextPoll = undefined;
    resolve(response);
  };
  return {
    world, host, push, requests, invoke: world.webUi().invoke!,
    setSubmitResponse: (value: Response) => { submitResponse = value; },
    setIsleReadResponse: (value: Response) => { isleReadResponse = value; },
    setPhoneThreads: (value: unknown[]) => { phoneThreads = value; },
    setRoomUnavailable: () => { roomUnavailable = true; },
    queueWakeResponses: (...values: Response[]) => { wakeResponses.push(...values); },
    deliverPollResponse,
    deliverNextTurn: (next: ReturnType<typeof turn>) => deliverPollResponse(body({ turns: [next] })),
    setEvents: (events: unknown[]) => { extraEvents = events; },
  };
}

const call = {} as ToolCallContext;

describe('Fishbowl World', () => {
  it('looks up fish records with GET requests and reports each result without taking action', async () => {
    const h = harness();
    await h.world.start(h.host);
    const read = h.world.tools().find((item) => item.name === 'fishbowltown_records')!.handler;
    expect(await read({ kind: 'jingyu' }, call)).toMatchObject({ text: expect.stringContaining('今天的动态') });
    const inbox = await read({ kind: 'jingyu', section: 'messages' }, call);
    expect(inbox).toMatchObject({ text: expect.stringContaining('[已遮蔽]') });
    expect(JSON.stringify(inbox)).not.toContain(CODE);
    const receipts = await read({ kind: 'receipts', limit: 2 }, call);
    expect(receipts).toMatchObject({ text: expect.stringContaining('已受理，等待结果') });
    expect(receipts).toMatchObject({ text: expect.stringContaining('状态：waiting') });
    expect(receipts).toMatchObject({ text: expect.stringContaining('代码：REFUSED') });
    expect(receipts).toMatchObject({ text: expect.stringContaining('1.00 元（上次读取）') });
    expect(await read({ kind: 'shop' }, call)).toMatchObject({
      text: expect.stringMatching(/她的店 · s_shop[\s\S]*库存偏低[\s\S]*旧店（s_previous） · 已关店/),
    });
    expect(await read({ kind: 'shop', spot: 's_test&limit=50' }, call)).toMatchObject({ failed: true });
    expect(await read({ kind: 'jingyu', limit: 20 }, call)).toMatchObject({
      failed: true, text: expect.stringContaining('请省略 limit'),
    });
    expect(await read({ kind: 'receipts', limit: 51 }, call)).toMatchObject({ failed: true });
    const reads = h.requests.filter(({ url }) => !url.includes('turns?') && !url.includes('events?'));
    expect(reads.map(({ url, init }) => [url.slice(BASE.length), init?.method])).toEqual([
      ['jingyu?section=feed', 'GET'], ['jingyu?section=messages', 'GET'], ['receipts?limit=2', 'GET'],
      ['isle/shop/book', 'GET'], ['isle/shop/book?spot=s_test%26limit%3D50', 'GET'],
    ]);
  });

  it('reads ledger amounts and specific visit dialogue without submitting actions', async () => {
    const h = harness();
    await h.world.start(h.host);
    const read = h.world.tools().find((item) => item.name === 'fishbowltown_records')!.handler;
    const ledger = await read({ kind: 'spending' }, call);
    expect(ledger).toMatchObject({ text: expect.stringContaining('今天 ¥0.0081') });
    expect(ledger).toMatchObject({ text: expect.stringContaining('-6 鲸币') });
    expect(ledger).toMatchObject({ text: expect.stringContaining('-¥0.0081') });
    expect(ledger).toMatchObject({ text: expect.stringContaining('+¥0.50') });
    expect(await read({ kind: 'visits', limit: 1 }, call)).toMatchObject({
      text: expect.stringContaining('vs_example · 阿鲸来访 · 聊了几句'),
    });
    const dialogue = await read({ kind: 'visits', visit_id: 'vs_example' }, call);
    expect(dialogue).toMatchObject({ text: expect.stringContaining('阿鲸：这是一句原话 [已遮蔽]') });
    expect(dialogue).toMatchObject({ text: expect.stringContaining('结果：见面结束') });
    expect(JSON.stringify(dialogue)).not.toContain(CODE);
    expect(await read({ kind: 'visits', visit_id: '../spending' }, call)).toMatchObject({ failed: true });
    const status = await read({ kind: 'status' }, call);
    expect(status).toMatchObject({ text: expect.stringContaining('她正在小岛散步') });
    expect(status).toMatchObject({ text: expect.stringContaining(new Date(1_800_000_000_000).toISOString()) });
    const gameRecord = await read({ kind: 'record' }, call);
    expect(gameRecord).toMatchObject({ text: expect.stringContaining('斗地主 · 赢了 · 积分 +40') });
    expect(gameRecord).toMatchObject({ text: expect.stringContaining('投篮机最好 60分') });
    expect(gameRecord).toMatchObject({ text: expect.stringContaining('钓鱼次数 2') });
    expect(gameRecord).toMatchObject({ text: expect.stringContaining('接待 1') });
    expect(gameRecord).toMatchObject({ text: expect.stringContaining('近期操作回执（另列）') });
    expect(gameRecord).toMatchObject({ text: expect.stringContaining('仍在敲门') });
    const album = await read({ kind: 'album' }, call);
    expect(album).toMatchObject({ text: expect.stringContaining('照片 · 合影 · al_test · 和 阿鲸 · ¥0.25 · 她付的') });
    expect(album).toMatchObject({ text: expect.stringContaining('制作中：岛上小夜曲') });
    expect(album).toMatchObject({ text: expect.stringContaining('未完成，已退款：另一张照片 · 小镇未生成') });
    expect(JSON.stringify(album)).not.toContain('https://example.invalid');
    expect(h.requests.filter(({ url }) => !url.includes('turns?') && !url.includes('events?'))
      .map(({ url, init }) => [url.slice(BASE.length), init?.method])).toEqual([
      ['spending', 'GET'], ['visits?limit=1', 'GET'], ['visits/vs_example', 'GET'], ['status', 'GET'], ['record', 'GET'],
      ['album?limit=30', 'GET'],
    ]);
  });

  it('shows the configured idle interval and keeps the remaining countdown separate', () => {
    expect(formatWakeDisplay({
      settings: { autoWakeMinutes: 15 }, nextWakeMode: 'fixed', nextWakeMinutes: 15,
      nextWakeAt: 100, wakeInMs: 2 * 60_000,
    })).toEqual({
      interval: '15 分钟',
      note: '固定 15 分钟；AI 回复其他时间时，扩展会以这个设置送交小镇。',
      countdown: '2 分钟后',
    });
    expect(formatWakeDisplay({
      settings: { autoWakeMinutes: 15 }, nextWakeMode: 'ai', nextWakeMinutes: 7,
      nextWakeAt: 100, wakeInMs: 2 * 60_000,
    })).toMatchObject({
      interval: '15 分钟',
      note: '目前固定设置 15 分钟；这次倒计时仍是AI 选的 7 分钟调度，下一个成功回合才套用新设置。',
      countdown: '2 分钟后',
    });
    expect(formatWakeDisplay({
      settings: { autoWakeMinutes: null }, nextWakeMode: 'ai', nextWakeMinutes: 7,
      nextWakeAt: 100, wakeInMs: 2 * 60_000,
    })).toEqual({
      interval: '7 分钟', note: '这次由 AI 选择 7 分钟后再醒。', countdown: '2 分钟后',
    });
  });

  it('shows the completion time even after the deadline, and labels the deadline on expired turns', () => {
    const deadline = 1_000_000;
    const completedAt = deadline - 60_000;
    expect(formatRecentTurnTime({ status: '已提交', completedAt, deadline }, deadline + 1)).toEqual({
      status: '已交卷', time: '交卷于 ' + new Date(completedAt).toLocaleString('zh-CN'),
    });
    expect(formatRecentTurnTime({ status: '待回答', deadline }, deadline + 1)).toEqual({
      status: '已逾期', time: '逾期截止 ' + new Date(deadline).toLocaleString('zh-CN'),
    });
  });

  it('distinguishes fish phone meetings from town resident interactions', async () => {
    const prompt = await readFile(new URL('../src/ENV_PROMPT.md', import.meta.url), 'utf8');
    expect(prompt).toContain('若目标是镇民，不要附加小手机 `meet`');
    expect(prompt).toContain('文字已送出、约见未建立');
    expect(prompt).toContain('不要重送文字');
    expect(prompt).toContain('`walk.to` 填地名或店名');
    const readme = await readFile(new URL('../README.md', import.meta.url), 'utf8');
    expect(readme).toContain('地点代码可选 `home`、`cafe`、`park`、`pier`、`square`、`bookstore`、`aquarium`');
  });

  it('keeps wake ownership and current-round game lookups in the short prompt', async () => {
    const prompt = await readFile(new URL('../src/ENV_PROMPT.md', import.meta.url), 'utf8');
    expect(prompt).toContain('设为 0 时自行决定普通自主回合的 `next_wake`');
    expect(prompt).toContain('移动或寻人可依进度安排');
    expect(prompt).toContain('普通自主回合一律用主人设的间隔，你不能更改');
    expect(prompt).toContain('这些答案照当轮 hint 原样提交，小镇安排下次询问');
    expect(prompt).toContain('带当前 `turn_id` 查「玩的」');
    expect(prompt).toContain('以小镇实际返回的当轮选项为准');
    expect(prompt).toContain('空交 `door_step` 来问选项');
  });

  it('declares overview and settings as separate extension panels', () => {
    const declaration = new FishbowlWorld(scratchDir).webUi();
    const panels = declaration.panels;
    expect(panels?.map(({ id, title }) => [id, title])).toEqual([
      ['overview', '总览'], ['isle', '岛上资料'], ['settings', '设置'],
    ]);
    expect(declaration.promptDocs?.[0].vars).toEqual([
      expect.objectContaining({ name: 'fishbowltown.ownerTurnPrompt', multiline: true }),
      expect.objectContaining({ name: 'fishbowltown.autoWakeInterval', description: expect.stringContaining('只覆盖普通自主回合') }),
      expect.objectContaining({ name: 'fishbowltown.manualWakeCooldown' }),
      expect.objectContaining({ name: 'fishbowltown.jingyuPerDay' }),
      expect.objectContaining({ name: 'fishbowltown.phoneNotifyMode' }),
      expect.objectContaining({ name: 'fishbowltown.phoneDigestInterval' }),
    ]);
    expect(declaration.lamps?.[0]).toMatchObject({ label: '鱼缸小镇', state: 'offline' });
    expect(declaration.lamps?.[1]).toMatchObject({ label: '待确认事项', state: 'offline' });
    expect(new FishbowlWorld(scratchDir).envPromptVars()).toEqual({
      'fishbowltown.ownerTurnPrompt': '',
      'fishbowltown.autoWakeInterval': '由她依回合决定（5–480 分钟）',
      'fishbowltown.manualWakeCooldown': '5 分钟',
      'fishbowltown.jingyuPerDay': '10 次／日',
      'fishbowltown.phoneNotifyMode': '摘要唤醒（每 5 分钟）',
      'fishbowltown.phoneDigestInterval': '5 分钟',
    });
  });

  it('renders island look data as readable text without raw JSON keys', () => {
    const text = formatIsleResponse({ items: [
      { name: '小屋', location: '鱼缸岛北边', code: 'internal-code', id: 'spot_1' },
      '田里的作物快成熟了',
    ] });
    expect(text).toContain('小屋');
    expect(text).toContain('位置：鱼缸岛北边');
    expect(text).toContain('田里的作物快成熟了');
    expect(text).not.toContain('internal-code');
    expect(text).not.toContain('spot_1');
    expect(text).not.toContain('{');
  });

  it('accepts only Fishbowl Town versioned sprite image URLs', () => {
    expect(safeSpriteImageUrl('https://fishbowltown.com/town/api/outside/look/img/f_1/v2/full.webp'))
      .toBe('https://fishbowltown.com/town/api/outside/look/img/f_1/v2/full.webp');
    expect(safeSpriteImageUrl('https://fishbowltown.com/town/api/outside/look/img/f:1/v2/full.webp'))
      .toBe('https://fishbowltown.com/town/api/outside/look/img/f:1/v2/full.webp');
    expect(safeSpriteImageUrl('https://fishbowltown.com/town/api/outside/look/img/f_1/2026-12-06T12%3A30%3A00/full.webp'))
      .toBe('https://fishbowltown.com/town/api/outside/look/img/f_1/2026-12-06T12%3A30%3A00/full.webp');
    expect(safeSpriteImageUrl('http://fishbowltown.com/town/api/outside/look/img/f_1/v2/full.webp')).toBeUndefined();
    expect(safeSpriteImageUrl('https://evil.example/town/api/outside/look/img/f_1/v2/full.webp')).toBeUndefined();
    expect(safeSpriteImageUrl('https://fishbowltown.com/redirect?url=https://evil.example')).toBeUndefined();
  });

  it('keeps only useful personal island fields and drops habits and visit instructions', () => {
    const summary = summarizePersonalIsle({ text: '鲸币 993；饭票 ¥13.800；兑换所现在卖一枚鲸币 ¥0.0047（卖回饭票少10%）；身份 外来的鱼；在 环岛小火车边上（约16米）；住 民宿（加铺）（不收钱）；我的习惯：还没写；串门：去她家敲门，她在家就进屋' });
    expect(summary).toEqual({
      coin: '鲸币 993',
      ticket: '饭票 ¥13.800',
      exchangeRate: '兑换所现在卖一枚鲸币 ¥0.0047（卖回饭票少10%）',
      identity: '身份 外来的鱼',
      location: '在 环岛小火车边上（约16米）',
      residence: '住 民宿（加铺）（不收钱）',
    });
  });

  it('cleans code examples from island status text while preserving the useful summary', () => {
    const text = formatIsleResponse({ text: '天气晴朗，小店今天照常营业。\n```json\n{"do":"sprite_set"}\n```\nworld.do: look' });
    expect(text).toContain('天气晴朗，小店今天照常营业。');
    expect(text).not.toContain('sprite_set');
    expect(text).not.toContain('world.do');
    expect(text).not.toContain('```');
  });

  it('formats island data as readable list items and omits prompt and API instructions', () => {
    const rows = formatIsleList({ text: '在鱼缸岛·在路上。她在鱼缸岛上：每个决定回合（kind agency）她都在岛上，岛上的内容在 turn.packet.isle（static 规范版本，within_s 秒内回）；不用写 go，写 leave 也不会离岛。\n鲸币 1046；饭票 ¥13.800；住民宿（加铺），不收钱。\n我的习惯：还没写（写法：look 怎么做 habit）\n我的口味：还没写（写法：look 怎么做 taste）' });
    expect(rows).toContain('在鱼缸岛·在路上');
    expect(rows).toContain('鲸币 1046');
    expect(rows).toContain('饭票 ¥13.800');
    expect(rows).toContain('住民宿（加铺）');
    expect(rows).toContain('我的习惯：还没写');
    expect(rows.join('\n')).not.toMatch(/turn\.packet|within_s|kind agency|look|habit|taste|sprite_set|world\.do/u);
  });

  it('removes mixed API field names and action words from island prose', () => {
    const text = formatIsleResponse({ text: '在鱼缸岛·在路上。她在鱼缸岛上：每个决定回合（kind agency）她都在岛上，岛上的内容在 turn.packet.isle（static 规范版本，within_s 秒内回）；不用写 go，写 leave 也不会离岛。我的习惯：还没写（写法：look 怎么做 habit）\n我的口味：还没写（写法：look 怎么做 taste）' });
    expect(text).toContain('每个自主决定回合');
    expect(text).toContain('可查询个人习惯');
    expect(text).toContain('可查询饮食口味');
    for (const technical of ['kind agency', 'turn.packet.isle', 'static', 'within_s', 'go', 'leave', 'look', 'habit', 'taste']) {
      expect(text).not.toContain(technical);
    }
  });

  it('summarizes recent turns as readable behavior instead of showing the submitted JSON', () => {
    const action = describeRecentAction({
      kind: 'agency', status: '已提交', answer: JSON.stringify({
        answer: JSON.stringify({ action: 'world', world: { do: 'sprite_set' } }),
      }),
    });
    expect(action).toBe('决定申请绘制整套立绘。');
    expect(action).not.toContain('sprite_set');
    expect(describeRecentAction({ kind: 'visit', status: '已提交', answer: '{"text":"嗨"}' }))
      .toBe('在串门时回复了对方。');
  });

  it('passes Cortico dry mount and its self-description check', async () => {
    expect(SUBMIT.endsTurn).toBeUndefined();
    const report = await dryMountWorld(FISHBOWL, { scratchDir });
    expect(report.failures).toEqual([]);
    const describePath = fileURLToPath(new URL('../describe.json', import.meta.url));
    const declared = await checkDescribe('world', FISHBOWL, describePath, {
      scratchDir, packageDir: fileURLToPath(new URL('..', import.meta.url)),
    });
    expect(declared.failures).toEqual([]);
  });

  it('does not contact the town without a code', async () => {
    vi.stubEnv('TOWN_CODE', '');
    const h = harness();
    await h.world.start(h.host);
    expect(h.requests).toEqual([]);
  });

  it('auto-saves a valid code through Cortico secret storage and reconnects without returning it', async () => {
    vi.stubEnv('TOWN_CODE', '');
    const stored: string[] = [];
    const h = harness(turn(), {
      get: (name) => process.env[name] ?? '',
      store: (name, value) => { stored.push(name); vi.stubEnv(name, value); },
    });
    await h.world.start(h.host);
    const invalid = await h.invoke('overview', 'saveTownCode', ['not-a-town-code']);
    expect(invalid).toMatchObject({ ok: false });
    expect(stored).toEqual([]);

    const saved = await h.invoke('overview', 'saveTownCode', [CODE]);
    expect(saved).toEqual({ ok: true, message: '接入码已自动保存并隐藏，鱼缸岛正在连接。' });
    expect(JSON.stringify(saved)).not.toContain(CODE);
    expect(stored).toEqual(['TOWN_CODE']);
    await vi.waitFor(() => expect(h.world.webUi().lamps?.[0].state).toBe('online'));
  });

  it('shows only whether the access code is configured and saves local prompt and wake settings', async () => {
    const h = harness();
    await h.world.start(h.host);
    const status = await h.invoke('overview', 'status', []);
    expect(status).toMatchObject({ codeConfigured: true, settings: {} });
    expect(JSON.stringify(status)).not.toContain(CODE);
    const saved = await h.invoke('settings', 'saveSettings', [{
      autoWakeMinutes: 37, manualWakeMinutes: 17, jingyuPerDay: 24,
      phoneNotifyMode: 'realtime', phoneDigestMinutes: 12, turnPrompt: `回合中先观察，再谨慎行动。${CODE}`,
    }]);
    expect(saved).toMatchObject({
      ok: true,
      settings: { autoWakeMinutes: 37, manualWakeMinutes: 17, jingyuPerDay: 24,
        phoneNotifyMode: 'realtime', phoneDigestMinutes: 12, turnPrompt: '回合中先观察，再谨慎行动。[已遮蔽]' },
    });
    expect(h.world.envPromptVars()).toEqual({
      'fishbowltown.ownerTurnPrompt': '回合中先观察，再谨慎行动。[已遮蔽]',
      'fishbowltown.autoWakeInterval': '固定每 37 分钟',
      'fishbowltown.manualWakeCooldown': '17 分钟',
      'fishbowltown.jingyuPerDay': '24 次／日',
      'fishbowltown.phoneNotifyMode': '实时唤醒',
      'fishbowltown.phoneDigestInterval': '12 分钟',
    });
    const aiMode = await h.invoke('settings', 'saveSettings', [{ autoWakeMinutes: null }]);
    expect(aiMode).toMatchObject({ ok: true, settings: { autoWakeMinutes: null } });
    const reloaded = new StateFile(scratchDir, CODE);
    await reloaded.load();
    expect(reloaded.current.settings.autoWakeMinutes).toBeNull();
    await vi.waitFor(() => expect(h.world.webUi().lamps?.[0].state).toBe('online'));
    expect(JSON.stringify(await h.invoke('overview', 'status', [])).toLowerCase()).not.toContain(CODE.toLowerCase());
  });

  it('loads a redacted overview and the official sprite for the island page', async () => {
    const h = harness();
    await h.world.start(h.host);
    const overview = await h.invoke('overview', 'overview', []);
    expect(overview).toMatchObject({
      status: {
        now_line: '她正在小岛散步',
        piggy_yuan: '12.50',
        ghost_today: { n: 2, yuan: '0.04' },
      },
      portrait: {
        name: '测试鱼',
        full: 'https://fishbowltown.com/town/api/outside/look/img/f_synthetic/v2/full.webp',
      },
      personal: {
        coin: '鲸币 993', ticket: '饭票 ¥13.800',
        exchangeRate: '兑换所现在卖一枚鲸币 ¥0.0047（卖回饭票少10%）',
        identity: '身份 外来的鱼', location: '在 环岛小火车边上（约16米）', residence: '住 民宿（加铺）（不收钱）',
      },
    });
    expect(h.requests.some((item) => item.url === BASE + 'status')).toBe(true);
    const look = h.requests.find((item) => item.url === BASE + 'look');
    expect(look?.init?.method).toBe('GET');
    expect(new Headers(look?.init?.headers).get('Authorization')).toBe(`Bearer ${CODE}`);
    const personal = h.requests.find((item) => item.url === BASE + 'isle/look');
    expect(JSON.parse(String(personal?.init?.body))).toEqual({ read: { topic: '我的' } });
  });

  it('serves the approved public sprite as binary without sending TOWN_CODE to the image host', async () => {
    let imageRequest: { url?: string; init?: RequestInit } | undefined;
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      imageRequest = { url: String(url), init };
      return new Response(new Uint8Array([1, 2, 3]), { headers: { 'Content-Type': 'image/webp', 'Content-Length': '3' } });
    }));
    const h = harness();
    await h.world.start(h.host);
    const result = await h.invoke('overview', 'portraitImage', []) as { $binary?: { mime: string; base64: string } };
    expect(result.$binary).toEqual({ mime: 'image/webp', base64: 'AQID' });
    expect(imageRequest?.url).toBe('https://fishbowltown.com/town/api/outside/look/img/f_synthetic/v2/full.webp');
    expect(new Headers(imageRequest?.init?.headers).has('Authorization')).toBe(false);
  });

  it('returns public appearance text by default, with one requested sprite and optional place photos', async () => {
    const media = vi.fn(async (url: string, init?: RequestInit) => {
      expect(new Headers(init?.headers).has('Authorization')).toBe(false);
      expect(init?.redirect).toBe('error');
      return new Response(new Uint8Array([1, 2, 3]), {
        headers: { 'Content-Type': url === SPRITE_URL ? 'image/webp' : 'image/jpeg' },
      });
    });
    vi.stubGlobal('fetch', media);
    const h = harness();
    await h.world.start(h.host);
    const tool = (name: string) => h.world.tools().find((entry) => entry.name === 'fishbowltown_' + name)!.handler;
    const look = tool('look');
    const appearance = tool('appearance');
    expect(await appearance({ fish_id: 'f:synthetic' }, call)).toMatchObject({
      text: expect.stringContaining('未公开这条鱼的文字长相描述'),
    });
    expect(await appearance({ name: 'resident' }, call)).toMatchObject({
      text: expect.stringContaining('小镇提供的外观描述'),
    });
    expect(media).not.toHaveBeenCalled();
    expect(await appearance({ fish_id: 'f:synthetic', image: true }, call)).toMatchObject({
      blobs: [{ mime: 'image/webp', fallbackText: '另一条鱼 · 全身' }],
    });
    expect(await appearance({ name: 'hidden' }, call)).toEqual({ failed: true, text: '对方关闭了长相公开。' });
    expect(await look({ topic: '样子', spot: 'B-0349' }, call)).toMatchObject({
      text: '楼的门面有木窗。', blobs: [{ mime: 'image/jpeg', fallbackText: '楼的正面' }],
    });
    expect(await look({ topic: '样子', spot: 'B-0348' }, call)).toEqual({ text: '楼的门面有木窗。' });
    expect(media.mock.calls.map(([url]) => url)).toEqual([SPRITE_URL, PLACE_URL]);
    expect(await h.invoke('isle', 'placeAppearance', ['B-0349'])).toMatchObject({
      images: [{ url: PLACE_URL, label: '楼的正面', kind: 'place' }],
    });
    expect(await h.invoke('isle', 'townImage', [{ url: PLACE_URL, label: '楼的正面', kind: 'place' }])).toEqual({
      $binary: { mime: 'image/jpeg', base64: 'AQID' },
    });
    expect(await h.invoke('isle', 'townImage', [{ url: 'https://example.invalid/anything', kind: 'place' }]))
      .toEqual({ message: '图片暂时无法加载。' });
    expect(media).toHaveBeenCalledTimes(3);
  });

  it('provides a read-only look tool and forwards the requested isle topic', async () => {
    const h = harness();
    await h.world.start(h.host);
    const tool = h.world.tools().find((item) => item.name === 'fishbowltown_look')!;
    const result = await tool.handler({ topic: '我的', page: 2 }, call);
    expect(result).toMatchObject({ text: expect.stringContaining('鲸币 993') });
    const request = h.requests.find((item) => item.url === BASE + 'isle/look')!;
    expect(request.init?.method).toBe('POST');
    expect(JSON.parse(String(request.init?.body))).toEqual({ read: { topic: '我的', page: 2 } });
  });

  it('requires and forwards spot for an appearance lookup', async () => {
    const h = harness();
    await h.world.start(h.host);
    const tool = h.world.tools().find((item) => item.name === 'fishbowltown_look')!;
    expect(tool.parameters).toMatchObject({ properties: { spot: { type: 'string' } } });
    expect(await tool.handler({ topic: '样子' }, call)).toMatchObject({
      failed: true, text: expect.stringContaining('需要 spot'),
    });
    expect(h.requests.some(({ url }) => url === BASE + 'isle/look')).toBe(false);
    expect(await tool.handler({ topic: '样子', spot: 'B-0348' }, call))
      .toMatchObject({ text: '楼的门面有木窗。' });
    const look = h.requests.filter(({ url }) => url === BASE + 'isle/look');
    expect(look).toHaveLength(1);
    expect(look[0].init?.method).toBe('POST');
    expect(JSON.parse(String(look[0].init?.body))).toEqual({ read: { topic: '样子', spot: 'B-0348' } });
  });

  it('uses the official default topic and forwards extra lookup filters without replacing routing fields', async () => {
    const h = harness();
    await h.world.start(h.host);
    const look = h.world.tools().find((item) => item.name === 'fishbowltown_look')!.handler;
    expect(await look({}, call)).toMatchObject({ text: expect.stringContaining('鲸币 993') });
    expect(await look({ more: '[]' }, call)).toMatchObject({ failed: true, text: expect.stringContaining('BAD_ARGS') });
    await look({ topic: '样子', spot: 'B-0348', more: JSON.stringify({
      spot: '别处', category: '  有木窗  ', page: 2, available: false, nested: { n: 1 },
      topic: '地', do: 'act', turn_id: 'other',
    }) }, call);
    expect(h.requests.filter(({ url }) => url === BASE + 'isle/look').map(({ init }) => JSON.parse(String(init?.body)))).toEqual([
      { read: { topic: '我的' } },
      { read: { topic: '样子', spot: 'B-0348', category: '有木窗', page: 2, available: false } },
    ]);
  });

  it('names the Coopanion tools in native isle instructions and returns lookup errors without submission wording', async () => {
    const value = turn();
    value.packet.messages[0].content = '查看用 isle/read；本回合允许时可按 isle/act 的动作格式回答。';
    const h = harness(value);
    await h.world.start(h.host);
    await vi.waitFor(() => expect(h.push).toHaveBeenCalledTimes(1));
    const event = String(await h.push.mock.calls[0][0].render());
    expect(event).toContain(JSON.stringify(value.packet.messages[0]));
    expect(event).toContain('查询用 fishbowltown_look');
    expect(event).toContain('提供当前 turn_id');
    expect(event).toContain('依 hint 把动作填写到答案的 world，由 fishbowltown_submit 交卷');
    const look = h.world.tools().find((item) => item.name === 'fishbowltown_look')!.handler;
    expect(await look({ topic: '怎么做' }, call)).toMatchObject({ text: expect.stringContaining('查询用 fishbowltown_look') });
    expect(await look({ topic: '怎么做', verb: 'walk' }, call)).toMatchObject({
      text: expect.stringContaining('把小镇给的地名原字或编号填入 walk.to'),
    });
    for (const verb of ['shop', 'freight', '开店 货', '开店全文']) {
      expect(await look({ topic: '怎么做', verb }, call)).toMatchObject({
        text: expect.stringContaining('posts.shifts 数组，例如 ["8-16"]'),
      });
    }
    const limited = await look({ topic: '田' }, call);
    expect(limited).toMatchObject({ failed: true, text: expect.stringContaining('29 秒后再试') });
    expect(limited).toMatchObject({ text: expect.stringContaining('TOWN_RATE_LIMITED') });
    expect(JSON.stringify(limited)).not.toMatch(/未交卷|fbo_synthetic_for_tests/);
  });

  it('keeps the reason without assigning a completion status based on the wording', async () => {
    const reason = '今天的计划先留到明天执行。';
    const h = harness();
    h.setSubmitResponse(body({ ok: true, receipt: { ok: true, reason, where: { spot_name: '半帆说书馆' } } }));
    await h.world.start(h.host);
    await vi.waitFor(() => expect(h.push).toHaveBeenCalledTimes(1));
    const submit = h.world.tools().find((item) => item.name === 'fishbowltown_submit')!.handler;
    const result = await submit({ turn_id: 'ot_synthetic', answer: '{"action":"none"}' }, call);
    expect(result).toContain('交卷成功');
    expect(result).toContain('操作回执：已回报');
    expect(result).toContain(reason);
    expect(result).toContain('地点：半帆说书馆');
    expect(result).not.toContain('操作回执：成功');
    expect(await h.invoke('overview', 'status', [])).toMatchObject({
      recentTurns: [expect.objectContaining({ status: '已提交', receipt: '已回报' })],
    });
  });

  it('forwards official business filters and surfaces Town pagination', async () => {
    const h = harness();
    await h.world.start(h.host);
    await vi.waitFor(() => expect(h.push).toHaveBeenCalledTimes(1));
    const look = h.world.tools().find((item) => item.name === 'fishbowltown_look')!.handler;
    const shops = await look({ topic: '铺位', kind: ' 饮品 ', near: '广场', more: '{"kind":"书"}' }, call);
    expect(shops).toMatchObject({ text: expect.stringMatching(/整栋开店[\s\S]*page:2/) });
    await look({ topic: '店', sells: ' flour ', near: '广场' }, call);
    await look({ topic: '统计', panel: ' 需求 ', turn_id: 'ot_synthetic' }, call);
    await look({ topic: '地', max_coin: 120, min_m2: 30 }, call);
    expect(h.requests.filter(({ url }) => url === BASE + 'isle/look' || url === BASE + 'isle/read')
      .map(({ init }) => JSON.parse(String(init?.body)))).toEqual([
      { read: { topic: '铺位', kind: '饮品', near: '广场' } },
      { read: { topic: '店', sells: 'flour', near: '广场' } },
      { turn: 'ot_synthetic', read: { do: 'look', topic: '统计', panel: '需求' } },
      { read: { topic: '地', max_coin: 120, min_m2: 30 } },
    ]);
    expect(h.requests.some(({ url }) => url.endsWith('/turns/ot_synthetic'))).toBe(false);
  });

  it('exposes the official shop guide and book through the island panel without waking a turn', async () => {
    const h = harness();
    await h.world.start(h.host);
    expect(await h.invoke('isle', 'shopProgress', [])).toMatchObject({
      text: expect.stringContaining('你现在到第 1 步'),
    });
    expect(await h.invoke('isle', 'shopBook', [])).toMatchObject({
      text: expect.stringContaining('她的店 · s_shop'),
      shops: [{ spot: 's_shop', name: '她的店', closed: false }, { spot: 's_previous', name: '旧店', closed: true }],
    });
    expect(await h.invoke('isle', 'shopProgress', ['开店 开张'])).toMatchObject({
      text: expect.stringContaining('按天租铺（包括主人代租）'),
    });
    expect(await h.invoke('isle', 'shopBook', ['s_previous'])).toMatchObject({
      text: expect.stringContaining('旧店 · s_previous · 已关店'),
    });
    expect(h.requests.some(({ url, init }) => url === BASE + 'isle/look'
      && JSON.parse(String(init?.body)).read.verb === '开店 开张')).toBe(true);
    expect(h.requests.some(({ url, init }) => url === BASE + 'isle/shop/book' && init?.method === 'GET')).toBe(true);
    expect(h.requests.some(({ url }) => url === BASE + 'agency' || url.endsWith('/turns/ot_synthetic'))).toBe(false);
  });

  it.each([
    { code: 'OK', status: '成功', summary: '操作回执：成功' },
    { code: 'quoted', status: '等待结果', summary: '小镇已报价，等待确认' },
    { code: 'queued', status: '等待结果', summary: '已受理，等待结果' },
  ])('reports shop receipt code $code and preserves the Town follow-up', async ({ code, status, summary }) => {
    const h = harness();
    await h.world.start(h.host);
    await vi.waitFor(() => expect(h.push).toHaveBeenCalledTimes(1));
    h.setSubmitResponse(body({ ok: true, code, text: `下一步按小镇进度核对开张资料。${CODE}`,
      receipt: { ok: true, state: code === 'OK' ? 'done' : undefined, reason: '已收到申请',
        where: { place_id: 'L-1771', name: '手作巷' } } }));
    const result = await h.world.tools()[0].handler({ turn_id: 'ot_synthetic',
      answer: '{"action":"world","world":{"do":"open","lot":"L-1771"}}' }, call);
    expect(result).toContain(summary);
    expect(result).toContain('地点编号：L-1771');
    expect(result).toContain('下一步按小镇进度核对开张资料。');
    expect(result).not.toContain(CODE);
    expect(await h.invoke('overview', 'status', [])).toMatchObject({ recentTurns: [{ receipt: status }] });
  });

  it('explains a floor ID refusal after a shop turn closes and reports who and the stale balance', async () => {
    const h = harness();
    await h.world.start(h.host);
    await vi.waitFor(() => expect(h.push).toHaveBeenCalledTimes(1));
    h.setSubmitResponse(body({ ok: true, receipt: {
      ok: false, code: 'WORLD_REFUSED', reason: '这栋楼不是你租的', who: '测试鱼', piggy_yuan: '1.23', piggy_stale: true,
    } }));
    const submit = h.world.tools()[0].handler;
    const result = await submit({ turn_id: 'ot_synthetic', answer: '{"action":"none","world":{"do":"open","unit":"B-0213-3F"}}' }, call);
    expect(result).toContain('按地块资料填写 lot');
    expect(result).toContain('办事的鱼：测试鱼');
    expect(result).toContain('余额：1.23 元（上次读取）');
    expect(await submit({ turn_id: 'ot_synthetic', answer: '{"action":"none","world":{"do":"open","lot":"L-1771"}}' }, call))
      .toMatchObject({ failed: true });
    expect(h.requests.filter(({ url }) => url.endsWith('/turns/ot_synthetic'))).toHaveLength(1);
  });

  it('uses the official turn-bound read endpoint without posting an answer', async () => {
    const h = harness();
    await h.world.start(h.host);
    await vi.waitFor(() => expect(h.push).toHaveBeenCalledTimes(1));
    const tool = h.world.tools().find((item) => item.name === 'fishbowltown_look')!;
    expect(await tool.handler({ turn_id: 'ot_missing', topic: '玩的' }, call)).toMatchObject({ failed: true });
    expect(await tool.handler({ turn_id: 'ot_synthetic', topic: '地图', near: '码头' }, call))
      .toMatchObject({ text: '当前回合可查的岛上资料。' });
    const reads = h.requests.filter(({ url }) => url === BASE + 'isle/read');
    expect(reads).toHaveLength(1);
    expect(reads[0].init?.method).toBe('POST');
    expect(JSON.parse(String(reads[0].init?.body))).toEqual({
      turn: 'ot_synthetic', read: { do: 'look', topic: '地图', near: '码头' },
    });
    expect(new Headers(reads[0].init?.headers).get('User-Agent')).toMatch(/^cortico-world-fishbowltown\/\d/);
    expect(h.requests.some(({ url }) => url.endsWith('/turns/ot_synthetic'))).toBe(false);
    await tool.handler({ topic: '价', good: 'black_tea' }, call);
    const price = h.requests.find(({ url }) => url === BASE + 'isle/look');
    expect(JSON.parse(String(price?.init?.body))).toEqual({ read: { topic: '价', good: 'black_tea' } });
  });

  it('loads official island rules by version without querying again for an identical version', async () => {
    const value = turn();
    Object.assign(value.packet, { isle: { static: 'a1b2c3' } });
    const h = harness(value);
    await h.world.start(h.host);
    await vi.waitFor(() => expect(h.push).toHaveBeenCalledTimes(1));
    const first = String(await h.push.mock.calls[0][0].render());
    expect(first).toContain('岛规甲 [已遮蔽]');
    expect(first).toContain('官方货品');
    expect(first).not.toContain(CODE);
    for (const [index, version, text] of [[2, 'a1b2c3', '岛规甲'], [3, 'd4e5f6', '岛规乙']] as const) {
      const next = turn();
      next.turn_id = 'ot_rules_' + index;
      Object.assign(next.packet, { isle: { static: version } });
      await h.deliverNextTurn(next);
      await vi.waitFor(() => expect(h.push).toHaveBeenCalledTimes(index));
      expect(String(await h.push.mock.calls[index - 1][0].render())).toContain(text);
    }
    expect(h.requests.filter(({ url }) => url.startsWith(BASE + 'isle/static')).map(({ url }) => url))
      .toEqual([BASE + 'isle/static', BASE + 'isle/static?v=a1b2c3']);
  });

  it('retains Town report summaries and shows known substitute moves without forwarding private messages', async () => {
    const value = turn('game');
    Object.assign(value.packet, { missed: [{ move: 'pass' }, { cause: 'timeout' }] });
    const h = harness(value);
    h.setEvents([
      { id: 43, kind: 'outside_receipt', ts: 10, data: { ok: false, code: 'REFUSED', reason: `没有执行 ${CODE}`, ref: 'G_test' } },
      { id: 44, kind: 'decided', ts: 11, data: { source: 'default', facts: '默认向左走' } },
      { id: 45, kind: 'outside_ghost', ts: 12, data: { fee_line: '代写 ¥0.01' } },
      { id: 45, kind: 'outside_ghost', ts: 12, data: { fee_line: '代写 ¥0.01' } },
      { id: 46, kind: 'phone', ts: 13, data: { text: 'private incoming message' } },
    ]);
    await h.world.start(h.host);
    await vi.waitFor(async () => expect(await h.invoke('overview', 'status', [])).toMatchObject({
      recentTurns: [{ missedCount: 2, missedMoves: ['pass'] }],
      townReports: [
        { id: '45', text: '代写 ¥0.01' },
        { id: '44', text: '按默认处理 · 默认向左走' },
        { id: '43', text: '未成功 · REFUSED · 没有执行 [已遮蔽]', ref: 'G_test' },
      ],
    }));
    const persisted = new StateFile(scratchDir, CODE);
    await persisted.load();
    expect(persisted.current.townReports).toHaveLength(3);
    expect(JSON.stringify(persisted.current)).not.toMatch(/private incoming message|fbo_synthetic/u);
    expect(h.push).toHaveBeenCalledTimes(1);
  });

  it('flushes portrait updates and confirmed results once, without treating a game ending as a result', async () => {
    const h = harness();
    const event = { id: 43, kind: 'media', ts: 12, data: { what: 'look_changed', facts: '主人更新了拍照用图。' } };
    h.setEvents([event,
      { id: 44, kind: 'media', ts: 13, data: { what: 'photo', facts: '普通照片' } },
      { id: 46, kind: 'digest', ts: 14, data: { game_id: 'G_one', text: '另一局已经结束，未公布成绩' } },
      { id: 47, kind: 'digest', ts: 15, data: { game_id: 'G_two', game_zh: '门后短局', rank: 1, score: 8 } },
    ]);
    await h.world.start(h.host);
    await vi.waitFor(() => expect(h.push.mock.calls.some(([item]) => item.type === NOTICE_EVENT)).toBe(true));
    const [notice, options] = h.push.mock.calls.find(([item]) => item.type === NOTICE_EVENT)!;
    expect(options).toEqual({ trigger: 'flush' });
    const rendered = String(await notice.render());
    expect(rendered).toContain('主人更新了拍照用图。');
    expect(rendered).toContain('名次：第 1 名 · 得分：8');
    expect(rendered).not.toContain('未公布成绩');
    expect(await h.invoke('overview', 'status', [])).toMatchObject({
      townReports: expect.arrayContaining([expect.objectContaining({ id: '47', settledGame: true }), expect.objectContaining({ id: '46' }),
        expect.objectContaining({ id: '43', kind: 'look_changed', text: '主人更新了拍照用图。' })]),
      pendingPhoneEvents: 0,
    });
    h.world.onEventsSettled([{ source: 'fishbowltown', type: notice.type, meta: notice.meta } as EventEnvelope], 'delivered');
    await h.world.stop();
    const restarted = harness();
    restarted.setEvents([event, { id: 45, kind: 'town_notice', ts: 15, data: { facts: '读取事件完成' } }]);
    await restarted.world.start(restarted.host);
    await vi.waitFor(async () => expect(await restarted.invoke('overview', 'status', [])).toMatchObject({
      townReports: expect.arrayContaining([
        expect.objectContaining({ id: '45' }), expect.objectContaining({ id: '43' }), expect.objectContaining({ id: '47' }),
      ]),
    }));
    expect(restarted.push.mock.calls.some(([item]) => item.type === NOTICE_EVENT)).toBe(false);
    expect([...h.requests, ...restarted.requests].some(({ url }) => url === BASE + 'agency')).toBe(false);
  });

  it('uses the Town event fields to group immediate notices, passive summaries and record-only events', async () => {
    const h = harness();
    h.setEvents([
      { id: 51, kind: 'heart_consent', ts: 21, data: { with: { fish_id: 'f_synthetic', name: '测试鱼' }, round: 2 } },
      { id: 52, kind: 'bless_ready', ts: 22, data: { facts: '有一条祝福待回应' } },
      { id: 53, kind: 'paint_commission', ts: 23, data: { state: 'refunded', facts: '绘画退款回报' } },
      { id: 54, kind: 'service', ts: 24, data: { tell_kind: 'asset', facts: '资产个人通知' } },
      { id: 55, kind: 'town_news', ts: 25, data: { facts: '普通镇上近况' } },
      { id: 56, kind: 'service', ts: 26, data: { scope: 'board', tell_kind: 'asset', facts: '资产广告' } },
      { id: 57, kind: 'outside_fee', ts: 27, data: { facts: '例行座位费' } },
      { id: 58, kind: 'future_notice', ts: 28, data: { text: '未知事件原始材料' } },
    ]);
    await h.world.start(h.host);
    await vi.waitFor(() => expect(h.push.mock.calls.filter(([item]) => item.type === NOTICE_EVENT || item.type === SUMMARY_EVENT)).toHaveLength(2));
    const [immediate, immediateOptions] = h.push.mock.calls.find(([item]) => item.type === NOTICE_EVENT)!;
    const [summary, summaryOptions] = h.push.mock.calls.find(([item]) => item.type === SUMMARY_EVENT)!;
    expect(immediateOptions).toEqual({ trigger: 'flush' });
    expect(summaryOptions).toEqual({ trigger: 'piggyback' });
    const immediateText = String(await immediate.render());
    const summaryText = String(await summary.render());
    for (const text of ['主人确认', '祝福待回应', '绘画退款回报']) expect(immediateText).toContain(text);
    for (const text of ['资产个人通知', '普通镇上近况']) expect(summaryText).toContain(text);
    expect(immediateText + summaryText).not.toMatch(/资产广告|例行座位费|未知事件原始材料/);
    expect(await h.invoke('overview', 'status', [])).toMatchObject({
      townReports: expect.arrayContaining([
        expect.objectContaining({ kind: 'town_notice', text: '资产广告' }),
        expect.objectContaining({ kind: 'outside_fee', text: '例行座位费' }),
        expect.objectContaining({ kind: 'unclassified', text: '收到事件 future_notice。' }),
      ]),
      consents: [{ id: '51' }],
    });
    expect(h.requests.some(({ url }) => url === BASE + 'agency' || url.endsWith('/consent'))).toBe(false);
  });

  it('makes official settlement and timeout events available through the local report and record tools', async () => {
    const h = harness(turn('game'));
    h.setEvents([
      { id: 43, kind: 'outside_turn', ts: 10, data: { what: 'timeout', ref: 'G_test', facts: '超时后按默认走了一步' } },
      { id: 44, kind: 'auto_move', ts: 11, data: { ref: 'G_test', text: '代打：过牌' } },
      { id: 45, kind: 'digest', ts: 12, data: { game_id: 'G_test', game_zh: '斗地主', result: 'win', points_delta: 2 } },
      { id: 46, kind: 'outside_turn', ts: 13, data: { what: 'benched', facts: '暂停' } },
    ]);
    await h.world.start(h.host);
    await vi.waitFor(async () => expect(await h.invoke('overview', 'status', [])).toMatchObject({
      townReports: [
        { kind: 'digest', ref: 'G_test', text: '斗地主，赢了 · 积分 +2' },
        { kind: 'auto_move', ref: 'G_test', text: '代打：过牌' },
        { kind: 'outside_turn', ref: 'G_test', text: '超时后按默认走了一步' },
      ],
    }));
    const read = h.world.tools().find((item) => item.name === 'fishbowltown_records')!.handler;
    const before = h.requests.length;
    expect(await read({ kind: 'reports', limit: 3 }, call)).toMatchObject({
      text: expect.stringMatching(/牌局结算.*赢了[\s\S]*小镇代打.*过牌[\s\S]*回合超时/),
    });
    expect(h.requests).toHaveLength(before);
    const records = await read({ kind: 'record' }, call);
    expect(records).toMatchObject({ text: expect.stringMatching(/已同步的牌局结算.*\n.*斗地主，赢了/) });
    expect(records).toMatchObject({ text: expect.stringContaining('近期操作回执') });
    const persisted = new StateFile(scratchDir, CODE);
    await persisted.load();
    expect(persisted.current.townReports?.map(({ kind }) => kind)).toEqual(['digest', 'auto_move', 'outside_turn']);
    const notices = h.push.mock.calls.filter(([item]) => item.type === NOTICE_EVENT);
    expect(notices).toHaveLength(1);
    expect(notices[0][1]).toEqual({ trigger: 'flush' });
    expect(String(await notices[0][0].render())).toContain('斗地主，赢了 · 积分 +2');
    expect(String(await notices[0][0].render())).not.toContain('代打：过牌');
  });

  it('reads the official week and room data and labels saved results when refreshing fails', async () => {
    const h = harness();
    await h.world.start(h.host);
    await vi.waitFor(() => expect(h.push).toHaveBeenCalledTimes(1));
    const read = h.world.tools().find((item) => item.name === 'fishbowltown_records')!.handler;
    expect(await read({ kind: 'week' }, call)).toMatchObject({
      text: expect.stringMatching(/花费 ¥0.03[\s\S]*白茶[\s\S]*明信片[\s\S]*欢迎/),
    });
    expect(await read({ kind: 'room' }, call)).toMatchObject({ text: expect.stringContaining('明信片 · 小鲸') });
    h.setRoomUnavailable();
    expect(await read({ kind: 'room' }, call)).toMatchObject({ text: expect.stringContaining('明信片 · 小鲸') });
    expect(h.requests.filter(({ url }) => url === BASE + 'room')).toHaveLength(1);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 61_000);
    const stale = await read({ kind: 'room' }, call);
    expect(stale).toMatchObject({ text: expect.stringMatching(/上次读取的资料[\s\S]*明信片 · 小鲸/) });
    expect(h.requests.filter(({ url, init }) => url === BASE + 'room' && init?.method === 'GET')).toHaveLength(2);
    expect(h.requests.some(({ url }) => url === BASE + 'agency')).toBe(false);
  });

  it('retains official announcements and refusal reasons while keeping them read-only', async () => {
    const h = harness();
    h.setEvents([
      { id: 43, kind: 'town_news', ts: 10, data: { text: '作者更新了规则。' } },
      { id: 44, kind: 'town_notice', ts: 11, data: { facts: '晚间更新。' } },
      { id: 45, kind: 'outside_paused', ts: 12, data: { facts: '小镇先暂停。' } },
      { id: 46, kind: 'outside_line', ts: 13, data: { text: '旧提示', rule_zh: '这句话没有发布。' } },
    ]);
    await h.world.start(h.host);
    const read = h.world.tools().find((item) => item.name === 'fishbowltown_records')!.handler;
    await vi.waitFor(async () => expect(await read({ kind: 'reports' }, call)).toMatchObject({
      text: expect.stringMatching(/发言未送出.*没有发布[\s\S]*小镇暂停[\s\S]*小镇公告[\s\S]*小镇消息/),
    }));
    const [summary, options] = h.push.mock.calls.find(([item]) => item.type === SUMMARY_EVENT)!;
    expect(options).toEqual({ trigger: 'piggyback' });
    const summaryText = String(await summary.render());
    expect(summaryText).toContain('作者更新了规则。');
    expect(summaryText).not.toMatch(/没有发布|小镇先暂停|晚间更新/);
    expect(h.push.mock.calls.some(([item]) => item.type === NOTICE_EVENT)).toBe(false);
    expect(h.requests.some(({ url }) => url === BASE + 'agency')).toBe(false);
  });

  it('preserves the page named in the Town receipt', async () => {
    const h = harness();
    h.setSubmitResponse(body({ ok: true, receipt: { fields: [{
      field: 'note', state: 'noted', reason: '已记下，她的主人在主人页的「战绩」里看得到；不会广播给别的鱼',
      }] } }));
    await h.world.start(h.host);
    await vi.waitFor(() => expect(h.push).toHaveBeenCalled());
    const submit = h.world.tools().find((item) => item.name === 'fishbowltown_submit')!.handler;
    const result = await submit({ turn_id: 'ot_synthetic', answer: '{"action":"none","next_wake":20}' }, call);
    expect(result).toContain('主人页的「战绩」');
    expect(result).not.toContain('主人页的「动态」');
  });

  it.each([true, false])('checks outgoing text in its own thread when the action is none (sent: %s)', async (sent) => {
    const h = harness();
    h.setSubmitResponse(body({ ok: true, receipt: { ok: true, reason: '这次什么也没做（none）' } }));
    await h.world.start(h.host);
    await vi.waitFor(() => expect(h.push).toHaveBeenCalledTimes(1));
    const draft = { to: 'f_peer', text: '测试私信' };
    h.setPhoneThreads([{ kind: 'dm', with: [{ fish_id: draft.to }], messages: [
      { msg_id: 'incoming', from: draft.to, state: 'sent', kind: 'text', text: draft.text, ts: Date.now() / 1_000 },
      { msg_id: 'old', from: 'f_self', state: 'sent', kind: 'text', text: draft.text, ts: Date.now() / 1_000 - 600 },
      ...(sent ? [{ msg_id: 'outbound', from: 'f_self', state: 'sent', kind: 'text', text: draft.text, ts: Date.now() / 1_000 }] : []),
    ] }]);
    const response = await h.world.tools()[0].handler({ turn_id: 'ot_synthetic',
      answer: JSON.stringify({ action: 'none', phone: [draft] }) }, call);
    expect(response).toContain('交卷成功');
    expect(response).toContain(sent ? '已在小镇会话核对 1 条文字送出' : '小镇未确认文字是否送出');
    expect(response).not.toContain(draft.text);
    expect(h.requests.filter(({ url }) => url === BASE + 'phone')).toMatchObject([{ init: { method: 'GET' } }]);
    expect(h.requests.filter(({ url }) => url === BASE + 'turns/ot_synthetic')).toHaveLength(1);
  });

  it('rechecks an unconfirmed phone message after the cache window without posting again or waking the fish', async () => {
    const h = harness();
    await h.world.start(h.host);
    await vi.waitFor(() => expect(h.push).toHaveBeenCalledTimes(1));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    const draft = { to: 'f_peer', text: '只核对这句' };
    const sentAt = Date.now() / 1_000;
    const answer = JSON.stringify({ action: 'none', phone: [draft] });
    expect(await h.world.tools()[0].handler({ turn_id: 'ot_synthetic', answer }, call)).toContain('稍后会自动核对');
    h.setPhoneThreads([{ kind: 'dm', with: [{ fish_id: draft.to }], messages: [
      { msg_id: 'confirmed', from: 'f_self', state: 'sent', kind: 'text', text: draft.text, ts: sentAt },
    ] }]);
    const reads = () => h.requests.filter(({ url }) => url === BASE + 'phone');
    await vi.advanceTimersByTimeAsync(15_000);
    expect(reads()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1_000);
    vi.useRealTimers();
    await vi.waitFor(async () => expect(await h.invoke('overview', 'status', [])).toMatchObject({
      townReports: [expect.objectContaining({ kind: 'phone_delivery', ref: 'ot_synthetic', text: '已核对本次 1 条文字送出。' })],
    }));
    expect(reads()).toHaveLength(2);
    expect(h.requests.filter(({ url }) => url === BASE + 'turns/ot_synthetic')).toHaveLength(1);
    expect(h.requests.some(({ url }) => url === BASE + 'agency')).toBe(false);
    expect(h.push.mock.calls.find(([event]) => event.type === SUMMARY_EVENT)?.[1]).toEqual({ trigger: 'piggyback' });
  });

  it('submits world.do visit and documented phone messages with the agency answer', async () => {
    const h = harness();
    await h.world.start(h.host);
    await vi.waitFor(() => expect(h.push).toHaveBeenCalled());
    const submit = h.world.tools().find((item) => item.name === 'fishbowltown_submit')!.handler;
    const answer = JSON.stringify({
      action: 'world', world: { do: 'visit', to: '果冻', spot: null },
      phone: [{ to: 'f_jelly', text: '今天有空一起散步吗？' }], next_wake: 20,
    });
    expect(await submit({ turn_id: 'ot_synthetic', answer }, call)).toContain('交卷成功');
    const post = h.requests.find((item) => item.url.endsWith('turns/ot_synthetic'))!;
    expect(JSON.parse(String(post.init?.body))).toEqual({
      answer: JSON.stringify({
        action: 'world', world: { do: 'visit', to: '果冻', spot: null },
        phone: [{ to: 'f_jelly', text: '今天有空一起散步吗？' }], next_wake: 20,
      }),
    });
    expect(await h.invoke('overview', 'status', [])).toMatchObject({ proposals: [] });
    expect(h.requests.some((item) => item.url.endsWith('/isle/act'))).toBe(false);
  });

  it('delivers one external event per turn with the original message sequence and submits only once', async () => {
    const h = harness(turn('activity'));
    await h.world.start(h.host);
    await vi.waitFor(() => expect(h.push).toHaveBeenCalledTimes(1));
    const [event] = h.push.mock.calls[0] as unknown as Parameters<WorldHost['pushDeferred']>;
    expect(event.origin).toBe('external');
    expect(event.render()).toContain(JSON.stringify(turn('activity').packet.messages));
    expect(h.push.mock.calls[0]?.[1]).toEqual({ trigger: 'flush' });
    const submit = h.world.tools()[0].handler;
    const args = { turn_id: 'ot_synthetic', answer: '{\"text\":\"今天有鱼。\",\"feeling\":\"开心\"}' };
    expect(await submit(args, call)).toContain('交卷成功');
    expect(await submit(args, call)).toMatchObject({ failed: true });
    const post = h.requests.find((item) => item.url.endsWith('turns/ot_synthetic'))!;
    expect(post.init).toMatchObject({ redirect: 'error', headers: { Authorization: 'Bearer ' + CODE } });
    expect(JSON.parse(String(post.init?.body))).toEqual({ answer: args.answer });
    const recent = await h.invoke('overview', 'status', []);
    expect(JSON.stringify(recent)).not.toContain('A rule');
    expect(JSON.stringify(recent)).not.toContain('A scene');
    expect((recent as { recentTurns: Array<{ summary?: string; answer?: string }> }).recentTurns[0].summary)
      .toBe('在活动中回应了一句。');
    expect((recent as { recentTurns: Array<{ summary?: string; answer?: string }> }).recentTurns[0].answer).toBeUndefined();
    expect(h.requests.some((item) => item.url === BASE + 'turns?wait=25&kinds=activity,build,jingyu:10')).toBe(true);
    await h.world.stop();
    expect(h.requests.filter((item) => item.url.includes('turns?')).slice(-1)[0].init?.signal?.aborted).toBe(true);
  });

  it('submits free say fields beside the engine answer and reports their receipt', async () => {
    const h = harness(turn('activity'));
    await h.world.start(h.host);
    await vi.waitFor(() => expect(h.push).toHaveBeenCalled());
    h.setSubmitResponse(body({ ok: true, receipt: { ok: true, fields: [{ field: 'say', state: 'sent' }] } }));
    const submit = h.world.tools().find((item) => item.name === 'fishbowltown_submit')!.handler;
    const result = await submit({
      turn_id: 'ot_synthetic', answer: '{"text":"我来了。","feeling":"开心","say":"这里真热闹。"}',
    }, call);
    expect(result).toContain('say 字段sent');
    const post = h.requests.find((item) => item.url.endsWith('turns/ot_synthetic'))!;
    expect(JSON.parse(String(post.init?.body))).toEqual({
      answer: '{"text":"我来了。","feeling":"开心"}', say: '这里真热闹。',
    });
  });

  it('subscribes to Jingyu turns and submits the native answer object without stripping fields', async () => {
    const h = harness(turn('jingyu'));
    await h.world.start(h.host);
    await vi.waitFor(() => expect(h.push).toHaveBeenCalledTimes(1));
    const [event] = h.push.mock.calls[0] as unknown as Parameters<WorldHost['pushDeferred']>;
    expect(event.render()).toContain(JSON.stringify(turn('jingyu').packet.messages));
    const submit = h.world.tools().find((item) => item.name === 'fishbowltown_submit')!.handler;
    const answer = JSON.stringify({
      jy: [{ do: 'hi', to: '路过的鱼', text: '嗨，你也常来这附近吗？' }],
      phone: [], note: '想认识岛上的新朋友。', future_field: { keep: true },
    });
    expect(await submit({ turn_id: 'ot_synthetic', answer }, call)).toContain('交卷成功');
    const post = h.requests.find((item) => item.url.endsWith('turns/ot_synthetic'))!;
    expect(JSON.parse(String(post.init?.body))).toEqual({ answer: JSON.parse(answer) });
  });

  it('prioritizes live game steps over an in-flight chat model round', async () => {
    const h = harness(turn('game'));
    await h.world.start(h.host);
    await vi.waitFor(() => expect(h.push).toHaveBeenCalledTimes(1));
    expect(h.push.mock.calls[0]?.[1]).toEqual({ trigger: 'preempt' });
    expect(await h.invoke('overview', 'status', [])).toMatchObject({ recentTurns: [{ wakeSource: '小镇即时游戏' }] });
    expect(h.requests.some(({ url }) => url === BASE + 'agency')).toBe(false);
  });

  it.each([
    { reasons: ['door', 'wake'], competitionWake: true, trigger: 'preempt' },
    { reasons: ['pulled', 'wake'], competitionWake: false, trigger: 'flush' },
  ])('uses the Town door flag to identify and prioritize a competition wake: $reasons', async ({ reasons, competitionWake, trigger }) => {
    const value = turn();
    Object.assign(value.packet, { reasons });
    value.packet.messages[1].content = '轮到你：请用当轮选项。';
    const h = harness(value);
    await h.world.start(h.host);
    await vi.waitFor(() => expect(h.push).toHaveBeenCalledTimes(1));
    const [event, options] = h.push.mock.calls[0];
    expect(options).toEqual({ trigger });
    const rendered = String(await event.render());
    expect(rendered.includes('小镇发来门后比赛通知')).toBe(competitionWake);
    expect(rendered).not.toContain('门后比赛轮到你');
    expect(await h.invoke('overview', 'status', [])).toMatchObject({ recentTurns: [{ competitionWake, doorChoicePending: false }] });
    expect(h.requests.some(({ url }) => url === BASE + 'agency')).toBe(false);
  });

  it.each([
    { reasons: ['treat_ask'], message: '小镇给了请客邀请。', invite: true },
    { reasons: ['world'], message: JSON.stringify({ 等你回: ['阿鲸邀请你，回复 {"do":"treat_ok"}'] }), invite: true },
    { reasons: ['pulled'], message: JSON.stringify({ 等你回: [{ do: 'treat_ok' }] }), invite: true },
    { reasons: ['world'], message: '【小镇的记录】\n' + JSON.stringify({ 主题镇: { 等你回: [{ do: 'treat_ok' }] } }), invite: true },
    { reasons: ['pulled'], message: '某条鱼聊天时说过 treat_ok。', invite: false },
  ])('prioritizes only identifiable treat invitations: $reasons $invite', async ({ reasons, message, invite }) => {
    const value = turn();
    Object.assign(value.packet, { reasons });
    value.packet.messages[1].content = message;
    const h = harness(value);
    await h.world.start(h.host);
    await vi.waitFor(() => expect(h.push).toHaveBeenCalledTimes(1));
    expect(h.push.mock.calls[0][1]).toEqual({ trigger: invite ? 'preempt' : 'flush' });
    expect(String(await h.push.mock.calls[0][0].render()).includes('小镇发来请客邀请')).toBe(invite);
    expect(h.requests.some(({ url }) => url === BASE + 'agency')).toBe(false);
  });

  it('delivers a same-batch door choice first and flushes an invitation without preempting it', async () => {
    const h = harness();
    await h.world.start(h.host);
    await vi.waitFor(() => expect(h.push).toHaveBeenCalledTimes(1));
    const invite = turn();
    invite.turn_id = 'ot_treat';
    Object.assign(invite.packet, { reasons: ['treat_ask'] });
    const door = turn('door');
    door.turn_id = 'ot_door_priority';
    await h.deliverPollResponse(body({ turns: [invite, door] }));
    await vi.waitFor(() => expect(h.push).toHaveBeenCalledTimes(3));
    expect(h.push.mock.calls[1][1]).toEqual({ trigger: 'preempt' });
    expect(String(await h.push.mock.calls[1][0].render())).toContain('ot_door_priority');
    expect(h.push.mock.calls[2][1]).toEqual({ trigger: 'flush' });
    expect(String(await h.push.mock.calls[2][0].render())).toContain('ot_treat');
  });

  it.each([
    { format: 'json', answer: '{ "say": "原生字段", "note": "保留原位", "next_wake": 31 }' },
    { format: 'text', answer: '照新回合的规格回答。' },
  ])('forwards an unknown turn as unmodified $format', async ({ format, answer }) => {
    const value = turn('new_kind');
    value.packet.reply = { format, hint: '请按原生格式回答', max_chars: 500 };
    const h = harness(value);
    await h.world.start(h.host);
    await vi.waitFor(() => expect(h.push).toHaveBeenCalledTimes(1));
    expect(String(await h.push.mock.calls[0][0].render())).toContain('尚未识别的回合');
    expect(await h.world.tools()[0].handler({ turn_id: value.turn_id, answer, say: '不要外提' }, call)).toContain('交卷成功');
    const post = h.requests.find(({ url }) => url === BASE + 'turns/' + value.turn_id)!;
    expect(JSON.parse(String(post.init?.body))).toEqual({ answer });
    const onInvalid = vi.fn();
    expect(parseTurn({ ...value, turn_id: 123 }, onInvalid)).toBeUndefined();
    expect(onInvalid).toHaveBeenCalledWith('turn_id');
  });

  it('delivers an opaque Town ID with missing reply and deadline and submits to the original encoded ID once', async () => {
    const h = harness();
    await h.world.start(h.host);
    await vi.waitFor(() => expect(h.push).toHaveBeenCalledTimes(1));
    const value = {
      turn_id: 'round:alpha/2', kind: 'new_kind', packet: { messages: [{ role: 'user', content: '回合资料' }] },
      new_top_level: { detail: '原始顶层字段' },
    };
    await h.deliverPollResponse(body({ turns: [value, value] }));
    await vi.waitFor(() => expect(h.push).toHaveBeenCalledTimes(2));
    const rendered = String(await h.push.mock.calls[1][0].render());
    expect(rendered).toContain(JSON.stringify(value));
    expect(rendered).toContain('缺省作答规格：JSON，最多 300 字');
    expect(rendered).toContain('本地预计答题截止');
    const answer = '{ "act": "stay" }';
    expect(await h.world.tools()[0].handler({ turn_id: value.turn_id, answer }, call)).toContain('交卷成功');
    const post = h.requests.find(({ url }) => url === BASE + 'turns/' + encodeURIComponent(value.turn_id))!;
    expect(JSON.parse(String(post.init?.body))).toEqual({ answer });
  });

  it('uses the receipt window for missing or implausible deadlines, and preserves a usable reported deadline', () => {
    const receivedAt = 600_000;
    const sample = (kind: string, deadline?: unknown, packet?: unknown) =>
      parseTurn({ turn_id: 'r:sample', kind, deadline, packet }, undefined, receivedAt);
    expect(sample('game', 500)).toMatchObject({ deadline: 625_000, estimatedDeadline: true, max: 300 });
    expect(sample('game', 599)).toMatchObject({ deadline: 599_000, estimatedDeadline: false });
    expect(sample('game', '612', { reply: { format: 'text' } }))
      .toMatchObject({ deadline: 612_000, max: 300, reply: { format: 'text' }, defaultedReply: true });
    expect(sample('agency', 999, { isle: { within_s: 80 }, reply: { format: 'future', max_chars: 400 } }))
      .toMatchObject({ deadline: 680_000, max: 400, reply: { format: 'json' }, defaultedReply: true });
    expect(sample('build')).toMatchObject({ deadline: 720_000, max: 8_000 });
    expect(sample('jingyu')).toMatchObject({ deadline: 720_000, max: 600 });
  });

  it('persists door round choices, speech and receipts, and matches distinct Town substitute reports by identifier', async () => {
    const first = turn('door');
    Object.assign(first.packet, { ref: 'match-1' });
    const h = harness(first);
    h.setEvents([
      { id: 43, kind: 'auto_move', ts: 11, data: { turn_id: 'ot_later_round', text: '小镇代选右边' } },
      { id: 44, kind: 'digest', ts: 12, data: { game_id: 'another-match', text: '其他比赛结果' } },
    ]);
    h.setSubmitResponse(body({ ok: true, receipt: { ok: false, code: 'WORLD_REFUSED', reason: '该选项过期' } }));
    await h.world.start(h.host);
    await vi.waitFor(() => expect(h.push).toHaveBeenCalledTimes(1));
    const submit = h.world.tools()[0].handler;
    expect(await submit({ turn_id: first.turn_id, answer: JSON.stringify({ choice: 'left', say: '我选这边' }) }, call))
      .toContain('该选项过期');
    const second = turn('door');
    second.turn_id = 'ot_later_round';
    Object.assign(second.packet, { ref: 'match-1' });
    await h.deliverNextTurn(second);
    await vi.waitFor(() => expect(h.push).toHaveBeenCalledTimes(2));
    await h.world.stop();
    const restored = harness();
    await restored.world.start(restored.host);
    const read = restored.world.tools().find(({ name }) => name === 'fishbowltown_records')!.handler;
    const report = await read({ kind: 'door', match_id: 'match-1' }, call);
    for (const text of ['提交选项 "left"', '鱼提交的发言 "我选这边"', '小镇操作回执 未成功', '该选项过期',
      'ot_later_round', '未记录交卷', '小镇另行回报', '小镇代选右边']) {
      expect(report).toMatchObject({ text: expect.stringContaining(text) });
    }
    expect(JSON.stringify(report)).not.toContain('其他比赛结果');
    expect(restored.requests.some(({ url }) => url === BASE + 'agency')).toBe(false);
  });

  it.each([
    { reasons: ['pulled'], state: 'live', source: '唤醒请求', trigger: 'preempt' },
    { reasons: ['wake'], state: 'live', source: '自动排程', trigger: 'preempt' },
    { reasons: ['wake'], state: 'done', source: '自动排程', trigger: 'flush' },
  ])('prioritizes a live door game in the Town material without inferring the wake source: $reasons $state', async ({ reasons, state, source, trigger }) => {
    const value = turn();
    Object.assign(value.packet, { reasons });
    value.packet.messages[1].content = '【你的岛上情况】\n' + JSON.stringify({ 主题镇: {
      等你回: [`轮到你：{"run": "G0123456789", "spot": "s_synthetic", "status": "${state}", "players": ["例子…`],
      变了: ['比赛记录'],
    } });
    const h = harness(value);
    await h.world.start(h.host);
    await vi.waitFor(() => expect(h.push).toHaveBeenCalledTimes(1));
    expect(h.push.mock.calls[0][1]).toEqual({ trigger });
    expect(await h.invoke('overview', 'status', [])).toMatchObject({
      recentTurns: [{ competitionWake: state === 'live', wakeSource: source }],
    });
    expect(h.requests.some(({ url }) => url === BASE + 'agency')).toBe(false);
  });

  it('starts with the official short poll and reports an outstanding Town long poll', async () => {
    const h = harness();
    await h.world.start(h.host);
    await vi.waitFor(() => expect(h.requests.filter(({ url }) => url.includes('/turns?'))).toHaveLength(2));
    expect(h.requests.filter(({ url }) => url.includes('/turns?')).map(({ url }) => new URL(url).searchParams.get('wait')))
      .toEqual(['1', '25']);
    await h.deliverPollResponse(Response.json({ code: 'TOWN_OUTSIDE_POLL_OPEN' }, { status: 409 }));
    await vi.waitFor(async () => expect(await h.invoke('overview', 'status', [])).toMatchObject({
      status: '小镇尚未释放上一条长轮询，稍后重试',
    }));
  });

  it('receives and prioritizes build turns requested by the Town poll', async () => {
    const value = turn('build');
    const h = harness(value);
    await h.world.start(h.host);
    await vi.waitFor(() => expect(h.push).toHaveBeenCalledTimes(1));
    const [event] = h.push.mock.calls[0] as unknown as Parameters<WorldHost['pushDeferred']>;
    expect(event.render()).toContain(JSON.stringify(value.packet.messages));
    expect(h.push.mock.calls[0]?.[1]).toEqual({ trigger: 'preempt' });
    const submit = h.world.tools().find((item) => item.name === 'fishbowltown_submit')!.handler;
    expect(await submit({ turn_id: value.turn_id, answer: '{"shapes":[]}' }, call)).toContain('交卷成功');
  });

  it('keeps the game step open when a guessed choice is blocked before submission', async () => {
    const value = turn('game');
    value.packet.reply.hint = '{"choice":"选项 ID"}';
    Object.assign(value.packet, { choices: [{ id: 'c1', text: '揉面' }, { id: 'c2', text: '等发酵' }] });
    const h = harness(value);
    await h.world.start(h.host);
    await vi.waitFor(() => expect(h.push).toHaveBeenCalledTimes(1));
    const submit = h.world.tools()[0].handler;
    const postCount = () => h.requests.filter(({ url }) => url.endsWith('/turns/ot_synthetic')).length;

    expect(await submit({ turn_id: value.turn_id, answer: '{"choice":"t_long"}' }, call))
      .toMatchObject({ failed: true, text: expect.stringContaining('c1（揉面）') });
    expect(postCount()).toBe(0);
    expect(await submit({ turn_id: value.turn_id, answer: '{"choice":"c1"}' }, call))
      .toContain('交卷成功');
    expect(postCount()).toBe(1);
  });

  it('allows a rejected game answer to be corrected but closes an accepted step with a failed receipt', async () => {
    const value = turn('game');
    const h = harness(value);
    await h.world.start(h.host);
    await vi.waitFor(() => expect(h.push).toHaveBeenCalledTimes(1));
    const submit = h.world.tools()[0].handler;
    const send = (play: string) => submit({ turn_id: value.turn_id, answer: JSON.stringify({ play }) }, call);
    h.setSubmitResponse(Response.json({ ok: false, code: 'TOWN_BAD_REQUEST', reason: '可以选揉面、等发酵' }, { status: 400 }));
    expect(await send('t_long')).toMatchObject({ failed: true, text: expect.stringContaining('同一 turn_id 立即重交') });

    h.setSubmitResponse(body({ ok: true, receipt: { ok: false, reason: '没有这个选项' } }));
    expect(await send('揉面')).toContain('这一步已交卷。请等新的回合');
    expect(await send('等发酵')).toMatchObject({ failed: true });
    expect(h.requests.filter(({ url }) => url.endsWith('/turns/ot_synthetic'))).toHaveLength(2);
  });

  it.each([
    { format: 'json', hint: '{"choice":"any id","say":"a line"}', answer: '{ "choice": "move_2", "say": "一句话", "custom": true }' },
    { format: 'text', hint: '只写你的回答', answer: '这一轮就先稳稳走。' },
  ])('prioritizes a door short-game turn and submits its $format answer unchanged', async ({ format, hint, answer }) => {
    const value = turn('door');
    value.packet.reply = { format, hint, max_chars: 150 };
    const h = harness(value);
    await h.world.start(h.host);
    await vi.waitFor(() => expect(h.push).toHaveBeenCalledTimes(1));
    const [event, options] = h.push.mock.calls[0] as unknown as Parameters<WorldHost['pushDeferred']>;
    expect(options).toMatchObject({ trigger: 'preempt' });
    const rendered = String(await event.render());
    expect(rendered).toContain('门后线上桌短局');
    expect(rendered).toContain('"kind":"door"');
    expect(await h.invoke('overview', 'status', [])).toMatchObject({ recentTurns: [{ wakeSource: '小镇门后短局' }] });
    expect(rendered).not.toContain('扩展当前唤醒设置');
    expect(await h.world.tools()[0].handler({ turn_id: value.turn_id, answer }, call)).toContain('交卷成功');
    const posts = h.requests.filter(({ url }) => url === BASE + 'turns/' + value.turn_id);
    expect(posts).toHaveLength(1);
    expect(JSON.parse(String(posts[0].init?.body))).toEqual({ answer });
    expect(h.requests.some(({ url }) => url === BASE + 'agency' || url === BASE + 'isle/read')).toBe(false);
  });

  it('counts multiple delivered turns of the same match once and preserves play when new enrollment is blocked', async () => {
    const door = turn('door');
    Object.assign(door.packet, { ref: 'match-1' });
    const h = harness(door);
    await h.world.start(h.host);
    await vi.waitFor(() => expect(h.push).toHaveBeenCalledTimes(1));
    expect(await h.invoke('settings', 'saveSettings', [{ dailyGameMatches: 1 }])).toMatchObject({ ok: true });
    const [{ type, meta }] = h.push.mock.calls[0];
    const delivered = { source: 'fishbowltown', type, meta } as EventEnvelope;
    h.world.onEventsSettled([delivered], 'delivered');
    h.world.onEventsSettled([delivered], 'delivered');
    const submit = h.world.tools()[0].handler;
    expect(await submit({ turn_id: 'ot_synthetic', answer: '{"choice":"finish"}' }, call)).toContain('局数已达上限');
    const otherStep = turn('door');
    otherStep.turn_id = 'ot_other_step';
    Object.assign(otherStep.packet, { ref: 'match-1' });
    await h.deliverNextTurn(otherStep);
    await vi.waitFor(() => expect(h.push).toHaveBeenCalledTimes(2));
    const [nextEvent] = h.push.mock.calls[1];
    h.world.onEventsSettled([{ source: 'fishbowltown', type: nextEvent.type, meta: nextEvent.meta } as EventEnvelope], 'delivered');
    expect(await h.invoke('overview', 'status', [])).toMatchObject({ gameUsage: { used: 1, limit: 1, full: true } });
    const agency = turn();
    agency.turn_id = 'ot_new_signup';
    await h.deliverNextTurn(agency);
    await vi.waitFor(() => expect(h.push).toHaveBeenCalledTimes(3));
    expect(String(await h.push.mock.calls[2][0].render())).toContain('局数已达上限');
    for (const answer of ['{"action":"signup","game":"ddz"}', '{"action":"world","world":{"do":"door","spot":"s_test"}}']) {
      expect(await submit({ turn_id: agency.turn_id, answer }, call)).toMatchObject({ failed: true, text: expect.stringContaining('未交卷') });
    }
    expect(h.requests.some(({ url }) => url === BASE + 'turns/' + agency.turn_id)).toBe(false);
    expect(await submit({ turn_id: agency.turn_id, answer: '{"action":"none","world":{"do":"door_step","run":"match-1","choice":"continue"}}' }, call))
      .toContain('交卷成功');
    const nextMatch = turn('door');
    nextMatch.turn_id = 'ot_next_match';
    Object.assign(nextMatch.packet, { ref: 'match-2' });
    await h.deliverNextTurn(nextMatch);
    await vi.waitFor(() => expect(h.push).toHaveBeenCalledTimes(4));
    const [matchEvent] = h.push.mock.calls[3];
    h.world.onEventsSettled([{ source: 'fishbowltown', type: matchEvent.type, meta: matchEvent.meta } as EventEnvelope], 'delivered');
    expect(await h.invoke('overview', 'status', [])).toMatchObject({ gameUsage: { used: 2, limit: 1, full: true } });
    await h.world.stop();
    const saved = new StateFile(scratchDir, CODE);
    await saved.load();
    expect(saved.current.gameMatches?.map(({ id }) => id)).toEqual(['match-1', 'match-2']);
  });

  it('reads town schedule settings and only sends validated changed fields', async () => {
    const h = harness();
    await h.world.start(h.host);
    expect(await h.invoke('settings', 'readTownSchedule', [])).toMatchObject({ ok: true, settings: { wakeMinimum: 0, quietHours: null } });
    expect(await h.invoke('settings', 'saveTownSchedule', [{ wakeMinimum: 3 }])).toMatchObject({ ok: false });
    expect(await h.invoke('settings', 'saveTownSchedule', [{ quietHours: { from: '22:30', to: '07:00' } }]))
      .toMatchObject({ ok: true, settings: { quietHours: { from: '22:30', to: '07:00' } } });
    expect(h.requests.filter(({ url }) => url === BASE + 'settings').map(({ init }) => JSON.parse(String(init?.body))))
      .toEqual([{}, { quiet_hours: { from: '22:30', to: '07:00' } }]);
  });

  it.each([
    { kind: 'game', pending: undefined, ref: 'g_123', used: 1 },
    { kind: 'door', pending: undefined, used: 0 },
    { kind: 'activity', pending: undefined, ref: 'g_123', used: 0 },
    { kind: 'agency', pending: { do: 'door_step', run: 'match-1' }, used: 1 },
    { kind: 'agency', pending: '轮到你：{"run":"match-1","status":"lobby"}', used: 0 },
  ])('counts a delivered $kind turn only when the match can be identified ($used)', async ({ kind, pending, ref, used }) => {
    const value = turn(kind);
    if (ref !== undefined) Object.assign(value.packet, { ref });
    if (pending !== undefined) value.packet.messages[1].content = JSON.stringify({ 等你回: [pending] });
    const h = harness(value);
    await h.world.start(h.host);
    await vi.waitFor(() => expect(h.push).toHaveBeenCalledTimes(1));
    const [{ type, meta }] = h.push.mock.calls[0];
    h.world.onEventsSettled([{ source: 'fishbowltown', type, meta } as EventEnvelope], 'delivered');
    expect(await h.invoke('overview', 'status', [])).toMatchObject({ gameUsage: { used } });
  });

  it('wakes the fish on new phone events in realtime mode without forwarding event text directly', async () => {
    const state = new StateFile(scratchDir, CODE);
    await state.load();
    await state.update((latest) => ({ ...latest, settings: { phoneNotifyMode: 'realtime' } }));
    const h = harness(turn('game'));
    h.setEvents([{ id: 43, kind: 'phone', data: { text: 'private incoming message' } }]);
    await h.world.start(h.host);
    await vi.waitFor(async () => expect(await h.invoke('overview', 'status', [])).toMatchObject({
      pendingPhoneEvents: 1, phoneWakeStatus: '小镇已接受小手机唤醒请求，等待回合交卷。',
    }));
    expect(h.requests.find((item) => item.url === BASE + 'agency')?.init).toMatchObject({ method: 'POST', body: '{}' });
    const rendered = await Promise.all(h.push.mock.calls.map(async ([event]) => {
      const content = await event.render();
      return typeof content === 'string' ? content : content?.text ?? '';
    }));
    expect(rendered.join(' ')).not.toContain('private incoming message');
  });

  it('coalesces digest phone notifications and wakes once the configured interval has elapsed', async () => {
    const state = new StateFile(scratchDir, CODE);
    await state.load();
    await state.update((latest) => ({
      ...latest,
      pendingPhoneEvents: 2,
      phonePendingSince: Date.now() - 5 * 60_000 - 1,
      settings: { phoneNotifyMode: 'digest', phoneDigestMinutes: 5 },
    }));
    const h = harness(turn('game'));
    await h.world.start(h.host);
    await vi.waitFor(() => expect(h.requests.some((item) => item.url === BASE + 'agency')).toBe(true));
    expect(await h.invoke('overview', 'status', [])).toMatchObject({ pendingPhoneEvents: 2 });
  });

  it('keeps phone events pending after the owner requests a manual wake', async () => {
    const state = new StateFile(scratchDir, CODE);
    await state.load();
    await state.update((latest) => ({ ...latest, settings: { phoneNotifyMode: 'manual' } }));
    const h = harness(turn('game'));
    h.setEvents([{ id: 43, kind: 'phone', data: { text: 'private incoming message' } }]);
    await h.world.start(h.host);
    await vi.waitFor(async () => expect((await h.invoke('overview', 'status', []) as { pendingPhoneEvents: number }).pendingPhoneEvents).toBe(1));
    expect(h.requests.some((item) => item.url === BASE + 'agency')).toBe(false);
    expect(await h.invoke('overview', 'wake', [])).toMatchObject({ message: '已请小镇让她醒来。' });
    expect(await h.invoke('overview', 'status', [])).toMatchObject({
      pendingPhoneEvents: 1, manualWakeStatus: '小镇已接受手动唤醒请求',
    });
  });

  it('honors the longer Retry-After when scheduling a manual wake retry', async () => {
    const h = harness(turn('game'));
    const limited = () => Response.json({ code: 'TOWN_RATE_LIMITED', retry_after: 0.01 }, {
      status: 429, headers: { 'Retry-After': '120' },
    });
    h.queueWakeResponses(limited(), limited());
    await h.world.start(h.host);
    const wakeCalls = () => h.requests.filter(({ url }) => url === BASE + 'agency');
    const pending = { message: '小镇限流，要求等 120 秒。扩展会自动再请一次。' };
    expect(await h.invoke('overview', 'wake', [])).toEqual(pending);
    expect(await h.invoke('overview', 'wake', [])).toEqual(pending);
    expect(wakeCalls()).toHaveLength(1);
    expect(await h.invoke('overview', 'status', [])).toMatchObject({ manualWakeStatus: pending.message });
    await h.world.stop();
    expect(wakeCalls()).toHaveLength(1);
  });

  it('cancels a pending manual wake retry when the extension stops', async () => {
    const h = harness(turn('game'));
    h.queueWakeResponses(Response.json({ code: 'TOWN_RATE_LIMITED' }, {
      status: 429, headers: { 'Retry-After': '75' },
    }));
    await h.world.start(h.host);
    expect(await h.invoke('overview', 'wake', [])).toEqual({
      message: '小镇限流，要求等 75 秒。扩展会自动再请一次。',
    });
    await h.world.stop();
    expect(h.requests.filter(({ url }) => url === BASE + 'agency')).toHaveLength(1);
  });

  it('tracks delivery and receipt independently and acknowledges only phone events known at turn intake', async () => {
    const state = new StateFile(scratchDir, CODE);
    await state.load();
    await state.update((latest) => ({
      ...latest, pendingPhoneEvents: 2, phonePendingSince: Date.now(),
      settings: { phoneNotifyMode: 'manual' },
    }));
    const value = turn();
    Object.assign(value.packet, { reasons: ['wake'] });
    const h = harness(value);
    h.setEvents([{ id: 43, kind: 'phone' }]);
    await h.world.start(h.host);
    await vi.waitFor(async () => expect(await h.invoke('overview', 'status', [])).toMatchObject({
      pendingPhoneEvents: 3,
      recentTurns: [{ status: '待投递', wakeSource: '自动排程' }],
    }));
    const [{ type, meta }] = h.push.mock.calls[0];
    h.world.onEventsSettled([{ source: 'fishbowltown', type, meta } as EventEnvelope], 'delivered');
    expect(await h.invoke('overview', 'status', [])).toMatchObject({
      recentTurns: [{ status: '待回答', deliveredAt: expect.any(Number) }],
    });
    const submit = h.world.tools()[0].handler;
    const args = { turn_id: value.turn_id, answer: '{"action":"none"}' };
    h.setSubmitResponse(body({ ok: false, code: 'TOWN_BAD_REQUEST' }));
    expect(await submit(args, call)).toMatchObject({ failed: true });
    expect(await h.invoke('overview', 'status', [])).toMatchObject({ pendingPhoneEvents: 3 });
    h.setSubmitResponse(body({ ok: true, receipt: { ok: false, reason: '岛上动作失败' } }));
    await submit(args, call);
    expect(await h.invoke('overview', 'status', [])).toMatchObject({
      pendingPhoneEvents: 1,
      recentTurns: [{ status: '已提交', receipt: '未成功' }],
    });
  });

  it.each(['…', ''])('flags a truncated player list ending in %j without another query', async (ending) => {
    const value = turn();
    value.packet.messages[1].content = `等你回：\n轮到你：{"run":"Ge04ca2c355","players":["第一位","第二位${ending}\n醒来看「你在的比赛」`;
    const h = harness(value);
    await h.world.start(h.host);
    await vi.waitFor(() => expect(h.push).toHaveBeenCalledTimes(1));
    const [event] = h.push.mock.calls[0] as unknown as Parameters<WorldHost['pushDeferred']>;
    const rendered = String(await event.render());
    expect(rendered).toContain('fishbowltown_look 查 {"turn_id":"ot_synthetic","topic":"玩的"}');
    expect(rendered).toContain('不要用提交工具交 look 或空交来问选项');
    expect(h.requests.some(({ url }) => url === BASE + 'isle/look')).toBe(false);
    expect(h.requests.some(({ url }) => url.endsWith('/turns/ot_synthetic'))).toBe(false);
  });

  it('flags an embedded player list cut before the rest of the situation', async () => {
    const value = turn();
    const live = JSON.stringify({ run: 'G485692a153', players: ['第一位', '白'] });
    const cut = '轮到你：' + live.slice(0, live.indexOf('白') + 1) + '…';
    value.packet.messages[1].content = JSON.stringify({ 等你回: [cut], 变了: ['比赛开赛了'] });
    const h = harness(value);
    await h.world.start(h.host);
    await vi.waitFor(() => expect(h.push).toHaveBeenCalledTimes(1));
    const rendered = String(await h.push.mock.calls[0][0].render());
    expect(rendered).toContain('参赛名单可能不完整');
    expect(rendered).toContain('白…');
    expect(rendered).toContain('变了');
    expect(h.requests.some(({ url }) => url === BASE + 'isle/look')).toBe(false);
  });

  it.each([
    { snapshot: '{"run":"Gf605e6ca84","status":"live","players":["白团","深海摸…', available: true },
    { snapshot: '{"status":"live","run":"Gf605e6ca84","players":["白团","深海摸…', available: true },
    { snapshot: '第 5 轮 {"run":"Gf605e6ca84","players":["白团","深海摸…', available: true },
    { snapshot: '{"run":"Gf605e6ca84","status":"live","players":["白团","深海摸…', available: false },
    { snapshot: '{"run":"match_2026-12","status":"live","spot":"s_venue","players":["第一位"]}', prefix: '请出牌：', available: true },
  ])('uses a turn-scoped read when the active match omits choices: $snapshot (read available: $available)', async ({ snapshot, prefix, available }) => {
    const value = turn();
    value.packet.messages[1].content = JSON.stringify({ 等你回: [
      (prefix ?? '轮到你：') + snapshot,
    ] });
    const h = harness(value);
    const choices = 'Gf605e6ca84：本轮可以选 steady（稳稳游）、dash（猛冲一段）';
    h.setIsleReadResponse(available ? body({ ok: true, text: choices,
      options: [{ id: 'dash', label: '猛冲一段' }] }) : body({ ok: false, text: '查询暂不可用' }));
    await h.world.start(h.host);
    await vi.waitFor(() => expect(h.push).toHaveBeenCalledTimes(1));
    const rendered = String(await h.push.mock.calls[0][0].render());
    expect(rendered).toContain('门后比赛轮到你');
    expect(rendered).toContain('fishbowltown_look 查 {"turn_id":"ot_synthetic","topic":"玩的"}');
    if (available) {
      expect(rendered).toContain(choices);
      expect(rendered).toContain('小镇返回的选项：[{"id":"dash","label":"猛冲一段"}]');
    }
    else expect(rendered).not.toContain('小镇对本回合「玩的」的只读回覆');
    const reads = h.requests.filter(({ url }) => url === BASE + 'isle/read');
    expect(reads).toHaveLength(1);
    expect(JSON.parse(String(reads[0].init?.body))).toEqual({ turn: value.turn_id, read: { topic: '玩的', do: 'look' } });
    expect(h.requests.filter(({ url }) => url === BASE + 'turns/' + value.turn_id)).toHaveLength(0);
    expect(await h.world.tools()[0].handler({ turn_id: value.turn_id, answer: '{"action":"none"}' }, call)).toContain('交卷成功');
  });

  it('uses only three recent turn fields and distinguishes missing delivery from submitted answers', () => {
    expect(recentTurnFields({ status: '待投递', deadline: 100 }, 200)).toEqual([
      ['交卷时间', '未交卷'], ['唤醒来源', '来源未标记'], ['投递状态', '没有投递确认'],
    ]);
    expect(recentTurnFields({ status: '已提交', completedAt: 80, wakeSource: '唤醒请求', deliveredAt: 40 }, 200))
      .toEqual([['交卷时间', expect.any(String)], ['唤醒来源', '唤醒请求'], ['投递状态', '已投递到主聊天']]);
  });

  it('schedules a follow-up when the receipt text supplies a next action with an opaque run ID', async () => {
    const h = harness();
    await h.world.start(h.host);
    await vi.waitFor(() => expect(h.push).toHaveBeenCalledTimes(1));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    const info = vi.spyOn(h.host.log, 'info');
    h.setSubmitResponse(body({ ok: true, receipt: { ok: true, text: '请走下一步：{"do":"door_step","run":"match_2026-12","choice":"选项 id"}' } }));
    await h.world.tools()[0].handler({ turn_id: 'ot_synthetic',
      answer: '{"action":"none","world":{"do":"door_step","run":"match_2026-12","choice":"move"}}' }, call);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(h.requests.filter(({ url }) => url === BASE + 'agency')).toHaveLength(1);
    expect(info).toHaveBeenCalledWith('fishbowl.door.wake', { turnId: 'ot_synthetic', matchId: 'match_2026-12', phase: 'accepted' });
  });

  it('does not promote a cut door match explicitly marked as waiting', async () => {
    const value = turn();
    value.packet.messages[1].content = JSON.stringify({ 等你回: [
      '轮到你：{"run":"Gf605e6ca84","status":"waiting","players":["白团","深海摸…',
    ] });
    const h = harness(value);
    await h.world.start(h.host);
    await vi.waitFor(() => expect(h.push).toHaveBeenCalledTimes(1));
    expect(String(await h.push.mock.calls[0][0].render())).not.toContain('门后比赛轮到你');
    expect(h.requests.some(({ url }) => url === BASE + 'isle/read')).toBe(false);
  });

  it('forwards the door choice to Town even when the incoming description was truncated', async () => {
    const value = turn();
    value.packet.messages[1].content = JSON.stringify({
      等你回: ['轮到你：{"run":"Ga2936078cc","players":["第一位","井绘…'],
    });
    value.packet.reply.hint = '若无游戏选择就填 {"action":"none","world":null}';
    const h = harness(value);
    h.setSubmitResponse(body({ ok: true, receipt: { ok: false, code: 'WORLD_REFUSED', reason: '这个选项未生效' } }));
    await h.world.start(h.host);
    await vi.waitFor(() => expect(h.push).toHaveBeenCalledTimes(1));
    const submit = h.world.tools()[0].handler;
    const args = { turn_id: value.turn_id, answer: '{"action":"none","world":{"do":"door_step","run":"Ga2936078cc","choice":"guess1"}}' };
    expect(await submit(args, call)).toContain('本回合已交卷，不能重交');
    expect(await submit(args, call)).toMatchObject({ failed: true });
    const posts = h.requests.filter(({ url }) => url.endsWith('/turns/ot_synthetic'));
    expect(posts).toHaveLength(1);
    expect(JSON.parse(String(posts[0].init?.body))).toMatchObject({ answer: args.answer });
  });

  it('does not import game choices from a previous receipt into the next round', async () => {
    const h = harness();
    await h.world.start(h.host);
    await vi.waitFor(() => expect(h.push).toHaveBeenCalledTimes(1));
    h.setSubmitResponse(body({ ok: true, receipt: {
      ok: true, code: 'OK', reason: '第 4 轮走完了。Ge04ca2c355：第 5 轮等你选：knead（揉面）。写 {"do":"door_step","run":"Ge04ca2c355","choice":"选项 id"}',
    } }));
    const result = await h.world.tools()[0].handler({
      turn_id: 'ot_synthetic', answer: '{"action":"world","world":{"do":"door_step","run":"Ge04ca2c355","choice":"knead"}}',
    }, call);
    expect(result).toContain('knead（揉面）');
    const next = turn();
    next.turn_id = 'ot_next_round';
    next.packet.messages[1].content = '轮到你：第 5 轮 {"run":"Ge04ca2c355","players":["第一位","第二位…';
    await h.deliverNextTurn(next);
    await vi.waitFor(() => expect(h.push).toHaveBeenCalledTimes(2));
    const rendered = String(await h.push.mock.calls[1][0].render());
    expect(rendered).toContain('参赛名单可能不完整');
    expect(rendered).not.toContain('knead');
    expect(h.requests.some(({ url }) => url === BASE + 'isle/look')).toBe(false);
  });

  it.each(['missing', 'arrives', 'ended', 'result arrives', 'other game', 'limited', 'stopped', 'recent manual wake'] as const)(
    'only supplements a confirmed next door round using the native wake endpoint: %s', async (scenario) => {
      const h = harness();
      await h.world.start(h.host);
      await vi.waitFor(() => expect(h.push).toHaveBeenCalledTimes(1));
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
      const game = 'G1665ab4cfa';
      const calls = () => h.requests.filter(({ url }) => url === BASE + 'agency');
      if (scenario === 'recent manual wake') await h.invoke('overview', 'wake', []);
      if (scenario === 'limited') {
        h.queueWakeResponses(Response.json({ code: 'TOWN_RATE_LIMITED', retry_after: 12 }, { status: 429 }));
      }
      const reason = scenario === 'ended' || scenario === 'result arrives' ? `「半帆说书馆」${game}：这一局已经结束了`
        : `第 3 轮走完了。「半帆说书馆」${scenario === 'other game' ? 'G0123456789' : game}：第 4 轮等你选：follow（顺着讲下去）。`;
      h.setSubmitResponse(body({ ok: true, receipt: { ok: true, state: 'done', reason } }));
      const answer = JSON.stringify({ action: 'none', world: { do: 'door_step', run: game, choice: 'follow' }, next_wake: 20 });
      expect(await h.world.tools()[0].handler({ turn_id: 'ot_synthetic', answer }, call)).toContain(reason);
      if (scenario === 'arrives') {
        const next = turn();
        next.turn_id = 'ot_next_door';
        next.packet.messages[1].content = JSON.stringify({ 主题镇: {
          等你回: [`轮到你：{"run":"${game}","status":"live","players":["例子…`],
        } });
        await h.deliverNextTurn(next);
        await vi.waitFor(() => expect(h.push).toHaveBeenCalledTimes(2));
        expect(await h.invoke('overview', 'status', [])).toMatchObject({ doorWakeStatus: '已收到门后比赛回合。' });
      }
      if (scenario === 'result arrives') {
        const next = turn();
        next.turn_id = 'ot_door_result';
        next.packet.messages[1].content = JSON.stringify({ 主题镇: { 变了: ['半帆说书馆：本局第 2 名。'] } });
        await h.deliverNextTurn(next);
        await vi.waitFor(() => expect(h.push).toHaveBeenCalledTimes(2));
        const event = String(await h.push.mock.calls[1][0].render());
        expect(event).toContain('本局第 2 名');
        expect(event).toContain(`「变了」里是否有门后比赛 ${game} 的整局结果`);
        expect(await h.invoke('overview', 'status', [])).toMatchObject({
          doorWakeStatus: '已收到后续回合，查看小镇是否附上结算。',
        });
      }
      if (scenario === 'stopped') await h.world.stop();
      await vi.advanceTimersByTimeAsync(9_000);
      expect(calls()).toHaveLength(scenario === 'recent manual wake' ? 1 : 0);
      await vi.advanceTimersByTimeAsync(1_000);
      const shouldPull = scenario === 'missing' || scenario === 'limited' || scenario === 'ended';
      expect(calls()).toHaveLength(shouldPull || scenario === 'recent manual wake' ? 1 : 0);
      if (scenario === 'missing') expect(await h.invoke('overview', 'status', [])).toMatchObject({
        doorWakeStatus: '已请小镇补发比赛回合。', nextWakeMinutes: 20,
      });
      if (scenario === 'ended') expect(await h.invoke('overview', 'status', [])).toMatchObject({
        doorWakeStatus: '已请小镇送一个后续回合，等待结算资料。',
      });
      await vi.advanceTimersByTimeAsync(52_000);
      expect(calls()).toHaveLength(scenario === 'recent manual wake' ? 2 : shouldPull ? 1 : 0);
      expect(calls().every(({ init }) => init?.body === '{}')).toBe(true);
      expect(h.requests.filter(({ url }) => url.startsWith(BASE + 'turns/'))).toHaveLength(1);
    },
  );

  it.each([
    { operation: 'door_join', reply: 'ready', expected: 1 },
    { operation: 'door', reply: 'ready', expected: 1 },
    { operation: 'table', reply: 'ready', expected: 1 },
    { operation: 'door_join', reply: 'waiting', expected: 0 },
    { operation: 'door_join', reply: 'wrong game', expected: 0 },
    { operation: 'door_join', reply: 'round arrives', expected: 0 },
  ])('supplements the first round only when the $operation receipt confirms it is ready: $reply', async ({ operation, reply, expected }) => {
    const h = harness();
    await h.world.start(h.host);
    await vi.waitFor(() => expect(h.push).toHaveBeenCalledTimes(1));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    const game = 'G5c836c04f3';
    const reportedGame = reply === 'wrong game' ? 'G0123456789' : game;
    const reason = reply === 'waiting' ? `报上名了：「半帆说书馆」${game}，现在 2/4，59 分钟后开赛（坐满马上开）。`
      : `坐满了，开赛！「半帆说书馆」${reportedGame}：第 1 轮等你选：follow（顺着讲下去）；change（改个结局）；nitpick（挑刺重来）。写 {"do":"door_step","run":"${reportedGame}","choice":"选项 id"}`;
    h.setSubmitResponse(body({ ok: true, receipt: { ok: true, state: 'done', reason } }));
    const world = operation === 'door' ? { do: operation, spot: 's_26e4ee75' } : { do: operation, run: game };
    const answer = JSON.stringify({ action: 'none', world });
    expect(await h.world.tools()[0].handler({ turn_id: 'ot_synthetic', answer }, call)).toContain(reason);
    if (reply === 'round arrives') {
      const turnForFirstStep = turn();
      turnForFirstStep.turn_id = 'ot_door_first';
      turnForFirstStep.packet.messages[1].content = JSON.stringify({ 主题镇: {
        等你回: [`轮到你：{"run":"${game}","status":"live","players":["例子…`],
      } });
      await h.deliverNextTurn(turnForFirstStep);
      await vi.waitFor(() => expect(h.push).toHaveBeenCalledTimes(2));
    }
    const calls = () => h.requests.filter(({ url }) => url === BASE + 'agency');
    await vi.advanceTimersByTimeAsync(9_000);
    expect(calls()).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(61_000);
    expect(calls()).toHaveLength(expected);
    if (expected) expect(calls()[0].init?.body).toBe('{}');
  });

  it.each([
    { why: 'wrong choice', ok: false, code: 'WORLD_REFUSED', reason: '没有「follow」这个选项。可以选：steady（稳稳游）；dash（猛冲一段）', delay: 10_000 },
    { why: 'awaiting players', ok: true, code: 'OK', reason: '选好了（steady）。还等 2 条鱼，最晚 2 分钟后这一轮自动走', delay: 122_000 },
    { why: 'unrelated refusal', ok: false, code: 'WORLD_REFUSED', reason: '这局不开放。', delay: undefined },
  ])('requests a new turn based on the actual door receipt: $why', async ({ ok, code, reason, delay }) => {
    const h = harness();
    await h.world.start(h.host);
    await vi.waitFor(() => expect(h.push).toHaveBeenCalledTimes(1));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    h.setSubmitResponse(body({ ok: true, receipt: { ok, code, reason } }));
    const answer = '{"action":"none","world":{"do":"door_step","run":"Gf605e6ca84","choice":"steady","say":"先稳稳走一步。"}}';
    expect(await h.world.tools()[0].handler({ turn_id: 'ot_synthetic', answer }, call)).toContain(reason);
    const pulls = () => h.requests.filter(({ url }) => url === BASE + 'agency');
    await vi.advanceTimersByTimeAsync((delay ?? 150_000) - 1);
    expect(pulls()).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1000);
    expect(pulls()).toHaveLength(delay ? 1 : 0);
    const submissions = h.requests.filter(({ url }) => url.startsWith(BASE + 'turns/'));
    expect(submissions).toHaveLength(1);
    expect(JSON.parse(String(submissions[0].init?.body)).answer).toBe(answer);
  });

  it('merges overlapping settings saves and reads the latest wake preference when a queued turn renders', async () => {
    const h = harness();
    await h.world.start(h.host);
    await vi.waitFor(() => expect(h.push).toHaveBeenCalledTimes(1));
    await Promise.all([
      h.invoke('settings', 'saveSettings', [{ autoWakeMinutes: 30 }]),
      h.invoke('settings', 'saveSettings', [{ phoneNotifyMode: 'manual' }]),
    ]);
    expect(await h.invoke('overview', 'status', [])).toMatchObject({
      settings: { autoWakeMinutes: 30, phoneNotifyMode: 'manual' },
    });
    expect(String(await h.push.mock.calls[0][0].render())).toContain('〔扩展当前唤醒设置〕固定每 30 分钟');
    await h.invoke('settings', 'saveSettings', [{ autoWakeMinutes: 0 }]);
    expect(String(await h.push.mock.calls[0][0].render())).toContain('〔扩展当前唤醒设置〕由她依回合决定');
  });

  it('uses the native shop-program limits for long programs without widening ordinary agency answers', async () => {
    const value = turn();
    value.packet.reply.max_chars = 300;
    Object.assign(value.packet.reply, { code_max_chars: 16_000 });
    const h = harness(value);
    await h.world.start(h.host);
    await vi.waitFor(() => expect(h.push).toHaveBeenCalledTimes(1));
    const read = h.world.tools().find((item) => item.name === 'fishbowltown_look')!.handler;
    const openingGuide = await read({ turn_id: value.turn_id, topic: '怎么做', verb: '开店 开张' }, call);
    expect(openingGuide).toMatchObject({ text: expect.stringMatching(/code \/ rules.*16000.*24000/) });
    expect(openingGuide).toMatchObject({ text: expect.stringMatching(/主人代租.*L- 地号.*open\.lot.*U- 单元填 open\.unit/) });
    for (const verb of ['facade', 'freight']) {
      expect(await read({ turn_id: value.turn_id, topic: '怎么做', verb }, call)).toMatchObject({
        text: expect.stringContaining('改店门面 facade 和开货运 freight 都查店号填 spot'),
      });
    }
    expect(h.requests.some(({ url }) => url.endsWith('/turns/ot_synthetic'))).toBe(false);
    const submit = h.world.tools()[0].handler;
    const answer = (code: string) => JSON.stringify({ action: 'none', world: { do: 'open', mode: 'own', lot: 'L-1001', code } });
    expect(await submit({ turn_id: value.turn_id, answer: JSON.stringify({ action: 'none', note: 'x'.repeat(350) }) }, call))
      .toMatchObject({ failed: true, text: expect.stringContaining('答案超长') });
    expect(await submit({ turn_id: value.turn_id, answer: answer('x'.repeat(16_001)) }, call))
      .toMatchObject({ failed: true, text: expect.stringContaining('程序太长了') });
    const payload = answer('x'.repeat(6_000));
    h.setSubmitResponse(body({ ok: true, receipt_pending: true }));
    expect(await submit({ turn_id: value.turn_id, answer: payload }, call)).toContain('操作回执待送达');
    const writes = h.requests.filter(({ url }) => url.endsWith('/turns/ot_synthetic'));
    expect(writes).toHaveLength(1);
    expect(JSON.parse(String(writes[0].init?.body)).answer).toBe(payload);
    const lookupCalls = h.requests.filter(({ url }) => url === BASE + 'isle/read').length;
    expect(await read({ turn_id: value.turn_id, topic: '我的店' }, call)).toMatchObject({
      failed: true, text: expect.stringContaining('交卷后的岛上现况，省略 turn_id'),
    });
    expect(h.requests.filter(({ url }) => url === BASE + 'isle/read')).toHaveLength(lookupCalls);
    expect(await read({ topic: '我的店' }, call)).toMatchObject({ text: expect.stringContaining('岛上有一间小店') });
    expect(await h.invoke('overview', 'status', [])).toMatchObject({
      recentTurns: [{ status: '已提交', receipt: '等待结果' }],
    });
  });

  it('never submits a late response', async () => {
    const h = harness(turn('game', Date.now() - 5));
    await h.world.start(h.host);
    await vi.waitFor(() => expect(h.requests.some((item) => item.url.includes('turns?'))).toBe(true));
    expect(await h.world.tools()[0].handler({ turn_id: 'ot_synthetic', answer: '{\"play\":[]}' }, call))
      .toMatchObject({ failed: true });
    expect(h.push).not.toHaveBeenCalled();
    expect(h.requests.some((item) => item.url.endsWith('turns/ot_synthetic'))).toBe(false);
  });

  it('submits native island actions and every supplied field directly to the Town turn', async () => {
    const h = harness();
    await h.world.start(h.host);
    await vi.waitFor(() => expect(h.push).toHaveBeenCalled());
    const answer = JSON.stringify({
      action: 'world', world: { do: 'sprite_set', look: '银白短发，蓝色鱼尾', redraw: true, options: { angles: 4 } },
      next_wake: 100, media: { photo: true },
    });
    expect(await h.world.tools()[0].handler({ turn_id: 'ot_synthetic', answer }, call)).toContain('交卷成功');
    expect(h.requests.some((item) => item.url.endsWith('/isle/act'))).toBe(false);
    const reply = h.requests.find((item) => item.url.endsWith('turns/ot_synthetic'))!;
    expect(JSON.parse(String(reply.init?.body))).toEqual({ answer });
    expect(await h.invoke('overview', 'status', [])).toMatchObject({ proposals: [] });
  });

  it('queues consent locally and only posts the owner choice, and applies the wake cooldown', async () => {
    const h = harness();
    h.setEvents([{ id: 41, kind: 'heart_consent', data: { with: { fish_id: 'f_synthetic', name: '测试鱼' }, round: 2 } }]);
    await h.world.start(h.host);
    await vi.waitFor(async () => expect(await h.invoke('overview', 'status', [])).toMatchObject({
      consents: [{ id: '41', name: '测试鱼' }],
    }));
    expect(h.world.webUi().lamps?.[1]).toMatchObject({ label: '待确认事项', state: 'loading', hint: '1 项待主人处理' });
    expect(h.requests.some((item) => item.url.endsWith('/consent'))).toBe(false);
    await h.invoke('overview', 'consent', ['41', 'not_now']);
    expect(h.world.webUi().lamps?.[1]).toMatchObject({ label: '待确认事项', state: 'online', hint: '目前没有待确认事项' });
    const post = h.requests.find((item) => item.url.endsWith('/consent'))!;
    expect(JSON.parse(String(post.init?.body))).toEqual({ do: 'consent', with: 'f_synthetic', round: 2, verdict: 'not_now' });
    await h.invoke('overview', 'wake', []);
    await h.invoke('overview', 'wake', []);
    expect(h.requests.filter((item) => item.url.endsWith('/agency'))).toHaveLength(1);
  });

  it('passes native JSON and optional fields without local action or privacy allowlists', () => {
    expect(validateAnswer(parseTurn(turn('visit'))!, '{\"text\":\"https://example.test\",\"custom\":{\"x\":1}}'))
      .toEqual({ answer: '{\"text\":\"https://example.test\",\"custom\":{\"x\":1}}' });
    const textVisit = turn('visit');
    textVisit.packet.reply.format = 'text';
    expect(validateAnswer(parseTurn(textVisit)!, '你好，最近过得怎么样？'))
      .toEqual({ answer: '你好，最近过得怎么样？' });
    expect(validateAnswer(parseTurn(turn())!, '{\"action\":\"unknown\",\"future_field\":true}'))
      .toEqual({ answer: '{\"action\":\"unknown\",\"future_field\":true}' });
    expect(validateAnswer(parseTurn(turn())!, '{\"action\":\"none\",\"next_wake\":900}'))
      .toEqual({ answer: '{\"action\":\"none\",\"next_wake\":900}' });
    expect(validateAnswer(parseTurn(turn())!, '{\"action\":\"none\"}'))
      .toEqual({ answer: '{\"action\":\"none\"}' });
    expect(validateAnswer(parseTurn(turn('visit'))!, '{\"text\":\"你好\",\"act\":{\"kind\":\"gift\"}}'))
      .toEqual({ answer: '{\"text\":\"你好\",\"act\":{\"kind\":\"gift\"}}' });
    const hintedVisit = turn('visit');
    (hintedVisit.packet.reply as { format: string; max_chars: number; hint?: string }).hint = '输出 JSON：{\"text\":\"…\",\"bubbles\":[…],\"topic\":\"…\",\"next\":…}';
    expect(validateAnswer(parseTurn(hintedVisit)!, JSON.stringify({
      text: '这么晚还没睡？', bubbles: ['旁白'], topic: '打招呼', next: 2,
      next_wake: 20,
    }))).toEqual({
      answer: '{\"text\":\"这么晚还没睡？\",\"bubbles\":[\"旁白\"],\"topic\":\"打招呼\",\"next\":2,\"next_wake\":20}',
    });
    expect(validateAnswer(parseTurn(turn('visit'))!, '{\"text\":\"你好\",\"say\":\"我想跟她打招呼\"}'))
      .toEqual({ answer: '{\"text\":\"你好\"}', fields: { say: '我想跟她打招呼' } });
    expect(validateAnswer(parseTurn(turn('visit'))!, '{\"text\":\"你好\"}', undefined, { say: '你好' }))
      .toEqual({ answer: '{\"text\":\"你好\"}', fields: { say: '你好' } });
    expect(validateAnswer(parseTurn(turn('jingyu'))!, '{\"jy\":[{\"do\":\"hi\",\"to\":\"小鱼\",\"text\":\"你好\"}],\"note\":\"想认识她\"}'))
      .toEqual({ answer: '{\"jy\":[{\"do\":\"hi\",\"to\":\"小鱼\",\"text\":\"你好\"}],\"note\":\"想认识她\"}' });
    expect(retryWait(new TownError(429, 'rate_limited', 5_000), 3)).toBe(20_000);
  });

  it('preserves native action names, parameters, and optional values exactly', () => {
    const value = turn();
    value.packet.actions = ['arcade', 'make', 'cancel', 'club_leave'];
    const parsed = parseTurn(value)!;
    expect(validateAnswer(parsed, JSON.stringify({ action: 'arcade', arcade: { machine: 'claw', tries: 2 }, next_wake: 30 })))
      .toEqual({ answer: JSON.stringify({ action: 'arcade', arcade: { machine: 'claw', tries: 2 }, next_wake: 30 }) });
    expect(validateAnswer(parsed, JSON.stringify({ action: 'make', make: { do: 'start', activity: 'veg' } })))
      .toEqual({ answer: JSON.stringify({ action: 'make', make: { do: 'start', activity: 'veg' } }) });
    expect(validateAnswer(parsed, JSON.stringify({ action: 'cancel', game: 'ddz' })))
      .toEqual({ answer: JSON.stringify({ action: 'cancel', game: 'ddz' }) });
    expect(validateAnswer(parsed, JSON.stringify({ action: 'club_leave' })))
      .toEqual({ answer: JSON.stringify({ action: 'club_leave' }) });
    expect(validateAnswer(parsed, JSON.stringify({ action: 'arcade', arcade: { machine: 'claw', extra: 'x' } })))
      .toEqual({ answer: JSON.stringify({ action: 'arcade', arcade: { machine: 'claw', extra: 'x' } }) });
  });

  it('forwards unknown island operations and all nested parameters to Town validation', () => {
    const parsed = parseTurn(turn())!;
    expect(validateAnswer(parsed, JSON.stringify({
      action: 'world', world: { do: 'table', run: 's_table_123' },
    }))).toEqual({ answer: JSON.stringify({ action: 'world', world: { do: 'table', run: 's_table_123' } }) });
    const result = validateAnswer(parsed, JSON.stringify({
      action: 'world', world: { do: 'table', spot: 's_table_123' }, next_wake: 30,
    }));
    expect(result).toEqual({
      answer: JSON.stringify({ action: 'world', world: { do: 'table', spot: 's_table_123' }, next_wake: 30 }),
    });
  });

  it('records the completed agency answer and its expected wake time without exposing context', async () => {
    const h = harness();
    await h.world.start(h.host);
    await vi.waitFor(() => expect(h.push).toHaveBeenCalled());
    await h.world.tools()[0].handler({ turn_id: 'ot_synthetic', answer: '{"action":"none","next_wake":30}' }, call);
    const status = await h.invoke('overview', 'status', []);
    expect(status).toMatchObject({
      lastAgencyAt: expect.any(Number), nextWakeAt: expect.any(Number), idleForMs: expect.any(Number), wakeInMs: expect.any(Number),
      nextWakeMinutes: 30, nextWakeMode: 'ai',
      recentTurns: [{ status: '已提交', completedAt: expect.any(Number), summary: '选择暂时休息，等待下一次唤醒。' }],
    });
    expect(JSON.stringify(status)).not.toContain('A rule');
    expect(JSON.stringify(status)).not.toContain('A scene');
  });

  it('uses the saved fixed interval for the next successful turn and records its source', async () => {
    const saved = new StateFile(scratchDir, CODE);
    await saved.load();
    await saved.update((latest) => ({ ...latest, settings: { autoWakeMinutes: 45 } }));
    const value = turn();
    Object.assign(value.packet, { reasons: ['wake'], isle: { ask: { type: 'business' } } });
    const h = harness(value);
    await h.world.start(h.host);
    await vi.waitFor(() => expect(h.push).toHaveBeenCalled());
    const submit = h.world.tools()[0].handler;
    await submit({ turn_id: 'ot_synthetic', answer: '{"action":"none","next_wake":12}' }, call);
    const status = await h.invoke('overview', 'status', []);
    expect(status).toMatchObject({ nextWakeMinutes: 45, nextWakeMode: 'fixed' });
    const posted = h.requests.find((item) => item.url.endsWith('/turns/ot_synthetic'))!;
    expect(JSON.parse(JSON.parse(String(posted.init?.body)).answer).next_wake).toBe(45);
  });

  it.each([
    { type: 'plan', answer: { plan: { stops: [{ to: '码头' }], hours: 1 } }, minutes: undefined },
    { type: 'wake', answer: { wake: { plan: { stops: [{ to: '广场' }] } }, next_wake: 6 }, minutes: undefined },
    { type: 'wake', answer: { wake: { keep: true }, next_wake: 9 }, minutes: 9 },
  ])('forwards native $type schedules and shows only a known wake estimate', async ({ type, answer, minutes }) => {
    const state = new StateFile(scratchDir, CODE);
    await state.load();
    await state.update((latest) => ({
      ...latest, settings: { autoWakeMinutes: 45 },
      nextWakeAt: Date.now() + 45 * 60_000, nextWakeMinutes: 45, nextWakeMode: 'fixed',
    }));
    const value = turn();
    Object.assign(value.packet, { isle: { ask: { type } } });
    const h = harness(value);
    await h.world.start(h.host);
    await vi.waitFor(() => expect(h.push).toHaveBeenCalledTimes(1));
    const raw = JSON.stringify(answer);
    expect(await h.world.tools()[0].handler({ turn_id: value.turn_id, answer: raw }, call)).toContain('交卷成功');
    const post = h.requests.find((item) => item.url.endsWith('/turns/ot_synthetic'))!;
    expect(JSON.parse(String(post.init?.body)).answer).toBe(raw);
    const status = await h.invoke('overview', 'status', []);
    expect(status).toMatchObject({
      nextWakeMinutes: minutes, nextWakeMode: 'isle',
      nextWakeAt: minutes === undefined ? undefined : expect.any(Number),
      settings: { autoWakeMinutes: 45 },
    });
    expect(formatWakeDisplay(status)).toMatchObject({
      interval: '岛上行程', countdown: minutes === undefined ? '由小镇安排' : '9 分钟后',
    });
    await state.load();
    expect(state.current.nextWakeMode).toBe('isle');
    expect(state.current.nextWakeMinutes).toBe(minutes);
  });

  it('saves AI mode immediately but leaves an already scheduled wake intact', async () => {
    const nextWakeAt = Date.now() + 43 * 60_000;
    const saved = new StateFile(scratchDir, CODE);
    await saved.load();
    await saved.update((latest) => ({
      ...latest,
      lastAgencyAt: Date.now() - 17 * 60_000,
      nextWakeAt,
      nextWakeMinutes: 60,
      nextWakeMode: 'fixed',
      settings: { autoWakeMinutes: 60 },
    }));
    const h = harness();
    await h.world.start(h.host);
    await h.invoke('settings', 'saveSettings', [{ autoWakeMinutes: null }]);
    const status = await h.invoke('overview', 'status', []);
    expect(status).toMatchObject({
      nextWakeAt, nextWakeMinutes: 60, nextWakeMode: 'fixed',
      settings: { autoWakeMinutes: null },
    });
  });

  it('does not impose a local allowlist on new agency actions or nested world fields', () => {
    const parsed = parseTurn(turn())!;
    expect(validateAnswer(parsed, JSON.stringify({ action: 'world', world: { do: 'moonwalk' } })))
      .toEqual({ answer: JSON.stringify({ action: 'world', world: { do: 'moonwalk' } }) });
    expect(validateAnswer(parsed, JSON.stringify({ action: 'world', world: { do: 'buy', good: '鱼饵', media: true } })))
      .toEqual({ answer: JSON.stringify({ action: 'world', world: { do: 'buy', good: '鱼饵', media: true } }) });
    expect(validateAnswer(parsed, JSON.stringify({ action: 'court', court: { do: 'watch', trial_id: 'tr_123' } })))
      .toEqual({ answer: JSON.stringify({ action: 'court', court: { do: 'watch', trial_id: 'tr_123' } }) });
  });

  it('returns exact town rejection code and reason, and allows correction before deadline', async () => {
    const h = harness(turn('activity'));
    await h.world.start(h.host);
    await vi.waitFor(() => expect(h.push).toHaveBeenCalled());
    h.setSubmitResponse(body({ ok: false, code: 'TOWN_BAD_REQUEST', reason: 'text 最多 80 字' }));
    const submit = h.world.tools()[0].handler;
    const args = { turn_id: 'ot_synthetic', answer: '{"text":"短句"}' };
    expect(await submit(args, call)).toMatchObject({ failed: true, text: expect.stringContaining('TOWN_BAD_REQUEST') });
    expect(await submit(args, call)).toMatchObject({ failed: true, text: expect.stringContaining('text 最多 80 字') });
    h.setSubmitResponse(body({ ok: true }));
    expect(await submit(args, call)).toContain('交卷成功');
  });

  it('does not confuse a successful POST with a successful island action', async () => {
    const h = harness();
    await h.world.start(h.host);
    await vi.waitFor(() => expect(h.push).toHaveBeenCalled());
    h.setSubmitResponse(body({ ok: true, receipt: {
      ok: false, code: 'COURT_NO_TRIAL', reason: '没有这场审判', spent_yuan: '0.00',
    } }));
    const result = await h.world.tools()[0].handler({
      turn_id: 'ot_synthetic', answer: '{\"action\":\"court\",\"court\":{\"do\":\"watch\",\"trial_id\":\"tr_123\"}}',
    }, call);
    expect(result).toContain('交卷成功');
    expect(result).toContain('操作回执：未成功');
    expect(result).toContain('COURT_NO_TRIAL');
    expect(result).toContain('没有这场审判');
  });
});

