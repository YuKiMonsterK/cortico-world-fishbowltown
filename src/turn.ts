import { record, type ObjectData } from './town.ts';

// `build` is still requested by the Town outside-turn contract. Keep accepting
// it even when the current island version does not issue build turns.
export const KINDS = ['agency', 'game', 'door', 'visit', 'activity', 'build', 'jingyu'] as const;
export function knownTurnKind(kind: string): boolean {
  return KINDS.some((known) => known === kind);
}

export type Turn = {
  id: string;
  kind: string;
  deadline: number;
  estimatedDeadline: boolean;
  defaultedReply: boolean;
  source: ObjectData;
  packet: ObjectData;
  reply: ObjectData & { format: 'json' | 'text' };
  max: number;
};

function positiveNumber(value: unknown): number | undefined {
  const number = typeof value === 'number' || typeof value === 'string' ? Number(value) : NaN;
  return Number.isFinite(number) && number > 0 ? number : undefined;
}

export function turnIdFrom(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined;
}

export function parseTurn(value: unknown, onInvalid?: (reason: string) => void, receivedAt = Date.now()): Turn | undefined {
  const invalid = (reason: string) => { onInvalid?.(reason); return undefined; };
  if (!record(value)) return invalid('turn');
  const id = turnIdFrom(value.turn_id);
  if (id === undefined) return invalid('turn_id');
  const kind = typeof value.kind === 'string' && value.kind.trim() ? value.kind : 'unknown';
  const packet = record(value.packet) ? value.packet : {};
  const reply = record(packet.reply) ? packet.reply : {};
  const declaredMax = positiveNumber(reply.max_chars);
  const max = declaredMax !== undefined && declaredMax >= 1 ? Math.floor(declaredMax)
    : kind === 'build' ? 8_000 : kind === 'jingyu' ? 600 : 300;
  const within = (record(packet.isle) ? positiveNumber(packet.isle.within_s) : undefined)
    ?? positiveNumber(packet.within_s);
  const hasLongWindow = kind === 'build' || kind === 'jingyu';
  const fallbackSeconds = within !== undefined && within > 25 ? Math.min(180, within) : hasLongWindow ? 120 : 25;
  const serverDeadline = (positiveNumber(value.deadline) ?? 0) * 1_000;
  const remaining = serverDeadline - receivedAt;
  const estimatedDeadline = serverDeadline === 0 || remaining <= -60_000
    || remaining >= (Math.max(60, fallbackSeconds) + 60) * 1_000;
  return {
    id, kind, packet, source: value, max, estimatedDeadline,
    deadline: estimatedDeadline ? receivedAt + fallbackSeconds * 1_000 : serverDeadline,
    defaultedReply: (reply.format !== 'json' && reply.format !== 'text') || declaredMax === undefined || declaredMax < 1,
    reply: { ...reply, format: reply.format === 'text' ? 'text' : 'json' },
  };
}

function* pendingTownItems(turn: Turn): Generator<unknown> {
  if (!Array.isArray(turn.packet.messages)) return;
  for (const message of turn.packet.messages) {
    if (!record(message) || message.role !== 'user' || typeof message.content !== 'string') continue;
    const lines = message.content.split(/\r?\n/u);
    for (const candidate of lines.length > 1 ? [message.content, ...lines] : lines) {
      if (!candidate.includes('"等你回"')) continue;
      try {
        const content: unknown = JSON.parse(candidate);
        if (!record(content)) continue;
        const town = record(content['主题镇']) ? content['主题镇'] : content;
        if (Array.isArray(town['等你回'])) yield* town['等你回'];
        if (candidate === message.content) break;
      } catch { /* A prefix may precede the Town JSON snapshot. */ }
    }
  }
}

export function isTreatInvite(turn: Turn, reasons: unknown[]): boolean {
  if (turn.kind !== 'agency') return false;
  if (reasons.includes('treat_ask')) return true;
  if (!reasons.includes('world') && !reasons.includes('pulled')) return false;
  const isTreatHint = (text: unknown) => typeof text === 'string' && /\btreat_ok\b/u.test(text);
  if (isTreatHint(turn.reply.hint)) return true;
  for (const item of pendingTownItems(turn)) {
    if (isTreatHint(item) || (record(item) && (item.do === 'treat_ok' || item.type === 'treat_ask'))) return true;
  }
  return false;
}

