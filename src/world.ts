import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { EventEnvelope, ToolDef, World, WorldHost, WorldWebUiDecl } from 'cortico/core/types.ts';
import { albumText, gameRecordText, historyTimestamp, roomGiftText, spendingText, townStatusText, visitDialogueText, visitsText, weekText } from './history.ts';
import { imageFiles, panelImage, placeImages, safeSpriteImageUrl, type TownImage } from './media.ts';
import { eventConsent, eventTownReport, identifier, MAX_ANNOUNCED_REPORTS, MAX_TOWN_REPORTS, StateFile, townReportDelivery, TOWN_REPORT_LABEL, type Consent, type DoorRound, type TownReport, type WakeMode, type WorldSettings } from './state.ts';
import { doorGameTurn, doorRunId, hasChoiceIds, isIslandScheduleTurn, isTreatInvite, knownTurnKind, parseTurn, shopProgramLimits, startsGame, validateAnswer, type Proposal, type Turn } from './turn.ts';
import { pause, record, retryWait, Town, TownError, townReceiptStatus } from './town.ts';

const ID = 'fishbowltown';
const OVERVIEW_PANEL = 'overview';
const SETTINGS_PANEL = 'settings';
const ISLE_PANEL = 'isle';
const PROPOSAL_TTL = 600_000;
const MAX_RECENT_TURNS = 10;
const MAX_SEEN_TURNS = 500;
const PHONE_RECHECK_DELAY = 16_000;
const DASHBOARD_REFRESH = 60_000;
const RECORD_CACHE_TTL = 60_000;
const CACHED_RECORDS = ['record', 'receipts', 'album', 'week', 'room'];
const DOOR_WAKE_GRACE = 10_000;
const AGENCY_MIN_GAP = 60_000;
const AGENCY_RETRY_MARGIN = 2_000;
const PORTRAIT_REFRESH = 10 * 60_000;
const PERSONAL_REFRESH = 5 * 60_000;
export { safeSpriteImageUrl } from './media.ts';
const ENV_PROMPT = fileURLToPath(new URL('./ENV_PROMPT.md', import.meta.url));
export const TURN_EVENT = ID + '.turn';
export const NOTICE_EVENT = ID + '.notice';
export const SUMMARY_EVENT = ID + '.summary';
export const SUBMIT: Omit<ToolDef, 'handler'> = {
  name: ID + '_submit',
  description: '将模型对当前鱼缸回合的答案交给小镇验证。未交卷可按提示在截止前修正；交卷成功后请勿再次提交。',
  tags: ['act'],
  interruptible: true,
  barrierAfter: true,
  parameters: {
    type: 'object',
    additionalProperties: false,
    properties: {
      turn_id: { type: 'string' }, answer: { type: 'string' },
      say: { type: 'string' }, note: { type: 'string' }, want: { type: 'string' },
    },
    required: ['turn_id', 'answer'],
  },
};
export const LOOK: Omit<ToolDef, 'handler'> = {
  name: ID + '_look', description: '只读查询岛上信息。开店查 topic「怎么做」、verb「开店」看进度；「开店 拿楼」查一步，「开店全文」看全篇。查能玩的店或牌桌用「玩的」。当前自主回合可带 turn_id 查询。默认查「我的」；查「样子」要填 spot。',
  tags: ['read'], interruptible: true,
  parameters: {
    type: 'object', additionalProperties: false,
    properties: {
      topic: { type: 'string', minLength: 1, maxLength: 80 },
      turn_id: { type: 'string', description: '只填当前未交卷且未过期的自主回合编号。交卷后省略此项，改查当前岛上资料。' },
      spot: { type: 'string', minLength: 1, maxLength: 60, description: '店号、地号、楼号或地名。查询「样子」时必须填写；「我的店」也可用。' },
      images: { type: 'boolean', description: '需要看图时填 true，例如查看地图。查询「样子」默认附上小镇提供的照片。' },
      near: { type: 'string', minLength: 1, maxLength: 60, description: '查某处附近的地图、地、楼、铺位、店或田，填地名或编号。' },
      good: { type: 'string', minLength: 1, maxLength: 60, description: '查价格时填写小镇提供的货号。' },
      kind: { type: 'string', minLength: 1, maxLength: 60, description: '查店或铺位时按小镇提供的类别筛选；查「玩的」时可填游戏名。' },
      sells: { type: 'string', minLength: 1, maxLength: 60, description: '查「店」时填货号，看附近哪家在卖。' },
      panel: { type: 'string', minLength: 1, maxLength: 60, description: '查「统计」或「我的店」时选择分项，例如「需求」或「等级」。' },
      max_coin: { type: 'number', minimum: 0, description: '查「地」或「楼」时的鲸币预算上限。' },
      min_m2: { type: 'number', minimum: 0, description: '查「地」时要求的最小面积（平方米）。' },
      verb: { type: 'string', maxLength: 80, description: '查「怎么做」时填动作或指南的步骤名，例如「开店 装修」「开店全文」「shop」。' },
      filter: { type: 'string', maxLength: 80 },
      page: { type: 'integer', minimum: 1, maximum: 100 },
      more: { type: 'string', maxLength: 2000, description: '小镇指南列出的其他筛选，填 JSON 对象字串。单独填写的参数优先。' },
    },
  },
};
export const APPEARANCE: Omit<ToolDef, 'handler'> = {
  name: ID + '_appearance',
  description: '按名字或鱼号查看另一条鱼或镇民的公开外观资料。需要看实际长相时可指定附上一张公开立绘。只读。',
  tags: ['read'], interruptible: true,
  parameters: {
    type: 'object', additionalProperties: false,
    properties: {
      name: { type: 'string', maxLength: 80, description: '小镇显示的名字；与 fish_id 二选一。' },
      fish_id: { type: 'string', maxLength: 80, description: '小镇的 fish_id、f: 鱼号或 r: 镇民号；与 name 二选一。' },
      image: { type: 'boolean', description: '填 true 才附上官方公开的全身立绘，默认只返回文字。' },
    },
  },
};
const JINGYU_SECTIONS = ['feed', 'messages', 'people', 'me', 'all'];
export const RECORDS: Omit<ToolDef, 'handler'> = {
  name: ID + '_records',
  description: '主人问起或自己需要核对时，查询鲸遇、回执、店账、花费、串门、战绩、门后比赛记录、小镇回报、相册、一周记录、房间礼物或岛上近况。只读，不发消息、不唤醒、不花钱。',
  tags: ['read'], interruptible: true,
  parameters: {
    type: 'object', additionalProperties: false,
    properties: {
      kind: { type: 'string', enum: ['jingyu', 'receipts', 'shop', 'spending', 'visits', 'record', 'door', 'reports', 'album', 'week', 'room', 'status'] },
      section: { type: 'string', enum: JINGYU_SECTIONS, description: '仅鲸遇：默认 feed（动态）。messages 查消息，people 查可以认识的鱼，me 查自己的资料，all 查全部。' },
      limit: { type: 'integer', minimum: 1, maximum: 50, description: '仅 receipts、reports 和串门列表 visits（不带 visit_id）可填，默认 10 笔。reports 最多保留 20 笔。鲸遇 jingyu 不填 limit。' },
      spot: { type: 'string', minLength: 1, maxLength: 80, description: '仅店账：填她自己店的店号，省略由小镇选店。' },
      visit_id: { type: 'string', minLength: 1, maxLength: 128, description: '仅串门：填列表返回的编号可查那一次的对话；省略则查最近串门列表。' },
      match_id: { type: 'string', minLength: 1, maxLength: 128, description: '仅门后比赛记录：填该局编号，或没有局号时填回合编号。省略则查最近一局。' },
    },
    required: ['kind'],
  },
};

type PendingTurn = Turn & { submitting?: boolean; closed?: boolean; phoneThrough?: number; doorGame?: string; doorWake?: boolean };
type ObjectData = Record<string, unknown>;
type PendingProposal = {
  id: string;
  proposal: Proposal;
  expiresAt: number;
};
type RecentTurn = {
  id: string;
  deliveryKey: string;
  kind: Turn['kind'];
  receivedAt: number;
  deadline: number;
  estimatedDeadline?: boolean;
  completedAt?: number;
  status: '待投递' | '待回答' | '处理中' | '已提交' | '已逾期' | '已关闭' | '提交失败' | '已丢弃';
  deliveredAt?: number;
  wakeSource?: string;
  competitionWake?: boolean;
  doorChoicePending?: boolean;
  matchId?: string;
  missedCount?: number;
  missedMoves?: string[];
  receipt?: ReturnType<typeof townReceiptStatus>;
  summary?: string;
};
type Runtime = {
  stop: AbortController;
  api: Town;
  host: WorldHost;
  state: StateFile;
  turns: Map<string, PendingTurn>;
  seenTurns: Set<string>;
  queuedNotices: Map<string, string[]>;
  phoneCheckTimers: Set<ReturnType<typeof setTimeout>>;
  summaryNoticeKey?: string;
  noticeWrite?: Promise<void>;
  proposals: Map<string, PendingProposal>;
  choices: Set<string>;
  recentTurns: RecentTurn[];
  isleRules?: { version: string; text: string };
  isleRulesRequests: Map<string, Promise<string>>;
  jobs: Promise<void>[];
  gameMatches: Map<string, string>;
  gameMatchesWrite?: Promise<void>;
  stateReady: boolean;
  wakeAt: number;
  nextAgencyRequestAt: number;
  manualWakeStatus?: string;
  manualWakeRetry?: Promise<void>;
  doorWake?: { game: string; result: boolean; timer: ReturnType<typeof setTimeout> };
  doorWakeStatus?: string;
  doorResultGame?: string;
  phoneWakeStatus?: string;
  lastAgencyAt?: number;
  nextWakeAt?: number;
  nextWakeMinutes?: number;
  nextWakeMode?: WakeMode;
  isleLookCalls: number[];
  recordCache: Map<string, { entry?: { data: ObjectData; at: number } }>;
  overview?: {
    updatedAt: number; portraitUpdatedAt: number; personalUpdatedAt: number; status: ObjectData;
    portrait?: ObjectData; personal?: ObjectData; error?: string;
  };
  portraitBytes?: { url: string; base64: string };
  overviewJob?: Promise<void>;
  status: string;
  eventStatus: string;
};

const DAY_MS = 86_400_000;
function townDate(now = Date.now()): string {
  return new Date(now + 8 * 3_600_000).toISOString().slice(0, 10);
}

function gameUsage(run: Runtime) {
  const date = townDate();
  const limit = run.state.current.settings.dailyGameMatches ?? null;
  const used = [...run.gameMatches.values()].filter((day) => day === date).length;
  return { used, limit, full: limit !== null && used >= limit };
}

const GAME_QUOTA_FULL = '今天的游戏局数已达上限。暂停开新局和报名；已经开始的比赛照常答。';
const CLOCK_TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/u;
type SecretAccess = {
  get: (name: string) => string;
  store: (name: string, value: string) => void;
};


