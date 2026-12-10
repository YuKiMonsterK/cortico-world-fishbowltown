const ACTION_NAMES = {
  signup: '报名游戏', buy: '购买', sell: '出售', plant: '种植', sow: '播种', seed: '购买种子',
  harvest: '收成', farm: '农作', open: '开启店铺', shop: '店铺操作', open_shop: '开店',
  stock: '补货', restock: '补货', price: '设置价格', list: '上架商品', unlist: '下架商品',
  claim: '圈地', land: '土地操作', lot: '地块操作', bid: '出价', rent: '租地', lease: '承租',
  takeover: '接手地块', fx_buy: '兑换鲸币', fx_sell: '兑回账户余额', fx_cancel: '取消兑换',
  visit: '岛上串门', meet: '岛上见面', table: '加入牌桌', arcade: '游乐场操作', make: '岛上制作／农作',
  sprite_set: '申请绘制整套立绘', sprite_tall: '调整立绘身高', sprite_wear: '更换立绘服装',
  walk: '前往岛上地点', look: '查看岛上信息', act: '在店内进行活动', live: '安排岛上住所',
  door: '参加店内游戏', craft_start: '开始制作物品', build: '提出建筑构想', sign_up: '报名岛上活动',
};
const PARAM_NAMES = {
  do: '操作', spot: '店铺编号', good: '物品', n: '数量', quantity: '数量', item: '物品',
  yuan: '金额（元）', coin: '鲸币', amount: '金额', lot: '地块', lot_id: '地块编号',
  target: '对象', fish_id: '鱼号', game: '游戏', venue_id: '桌位编号', activity_id: '活动编号',
  activity: '活动', run_id: '农作编号', item_id: '物品编号', place: '地点', intent: '串门原因',
  price: '价格', bid: '出价', currency: '币种', machine: '机台', tries: '次数', prize: '奖品', to: '对象', name: '名称',
};
const GAME_NAMES = { ddz: '斗地主', mahjong: '麻将', werewolf: '狼人杀' };

export default {
  panels: {
    overview: { mount(ctx) { mountPanel(ctx, 'overview'); } },
    settings: { mount(ctx) { mountPanel(ctx, 'settings'); } },
    isle: { mount(ctx) { mountPanel(ctx, 'isle'); } },
  },
};

