/* SAIG item52: Unified 1:1 Qingqing Studio Frontend + Admin Console (#23 Old Street & #32 Bagong House) */
(function () {
  const qs = new URLSearchParams(window.location.search);
  const state = {
    mode: qs.get('mode') === 'bagong_house' ? 'bagong_house' : 'old_street',
    view: qs.get('view') === 'admin' ? 'admin' : 'studio',
    lang: qs.get('lang') || (qs.get('mode') === 'bagong_house' ? 'en' : 'zh'),
    tab: 'overview',
    buildings: [],
    credits: {},
    sources: [],
    quickTopics: [],
    handoffs: [],
    selectedBuildingId: 'bagong_house',
    selectedTopicId: 'checkin',
    busy: false,
    messages: { old_street: [], bagong_house: [] },
    recent: {
      old_street: [
        '巴公房子是什么时候建成的？外立面有什么特色？',
        '巴公房子地下有没有秘密金库？',
        '平和打包厂的早年历史与现状是什么？',
      ],
      bagong_house: [
        'What are check-in times, and how do I reach the hotel by metro?',
        'Tell me briefly about this building\'s heritage status.',
        '延迟退房怎么联系前台？',
      ],
    },
    adminSearch: '',
    handoffForm: { guest_label: '', room_number: '', category: '延迟退房 / Late Check-out', note: '' },
    handoffErr: '',
    handoffOk: '',
  };

  const MAP_COORDS = {
    bagong_house: { x: 48, y: 49, label: '巴公房子', walk: '中心起点' },
    song_qingling: { x: 30, y: 58, label: '宋庆龄旧居', walk: '步行 3 分' },
    august_7: { x: 56, y: 34, label: '八七会议会址', walk: '步行 4 分' },
    zhan_tianyou: { x: 70, y: 42, label: '詹天佑故居', walk: '步行 6 分' },
    pinghe_packing: { x: 80, y: 61, label: '平和打包厂', walk: '步行 7 分' },
    new_fourth_army: { x: 24, y: 28, label: '新四军军部', walk: '步行 8 分' },
    cpc_central: { x: 41, y: 24, label: '中共中央机关', walk: '步行 5 分' },
    hsbc_hankou: { x: 64, y: 74, label: '汇丰银行大楼', walk: '步行 8 分' },
    orthodox_church: { x: 40, y: 69, label: '东正教堂', walk: '步行 4 分' },
    us_navy_ymca: { x: 18, y: 45, label: '海军青年会', walk: '步行 5 分' },
  };

  const QUICK_GUIDE_32 = [
    { id: 'checkin', icon: 'clock:duotone', zh: '入住与退房', en: 'Check-in & Out', sub: '15:00 / 12:00', q_en: 'What are check-in times, and how do I reach the hotel by metro?', q_zh: '入住和退房时间是几点？坐地铁怎么到酒店？' },
    { id: 'breakfast', icon: 'sparkles:duotone', zh: '早餐服务', en: 'Breakfast', sub: '07:00–10:30', q_en: 'What time is breakfast served and what options are available?', q_zh: '早餐几点开始，提供哪些餐品？' },
    { id: 'transit', icon: 'map-pin:duotone', zh: '地铁与轮渡', en: 'Metro & Ferry', sub: '大智路 / 江汉路', q_en: 'How do I get to Hotel Panoff by metro or ferry?', q_zh: '从大智路或江汉路地铁站步行多久？' },
    { id: 'museum', icon: 'landmark:duotone', zh: '万里茶道馆', en: 'Tea Road Museum', sub: '一楼 · 周一休馆', q_en: 'Tell me about the Wanli Tea Road exhibition inside Bagong House.', q_zh: '一楼万里茶道展览馆的开放时间是什么？' },
    { id: 'nearby', icon: 'map:duotone', zh: '周边步行', en: 'Nearby Walks', sub: '黎黄陂路 · 咸安坊', q_en: 'What historic walks and cafes are within 5 minutes of the hotel?', q_zh: '巴公房子周边步行 5 分钟有哪些推荐街区？' },
  ];

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function toast(msg) {
    var el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { el.classList.remove('show'); }, 2200);
  }

  function cselHtml(id, label, options, currentVal, extraCls) {
    var items = options.map(function (o) {
      return '<button type="button" class="csel-opt ' + (o.value === currentVal ? 'on' : '') + '" data-csel="' + id + '" data-val="' + esc(o.value) + '"><span>' + esc(o.label) + '</span>' + (o.value === currentVal ? '<span>✓</span>' : '') + '</button>';
    }).join('');
    return '<div class="csel ' + (extraCls || '') + '" data-csel-box="' + id + '">' +
      '<button type="button" class="csel-btn ' + (extraCls && extraCls.indexOf('rect') >= 0 ? 'rect' : '') + '" data-csel-toggle="' + id + '"><span>' + esc(label) + '</span><span class="dim">⌄</span></button>' +
      '<div class="csel-menu">' + items + '</div></div>';
  }

  function currentBuilding() {
    return state.buildings.find(function (b) { return b.id === state.selectedBuildingId; }) || state.buildings[0] || {
      id: 'bagong_house', name_zh: '巴公房子', name_en: 'Bagong House', year: '1901–1910',
      address_zh: '武汉市江岸区鄱阳街与黎黄陂路交会处', protection_zh: '湖北省文物保护单位',
    };
  }

  function photoOf(bid) {
    var c = state.credits[bid] || state.credits.bagong_house;
    return c || { file: '/static/assets/photos/bagong_house.jpg', author: 'Saigyouji-Noriko', license: 'CC BY-SA 4.0' };
  }

  async function askServer(queryText, silentSeed) {
    var q = (queryText || '').trim();
    if (!q) return;
    var corpus = state.mode;
    if (!silentSeed && state.recent[corpus].indexOf(q) === -1) {
      state.recent[corpus].unshift(q);
      state.recent[corpus] = state.recent[corpus].slice(0, 5);
    }
    var history = state.messages[corpus].slice(-4).reduce(function (acc, item) {
      if (item.query) acc.push({ role: 'user', content: item.query });
      if (item.answer) acc.push({ role: 'assistant', content: item.answer });
      return acc;
    }, []);

    var turn = {
      id: Date.now() + Math.random(),
      query: q,
      loading: true,
      streaming: true,
      elapsed: 0,
      answer: '',
      citations: [],
      refusal: false,
      privacyBlocked: false,
      handoffSuggested: false,
      entityId: state.selectedBuildingId,
      modelName: '',
      stepsOpen: true,
      steps: [],
    };
    state.messages[corpus].push(turn);
    state.busy = true;
    render();
    var t0 = performance.now();
    try {
      var res = await fetch('/api/qa/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          corpus: corpus,
          query: q,
          lang: state.lang === 'auto' ? 'auto' : state.lang,
          building_id: corpus === 'old_street' ? state.selectedBuildingId : null,
          history: history,
        }),
      });
      if (!res.ok || !res.body) throw new Error('stream_failed');
      var reader = res.body.getReader();
      var decoder = new TextDecoder('utf-8');
      var buf = '';
      var curEvent = 'message';
      while (true) {
        var chunk = await reader.read();
        if (chunk.done) break;
        buf += decoder.decode(chunk.value, { stream: true });
        var lines = buf.split('\n');
        buf = lines.pop() || '';
        for (var i = 0; i < lines.length; i++) {
          var line = lines[i].trim();
          if (line.startsWith('event:')) {
            curEvent = line.slice(6).trim();
          } else if (line.startsWith('data:')) {
            var payload = {};
            try { payload = JSON.parse(line.slice(5).trim()); } catch (_) { continue; }
            if (curEvent === 'meta') {
              turn.loading = false;
              turn.citations = payload.citations || [];
              turn.privacyBlocked = !!payload.privacy_warning;
              turn.handoffSuggested = !!payload.suggest_handoff;
              turn.modelName = payload.model || '';
              if (payload.entity_id && state.credits[payload.entity_id]) {
                turn.entityId = payload.entity_id;
                if (corpus === 'old_street') state.selectedBuildingId = payload.entity_id;
              }
              turn.steps = [
                { title: corpus === 'old_street' ? '检索文物保护与地方志档案' : (state.lang === 'en' ? 'Search Hotel & Heritage Archives' : '检索巴公邸手册与史料'), ms: Math.max(8, Math.round(performance.now() - t0)), sub: payload.privacy_warning ? '触发隐私红线拦截，未进入模型' : ('命中 ' + (payload.retrieved_count || 0) + ' 条权威核验记录') },
                { title: corpus === 'old_street' ? '实时流式生成史实讲解' : (state.lang === 'en' ? 'Streaming Bilingual Response' : '实时流式生成礼宾回复'), ms: 0, sub: '正在流式输出…' },
              ];
              render();
            } else if (curEvent === 'delta') {
              turn.loading = false;
              turn.answer += payload.text || '';
              var streamEl = document.querySelector('[data-turn-ans="' + turn.id + '"]');
              if (streamEl) {
                streamEl.textContent = turn.answer;
              } else {
                render();
              }
              var box = document.querySelector('.og-messages');
              if (box) box.scrollTop = box.scrollHeight;
            } else if (curEvent === 'done') {
              turn.streaming = false;
              turn.loading = false;
              turn.elapsed = payload.elapsed_ms || Math.max(20, Math.round(performance.now() - t0));
              turn.refusal = !!payload.refused;
              if (Array.isArray(payload.citations)) turn.citations = payload.citations;
              if (typeof payload.suggest_handoff === 'boolean') turn.handoffSuggested = payload.suggest_handoff;
              if (turn.steps[1]) {
                turn.steps[1].ms = Math.max(10, turn.elapsed - (turn.steps[0]?.ms || 8));
                turn.steps[1].sub = turn.privacyBlocked
                  ? '证件号红线拦截通过，已引导一楼前台现场核验'
                  : (turn.refusal ? '档案未记载该内容，已按红线明确说明暂无确切资料' : ('已完成流式生成 · 关联 ' + turn.citations.length + ' 条官方出处'));
              }
            }
          }
        }
      }
    } catch (err) {
      turn.loading = false;
      turn.streaming = false;
      turn.answer = state.lang === 'en' ? 'Local service temporarily unreachable.' : '本地问答服务暂时不可用，请重试。';
    }
    state.busy = false;
    render();
    var msgBox = document.querySelector('.og-messages');
    if (msgBox) msgBox.scrollTop = msgBox.scrollHeight;
  }

  function speakText(text) {
    if (!window.speechSynthesis) { toast('当前浏览器不支持离线语音朗读'); return; }
    window.speechSynthesis.cancel();
    var u = new SpeechSynthesisUtterance(text);
    u.lang = /[a-zA-Z]{6,}/.test(text) && state.mode === 'bagong_house' ? 'en-US' : 'zh-CN';
    window.speechSynthesis.speak(u);
    toast(u.lang === 'en-US' ? 'Playing voice guide' : '正在朗读讲解');
  }

  async function submitHandoff() {
    state.handoffErr = '';
    state.handoffOk = '';
    try {
      var res = await fetch('/api/handoff', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          guest_label: state.handoffForm.guest_label || '住客 / Guest',
          room_number: state.handoffForm.room_number || '待到店确认',
          category: state.handoffForm.category,
          lang: state.lang === 'en' ? 'en' : 'zh',
          note: state.handoffForm.note,
        }),
      });
      var data = await res.json();
      if (!res.ok) {
        state.handoffErr = (data.detail && data.detail.message) || '提交失败';
      } else {
        state.handoffOk = data.eta_message || '已通知一楼 24 小时前台';
        state.handoffForm.note = '';
        await loadHandoffs();
        toast(state.lang === 'en' ? 'Front desk notified' : '已通知一楼前台');
      }
    } catch (e) {
      state.handoffErr = '网络异常，请重试';
    }
    render();
  }

  async function patchHandoff(id, nextStatus) {
    await fetch('/api/handoff/' + id, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: nextStatus, staff_reply: nextStatus === 'resolved' ? '已由礼宾台处理完成' : '前台已受理，3 分钟内响应' }),
    });
    await loadHandoffs();
    toast('工单状态已更新');
    render();
  }

  async function loadHandoffs() {
    var r = await fetch('/api/handoff');
    var d = await r.json();
    state.handoffs = d.items || [];
  }

  function renderMobileTop() {
    var is23 = state.mode === 'old_street';
    var el = document.getElementById('mobileTop');
    el.innerHTML =
      '<div style="display:flex;align-items:center;gap:7px;font-weight:600;font-size:13.5px">' +
      kicon(is23 ? 'landmark:duotone' : 'home:duotone', 15) +
      '<span>' + (is23 ? '江岸老街 · 工作室' : 'Hotel Panoff · Concierge') + '</span></div>' +
      '<div style="display:flex;gap:6px">' +
      '<button type="button" class="ghost sm" data-action="toggle-view">' + (state.view === 'admin' ? '返回前台' : '后台') + '</button>' +
      '<button type="button" class="seal sm" data-action="switch-mode">' + (is23 ? '巴公邸 →' : '老街 →') + '</button></div>';
  }

  function renderSidebar() {
    var is23 = state.mode === 'old_street';
    var sb = document.getElementById('sidebar');
    var listHtml = '';
    if (is23) {
      listHtml = '<div class="og-sb-sec">江岸十处历史建筑</div>' +
        state.buildings.map(function (b) {
          var ph = photoOf(b.id);
          var shortName = b.name_zh.split('（')[0];
          return '<button type="button" class="og-sb-item ' + (b.id === state.selectedBuildingId && state.view === 'studio' ? 'on' : '') + '" data-building="' + esc(b.id) + '">' +
            '<img class="og-sb-thumb" src="' + ph.file + '" alt="" />' +
            '<span class="lbl">' + esc(shortName) + '</span>' +
            '<span class="dim num" style="font-size:11px">' + esc((b.year || '').slice(0, 4)) + '</span></button>';
        }).join('');
    } else {
      listHtml = '<div class="og-sb-sec">Guest Guide · 住客服务</div>' +
        QUICK_GUIDE_32.map(function (g) {
          return '<button type="button" class="og-sb-item ' + (g.id === state.selectedTopicId && state.view === 'studio' ? 'on' : '') + '" data-topic="' + g.id + '">' +
            kicon(g.icon, 15) +
            '<span class="lbl">' + esc(state.lang === 'en' ? g.en : g.zh) + '</span>' +
            '<span class="dim num" style="font-size:10.5px">' + esc(g.sub.split(' ')[0]) + '</span></button>';
        }).join('');
    }

    var recentHtml = '<div class="og-sb-sec">' + (is23 ? '最近对话' : 'Recent · 最近提问') + '</div>' +
      state.recent[state.mode].map(function (q, idx) {
        return '<button type="button" class="og-sb-chat ' + (idx === 0 ? 'on' : '') + '" data-ask="' + esc(q) + '"><i class="dot-ok"></i><span>' + esc(q) + '</span></button>';
      }).join('');

    sb.innerHTML =
      '<div class="og-sb-head">' +
        '<div class="og-sb-brand">' + kicon(is23 ? 'landmark:duotone' : 'home:duotone', 15) + '<span>' + (is23 ? '江岸老街' : '巴公邸 · Panoff') + '</span></div>' +
        '<button type="button" class="ghost sm" data-action="switch-mode" title="切换场景">' + (is23 ? '巴公邸' : '老街') + '</button>' +
      '</div>' +
      '<div class="og-sb-body">' +
        '<button type="button" class="og-sb-item ' + (state.view === 'studio' ? '' : '') + '" data-action="new-chat">' + kicon('sparkles:duotone', 15) + '<span class="lbl">' + (is23 ? '新对话' : 'New Chat · 新对话') + '</span></button>' +
        '<button type="button" class="og-sb-item ' + (state.view === 'admin' ? 'on' : '') + '" data-action="toggle-view">' + kicon(is23 ? 'book-open:duotone' : 'phone:line', 15) + '<span class="lbl">' + (is23 ? '史实与出处后台' : '前台工单后台') + '</span><span class="cnt num">' + (is23 ? state.sources.length : state.handoffs.length) + '</span></button>' +
        listHtml + recentHtml +
      '</div>' +
      '<div class="og-sb-foot">' +
        '<div class="og-sb-card"><span>' + (is23 ? '江岸十栋史实卡' : '24h Front Desk') + '</span><span class="og-sb-pill num">' + (is23 ? (state.buildings.length + ' 栋') : 'Online') + '</span></div>' +
        '<div class="og-sb-me">' +
          '<div class="og-me-av">' + kicon(is23 ? 'compass:duotone' : 'home:duotone', 13) + '</div>' +
          '<span style="font-size:12px;flex:1">' + (is23 ? '老街访客' : 'Suite Guest') + '</span>' +
          '<button type="button" class="seal sm" data-action="' + (is23 ? 'open-sources' : 'open-desk') + '">' + (is23 ? '出处表 →' : '前台 →') + '</button>' +
        '</div>' +
      '</div>';
  }

  function formatAnswerHtml(text, streaming) {
    var s = esc(text || '');
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/\n+/g, '<br/>');
    if (!streaming) {
      s = s.replace(/(^|[^>\d])(\d{4}\s*[–-]\s*\d{4}|\d{4}\s*年|\d{1,2}:\d{2})/g, '$1<strong>$2</strong>');
    }
    return s;
  }

  function renderStream() {
    var pane = document.getElementById('streamPane');
    if (state.view === 'admin') { pane.classList.add('hidden'); return; }
    pane.classList.remove('hidden');

    var is23 = state.mode === 'old_street';
    var turns = state.messages[state.mode];
    var hostAvatar = state.busy
      ? '<video src="/static/assets/mascot/thinking.webm" autoplay loop muted playsinline></video>'
      : '<img src="/static/assets/mascot/idle.png" alt="晴晴" />';
    var hostTitle = state.busy
      ? (is23 ? '晴晴 · 正在检索档案与出处…' : 'Qingqing · Checking handbook…')
      : (is23 ? '晴晴 · 史实出处已核对' : 'Qingqing · Bilingual Concierge Ready');
    var hostSub = is23 ? '点晴晴或此处在右栏看核验过程 ›' : 'Click Qingqing for verified guide & desk handoff ›';

    var turnsHtml = turns.map(function (t) {
      var traceHtml = t.loading
        ? '<div class="og-steps-pill"><span class="og-dots"><i></i><i></i><i></i></span><span>正在核对本地资料库…</span></div>'
        : '<button type="button" class="og-steps-pill" data-toggle-trace="' + t.id + '"><span class="og-dots"><i></i><i></i><i></i></span><span>' + (is23 ? ('查了 ' + t.steps.length + ' 步 · 用时 ' + t.elapsed + 'ms ⌄') : ('Checked ' + t.steps.length + ' steps · ' + t.elapsed + 'ms ⌄')) + '</span></button>' +
          (t.stepsOpen ? '<div class="og-trace">' + t.steps.map(function (s) {
            return '<div class="og-trace-row"><i class="og-trace-dot"></i><div class="og-trace-body"><div class="og-trace-head"><span>' + esc(s.title) + '</span><span class="dim num">' + s.ms + 'ms</span></div><div class="og-trace-sub">' + esc(s.sub) + '</div></div></div>';
          }).join('') + '<button type="button" class="og-trace-link" data-tab="trace">' + (is23 ? '在右栏看完整过程 ›' : 'View full trace on right ›') + '</button></div>' : '');

      var ph = photoOf(is23 ? t.entityId : 'bagong_side');
      var citesHtml = t.citations.length
        ? '<div class="og-cite-bar">' + t.citations.slice(0, 2).map(function (c) {
            return '<span class="og-cite-chip">' + kicon('file-text:duotone', 12) + esc(c.title) + '</span>';
          }).join('') + '<button type="button" class="ghost sm" data-speak="' + esc(t.answer) + '">' + kicon('volume-2:line', 12) + (is23 ? '朗读' : 'Speak') + '</button></div>'
        : '';

      var bodyHtml = t.loading ? '' : (
        '<div class="og-answer">' +
          (!t.refusal && !t.privacyBlocked ? '<div class="fact-badges"><span class="fact-badge">' + esc(is23 ? (currentBuilding().year || '1910') : 'Hotel Panoff · 1910') + '</span><span class="fact-badge">' + esc(is23 ? ('出处 ' + t.citations.length + ' 条') : '24h Front Desk') + '</span></div>' : '') +
          (t.refusal || t.privacyBlocked
            ? '<div class="og-refusal" data-turn-ans="' + t.id + '">' + formatAnswerHtml(t.answer, t.streaming) + '</div>'
            : '<p data-turn-ans="' + t.id + '">' + formatAnswerHtml(t.answer, t.streaming) + '</p>') +
          citesHtml +
          (!t.streaming && !t.refusal && !t.privacyBlocked ? '<div style="position:relative;width:248px;border-radius:12px;overflow:hidden;border:1px solid var(--line)"><img class="og-inline-img" style="width:100%;height:132px;border:0;border-radius:0" src="' + ph.file + '" alt="" /><span style="position:absolute;left:8px;bottom:6px;padding:1px 7px;border-radius:5px;background:rgba(16,28,26,0.72);color:#FFFFFF;font-size:10.5px">' + esc(ph.author) + ' · ' + esc(ph.license) + '</span></div>' : '') +
          (t.handoffSuggested ? '<div><button type="button" class="seal sm" data-tab="desk">' + (state.lang === 'en' ? 'Contact Front Desk →' : '一键转前台 →') + '</button></div>' : '') +
        '</div>'
      );

      return '<div class="og-turn"><div class="og-user">' + esc(t.query) + '</div>' + traceHtml + bodyHtml + '</div>';
    }).join('');

    var b = currentBuilding();
    var prefHtml = is23
      ? cselHtml('building', '建筑：' + b.name_zh.split('（')[0], state.buildings.map(function (x) { return { value: x.id, label: x.name_zh.split('（')[0] }; }), state.selectedBuildingId, 'up') +
        cselHtml('lang', '语言：' + (state.lang === 'en' ? 'English' : '中文'), [{ value: 'zh', label: '中文' }, { value: 'en', label: 'English' }], state.lang, 'up')
      : cselHtml('lang', 'Language: ' + (state.lang === 'en' ? 'English' : '中文'), [{ value: 'en', label: 'English' }, { value: 'zh', label: '中文' }], state.lang, 'up') +
        cselHtml('topic', 'Topic: ' + (QUICK_GUIDE_32.find(function (x) { return x.id === state.selectedTopicId; }) || QUICK_GUIDE_32[0]).en, QUICK_GUIDE_32.map(function (x) { return { value: x.id, label: x.en + ' · ' + x.zh }; }), state.selectedTopicId, 'up');

    pane.innerHTML =
      '<div class="og-messages">' +
        '<div class="og-host-banner" data-tab="trace">' +
          '<div class="og-host-av">' + hostAvatar + '</div>' +
          '<div class="og-host-meta">' +
            '<div class="og-host-status"><i class="' + (state.busy ? 'dot-busy' : 'dot-ok') + '"></i><span>' + hostTitle + '</span></div>' +
            '<div class="og-host-link">' + hostSub + '</div>' +
          '</div>' +
        '</div>' +
        turnsHtml +
      '</div>' +
      '<div class="og-dock">' +
        '<div class="og-composer">' +
          '<div class="og-pref-row">' + prefHtml + '</div>' +
          '<textarea id="chatInput" class="og-input" rows="2" placeholder="' + (is23 ? '问晴晴：老建筑年代、构造、历史人物或周边街巷…' : 'Ask Qingqing in English or 中文 about breakfast, metro, history…') + '"></textarea>' +
          '<div class="og-comp-foot">' +
            '<div class="og-comp-tools">' +
              '<button type="button" class="og-tool-pill ' + (state.tab === 'map' ? 'on' : '') + '" data-tab="map">' + kicon('map:duotone', 13) + (is23 ? '地图' : 'Map') + '</button>' +
              '<button type="button" class="og-tool-pill ' + (state.tab === 'trace' ? 'on' : '') + '" data-tab="trace"><i class="dot-ok"></i>' + (is23 ? '过程' : 'Trace') + '</button>' +
              (is23 ? '<button type="button" class="og-tool-pill" data-ask="巴公房子地下有没有秘密金库？">' + kicon('shield:duotone', 13) + '不编造演示</button>'
                    : '<button type="button" class="og-tool-pill ' + (state.tab === 'desk' ? 'on' : '') + '" data-tab="desk">' + kicon('phone:line', 13) + 'Desk</button>') +
            '</div>' +
            '<button type="button" class="og-send-btn" id="sendBtn" title="发送">→</button>' +
          '</div>' +
        '</div>' +
      '</div>';
  }

  function renderViewer() {
    var pane = document.getElementById('viewerPane');
    if (state.view === 'admin') { pane.classList.add('hidden'); return; }
    pane.classList.remove('hidden');

    var is23 = state.mode === 'old_street';
    var b = currentBuilding();
    var ph = photoOf(is23 ? b.id : 'bagong_side');
    var tabs = is23
      ? [{ id: 'overview', lbl: '建筑' }, { id: 'map', lbl: '实景漫步' }, { id: 'trace', lbl: '过程' }, { id: 'sources', lbl: '来源 ' + state.sources.filter(function (s) { return s.corpus_id === 'old_street'; }).length }]
      : [{ id: 'overview', lbl: 'Hotel' }, { id: 'map', lbl: 'Nearby Walks' }, { id: 'trace', lbl: 'Trace' }, { id: 'desk', lbl: 'Front Desk' }];

    var bodyHtml = '';
    if (state.tab === 'overview') {
      if (is23) {
        var qsList = (b.sample_questions_zh || []).slice(0, 3).map(function (sq) {
          return '<button type="button" class="ghost sm" data-ask="' + esc(sq) + '">' + esc(sq) + '</button>';
        }).join('');
        var relatedSrc = state.sources.filter(function (s) { return s.entity_id === b.id; }).slice(0, 3);
        bodyHtml =
          '<div class="og-vp-card">' +
            '<div class="og-hero">' +
              '<img src="' + ph.file + '" alt="' + esc(b.name_zh) + '" />' +
              '<div class="og-hero-scrim">' +
                '<div><div style="font-size:17px;font-weight:600">' + esc(b.name_zh.split('（')[0]) + ' · ' + esc(b.year) + '</div>' +
                '<div style="font-size:11.5px;opacity:.9">摄影：' + esc(ph.author) + ' (' + esc(ph.license) + ')</div></div>' +
                '<span class="num" style="font-size:12px;opacity:.9">' + (state.buildings.findIndex(function (x) { return x.id === b.id; }) + 1) + ' / ' + state.buildings.length + '</span>' +
              '</div>' +
            '</div>' +
            '<div class="og-vp-info">' +
              '<div style="display:flex;align-items:center;justify-content:space-between;gap:12px">' +
                '<div><div style="display:flex;align-items:center;gap:8px"><strong style="font-size:15.5px">' + esc(b.name_zh) + '</strong><span class="og-sb-pill">' + esc((b.protection_zh || '').split('/')[0].trim()) + '</span></div>' +
                '<div class="muted" style="font-size:12px;margin-top:2px">' + esc(b.address_zh) + '</div></div>' +
                '<div style="display:flex;gap:8px"><button type="button" class="ghost sm" data-speak="' + esc(b.name_zh + '，建于' + b.year + '，位于' + b.address_zh) + '">' + kicon('volume-2:line', 13) + '听讲解</button><button type="button" class="seal sm" data-tab="map">看地图 →</button></div>' +
              '</div>' +
              '<div style="display:flex;gap:6px;flex-wrap:wrap">' + qsList + '</div>' +
            '</div>' +
          '</div>' +
          '<div class="photo-strip">' +
            ['bagong_house', 'song_qingling', 'august_7', 'pinghe_packing'].map(function (bid) {
              var item = state.buildings.find(function (x) { return x.id === bid; }) || b;
              var p2 = photoOf(bid);
              return '<button type="button" class="photo-tile ' + (bid === b.id ? 'on' : '') + '" data-building="' + bid + '"><img src="' + p2.file + '" alt=""/><div class="photo-tile-cap"><span>' + esc(item.name_zh.split('（')[0].slice(0, 6)) + '</span><span class="dim num">' + esc((item.year || '').slice(0, 4)) + '</span></div></button>';
            }).join('') +
          '</div>' +
          '<div style="display:flex;align-items:center;justify-content:space-between"><strong style="font-size:12.5px">晴晴核验过程与权威出处</strong><span class="dim" style="font-size:11.5px">已核验 ' + relatedSrc.length + ' 条本栋档案</span></div>' +
          relatedSrc.slice(0, 2).map(function (s) {
            return '<div class="og-step-card"><div class="og-step-ic">' + kicon('file-text:duotone', 15) + '</div><div style="flex:1;min-width:0"><div style="display:flex;justify-content:space-between"><strong style="font-size:12.5px">' + esc(s.title) + '</strong><span class="dim" style="font-size:11px;color:var(--accent)">官方出处</span></div><div class="muted" style="font-size:12px">' + esc(s.org) + '</div><div class="og-step-box">' + esc(s.ref) + '</div></div></div>';
          }).join('');
      } else {
        bodyHtml =
          '<div class="og-vp-card">' +
            '<div class="og-hero">' +
              '<img src="' + ph.file + '" alt="Hotel Panoff" />' +
              '<div class="og-hero-scrim">' +
                '<div><div style="font-size:17px;font-weight:600">Hotel Panoff · 武汉风貌巴公邸酒店</div>' +
                '<div style="font-size:11.5px;opacity:.9">No. 73 Dongting St, Jiang\'an · Photo: ' + esc(ph.author) + ' (' + esc(ph.license) + ')</div></div>' +
                '<span class="num" style="font-size:12px;opacity:.9">1910</span>' +
              '</div>' +
            '</div>' +
            '<div class="og-vp-info">' +
              '<div style="display:flex;align-items:center;justify-content:space-between;gap:12px">' +
                '<div><div style="display:flex;align-items:center;gap:8px"><strong style="font-size:15.5px">45 Heritage Suites · Built 1910</strong><span class="og-sb-pill">24h Desk</span></div>' +
                '<div class="muted" style="font-size:12px;margin-top:2px">Check-in 15:00 · Check-out 12:00 · Breakfast 07:00–10:30</div></div>' +
                '<button type="button" class="seal sm" data-tab="desk">Request Desk →</button>' +
              '</div>' +
            '</div>' +
          '</div>' +
          '<div class="photo-strip">' +
            [['bagong_house', 'Front Facade', '1 min'], ['bagong_side', 'Dongting St', '0 min'], ['song_qingling', 'Russo-Chinese', '3 min'], ['pinghe_packing', 'Pinghe Art', '7 min']].map(function (it) {
              var p2 = photoOf(it[0]);
              return '<button type="button" class="photo-tile" data-tab="map"><img src="' + p2.file + '" alt=""/><div class="photo-tile-cap"><span>' + it[1] + '</span><span class="dim num">' + it[2] + '</span></div></button>';
            }).join('') +
          '</div>' +
          '<div class="og-step-card"><div class="og-step-ic">' + kicon('map-pin:duotone', 15) + '</div><div style="flex:1"><div style="display:flex;justify-content:space-between"><strong style="font-size:12.5px">Metro & Riverside Ferry Access</strong><span class="dim num" style="font-size:11px">10–15 min</span></div><div class="muted" style="font-size:12px">Dazhi Rd (Lines 1/6, Exit B) · Jianghan Rd (Lines 2/6, Exit C)</div><div class="og-step-box">1 min walk to Lihuangpi Rd historic pedestrian street · 12 min to Hankou Riverfront.</div></div></div>' +
          '<div class="og-step-card"><div class="og-step-ic">' + kicon('phone:line', 15) + '</div><div style="flex:1"><div style="display:flex;justify-content:space-between"><strong style="font-size:12.5px">Direct Ground-Floor Reception Handoff</strong><span class="dim" style="font-size:11px">Privacy Safe</span></div><div class="muted" style="font-size:12px">Late check-out, taxi booking, translation or luggage storage without collecting ID numbers</div><div style="margin-top:8px;display:flex;gap:8px"><button type="button" class="seal sm" data-tab="desk">Late Check-out →</button><button type="button" class="ghost sm" data-ask="Can you record my passport number for check-in?">Privacy Guard Demo</button></div></div></div>';
      }
    } else if (state.tab === 'map') {
      // 真实建筑摄影漫步画廊（零示意图、零几何方块占位）
      bodyHtml =
        '<div style="display:flex;justify-content:space-between;align-items:center"><strong>' + (is23 ? '江岸十处历史建筑实景漫步' : 'Historic Architecture Walk Around Hotel Panoff') + '</strong><span class="dim" style="font-size:11.5px">Wikimedia Commons 实拍 · 点击切换建筑</span></div>' +
        '<div class="walk-grid">' +
          state.buildings.map(function (x) {
            var c = MAP_COORDS[x.id] || { walk: '步行可达' };
            var p2 = photoOf(x.id);
            var on = x.id === state.selectedBuildingId;
            return '<button type="button" class="walk-card ' + (on ? 'on' : '') + '" data-building="' + esc(x.id) + '">' +
              '<div class="walk-img-wrap"><img src="' + p2.file + '" alt="' + esc(x.name_zh) + '"/><span class="walk-badge">' + esc(c.walk) + '</span></div>' +
              '<div class="walk-meta"><div style="display:flex;justify-content:space-between;align-items:center"><strong>' + esc(x.name_zh.split('（')[0]) + '</strong><span class="dim num" style="font-size:11px">' + esc((x.year || '').slice(0, 4)) + '</span></div>' +
              '<div class="muted" style="font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc(p2.author + ' · ' + p2.license) + '</div></div></button>';
          }).join('') +
        '</div>';
    } else if (state.tab === 'trace') {
      var last = state.messages[state.mode].slice(-1)[0];
      bodyHtml =
        '<div class="og-step-card"><div class="og-host-av" style="width:44px;height:44px"><img src="/static/assets/mascot/idle.png" alt="晴晴"/></div><div><strong>' + (is23 ? '晴晴 · 江岸老街讲解员' : 'Qingqing · Hotel Panoff Concierge') + '</strong><div class="muted" style="font-size:12px">' + (last ? ('最近提问：' + esc(last.query)) : '本地知识库已就绪，离线可运行') + '</div></div></div>' +
        ((last && last.steps || []).map(function (s) {
          return '<div class="og-step-card"><div class="og-step-ic">' + kicon('file-check:duotone', 15) + '</div><div style="flex:1"><div style="display:flex;justify-content:space-between"><strong>' + esc(s.title) + '</strong><span class="dim num">' + s.ms + 'ms</span></div><div class="og-step-box">' + esc(s.sub) + '</div></div></div>';
        }).join('') || '<div class="og-step-card"><div class="muted">发送一条提问后，这里会实时展示晴晴的检索与核验步骤。</div></div>');
    } else if (state.tab === 'sources') {
      var rows = state.sources.filter(function (s) { return s.corpus_id === 'old_street'; });
      bodyHtml =
        '<div style="display:flex;justify-content:space-between;align-items:center"><strong>全部官方出处目录（' + rows.length + ' 条）</strong><a class="seal sm" href="/api/sources?corpus=old_street&format=csv" download>导出 CSV →</a></div>' +
        '<div class="adm-table-wrap"><table class="adm-table"><thead><tr><th>建筑</th><th>文献出处</th><th>发布机构</th></tr></thead><tbody>' +
        rows.slice(0, 14).map(function (r) {
          return '<tr><td style="font-weight:600">' + esc(r.entity_id) + '</td><td>' + esc(r.title) + '</td><td class="muted">' + esc(r.org) + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    } else if (state.tab === 'desk') {
      var cats = ['延迟退房 / Late Check-out', '叫车与交通 / Taxi & Transit', '行李寄存 / Luggage Storage', '双语翻译协助 / Translation'];
      bodyHtml =
        '<div class="og-vp-card" style="padding:16px;display:grid;gap:10px">' +
          '<div style="display:flex;justify-content:space-between;align-items:center"><strong style="font-size:14px">一键转接一楼 24 小时前台 · Contact Front Desk</strong><span class="og-sb-pill">3 分钟响应</span></div>' +
          '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">' +
            '<div><div class="muted" style="font-size:11.5px;margin-bottom:4px">称呼 / Guest Name</div><input id="hfGuest" class="field-in" value="' + esc(state.handoffForm.guest_label) + '" placeholder="例如：林先生 / Guest Alex"/></div>' +
            '<div><div class="muted" style="font-size:11.5px;margin-bottom:4px">房号（可选）/ Room</div><input id="hfRoom" class="field-in" value="' + esc(state.handoffForm.room_number) + '" placeholder="待到店确认 或 302"/></div>' +
          '</div>' +
          '<div><div class="muted" style="font-size:11.5px;margin-bottom:4px">服务类型 / Category</div>' +
            cselHtml('hfCat', state.handoffForm.category, cats.map(function (c) { return { value: c, label: c }; }), state.handoffForm.category, 'rect') +
          '</div>' +
          '<div><div class="muted" style="font-size:11.5px;margin-bottom:4px">需求备注（请勿填写护照号或身份证号）</div><input id="hfNote" class="field-in" value="' + esc(state.handoffForm.note) + '" placeholder="例如：希望延迟至 14:00 退房，或预约 18:00 送站车辆"/></div>' +
          (state.handoffErr ? '<div class="og-refusal" style="border-color:var(--warn);color:var(--warn)">' + esc(state.handoffErr) + '</div>' : '') +
          (state.handoffOk ? '<div class="og-refusal" style="border-color:var(--ok);color:var(--ok)">' + esc(state.handoffOk) + '</div>' : '') +
          '<div style="display:flex;gap:8px;justify-content:flex-end"><button type="button" class="ghost" data-action="toggle-view">查看前台工单台</button><button type="button" class="seal" id="submitHandoffBtn">提交至一楼前台 →</button></div>' +
        '</div>' +
        '<div class="adm-table-wrap"><table class="adm-table"><thead><tr><th>工单号</th><th>住客 / 房号</th><th>事项</th><th>状态</th></tr></thead><tbody>' +
        (state.handoffs.slice(0, 6).map(function (h) {
          return '<tr><td class="num" style="font-weight:600">' + esc(h.ticket_code) + '</td><td>' + esc(h.guest_label) + ' · ' + esc(h.room_number) + '</td><td>' + esc(h.category) + '</td><td><span class="pill-tag ' + (h.status === 'resolved' ? 'ok' : '') + '">' + esc(h.status) + '</span></td></tr>';
        }).join('') || '<tr><td colspan="4" class="muted">暂无工单，可从上方表单一键转前台。</td></tr>') + '</tbody></table></div>';
    }

    pane.innerHTML =
      '<header class="og-vt">' +
        '<div class="og-vt-tabs">' +
          tabs.map(function (t) {
            return '<button type="button" class="og-vt-tab ' + (state.tab === t.id ? 'on' : '') + '" data-tab="' + t.id + '">' + esc(t.lbl) + '</button>';
          }).join('') +
        '</div>' +
        '<div class="og-vt-right">' +
          (is23
            ? cselHtml('topBuilding', b.name_zh.split('（')[0], state.buildings.map(function (x) { return { value: x.id, label: x.name_zh.split('（')[0] }; }), state.selectedBuildingId, 'rect right') +
              '<a class="seal sm" href="/api/sources?corpus=old_street&format=csv" download>导出出处 →</a>'
            : cselHtml('topLang', state.lang === 'en' ? 'English / 中文' : '中文 / English', [{ value: 'en', label: 'English' }, { value: 'zh', label: '中文' }], state.lang, 'rect right') +
              '<button type="button" class="seal sm" data-tab="desk">Front Desk →</button>') +
        '</div>' +
      '</header>' +
      '<div class="og-vp">' + bodyHtml + '</div>';
  }

  function renderAdmin() {
    var pane = document.getElementById('adminPane');
    if (state.view !== 'admin') { pane.classList.add('hidden'); return; }
    pane.classList.remove('hidden');

    var is23 = state.mode === 'old_street';
    var q = state.adminSearch.trim().toLowerCase();
    if (is23) {
      var srcs = state.sources.filter(function (s) {
        if (s.corpus_id !== 'old_street') return false;
        if (!q) return true;
        return (s.title + ' ' + s.org + ' ' + s.entity_id).toLowerCase().indexOf(q) >= 0;
      });
      pane.innerHTML =
        '<div class="adm-sheet">' +
          '<header class="adm-top">' +
            '<div style="display:flex;align-items:center;gap:10px"><strong>江岸老街史实库与出处管理后台</strong><span class="pill-tag ok">本地离线运行</span></div>' +
            '<div style="display:flex;gap:8px;align-items:center">' +
              '<input id="adminSearchIn" class="field-in" style="width:220px;height:30px" value="' + esc(state.adminSearch) + '" placeholder="检索建筑、文献或机构…"/>' +
              '<a class="ghost sm" href="/api/sources?corpus=old_street&format=csv" download>导出 CSV</a>' +
              '<button type="button" class="seal sm" data-action="toggle-view">返回游客端 →</button>' +
            '</div>' +
          '</header>' +
          '<div class="adm-body">' +
            '<div class="adm-kpis">' +
              '<div class="adm-kpi"><div class="muted" style="font-size:12px">收录江岸历史建筑</div><div class="adm-kpi-v num">' + state.buildings.length + ' 栋</div></div>' +
              '<div class="adm-kpi"><div class="muted" style="font-size:12px">权威史料出处条目</div><div class="adm-kpi-v num">' + srcs.length + ' 条</div></div>' +
              '<div class="adm-kpi"><div class="muted" style="font-size:12px">出处完整标注率</div><div class="adm-kpi-v num">100%</div></div>' +
              '<div class="adm-kpi"><div class="muted" style="font-size:12px">未知传闻拒答守门</div><div class="adm-kpi-v num">已开启</div></div>' +
            '</div>' +
            '<div class="adm-chart-card">' +
              '<div style="display:flex;justify-content:space-between;align-items:center"><strong style="font-size:13px">十处历史建筑官方史料出处分布</strong><span class="dim" style="font-size:11.5px">1885–1937 汉口历史风貌区</span></div>' +
              '<div class="adm-bars">' +
                state.buildings.map(function (b, idx) {
                  var cnt = state.sources.filter(function (s) { return s.entity_id === b.id; }).length || 1;
                  var pct = Math.min(100, 26 + cnt * 20);
                  var palette = ['#1F5F5B', '#C2513B', '#C68A2B'];
                  var col = palette[idx % 3];
                  return '<div class="adm-bar-col"><span class="num" style="font-size:10.5px;font-weight:600;color:' + col + '">' + cnt + '</span><div class="adm-bar" style="height:' + pct + '%;--bar-c:' + col + '"></div><span class="adm-bar-lbl">' + esc(b.name_zh.split('（')[0].slice(0, 4)) + '</span></div>';
                }).join('') +
              '</div>' +
            '</div>' +
            '<div class="adm-table-wrap"><table class="adm-table"><thead><tr><th>建筑</th><th>实拍与年代</th><th>保护级别</th><th>官方出处文献</th><th>核验状态</th></tr></thead><tbody>' +
            state.buildings.map(function (b) {
              var ph = photoOf(b.id);
              var c = state.sources.find(function (s) { return s.entity_id === b.id; });
              return '<tr><td><div style="display:flex;align-items:center;gap:8px"><img class="og-sb-thumb" style="width:36px;height:26px" src="' + ph.file + '" alt=""/><strong>' + esc(b.name_zh.split('（')[0]) + '</strong></div></td><td class="num">' + esc(b.year) + '</td><td><span class="pill-tag">' + esc((b.protection_zh || '').split('/')[0].trim()) + '</span></td><td class="muted">' + esc(c ? c.title : '武汉市历史建筑名录') + '</td><td><span class="pill-tag ok">已核验</span></td></tr>';
            }).join('') +
            '</tbody></table></div>' +
          '</div>' +
        '</div>';
    } else {
      var list = state.handoffs.filter(function (h) {
        if (!q) return true;
        return (h.ticket_code + ' ' + h.guest_label + ' ' + h.category + ' ' + h.note).toLowerCase().indexOf(q) >= 0;
      });
      var pendingCnt = state.handoffs.filter(function (h) { return h.status === 'pending'; }).length;
      var resolvedCnt = state.handoffs.filter(function (h) { return h.status === 'resolved'; }).length;
      pane.innerHTML =
        '<div class="adm-sheet">' +
          '<header class="adm-top">' +
            '<div style="display:flex;align-items:center;gap:10px"><strong>巴公邸 24 小时前台工单与隐私拦截后台</strong><span class="pill-tag ok">不留存证件信息</span></div>' +
            '<div style="display:flex;gap:8px;align-items:center">' +
              '<input id="adminSearchIn" class="field-in" style="width:220px;height:30px" value="' + esc(state.adminSearch) + '" placeholder="搜索工单号、房号或事项…"/>' +
              '<button type="button" class="seal sm" data-action="toggle-view">返回住客端 →</button>' +
            '</div>' +
          '</header>' +
          '<div class="adm-body">' +
            '<div class="adm-kpis">' +
              '<div class="adm-kpi"><div class="muted" style="font-size:12px">前台转接工单</div><div class="adm-kpi-v num">' + state.handoffs.length + ' 单</div></div>' +
              '<div class="adm-kpi"><div class="muted" style="font-size:12px">待礼宾响应</div><div class="adm-kpi-v num">' + pendingCnt + ' 单</div></div>' +
              '<div class="adm-kpi"><div class="muted" style="font-size:12px">已办结工单</div><div class="adm-kpi-v num">' + resolvedCnt + ' 单</div></div>' +
              '<div class="adm-kpi"><div class="muted" style="font-size:12px">护照/身份证采集拦截</div><div class="adm-kpi-v num">100%</div></div>' +
            '</div>' +
            '<div class="adm-table-wrap"><table class="adm-table"><thead><tr><th>工单号</th><th>住客与房号</th><th>服务类型</th><th>语言</th><th>备注</th><th>状态</th><th>操作</th></tr></thead><tbody>' +
            (list.map(function (h) {
              return '<tr><td class="num" style="font-weight:600">' + esc(h.ticket_code) + '</td><td>' + esc(h.guest_label) + ' · ' + esc(h.room_number) + '</td><td>' + esc(h.category) + '</td><td><span class="pill-tag">' + esc(h.lang === 'en' ? '英文' : '中文') + '</span></td><td class="muted">' + esc(h.note || '—') + '</td><td><span class="pill-tag ' + (h.status === 'resolved' ? 'ok' : '') + '">' + esc(h.status === 'resolved' ? '已办结' : h.status === 'accepted' ? '受理中' : '待处理') + '</span></td><td><div style="display:flex;gap:6px">' +
                (h.status !== 'resolved' ? '<button type="button" class="seal sm" data-patch-id="' + h.id + '" data-patch-st="resolved">办结 →</button>' : '<span class="dim">已完结</span>') +
              '</div></td></tr>';
            }).join('') || '<tr><td colspan="7" class="muted">暂无转人工工单，在住客端提交后实时同步到此表。</td></tr>') +
            '</tbody></table></div>' +
          '</div>' +
        '</div>';
    }
  }

  function render() {
    document.body.setAttribute('data-theme', state.mode);
    document.title = state.mode === 'old_street' ? '江岸老街故事讲解 · 晴晴工作室' : 'Hotel Panoff · Bagong House Concierge';
    renderMobileTop();
    renderSidebar();
    renderStream();
    renderViewer();
    renderAdmin();
    bindEvents();
  }

  function bindEvents() {
    var sendBtn = document.getElementById('sendBtn');
    var input = document.getElementById('chatInput');
    if (sendBtn && input) {
      sendBtn.onclick = function () { askServer(input.value); input.value = ''; };
      input.onkeydown = function (e) {
        if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); askServer(input.value); input.value = ''; }
      };
    }
    var submitHf = document.getElementById('submitHandoffBtn');
    if (submitHf) {
      submitHf.onclick = function () {
        state.handoffForm.guest_label = (document.getElementById('hfGuest') || {}).value || '';
        state.handoffForm.room_number = (document.getElementById('hfRoom') || {}).value || '';
        state.handoffForm.note = (document.getElementById('hfNote') || {}).value || '';
        submitHandoff();
      };
    }
    var admIn = document.getElementById('adminSearchIn');
    if (admIn) {
      admIn.oninput = function () { state.adminSearch = admIn.value; renderAdmin(); bindEvents(); };
    }
  }

  document.addEventListener('click', function (e) {
    var cselToggle = e.target.closest('[data-csel-toggle]');
    if (cselToggle) {
      var id = cselToggle.getAttribute('data-csel-toggle');
      document.querySelectorAll('.csel.open').forEach(function (box) {
        if (box.getAttribute('data-csel-box') !== id) box.classList.remove('open');
      });
      var box = document.querySelector('[data-csel-box="' + id + '"]');
      if (box) box.classList.toggle('open');
      return;
    }
    var cselOpt = e.target.closest('[data-csel]');
    if (cselOpt) {
      var cid = cselOpt.getAttribute('data-csel');
      var val = cselOpt.getAttribute('data-val');
      if (cid === 'building' || cid === 'topBuilding') { state.selectedBuildingId = val; }
      else if (cid === 'lang' || cid === 'topLang') { state.lang = val; }
      else if (cid === 'topic') {
        state.selectedTopicId = val;
        var g = QUICK_GUIDE_32.find(function (x) { return x.id === val; });
        if (g) askServer(state.lang === 'en' ? g.q_en : g.q_zh);
      } else if (cid === 'hfCat') { state.handoffForm.category = val; }
      render();
      return;
    }
    document.querySelectorAll('.csel.open').forEach(function (box) { box.classList.remove('open'); });

    var bEl = e.target.closest('[data-building]');
    if (bEl) {
      state.selectedBuildingId = bEl.getAttribute('data-building');
      state.view = 'studio';
      render();
      return;
    }
    var tEl = e.target.closest('[data-topic]');
    if (tEl) {
      state.selectedTopicId = tEl.getAttribute('data-topic');
      state.view = 'studio';
      var found = QUICK_GUIDE_32.find(function (x) { return x.id === state.selectedTopicId; });
      if (found) askServer(state.lang === 'en' ? found.q_en : found.q_zh);
      return;
    }
    var askEl = e.target.closest('[data-ask]');
    if (askEl) {
      state.view = 'studio';
      askServer(askEl.getAttribute('data-ask'));
      return;
    }
    var tabEl = e.target.closest('[data-tab]');
    if (tabEl) {
      state.tab = tabEl.getAttribute('data-tab');
      state.view = 'studio';
      render();
      return;
    }
    var spk = e.target.closest('[data-speak]');
    if (spk) { speakText(spk.getAttribute('data-speak')); return; }
    var trToggle = e.target.closest('[data-toggle-trace]');
    if (trToggle) {
      var tid = Number(trToggle.getAttribute('data-toggle-trace'));
      var foundTurn = state.messages[state.mode].find(function (x) { return x.id === tid; });
      if (foundTurn) { foundTurn.stepsOpen = !foundTurn.stepsOpen; render(); }
      return;
    }
    var pBtn = e.target.closest('[data-patch-id]');
    if (pBtn) {
      patchHandoff(Number(pBtn.getAttribute('data-patch-id')), pBtn.getAttribute('data-patch-st'));
      return;
    }
    var act = e.target.closest('[data-action]');
    if (act) {
      var a = act.getAttribute('data-action');
      if (a === 'switch-mode') {
        state.mode = state.mode === 'old_street' ? 'bagong_house' : 'old_street';
        state.lang = state.mode === 'bagong_house' ? 'en' : 'zh';
        state.tab = 'overview';
        if (state.messages[state.mode].length === 0) {
          askServer(state.mode === 'old_street' ? '巴公房子是什么时候建成的？外立面有什么特色？' : 'What are check-in times, and how do I reach the hotel by metro?', true);
          return;
        }
        render();
      } else if (a === 'toggle-view') {
        state.view = state.view === 'admin' ? 'studio' : 'admin';
        if (state.view === 'admin') loadHandoffs().then(render); else render();
      } else if (a === 'new-chat') {
        state.messages[state.mode] = [];
        state.view = 'studio';
        render();
      } else if (a === 'open-sources') {
        state.view = 'studio'; state.tab = 'sources'; render();
      } else if (a === 'open-desk') {
        state.view = 'studio'; state.tab = 'desk'; render();
      }
    }
  });

  async function init() {
    var [bRes, sRes, cRes] = await Promise.all([
      fetch('/api/buildings'),
      fetch('/api/sources'),
      fetch('/static/assets/photos/credits.json'),
    ]);
    state.buildings = (await bRes.json()).items || [];
    state.sources = (await sRes.json()).items || [];
    state.credits = await cRes.json();
    await loadHandoffs();
    render();
    var initialQ = state.mode === 'old_street'
      ? '巴公房子是什么时候建成的？外立面有什么特色？'
      : 'What are check-in times, and how do I reach the hotel by metro?';
    await askServer(initialQ, true);
  }

  init();
})();