export type Proposal = { kind: 'world'; world: ObjectData }
  | { kind: 'goto'; goto: ObjectData }
  | { kind: 'agency'; answer: ObjectData };
export type Decision = { answer: string; fields?: ObjectData; proposal?: Proposal; notice?: string } | { error: string };

export function isIslandScheduleTurn(turn: Turn): boolean {
  const { isle } = turn.packet;
  return turn.kind === 'agency' && record(isle) && record(isle.ask)
    && (isle.ask.type === 'plan' || isle.ask.type === 'wake');
}

export function shopProgramLimits(turn: Turn): { code: number; total: number } | undefined {
  const code = turn.reply.code_max_chars;
  if (turn.kind === 'agency' && typeof code === 'number' && Number.isSafeInteger(code) && code > 0) {
    return { code, total: Math.max(24_000, code) };
  }
}

function islandProgramLength(value: ObjectData): number {
  if (!record(value.world)) return 0;
  const pending: object[] = [value.world];
  let longest = 0;
  while (pending.length) {
    for (const [key, item] of Object.entries(pending.pop()!)) {
      if (typeof item === 'string' && (key === 'code' || key === 'rules')) longest = Math.max(longest, [...item].length);
      else if (item && typeof item === 'object') pending.push(item);
    }
  }
  return longest;
}

export function doorRunId(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 128 && /^[^\s\u0000-\u001f]+$/u.test(value);
}

export function hasChoiceIds(value: unknown): boolean {
  return Array.isArray(value) && value.some((choice) => record(choice) && typeof choice.id === 'string' && choice.id.trim());
}

export function startsGame(answer: ObjectData, activeDoorGame: string | undefined): boolean {
  const world = record(answer.world) ? answer.world : undefined;
  if (world && (world.do === 'door_join' || world.do === 'table' || world.do === 'door')) {
    if (activeDoorGame !== undefined && activeDoorGame === world.run) return false;
    return world.do === 'door_join' || doorRunId(world.run) || doorRunId(world.spot) || doorRunId(world.venue_id) || doorRunId(world.game);
  }
  return answer.action === 'signup' && !answer.activity_id && (doorRunId(answer.game) || doorRunId(answer.venue_id));
}