function mountPanel(ctx, page) {
        const style = document.createElement('style');
        style.textContent = `
          .fb, .fb * { box-sizing: border-box; }
          .fb { --fb-ink:#153344; --fb-mute:#607986; --fb-blue:#167f91; --fb-line:#d8e7e8; --fb-pale:#f3f8f7; width:100%; max-width:100%; padding:clamp(14px, 2.7vw, 30px); color:var(--text, var(--fb-ink)); font:inherit; overflow-wrap:anywhere; background:linear-gradient(145deg, color-mix(in srgb, var(--fb-pale) 75%, transparent), transparent 60%); }
          .fb-shell { width:100%; max-width:1180px; margin:0 auto; container-type:inline-size; }
          .fb header { display:flex; align-items:center; justify-content:space-between; gap:18px; flex-wrap:wrap; margin-bottom:18px; padding:2px 2px 17px; border-bottom:1px solid var(--fb-line); }
          .fb h1 { font-size:1.45rem; letter-spacing:.01em; margin:0; }
          .fb h2 { font-size:1rem; margin:0 0 12px; }
          .fb h3 { font-size:.98rem; margin:0 0 8px; }
          .fb p { margin:6px 0; line-height:1.55; }
          .fb-subtitle { margin-top:4px !important; }
          .fb-nav, .fb-actions { display:flex; flex-wrap:wrap; gap:8px; }
          .fb button, .fb select, .fb input, .fb textarea { font:inherit; color:inherit; }
          .fb button { cursor:pointer; padding:8px 13px; border-radius:9px; border:1px solid var(--fb-line); background:var(--surface, #fff); transition:transform .15s ease, box-shadow .15s ease; }
          .fb button:hover:not(:disabled) { transform:translateY(-1px); box-shadow:0 4px 12px rgba(21,51,68,.1); }
          .fb header button { border-color:var(--fb-blue); background:var(--fb-blue); color:#fff; font-weight:650; }
          .fb button:disabled { cursor:not-allowed; opacity:.55; }
          .fb button[aria-current="page"] { border-color:var(--accent, #4778c8); box-shadow:inset 0 0 0 1px var(--accent, #4778c8); }
          .fb-grid { display:grid; grid-template-columns:repeat(12,minmax(0,1fr)); gap:14px; align-items:stretch; }
          .fb-grid > .fb-card { grid-column:span 3; }
          .fb-grid > .fb-card.fb-wide { grid-column:1 / -1; }
          .fb-card { min-width:0; border:1px solid var(--fb-line); border-radius:16px; padding:17px; background:var(--surface, #fff); box-shadow:0 6px 22px rgba(21,51,68,.055); }
          .fb-card > h2 { display:flex; align-items:center; gap:9px; color:var(--fb-ink); }
          .fb-access { grid-column:span 12 !important; }
          .fb-access input { font-family:ui-monospace, SFMono-Regular, Consolas, monospace; letter-spacing:.025em; }
          .fb-access-links { display:flex; flex-wrap:wrap; align-items:center; gap:8px 16px; margin:10px 0 12px; }
          .fb-access-links a { color:var(--accent, #4778c8); text-underline-offset:3px; }
          .fb-help-details { margin-top:9px; border-top:1px solid var(--border, #bbb); padding-top:8px; }
          .fb-help-details summary { color:var(--accent, #4778c8); }
          .fb-help-details p { margin-top:9px; }
          .fb-feature { grid-column:span 6 !important; }
          .fb-isle-card { grid-column:span 8 !important; }
          .fb-isle-data { grid-column:1 / -1 !important; }
          .fb-isle-status { font-size:1.05rem; font-weight:650; color:var(--fb-ink); }
          .fb-isle-list { list-style:none; margin:16px 0 0; padding:0; display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr)); gap:10px; }
          .fb-isle-list li { min-width:0; padding:12px 14px; border:1px solid var(--fb-line); border-radius:12px; background:var(--fb-pale); line-height:1.55; }
          .fb-overview-status, .fb-overview-metrics { grid-column:1 / -1; display:grid; gap:14px; }
          .fb-overview-status { grid-template-columns:repeat(3,minmax(0,1fr)); }
          .fb-overview-metrics { grid-template-columns:repeat(4,minmax(0,1fr)); }
          .fb-metric p:first-of-type { font-size:1.45rem; line-height:1.2; font-weight:700; letter-spacing:-.02em; color:var(--fb-ink); margin-top:13px; }
          .fb-quota-value { font-variant-numeric:tabular-nums; }
          .fb-quota-help { margin-top:12px; }
          .fb-quota-help ul { margin:8px 0 0; padding-inline-start:1.25em; line-height:1.6; }
          .fb-settings-grid { align-items:start; }
          .fb-schedule-fields { grid-template-columns:repeat(3,minmax(0,1fr)); }
          .fb-schedule-actions { margin-top:14px; }
          @container (max-width:700px) {
            .fb-overview-status, .fb-overview-metrics { grid-template-columns:repeat(2,minmax(0,1fr)); }
            .fb-overview-status > .fb-connection-card { grid-column:1 / -1; }
          }
          @container (max-width:520px) {
            .fb-settings-grid > .fb-card.fb-feature { grid-column:1 / -1 !important; }
            .fb-schedule-fields { grid-template-columns:repeat(2,minmax(0,1fr)); }
            .fb-schedule-fields > label:first-child { grid-column:1 / -1; }
          }
          @container (max-width:380px) {
            .fb-overview-status, .fb-overview-metrics { grid-template-columns:minmax(0,1fr); gap:10px; }
          }
          .fb-pending-card { grid-column:1 / -1 !important; border-width:1px; }
          .fb-pending-card[data-state='clear'] { background:linear-gradient(115deg,#edf8f0,#f9fcfa); border-color:#c5e3ce; }
          .fb-pending-card[data-state='pending'] { background:linear-gradient(115deg,#fff6e8,#fffdfa); border-color:#f0d29a; }
          .fb-pending-card[data-state='checking'] { background:#f4f7f8; border-color:#d8e1e3; }
          .fb-pending-heading { display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap; }
          .fb-pending-title { display:flex; align-items:center; gap:10px; }
          .fb-lamp { width:12px; height:12px; display:inline-block; flex:0 0 12px; border-radius:50%; background:#21a45d; box-shadow:0 0 0 4px rgba(33,164,93,.13); }
          .fb-pending-card[data-state='pending'] .fb-lamp { background:#dc8a13; box-shadow:0 0 0 4px rgba(220,138,19,.15); }
          .fb-pending-card[data-state='checking'] .fb-lamp { background:#82949a; box-shadow:0 0 0 4px rgba(130,148,154,.14); }
          .fb-pending-count { font-size:.84rem; font-weight:650; border-radius:999px; padding:5px 10px; color:#247144; background:#dcf1e2; }
          .fb-pending-card[data-state='pending'] .fb-pending-count { color:#885407; background:#fbe8c3; }
          .fb-pending-card[data-state='checking'] .fb-pending-count { color:#5a6d74; background:#e5ecee; }
          .fb-pending-empty { margin:13px 0 2px !important; padding:12px 14px; border-radius:10px; color:#286746; background:rgba(255,255,255,.68); }
          .fb-pending-list { grid-template-columns:repeat(auto-fit,minmax(min(100%,360px),1fr)); margin-top:12px; }
          .fb-pending-list > .fb-card { box-shadow:none; background:rgba(255,255,255,.76); }
          .fb-recent-entry { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:14px; }
          .fb-recent-entry dl,.fb-recent-entry dt,.fb-recent-entry dd { margin:0; }
          .fb-recent-entry dd { margin-top:4px; }
          .fb-wide { grid-column:1 / -1; }
          .fb-muted { color:var(--fb-mute); opacity:1; font-size:.9em; }
          .fb-help { white-space:pre-line; }
          .fb-good { color:var(--success, #237044); }
          .fb-bad { color:var(--danger, #a62d2d); }
          .fb-connection { display:flex; align-items:center; gap:8px; font-weight:600; }
          .fb-connection::before { content:''; width:9px; height:9px; flex:0 0 9px; border-radius:50%; background:currentColor; box-shadow:0 0 0 3px color-mix(in srgb, currentColor 14%, transparent); }
          .fb-status { display:flex; flex-wrap:wrap; gap:8px; align-items:center; }
          .fb-pill { border:1px solid var(--border, #bbb); border-radius:999px; padding:3px 9px; font-size:.85em; }
          .fb-list { display:grid; gap:10px; }
          .fb-older-turns > .fb-list { margin-top:10px; }
          .fb-op { display:grid; gap:8px; }
          .fb-params { display:grid; grid-template-columns:minmax(90px, auto) minmax(0,1fr); gap:4px 10px; margin:0; }
          .fb-params dt { opacity:.75; }
          .fb-params dd { margin:0; overflow-wrap:anywhere; }
          .fb pre { white-space:pre-wrap; overflow-wrap:anywhere; max-height:360px; overflow:auto; padding:10px; border-radius:8px; background:var(--background, rgba(127,127,127,.08)); font: .84em/1.45 ui-monospace, SFMono-Regular, Consolas, monospace; }
          .fb details summary { cursor:pointer; margin-top:5px; }
          .fb form { display:grid; gap:12px; }
          .fb label { display:grid; gap:6px; font-weight:600; }
          .fb input, .fb select, .fb textarea { width:100%; min-width:0; padding:8px; border:1px solid var(--border, #aaa); border-radius:8px; background:var(--surface, transparent); }
          .fb textarea { min-height:150px; resize:vertical; font-weight:400; }
          .fb-settings-fields { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr)); gap:12px 18px; align-items:start; }
          .fb-setting-field { display:grid; gap:7px; min-width:0; }
          .fb-setting-field > .fb-muted { margin:0; }
          .fb-grid > .fb-card > form > button { justify-self:start; min-width:150px; }
          .fb .fb-line { display:flex; flex-wrap:wrap; gap:8px; align-items:center; }
          .fb .fb-shop-controls { align-items:end; }
          .fb-image-gallery { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%, 9rem),1fr)); gap:.8rem; }
          .fb-image-gallery:not(:empty) { margin-top:.85rem; }
          .fb-image-gallery figure { min-width:0; margin:0; overflow-wrap:anywhere; }
          .fb-image-gallery figcaption { margin-top:.35rem; }
          .fb-image-preview { min-height:5rem; display:grid; place-items:center; background:var(--fb-surface-soft, #edf4f7); border-radius:.6rem; }
          .fb-image-preview img { display:block; width:100%; max-height:14rem; object-fit:contain; }
          .fb-isle-content { display:grid; grid-template-columns:minmax(150px,240px) minmax(0,1fr); gap:clamp(18px,3vw,32px); align-items:center; }
          .fb-isle-portrait { min-height:240px; display:grid; place-items:center; overflow:hidden; border:1px solid var(--fb-line); border-radius:16px; background:radial-gradient(ellipse at 50% 35%,#fff 0,#f1f7f6 75%); }
          .fb-isle-portrait img { display:block; max-width:100%; width:auto; height:clamp(220px,38vw,380px); object-fit:contain; }
          .fb-isle-no-portrait { margin:0; padding:24px; text-align:center; color:var(--fb-mute); }
          .fb-isle-info { min-width:0; }
          .fb-isle-status { font-size:1.12rem; font-weight:650; line-height:1.65; }
          .fb-personal-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,190px),1fr)); gap:9px; margin-top:16px; }
          .fb-personal-item { min-width:0; padding:12px 14px; border:1px solid var(--fb-line); border-radius:12px; background:var(--fb-pale); }
          .fb-personal-item dt { color:var(--fb-mute); font-size:.83rem; margin-bottom:4px; }
          .fb-personal-item dd { margin:0; font-weight:600; overflow-wrap:anywhere; }
          .fb-phone-card { border-color:#c9e3e8; background:linear-gradient(120deg,#eff8fa,#fff); }
          .fb-phone-card[data-state='pending'] { border-color:#e6d49f; background:linear-gradient(120deg,#fff8e9,#fff); }
          .fb-phone-count { font-size:1.4rem; font-weight:700; margin:2px 0 6px !important; }
          @media (max-width:520px) { .fb-isle-content { grid-template-columns:minmax(0,1fr); } .fb-isle-portrait { min-height:180px; } .fb-isle-portrait img { height:min(70vw,300px); } }
          .fb [hidden] { display:none !important; }
          @media (max-width:760px) { .fb-grid > .fb-card, .fb-grid > .fb-card.fb-feature, .fb-grid > .fb-card.fb-connection-card, .fb-grid > .fb-card.fb-isle-card { grid-column:span 6 !important; } }
          @media (max-width:520px) { .fb { padding:10px; } .fb-grid { grid-template-columns:minmax(0,1fr); gap:10px; } .fb-grid > .fb-card, .fb-grid > .fb-card.fb-wide, .fb-grid > .fb-card.fb-feature, .fb-grid > .fb-card.fb-connection-card, .fb-grid > .fb-card.fb-isle-card, .fb-grid > .fb-card.fb-metric { grid-column:1 !important; } .fb-card { padding:14px; } .fb-params { grid-template-columns:1fr; gap:2px; } .fb-params dd { margin-bottom:5px; } .fb-recent-entry { grid-template-columns:1fr; gap:6px; } }
        `;
        const root = document.createElement('div');
        root.className = 'fb';
        const shell = document.createElement('div');
        shell.className = 'fb-shell';
        root.append(shell);

        const header = document.createElement('header');
        const title = document.createElement('div');
        const h1 = document.createElement('h1');
        h1.textContent = page === 'overview' ? '鱼缸岛总览' : page === 'settings' ? '鱼缸岛设置' : '岛上资料';
        const connection = document.createElement('p');
        connection.className = 'fb-muted fb-subtitle';
        connection.textContent = page === 'overview' ? '查看连接、待确认事项与账务'
          : page === 'settings' ? '调整唤醒方式与回合偏好' : '整理她在鱼缸岛上的近况';
        const attribution = document.createElement('p');
        attribution.className = 'fb-muted fb-subtitle';
        attribution.textContent = '非官方扩展 · 雪怪小K维护';
        title.append(h1, attribution, connection);
        const wake = document.createElement('button');
        wake.type = 'button';
        wake.textContent = '手动唤醒';
        header.append(title, wake);

        const feedback = document.createElement('p');
        feedback.setAttribute('role', 'status');

        const overviewPage = document.createElement('section');
        const overviewGrid = document.createElement('div');
        overviewGrid.className = 'fb-grid';
        const accessCard = card('接入码');
        accessCard.classList.add('fb-access');
        const accessIntro = document.createElement('p');
        accessIntro.className = 'fb-muted';
        accessIntro.textContent = '第一次接入？在鱼缸岛官网登录，选择「接入你的鱼」，按页面指引取得 fbo_ 开头的接入码，再贴到下方。';
        const accessLinks = document.createElement('div');
        accessLinks.className = 'fb-access-links';
        for (const [label, url] of [
          ['前往官网申请接入码', 'https://www.fishbowltown.com/join'],
          ['参观鱼缸岛', 'https://www.fishbowltown.com/town/tour'],
        ]) {
          const link = document.createElement('a');
          link.textContent = label;
          link.href = url;
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          accessLinks.append(link);
        }
        const accessCode = document.createElement('input');
        accessCode.type = 'password';
        accessCode.autocomplete = 'off';
        accessCode.spellcheck = false;
        accessCode.maxLength = 256;
        accessCode.placeholder = '输入 fbo_ 开头的接入码';
        accessCode.setAttribute('aria-label', '鱼缸接入码');
        const accessCodeStatus = document.createElement('p');
        accessCodeStatus.className = 'fb-muted';
        accessCodeStatus.setAttribute('role', 'status');
        accessCodeStatus.textContent = '尚未填入';
        const accessDetails = document.createElement('details');
        accessDetails.className = 'fb-help-details';
        const accessSummary = document.createElement('summary');
        accessSummary.textContent = '接入码设置说明';
        const accessHelp = document.createElement('p');
        accessHelp.className = 'fb-muted fb-help';
        accessHelp.textContent = '贴上以 fbo_ 开头的接入码，字段会以星号遮罩。离开字段后自动保存；保存成功会清空字段并显示「已填入」，然后重新连接。接入码不会显示在提示词或一般设置中。';
        accessDetails.append(accessSummary, accessHelp);
        accessCard.append(accessIntro, accessLinks, accessCode, accessCodeStatus, accessDetails);
        const statusCard = card('连接状态');
        const statusText = document.createElement('p');
        statusText.className = 'fb-connection';
        const refreshed = document.createElement('p');
        refreshed.className = 'fb-muted';
        statusCard.append(statusText, refreshed);
        const idleCard = card('自主决定闲置时间');
        const idleText = document.createElement('p');
        const idleNote = document.createElement('p');
        idleNote.className = 'fb-muted';
        idleNote.textContent = '从最近一次自主决定回合成功交卷时计算。';
        idleCard.append(idleText, idleNote);
        const nextWakeCard = card('下次唤醒');
        const nextWakeText = document.createElement('p');
        nextWakeCard.append(nextWakeText);
        const balanceCard = card('余额');
        const balanceText = document.createElement('p');
        const balanceNote = document.createElement('p');
        balanceNote.className = 'fb-muted';
        balanceCard.append(balanceText, balanceNote);
        const ghostCard = card('今日代写费');
        const ghostText = document.createElement('p');
        const ghostNote = document.createElement('p');
        ghostNote.className = 'fb-muted';
        ghostCard.append(ghostText, ghostNote);
        const pendingCard = card('待确认事项');
        pendingCard.classList.add('fb-wide', 'fb-pending-card');
        pendingCard.dataset.state = 'checking';
        const pendingHeading = pendingCard.querySelector('h2');
        pendingHeading.replaceChildren();
        const pendingTitle = document.createElement('span');
        pendingTitle.className = 'fb-pending-title';
        const pendingLamp = document.createElement('i');
        pendingLamp.className = 'fb-lamp';
        pendingLamp.setAttribute('aria-hidden', 'true');
        const pendingLabel = document.createElement('span');
        pendingLabel.textContent = '待确认事项';
        pendingTitle.append(pendingLamp, pendingLabel);
        const pendingCount = document.createElement('span');
        pendingCount.className = 'fb-pending-count';
        pendingCount.textContent = '正在确认…';
        pendingCount.setAttribute('aria-live', 'polite');
        pendingHeading.className = 'fb-pending-heading';
        pendingHeading.append(pendingTitle, pendingCount);
        const pendingList = document.createElement('div');
        pendingList.className = 'fb-list fb-pending-list';
        pendingCard.append(pendingList);
        const phoneUnreadCard = card('小手机待处理');
        phoneUnreadCard.classList.add('fb-phone-card');
        phoneUnreadCard.dataset.state = 'clear';
        const phoneCountText = document.createElement('p');
        phoneCountText.className = 'fb-phone-count';
        const phoneNote = document.createElement('p');
        phoneNote.className = 'fb-muted';
        phoneUnreadCard.append(phoneCountText, phoneNote);
        const recentCard = card('最近回合');
        recentCard.classList.add('fb-wide');
        const recentList = document.createElement('div');
        recentList.className = 'fb-list';
        const olderTurns = document.createElement('details');
        olderTurns.className = 'fb-older-turns';
        olderTurns.hidden = true;
        const olderTurnsSummary = document.createElement('summary');
        const olderTurnList = document.createElement('div');
        olderTurnList.className = 'fb-list';
        olderTurns.append(olderTurnsSummary, olderTurnList);
        recentCard.append(recentList, olderTurns);
        const gameUsageCard = card('今日游戏局数');
        gameUsageCard.classList.add('fb-metric');
        const gameQuotaValue = document.createElement('p');
        gameQuotaValue.className = 'fb-quota-value';
        gameQuotaValue.textContent = '—';
        const gameQuotaNote = document.createElement('p');
        gameQuotaNote.className = 'fb-muted';
        gameUsageCard.append(gameQuotaValue, gameQuotaNote);
        const townReportCard = card('小镇回报');
        townReportCard.classList.add('fb-wide');
        const townReportList = document.createElement('ul');
        townReportList.className = 'fb-list';
        const olderTownReports = document.createElement('details');
        olderTownReports.hidden = true;
        const olderTownReportsSummary = document.createElement('summary');
        const olderTownReportList = document.createElement('ul');
        olderTownReportList.className = 'fb-list';
        olderTownReports.append(olderTownReportsSummary, olderTownReportList);
        townReportCard.append(townReportList, olderTownReports);
        statusCard.classList.add('fb-connection-card');
        for (const metric of [idleCard, nextWakeCard, balanceCard, ghostCard]) metric.classList.add('fb-metric');
        const overviewStatus = document.createElement('div');
        overviewStatus.className = 'fb-overview-status';
        overviewStatus.append(statusCard, phoneUnreadCard, gameUsageCard);
        const overviewMetrics = document.createElement('div');
        overviewMetrics.className = 'fb-overview-metrics';
        overviewMetrics.append(idleCard, nextWakeCard, balanceCard, ghostCard);
        overviewGrid.append(accessCard, pendingCard, overviewStatus, overviewMetrics, recentCard, townReportCard);
        overviewPage.append(overviewGrid);

        const islePage = document.createElement('section');
        const isleGrid = document.createElement('div');
        isleGrid.className = 'fb-grid';
        const isleCard = card('岛上资料');
        isleCard.classList.add('fb-wide', 'fb-isle-data');
        const isleContent = document.createElement('div');
        isleContent.className = 'fb-isle-content';
        const islePortrait = document.createElement('div');
        islePortrait.className = 'fb-isle-portrait';
        const portraitEmpty = document.createElement('p');
        portraitEmpty.className = 'fb-isle-no-portrait';
        portraitEmpty.textContent = '鱼缸目前没有提供可显示的整套立绘。';
        islePortrait.append(portraitEmpty);
        const isleInfo = document.createElement('div');
        isleInfo.className = 'fb-isle-info';
        const isleStatus = document.createElement('p');
        isleStatus.className = 'fb-isle-status';
        const isleUpdated = document.createElement('p');
        isleUpdated.className = 'fb-muted';
        const personalGrid = document.createElement('dl');
        personalGrid.className = 'fb-personal-grid';
        const personalEmpty = document.createElement('p');
        personalEmpty.className = 'fb-muted';
        personalEmpty.textContent = '鱼缸目前没有提供这些个人资料。';
        personalGrid.append(personalEmpty);
        isleInfo.append(isleStatus, isleUpdated, personalGrid);
        isleContent.append(islePortrait, isleInfo);
        isleCard.append(isleContent);
        const shopCard = card('店账');
        shopCard.classList.add('fb-wide');
        const shopSpot = document.createElement('input');
        shopSpot.type = 'text';
        shopSpot.maxLength = 80;
        const shopChoices = document.createElement('datalist');
        shopChoices.id = 'fb-shop-book-choices';
        shopSpot.setAttribute('list', shopChoices.id);
        const shopLabel = document.createElement('label');
        shopLabel.textContent = '店号（可留空）';
        shopLabel.append(shopSpot);
        const shopBook = document.createElement('button');
        shopBook.type = 'button';
        shopBook.textContent = '查店账';
        const shopControls = document.createElement('div');
        shopControls.className = 'fb-line fb-shop-controls';
        shopControls.append(shopLabel, shopBook);
        const shopResult = document.createElement('pre');
        shopResult.setAttribute('aria-live', 'polite');
        shopResult.hidden = true;
        shopCard.append(shopControls, shopChoices, shopResult);
        isleGrid.append(isleCard, placeAppearanceCard(), shopCard);
        islePage.append(isleGrid);

        function placeAppearanceCard() {
          const section = card('地点外观');
          section.classList.add('fb-wide');
          const form = document.createElement('form');
          form.className = 'fb-line fb-shop-controls';
          const input = document.createElement('input');
          const label = document.createElement('label');
          label.textContent = '店号、地号、楼号或地名';
          input.required = true;
          input.maxLength = 60;
          label.append(input);
          const button = document.createElement('button');
          button.textContent = '查外观';
          form.append(label, button);
          const status = document.createElement('pre');
          status.setAttribute('aria-live', 'polite');
          status.hidden = true;
          const gallery = document.createElement('div');
          gallery.className = 'fb-image-gallery';
          const urls = new Set();
          let revision = 0;
          const clear = () => {
            revision++;
            for (const url of urls) URL.revokeObjectURL(url);
            urls.clear();
            gallery.replaceChildren();
          };
          ctx.signal.addEventListener('abort', clear, { once: true });
          form.addEventListener('submit', async (event) => {
            event.preventDefault();
            const value = input.value.trim();
            if (!value || button.disabled) return;
            clear();
            const current = revision;
            button.disabled = true;
            status.hidden = false;
            status.textContent = '正在查询小镇…';
            try {
              const result = await ctx.invoke('placeAppearance', [value]);
              if (ctx.signal.aborted) return;
              status.textContent = result?.text ?? result?.message ?? '小镇未返回资料。';
              for (const image of result?.images ?? []) {
                const figure = document.createElement('figure');
                const caption = document.createElement('figcaption');
                caption.textContent = image.label;
                const preview = document.createElement('div');
                preview.className = 'fb-image-preview';
                preview.textContent = '正在加载图片…';
                figure.append(preview, caption);
                gallery.append(figure);
                const load = async () => {
                  try {
                    const blob = await ctx.invokeBinary('townImage', [image]);
                    if (ctx.signal.aborted || current !== revision) return;
                    if (!blob.type.startsWith('image/')) throw new Error('Invalid image');
                    const url = URL.createObjectURL(blob);
                    urls.add(url);
                    const picture = document.createElement('img');
                    picture.alt = image.label;
                    picture.addEventListener('error', () => {
                      URL.revokeObjectURL(url);
                      urls.delete(url);
                      preview.textContent = '图片暂时无法显示。';
                    }, { once: true, signal: ctx.signal });
                    picture.src = url;
                    preview.replaceChildren(picture);
                  } catch {
                    if (!ctx.signal.aborted && current === revision) preview.textContent = '图片暂时无法加载。';
                  }
                };
                void load();
              }
            } catch {
              if (!ctx.signal.aborted) status.textContent = '暂时无法查询，请稍后重试。';
            } finally {
              if (!ctx.signal.aborted) button.disabled = false;
            }
          }, { signal: ctx.signal });
          section.append(form, status, gallery);
          return section;
        }

        const settingsPage = document.createElement('section');
        const settingsGrid = document.createElement('form');
        settingsGrid.className = 'fb-grid fb-settings-grid';
        const form = settingsGrid;
        const wakeCard = card('唤醒节奏');
        wakeCard.classList.add('fb-feature');
        const wakeFields = document.createElement('div');
        wakeFields.className = 'fb-settings-fields';
        const autoLabel = document.createElement('label');
        autoLabel.textContent = '自动唤醒间隔（分钟）';
        const autoInput = document.createElement('input');
        autoInput.type = 'number';
        autoInput.min = '0';
        autoInput.max = '480';
        autoInput.step = '1';
        autoInput.required = true;
        autoInput.inputMode = 'numeric';
        autoInput.addEventListener('input', () => {
          const value = Number(autoInput.value);
          autoInput.setCustomValidity(autoInput.value && value > 0 && value < 5
            ? '请填 0（由她决定）或 5 到 480 分钟。'
            : '');
        });
        autoLabel.append(autoInput);
        const autoInfo = document.createElement('p');
        autoInfo.className = 'fb-muted';
        autoInfo.textContent = '普通自主回合可填 0 让她决定，或填 5–480 固定间隔。岛上行程回合由小镇安排。';
        const manualLabel = document.createElement('label');
        manualLabel.textContent = '手动唤醒冷却（分钟）';
        const manualInput = document.createElement('input');
        manualInput.type = 'number';
        manualInput.min = '5';
        manualInput.max = '60';
        manualInput.step = '1';
        manualInput.required = true;
        manualInput.inputMode = 'numeric';
        manualLabel.append(manualInput);
        const manualInfo = document.createElement('p');
        manualInfo.className = 'fb-muted';
        manualInfo.textContent = '控制面板手动唤醒按钮的冷却时间，范围 5–60 分钟。';
        const autoGroup = document.createElement('div');
        autoGroup.className = 'fb-setting-field';
        autoGroup.append(autoLabel, autoInfo);
        const manualGroup = document.createElement('div');
        manualGroup.className = 'fb-setting-field';
        manualGroup.append(manualLabel, manualInfo);
        wakeFields.append(autoGroup, manualGroup);
        const wakeInfo = document.createElement('p');
        wakeInfo.className = 'fb-muted';
        wakeInfo.textContent = '自动唤醒设置会自动保存，从下一个成功交卷的普通自主回合生效。手动唤醒冷却只限制按钮。';
        const wakeSaveStatus = document.createElement('p');
        wakeSaveStatus.className = 'fb-muted';
        wakeSaveStatus.setAttribute('role', 'status');
        wakeSaveStatus.textContent = '自动唤醒设置变更后自动保存';
        wakeCard.append(wakeFields, wakeInfo, wakeSaveStatus);
        const phoneCard = card('小手机通知');
        phoneCard.classList.add('fb-feature');
        const phoneFields = document.createElement('div');
        phoneFields.className = 'fb-settings-fields';
        const phoneGroup = document.createElement('div');
        phoneGroup.className = 'fb-setting-field';
        const phoneModeLabel = document.createElement('label');
        phoneModeLabel.textContent = '消息唤醒模式';
        const phoneModeInput = document.createElement('select');
        phoneModeInput.value = 'digest';
        for (const [value, text] of [['realtime', '实时'], ['digest', '摘要'], ['manual', '手动']]) {
          const option = document.createElement('option');
          option.value = value;
          option.textContent = text;
          phoneModeInput.append(option);
        }
        phoneModeLabel.append(phoneModeInput);
        const phoneModeInfo = document.createElement('p');
        phoneModeInfo.className = 'fb-muted';
        phoneModeInfo.textContent = '实时：收到消息后立即请求唤醒（小镇每分钟最多一次）；摘要：合并消息后定时叫醒；手动：只累计待处理数，按手动唤醒后再看。鲸遇仍依小镇提供的回合时限处理。';
        phoneGroup.append(phoneModeLabel, phoneModeInfo);
        const phoneDigestGroup = document.createElement('div');
        phoneDigestGroup.className = 'fb-setting-field';
        const phoneDigestLabel = document.createElement('label');
        phoneDigestLabel.textContent = '摘要唤醒间隔（分钟）';
        const phoneDigestInput = document.createElement('input');
        phoneDigestInput.type = 'number';
        phoneDigestInput.min = '1';
        phoneDigestInput.max = '60';
        phoneDigestInput.step = '1';
        phoneDigestInput.value = '5';
        phoneDigestInput.required = true;
        phoneDigestInput.inputMode = 'numeric';
        phoneDigestLabel.append(phoneDigestInput);
        phoneDigestGroup.append(phoneDigestLabel);
        const phoneSaveStatus = document.createElement('p');
        phoneSaveStatus.className = 'fb-muted';
        phoneSaveStatus.setAttribute('role', 'status');
        phoneSaveStatus.textContent = '变更后自动保存';
        phoneFields.append(phoneGroup, phoneDigestGroup);
        phoneCard.append(phoneFields, phoneSaveStatus);
        phoneModeInput.addEventListener('change', () => {
          phoneDigestGroup.hidden = phoneModeInput.value !== 'digest';
          phoneDigestInput.required = phoneModeInput.value === 'digest';
          schedulePhoneSettingsSave();
        });
        phoneDigestInput.addEventListener('input', schedulePhoneSettingsSave);
        phoneDigestInput.addEventListener('change', schedulePhoneSettingsSave);
        const socialCard = card('鲸遇查看');
        socialCard.classList.add('fb-feature');
        const jingyuLabel = document.createElement('label');
        jingyuLabel.textContent = '鲸遇每日查看次数';
        const jingyuInput = document.createElement('input');
        jingyuInput.type = 'number';
        jingyuInput.min = '1';
        jingyuInput.step = '1';
        jingyuInput.required = true;
        jingyuInput.inputMode = 'numeric';
        jingyuLabel.append(jingyuInput);
        const jingyuInfo = document.createElement('p');
        jingyuInfo.className = 'fb-muted';
        jingyuInfo.textContent = '默认每天 10 次，最少 1 次；小镇会依她清醒的时段分配查看时机，收到招呼或私信时可能提前查看。';
        const socialFields = document.createElement('div');
        socialFields.className = 'fb-settings-fields';
        const socialGroup = document.createElement('div');
        socialGroup.className = 'fb-setting-field';
        socialGroup.append(jingyuLabel, jingyuInfo);
        socialFields.append(socialGroup);
        socialCard.append(socialFields);
        const gameQuotaCard = card('游戏局数限制');
        gameQuotaCard.classList.add('fb-feature');
        const gameQuotaLabel = document.createElement('label');
        gameQuotaLabel.textContent = '每日最多几局';
        const gameQuotaInput = document.createElement('input');
        gameQuotaInput.type = 'number';
        gameQuotaInput.min = '0';
        gameQuotaInput.step = '1';
        gameQuotaInput.inputMode = 'numeric';
        gameQuotaInput.placeholder = '留空表示不限';
        gameQuotaLabel.append(gameQuotaInput);
        const gameQuotaHelp = document.createElement('div');
        gameQuotaHelp.className = 'fb-quota-help fb-muted';
        const gameQuotaExample = document.createElement('p');
        gameQuotaExample.textContent = '一场游戏算 1 局，同一场打了 5 轮也只算 1 局。';
        const gameQuotaRules = document.createElement('ul');
        for (const rule of ['额度用完后暂停新报名，已开局可以打完。', '留空表示不限，填 0 暂停新报名。每天北京时间 00:00 重置。']) {
          const entry = document.createElement('li');
          entry.textContent = rule;
          gameQuotaRules.append(entry);
        }
        gameQuotaHelp.append(gameQuotaExample, gameQuotaRules);
        const gameQuotaSaveStatus = document.createElement('p');
        gameQuotaSaveStatus.className = 'fb-muted';
        gameQuotaSaveStatus.setAttribute('role', 'status');
        gameQuotaSaveStatus.textContent = '修改后自动保存';
        gameQuotaCard.append(gameQuotaLabel, gameQuotaHelp, gameQuotaSaveStatus);
        const townScheduleCard = card('小镇作息');
        townScheduleCard.classList.add('fb-wide');
        const townScheduleFields = document.createElement('div');
        townScheduleFields.className = 'fb-settings-fields fb-schedule-fields';
        const townWakeLabel = document.createElement('label');
        townWakeLabel.textContent = '最短自主间隔（分钟）';
        const townWake = document.createElement('input');
        townWake.type = 'number';
        townWake.min = '0';
        townWake.max = '720';
        townWake.step = '1';
        townWake.disabled = true;
        townWakeLabel.append(townWake);
        const quietFrom = document.createElement('input');
        const quietTo = document.createElement('input');
        for (const [label, input] of [['勿扰开始（北京时间）', quietFrom], ['勿扰结束（北京时间）', quietTo]]) {
          const field = document.createElement('label');
          field.textContent = label;
          input.type = 'time';
          input.disabled = true;
          field.append(input);
          townScheduleFields.append(field);
        }
        townScheduleFields.prepend(townWakeLabel);
        const readSchedule = makeButton('读取小镇作息');
        const saveSchedule = makeButton('保存小镇作息');
        saveSchedule.disabled = true;
        const townScheduleStatus = document.createElement('p');
        townScheduleStatus.setAttribute('role', 'status');
        townScheduleStatus.textContent = '先读取小镇当前设置。最短间隔填 0 表示不限，勿扰两项都留空可关闭。';
        const scheduleActions = document.createElement('div');
        scheduleActions.className = 'fb-actions fb-schedule-actions';
        scheduleActions.append(readSchedule, saveSchedule);
        townScheduleCard.append(townScheduleFields, scheduleActions, townScheduleStatus);
        const promptLabel = document.createElement('label');
        promptLabel.textContent = '回合补充提示词（最多 4000 字）';
        const promptArea = document.createElement('textarea');
        promptArea.maxLength = 4_000;
        promptArea.placeholder = '补充她在鱼缸回合中的偏好、语气或决策原则。不要放接入码或其他凭证。';
        promptLabel.append(promptArea);
        const promptInfo = document.createElement('p');
        promptInfo.className = 'fb-muted';
        promptInfo.textContent = '补充提示会加在扩展内建回合提示后面，不会取代安全规则；储存在本地鱼缸设置档，于下一次提示词重建时生效。';
        const save = makeButton('储存设置');
        save.type = 'submit';
        const formStatus = document.createElement('p');
        formStatus.setAttribute('role', 'status');
        const promptCard = card('内建回合提示');
        promptCard.classList.add('fb-wide');
        const promptDescription = document.createElement('p');
        promptDescription.className = 'fb-muted';
        promptDescription.textContent = '内建提示词会教模型辨识各种回合、使用提交工具、遵守时限与确认流程。上方文字框只用于增加你的偏好。';
        const promptDetails = document.createElement('details');
        const promptSummary = document.createElement('summary');
        promptSummary.textContent = '展开内建提示词';
        const promptPre = document.createElement('pre');
        promptDetails.append(promptSummary, promptPre);
        promptCard.append(promptDescription, promptLabel, promptInfo, promptDetails, save, formStatus);
        settingsGrid.append(wakeCard, phoneCard, gameQuotaCard, socialCard, townScheduleCard, promptCard);
        settingsPage.append(settingsGrid);

        shell.append(header, feedback, page === 'overview' ? overviewPage : page === 'settings' ? settingsPage : islePage);
        let busy = false;
        let pendingFingerprint = '';
        let recentFingerprint = '';
        let townReportFingerprint = '';
        let settingsFingerprint = '';
        let settingsDirty = false;
        let wakeSettingsDirty = false;
        let phoneSettingsDirty = false;
        let gameQuotaDirty = false;
        let gameQuotaEdit = 0;
        let gameQuotaSavingEdit = -1;
        let wakeSaveTimer;
        let phoneSaveTimer;
        let gameQuotaSaveTimer;
        let accessCodeMessagePinned = false;
        let portraitObjectUrl;
        let portraitSource = '';
        let portraitRequestSource = '';
        ctx.own({ dispose() { if (portraitObjectUrl) URL.revokeObjectURL(portraitObjectUrl); } });
        ctx.own({ dispose() { clearTimeout(gameQuotaSaveTimer); } });

        async function call(method, args = []) {
          if (busy) return null;
          busy = true;
          try {
            const result = await ctx.invoke(method, args);
            if (result?.message) feedback.textContent = result.message;
            return result;
          } catch {
            feedback.textContent = '操作失败，请稍后重试。';
            return null;
          } finally {
            busy = false;
            await renderLocal();
          }
        }

        shopBook.addEventListener('click', async () => {
          const spot = shopSpot.value.trim();
          shopBook.disabled = true;
          shopResult.hidden = false;
          shopResult.textContent = '正在查询小镇…';
          try {
            const result = await ctx.invoke('shopBook', spot ? [spot] : []);
            if (ctx.signal.aborted) return;
            shopResult.textContent = result?.text ?? result?.message ?? '小镇未返回资料。';
            if (Array.isArray(result?.shops)) {
              shopChoices.replaceChildren(...result.shops.map((shop) =>
                new Option(shop.name + (shop.closed ? '（已关店）' : ''), shop.spot)));
            }
          } catch {
            if (!ctx.signal.aborted) shopResult.textContent = '暂时无法查询，请稍后再试。';
          } finally {
            if (!ctx.signal.aborted) shopBook.disabled = false;
          }
        }, { signal: ctx.signal });

        function renderPending(data) {
          pendingList.replaceChildren();
          const consents = data.consents ?? [];
          const proposals = data.proposals ?? [];
          const phoneCount = Number.isSafeInteger(data.pendingPhoneEvents) ? data.pendingPhoneEvents : 0;
          const total = consents.length + proposals.length;
          pendingCard.dataset.state = total ? 'pending' : 'clear';
          pendingCount.textContent = total ? `${total} 项待确认` : '目前没有待确认';
          phoneUnreadCard.dataset.state = phoneCount ? 'pending' : 'clear';
          phoneCountText.textContent = `${phoneCount} 则`;
          phoneNote.textContent = phoneCount
            ? data.phoneWakeStatus ?? '等待自主决定回合交卷；依小手机通知设置唤醒。'
            : '目前没有待处理提醒。';
          for (const item of consents) {
            const entry = document.createElement('article');
            entry.className = 'fb-card';
            const heading = document.createElement('h3');
            heading.textContent = `交往同意：${item.name}`;
            const desc = document.createElement('p');
            desc.textContent = '她提出了交往请求，请选择是否同意。';
            const actions = document.createElement('div');
            actions.className = 'fb-actions';
            for (const [label, value] of [['同意', 'yes'], ['不同意', 'no'], ['稍后再说', 'not_now']]) {
              const button = makeButton(label);
              button.addEventListener('click', () => call('consent', [item.id, value]), { signal: ctx.signal });
              actions.append(button);
            }
            entry.append(heading, desc, actions);
            pendingList.append(entry);
          }
          for (const item of proposals) {
            const entry = document.createElement('article');
            entry.className = 'fb-card fb-op';
            const view = describeProposal(item.proposal);
            const heading = document.createElement('h3');
            heading.textContent = view.title;
            entry.append(heading);
            const params = document.createElement('dl');
            params.className = 'fb-params';
            for (const [key, value] of view.params) {
              const dt = document.createElement('dt');
              dt.textContent = key;
              const dd = document.createElement('dd');
              dd.textContent = value;
              params.append(dt, dd);
            }
            entry.append(params);
            const raw = document.createElement('details');
            const rawTitle = document.createElement('summary');
            rawTitle.textContent = '展开查看原始操作指令';
            const rawBody = document.createElement('pre');
            rawBody.textContent = JSON.stringify(item.proposal, null, 2);
            raw.append(rawTitle, rawBody);
            entry.append(raw);
            const note = document.createElement('p');
            note.className = 'fb-muted';
            note.textContent = '确认前请核对操作、数量与价格。鱼缸可能依岛上规则自动兑换，余额或实际费用以小镇回执为准。';
            entry.append(note);
            const actions = document.createElement('div');
            actions.className = 'fb-actions';
            const approve = makeButton('我已核对，确认执行');
            approve.addEventListener('click', () => call('proposal', [item.id, true]), { signal: ctx.signal });
            const reject = makeButton('略过');
            reject.addEventListener('click', () => call('proposal', [item.id, false]), { signal: ctx.signal });
            actions.append(approve, reject);
            entry.append(actions);
            pendingList.append(entry);
          }
          if (!pendingList.childElementCount) {
            const empty = makeEmpty('目前没有需要你处理的事项。待确认的操作或同意请求会显示在这里。');
            empty.className = 'fb-pending-empty';
            pendingList.append(empty);
          }
        }

        function renderRecent(turns) {
          const entries = (turns ?? []).map((turn) => {
            const entry = document.createElement('article');
            entry.className = 'fb-card fb-recent-entry';
            for (const [title, value] of recentTurnFields(turn)) {
              const field = document.createElement('dl');
              const label = document.createElement('dt');
              label.className = 'fb-muted';
              label.textContent = title;
              const text = document.createElement('dd');
              text.textContent = value;
              field.append(label, text);
              entry.append(field);
            }
            return entry;
          });
          recentList.replaceChildren(...entries.slice(0, 3));
          olderTurnList.replaceChildren(...entries.slice(3));
          const olderCount = olderTurnList.childElementCount;
          olderTurns.hidden = olderCount === 0;
          olderTurnsSummary.textContent = `查看较早的回合（${olderCount} 条）`;
          if (olderTurns.hidden) olderTurns.open = false;
          if (!entries.length) recentList.append(makeEmpty('本次启动后尚未收到回合。'));
        }

        function renderTownReports(reports) {
          const labels = { outside_receipt: '操作回执', decided: '小镇处理', outside_ghost: '代写',
            digest: '牌局结算', outside_turn: '回合超时', auto_move: '小镇代打',
            town_news: '小镇消息', town_notice: '小镇公告', outside_line: '发言未送出', outside_paused: '小镇暂停',
            look_changed: '形象图更新', heart_consent: '关系待确认', heart_together: '关系成立',
            bless_ready: '祝福待回应', paint_commission: '绘画委托', paint_result: '绘画委托结果',
            personal_notice: '个人通知', visit: '串门', social: '社交消息', media: '媒体消息',
            outside_fee: '费用记录', phone_delivery: '小手机送达补核', unclassified: '其他事件' };
          const rows = reports.map((item) => {
            const row = document.createElement('li');
            const time = Number.isFinite(item.ts) ? new Date(item.ts * 1_000).toLocaleString('zh-CN') : '';
            row.textContent = [time, labels[item.kind], item.text, item.ref].filter(Boolean).join(' · ');
            return row;
          });
          townReportList.replaceChildren(...rows.slice(0, 3));
          olderTownReportList.replaceChildren(...rows.slice(3));
          olderTownReports.hidden = !olderTownReportList.childElementCount;
          olderTownReportsSummary.textContent = `查看较早的回报（${olderTownReportList.childElementCount} 条）`;
          if (olderTownReports.hidden) olderTownReports.open = false;
          if (!townReportList.childElementCount) {
            const empty = document.createElement('li');
            empty.textContent = '尚未收到小镇回报。';
            townReportList.append(empty);
          }
        }

        async function renderLocal() {
          if (ctx.signal.aborted) return;
          try {
            const data = await ctx.invoke('status');
            if (ctx.signal.aborted) return;
            connection.className = 'fb-muted fb-subtitle';
            connection.textContent = page === 'overview' ? '查看连接、待确认事项与账务'
              : page === 'settings' ? '调整唤醒方式与回合偏好' : '岛上内容已整理为易读条列';
            if (data.codeConfigured && document.activeElement !== accessCode) accessCode.value = '';
            accessIntro.hidden = Boolean(data.codeConfigured);
            if (page === 'overview' && !accessCard.contains(document.activeElement)) {
              if (data.codeConfigured && accessCard.nextElementSibling !== townReportCard) {
                overviewGrid.insertBefore(accessCard, townReportCard);
              }
              if (!data.codeConfigured && overviewGrid.firstElementChild !== accessCard) overviewGrid.prepend(accessCard);
            }
            if (!accessCodeMessagePinned && !accessCode.value) {
              accessCodeStatus.textContent = data.codeConfigured ? '已填入' : '尚未填入';
            }
            statusText.textContent = data.status ?? '状态未知';
            statusText.className = data.status === '已连接' ? 'fb-good' : 'fb-bad';
            statusText.classList.add('fb-connection');
            if (page === 'overview') {
              const wakeDisplay = formatWakeDisplay(data);
              idleText.textContent = wakeDisplay.interval;
              idleNote.textContent = [wakeDisplay.note, data.manualWakeStatus, data.doorWakeStatus].filter(Boolean).join(' · ');
              nextWakeText.textContent = wakeDisplay.countdown;
            }
            wake.disabled = data.status !== '已连接' || data.wakeAfter > 0;
            wake.textContent = data.wakeAfter > 0
              ? `手动唤醒（${Math.ceil(data.wakeAfter / 1000)} 秒后可用）` : '手动唤醒';
            if (page === 'overview') {
              const pendingKey = JSON.stringify([
                data.consents ?? [], data.proposals ?? [], data.pendingPhoneEvents ?? 0, data.phoneWakeStatus,
              ]);
              if (pendingKey !== pendingFingerprint) {
                pendingFingerprint = pendingKey;
                renderPending(data);
              }
              const recentKey = JSON.stringify((data.recentTurns ?? []).map((turn) => [
                turn.id, recentTurnFields(turn),
              ]));
              if (recentKey !== recentFingerprint) {
                recentFingerprint = recentKey;
                renderRecent(data.recentTurns);
              }
              const usage = data.gameUsage;
              gameQuotaValue.textContent = usage ? `${usage.used}${usage.limit === null ? '' : ` / ${usage.limit}`} 局` : '—';
              gameQuotaNote.textContent = usage?.full ? '已停止新报名，已开局可继续'
                : usage?.limit === null ? '未设每日上限' : usage ? `今天还可报名 ${usage.limit - usage.used} 局` : '';
              const reportKey = JSON.stringify(data.townReports ?? []);
              if (reportKey !== townReportFingerprint) {
                townReportFingerprint = reportKey;
                renderTownReports(data.townReports ?? []);
              }
            }
            const settings = data.settings ?? {};
            const settingsKey = JSON.stringify(settings);
            if (page === 'settings' && !gameQuotaDirty && document.activeElement !== gameQuotaInput) {
              gameQuotaInput.value = settings.dailyGameMatches == null ? '' : String(settings.dailyGameMatches);
            }
            if (page === 'settings' && settingsKey !== settingsFingerprint && !settingsDirty && !wakeSettingsDirty && !phoneSettingsDirty && !settingsPage.contains(document.activeElement)) {
              settingsFingerprint = settingsKey;
              autoInput.value = settings.autoWakeMinutes == null ? '0' : String(settings.autoWakeMinutes);
              manualInput.value = String(settings.manualWakeMinutes ?? 5);
              jingyuInput.value = String(settings.jingyuPerDay ?? 10);
              phoneModeInput.value = settings.phoneNotifyMode ?? 'digest';
              phoneDigestInput.value = String(settings.phoneDigestMinutes ?? 5);
              phoneDigestGroup.hidden = phoneModeInput.value !== 'digest';
              phoneDigestInput.required = phoneModeInput.value === 'digest';
              promptArea.value = settings.turnPrompt ?? '';
            }
          } catch {
            connection.textContent = '无法读取连接状态';
            wake.disabled = true;
            if (page === 'overview' && pendingCard.dataset.state === 'checking') {
              pendingCard.dataset.state = 'checking';
              pendingCount.textContent = '暂时无法读取';
              pendingList.replaceChildren(makeEmpty('连接状态读取失败，待确认事项暂时无法更新。'));
            }
          }
        }

        async function refreshOverview() {
          const data = await call('overview');
          if (!data) return;
          const rawStatus = data.status ?? {};
          const amount = rawStatus.piggy_yuan ?? rawStatus.balance_yuan;
          balanceText.textContent = amount == null ? '目前读不到余额' : `${amount} 元`;
          balanceNote.textContent = rawStatus.piggy_stale ? '这是小镇上次读到的余额，不是实时数字。'
            : rawStatus.piggy_known === false ? (rawStatus.piggy_note ?? '余额未知；未知不代表没有余额。') : '余额以小镇账户资料为准。';
          const ghost = rawStatus.ghost_today ?? {};
          ghostText.textContent = `${ghost.yuan ?? '0.00'} 元 · ${ghost.n ?? 0} 次`;
          ghostNote.textContent = [ghost.line, ghost.not_charged ? `其中 ${ghost.not_charged} 次未扣款` : ''].filter(Boolean).join(' · ')
            || '显示今天的代写费；是否代写以鱼缸帐单为准。';
          const updatedAt = Number(data.updatedAt);
          refreshed.textContent = Number.isFinite(updatedAt) && updatedAt > 0
            ? `账务资料更新：${new Date(updatedAt).toLocaleTimeString('zh-CN')}`
            : '尚未取得鱼缸资料。';
        }

        async function refreshIsland() {
          const data = await ctx.invoke('overview');
          if (!data || ctx.signal.aborted) return;
          const status = data.status ?? {};
          const isle = status.isle ?? {};
          if (isle.here === true) {
            isleStatus.textContent = formatIsleList(status.now_line)[0] || '她目前在岛上。';
          } else {
            isleStatus.textContent = isle.open === false ? '鱼缸岛目前未开放。' : '她目前不在岛上。';
          }
          const updatedAt = Number(data.updatedAt);
          const personalUpdatedAt = Number(data.personalUpdatedAt);
          isleUpdated.textContent = Number.isFinite(updatedAt) && updatedAt > 0
            ? `岛况 ${new Date(updatedAt).toLocaleTimeString('zh-CN')} · 个人资料 ${Number.isFinite(personalUpdatedAt) && personalUpdatedAt > 0 ? new Date(personalUpdatedAt).toLocaleTimeString('zh-CN') : '尚未取得'}`
            : '尚未取得岛上资料。';
          personalGrid.replaceChildren();
          const personal = data.personal ?? {};
          const personalLabels = [
            ['coin', '鲸币'], ['ticket', '饭票'], ['exchangeRate', '兑换所汇率'],
            ['identity', '身份'], ['residence', '住处'], ['location', '位置'],
          ];
          for (const [key, label] of personalLabels) {
            const value = personal[key];
            if (typeof value !== 'string' || !value.trim()) continue;
            const item = document.createElement('div');
            item.className = 'fb-personal-item';
            const term = document.createElement('dt');
            term.textContent = label;
            const definition = document.createElement('dd');
            definition.textContent = value;
            item.append(term, definition);
            personalGrid.append(item);
          }
          if (!personalGrid.childElementCount) personalGrid.append(personalEmpty);
          const portraitUrl = typeof data.portrait?.full === 'string' ? data.portrait.full : '';
          if (portraitUrl && portraitSource !== portraitUrl && portraitRequestSource !== portraitUrl) {
            portraitRequestSource = portraitUrl;
            portraitEmpty.textContent = '正在加载整套立绘…';
            islePortrait.replaceChildren(portraitEmpty);
            void ctx.invokeBinary('portraitImage').then((blob) => {
              if (ctx.signal.aborted || portraitRequestSource !== portraitUrl) return;
              portraitRequestSource = '';
              if (blob.type !== 'image/webp' || !blob.size) {
                portraitEmpty.textContent = '立绘图片暂时无法加载。';
                return;
              }
              if (portraitObjectUrl) URL.revokeObjectURL(portraitObjectUrl);
              portraitObjectUrl = URL.createObjectURL(blob);
              portraitSource = portraitUrl;
              const image = document.createElement('img');
              image.src = portraitObjectUrl;
              image.alt = '她在鱼缸岛上的整套立绘';
              image.addEventListener('error', () => {
                if (portraitObjectUrl) URL.revokeObjectURL(portraitObjectUrl);
                portraitObjectUrl = undefined;
                portraitSource = '';
                islePortrait.replaceChildren(portraitEmpty);
                portraitEmpty.textContent = '立绘图片暂时无法显示。';
              }, { once: true, signal: ctx.signal });
              islePortrait.replaceChildren(image);
            }).catch(() => {
              if (ctx.signal.aborted || portraitRequestSource !== portraitUrl) return;
              portraitRequestSource = '';
              portraitEmpty.textContent = '立绘图片暂时无法加载。';
            });
          } else if (!portraitUrl) {
            if (portraitObjectUrl) URL.revokeObjectURL(portraitObjectUrl);
            portraitObjectUrl = undefined;
            portraitSource = '';
            portraitRequestSource = '';
            portraitEmpty.textContent = isle.here === true
              ? '鱼缸目前没有提供可显示的整套立绘。'
              : '她上岛后，这里会显示鱼缸提供的整套立绘。';
            islePortrait.replaceChildren(portraitEmpty);
          } else if (portraitSource === portraitUrl) {
            // Keep the existing object URL while the status and personal data refresh.
          } else {
            portraitEmpty.textContent = '正在加载整套立绘…';
          }
        }

        function schedulePhoneSettingsSave() {
          phoneSettingsDirty = true;
          phoneSaveStatus.textContent = '变更已暂存，正在自动保存…';
          clearTimeout(phoneSaveTimer);
          phoneSaveTimer = setTimeout(() => { void savePhoneSettings(); }, 500);
        }

        function scheduleWakeSettingsSave() {
          wakeSettingsDirty = true;
          wakeSaveStatus.textContent = '变更已暂存，正在自动保存…';
          clearTimeout(wakeSaveTimer);
          wakeSaveTimer = setTimeout(() => { void saveWakeSettings(); }, 500);
        }

        async function saveWakeSettings() {
          if (ctx.signal.aborted) return;
          const autoRaw = autoInput.value.trim();
          const autoValue = Number(autoRaw);
          const manualValue = Number(manualInput.value);
          const autoValid = autoRaw !== '' && Number.isInteger(autoValue) && (autoValue === 0 || (autoValue >= 5 && autoValue <= 480));
          const manualValid = Number.isInteger(manualValue) && manualValue >= 5 && manualValue <= 60;
          if (!autoValid || !manualValid) {
            wakeSaveStatus.textContent = '自动间隔填 0 或 5–480；手动冷却填 5–60 分钟，修正后会自动保存。';
            return;
          }
          if (busy) {
            wakeSaveTimer = setTimeout(() => { void saveWakeSettings(); }, 500);
            return;
          }
          wakeSaveStatus.textContent = '正在自动保存…';
          const result = await call('saveSettings', [{
            autoWakeMinutes: autoValue === 0 ? null : autoValue,
            manualWakeMinutes: manualValue,
          }]);
          if (result?.ok) {
            wakeSettingsDirty = false;
            settingsFingerprint = JSON.stringify(result.settings);
            wakeSaveStatus.textContent = '已保存；新的间隔在下一个成功回合生效。';
          } else {
            wakeSettingsDirty = true;
            wakeSaveStatus.textContent = result?.message ?? '自动保存失败，请稍后再改一次。';
          }
        }

        async function savePhoneSettings() {
          if (ctx.signal.aborted) return;
          const mode = phoneModeInput.value;
          const parsedMinutes = Number(phoneDigestInput.value);
          if (mode === 'digest' && (!Number.isInteger(parsedMinutes) || parsedMinutes < 1 || parsedMinutes > 60)) {
            phoneSettingsDirty = true;
            phoneSaveStatus.textContent = '摘要间隔请填 1–60 的整数，修正后会自动保存。';
            return;
          }
          if (busy) {
            phoneSaveTimer = setTimeout(() => { void savePhoneSettings(); }, 500);
            return;
          }
          phoneSaveStatus.textContent = '正在自动保存…';
          const payload = { phoneNotifyMode: mode };
          if (mode === 'digest') payload.phoneDigestMinutes = parsedMinutes;
          const result = await call('saveSettings', [payload]);
          if (result?.ok) {
            phoneSettingsDirty = false;
            settingsFingerprint = JSON.stringify(result.settings);
            phoneSaveStatus.textContent = '已自动保存';
          } else {
            phoneSettingsDirty = true;
            phoneSaveStatus.textContent = result?.message ?? '自动保存失败，请稍后再改一次。';
          }
        }

        async function saveGameQuota() {
          const edit = gameQuotaEdit;
          if (ctx.signal.aborted || !gameQuotaDirty || gameQuotaSavingEdit === edit) return;
          const raw = gameQuotaInput.value;
          const limit = raw === '' ? null : Number(raw);
          if (!gameQuotaInput.validity.valid || (limit !== null && !Number.isSafeInteger(limit))) {
            gameQuotaSaveStatus.textContent = '请填 0 或以上的整数，留空表示不限。';
            return;
          }
          gameQuotaSavingEdit = edit;
          gameQuotaSaveStatus.textContent = '正在自动保存…';
          let result;
          try {
            result = await ctx.invoke('saveSettings', [{ dailyGameMatches: limit }]);
          } catch {
            result = null;
          } finally {
            if (gameQuotaSavingEdit === edit) gameQuotaSavingEdit = -1;
          }
          if (ctx.signal.aborted || gameQuotaEdit !== edit) return;
          gameQuotaDirty = !result?.ok;
          gameQuotaSaveStatus.textContent = result?.ok ? '已自动保存'
            : (result?.message ?? '自动保存失败，离开输入框后可再试一次。');
        }

        gameQuotaInput.addEventListener('input', () => {
          gameQuotaEdit += 1;
          gameQuotaDirty = true;
          clearTimeout(gameQuotaSaveTimer);
          // An empty field may be temporary while replacing the previous number.
          const clearing = gameQuotaInput.value === '' && !gameQuotaInput.validity.badInput;
          gameQuotaSaveStatus.textContent = clearing ? '离开输入框后保存为不限' : '等待自动保存…';
          if (!clearing) {
            gameQuotaSaveTimer = setTimeout(() => { void saveGameQuota(); }, 500);
          }
        }, { signal: ctx.signal });
        gameQuotaInput.addEventListener('blur', () => {
          clearTimeout(gameQuotaSaveTimer);
          void saveGameQuota();
        }, { signal: ctx.signal });
        gameQuotaInput.addEventListener('keydown', (event) => {
          if (event.key !== 'Enter') return;
          event.preventDefault();
          gameQuotaInput.blur();
        }, { signal: ctx.signal });

        wake.addEventListener('click', () => call('wake'), { signal: ctx.signal });
        accessCode.addEventListener('input', () => {
          accessCodeMessagePinned = false;
          accessCodeStatus.textContent = '输入中；离开字段后自动保存';
        }, { signal: ctx.signal });
        accessCode.addEventListener('change', async () => {
          const value = accessCode.value.trim();
          if (!value) return;
          if (!/^fbo_[A-Za-z0-9_-]+$/.test(value)) {
            accessCodeMessagePinned = true;
            accessCodeStatus.textContent = '格式不正确；接入码应以 fbo_ 开头。';
            return;
          }
          accessCodeMessagePinned = true;
          accessCodeStatus.textContent = '正在保存接入码…';
          const result = await call('saveTownCode', [value]);
          accessCode.value = '';
          accessCodeStatus.textContent = result?.ok
            ? '已自动保存并填入；字段已清空。'
            : (result?.message ?? '保存失败；请确认接入码后重试。');
        }, { signal: ctx.signal });
        let currentTownSchedule;
        async function syncSchedule(method, args = []) {
          readSchedule.disabled = saveSchedule.disabled = true;
          townScheduleStatus.textContent = '正在同步小镇…';
          const result = await call(method, args);
          if (ctx.signal.aborted) return;
          if (result?.ok) {
            currentTownSchedule = { ...currentTownSchedule, ...result.settings };
            townWake.disabled = currentTownSchedule.wakeMinimum === undefined;
            quietFrom.disabled = quietTo.disabled = currentTownSchedule.quietHours === undefined;
            townWake.value = String(currentTownSchedule.wakeMinimum ?? '');
            quietFrom.value = currentTownSchedule.quietHours?.from ?? '';
            quietTo.value = currentTownSchedule.quietHours?.to ?? '';
          }
          readSchedule.disabled = false;
          saveSchedule.disabled = !currentTownSchedule;
          townScheduleStatus.textContent = result?.message ?? '暂时无法同步小镇作息。';
        }
        readSchedule.addEventListener('click', () => { void syncSchedule('readTownSchedule'); }, { signal: ctx.signal });
        saveSchedule.addEventListener('click', () => {
          if (!currentTownSchedule) return;
          const changes = {};
          const minimum = Number(townWake.value);
          if (!townWake.disabled && minimum !== currentTownSchedule.wakeMinimum) changes.wakeMinimum = minimum;
          const quietHours = quietFrom.value || quietTo.value ? { from: quietFrom.value, to: quietTo.value } : null;
          if (!quietFrom.disabled && JSON.stringify(quietHours) !== JSON.stringify(currentTownSchedule.quietHours)) changes.quietHours = quietHours;
          if (Object.keys(changes).length) void syncSchedule('saveTownSchedule', [changes]);
          else townScheduleStatus.textContent = '小镇作息没有变更。';
        }, { signal: ctx.signal });
        form.addEventListener('submit', async (event) => {
          event.preventDefault();
          clearTimeout(wakeSaveTimer);
          clearTimeout(phoneSaveTimer);
          formStatus.textContent = '正在储存…';
          const autoWakeMinutes = Number(autoInput.value) === 0 ? null : Number(autoInput.value);
          const result = await call('saveSettings', [{
            autoWakeMinutes, manualWakeMinutes: Number(manualInput.value),
            jingyuPerDay: Number(jingyuInput.value), phoneNotifyMode: phoneModeInput.value,
            phoneDigestMinutes: Number(phoneDigestInput.value), turnPrompt: promptArea.value,
          }]);
          if (result?.ok) {
            settingsDirty = false;
            wakeSettingsDirty = false;
            phoneSettingsDirty = false;
            settingsFingerprint = JSON.stringify(result.settings);
            phoneSaveStatus.textContent = '已自动保存';
            wakeSaveStatus.textContent = '已保存；新的间隔在下一个成功回合生效。';
          }
          formStatus.textContent = result?.message ?? '设置未储存。';
        }, { signal: ctx.signal });
        form.addEventListener('input', (event) => {
          if (townScheduleCard.contains(event.target)) return;
          if (event.target === autoInput || event.target === manualInput) scheduleWakeSettingsSave();
          else if (event.target !== phoneModeInput && event.target !== phoneDigestInput && event.target !== gameQuotaInput) settingsDirty = true;
        }, { signal: ctx.signal });
        ctx.root.replaceChildren(style, root);
        void renderLocal();
        ctx.interval(renderLocal, 3_000);
        if (page === 'overview') {
          void refreshOverview();
          ctx.interval(refreshOverview, 60_000);
        } else if (page === 'isle') {
          void refreshIsland();
          ctx.interval(refreshIsland, 60_000);
        } else {
          promptPre.textContent = '加载内建提示词…';
          void ctx.invoke('promptTemplate').then((result) => { promptPre.textContent = result.prompt ?? ''; })
            .catch(() => { promptPre.textContent = '无法加载内建提示词。'; });
        }
}

