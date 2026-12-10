import { describeTools, type WorldDefinition } from 'cortico/world.ts';
import { DEFAULTS, type Config } from './config.ts';
import { APPEARANCE, FishbowlWorld, LOOK, NOTICE_EVENT, RECORDS, SUBMIT, SUMMARY_EVENT, TURN_EVENT } from './world.ts';

export const FISHBOWL: WorldDefinition<Config> = {
  id: 'fishbowltown',
  label: '鱼缸岛（第三方接入）',
  defaults: () => ({ ...DEFAULTS }),
  create: (ctx) => new FishbowlWorld(ctx.dataDir, undefined, {
    get: (name) => ctx.secret(name),
    store: (name, value) => ctx.storeSecret(name, value),
  }),
  describe: {
    tools: describeTools([SUBMIT, LOOK, APPEARANCE, RECORDS], {
      [SUBMIT.name]: '提交一个仍有效的鱼缸回合答案。',
      [LOOK.name]: '只读查询岛上信息或操作指南。',
      [APPEARANCE.name]: '按名字或鱼号查公开外观，需要时附上一张立绘。',
      [RECORDS.name]: '只读查询鲸遇、最近回执、店账、花费、串门、战绩、门后比赛记录、小镇回报、相册、一周记录、房间礼物或岛上近况。',
    }),
    // Turn delivery can use `preempt` or `flush` according to the packet and pending competitions.
    events: [
      { type: TURN_EVENT, description: '鱼缸岛送来一个等待她回答的回合。' },
      { type: NOTICE_EVENT, trigger: 'flush', description: '小镇送来需要及时知道的个人通知或已确认结果。' },
      { type: SUMMARY_EVENT, trigger: 'piggyback', description: '小镇的一般个人通知随下一次会话合并送达。' },
    ],
  },
};