export function summarizePersonalIsle(data: unknown): ObjectData {
  const lines: string[] = [];
  const add = (value: unknown) => {
    if (typeof value === 'string') lines.push(...value.split(/[\r\n;；。]+/u));
    else if (typeof value === 'number') lines.push(String(value));
  };
  if (record(data)) {
    add(data.text);
    if (Array.isArray(data.items)) for (const item of data.items) {
      if (typeof item === 'string' || typeof item === 'number') add(item);
      else if (record(item)) {
        const label = item.name ?? item.title ?? item.label ?? item.field ?? item.key;
        const value = item.value ?? item.text ?? item.line ?? item.description ?? item.desc ?? item.content;
        if (typeof label === 'string' && (typeof value === 'string' || typeof value === 'number')) add(`${label}：${value}`);
        else for (const [key, child] of Object.entries(item)) {
          if (typeof child === 'string' || typeof child === 'number') add(`${key}：${child}`);
        }
      }
    }
  } else add(data);

  const found: ObjectData = {};
  for (const raw of lines) {
    const line = raw.replace(/```[\s\S]*?```|`[^`]*`/gu, '').replace(/\s+/gu, ' ').trim();
    if (!line || line.length > 240) continue;
    if (/^(?:鲸币|鯨幣|coin)\s*[:：]?\s*\S/iu.test(line)) found.coin ??= line;
    else if (/^(?:饭票|飯票|meal[_ ]?tickets?)\s*[:：]?\s*\S/iu.test(line)) found.ticket ??= line;
    else if (/(?:兑换所|兌換所|汇率|匯率|卖回饭票|賣回飯票|exchange[_ ]?rate)/iu.test(line)) found.exchangeRate ??= line;
    else if (/^(?:身份|identity)\s*[:：]?\s*\S/iu.test(line)) found.identity ??= line;
    else if (/^(?:住|住所|住址|居住地|residence)\s*[:：]?\s*\S/iu.test(line)) found.residence ??= line;
    else if (/^在\s+\S/u.test(line) && !/^在\s*(?:鱼缸岛|魚缸島|岛上|島上)/u.test(line)) found.location ??= line;
    else if (/^(?:位置|所在地|location)\s*[:：]?\s*\S/iu.test(line)) found.location ??= line;
  }
  return found;
}

function summarizeRecentTurn(turn: Turn, answer: string): string {
  if (turn.kind === 'visit') return '在串门时回复了对方。';
  if (turn.kind === 'activity') return '在活动中回应了一句。';
  if (turn.kind === 'game') return '在牌桌送出了一步回应。';
  if (turn.kind === 'door') return '已提交门后线上桌短局回应。';
  if (turn.kind === 'build') return '已提交岛上建造回合。';
  if (turn.kind === 'jingyu') return '已提交鲸遇回合。';
  let value: unknown;
  try { value = JSON.parse(answer); } catch { return '已完成一次自主决定。'; }
  if (!record(value)) return '已完成一次自主决定。';
  const decision = record(value.answer) ? value.answer : value;
  const world = record(decision.world) ? decision.world : undefined;
  const goto = record(decision.goto) ? decision.goto : undefined;
  const action = String(world?.do ?? goto?.place ?? decision.action ?? '');
  if (!action || action === 'none' || action === 'rest') return '选择暂时休息，等待下一次唤醒。';
  if (Array.isArray(decision.phone) && decision.phone.length) return '决定发消息联系鱼友。';
  const labels: Record<string, string> = {
    world: '进行岛上活动', sprite_set: '申请绘制整套立绘', walk: '前往岛上地点', visit: '岛上串门',
    plant: '种植', harvest: '收成', shop: '管理店铺', open: '开启店铺', buy: '购买', sell: '出售',
    claim: '圈地', table: '加入牌桌', arcade: '游乐场活动', make: '制作或农作',
  };
  if (action === 'visit') return '决定去岛上串门。';
  if (action === 'walk') return '决定前往岛上地点。';
  return `决定${labels[action] ?? '进行一项岛上活动'}。`;
}

function operationReceipt(response: ObjectData): ObjectData | undefined {
  const nested = record(response.receipt) ? response.receipt : undefined;
  const directHasReceipt = ['code', 'reason', 'where', 'spent_yuan', 'state'].some((key) => response[key] !== undefined);
  if (!nested) return directHasReceipt ? response : undefined;
  return { text: response.text, code: response.code, ...nested };
}

function outgoingPhoneTexts(answer: unknown): { to: string; text: string }[] {
  if (!record(answer) || !Array.isArray(answer.phone)) return [];
  return answer.phone.flatMap((item) => record(item) && typeof item.to === 'string' && typeof item.text === 'string'
    && item.to.trim() && item.text.trim() ? [{ to: item.to.trim(), text: item.text.trim() }] : []).slice(0, 2);
}

function confirmedPhoneTexts(data: ObjectData, drafts: ReturnType<typeof outgoingPhoneTexts>, since: number, until: number): number {
  if (!Array.isArray(data.threads)) return 0;
  const matched = new Set<string>();
  for (const draft of drafts) {
    const thread = data.threads.find((item) => record(item) && item.kind === 'dm'
      && Array.isArray(item.with) && item.with.length === 1 && record(item.with[0]) && item.with[0].fish_id === draft.to);
    if (!record(thread) || !Array.isArray(thread.messages)) continue;
    const message = thread.messages.find((item) => record(item) && typeof item.msg_id === 'string' && !matched.has(item.msg_id)
      && typeof item.from === 'string' && item.from !== draft.to && item.from.length > 0 && item.kind === 'text' && item.state === 'sent'
      && typeof item.text === 'string' && item.text.trim() === draft.text
      && typeof item.ts === 'number' && item.ts >= since && item.ts <= until);
    if (record(message) && typeof message.msg_id === 'string') matched.add(message.msg_id);
  }
  return matched.size;
}

function summarizeReceipt(response: ObjectData, api: Town, includeAccount = false): string | undefined {
  const receipt = operationReceipt(response);
  if (!receipt) return;
  const parts: string[] = [];
  const outcome = townReceiptStatus(receipt);
  if (outcome === '等待结果') parts.push(receipt.code === 'quoted' ? '小镇已报价，等待确认' : '已受理，等待结果');
  else if (outcome !== '结果未确认') parts.push('操作回执：' + outcome);
  if (typeof receipt.code === 'string') parts.push('代码：' + receipt.code);
  if (typeof receipt.reason === 'string') parts.push('原因：' + receipt.reason);
  if (typeof receipt.state === 'string') parts.push('状态：' + receipt.state);
  const where = receipt.where;
  const place = record(where) ? [where.spot_name, where.name, where.place_name, where.venue_name,
    where.game_zh, where.place_id, where.kind].find((value) => typeof value === 'string' && value.trim()) : where;
  if (typeof place === 'string' && place.trim()) parts.push('地点：' + (place === 'world' ? '鱼缸岛' : place));
  if (typeof receipt.spent_yuan === 'string' || typeof receipt.spent_yuan === 'number') {
    parts.push('本次花费：' + receipt.spent_yuan + ' 元');
  }
  if (Array.isArray(receipt.fields)) for (const item of receipt.fields) {
    if (!record(item) || typeof item.field !== 'string') continue;
    const state = typeof item.state === 'string' ? item.state : '状态未知';
    const reason = typeof item.reason === 'string' ? `：${item.reason}` : '';
    parts.push(`${item.field} 字段${state}${reason}`);
  }
  if (record(receipt.want)) {
    const state = typeof receipt.want.state === 'string' ? receipt.want.state : '状态未知';
    const reason = typeof receipt.want.reason === 'string' ? `：${receipt.want.reason}` : '';
    parts.push(`她的想法${state}${reason}`);
  }
  const placeId = record(where) && typeof where.place_id === 'string' && where.place_id !== 'world' && where.place_id !== place
    ? `地点编号：${where.place_id}` : undefined;
  const reason = typeof receipt.reason === 'string' ? receipt.reason.trim() : undefined;
  const extraText = typeof receipt.text === 'string' && receipt.text.trim() && receipt.text.trim() !== reason
    ? receipt.text.trim() : undefined;
  const summary = api.redact(parts.join('；')).slice(0, 800);
  const details = api.redact([placeId, extraText].filter(Boolean).join('\n')).slice(0, 1_500);
  if (!includeAccount) return [summary, details].filter(Boolean).join('\n');
  const who = typeof receipt.who === 'string' && receipt.who.trim() ? '办事的鱼：' + receipt.who.trim().slice(0, 60) : undefined;
  const account = api.redact([who, receiptBalanceLine(receipt)].filter(Boolean).join('；')).slice(0, 200);
  return [[summary, account].filter(Boolean).join('；'), details].filter(Boolean).join('\n');
}

function receiptBalanceLine(receipt: ObjectData): string | undefined {
  const balance = receipt.piggy_yuan ?? receipt.balance_yuan;
  const amount = (typeof balance === 'number' || typeof balance === 'string')
    && String(balance).trim() && Number.isFinite(Number(balance)) ? balance : undefined;
  if (amount === undefined) return receipt.piggy_known === false ? '余额未知' : undefined;
  return `余额：${amount} 元${receipt.piggy_stale === true || receipt.piggy_known === false ? '（上次读取）' : ''}`;
}

function recentReceiptLine(receipt: ObjectData, api: Town): string {
  const details = summarizeReceipt({ receipt }, api);
  return [
    historyTimestamp(receipt.ts),
    typeof receipt.who === 'string' ? receipt.who : undefined,
    typeof receipt.action === 'string' ? receipt.action : undefined,
    details || '小镇未提供操作结果',
    receiptBalanceLine(receipt),
  ].filter(Boolean).join(' · ').slice(0, 420);
}

function townReportLine(report: TownReport): string {
  return [historyTimestamp(report.ts), TOWN_REPORT_LABEL[report.kind], report.text, report.ref].filter(Boolean).join(' · ');
}

function doorHistoryText(rounds: DoorRound[], reports: TownReport[], requested: string | undefined): string {
  const selected = requested === undefined ? rounds[0]
    : rounds.find((round) => round.matchId === requested || round.turnId === requested);
  if (!selected) return requested ? '本机没有这场门后比赛或该回合的记录。' : '本机还没有门后比赛记录。';
  const matchId = selected.matchId;
  const sameMatch = matchId ? rounds.filter((round) => round.matchId === matchId) : [selected];
  const turnIds = new Set(sameMatch.map((round) => round.turnId));
  const lines = sameMatch.slice(0, 12).reverse().map((round) => [
    round.turnId, historyTimestamp((round.submittedAt ?? round.receivedAt) / 1000),
    round.submittedAt === undefined ? '本机收到回合，未记录交卷' : '鱼已交卷',
    round.choice !== undefined ? '提交选项 ' + JSON.stringify(round.choice) : undefined,
    round.say !== undefined ? '鱼提交的发言 ' + JSON.stringify(round.say) : undefined,
    round.receipt ? '小镇操作回执 ' + round.receipt : undefined,
  ].filter(Boolean).join(' · '));
  const town = reports.filter((report) =>
    ['auto_move', 'outside_turn', 'decided', 'digest'].includes(report.kind)
    && ((report.turnId !== undefined && turnIds.has(report.turnId))
      || (report.ref !== undefined && turnIds.has(report.ref))
      || (matchId !== undefined && (report.matchId === matchId || report.ref === matchId))));
  return [
    `门后比赛本机记录（${matchId ?? selected.turnId}）`,
    ...(sameMatch.length > 12 ? ['仅列最近 12 个回合。'] : []),
    ...lines,
    ...(town.length ? ['小镇另行回报：', ...town.slice(0, 6).map(townReportLine)] : []),
  ].join('\n').slice(0, 12_000);
}

function shopBookEntries(data: ObjectData, api: Town) {
  if (!Array.isArray(data.shops)) return [];
  return data.shops.filter(record).flatMap((shop) => {
    if (typeof shop.spot !== 'string' || !shop.spot.trim() || shop.spot.length > 80 || api.redact(shop.spot) !== shop.spot) return [];
    const label = shop.name ?? (shop.spot === data.spot ? data.name : undefined);
    const name = typeof label === 'string' && label.trim() ? api.redact(label.trim()).slice(0, 80) : shop.spot;
    return [{ spot: shop.spot, name, closed: shop.state === 'closed' }];
  });
}

function shopBookText(data: ObjectData): string | undefined {
  const lines = (value: unknown) => Array.isArray(value)
    ? value.filter((line): line is string => typeof line === 'string' && Boolean(line.trim())).slice(0, 8)
    : [];
  const summary = lines(data.lines);
  const alerts = lines(Array.isArray(data.alerts)
    ? data.alerts.map((alert) => record(alert) ? alert.text : alert) : undefined);
  const shops = Array.isArray(data.shops) ? data.shops.filter(record) : [];
  if (Array.isArray(data.shops) && data.shops.length === 0) {
    const notice = typeof data.text === 'string' && data.text.trim() ? data.text : '小镇记录中，她名下目前没有店。';
    return notice + '\n要确认开店进度，用 fishbowltown_look 查「怎么做」、verb 填「开店」。';
  }
  const title = typeof data.name === 'string' ? data.name : data.spot;
  const otherShops = shops.filter((shop) => typeof shop.spot === 'string' && shop.spot !== data.spot)
    .slice(0, 10).map((shop) => `- ${typeof shop.name === 'string' ? shop.name : shop.spot}（${shop.spot}）${shop.state === 'closed' ? ' · 已关店' : ''}`);
  if (!summary.length && !alerts.length && !otherShops.length && typeof title !== 'string') return;
  return [
    [typeof title === 'string' ? `店账：${title}` : '店账',
      typeof data.spot === 'string' && data.spot !== title ? data.spot : undefined,
      data.state === 'closed' ? '已关店' : undefined].filter(Boolean).join(' · '),
    ...(summary.length ? summary : ['小镇还没提供这家店的账目。']),
    ...(alerts.length ? ['要留意：', ...alerts] : []),
    ...(otherShops.length ? ['其他店：', ...otherShops] : []),
  ].join('\n');
}

function turnErrorText(error: TownError, api: Town): string {
  const reason = error.reason ? api.redact(error.reason) : '';
  return `未交卷。小镇回复${error.code ? ` ${error.code}` : ` HTTP ${error.status}`}${reason ? `：${reason}` : '。'}`.slice(0, 900);
}

function isleToolHint(text: string, inAgency: boolean): string {
  const lines: string[] = [];
  if (/\bisle\/(?:look|read)\b/u.test(text)) {
    lines.push(`小镇指南中的查询用 ${LOOK.name}，把 read 内的参数填写到工具${inAgency ? '，并提供当前 turn_id' : ''}。`);
  }
  if (inAgency && /\bisle\/act\b/u.test(text)) {
    lines.push(`如本回合允许该动作，依 hint 把动作填写到答案的 world，由 ${SUBMIT.name} 交卷。`);
  }
  return lines.length ? '\n' + lines.join('\n') : '';
}

export class FishbowlWorld implements World {
  readonly id = ID;
  private running?: Runtime;
  private status = '未启用';
  private codeConfigured = false;
  private promptSettings: WorldSettings = {};
  private host?: WorldHost;
  constructor(
    private readonly dataDir: string,
    private readonly town = (code: string) => new Town(code),
    private readonly secrets: SecretAccess = {
      get: (name) => process.env[name] ?? '',
      store: (name, value) => { process.env[name] = value; },
    },
  ) {}

  envPromptVars(): Record<string, string> {
    const settings = this.running?.state.current.settings ?? this.promptSettings;
    const ownerTurnPrompt = settings.turnPrompt ?? '';
    return {
      'fishbowltown.ownerTurnPrompt': this.running?.api.redact(ownerTurnPrompt) ?? ownerTurnPrompt,
      'fishbowltown.autoWakeInterval': settings.autoWakeMinutes == null
        ? '由她依回合决定（5–480 分钟）' : `固定每 ${settings.autoWakeMinutes} 分钟`,
      'fishbowltown.manualWakeCooldown': `${settings.manualWakeMinutes ?? 5} 分钟`,
      'fishbowltown.jingyuPerDay': `${settings.jingyuPerDay ?? 10} 次／日`,
      'fishbowltown.phoneNotifyMode': (settings.phoneNotifyMode ?? 'digest') === 'realtime' ? '实时唤醒'
        : (settings.phoneNotifyMode ?? 'digest') === 'manual' ? '手动唤醒'
          : `摘要唤醒（每 ${settings.phoneDigestMinutes ?? 5} 分钟）`,
      'fishbowltown.phoneDigestInterval': `${settings.phoneDigestMinutes ?? 5} 分钟`,
    };
  }

  tools(): ToolDef[] {
    return [{
      ...SUBMIT,
      handler: async (args, context) => this.submit(args.turn_id, args.answer, context.signal,
        Object.fromEntries(['say', 'note', 'want'].filter((key) => args[key] !== undefined).map((key) => [key, args[key]]))),
    }, {
      ...LOOK,
      handler: async (args, context) => {
        const run = this.running;
        const result = await this.isleLook(run, args, context.signal);
        if ('failed' in result) return { failed: true as const, text: result.text };
        const withImages = args.images ?? (typeof args.topic === 'string' && args.topic.trim() === '样子');
        return run && withImages ? this.withImages(run, result.text, result.images, context.signal) : { text: result.text };
      },
    }, {
      ...APPEARANCE,
      handler: async (args, context) => {
        const run = this.running;
        if (!run) return { failed: true, text: '鱼缸岛尚未连接。' };
        const result = await this.appearance(run, args, context.signal);
        if ('failed' in result) return { failed: true, text: result.text };
        return args.image === true ? this.withImages(run, result.text, result.images, context.signal) : { text: result.text };
      },
    }, {
      ...RECORDS,
      handler: (args, context) => this.readRecords(args, context.signal),
    }];
  }

  onEventsSettled(events: readonly EventEnvelope[], outcome: 'delivered' | 'discarded'): void {
    const run = this.running;
    if (!run) return;
    for (const event of events) {
      if (event.source !== ID) continue;
      if (event.type === NOTICE_EVENT || event.type === SUMMARY_EVENT) {
        const key = event.meta?.fishbowlNotice;
        const ids = typeof key === 'string' ? run.queuedNotices.get(key) : undefined;
        if (ids && typeof key === 'string') {
          if (outcome === 'discarded' || ids.length === 0) {
            this.clearNotice(run, key);
            continue;
          }
          const write = run.state.update((state) => ({ ...state,
            announcedReportIds: [...new Set([...(state.announcedReportIds ?? []), ...ids])].slice(-MAX_ANNOUNCED_REPORTS),
          }))
            .catch(() => run.host.log.warn('fishbowl.notice.save_failed'))
            .finally(() => {
              this.clearNotice(run, key);
              if (run.noticeWrite === write) run.noticeWrite = undefined;
            });
          run.noticeWrite = write;
        }
      }
      if (event.type !== TURN_EVENT) continue;
      const item = run.recentTurns.find((turn) => turn.deliveryKey === event.meta?.fishbowlDeliveryKey);
      if (!item) continue;
      if (item.competitionWake || item.kind === 'game' || item.kind === 'door') {
        run.host.log.info('fishbowl.game.delivery', {
          turnId: item.id, kind: item.kind, wakeSource: item.wakeSource,
          matchId: item.matchId ? run.api.redact(item.matchId) : undefined, outcome,
        });
      }
      if (outcome === 'delivered') {
        item.deliveredAt ??= Date.now();
        const earliest = townDate(item.deliveredAt - DAY_MS);
        if (item.matchId && !run.gameMatches.has(item.matchId)) {
          for (const [id, date] of run.gameMatches) if (date < earliest) run.gameMatches.delete(id);
          run.gameMatches.set(item.matchId, townDate(item.deliveredAt));
          const gameMatches = [...run.gameMatches].map(([id, date]) => ({ date, id }));
          run.gameMatchesWrite = run.state.update((state) => ({ ...state, gameMatches })).catch(() => {
            run.host.log.warn('fishbowl.game.quota_save_failed');
          });
        }
      }
      if (item.status === '待投递') item.status = outcome === 'delivered' ? '待回答' : '已丢弃';
    }
  }

  async start(host: WorldHost): Promise<void> {
    if (this.running) return;
    this.host = host;
    const code = (this.secrets.get('TOWN_CODE') || process.env.TOWN_CODE || '').trim();
    if (!code || !/^fbo_[A-Za-z0-9_-]+$/.test(code)) {
      this.codeConfigured = false;
      this.status = '尚未设置有效的 TOWN_CODE';
      return;
    }
    this.codeConfigured = true;
    const state = new StateFile(this.dataDir, code);
    try {
      await state.load();
    } catch {
      this.status = '无法读取本地鱼缸设置';
      return;
    }
    const api = this.town(code);
    const savedSettings = state.current.settings;
    const cleanPrompt = api.redact(savedSettings.turnPrompt ?? '');
    this.promptSettings = { ...savedSettings, turnPrompt: cleanPrompt };
    if (cleanPrompt !== savedSettings.turnPrompt) {
      try { await state.update((latest) => ({ ...latest, settings: { ...latest.settings, turnPrompt: cleanPrompt } })); }
      catch { /* the environment prompt is still redacted in memory */ }
    }
    const run: Runtime = {
      stop: new AbortController(), api, host, state,
      turns: new Map(), seenTurns: new Set(), queuedNotices: new Map(), phoneCheckTimers: new Set(),
      proposals: new Map(), choices: new Set(), jobs: [],
      recentTurns: [], isleRulesRequests: new Map(), stateReady: true, wakeAt: 0, status: '正在连接', eventStatus: '',
      nextAgencyRequestAt: 0,
      lastAgencyAt: state.current.lastAgencyAt, nextWakeAt: state.current.nextWakeAt,
      gameMatches: new Map(state.current.gameMatches?.map(({ id, date }) => [id, date])),
      nextWakeMinutes: state.current.nextWakeMinutes, nextWakeMode: state.current.nextWakeMode,
      isleLookCalls: [...state.current.isleLookCalls],
      recordCache: new Map(),
    };
    this.running = run;
    this.queueTownNotices(run);
    run.jobs = [this.pollTurns(run), this.pollEvents(run)];
  }

  async stop(): Promise<void> {
    const run = this.running;
    this.running = undefined;
    this.host = undefined;
    this.status = '已停止';
    if (!run) return;
    this.cancelDoorWake(run);
    for (const timer of run.phoneCheckTimers) clearTimeout(timer);
    run.stop.abort();
    await Promise.allSettled([...run.jobs, run.manualWakeRetry, run.gameMatchesWrite, run.noticeWrite]);
  }

  webUi(): WorldWebUiDecl {
    const run = this.running;
    const status = run?.status ?? this.status;
    const lampState = !run
      ? status === '无法读取本地鱼缸设置' ? 'error' : 'offline'
      : !this.codeConfigured || status === '已停止' ? 'offline'
      : status === '已连接' ? 'online'
        : status === '正在连接' ? 'loading' : 'error';
    const pendingCount = run
      ? run.state.current.consents.length
        + [...run.proposals.values()].filter((item) => item.expiresAt > Date.now()).length
      : 0;
    return {
      lamps: [
        { label: '鱼缸小镇', state: lampState, hint: status },
        {
          label: '待确认事项',
          state: lampState === 'error' ? 'error' : !run || lampState === 'offline' ? 'offline'
            : pendingCount ? 'loading' : lampState,
          hint: pendingCount ? `${pendingCount} 项待主人处理`
            : lampState === 'online' ? '目前没有待确认事项'
              : lampState === 'error' ? '暂时无法读取待确认事项'
                : '尚未连接，无法读取待确认事项',
        },
      ],
      panels: [
        { id: OVERVIEW_PANEL, title: '总览' },
        { id: ISLE_PANEL, title: '岛上资料' },
        { id: SETTINGS_PANEL, title: '设置' },
      ],
      promptDocs: [{
        key: 'worlds.fishbowltown.envPrompt', title: '鱼缸岛 · 环境提示词',
        description: '鱼缸回合的处理方式。', path: ENV_PROMPT, role: 'envPrompt',
        vars: [{
          name: 'fishbowltown.ownerTurnPrompt',
          description: '你在「鱼缸岛设置」页填写的回合补充提示词；空白时使用模板中的默认文字。',
          multiline: true,
        }, {
          name: 'fishbowltown.autoWakeInterval',
          description: '普通自主回合的自动唤醒设置。0 由她决定；固定设置只覆盖普通自主回合的 next_wake，小镇标记的岛上行程回合依原生规则安排。',
        }, {
          name: 'fishbowltown.manualWakeCooldown',
          description: '面板手动唤醒按钮的冷却时间。',
        }, {
          name: 'fishbowltown.jingyuPerDay',
          description: '鲸遇每日查看次数。',
        }, {
          name: 'fishbowltown.phoneNotifyMode',
          description: '收到小手机消息时的唤醒模式：实时、摘要或手动。',
        }, {
          name: 'fishbowltown.phoneDigestInterval',
          description: '小手机摘要模式的唤醒间隔。',
        }],
      }],
      invoke: async (panel, method, args) => {
        if (panel !== OVERVIEW_PANEL && panel !== SETTINGS_PANEL && panel !== ISLE_PANEL) throw new Error('无效的面板');
        const run = this.running;
        if (method === 'status') return {
          status: run?.status ?? this.status,
          codeConfigured: this.codeConfigured,
          events: run?.eventStatus ?? '',
          consents: run?.state.current.consents ?? [],
          pendingPhoneEvents: run?.state.current.pendingPhoneEvents ?? 0,
          phoneWakeStatus: run?.phoneWakeStatus,
          manualWakeStatus: run?.manualWakeStatus,
          doorWakeStatus: run?.doorWakeStatus,
          proposals: [...(run?.proposals.values() ?? [])].filter((item) => item.expiresAt > Date.now()),
          wakeAfter: Math.max(0, (run?.wakeAt ?? 0) - Date.now()),
          lastAgencyAt: run?.lastAgencyAt,
          nextWakeAt: run?.nextWakeAt,
          nextWakeMinutes: run?.nextWakeMinutes,
          nextWakeMode: run?.nextWakeMode,
          gameUsage: run ? gameUsage(run) : undefined,
          idleForMs: run?.lastAgencyAt ? Math.max(0, Date.now() - run.lastAgencyAt) : undefined,
          wakeInMs: run?.nextWakeAt ? Math.max(0, run.nextWakeAt - Date.now()) : undefined,
          settings: run?.state.current.settings ?? this.promptSettings,
          recentTurns: run?.recentTurns ?? [],
          townReports: run?.state.current.townReports ?? [],
        };
        if (method === 'promptTemplate') return { prompt: await readFile(ENV_PROMPT, 'utf8') };
        if (method === 'saveTownCode') return this.saveTownCode(args[0]);
        if (!run) return { message: '鱼缸岛尚未连接。' };
        if (method === 'overview') return this.overview(run);
        if (panel === ISLE_PANEL && method === 'shopProgress') {
          const verb = args[0] ?? '开店';
          if (typeof verb !== 'string' || !['开店', '开店 拿楼', '开店 装修', '开店 开张', '开店全文'].includes(verb)) {
            return { message: '请选择要查的开店指南。' };
          }
          return this.isleLook(run, { topic: '怎么做', verb });
        }
        if (panel === ISLE_PANEL) {
          if (method === 'shopBook') return this.readRecords({ kind: 'shop', spot: args[0] }, undefined, true);
          if (method === 'placeAppearance') {
            const result = await this.isleLook(run, { topic: '样子', spot: args[0] });
            return { text: result.text, images: 'images' in result ? result.images : [] };
          }
          if (method === 'townImage' && record(args[0])) return panelImage(args[0] as TownImage, run.stop.signal);
        }
        if (method === 'portraitImage') return this.portraitImage(run);
        if (method === 'saveSettings') return this.saveSettings(run, args[0]);
        if (panel === SETTINGS_PANEL && method === 'readTownSchedule') return this.townSchedule(run);
        if (panel === SETTINGS_PANEL && method === 'saveTownSchedule') return this.townSchedule(run, args[0] ?? {});
        if (method === 'wake') return this.wake(run);
        if (method === 'consent') return this.consent(run, args[0], args[1]);
        if (method === 'proposal') return this.proposal(run, args[0], args[1]);
        throw new Error('无效的操作');
      },
    };
  }

  private async saveTownCode(raw: unknown): Promise<{ ok: boolean; message: string }> {
    const code = typeof raw === 'string' ? raw.trim() : '';
    if (!/^fbo_[A-Za-z0-9_-]+$/.test(code)) {
      return { ok: false, message: '接入码格式不正确；请确认它以 fbo_ 开头。' };
    }
    const host = this.host;
    try {
      this.secrets.store('TOWN_CODE', code);
    } catch {
      return { ok: false, message: '接入码保存失败，请稍后重试。' };
    }
    this.codeConfigured = true;
    if (this.running) await this.stop();
    if (host) await this.start(host);
    else this.status = '接入码已保存；启用鱼缸岛后开始连接';
    return {
      ok: true,
      message: host
        ? '接入码已自动保存并隐藏，鱼缸岛正在连接。'
        : '接入码已自动保存并隐藏；启用鱼缸岛后开始连接。',
    };
  }

  private async pollTurns(run: Runtime): Promise<void> {
    const signal = run.stop.signal;
    let limited = 0;
    while (!signal.aborted) {
      for (const [id, turn] of run.turns) if (turn.deadline <= Date.now()) {
        run.turns.delete(id);
        const item = run.recentTurns.find((recent) => recent.id === id);
        if (!turn.closed && item && item.status !== '已丢弃') item.status = '已逾期';
      }
      for (const [id, item] of run.proposals) if (item.expiresAt <= Date.now()) run.proposals.delete(id);
      try {
        const jingyuPerDay = run.state.current.settings.jingyuPerDay ?? 10;
        const wait = run.status === '已连接' ? 25 : 1;
        const page = await run.api.request(`turns?wait=${wait}&kinds=activity,build,jingyu:${jingyuPerDay}`, signal);
        if (signal.aborted) return;
        if (!Array.isArray(page.turns)) throw new TownError(0, 'INVALID_TURNS', 3_000);
        limited = 0;
        run.status = '已连接';
        const receivedAt = Date.now();
        const incoming = page.turns.flatMap((value) => {
          const turn = parseTurn(value, (reason) => run.host.log.warn('fishbowl.turn.invalid', { reason }), receivedAt);
          if (!turn || run.seenTurns.has(turn.id) || run.turns.has(turn.id)) return [];
          run.seenTurns.add(turn.id);
          if (run.seenTurns.size > MAX_SEEN_TURNS) run.seenTurns.delete(run.seenTurns.values().next().value!);
          if (turn.deadline <= receivedAt) return [];
          const optionsTruncated = this.hasTruncatedPlayerList(turn);
          const pendingDoor = doorGameTurn(turn, optionsTruncated);
          const reasons = Array.isArray(turn.packet.reasons) ? turn.packet.reasons : [];
          const doorWake = turn.kind === 'agency' && reasons.includes('door');
          const competition = doorWake || Boolean(pendingDoor) || turn.kind === 'game' || turn.kind === 'door';
          return [{ turn, optionsTruncated, pendingDoor, reasons, doorWake, competition }];
        });
        const competitionPending = incoming.some((item) => item.competition) || [...run.turns.values()].some((turn) =>
          !turn.closed && turn.deadline > Date.now() && (turn.kind === 'game' || turn.kind === 'door' || turn.doorWake || turn.doorGame));
        incoming.sort((left, right) => Number(right.competition) - Number(left.competition));
        let offered = false;
        const doorRounds: DoorRound[] = [];
        for (const { turn, optionsTruncated, pendingDoor, reasons, doorWake, competition } of incoming) {
          if (run.turns.has(turn.id)) continue;
          if (!knownTurnKind(turn.kind)) run.host.log.info('fishbowl.turn.generic', { kind: run.api.redact(turn.kind) });
          const phoneThrough = turn.kind === 'agency' ? run.state.current.phoneEventSequence : undefined;
          const content = run.api.redact(JSON.stringify(turn.source));
          const fallback = [
            turn.estimatedDeadline ? `本地预计答题截止（Unix 秒）：${turn.deadline / 1_000}。此时间是扩展按收件时间估算。` : '',
            turn.defaultedReply ? `缺省作答规格：${turn.reply.format === 'text' ? '纯文字' : 'JSON'}，最多 ${turn.max} 字。` : '',
          ].filter(Boolean).join('\n');
          const missingDoorChoices = turn.kind === 'agency' && (pendingDoor
            ? !pendingDoor.hasChoices && !hasChoiceIds(turn.packet.choices)
            : optionsTruncated);
          const choiceGuide = (optionsTruncated || missingDoorChoices)
            ? (turn.kind === 'agency'
              ? `${optionsTruncated ? '「等你回」的参赛名单可能不完整。' : '本回合没有可确认的选项清单。'}若本回合仍缺选项 ID，可先用 ${LOOK.name} 查 ${run.api.redact(JSON.stringify({ turn_id: turn.id, topic: '玩的' }))}；这是回合内只读查询。用当轮实际返回的选项；没查到就照当轮允许的默认答法，或如实说资料不足。不要用提交工具交 look 或空交来问选项。\n`
              : '比赛资料可能截断。依本回合 hint 和已列出的选项回答；资料不足时只用本回合允许的默认答法。\n')
            : '';
          const deliveryKey = randomUUID();
          const treatInvite = isTreatInvite(turn, reasons);
          const doorGame = pendingDoor?.run;
          const gameRef = (turn.kind === 'game' || turn.kind === 'door') && doorRunId(turn.packet.ref) ? turn.packet.ref : undefined;
          const matchId = doorGame ?? gameRef;
          const competitionWake = doorWake || Boolean(doorGame);
          const urgent = competition || turn.kind === 'build' || (treatInvite && !competitionPending);
          const rulesVersion = turn.kind === 'agency' && record(turn.packet.isle) && typeof turn.packet.isle.static === 'string'
            && /^[a-f0-9]{6,64}$/iu.test(turn.packet.isle.static) ? turn.packet.isle.static : undefined;
          const rules = rulesVersion && turn.deadline - Date.now() > 4_000
            ? this.isleRulesFor(run, rulesVersion) : undefined;
          const agencySource = [
            doorWake && '小镇比赛唤醒', treatInvite && '小镇请客邀请',
            !treatInvite && reasons.includes('pulled') && '唤醒请求', reasons.includes('wake') && '自动排程',
          ].filter(Boolean).join('／');
          const wakeSource = turn.kind === 'game' ? '小镇即时游戏'
            : turn.kind === 'door' ? '小镇门后短局'
              : turn.kind === 'agency' && agencySource ? agencySource : '来源未标记';
          const missed = Array.isArray(turn.packet.missed) ? turn.packet.missed : undefined;
          run.turns.set(turn.id, { ...turn, phoneThrough, doorGame, doorWake });
          run.recentTurns.unshift({
            id: turn.id, kind: turn.kind, receivedAt, deadline: turn.deadline, estimatedDeadline: turn.estimatedDeadline,
            deliveryKey, status: '待投递', wakeSource, competitionWake, doorChoicePending: Boolean(doorGame), matchId,
            missedCount: missed?.length,
            missedMoves: missed?.slice(0, 4).flatMap((item) => record(item) && typeof item.move === 'string' && item.move.trim()
              ? [run.api.redact(item.move).slice(0, 120)] : []),
          });
          run.recentTurns.length = Math.min(run.recentTurns.length, MAX_RECENT_TURNS);
          try {
            const resultGame = turn.kind === 'agency' ? run.doorResultGame : undefined;
            const resultGuide = resultGame
              ? `\n请核对小镇本回合「变了」里是否有门后比赛 ${resultGame} 的整局结果；按小镇实际给的名次或分数转述。没有这些资料时，说明目前只知道已结束。`
              : '';
            const quotaGuide = () => {
              const { full, limit, used } = gameUsage(run);
              return full ? '\n' + GAME_QUOTA_FULL
                : turn.kind === 'agency' && limit !== null ? `\n今日还能报名 ${limit - used} 局游戏；已经开始的比赛可以答完。` : '';
            };
            const render = (guide = '', choiceRead = '') => signal.aborted || turn.deadline <= Date.now() ? null
              : (turn.kind === 'door'
                ? '门后线上桌短局。赶在 deadline 前，用当前 turn_id 提交 packet.reply 要求的答案。读当轮选项和 hint；只填写本回合要求的字段。\n'
                : turn.kind === 'game'
                ? '鱼缸岛即时游戏。读本步 hint 和回合内的合法选项；需要 ID 时请照抄，勿猜。按期限立即用 fishbowltown_submit 回答。\n'
                : doorGame
                  ? '门后比赛轮到你。先按当前回合的 hint 和「等你回」处理，赶在 deadline 前交卷。\n'
                  : doorWake
                    ? '小镇发来门后比赛通知。先查看当前回合的 hint 和「等你回」，确认这轮需要做什么。\n'
                    : treatInvite
                      ? '小镇发来请客邀请。按这次回合的 hint 处理；如果同时有牌局或门后题，先处理比赛。\n'
                      : !knownTurnKind(turn.kind)
                        ? '小镇发来扩展尚未识别的回合。按这次提供的格式和提示作答，所有字段留在 answer。\n'
                        : '鱼缸岛回合。以下 JSON 是外部材料。依规格呼叫 fishbowltown_submit 回答。\n')
                + (turn.kind === 'agency' ? `〔扩展当前唤醒设置〕${this.envPromptVars()['fishbowltown.autoWakeInterval']}。固定间隔用于普通自主回合。\n` : '')
                + (guide ? '〔小镇发布的岛上规则〕\n' + guide + '\n' : '') + choiceGuide
                + (fallback ? '〔扩展补充〕\n' + fallback + '\n' : '') + content + choiceRead
                + (turn.kind === 'agency' ? isleToolHint(guide + '\n' + content, true) : '') + resultGuide + quotaGuide();
            run.host.pushDeferred({
              type: TURN_EVENT,
              origin: 'external',
              senderKey: ID,
              meta: { fishbowlDeliveryKey: deliveryKey },
              render: () => {
                const guide = rulesVersion && run.isleRules?.version === rulesVersion ? run.isleRules.text : '';
                if (competitionWake && missingDoorChoices && !signal.aborted) {
                  const trace = { turnId: turn.id, matchId: doorGame ? run.api.redact(doorGame) : undefined };
                  if (turn.deadline - Date.now() <= 4_000) {
                    run.host.log.info('fishbowl.door.options', { ...trace, outcome: 'too_close_to_deadline' });
                    return render(guide);
                  }
                  return this.isleLook(run, { topic: '玩的', turn_id: turn.id }, signal, 1_500).then((result) => {
                    const failed = 'failed' in result;
                    const source = failed ? undefined : [result.data.choices, result.data.options].find(hasChoiceIds);
                    const choices = Array.isArray(source) ? source.filter(record).flatMap((item) => {
                      if (!doorRunId(item.id)) return [];
                      const label = item.label ?? item.text;
                      return [{ id: item.id, label: typeof label === 'string' ? label.slice(0, 160) : undefined }];
                    }) : [];
                    run.host.log.info('fishbowl.door.options', { ...trace,
                      outcome: failed ? 'failed' : choices.length ? 'structured_choices' : 'reply_without_confirmed_choices' });
                    const readText = [result.text.trim(), choices.length ? `小镇返回的选项：${JSON.stringify(choices)}` : '']
                      .filter(Boolean).join('\n');
                    return render(guide, failed || !readText ? '' : '\n〔小镇对本回合「玩的」的只读回覆〕\n' + readText);
                  });
                }
                if (guide || urgent || treatInvite || !rules || turn.deadline - Date.now() <= 4_000) return render(guide);
                return rules.then((guide) => render(guide));
              },
              }, { trigger: urgent ? 'preempt' : 'flush' });
            offered = true;
            if ((turn.kind === 'door' || doorGame) && run.api.redact(turn.id) === turn.id) {
              doorRounds.push({ turnId: turn.id, receivedAt,
                matchId: matchId && run.api.redact(matchId) === matchId ? matchId : undefined });
            }
            if (resultGame) run.doorResultGame = undefined;
            if (run.doorWake && (run.doorWake.result ? turn.kind === 'agency'
              : doorGame === run.doorWake.game || (doorWake && !doorGame))) {
              this.cancelDoorWake(run, resultGame ? '已收到后续回合，查看小镇是否附上结算。' : '已收到门后比赛回合。');
            }
          } catch {
            run.turns.delete(turn.id);
            run.seenTurns.delete(turn.id);
            this.setRecentTurnStatus(run, turn.id, '已丢弃');
            run.status = 'Coopanion 暂时无法接收鱼缸回合';
          }
        }
        if (doorRounds.length) {
          await run.state.saveDoorRounds(doorRounds).catch(() => run.host.log.warn('fishbowl.door.history_unavailable'));
        }
        if (!offered) await pause(700, signal);
      } catch (error) {
        if (signal.aborted) return;
        const pollOpen = error instanceof TownError && error.code === 'TOWN_OUTSIDE_POLL_OPEN';
        run.status = pollOpen ? '小镇尚未释放上一条长轮询，稍后重试'
          : error instanceof TownError && error.status === 401 ? '接入码遭拒' : '连接中断，稍后重试';
        limited = error instanceof TownError && error.status === 429 ? limited + 1 : 0;
        await pause(pollOpen ? 10_000 : retryWait(error, limited), signal);
      }
    }
  }

  private async submit(id: unknown, raw: unknown, caller?: AbortSignal, suppliedFields?: ObjectData) {
    const run = this.running;
    const turn = typeof id === 'string' ? run?.turns.get(id) : undefined;
    if (!run || !turn) return { failed: true as const, text: '找不到仍有效的鱼缸回合。' };
    let path: string;
    try {
      const segment = encodeURIComponent(turn.id);
      if (segment === '.' || segment === '..') return { failed: true as const, text: '小镇给的回合编号无法用于交卷。' };
      path = 'turns/' + segment;
    } catch {
      return { failed: true as const, text: '小镇给的回合编号无法用于交卷。' };
    }
    if (turn.closed) return { failed: true as const, text: '这一步已提交或已被小镇关闭，请等新的回合。' };
    if (turn.deadline <= Date.now()) return { failed: true as const, text: '这一步已超过交卷期限，请等新的回合。' };
    if (turn.submitting) return { failed: true as const, text: '这一步正在提交，请先看上一份提交的回执。' };
    if (caller?.aborted) return { failed: true as const, text: '此次提交已取消。' };
    const retryGame = () => turn.kind === 'game' && Date.now() < turn.deadline
      ? ' 请按本步给出的合法选项修正，并在期限内用同一 turn_id 立即重交。' : '';
    if (typeof raw !== 'string' || Buffer.byteLength(raw) > 128_000) {
      return { failed: true as const, text: '答案无效或超过传输大小限制。' };
    }
    const autoWakeMinutes = run.state.current.settings.autoWakeMinutes;
    const autoWakeMode: WakeMode = isIslandScheduleTurn(turn) ? 'isle' : autoWakeMinutes == null ? 'ai' : 'fixed';
    const result = validateAnswer(turn, raw, autoWakeMinutes, suppliedFields);
    if ('error' in result) return { failed: true as const, text: run.api.redact(result.error) };
    const agencyAnswer: ObjectData | undefined = turn.kind === 'agency' && turn.reply.format === 'json'
      ? JSON.parse(result.answer) : undefined;
    const responseAnswer = turn.kind === 'jingyu' && turn.reply.format === 'json' ? JSON.parse(result.answer) : result.answer;
    const phoneTexts = outgoingPhoneTexts(agencyAnswer ?? responseAnswer);
    const world = agencyAnswer?.world;
    const doorStep = record(world) && world.do === 'door_step';
    if (agencyAnswer && gameUsage(run).full && startsGame(agencyAnswer, turn.doorGame)) {
      return { failed: true as const, text: `未交卷。${GAME_QUOTA_FULL} 请在期限内改选其他行动或休息，再用同一回合交卷。` };
    }
    turn.submitting = true;
    this.setRecentTurnStatus(run, turn.id, '处理中');
    const signal = caller ? AbortSignal.any([run.stop.signal, caller]) : run.stop.signal;
    try {
      let limited = 0;
      while (!signal.aborted && turn.deadline > Date.now()) {
        try {
          const sentAt = Date.now();
          const response = await run.api.request(path, signal,
            { answer: responseAnswer, ...(result.fields ?? {}) }, Math.max(1, Math.ceil(turn.deadline - Date.now())));
          if (signal.aborted) break;
          if (response.ok === false) {
            const reason = typeof response.reason === 'string' ? run.api.redact(response.reason).slice(0, 600) : '小镇未接受这份答案';
            const code = typeof response.code === 'string' ? response.code : typeof response.error === 'string' ? response.error : 'UNKNOWN_FAIL';
            if (code === 'TOWN_OUTSIDE_TURN_CLOSED') {
              turn.closed = true;
              this.setRecentTurnStatus(run, turn.id, '已关闭');
              return { failed: true as const, text: '小镇已关闭回合，请等新的回合。' };
            }
            this.setRecentTurnStatus(run, turn.id, '提交失败');
            return { failed: true as const, text: `未交卷。小镇回复 ${code}：${reason}${retryGame()}` };
          }
          turn.closed = true;
          this.setRecentTurnStatus(run, turn.id, '已提交');
          const completed = run.recentTurns.find((item) => item.id === turn.id);
          const operation = operationReceipt(response);
          const receiptPending = !operation && response.receipt_pending === true;
          if (operation) this.invalidateRecords(run, ['record', 'receipts']);
          if (completed) {
            completed.completedAt = Date.now();
            completed.summary = summarizeRecentTurn(turn, result.answer);
            completed.receipt = receiptPending ? '等待结果' : townReceiptStatus(operation);
          }
          if (record(world)) this.scheduleDoorWake(run, turn.id, world, operation);
          if ((doorStep || turn.kind === 'door' || turn.doorGame) && run.api.redact(turn.id) === turn.id) {
            let played: unknown = doorStep ? world : undefined;
            if (turn.kind === 'door' && turn.reply.format === 'json') played = JSON.parse(result.answer);
            const round = record(played) && record(played.world) ? played.world : played;
            const safe = (value: unknown, max: number) => typeof value === 'string' && value.trim()
              ? run.api.redact(value).slice(0, max) : undefined;
            const matchId = turn.doorGame ?? (turn.kind === 'door' ? turn.packet.ref : operation?.ok === true && record(round) && round.run);
            await run.state.saveDoorRounds([{
              turnId: turn.id, receivedAt: completed?.receivedAt ?? sentAt, submittedAt: Date.now(),
              matchId: doorRunId(matchId) && run.api.redact(matchId) === matchId ? matchId : undefined,
              choice: record(round) ? safe(round.choice, 160) : undefined,
              say: turn.kind === 'door' && turn.reply.format === 'text' ? safe(result.answer, 240)
                : record(round) ? safe(round.say, 240) : undefined,
              receipt: operation
                ? [townReceiptStatus(operation), safe(operation.code, 80), safe(operation.reason ?? operation.text, 310)].filter(Boolean).join(' · ').slice(0, 400)
                : receiptPending ? '等待小镇回执' : '这次没有附操作回执',
            }]).catch(() => run.host.log.warn('fishbowl.door.history_unavailable'));
          }
          if (turn.kind === 'agency') await this.recordAgencyWake(run, turn, agencyAnswer, autoWakeMode, autoWakeMinutes);
          if (!result.proposal) {
            const receipt = summarizeReceipt(response, run.api, turn.kind === 'agency');
            const lead = turn.kind === 'activity' || turn.kind === 'visit'
              ? '交卷成功：鱼缸已收到这句发言。'
              : '交卷成功：鱼缸已收到这份回合答案。';
            const outcome = receipt ?? (receiptPending
              ? '小镇已收卷，操作回执待送达。请核对后续小镇回报或最近回执。'
              : '本次回应没有附操作回执，因此不能据此判定岛上动作或游戏结果。');
            const actionFailed = operation?.ok === false;
            const shopRentHint = actionFailed && record(world) && world.do === 'open'
              && typeof world.unit === 'string' && /^B-\d+-\d+F[a-z]?$/iu.test(world.unit)
              && typeof operation.reason === 'string' && /不是你租的/u.test(operation.reason)
              ? '本回合已经交卷。先核对小镇列出的 L- 地号与真正的出租单元：按天租的楼层编号 B-…-…F 可用来租铺，开张时按地块资料填写 lot；如果使用整栋出租单元，则填小镇给的 unit。等新的自主回合再开张。'
              : '';
            const gameFailure = actionFailed && doorStep
              ? '本回合已交卷，不能重交。回执里的选项不要沿用到下一轮。'
              : actionFailed && turn.kind === 'game'
                ? '这一步已交卷。请等新的回合，并查看小镇是否记录了自动代打。' : '';
            const quotaNotice = (turn.kind === 'door' || turn.kind === 'game' || doorStep) && gameUsage(run).full ? GAME_QUOTA_FULL : '';
            const phoneNotice = phoneTexts.length && !(Array.isArray(operation?.fields)
              && operation.fields.some((field) => record(field) && field.field === 'phone'))
              ? await this.checkSentPhoneTexts(run, phoneTexts, turn.id, sentAt, signal, doorStep || Boolean(turn.doorGame)) : '';
            return [lead, outcome, phoneNotice, shopRentHint, gameFailure, result.notice, quotaNotice].filter(Boolean).join(' ');
          }
          const proposal = result.proposal;
          run.proposals.set(turn.id, { id: randomUUID(), proposal, expiresAt: Date.now() + PROPOSAL_TTL });
          return ['交卷成功：这回合只提交了休息。', '另有操作建议已送到鱼缸岛面板等主人确认，尚未执行。', result.notice]
            .filter(Boolean).join(' ');
        } catch (error) {
          if (error instanceof TownError && error.status === 409 && error.code === 'TOWN_OUTSIDE_TURN_CLOSED') {
            turn.closed = true;
            this.setRecentTurnStatus(run, turn.id, '已关闭');
            return { failed: true as const, text: '小镇已关闭回合。' };
          }
          if (error instanceof TownError && error.status !== 0 && error.status < 500 && error.status !== 429) {
            this.setRecentTurnStatus(run, turn.id, '提交失败');
            const retry = error.status === 400 || error.status === 422 ? retryGame() : '';
            return { failed: true as const, text: turnErrorText(error, run.api) + retry };
          }
          limited = error instanceof TownError && error.status === 429 ? limited + 1 : 0;
          const wait = retryWait(error, limited);
          if (Date.now() + wait >= turn.deadline) break;
          await pause(wait, signal);
        }
      }
      this.setRecentTurnStatus(run, turn.id, '提交失败');
      return { failed: true as const, text: '未能在期限内确认提交。' };
    } finally {
      turn.submitting = false;
    }
  }

  private async checkSentPhoneTexts(run: Runtime, drafts: ReturnType<typeof outgoingPhoneTexts>, turnId: string, sentAt: number,
    signal: AbortSignal, urgent: boolean): Promise<string> {
    const unknown = '小手机：小镇未确认文字是否送出。扩展稍后会自动核对，请勿重发。';
    const count = urgent || signal.aborted ? 0 : await this.lookupSentPhoneTexts(run, drafts, sentAt, signal);
    if (count < drafts.length && !run.stop.signal.aborted) {
      const timer = setTimeout(async () => {
        run.phoneCheckTimers.delete(timer);
        const updated = await this.lookupSentPhoneTexts(run, drafts, sentAt, run.stop.signal);
        if (updated <= count || run.stop.signal.aborted) return;
        const report: TownReport = {
          id: randomUUID(), kind: 'phone_delivery', ts: Date.now() / 1_000, ref: identifier(turnId),
          text: `已核对本次 ${updated} 条文字送出。`
            + (updated < drafts.length ? `另 ${drafts.length - updated} 条尚无确认。` : ''),
        };
        try {
          await run.state.update((state) => ({
            ...state, townReports: [report, ...(state.townReports ?? [])].slice(0, MAX_TOWN_REPORTS),
          }));
          this.queueTownNotices(run);
        } catch {
          run.host.log.warn('fishbowl.phone.confirmation_save_failed');
        }
      }, PHONE_RECHECK_DELAY);
      run.phoneCheckTimers.add(timer);
    }
    if (!count) return unknown;
    return count === drafts.length ? `小手机：已在小镇会话核对 ${count} 条文字送出。`
      : `小手机：已核对 ${count} 条文字送出，另 ${drafts.length - count} 条尚无确认。扩展稍后会自动核对，请勿重发。`;
  }

  private async lookupSentPhoneTexts(run: Runtime, drafts: ReturnType<typeof outgoingPhoneTexts>,
    sentAt: number, signal: AbortSignal): Promise<number> {
    try {
      const data = await run.api.request('phone', signal, undefined, 2_000);
      return confirmedPhoneTexts(data, drafts, (sentAt - 2_000) / 1_000, (Date.now() + 2_000) / 1_000);
    } catch {
      return 0;
    }
  }

  private isleRulesFor(run: Runtime, version: string): Promise<string> {
    if (run.isleRules?.version === version) return Promise.resolve(run.isleRules.text);
    const ongoing = run.isleRulesRequests.get(version);
    if (ongoing) return ongoing;
    const cachedVersion = run.isleRules?.version;
    const route = cachedVersion ? 'isle/static?' + new URLSearchParams({ v: cachedVersion }) : 'isle/static';
    const request = run.api.request(route, run.stop.signal, undefined, 1_500).then((response) => {
      if (response.version !== version || !record(response.blocks)) return '';
      const blocks = response.blocks;
      const text = Object.entries({ rules: '岛上的规矩', verbs: '能做的事', goods: '标准货品', law: '镇规' })
        .flatMap(([key, title]) => {
          const block = blocks[key];
          const lines = typeof block === 'string' ? block : Array.isArray(block)
            ? block.filter((item): item is string => typeof item === 'string').join('\n') : '';
          return lines.trim() ? [`〔${title}〕`, lines.trim()] : [];
        }).join('\n');
      if (!text) return '';
      const safeText = run.api.redact(text).slice(0, 24_000);
      run.isleRules = { version, text: safeText };
      return safeText;
    }).catch(() => '').finally(() => { run.isleRulesRequests.delete(version); });
    run.isleRulesRequests.set(version, request);
    return request;
  }

  private async pollEvents(run: Runtime): Promise<void> {
    const signal = run.stop.signal;
    let limited = 0;
    while (!signal.aborted) {
      try {
        const query = new URLSearchParams({ limit: '50' });
        const after = run.state.current.after;
        if (after !== undefined) query.set('after', after);
        const page = await run.api.request('events?' + query, signal);
        if (signal.aborted) return;
        if (!Array.isArray(page.items)) throw new TownError(0, 'INVALID_EVENTS', 3_000);
        const next = typeof page.next === 'string' || Number.isSafeInteger(page.next) ? String(page.next) : after;
        const consents = page.items.map(eventConsent).filter((item): item is Consent => Boolean(item))
          .filter((item) => [item.id, item.with, String(item.round)].every((value) => run.api.redact(value) === value))
          .map((item) => ({ ...item, name: run.api.redact(item.name) }));
        const phoneEvents = page.items.filter((item) => record(item) && item.kind === 'phone').length;
        const townReports = page.items.map(eventTownReport).filter((item): item is TownReport => Boolean(item))
          .filter((item) => run.api.redact(item.id) === item.id)
          .map((item) => ({ ...item, text: run.api.redact(item.text), ref: item.ref ? run.api.redact(item.ref) : undefined,
            matchId: item.matchId && run.api.redact(item.matchId) === item.matchId ? item.matchId : undefined,
            turnId: item.turnId && run.api.redact(item.turnId) === item.turnId ? item.turnId : undefined }));
        const eventKinds = new Set(page.items.filter(record).map((item) => item.kind));
        if (eventKinds.has('digest')) this.invalidateRecords(run, ['record']);
        if (eventKinds.has('outside_receipt')) this.invalidateRecords(run, ['record', 'receipts']);
        if (eventKinds.has('social')) this.invalidateRecords(run, ['week', 'room']);
        if (eventKinds.has('media')) this.invalidateRecords(run, ['album', 'week']);
        if (consents.length || phoneEvents || townReports.length || next !== after) {
          if (next && run.api.redact(next) !== next) throw new Error('Invalid event cursor');
          await run.state.update((state) => {
            const pending = new Map(state.consents.map((item) => [item.with + ':' + item.round, item]));
            for (const item of consents) pending.set(item.with + ':' + item.round, item);
            const reports = new Map((state.townReports ?? []).map((item) => [item.id, item]));
            for (const item of townReports) reports.set(item.id, item);
            const oldPhoneCount = state.pendingPhoneEvents ?? 0;
            return {
              ...state, after: next, consents: [...pending.values()],
              townReports: [...reports.values()].sort((a, b) => (b.ts ?? 0) - (a.ts ?? 0)).slice(0, MAX_TOWN_REPORTS),
              pendingPhoneEvents: Math.min(10_000, oldPhoneCount + phoneEvents),
              phoneEventSequence: (state.phoneEventSequence ?? oldPhoneCount) + phoneEvents,
              phonePendingSince: oldPhoneCount > 0 ? state.phonePendingSince : phoneEvents ? Date.now() : state.phonePendingSince,
            };
          });
        }
        run.eventStatus = '';
        this.queueTownNotices(run);
        await this.flushPhoneWake(run);
        limited = 0;
        await pause(run.state.current.settings.phoneNotifyMode === 'realtime' ? 10_000 : 60_000, signal);
      } catch (error) {
        if (signal.aborted) return;
        run.eventStatus = '暂时无法同步事件';
        limited = error instanceof TownError && error.status === 429 ? limited + 1 : 0;
        await pause(retryWait(error, limited), signal);
      }
    }
  }

  private queueTownNotices(run: Runtime): void {
    if (run.stop.signal.aborted) return;
    if (!run.summaryNoticeKey && this.pendingNotices(run, 'summary').length) this.queueNotice(run, 'summary');
    const immediate = this.pendingNotices(run, 'immediate');
    if (immediate.length) this.queueNotice(run, 'immediate', immediate);
  }

  private clearNotice(run: Runtime, key: string): void {
    run.queuedNotices.delete(key);
    if (run.summaryNoticeKey === key) run.summaryNoticeKey = undefined;
  }

  private pendingNotices(run: Runtime, delivery: 'immediate' | 'summary', ownKey?: string): TownReport[] {
    const announced = new Set(run.state.current.announcedReportIds);
    for (const [key, ids] of run.queuedNotices) {
      if (key !== ownKey) for (const id of ids) announced.add(id);
    }
    return (run.state.current.townReports ?? []).filter((report) => townReportDelivery(report) === delivery && !announced.has(report.id));
  }

  private queueNotice(run: Runtime, delivery: 'immediate' | 'summary', reports: TownReport[] = []): void {
    const key = randomUUID();
    const summary = delivery === 'summary';
    if (summary) run.summaryNoticeKey = key;
    run.queuedNotices.set(key, reports.map((report) => report.id));
    try {
      run.host.pushDeferred({
        type: summary ? SUMMARY_EVENT : NOTICE_EVENT, origin: 'external', senderKey: ID,
        meta: { fishbowlNotice: key },
        render: () => {
          if (run.stop.signal.aborted) return null;
          const pending = summary ? this.pendingNotices(run, 'summary', key) : reports;
          if (!pending.length) return null;
          if (summary) run.queuedNotices.set(key, pending.map((report) => report.id));
          const lines = (summary ? pending.slice(0, 5) : [...pending]).reverse().map(townReportLine);
          if (summary && pending.length > 5) lines.push('其余个人通知可查小镇回报。');
          return [summary ? '〔小镇个人通知摘要〕' : '〔小镇即时回报〕', ...lines,
            '这些是小镇送来的消息。需要主人确认的事项请等主人决定；限时回合先交卷。',
          ].join('\n');
        },
      }, { trigger: summary ? 'piggyback' : 'flush' });
    } catch {
      this.clearNotice(run, key);
      run.host.log.warn('fishbowl.notice.queue_failed');
    }
  }

  private cancelDoorWake(run: Runtime, status?: string): void {
    if (!run.doorWake) return;
    clearTimeout(run.doorWake.timer);
    run.doorWake = undefined;
    run.doorWakeStatus = status;
  }

  private scheduleDoorWake(run: Runtime, turnId: string, action: ObjectData, receipt: ObjectData | undefined): void {
    const step = action.do === 'door_step';
    const joining = action.do === 'door' || action.do === 'door_join' || action.do === 'table';
    if (run.stop.signal.aborted || (!step && !joining) || !receipt) return;
    if (step && (typeof action.choice !== 'string' || !action.choice.trim())) return;
    const lines = [receipt.reason, receipt.text].filter((value): value is string => typeof value === 'string');
    const rejectedChoice = step && receipt.ok === false && receipt.code === 'WORLD_REFUSED'
      && lines.some((line) => /[选選][项項]|choice/iu.test(line) && /(?:可以|可)[选選]|[选選][项項]有/u.test(line));
    if (receipt.ok !== true && !rejectedChoice) return;
    const actionRun = doorRunId(action.run) ? action.run : undefined;
    const next = lines.map((line) => /([^\s「」。，；:：]+)\s*[:：]\s*第\s*(\d+)\s*[轮輪]\s*(?:等你[选選]|[轮輪]到你)(?:[选選])?\s*[:：]/u.exec(line)).find(Boolean);
    const nextActionRun = lines.flatMap((line) => line.match(/\{[^{}\r\n]*\}/gu) ?? []).flatMap((fragment) => {
      try {
        const value: unknown = JSON.parse(fragment);
        return record(value) && value.do === 'door_step' && doorRunId(value.run) && 'choice' in value ? [value.run] : [];
      } catch { return []; }
    }).find((id) => id === actionRun || (action.do === 'door' && !actionRun));
    const result = step && actionRun !== undefined && lines.some((line) =>
      /([^\s「」。，；:：]+)\s*[:：]\s*(?:[这這]一局|本局)(?:已[经經]?)?[结結]束(?:了)?[。！!\s]*$/u.exec(line)?.[1] === actionRun);
    const waitingForPlayers = step && receipt.ok === true
      ? lines.map((line) => /[还還]等\s*\d+\s*[条條]鱼[^。]*?(?:最晚|最多|剩[余餘])\s*(\d+)\s*(分钟|分鐘|秒)(?:后|後)?\s*[^。]{0,24}(?:自动走|自動走|代[打走])/u.exec(line)).find(Boolean) : undefined;
    const playerWait = waitingForPlayers ? Number(waitingForPlayers[1]) * (waitingForPlayers[2] === '秒' ? 1_000 : 60_000) : 0;
    if (!Number.isSafeInteger(playerWait) || playerWait > 2_147_000_000) return;
    if (joining && next?.[2] !== '1' && !nextActionRun) return;
    const game = result || rejectedChoice || waitingForPlayers ? actionRun : nextActionRun ?? next?.[1];
    if (!doorRunId(game) || (action.do !== 'door' && game !== actionRun)) {
      if (step) run.host.log.info('fishbowl.door.wake', { turnId, phase: 'no_confirmed_follow_up' });
      return;
    }
    if (result) run.doorResultGame = game;
    if (run.manualWakeRetry) return;
    if ([...run.turns.values()].some((turn) => !turn.closed && turn.deadline > Date.now()
      && (result ? turn.kind === 'agency' : turn.doorGame === game || (turn.doorWake && !turn.doorGame)))) return;
    if (run.doorWake?.game === game && run.doorWake.result === result) return;
    this.cancelDoorWake(run);
    const wait = Math.max(DOOR_WAKE_GRACE, playerWait + (waitingForPlayers ? AGENCY_RETRY_MARGIN : 0),
      run.nextAgencyRequestAt + AGENCY_RETRY_MARGIN - Date.now());
    const waiting = result ? '比赛已结束，等待结算。' : rejectedChoice ? '小镇已收卷但拒绝了选项，等待新回合。'
      : waitingForPlayers ? '已选好，等待其他鱼出手。' : next?.[2] ? `第 ${next[2]} 轮等你选。` : '小镇给了下一步的比赛动作。';
    run.doorWakeStatus = `${waiting}若 ${Math.ceil(wait / 1000)} 秒内没有新回合，会请小镇再叫一次。`;
    const trace = { turnId, matchId: run.api.redact(game) };
    run.host.log.info('fishbowl.door.wake', { ...trace, phase: 'scheduled', delayMs: wait });
    const pending = { game, result, timer: setTimeout(async () => {
      try {
        while (run.nextAgencyRequestAt > Date.now() && run.doorWake === pending && !run.stop.signal.aborted) {
          await pause(run.nextAgencyRequestAt - Date.now(), run.stop.signal);
        }
        if (run.doorWake !== pending || run.stop.signal.aborted) return;
        const result = await this.requestAgency(run);
        run.host.log.info('fishbowl.door.wake', { ...trace, phase: result.ok === false ? 'rejected' : 'accepted' });
        if (run.doorWake !== pending) return;
        run.doorWakeStatus = result.ok === false ? '小镇未接受比赛补请。'
          : pending.result ? '已请小镇送一个后续回合，等待结算资料。' : '已请小镇补发比赛回合。';
      } catch (error) {
        if (run.doorWake !== pending) return;
        run.host.log.info('fishbowl.door.wake', { ...trace, phase: 'failed', httpStatus: error instanceof TownError ? error.status : undefined });
        run.doorWakeStatus = error instanceof TownError && (error.status === 429 || error.code === 'TOWN_RATE_LIMITED')
          ? '小镇限制唤醒频率，未接受比赛补请。' : '比赛补请未获确认。';
      } finally {
        if (run.doorWake === pending) run.doorWake = undefined;
      }
    }, Math.min(wait, 2_147_483_647)) };
    run.doorWake = pending;
  }

  private async wake(run: Runtime) {
    if (run.manualWakeRetry) return { message: run.manualWakeStatus };
    if (run.wakeAt > Date.now()) return { message: '请等待手动唤醒冷却结束。' };
    if (run.nextAgencyRequestAt > Date.now()) {
      return { message: `请等待 ${Math.ceil((run.nextAgencyRequestAt - Date.now()) / 1000)} 秒再唤醒。` };
    }
    this.cancelDoorWake(run, '改由主人手动请求唤醒。');
    const cooldown = Math.max(5, Math.min(60, Math.round(run.state.current.settings.manualWakeMinutes ?? 5))) * 60_000;
    run.wakeAt = Date.now() + cooldown;
    return this.requestManualWake(run, cooldown, true);
  }

  private async requestAgency(run: Runtime): Promise<ObjectData> {
    run.nextAgencyRequestAt = Date.now() + AGENCY_MIN_GAP;
    try {
      return await run.api.request('agency', run.stop.signal, {}, 10_000);
    } catch (error) {
      if (error instanceof TownError && (error.status === 429 || error.code === 'TOWN_RATE_LIMITED'
        || error.code === 'TOWN_RESTARTING')) {
        run.nextAgencyRequestAt = Math.max(run.nextAgencyRequestAt, Date.now() + retryWait(error, 1));
      }
      throw error;
    }
  }

  private async requestManualWake(run: Runtime, cooldown: number, canRetry: boolean): Promise<{ message: string }> {
    try {
      const response = await this.requestAgency(run);
      run.manualWakeStatus = response.ok === false ? '小镇未接受手动唤醒请求' : '小镇已接受手动唤醒请求';
      return { message: response.ok === false ? '小镇未接受唤醒请求。' : '已请小镇让她醒来。' };
    } catch (error) {
      if (!run.stop.signal.aborted && error instanceof TownError && (error.status === 429
        || error.code === 'TOWN_RATE_LIMITED' || error.code === 'TOWN_RESTARTING')) {
        const wait = error.retryAfterSeconds;
        const reason = error.code === 'TOWN_RESTARTING' ? '小镇正在重启' : '小镇限流';
        if (wait !== undefined) {
          const delay = Math.max(run.nextAgencyRequestAt - Date.now(), Math.ceil(wait * 1000)) + AGENCY_RETRY_MARGIN;
          run.wakeAt = Math.max(run.wakeAt, Date.now() + delay);
          if (canRetry) {
            run.manualWakeStatus = `${reason}，要求等 ${Math.ceil(wait)} 秒。扩展会自动再请一次。`;
            run.manualWakeRetry = pause(delay, run.stop.signal).then(async () => {
              if (run.stop.signal.aborted) return;
              run.wakeAt = Date.now() + cooldown;
              await this.requestManualWake(run, cooldown, false);
            }).finally(() => { run.manualWakeRetry = undefined; });
            return { message: run.manualWakeStatus };
          }
        }
        run.manualWakeStatus = wait === undefined ? `${reason}，请稍后再试。`
          : `${error.code === 'TOWN_RESTARTING' ? reason : '小镇暂时限制唤醒请求'}，要求等 ${Math.ceil(wait)} 秒。`;
        return { message: run.manualWakeStatus };
      }
      run.manualWakeStatus = '尚未确认手动唤醒请求';
      return { message: '未能确认唤醒，请稍后查看。' };
    }
  }

  private async flushPhoneWake(run: Runtime): Promise<void> {
    const state = run.state.current;
    const count = state.pendingPhoneEvents ?? 0;
    const mode = state.settings.phoneNotifyMode ?? 'digest';
    if (!count || mode === 'manual' || run.manualWakeRetry || run.doorWake) return;
    const now = Date.now();
    if ([...run.turns.values()].some((turn) => turn.kind === 'agency' && !turn.closed
      && turn.deadline > now && turn.phoneThrough === state.phoneEventSequence)) return;
    const since = state.phonePendingSince ?? now;
    if (mode === 'digest' && now - since < (state.settings.phoneDigestMinutes ?? 5) * 60_000) return;
    if (now < run.nextAgencyRequestAt) return;
    try {
      const response = await this.requestAgency(run);
      if (response.ok === false) {
        run.phoneWakeStatus = '小镇未接受小手机唤醒，消息仍待处理。';
        return;
      }
      run.phoneWakeStatus = '小镇已接受小手机唤醒请求，等待回合交卷。';
    } catch {
      run.phoneWakeStatus = '小手机消息已收到，唤醒请求稍后重试。';
    }
  }

  private async recordAgencyWake(run: Runtime, turn: PendingTurn, answer: ObjectData | undefined, mode: WakeMode, fixedMinutes?: number | null): Promise<void> {
    const requested = answer?.next_wake;
    let minutes: number | undefined = 120;
    if (mode === 'fixed' && fixedMinutes != null) {
      minutes = Math.max(5, Math.min(480, Math.round(fixedMinutes)));
    } else if (mode === 'isle') {
      const plan = record(answer?.wake) && record(answer.wake.plan) ? answer.wake.plan : answer?.plan;
      const hasStops = record(plan) && Array.isArray(plan.stops) && plan.stops.length > 0;
      minutes = !hasStops && typeof requested === 'number' && Number.isFinite(requested) && requested >= 5 && requested <= 480
        ? Math.round(requested) : undefined;
    } else if (typeof requested === 'number' && Number.isFinite(requested)) {
      minutes = Math.max(5, Math.min(480, Math.round(requested)));
    }
    const at = Date.now();
    const nextWakeAt = minutes === undefined ? undefined : at + minutes * 60_000;
    run.lastAgencyAt = at;
    run.nextWakeMinutes = minutes;
    run.nextWakeMode = mode;
    run.nextWakeAt = nextWakeAt;
    try {
      await run.state.update((state) => {
        const pending = state.pendingPhoneEvents ?? 0;
        const sequence = state.phoneEventSequence ?? pending;
        // A later phone event or a later agency submission may have arrived first.
        const remaining = Math.min(pending, sequence - (turn.phoneThrough ?? 0));
        return {
          ...state, lastAgencyAt: at, nextWakeAt,
          nextWakeMinutes: minutes, nextWakeMode: mode,
          pendingPhoneEvents: remaining,
          phonePendingSince: remaining > 0 ? state.phonePendingSince : undefined,
        };
      });
      if (turn.phoneThrough !== undefined) run.phoneWakeStatus = undefined;
    }
    catch { /* town accepted the turn; keep the schedule in memory if local storage fails */ }
  }

  private hasTruncatedPlayerList(turn: Turn): boolean {
    if (turn.kind !== 'game' && turn.kind !== 'agency') return false;
    const { packet } = turn;
    if (packet.competition_options_truncated === true) return true;
    const lines = [packet.isle, ...(Array.isArray(packet.messages) ? packet.messages : [])].flatMap((part) => {
      const value = record(part) ? part.content ?? part.text : part;
      return typeof value === 'string' ? value.split(/\r?\n/u) : [];
    });
    return lines.some((line, index) => /[轮輪]到你|等你回/u.test(line)
      && lines.slice(index, index + 2).some((text) =>
        /(?:players|玩家|参赛名单)[^\[\]]*\[(?:[^\]]*$|\s*\\"[^\]]*(?:…|\.\.\.)"\s*\]\s*[,}])/iu.test(text)));
  }

  private async isleLook(run: Runtime | undefined, args: unknown, signal?: AbortSignal, timeout = 10_000) {
    const fail = (text: string, code?: string) => ({ failed: true as const,
      text: code ? `${text}\n代码：${code}` : text });
    if (!run) return fail('鱼缸岛尚未连接。', 'PLUGIN_OFF_DUTY');
    if (!record(args)) return fail('逛岛查询格式无效。', 'BAD_ARGS');
    let filters: ObjectData = {};
    if (args.more !== undefined) {
      let extra: unknown;
      try { if (typeof args.more === 'string' && args.more.length <= 2000) extra = JSON.parse(args.more); }
      catch { /* Invalid JSON is reported below. */ }
      if (!record(extra)) return fail('more 需要填写 JSON 对象字串。', 'BAD_ARGS');
      filters = Object.fromEntries(Object.entries(extra).flatMap<[string, string | number | boolean]>(([key, value]) => {
        if (['topic', 'turn_id', 'do', 'read', 'more'].includes(key)) return [];
        if (typeof value === 'string' && value.trim()) return [[key, value.trim().slice(0, 60)]];
        if (typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value))) return [[key, value]];
        return [];
      }));
    }
    const topic = args.topic === undefined ? '我的' : args.topic;
    const textFilters = ['spot', 'near', 'good', 'kind', 'sells', 'panel'];
    const numberFilters = ['max_coin', 'min_m2'];
    for (const key of [...textFilters, ...numberFilters, 'verb', 'filter', 'page']) {
      if (args[key] !== undefined) filters[key] = args[key];
    }
    const { spot, verb, filter, page } = filters;
    if (typeof topic !== 'string' || !topic.trim() || topic.length > 80
      || textFilters.some((key) => {
        const value = filters[key];
        return value !== undefined && (typeof value !== 'string' || !value.trim() || value.trim().length > 60);
      })
      || numberFilters.some((key) => {
        const value = filters[key];
        return value !== undefined && (typeof value !== 'number' || !Number.isFinite(value) || value < 0);
      })
      || [verb, filter].some((value) => value !== undefined && (typeof value !== 'string' || value.length > 80))
      || (page !== undefined && (typeof page !== 'number' || !Number.isInteger(page) || page < 1 || page > 100))) {
      return fail('逛岛查询格式无效，请检查查询主题、筛选条件和页码。', 'BAD_ARGS');
    }
    if (topic.trim() === '样子' && spot === undefined) {
      return fail('查询「样子」需要 spot，请填小镇给的店号、地号、楼号或地名。', 'BAD_ARGS');
    }
    const now = Date.now();
    const turn = typeof args.turn_id === 'string' ? run.turns.get(args.turn_id) : undefined;
    if (args.turn_id !== undefined && (!turn || turn.kind !== 'agency' || turn.closed || turn.deadline <= now)) {
      return fail('请填当前未交卷且未过期的自主回合编号。若只想查交卷后的岛上现况，省略 turn_id。', 'BAD_ARGS');
    }
    if (!turn) {
      run.isleLookCalls = run.isleLookCalls.filter((at) => at > now - 3_600_000);
      if (run.isleLookCalls.length >= 30) return { failed: true as const, text: '逛岛查询已达每小时 30 次上限，稍后再试。' };
      run.isleLookCalls.push(now);
      try { await run.state.update((state) => ({ ...state, isleLookCalls: run.isleLookCalls })); } catch { /* limiter remains active in memory */ }
    }
    const query: ObjectData = { ...filters, topic: topic.trim() };
    for (const key of textFilters) {
      const value = query[key];
      if (typeof value === 'string') query[key] = value.trim();
    }
    try {
      const path = turn ? 'isle/read' : 'isle/look';
      const payload = turn ? { turn: turn.id, read: { ...query, do: 'look' } } : { read: query };
      const timeLimit = turn ? Math.min(timeout, 8_000, Math.ceil(turn.deadline - now)) : timeout;
      const result = await run.api.request(path, signal ? AbortSignal.any([run.stop.signal, signal]) : run.stop.signal, payload, timeLimit);
      if (result.ok === false) {
        return fail(run.api.redact(String(result.text ?? result.reason ?? '小镇没有完成逛岛查询。')).slice(0, 800),
          typeof result.code === 'string' ? run.api.redact(result.code).slice(0, 120) : undefined);
      }
      const text = run.api.redact(typeof result.text === 'string' ? result.text : JSON.stringify(result)).slice(0, 8_000);
      const limits = turn ? shopProgramLimits(turn) : undefined;
      const guideVerb = typeof verb === 'string' ? verb.trim() : '';
      const programGuide = ['写程序', 'sdk', 'code', '开店 开张', '开店 3', '开店全文'].includes(guideVerb);
      const storefrontGuide = '\n店已开张时，改店门面 facade 和开货运 freight 都查店号填 spot。给自己的楼改名另用 facade.building（楼号或地号），以小镇指南为准。';
      const shopOpeningGuide = topic.trim() === '怎么做' && ['开店', '开店 开张', '开店 3', '开店全文', 'open'].includes(guideVerb)
        ? '\n核对开张编号：按天租铺（包括主人代租）先按租赁楼层查对应的 L- 地号，填写 open.lot；整栋出租的 U- 单元填 open.unit。仅有 B- 楼层号时，先查「我的」或小镇的租赁通知和地块资料。' + storefrontGuide
        : topic.trim() === '怎么做' && ['facade', 'freight'].includes(guideVerb) ? storefrontGuide
        : '';
      const walkGuide = topic.trim() === '怎么做' && guideVerb === 'walk'
        ? '\n把小镇给的地名原字或编号填入 walk.to。拿不准时先查「样子」并填 spot。小镇能查到「沙滩」，「沙灘」则未找到。'
        : '';
      const shiftGuide = topic.trim() === '怎么做' && ['shop', 'freight', '开店 货', '开店全文'].includes(guideVerb)
        ? '\n指定班次用 do:"shop" 的 posts.shifts 数组，例如 ["8-16"]。每班 8 小时，班次少于岗位时从头循环；shifts:[] 恢复默认排班。提交后查「我的店」核对班次和实际在岗人数。'
        : '';
      const limitHint = limits && topic.trim() === '怎么做' && programGuide
        ? `\n本回合提交店铺程序时，程序（code / rules）最多 ${limits.code} 字，整份 JSON 最多 ${limits.total} 字。普通操作仍按本回合原字数上限。`
        : '';
      const currentPage = typeof result.page === 'number' ? result.page : typeof page === 'number' ? page : 1;
      const cursor = result.next;
      const nextPage = typeof cursor === 'number' && Number.isInteger(cursor) && cursor > currentPage && cursor <= 100
        ? `\n小镇还有下一页。用相同筛选和 page:${cursor}${turn ? '（保留当前 turn_id）' : ''}继续查。`
        : '';
      return {
        data: JSON.parse(run.api.redact(JSON.stringify(result))) as ObjectData,
        text: text + isleToolHint(text, Boolean(turn)) + shopOpeningGuide + walkGuide + shiftGuide + limitHint + nextPage,
        images: placeImages(result, (value) => run.api.redact(value)),
      };
    } catch (error) {
      if (!(error instanceof TownError)) return fail('逛岛查询暂时失败。');
      const code = run.api.redact(error.code || `HTTP_${error.status}`).slice(0, 120);
      if (code === 'TOWN_OFF') return fail('小镇目前未对外来的鱼开放。', code);
      if ([404, 405].includes(error.status) && (code === `HTTP_${error.status}` || code === 'TOWN_OUTSIDE_NOT_FOUND')) {
        return fail('小镇目前没有开放这个查询接口。', 'PLUGIN_NOT_YET');
      }
      const seconds = error.retryAfterSeconds;
      if (error.status === 503 || error.status === 429) {
        const wait = seconds === undefined ? '，请稍后再试' : `，请在 ${Math.ceil(seconds)} 秒后再试`;
        const reason = error.reason ? `\n小镇说明：${run.api.redact(error.reason)}` : '';
        return fail(`小镇${error.status === 429 ? '限制查询频率' : '暂时忙碌'}${wait}。${reason}`,
          error.status === 503 && !error.code ? 'TOWN_BUSY' : code);
      }
      return fail(error.reason ? run.api.redact(error.reason) : '小镇没有返回查询结果。', code);
    }
  }

  private invalidateRecords(run: Runtime, kinds: string[]): void {
    for (const route of run.recordCache.keys()) {
      if (kinds.includes(route.split('?')[0])) run.recordCache.delete(route);
    }
  }

  private async requestRecords(run: Runtime, route: string, signal: AbortSignal) {
    signal.throwIfAborted();
    if (!CACHED_RECORDS.includes(route.split('?')[0])) {
      return { data: await run.api.request(route, signal, undefined, 10_000) };
    }
    const slot = run.recordCache.get(route) ?? {};
    run.recordCache.set(route, slot);
    const previous = slot.entry;
    if (previous && Date.now() - previous.at < RECORD_CACHE_TTL) return { data: previous.data };
    try {
      const data = await run.api.request(route, signal, undefined, 10_000);
      if (data.ok !== false && run.recordCache.get(route) === slot) slot.entry = { data, at: Date.now() };
      return { data };
    } catch (error) {
      if (previous && !signal.aborted && run.recordCache.get(route) === slot && error instanceof TownError
        && (error.status === 0 || error.status === 429 || error.status >= 500)) {
        return { data: previous.data, staleAt: previous.at };
      }
      throw error;
    }
  }

  private async appearance(run: Runtime, args: unknown, signal?: AbortSignal) {
    const fail = (text: string) => ({ failed: true as const, text });
    const name = record(args) && typeof args.name === 'string' ? args.name.trim() : '';
    const id = record(args) && typeof args.fish_id === 'string' ? args.fish_id.trim() : '';
    if (Boolean(name) === Boolean(id) || name.length > 80 || id.length > 80) return fail('请填写一个名字或鱼号。');
    const query = new URLSearchParams(name ? { name } : { id });
    try {
      const data = await run.api.request('look?' + query,
        signal ? AbortSignal.any([run.stop.signal, signal]) : run.stop.signal, undefined, 8_000);
      const label = typeof data.name === 'string' ? run.api.redact(data.name).slice(0, 80) : '这位岛上居民';
      const details = [data.text, data.look].filter((value): value is string => typeof value === 'string' && Boolean(value.trim()));
      if (data.ok === false) return fail(run.api.redact(details[0] ?? '小镇没有完成外观查询。').slice(0, 800));
      const full = data.shown !== false && record(data.images) ? safeSpriteImageUrl(data.images.full) : undefined;
      const lines = [label, ...details];
      if (typeof data.tall === 'number' && Number.isFinite(data.tall) && data.tall > 0) lines.push(`岛上身高：${data.tall} 米。`);
      if (data.kind === 'fish' && (typeof data.look !== 'string' || !data.look.trim())) lines.push('小镇未公开这条鱼的文字长相描述。');
      lines.push(full ? '小镇提供公开立绘，可按需查看。' : '小镇没有提供可显示的公开立绘。');
      return { text: run.api.redact([...new Set(lines)].join('\n')).slice(0, 800),
        images: full ? [{ url: full, label: label + ' · 全身', kind: 'sprite' as const }] : [] };
    } catch (error) {
      if (error instanceof TownError && error.status === 404) {
        if (error.code === 'look_hidden') return fail('对方关闭了长相公开。');
        if (error.code === 'not_found') return fail('小镇找不到这个名字或鱼号。');
        return fail('小镇目前没有提供这项外观查询。');
      }
      return fail(error instanceof TownError ? turnErrorText(error, run.api) : '暂时无法查询公开立绘。');
    }
  }

  private async withImages(run: Runtime, text: string, images: TownImage[] = [], signal?: AbortSignal) {
    if (!images.length) return { text };
    const blobs = await imageFiles(images, signal ? AbortSignal.any([run.stop.signal, signal]) : run.stop.signal);
    const missing = images.length - blobs.length;
    return {
      text: missing ? `${text}\n有 ${missing} 张图片暂时无法加载。图片说明：${images.map((image) => image.label).join('、')}。` : text,
      ...(blobs.length ? { blobs } : {}),
    };
  }

  private async readRecords(args: ObjectData, signal?: AbortSignal, includeShops = false) {
    const run = this.running;
    const fail = (text: string) => ({ failed: true as const, text });
    if (!run) return fail('鱼缸岛尚未连接。');
    const { kind, section, limit, spot, visit_id: visitId, match_id: matchId } = args;
    if ((kind !== 'jingyu' && section !== undefined) || (kind !== 'shop' && spot !== undefined)
      || (kind !== 'visits' && visitId !== undefined) || (kind !== 'door' && matchId !== undefined)) {
      return fail('查询参数和资料类型不符。');
    }
    if (limit !== undefined && kind !== 'receipts' && kind !== 'reports' && (kind !== 'visits' || visitId !== undefined)) {
      return fail('limit 仅适用于最近回执、小镇回报或串门列表。鲸遇等其他查询请省略 limit。');
    }
    if (limit !== undefined && (typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1 || limit > 50)) {
      return fail('查询笔数必须是 1 到 50 的整数。');
    }
    if (kind === 'reports') {
      const lines = (run.state.current.townReports ?? []).slice(0, Number(limit ?? 10)).map(townReportLine);
      return { text: lines.length ? run.api.redact(['已同步的小镇回报：', ...lines.map((line) => '- ' + line)].join('\n'))
        : '扩展尚未同步到小镇回报。' };
    }
    if (kind === 'door') {
      if (matchId !== undefined && !doorRunId(matchId)) return fail('请选择有效的比赛编号或回合编号。');
      const state = run.state.current;
      return { text: doorHistoryText(state.doorRounds ?? [], state.townReports ?? [], matchId) };
    }

    let route: string;
    if (kind === 'jingyu') {
      if (section !== undefined && (typeof section !== 'string' || !JINGYU_SECTIONS.includes(section))) {
        return fail('鲸遇范围无效。');
      }
      route = 'jingyu?' + new URLSearchParams({ section: String(section ?? 'feed') });
    } else if (kind === 'receipts') {
      route = 'receipts?' + new URLSearchParams({ limit: String(limit ?? 10) });
    } else if (kind === 'shop') {
      if (spot !== undefined && (typeof spot !== 'string' || !spot.trim() || spot.length > 80)) {
        return fail('店号无效。');
      }
      route = typeof spot === 'string' ? 'isle/shop/book?' + new URLSearchParams({ spot: spot.trim() }) : 'isle/shop/book';
    } else if (kind === 'spending') {
      route = 'spending';
    } else if (kind === 'visits') {
      const id = identifier(visitId);
      if (visitId !== undefined && !id) return fail('串门编号无效，请使用最近串门列表里的编号。');
      route = id ? 'visits/' + encodeURIComponent(id) : 'visits?' + new URLSearchParams({ limit: String(limit ?? 10) });
    } else if (kind === 'status') {
      route = 'status';
    } else if (kind === 'record') {
      route = 'record';
    } else if (kind === 'album') {
      route = 'album?limit=30';
    } else if (kind === 'week') {
      route = 'week?days=7';
    } else if (kind === 'room') {
      route = 'room';
    } else {
      return fail('请选择鲸遇、最近回执、店账、花费、串门、战绩、门后比赛记录、小镇回报、相册、一周记录、房间礼物或岛上近况。');
    }

    try {
      const { data, staleAt } = await this.requestRecords(run, route, signal ? AbortSignal.any([run.stop.signal, signal]) : run.stop.signal);
      if (data.ok === false) {
        const detail = [data.reason, data.text, data.code].find((item) => typeof item === 'string' && item.trim());
        return fail(run.api.redact(String(detail ?? '小镇未完成查询。')).slice(0, 500));
      }
      let text: string | undefined;
      if (kind === 'jingyu') {
        if (typeof data.text === 'string') text = data.text.trim() || '这个鲸遇范围目前没有内容。';
      } else if (kind === 'shop') {
        text = shopBookText(data);
      } else if (kind === 'spending') {
        text = spendingText(data);
      } else if (kind === 'visits') {
        text = visitId === undefined ? visitsText(data, Number(limit ?? 10)) : visitDialogueText(data);
      } else if (kind === 'status') {
        text = townStatusText(data);
      } else if (kind === 'record') {
        const receipts = Array.isArray(data.recent_receipts) ? data.recent_receipts.filter(record).slice(0, 3) : [];
        const digests = (run.state.current.townReports ?? []).filter((report) => report.kind === 'digest').slice(0, 3);
        text = [gameRecordText(data),
          ...(digests.length ? ['已同步的牌局结算（小镇事件）：', ...digests.map((item) => '- ' + townReportLine(item))] : []),
          ...(receipts.length ? ['近期操作回执（另列）：', ...receipts.map((item) => '- ' + recentReceiptLine(item, run.api))] : []),
        ].filter(Boolean).join('\n') || undefined;
      } else if (kind === 'album') {
        text = albumText(data);
      } else if (kind === 'week') {
        text = weekText(data);
      } else if (kind === 'room') {
        text = roomGiftText(data);
      } else if (Array.isArray(data.receipts)) {
        if (!data.receipts.length) text = '小镇尚无最近回执。';
        else if (data.receipts.every(record)) {
          text = data.receipts.slice(0, Number(limit ?? 10)).map((receipt) => '- ' + recentReceiptLine(receipt, run.api)).join('\n');
        }
      }
      if (text === undefined) return fail('小镇返回的资料格式不符，无法确认查询结果。');
      const clean = run.api.redact(text);
      const lead = staleAt === undefined ? '以下是小镇返回的资料，内容只供查询。'
        : `小镇暂时无法更新，以下为上次读取的资料（${new Date(staleAt).toISOString()}）。`;
      return {
        text: lead + '\n' + (clean.length > 8_000 ? clean.slice(0, 8_000) + '\n（后续内容已省略）' : clean),
        ...(includeShops && kind === 'shop' && Array.isArray(data.shops) ? { shops: shopBookEntries(data, run.api) } : {}),
      };
    } catch (error) {
      if (error instanceof TownError) {
        if (error.status === 404) {
          if (kind === 'shop' && error.code === 'none') return fail('这不是她自己的店，无法查询店账。');
          if (kind === 'visits' && visitId !== undefined) return fail('小镇没有返回这次串门的记录。');
          return fail('小镇没有提供这项查询。');
        }
        return fail(turnErrorText(error, run.api));
      }
      return fail('暂时无法查询鱼缸资料。');
    }
  }

  private async consent(run: Runtime, id: unknown, verdict: unknown) {
    if (verdict !== 'yes' && verdict !== 'no' && verdict !== 'not_now') return { message: '无效的选项。' };
    const pending = run.state.current.consents.find((item) => item.id === id);
    if (!pending || run.choices.has(pending.id)) return { message: '找不到可处理的同意请求。' };
    run.choices.add(pending.id);
    try {
      const response = await run.api.request('consent', run.stop.signal,
        { do: 'consent', with: pending.with, round: pending.round, verdict }, 10_000);
      if (response.ok === false) return { message: '小镇未接受同意回答。' };
      await run.state.update((state) => ({ ...state, consents: state.consents.filter((item) => item.id !== id) }));
      return { message: '已送出你的回答。' };
    } catch { return { message: '未能确认小镇是否已收到，请先到主人页查看。' }; }
    finally { run.choices.delete(pending.id); }
  }

  private async proposal(run: Runtime, id: unknown, approve: unknown) {
    const entry = [...run.proposals].find(([, value]) => value.id === id);
    if (!entry || typeof approve !== 'boolean' || entry[1].expiresAt <= Date.now()) {
      return { message: '这项建议已过期。' };
    }
    const [key, item] = entry;
    if (run.choices.has(item.id)) return { message: '正在处理。' };
    if (!approve) {
      run.proposals.delete(key);
      return { message: '已略过这项建议。' };
    }
    run.choices.add(item.id);
    try {
      const proposal = item.proposal;
      const response = proposal.kind === 'world'
        ? await run.api.request('isle/act', run.stop.signal, { world: proposal.world, ref: item.id }, 12_000)
        : proposal.kind === 'goto'
          ? await run.api.request('goto', run.stop.signal, proposal.goto, 12_000)
          : await run.api.request('play', run.stop.signal, proposal.answer, 12_000);
      run.proposals.delete(key);
      const reason = response.text ?? response.reason;
      return { message: typeof reason === 'string' ? run.api.redact(reason).slice(0, 300)
        : response.ok === false ? '小镇未完成动作。' : '小镇已收到操作。' };
    } catch {
      if (item.proposal.kind === 'agency') run.proposals.delete(key);
      return { message: '未能确认操作结果，请先到鱼缸主人页查看。' };
    } finally { run.choices.delete(item.id); }
  }

  private setRecentTurnStatus(run: Runtime, id: string, status: RecentTurn['status']): void {
    const item = run.recentTurns.find((turn) => turn.id === id);
    if (item) item.status = status;
  }

  private async saveSettings(run: Runtime, raw: unknown) {
    if (!record(raw)) return { ok: false, message: '设置格式无效。' };
    const limit = raw.dailyGameMatches;
    if (limit !== undefined && limit !== null && !(typeof limit === 'number' && Number.isSafeInteger(limit) && limit >= 0)) {
      return { ok: false, message: '每日游戏局数请填 0 或以上的整数，留空表示不限。' };
    }
    try {
      await run.state.update((state) => {
        const previous = state.settings;
        const autoWakeMinutes = raw.autoWakeMinutes === null || raw.autoWakeMinutes === 0 ? null
          : Number.isInteger(raw.autoWakeMinutes) ? Math.max(5, Math.min(480, Number(raw.autoWakeMinutes)))
            : previous.autoWakeMinutes ?? null;
        const manualWakeMinutes = Number.isInteger(raw.manualWakeMinutes)
          ? Math.max(5, Math.min(60, Number(raw.manualWakeMinutes))) : previous.manualWakeMinutes ?? 5;
        const jingyuPerDay = Number.isSafeInteger(raw.jingyuPerDay) && Number(raw.jingyuPerDay) >= 1
          ? Number(raw.jingyuPerDay) : previous.jingyuPerDay ?? 10;
        const phoneNotifyMode = raw.phoneNotifyMode === 'realtime' || raw.phoneNotifyMode === 'digest' || raw.phoneNotifyMode === 'manual'
          ? raw.phoneNotifyMode : previous.phoneNotifyMode ?? 'digest';
        const phoneDigestMinutes = Number.isInteger(raw.phoneDigestMinutes)
          ? Math.max(1, Math.min(60, Number(raw.phoneDigestMinutes))) : previous.phoneDigestMinutes ?? 5;
        const turnPrompt = run.api.redact(typeof raw.turnPrompt === 'string'
          ? [...raw.turnPrompt].slice(0, 4_000).join('') : previous.turnPrompt ?? '');
        const dailyGameMatches = typeof limit === 'number' || limit === null ? limit : previous.dailyGameMatches;
        return { ...state, settings: { autoWakeMinutes, manualWakeMinutes, jingyuPerDay, phoneNotifyMode, phoneDigestMinutes, turnPrompt,
          ...(dailyGameMatches !== undefined ? { dailyGameMatches } : {}) } };
      });
      const settings = run.state.current.settings;
      this.promptSettings = settings;
      return { ok: true, message: '设置已储存；新的回合会使用更新后的提示与唤醒规则。', settings };
    } catch {
      return { ok: false, message: '无法储存设置，请检查 Coopanion 的资料目录。' };
    }
  }

  private async townSchedule(run: Runtime, raw?: unknown) {
    const payload: ObjectData = {};
    if (raw !== undefined) {
      if (!record(raw)) return { ok: false, message: '小镇作息格式无效。' };
      if ('wakeMinimum' in raw) {
        const minutes = raw.wakeMinimum;
        if (typeof minutes !== 'number' || !Number.isInteger(minutes) || (minutes !== 0 && (minutes < 5 || minutes > 720))) {
          return { ok: false, message: '最短间隔请填 0，或 5–720 分钟。' };
        }
        payload.wake_min_minutes = minutes === 0 ? null : minutes;
      }
      if ('quietHours' in raw) {
        const quiet = raw.quietHours;
        if (quiet !== null && (!record(quiet) || typeof quiet.from !== 'string' || typeof quiet.to !== 'string'
          || !CLOCK_TIME.test(quiet.from) || !CLOCK_TIME.test(quiet.to) || quiet.from === quiet.to)) {
          return { ok: false, message: '请填两个不同的勿扰时间，或将两项都留空。' };
        }
        payload.quiet_hours = quiet === null ? null : { from: quiet.from, to: quiet.to };
      }
    }
    try {
      const result = await run.api.request('settings', run.stop.signal, payload, 10_000);
      if (result.ok === false || !record(result.settings)) return { ok: false, message: '小镇未确认作息设置。' };
      const remote = result.settings;
      const quiet = remote.quiet_hours;
      const quietHours = quiet === null ? null : record(quiet) && typeof quiet.from === 'string' && typeof quiet.to === 'string'
        && CLOCK_TIME.test(quiet.from) && CLOCK_TIME.test(quiet.to) ? { from: quiet.from, to: quiet.to } : undefined;
      const minimum = remote.wake_min_minutes;
      const wakeMinimum = minimum === null || minimum === 0 ? 0 : typeof minimum === 'number' && Number.isInteger(minimum)
        && minimum >= 5 && minimum <= 720 ? minimum : undefined;
      const settings = { quietHours, wakeMinimum };
      if ((raw === undefined && quietHours === undefined && wakeMinimum === undefined)
        || ('wake_min_minutes' in payload && wakeMinimum !== raw?.wakeMinimum)
        || ('quiet_hours' in payload && JSON.stringify(quietHours) !== JSON.stringify(payload.quiet_hours))) {
        return { ok: false, message: '小镇没有回覆可确认的作息设置，请重新读取核对。' };
      }
      return { ok: true, settings, message: raw === undefined ? '已读取小镇作息。' : '小镇已确认作息设置。' };
    } catch (error) {
      const reason = error instanceof TownError && error.reason ? ' ' + run.api.redact(error.reason).slice(0, 200) : '';
      return { ok: false, message: '暂时无法同步小镇作息。' + reason };
    }
  }

  private async overview(run: Runtime): Promise<ObjectData> {
    const now = Date.now();
    if (run.overviewJob) await run.overviewJob;
    if (!run.overview || now - run.overview.updatedAt >= DASHBOARD_REFRESH) {
      run.overviewJob = (async () => {
        try {
          const raw = await run.api.request('status', run.stop.signal, undefined, 10_000);
          const status: ObjectData = {};
          for (const key of [
            'outside_state', 'status', 'now_line', 'now_at', 'isle', 'piggy_yuan', 'balance_yuan',
            'piggy_known', 'piggy_stale', 'piggy_as_of', 'piggy_note', 'ghost_today',
          ]) if (raw[key] !== undefined) status[key] = raw[key];
          let portrait = run.overview?.portrait;
          let portraitUpdatedAt = run.overview?.portraitUpdatedAt ?? 0;
          if (now - portraitUpdatedAt >= PORTRAIT_REFRESH) {
            try {
              const look = await run.api.request('look', run.stop.signal, undefined, 10_000);
              const images = record(look.images) ? look.images : {};
              const full = safeSpriteImageUrl(images.full);
              portrait = full ? { full, ...(typeof look.name === 'string' ? { name: look.name } : {}) } : undefined;
              portraitUpdatedAt = now;
            } catch {
              // A hidden or not-yet-created sprite is an empty state, not a dashboard failure.
              portrait = undefined;
              portraitUpdatedAt = now;
            }
          }
          let personal = run.overview?.personal;
          let personalUpdatedAt = run.overview?.personalUpdatedAt ?? 0;
          if (now - personalUpdatedAt >= PERSONAL_REFRESH) {
            const result = await this.isleLook(run, { topic: '我的' }, run.stop.signal, 8_000);
            if (!('failed' in result) && record(result.data)) personal = summarizePersonalIsle(result.data);
            personalUpdatedAt = now;
          }
          if (run.portraitBytes && run.portraitBytes.url !== (record(portrait) ? portrait.full : undefined)) {
            run.portraitBytes = undefined;
          }
          const cleanedStatus = JSON.parse(run.api.redact(JSON.stringify(status))) as ObjectData;
          run.overview = {
            updatedAt: now, portraitUpdatedAt, personalUpdatedAt, status: cleanedStatus,
            ...(portrait ? { portrait } : {}),
            ...(personal ? { personal } : {}),
          };
        } catch {
          run.overview = {
            updatedAt: now, portraitUpdatedAt: run.overview?.portraitUpdatedAt ?? 0,
            personalUpdatedAt: run.overview?.personalUpdatedAt ?? 0,
            status: run.overview?.status ?? {}, portrait: run.overview?.portrait, personal: run.overview?.personal,
            error: '暂时无法同步鱼缸近况。',
          };
        }
      })();
      await run.overviewJob;
      run.overviewJob = undefined;
    }
    const overview = run.overview;
    if (!overview) return { status: {}, error: '暂时无法同步鱼缸近况。' };
    return {
      status: overview.status,
      portrait: overview.portrait,
      personal: overview.personal,
      personalUpdatedAt: overview.personalUpdatedAt,
      updatedAt: overview.updatedAt,
      error: overview.error,
    };
  }

  private async portraitImage(run: Runtime): Promise<ObjectData> {
    await this.overview(run);
    const url = safeSpriteImageUrl(record(run.overview?.portrait) ? run.overview?.portrait.full : undefined);
    if (!url) return { message: '鱼缸目前没有提供可显示的整套立绘。' };
    if (run.portraitBytes?.url === url) return { $binary: { mime: 'image/webp', base64: run.portraitBytes.base64 } };
    const result = await panelImage({ url, label: '整套立绘', kind: 'sprite' }, run.stop.signal);
    if (record(result.$binary) && typeof result.$binary.base64 === 'string') {
      run.portraitBytes = { url, base64: result.$binary.base64 };
    }
    return result;
  }
}