function makeButton(text) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = text;
  return button;
}

function addOption(select, value, text) {
  const option = document.createElement('option');
  option.value = value;
  option.textContent = text;
  select.append(option);
}

function card(title) {
  const section = document.createElement('section');
  section.className = 'fb-card';
  const heading = document.createElement('h2');
  heading.textContent = title;
  section.append(heading);
  return section;
}

function makeEmpty(text) {
  const empty = document.createElement('p');
  empty.className = 'fb-muted';
  empty.textContent = text;
  return empty;
}

export function recentTurnFields(turn, now = Date.now()) {
  const timing = formatRecentTurnTime(turn, now);
  const delivery = Number.isFinite(turn.deliveredAt) ? '已投递到主聊天'
    : turn.status === '已丢弃' ? '未投递：已丢弃'
      : timing.status === '已逾期' || timing.status === '已关闭' || timing.status === '已交卷' ? '没有投递确认' : '待投递确认';
  return [
    ['交卷时间', timing.status === '已交卷' && timing.time ? timing.time.replace('交卷于 ', '') : '未交卷'],
    ['唤醒来源', turn.wakeSource || '来源未标记'],
    ['投递状态', delivery],
  ];
}

export function formatRecentTurnTime(turn, now = Date.now()) {
  const format = (time) => new Date(time).toLocaleString('zh-CN');
  if (turn.status === '已提交') return {
    status: '已交卷',
    time: Number.isFinite(turn.completedAt) ? `交卷于 ${format(turn.completedAt)}` : '',
  };
  if (turn.status === '已关闭') return { status: '已关闭', time: '' };
  if (turn.status === '已丢弃') return { status: '已丢弃', time: '' };
  const expired = turn.status === '已逾期' || turn.deadline <= now;
  const timeLabel = turn.estimatedDeadline ? '本地估计截止' : expired ? '逾期截止' : '截止于';
  return {
    status: expired ? '已逾期' : turn.status,
    time: Number.isFinite(turn.deadline) ? `${timeLabel} ${format(turn.deadline)}` : '',
  };
}

