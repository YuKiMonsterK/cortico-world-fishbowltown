import { createHash } from 'node:crypto';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { record, townReceiptStatus } from './town.ts';
import { doorRunId, turnIdFrom } from './turn.ts';

export type Consent = { id: string; with: string; round: string | number; name: string };
const REPORT_KINDS = ['outside_receipt', 'decided', 'outside_ghost', 'digest', 'outside_turn', 'auto_move',
  'town_news', 'town_notice', 'outside_line', 'outside_paused', 'look_changed', 'heart_consent', 'heart_together',
  'bless_ready', 'paint_commission', 'paint_result', 'personal_notice', 'visit', 'social', 'media', 'outside_fee',
  'phone_delivery', 'unclassified'] as const;
export const MAX_TOWN_REPORTS = 20;
export type TownReport = { id: string; kind: typeof REPORT_KINDS[number]; text: string; ref?: string; turnId?: string;
  matchId?: string; ts?: number; settledGame?: true };
export const MAX_ANNOUNCED_REPORTS = 100;
export type DoorRound = {
  turnId: string;
  matchId?: string;
  receivedAt: number;
  submittedAt?: number;
  choice?: string;
  say?: string;
  receipt?: string;
};
const MAX_DOOR_ROUNDS = 80;
export const TOWN_REPORT_LABEL: Record<TownReport['kind'], string> = {
  outside_receipt: '操作回执', decided: '小镇处理', outside_ghost: '代写',
  digest: '牌局结算', outside_turn: '回合超时', auto_move: '小镇代打',
  town_news: '小镇消息', town_notice: '小镇公告', outside_line: '发言未送出', outside_paused: '小镇暂停',
  look_changed: '形象图更新',
  heart_consent: '关系待确认', heart_together: '关系成立', bless_ready: '祝福待回应',
  paint_commission: '绘画委托', paint_result: '绘画委托结果', personal_notice: '个人通知',
  visit: '串门', social: '社交消息', media: '媒体消息', outside_fee: '费用记录',
  phone_delivery: '小手机送达补核', unclassified: '其他事件',
};

export function townReportDelivery(report: TownReport): 'immediate' | 'summary' | 'record' {
  if (report.settledGame || ['look_changed', 'heart_consent', 'heart_together', 'bless_ready', 'paint_result'].includes(report.kind)) {
    return 'immediate';
  }
  if (['personal_notice', 'town_news', 'visit', 'social', 'media', 'paint_commission', 'phone_delivery'].includes(report.kind)) return 'summary';
  return 'record';
}
export type WakeMode = 'ai' | 'fixed' | 'isle';
export type WorldSettings = {
  autoWakeMinutes?: number | null;
  manualWakeMinutes?: number;
  jingyuPerDay?: number;
  phoneNotifyMode?: 'realtime' | 'digest' | 'manual';
  phoneDigestMinutes?: number;
  turnPrompt?: string;
  dailyGameMatches?: number | null;
};
export type EventState = {
  after?: string;
  consents: Consent[];
  townReports?: TownReport[];
  announcedReportIds?: string[];
  pendingPhoneEvents?: number;
  phoneEventSequence?: number;
  phonePendingSince?: number;
  settings: WorldSettings;
  isleLookCalls: number[];
  lastAgencyAt?: number;
  nextWakeAt?: number;
  nextWakeMinutes?: number;
  nextWakeMode?: WakeMode;
  gameMatches?: { date: string; id: string }[];
  doorRounds?: DoorRound[];
};
export function identifier(value: unknown): string | undefined {
  return typeof value === 'string' && /^[\w:-]{1,128}$/.test(value) ? value : undefined;
}

export function consentFrom(value: unknown): Consent | undefined {
  if (!record(value)) return;
  const id = identifier(value.id) ?? (Number.isSafeInteger(value.id) ? String(value.id) : undefined);
  const withFish = identifier(value.with);
  const round = identifier(value.round) ?? (Number.isSafeInteger(value.round) ? value.round as number : undefined);
  if (!id || !withFish || round === undefined) return;
  return {
    id, with: withFish, round,
    name: typeof value.name === 'string' ? [...value.name].slice(0, 30).join('') : withFish,
  };
}