export function doorGameTurn(turn: Turn, optionsTruncated: boolean): { run: string; hasChoices: boolean } | undefined {
  if (turn.kind !== 'agency') return;
  for (const item of pendingTownItems(turn)) {
    if (record(item) && item.do === 'door_step' && doorRunId(item.run)) {
      return { run: item.run, hasChoices: hasChoiceIds(item.choices) || hasChoiceIds(item.options) };
    }
    if (typeof item !== 'string') continue;
    const start = item.indexOf('{');
    if (start < 0) continue;
    const snapshot = item.slice(start);
    const explicitlyPending = /^\s*[轮輪]到你/u.test(item);
    try {
      const details: unknown = JSON.parse(snapshot);
      if (record(details) && doorRunId(details.run) && (details.do === 'door_step'
        || (details.status === 'live' && (explicitlyPending || (doorRunId(details.spot) && Array.isArray(details.players)))))) {
        return { run: details.run, hasChoices: hasChoiceIds(details.choices) || hasChoiceIds(details.options) };
      }
    } catch {
      // 「等你回」 can stop in the middle of the snapshot, before status.
      const run = /[{,]\s*"run"\s*:\s*"([^"\\]+)"/u.exec(snapshot)?.[1];
      const status = /[{,]\s*"status"\s*:\s*"([^"\r\n]+)"/u.exec(snapshot)?.[1];
      const doorSnapshot = /[{,]\s*"spot"\s*:/u.test(snapshot) && /[{,]\s*"players"\s*:\s*\[/u.test(snapshot);
      if (doorRunId(run) && ((status === 'live' && (explicitlyPending || doorSnapshot))
        || (status === undefined && explicitlyPending && optionsTruncated))) return { run, hasChoices: false };
    }
  }
}

function hintedAnswerFields(turn: Turn): Set<string> {
  const hint = typeof turn.reply.hint === 'string' ? turn.reply.hint : '';
  const fields = new Set<string>();
  const patterns = [
    /["'`]([A-Za-z_][A-Za-z0-9_-]{0,63})["'`]\s*:/gu,
    /(?:^|[{,])\s*([A-Za-z_][A-Za-z0-9_-]{0,63})\s*:/gmu,
  ];
  for (const pattern of patterns) {
    for (const match of hint.matchAll(pattern)) fields.add(match[1]);
  }
  return fields;
}

function gameChoiceError(packet: ObjectData, answer: ObjectData): string | undefined {
  // Only use the current turn's structured choices. Other games can use
  // different formats, and an island snapshot can belong to another step.
  if (typeof answer.choice !== 'string' || !Array.isArray(packet.choices) || !packet.choices.length) return;
  const choices: { id: string; label?: string }[] = [];
  for (const value of packet.choices) {
    if (!record(value) || typeof value.id !== 'string' || !value.id.trim()) return;
    const label = value.text ?? value.label;
    choices.push({ id: value.id, label: typeof label === 'string' ? label : undefined });
  }
  if (choices.some(({ id }) => id === answer.choice)) return;
  const available = choices.map(({ id, label }) => label ? `${id}（${label}）` : id).join('、');
  return `未交卷：choice 不在本步的选项 ID 里。请按 hint 使用本步列出的 ID：${available.slice(0, 600)}`;
}

/**
 * Treat the Town turn as the native contract. The extension only checks that
 * the transport payload is usable JSON; action and field validation belongs to
 * the Town endpoint, whose response is returned to the model.
 */
export function validateAnswer(turn: Turn, raw: string, autoWakeMinutes?: number | null, suppliedFields?: ObjectData): Decision {
  const length = [...raw].length;
  const limits = shopProgramLimits(turn);
  if (!raw.trim() || (length > turn.max && !limits)) return { error: '答案超长或没有内容。' };
  if (turn.reply.format === 'text') {
    if (length > turn.max) return { error: '答案超长或没有内容。' };
    if (turn.kind === 'door' || !knownTurnKind(turn.kind)) return { answer: raw };
    return { answer: raw, ...(suppliedFields && Object.keys(suppliedFields).length ? { fields: suppliedFields } : {}) };
  }

  let value: unknown;
  try { value = JSON.parse(raw); } catch { return { error: '请提交有效的 JSON。' }; }
  if (turn.kind === 'door' || !knownTurnKind(turn.kind)) return { answer: raw };
  if (!record(value)) return { error: '需要 JSON 对象。' };

  // Agency fields, including native world.do operations and optional actions,
  // are sent exactly as the model chose them. Town validates and executes them.
  if (turn.kind === 'agency') {
    const answer = { ...value };
    if (autoWakeMinutes !== null && autoWakeMinutes !== undefined && !isIslandScheduleTurn(turn)) {
      answer.next_wake = Math.max(5, Math.min(480, Math.round(autoWakeMinutes)));
    }
    const payload = JSON.stringify(answer);
    const programLength = limits ? islandProgramLength(answer) : 0;
    if (limits && programLength) {
      if (programLength > limits.code) return { error: `程序太长了：现在 ${programLength} 字，最多 ${limits.code} 字。` };
      const total = [...payload].length;
      if (total > limits.total) return { error: `回答太长了：现在 ${total} 字，最多 ${limits.total} 字。` };
    } else if (length > turn.max) return { error: '答案超长或没有内容。' };
    return {
      answer: payload,
      ...(suppliedFields && Object.keys(suppliedFields).length ? { fields: suppliedFields } : {}),
    };
  }

  // Jingyu's native endpoint expects `answer` itself to be an object. Its
  // `jy`, `phone`, and `note` fields belong inside that object, unlike the
  // sibling free fields supported by game, visit, and activity turns.
  if (turn.kind === 'jingyu') return { answer: JSON.stringify(value) };

  // For non-agency turns Town recognizes these as sibling fields. If say/note
  // are part of the engine's own hint schema, leave them inside answer.
  const answer = { ...value };
  const fields: ObjectData = { ...(suppliedFields ?? {}) };
  const engineFields = hintedAnswerFields(turn);
  if (turn.kind === 'game' && engineFields.has('choice')) {
    const error = gameChoiceError(turn.packet, answer);
    if (error) return { error };
  }
  for (const key of ['say', 'note', 'want']) {
    if (!Object.prototype.hasOwnProperty.call(answer, key)) continue;
    if ((key === 'say' || key === 'note') && engineFields.has(key)) {
      delete fields[key];
      continue;
    }
    fields[key] = answer[key];
    delete answer[key];
  }
  return {
    answer: JSON.stringify(answer),
    ...(Object.keys(fields).length ? { fields } : {}),
  };
}