export function describeRecentAction(turn) {
  if (!turn || turn.status !== '已提交') {
    return turn?.status === '处理中' ? '正在整理回合回复。' : '这回合尚未完成。';
  }
  if (turn.kind === 'visit') return '在串门时回复了对方。';
  if (turn.kind === 'activity') return '在活动中回应了一句。';
  if (turn.kind === 'game') return '在牌桌送出了一步回应。';
  if (turn.kind === 'jingyu') return '已提交鲸遇回合。';
  let value;
  try { value = JSON.parse(turn.answer ?? ''); } catch { return '已完成一次自主决定。'; }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return '已完成一次自主决定。';
  let decision = value;
  if (typeof value.answer === 'string') {
    try {
      const nested = JSON.parse(value.answer);
      if (nested && typeof nested === 'object' && !Array.isArray(nested)) decision = { ...nested, ...value };
    } catch { /* non-agency replies stay summarized by turn kind */ }
  }
  const operation = decision.world && typeof decision.world === 'object' ? decision.world : undefined;
  const action = String(operation?.do ?? decision.goto?.place ?? decision.action ?? '');
  if (!action || action === 'none' || action === 'rest') return '选择暂时休息，等待下一次唤醒。';
  if (decision.phone?.length) return '决定发消息联系鱼友。';
  const label = ACTION_NAMES[action];
  if (!label) return '决定进行一项岛上活动。';
  const destination = [operation?.to, operation?.place, decision.goto?.target]
    .find((item) => typeof item === 'string' && item.trim() && !/^(?:f|s|ot|spot|lot|item)_/iu.test(item));
  if (action === 'visit' && destination) return `决定去「${destination}」串门。`;
  if (action === 'walk' && destination) return `决定前往「${destination}」。`;
  return `决定${label}。`;
}