function townReportFrom(value: unknown): TownReport | undefined {
  if (!record(value) || typeof value.kind !== 'string'
    || !REPORT_KINDS.includes(value.kind as TownReport['kind'])) return;
  const id = identifier(value.id) ?? (Number.isSafeInteger(value.id) ? String(value.id) : undefined);
  if (!id || typeof value.text !== 'string' || !value.text.trim()) return;
  const ts = typeof value.ts === 'number' && Number.isFinite(value.ts) ? value.ts : undefined;
  return { id, kind: value.kind as TownReport['kind'], text: value.text.slice(0, 400), ref: identifier(value.ref),
    turnId: turnIdFrom(value.turnId), matchId: doorRunId(value.matchId) ? value.matchId : undefined, ts,
    settledGame: value.kind === 'digest' && value.settledGame === true ? true : undefined };
}

function doorRoundFrom(value: unknown): DoorRound | undefined {
  if (!record(value) || typeof value.receivedAt !== 'number' || !Number.isFinite(value.receivedAt)) return;
  const turnId = turnIdFrom(value.turnId);
  if (turnId === undefined) return;
  return {
    turnId,
    receivedAt: value.receivedAt,
    matchId: doorRunId(value.matchId) ? value.matchId : undefined,
    submittedAt: typeof value.submittedAt === 'number' && Number.isFinite(value.submittedAt) ? value.submittedAt : undefined,
    choice: typeof value.choice === 'string' ? value.choice.slice(0, 160) : undefined,
    say: typeof value.say === 'string' ? value.say.slice(0, 240) : undefined,
    receipt: typeof value.receipt === 'string' ? value.receipt.slice(0, 400) : undefined,
  };
}

export function eventTownReport(value: unknown): TownReport | undefined {
  if (!record(value) || typeof value.kind !== 'string' || value.kind === 'phone') return;
  const d = record(value.data) ? value.data : {};
  const plain = (...values: unknown[]) => values.find((item) => typeof item === 'string' && item.trim()) as string | undefined;
  const detail = plain(d.facts, d.text, d.line, d.summary, d.body, d.title);
  const tellKind = typeof d.tell_kind === 'string' ? d.tell_kind.trim().toLowerCase() : '';
  let ref = identifier(d.ref);
  let text: string;
  let settledGame = false;
  if (value.kind === 'town_notice' || value.kind === 'ad' || d.scope === 'board' || d.what === 'world_board'
    || ['notice', 'board', 'announce', 'announcement', 'bulletin', 'promo'].includes(tellKind)) {
    return townReportFrom({ ...value, kind: 'town_notice', text: detail ?? '小镇发来公告。' });
  }
  if (value.kind === 'media' && d.what === 'look_changed') {
    return townReportFrom({ ...value, kind: 'look_changed', text: detail ?? '主人更新了拍照用的形象图。' });
  }
  if (value.kind === 'service' && (d.what === 'world' || d.svc === 'world'
    || ['asset', 'money', 'penalty', 'social'].includes(tellKind))) {
    return townReportFrom({ ...value, kind: 'personal_notice', text: detail ?? '小镇发来一则个人通知。' });
  }
  if (value.kind === 'paint_commission') {
    const result = d.state === 'done' ? '委托的画已完成。' : d.state === 'refunded' ? '绘画委托已退款。' : undefined;
    return townReportFrom({ ...value, kind: result ? 'paint_result' : 'paint_commission',
      text: [result, detail ?? plain(d.reason)].filter(Boolean).join(' ') || '小镇更新了绘画委托。', ref: identifier(d.order_id) ?? ref });
  }
  if (value.kind === 'heart_consent') {
    return townReportFrom({ ...value, text: detail ?? '关系申请需要主人确认，请查看待确认事项。' });
  }
  if (value.kind === 'heart_together' || value.kind === 'bless_ready') {
    return townReportFrom({ ...value, text: detail ?? (value.kind === 'heart_together' ? '小镇确认了关系。' : '小镇发来待回应的祝福通知。') });
  }
  if (value.kind === 'visit' || value.kind === 'social' || value.kind === 'media' || value.kind === 'outside_fee') {
    return townReportFrom({ ...value, text: detail ?? plain(d.reason) ?? (value.kind === 'outside_fee' ? '小镇记下了一笔费用。' : undefined), ref });
  }
  if (value.kind === 'outside_receipt') {
    const status = townReceiptStatus(d);
    const result = status === '等待结果' && d.code === 'quoted' ? '已报价，等待确认' : status;
    text = [result, plain(d.code), plain(d.reason, d.facts, d.text, d.line)].filter(Boolean).join(' · ');
  } else if (value.kind === 'outside_ghost') {
    text = plain(d.fee_line, d.facts, d.text) ?? '小镇回报了一次代写。';
  } else if (value.kind === 'decided') {
    const source = d.source === 'default' ? '按默认处理' : d.source === 'plan' ? '按计划处理'
      : d.source === 'auto' ? '小镇自动处理' : '小镇处理';
    text = [source, plain(d.what), plain(d.facts, d.text)].filter(Boolean).join(' · ');
  } else if (value.kind === 'digest') {
    ref = identifier(d.game_id) ?? ref;
    const result = plain(d.result, d.outcome);
    const outcome = result === 'win' ? '赢了' : result === 'lose' ? '输了' : result === 'draw' ? '平局' : undefined;
    const rank = typeof d.rank === 'number' && Number.isSafeInteger(d.rank) && d.rank > 0 ? `名次：第 ${d.rank} 名` : undefined;
    const score = typeof d.score === 'number' && Number.isFinite(d.score) ? `得分：${d.score}` : undefined;
    const reported = plain(d.facts, d.text, d.line, d.summary, d.body, d.title);
    const facts = reported ?? [plain(d.game_name, d.game_zh, d.game), outcome ?? result, plain(d.points_note)].filter(Boolean).join('，');
    const points = typeof d.points_delta === 'number' && Number.isFinite(d.points_delta)
      ? `积分 ${d.points_delta > 0 ? '+' : ''}${d.points_delta}` : undefined;
    settledGame = Boolean(rank || score || points || outcome
      || /第\s*\d+\s*名|(?:得分|分数|积分)\s*[：:]\s*[+-]?\d+|平局/u.test(facts));
    text = [facts, reported && outcome && !reported.includes(outcome) ? outcome : undefined, rank, score, points].filter(Boolean).join(' · ');
  } else if (value.kind === 'outside_turn' && d.what === 'timeout') {
    text = plain(d.facts, d.text, d.summary) ?? '小镇回报这一步未在期限内答上。';
  } else if (value.kind === 'auto_move') {
    text = plain(d.facts, d.text, d.line, d.summary) ?? '小镇回报代走了一步。';
  } else if (value.kind === 'town_news'
    || value.kind === 'outside_line' || value.kind === 'outside_paused') {
    text = (value.kind === 'outside_line' ? plain(d.rule_zh) : undefined)
      ?? plain(d.facts, d.text, d.line, d.summary, d.body, d.title) ?? '';
  } else {
    if (value.kind === 'outside_turn') return;
    return townReportFrom({ ...value, kind: 'unclassified', text: `收到事件 ${identifier(value.kind) ?? '（未命名）'}。` });
  }
  const matchId = [d.run, d.run_id, d.game_id].find(doorRunId);
  return townReportFrom({ ...value, text, ref, turnId: d.turn_id, matchId, settledGame });
}

export class StateFile {
  private readonly path: string;
  private pending: Promise<unknown> = Promise.resolve();
  private state: EventState = { consents: [], settings: {}, isleLookCalls: [] };

  constructor(dataDir: string, code: string) {
    const scope = createHash('sha256').update(code).digest('hex').slice(0, 24);
    this.path = join(dataDir, 'fishbowltown-events-' + scope + '.json');
  }

  async load(): Promise<void> {
    let text: string;
    try { text = await readFile(this.path, 'utf8'); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
      throw error;
    }
    const value: unknown = JSON.parse(text);
    if (!record(value) || !Array.isArray(value.consents)) throw new Error('Invalid fishbowl state');
    const pendingPhoneEvents = Number.isSafeInteger(value.pendingPhoneEvents) && Number(value.pendingPhoneEvents) >= 0
      ? Math.min(10_000, Number(value.pendingPhoneEvents)) : 0;
    this.state = {
      after: typeof value.after === 'string' ? value.after : undefined,
      consents: value.consents.map(consentFrom).filter((item): item is Consent => Boolean(item)),
      townReports: Array.isArray(value.townReports)
        ? value.townReports.map(townReportFrom).filter((item): item is TownReport => Boolean(item)).slice(0, MAX_TOWN_REPORTS)
        : [],
      announcedReportIds: (Array.isArray(value.announcedReportIds) ? value.announcedReportIds : [value.lastLookNoticeId])
        .map(identifier).filter((id): id is string => id !== undefined).slice(-MAX_ANNOUNCED_REPORTS),
      pendingPhoneEvents,
      phoneEventSequence: Number.isSafeInteger(value.phoneEventSequence)
        ? Math.max(pendingPhoneEvents, Number(value.phoneEventSequence)) : pendingPhoneEvents,
      phonePendingSince: typeof value.phonePendingSince === 'number' && Number.isFinite(value.phonePendingSince)
        ? value.phonePendingSince : undefined,
      isleLookCalls: Array.isArray(value.isleLookCalls)
        ? value.isleLookCalls.filter((at): at is number => typeof at === 'number' && Number.isFinite(at) && at > Date.now() - 3_600_000)
        : [],
      lastAgencyAt: typeof value.lastAgencyAt === 'number' && Number.isFinite(value.lastAgencyAt) ? value.lastAgencyAt : undefined,
      nextWakeAt: typeof value.nextWakeAt === 'number' && Number.isFinite(value.nextWakeAt) ? value.nextWakeAt : undefined,
      nextWakeMinutes: Number.isInteger(value.nextWakeMinutes) && Number(value.nextWakeMinutes) >= 5 && Number(value.nextWakeMinutes) <= 480
        ? Number(value.nextWakeMinutes) : undefined,
      nextWakeMode: value.nextWakeMode === 'ai' || value.nextWakeMode === 'fixed' || value.nextWakeMode === 'isle'
        ? value.nextWakeMode : undefined,
      gameMatches: Array.isArray(value.gameMatches) ? value.gameMatches.flatMap((item) =>
        record(item) && typeof item.date === 'string' && /^\d{4}-\d{2}-\d{2}$/u.test(item.date) && doorRunId(item.id)
          ? [{ date: item.date, id: item.id }] : []) : undefined,
      doorRounds: Array.isArray(value.doorRounds) ? value.doorRounds.map(doorRoundFrom)
        .filter((item): item is DoorRound => item !== undefined).slice(0, MAX_DOOR_ROUNDS) : undefined,
      settings: record(value.settings) ? {
        autoWakeMinutes: value.settings.autoWakeMinutes === null || Number.isInteger(value.settings.autoWakeMinutes)
          ? value.settings.autoWakeMinutes as number | null : undefined,
        manualWakeMinutes: Number.isInteger(value.settings.manualWakeMinutes)
          ? Math.max(5, Math.min(60, value.settings.manualWakeMinutes as number)) : undefined,
        jingyuPerDay: Number.isSafeInteger(value.settings.jingyuPerDay) && Number(value.settings.jingyuPerDay) >= 1
          ? Number(value.settings.jingyuPerDay) : undefined,
        phoneNotifyMode: value.settings.phoneNotifyMode === 'realtime' || value.settings.phoneNotifyMode === 'digest'
          || value.settings.phoneNotifyMode === 'manual' ? value.settings.phoneNotifyMode : undefined,
        phoneDigestMinutes: Number.isInteger(value.settings.phoneDigestMinutes)
          ? Math.max(1, Math.min(60, value.settings.phoneDigestMinutes as number)) : undefined,
        turnPrompt: typeof value.settings.turnPrompt === 'string' ? value.settings.turnPrompt.slice(0, 4_000) : undefined,
        dailyGameMatches: Number.isSafeInteger(value.settings.dailyGameMatches) && Number(value.settings.dailyGameMatches) >= 0
          ? Number(value.settings.dailyGameMatches) : undefined,
      } : {},
    };
  }