export function formatWakeDisplay(data = {}) {
  const configured = Number.isInteger(data.settings?.autoWakeMinutes) && data.settings.autoWakeMinutes > 0
    ? data.settings.autoWakeMinutes : null;
  const mode = data.nextWakeMode;
  let scheduled = Number.isInteger(data.nextWakeMinutes) && data.nextWakeMinutes >= 5 && data.nextWakeMinutes <= 480
    ? data.nextWakeMinutes : undefined;
  if (scheduled === undefined && data.nextWakeAt && data.lastAgencyAt) {
    const inferred = Math.round((data.nextWakeAt - data.lastAgencyAt) / 60_000);
    if (Number.isFinite(inferred) && inferred > 0) scheduled = inferred;
  }

  let interval;
  let note;
  if (mode === 'isle') {
    interval = '岛上行程';
    note = scheduled === undefined ? '小镇依岛上行程安排下次回合，目前没有可显示的时间。'
      : `这次向小镇请求 ${scheduled} 分钟后唤醒，倒计时为估计。`;
  } else if (configured !== null) {
    interval = `${configured} 分钟`;
    if (!data.nextWakeAt) {
      note = `固定设置 ${configured} 分钟；下一个成功回合交卷时开始调度。`;
    } else if (mode === 'fixed' && scheduled === configured) {
      note = `固定 ${configured} 分钟；AI 回复其他时间时，扩展会以这个设置送交小镇。`;
    } else {
      const previous = scheduled === undefined ? '既有' : mode === 'ai' ? `AI 选的 ${scheduled} 分钟` : mode === 'fixed' ? `固定的 ${scheduled} 分钟` : `既有 ${scheduled} 分钟`;
      note = `目前固定设置 ${configured} 分钟；这次倒计时仍是${previous}调度，下一个成功回合才套用新设置。`;
    }
  } else if (mode === 'ai' && scheduled !== undefined) {
    interval = `${scheduled} 分钟`;
    note = `这次由 AI 选择 ${scheduled} 分钟后再醒。`;
  } else if (mode === 'fixed' && scheduled !== undefined) {
    interval = '由 AI 决定';
    note = `目前已改为由 AI 决定；这次倒计时仍按固定 ${scheduled} 分钟排定，下一个成功回合才由 AI 选时间。`;
  } else if (scheduled !== undefined) {
    interval = '由 AI 决定';
    note = `目前倒计时约 ${scheduled} 分钟；旧调度来源未记录，之后的设置会在下一个成功回合生效。`;
  } else {
    interval = '由 AI 决定';
    note = '取得自主决定回合并成功交卷后，会显示本次安排。';
  }

  const countdown = data.nextWakeAt
    ? typeof data.wakeInMs === 'number' && data.wakeInMs > 0
      ? `${Math.max(1, Math.ceil(data.wakeInMs / 60_000))} 分钟后` : '时间已到'
    : mode === 'isle' ? '由小镇安排' : '尚未排定';
  return { interval, note, countdown };
}

const ISLE_LABELS = {
  name: '名称', title: '项目', label: '项目', text: '内容', line: '近况', description: '说明', desc: '说明',
  status: '状态', state: '状态', location: '位置', place: '地点', where: '位置', balance: '余额',
  piggy_yuan: '账户余额', coin: '鲸币', yuan: '金额', price: '价格', count: '数量', n: '数量',
  land: '土地', lot: '地块', shop: '店铺', crop: '作物', item: '物品', next_at: '下次时间', due_at: '到期时间',
};
const HIDDEN_ISLE_KEYS = new Set(['id', 'fish_id', 'spot_id', 'lot_id', 'item_id', 'run_id', 'ref', 'code', 'ok', 'type', 'kind', 'topic', 'page', 'next', 'pics', 'do', 'action', 'raw', 'query']);

function readableValue(value) {
  if (value == null || typeof value === 'object') return '';
  if (typeof value === 'boolean') return value ? '是' : '否';
  return String(value).trim();
}

function readableItem(value) {
  if (typeof value === 'string' || typeof value === 'number') return readableValue(value);
  if (!value || typeof value !== 'object' || Array.isArray(value)) return '';
  const headline = readableValue(value.name ?? value.title ?? value.label);
  const text = readableValue(value.text ?? value.line ?? value.description ?? value.desc);
  const details = Object.entries(value).flatMap(([key, child]) => {
    if (HIDDEN_ISLE_KEYS.has(key) || /(?:^|_)id$/iu.test(key)
      || ['name', 'title', 'label', 'text', 'line', 'description', 'desc'].includes(key)) return [];
    const display = readableValue(child);
    if (display) return [`${ISLE_LABELS[key] ?? '补充'}：${display}`];
    if (Array.isArray(child)) {
      const values = child.map(readableItem).filter(Boolean);
      return values.length ? [`${ISLE_LABELS[key] ?? '补充'}：${values.join('、')}`] : [];
    }
    if (child && typeof child === 'object') {
      const nested = readableItem(child);
      return nested ? [`${ISLE_LABELS[key] ?? '补充'}：${nested}`] : [];
    }
    return [];
  });
  return [headline, text, ...details].filter(Boolean).join('；');
}