  get current(): Readonly<EventState> { return this.state; }

  saveDoorRounds(rounds: DoorRound[]): Promise<void> {
    return this.update((state) => {
      const entries = new Map(state.doorRounds?.map((round) => [round.turnId, round]));
      for (const round of rounds) {
        const previous = entries.get(round.turnId);
        entries.set(round.turnId, { ...previous, ...round,
          matchId: previous?.matchId ?? round.matchId,
          receivedAt: previous?.receivedAt ?? round.receivedAt });
      }
      return { ...state, doorRounds: [...entries.values()].sort((a, b) => b.receivedAt - a.receivedAt).slice(0, MAX_DOOR_ROUNDS) };
    });
  }

  update(change: (latest: Readonly<EventState>) => EventState): Promise<void> {
    const write = this.pending.then(async () => {
      const next = change(this.state);
      const temp = this.path + '.tmp';
      await writeFile(temp, JSON.stringify(next), { mode: 0o600 });
      await rename(temp, this.path);
      this.state = next;
    });
    this.pending = write.catch(() => {});
    return write;
  }
}

export function eventConsent(value: unknown): Consent | undefined {
  if (!record(value) || value.kind !== 'heart_consent' || !record(value.data)) return;
  const { data } = value;
  const other = record(data.with) ? data.with : undefined;
  return consentFrom({
    id: value.id,
    with: other ? other.fish_id ?? other.id : data.with ?? data.fish_id,
    round: data.round,
    name: other?.name ?? data.with_name ?? data.name,
  });
}