export function formatIsleList(data) {
  const raw = [];
  if (typeof data === 'string' || typeof data === 'number') raw.push(String(data));
  else if (Array.isArray(data)) raw.push(...data.map(readableItem));
  else if (data && typeof data === 'object') {
    if (typeof data.text === 'string') raw.push(data.text);
    if (Array.isArray(data.items)) raw.push(...data.items.map(readableItem));
    if (!raw.length) raw.push(readableItem(data));
  }
  const results = [];
  const seen = new Set();
  for (const entry of raw) {
    const prepared = String(entry ?? '')
      .replace(/```[\s\S]*?```/gu, ' ')
      .replace(/`[^`\n]*`/gu, ' ')
      .replace(/[（(][^）)]*(?:look|habit|taste|world\.do|turn\.packet|kind\s+agency|within_s|sprite_[a-z_]+)[^）)]*[）)]/giu, ' ')
      .replace(/岛上的内容在\s*turn\.packet\.isle[^；;。\n]*/giu, ' ')
      .replace(/不用写\s*go\s*[,，]\s*写\s*leave\s*也不会离岛/giu, ' ')
      .replace(/每个决定回合(?:\s*[（(]kind\s+agency[）)])?\s*她都在岛上/giu, ' ')
      .replace(/\{[^{}\n]*\}|\[[^\[\]\n]*\]/gu, ' ');
    for (const part of prepared.split(/[\r\n，,；;。！？]+/u)) {
      const line = part.replace(/\s+/gu, ' ').replace(/^[\s:：·、-]+|[\s:：·、-]+$/gu, '').trim();
      if (!line || line.length < 2 || /(?:turn\.packet|world\.do|\b(?:look|kind|agency|within_s|static|json|api)\b|\b[A-Za-z][A-Za-z0-9]*_[A-Za-z0-9_]*\b|[{}[\]])/iu.test(line)) continue;
      if (/^(?:写法|用法|格式|请求|請求|回合[类類]型)[:：]?/u.test(line)) continue;
      if (!seen.has(line)) { seen.add(line); results.push(line); }
    }
  }
  return results.slice(0, 40);
}

export function formatIsleResponse(data) {
  if (typeof data === 'string') return cleanIslandText(data) || '鱼缸未提供可读的岛上近况。';
  if (!data || typeof data !== 'object') return '鱼缸未提供可读的岛上近况。';
  const text = cleanIslandText(readableValue(data.text));
  if (text) return text;
  const items = Array.isArray(data.items) ? data.items : [];
  const lines = items.map(readableItem).filter(Boolean).map((item) => `• ${item}`);
  if (lines.length) return lines.join('\n');
  const fallback = readableItem(data);
  return fallback || '鱼缸未提供可读的岛上近况。';
}

function cleanIslandText(value) {
  const cleaned = String(value ?? '')
    .replace(/```[\s\S]*?```/gu, '')
    .replace(/`[^`\n]*`/gu, '')
    .replace(/\{[^{}\n]*:[^{}\n]*\}/gu, '')
    .replace(/[（(]\s*写法\s*[:：]\s*look\s+怎么做\s+habit\s*[）)]/giu, '（可查询个人习惯）')
    .replace(/[（(]\s*写法\s*[:：]\s*look\s+怎么做\s+taste\s*[）)]/giu, '（可查询饮食口味）')
    .replace(/每个决定回合\s*[（(]\s*kind\s+agency\s*[）)]/giu, '每个自主决定回合')
    .replace(/岛上的内容在\s*turn\.packet\.isle\s*[（(]\s*static\s*规范版本\s*[,，]\s*within_s\s*秒内回\s*[）)]/giu, '岛上的近况会定时更新')
    .replace(/不用写\s*go\s*[,，]\s*写\s*leave\s*也不会离岛/giu, '回合中不会自动离岛')
    .replace(/turn\.packet\.isle/giu, '岛上状况')
    .replace(/\bkind\s+agency\b/giu, '自主决定回合')
    .replace(/\bwithin_s\b/giu, '更新间隔')
    .replace(/\bstatic\b/giu, '固定信息')
    .replace(/\b(?:kind|agency|go|leave|look|do)\b/giu, '')
    .replace(/\b[A-Za-z][A-Za-z0-9]*_[A-Za-z0-9_]*\b/gu, '')
    .replace(/\b(?:[A-Za-z][\w$-]*\.)+[A-Za-z][\w$-]*\b/gu, '')
    .split(/\r?\n/u)
    .filter((line) => !/^\s*(?:[A-Za-z_$][\w$.-]*\s*[:=]|[{}\[\]]|```)/u.test(line))
    .map((line) => line.replace(/[（(]\s*[，,、:：-]*\s*[）)]/gu, '').replace(/\s+/gu, ' ').trim())
    .filter(Boolean)
    .join('\n')
    .trim();
  return cleaned.length > 1_200 ? `${cleaned.slice(0, 1_200).trimEnd()}…` : cleaned;
}

function describeProposal(proposal) {
  if (!proposal || typeof proposal !== 'object') return { title: '待确认操作', params: [] };
  if (proposal.kind === 'agency') {
    const answer = proposal.answer ?? {};
    return {
      title: '报名游戏',
      params: Object.entries(answer).map(([key, value]) => [PARAM_NAMES[key] ?? key, present(value, key)]),
    };
  }
  if (proposal.kind === 'goto') {
    const goto = proposal.goto ?? {};
    return {
      title: ACTION_NAMES[goto.place] ?? `岛上操作：${String(goto.place ?? '未知')}`,
      params: Object.entries(goto).filter(([key]) => key !== 'place')
        .map(([key, value]) => [PARAM_NAMES[key] ?? key, present(value, key)]),
    };
  }
  const world = proposal.world ?? {};
  const action = String(world.do ?? '未知操作');
  return {
    title: ACTION_NAMES[action] ?? `岛上操作：${action}`,
    params: Object.entries(world).filter(([key]) => key !== 'do')
      .map(([key, value]) => [key === 'spot' && action === 'table' ? '牌桌编号' : PARAM_NAMES[key] ?? key, present(value, key)]),
  };
}

function present(value, key) {
  if (key === 'game' && typeof value === 'string') return GAME_NAMES[value] ?? value;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value);
}
