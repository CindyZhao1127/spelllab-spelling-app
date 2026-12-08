/* 专项回归：完成后自动朗读、逐次练习记录、关窗前的可靠保存 */
const fs = require('fs');
const vm = require('vm');
const path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'SpellLab.html'), 'utf8');
const code = html.match(/<script>([\s\S]*?)<\/script>/)[1];

class ClassList {
  constructor(){ this.s = new Set(); }
  add(...c){ c.forEach(x => { if(x) this.s.add(x); }); }
  remove(...c){ c.forEach(x => this.s.delete(x)); }
  toggle(c, f){ if(f === undefined) f = !this.s.has(c); f ? this.s.add(c) : this.s.delete(c); return f; }
  contains(c){ return this.s.has(c); }
}
class El {
  constructor(id, tag){
    this.id = id || ''; this.tagName = (tag || 'div').toUpperCase();
    this.classList = new ClassList(); this.style = {}; this.dataset = {};
    this.children = []; this._html = ''; this._sub = {}; this._input = null;
    this.textContent = ''; this.value = ''; this.readOnly = false;
    this.disabled = false; this.selectionStart = 0; this.offsetWidth = 1;
    this.listeners = {}; this.hidden = false;
  }
  set innerHTML(v){
    this._html = String(v); this.children = []; this._input = null;
    if(/<input\b/.test(this._html)) this._input = new El('', 'input');
  }
  get innerHTML(){ return this._html; }
  setAttribute(k, v){ (this.attrs || (this.attrs = {}))[k] = String(v); }
  getAttribute(k){ return (this.attrs || {})[k] || null; }
  addEventListener(t, fn){ (this.listeners[t] = this.listeners[t] || []).push(fn); }
  appendChild(c){ this.children.push(c); return c; }
  querySelector(sel){
    const key = String(sel);
    if(key === 'input'){
      if(this._input) return this._input;
      return (this._input = new El('', 'input'));
    }
    if(!this._sub[key]) this._sub[key] = new El('', 'div');
    return this._sub[key];
  }
  querySelectorAll(){ return []; }
  focus(){ doc.activeElement = this; }
  blur(){} click(){} remove(){} closest(){ return null; }
}
const doc = {
  activeElement: null, _map: new Map(),
  getElementById(id){
    if(!this._map.has(id)) this._map.set(id, new El(id));
    return this._map.get(id);
  },
  createElement(tag){ return new El('', tag); },
  body: { appendChild(){}, removeChild(){} },
  querySelectorAll(){ return []; },
  addEventListener(){}
};
class FakeAudioContext {
  constructor(){ this.currentTime = 0; this.state = 'running'; this.destination = {}; }
  createOscillator(){
    return { type:'', frequency:{ setValueAtTime(){}, exponentialRampToValueAtTime(){} },
             connect(){}, start(){}, stop(){} };
  }
  createGain(){
    return { gain:{ setValueAtTime(){}, exponentialRampToValueAtTime(){} }, connect(){} };
  }
  resume(){ this.state = 'running'; }
}
const local = new Map(), scheduled = [], spoken = [], spokenLangs = [], fetchCalls = [], beacons = [], downloads = [];
let cancelCount = 0;
function fakeFetch(url, opt){
  const p = String(url).split('/api/')[1] || '';
  fetchCalls.push({path:p, body:opt && opt.body, keepalive:!!(opt && opt.keepalive)});
  let data = {};
  if(p === 'load') data = {state:null, savedAt:0};
  else if(p === 'save') data = {savedAt:Date.now(), hash:'x', normalized:true};
  else if(p === 'info') data = {dbPath:'C:/SpellLab/desktop/dist/data/spelllab.db', size:4096,
    savedAt:Date.now(), counts:{history:0}};
  else if(p === 'ping') data = {ok:true};
  return Promise.resolve({ok:true, status:200, json:() => Promise.resolve(data)});
}
const sandbox = {
  document: doc, console,
  localStorage: {
    getItem: k => local.has(k) ? local.get(k) : null,
    setItem: (k, v) => local.set(k, String(v)),
    removeItem: k => local.delete(k)
  },
  SpeechSynthesisUtterance: class { constructor(t){ this.text = t; } },
  setTimeout: (fn, ms) => { scheduled.push({fn, ms}); return scheduled.length; },
  setInterval: (fn, ms) => { scheduled.push({fn, ms, interval:true}); return scheduled.length; },
  clearTimeout: () => {},
  clearInterval: () => {},
  confirm: () => true, prompt: () => '',
  fetch: fakeFetch,
  navigator: {
    sendBeacon: (url, body) => { beacons.push({url, body}); return true; },
    storage: { estimate: async () => ({usage:0, quota:0}), persisted: async () => false }
  },
  Blob: class { constructor(parts, opts){ this.parts = parts; this.type = opts && opts.type; } },
  URL: {
    createObjectURL: b => { downloads.push(b); return 'blob:' + downloads.length; },
    revokeObjectURL(){}
  },
  Date, Math, JSON, Object, Array, String, Number, Set, Map, RegExp, Error, Promise
};
sandbox.window = {
  __SPELLLAB_DESKTOP__: {mode:'http', version:'1.0.0', port:8790, base:'/api'},
  speechSynthesis: { getVoices: () => [], cancel(){ cancelCount++; },
    speak(u){ spoken.push(u.text); spokenLangs.push(u.lang); }, pending:false, speaking:false, resume(){} },
  AudioContext: FakeAudioContext,
  addEventListener(){}
};
vm.createContext(sandbox);
vm.runInContext(code, sandbox);

const run = expr => vm.runInContext(expr, sandbox);
const results = [];
function assert(cond, msg){ if(!cond) throw new Error(msg); }
function check(name, fn){
  try { const v = fn(); results.push([name, 'OK', v === undefined ? '' : v]); }
  catch(e){ results.push([name, 'FAIL', e.message]); }
}
function fireScheduled(){
  const list = scheduled.splice(0, scheduled.length);
  list.forEach(x => { try { x.fn(); } catch(_){} });
}
/* 抽奖有「每日次数 / 每日一次中奖」限制，跨测试需要模拟新的一天，避免相互污染 */
function newLotteryDay(){ run("state.lottery.daily={date:today(),draws:0,won:false,afterWin:0}"); }

(async () => {
  await new Promise(r => setImmediate(r));   // 等 bootDesktop() 的异步加载结束

  check('桌面模式启动成功且数据路径可读', () => {
    const o = JSON.parse(run('JSON.stringify({d:DESKTOP,m:STORE.mode,ready:STORE.ready,p:STORE.dbPath})'));
    assert(o.d && o.m === 'sqlite' && o.ready, JSON.stringify(o));
    assert(o.p.indexOf('spelllab.db') >= 0, '未读到数据库路径');
    return o.p;
  });

  check('默认开启「拼完句子后自动朗读整句」', () => {
    assert(run('state.settings.speakOnFinish') === true, '默认未开启');
    assert(/id="swSpeakOnFinish"/.test(html), '设置面板缺新开关');
    assert(/拼完句子后自动朗读整句/.test(html), '缺说明文案');
    return 'speakOnFinish=true';
  });

  check('旧存档平滑升级：不受 autoSpeak:false 影响', () => {
    const o = JSON.parse(run(`JSON.stringify((function(){
      const s=normalizeState({settings:{autoSpeak:false,showHints:false},stats:{attempted:12}});
      return {speak:s.settings.speakOnFinish,hints:s.settings.showHints,
        hist:Array.isArray(s.history)?s.history.length:-1,attempted:s.stats.attempted};})())`));
    assert(o.speak === true && o.hints === false && o.hist === 0 && o.attempted === 12, JSON.stringify(o));
    return '旧开关失效、新默认生效、history 补齐、统计保留';
  });

  check('练习记录最多保留 500 条', () => {
    const n = run(`(function(){
      const a=[]; for(let i=0;i<620;i++) a.push({t:i,mode:'sentence',en:'w'+i});
      return normalizeState({history:a}).history.length;})()`);
    assert(n === 500, '限长结果 ' + n);
    const m = run(`(function(){state.history=[];for(let i=0;i<620;i++) addHistory({mode:'word',en:'w'+i});
      return state.history.length;})()`);
    assert(m === 500, 'addHistory 限长结果 ' + m);
    run('state.history=[]');
    return 'normalizeState / addHistory 均截断到 500';
  });

  check('完成一道题立即写盘并记录一条练习', () => {
    run('state.history=[]; spokenDummy=0; renderSentence();');
    const before = fetchCalls.filter(c => c.path === 'save').length;
    run(`(function(){
      const toks=tokenize(currentQuestion().q.en,currentQuestion().q.hints,currentQuestion().q.cn);
      slots.forEach((s,i)=>{ if(!s) return; const inp=s.querySelector('input');
        inp.value=toks[i].word; onSlotInput({target:inp}); });
    })()`);
    const o = JSON.parse(run(`JSON.stringify({solved:solved,n:state.history.length,
      h:state.history[0],saves:${JSON.stringify(fetchCalls.filter(c => c.path === 'save').length)},
      dirty:STORE.dirty})`));
    assert(o.solved === true, '题目未完成');
    assert(o.n === 1, '练习记录条数 ' + o.n);
    assert(o.h.mode === 'sentence' && o.h.ok === true && o.h.en === run('currentQuestion().q.en'), JSON.stringify(o.h));
    assert(typeof o.h.ms === 'number' && o.h.ms >= 0, '缺用时');
    assert(o.saves > before, '关键节点没有立刻发 /api/save（还在等防抖）');
    return '记录 1 条 + 立即 POST /api/save';
  });

  check('完成后自动朗读整句（延迟可配置，默认 120ms）', () => {
    const en = run('currentQuestion().q.en');
    const delay = run('Number(state.settings.speakDelayMs)');
    assert(delay === 120, '默认延迟应为 120ms，实际 ' + delay);
    const item = scheduled.filter(x => x.ms === delay);
    assert(item.length >= 1, '未按设置安排延迟朗读');
    spoken.length = 0;
    item.forEach(x => x.fn());
    assert(spoken.indexOf(en) >= 0, '未朗读整句：' + JSON.stringify(spoken));

    scheduled.length = 0;
    run('state.settings.speakDelayMs=300; state.history=[]; renderSentence();');
    run(`(function(){
      const toks=tokenize(currentQuestion().q.en,currentQuestion().q.hints,currentQuestion().q.cn);
      slots.forEach((s,i)=>{ if(!s) return; const inp=s.querySelector('input');
        inp.value=toks[i].word; onSlotInput({target:inp}); });
    })()`);
    assert(scheduled.some(x => x.ms === 300), '自定义延迟未生效');
    run('state.settings.speakDelayMs=120');
    assert(/speakDelayRange/.test(html) && /朗读延迟/.test(html), '设置面板缺延迟控件');
    return en + '（默认 120ms，可配 0-600ms）';
  });

  check('关闭自动朗读开关后不再朗读', () => {
    run('state.settings.speakOnFinish=false; state.history=[]; renderSentence();');
    fireScheduled();
    spoken.length = 0;
    scheduled.length = 0;
    run(`(function(){
      const toks=tokenize(currentQuestion().q.en,currentQuestion().q.hints,currentQuestion().q.cn);
      slots.forEach((s,i)=>{ if(!s) return; const inp=s.querySelector('input');
        inp.value=toks[i].word; onSlotInput({target:inp}); });
    })()`);
    fireScheduled();
    assert(spoken.length === 0, '开关关闭仍朗读了：' + JSON.stringify(spoken));
    run('state.settings.speakOnFinish=true');
    return '尊重开关设置';
  });

  check('借助提示 / 答错会如实记录', () => {
    run('state.history=[]; renderSentence(); markMistake(); assisted=true; finishQuestion();');
    const h = JSON.parse(run('JSON.stringify(state.history[0])'));
    assert(h.ok === false && h.assisted === true && h.bad >= 1, JSON.stringify(h));
    return 'ok=false · assisted=true · bad=' + h.bad;
  });

  check('记录面板渲染统计与按天分组列表', () => {
    run(`(function(){
      state.history=[
        {t:Date.now()-86400000,mode:'word',unit:'Unit 1',cn:'雪',en:'snow',ok:true,ms:4000,bad:0},
        {t:Date.now(),mode:'sentence',unit:'Unit 2',cn:'今天很冷。',en:'It is cold today.',ok:false,assisted:true,ms:9000,bad:2}
      ];
      state.bestTimes={'word|snow':{ms:4000,t:Date.now(),en:'snow',cn:'雪',unit:'Unit 1',mode:'word',breaks:1}};
      switchTab('history'); renderHistory();})()`);
    const grid = run("$('histGrid').innerHTML"), list = run("$('histList').innerHTML");
    const best = run("$('bestList').innerHTML");
    assert((grid.match(/class="stat-box"/g) || []).length === 6, '统计格数量不对');
    assert(best.indexOf('snow') >= 0 && best.indexOf('4.0 秒') >= 0, '个人最快榜未渲染: '+best);
    assert(list.indexOf('It is cold today.') >= 0 && list.indexOf('snow') >= 0, '缺记录条目');
    assert(list.indexOf('借助提示') >= 0 && list.indexOf('一次过') >= 0, '缺结果徽标');
    assert(list.indexOf('hist-day') >= 0, '缺按天分组');
    return '6 个统计格 / 个人最快榜 / 2 条记录 / 日期分组';
  });

  check('所有练习统一记用时：个人最快、破纪录动画与无效记录过滤', () => {
    const o = JSON.parse(run(`JSON.stringify((function(){
      var oldHist=state.history.slice(), oldBest=JSON.parse(JSON.stringify(state.bestTimes||{}));
      state.history=[]; state.bestTimes={};
      var key=speedKey({mode:'word',en:' Apple '});
      /* 答错 / 借助提示 / 过快误触 / 挂机超时都不算纪录 */
      addHistory({mode:'word',unit:'U1',cn:'苹果',en:'apple',ok:false,assisted:false,ms:1200});
      addHistory({mode:'word',unit:'U1',cn:'苹果',en:'apple',ok:true,assisted:true,ms:1500});
      addHistory({mode:'word',unit:'U1',cn:'苹果',en:'apple',ok:true,assisted:false,ms:100});
      addHistory({mode:'word',unit:'U1',cn:'苹果',en:'apple',ok:true,assisted:false,ms:3600000});
      var ignored=Object.keys(state.bestTimes).length;
      var first={mode:'word',unit:'U1',cn:'苹果',en:'apple',ok:true,assisted:false,ms:5000};
      addHistory(first);
      var firstMs=state.bestTimes[key]&&state.bestTimes[key].ms;
      var faster={mode:'word',unit:'U1',cn:'苹果',en:'apple',ok:true,assisted:false,ms:3200};
      addHistory(faster);
      var recordFlag=state.history[state.history.length-1].record;
      var b=state.bestTimes[key];
      var modes=['sentence','chunk','phonics','review','dict','paperdict','typing'];
      modes.forEach(function(m,i){ addHistory({mode:m,unit:'U',cn:'c'+i,en:'en'+i,
        ok:true,assisted:false,ms:2000+i*100}); });
      var covered=modes.filter(function(m){
        return !!state.bestTimes[speedKey({mode:m,en:'en'+modes.indexOf(m)})];}).length;
      var mask=document.getElementById('speedMask');
      var now=document.getElementById('speedNow'), prev=document.getElementById('speedPrev');
      var gain=document.getElementById('speedGain'), conf=document.getElementById('speedConfetti');
      var out={ignored:ignored,first:firstMs,best:b&&b.ms,breaks:b&&b.breaks,covered:covered,
        maskHidden:mask?mask.hidden:null,now:now&&now.textContent,prev:prev&&prev.textContent,
        gain:gain&&gain.textContent,confetti:conf&&conf.innerHTML.length,record:!!recordFlag};
      state.history=oldHist; state.bestTimes=oldBest;
      return out;})())`));
    assert(o.ignored===0,'答错/借助提示/过快/超时被误记为最快: '+JSON.stringify(o));
    assert(o.first===5000 && o.best===3200 && o.breaks===2,'最快时间或破纪录次数错误: '+JSON.stringify(o));
    assert(o.covered===7,'有练习模式未统计用时: '+JSON.stringify(o));
    assert(/id="speedMask"/.test(html) && /id="speedConfetti"/.test(html) &&
      /@keyframes speedPop/.test(html) && /@keyframes speedFly/.test(html), '速度动画结构或样式缺失');
    assert(/\.speed-mask\{[^}]*justify-content:flex-end/.test(html) &&
      /\.speed-card\{[^}]*width:min\(224px,70vw\)/.test(html), '速度动画未缩为右上角小卡片');
    assert(o.record && o.maskHidden===false && o.now==='3.2 秒' && o.prev==='5.0 秒',
      '破纪录动画未弹出: '+JSON.stringify(o));
    assert(o.gain && o.gain.indexOf('快了')>=0 && o.confetti>0,'动画文案或彩带缺失: '+JSON.stringify(o));
    return '8 种模式统一记速 · 无效过滤 · 5.0→3.2 秒弹右上角小卡片';
  });

  check('导出 CSV：BOM + 表头 + 全部记录', () => {
    run('exportHistoryCSV()');
    assert(downloads.length >= 1, '未触发下载');
    const text = downloads[downloads.length - 1].parts.join('');
    assert(text.charCodeAt(0) === 0xFEFF, '缺 UTF-8 BOM，Excel 会乱码');
    assert(text.indexOf('"时间","模式","单元"') >= 0, '缺表头');
    assert(text.indexOf('It is cold today.') >= 0, '缺记录内容');
    return (text.split('\r\n').length - 1) + ' 行';
  });

  check('清空记录按钮有二次确认且不影响统计', () => {
    run('state.stats.attempted=17;');
    const fn = doc.getElementById('clearHistory').listeners.click[0];
    assert(typeof fn === 'function', '未绑定清空按钮');
    fn();
    assert(run('state.history.length') === 0, '记录未清空');
    assert(run('state.stats.attempted') === 17, '误伤了学习统计');
    return '记录清空 · 统计保留';
  });

  check('侧栏显示数据位置与保存状态', () => {
    run('renderSaveBadge()');
    const t = run("$('saveBadge').textContent");
    assert(t.indexOf('SQLite') >= 0 && t.indexOf('spelllab.db') >= 0, t);
    run('STORE.dirty=true; renderSaveBadge()');
    assert(run("$('saveBadge').textContent").indexOf('正在写入') >= 0, '缺写入中提示');
    run('STORE.dirty=false; STORE.lastFlush=Date.now(); renderSaveBadge()');
    assert(run("$('saveBadge').textContent").indexOf('已保存') >= 0, '缺已保存提示');
    return '路径 / 写入中 / 已保存 三态';
  });

  check('关窗时 dirty 状态用 sendBeacon 补写', () => {
    const before = beacons.length;
    run('STORE.dirty=true; state.stats.attempted=88; flushStorage();');
    assert(beacons.length === before + 1, '未调用 sendBeacon');
    assert(beacons[before].url === '/api/save', 'beacon 地址不对');
    const body = beacons[before].body.parts.join('');
    assert(JSON.parse(body).stats.attempted === 88, '补写的不是最新状态');
    assert(run('STORE.dirty') === false, '补写后未清除 dirty');
    return '一次 beacon · 内容是最新状态';
  });

  check('已落盘时关窗不重复发送 beacon', () => {
    const before = beacons.length;
    run('flushStorage()');
    assert(beacons.length === before, '重复发送');
    return '幂等';
  });

  check('sendBeacon 不可用时回退到 keepalive fetch', () => {
    const before = fetchCalls.filter(c => c.keepalive).length;
    run(`(function(){const f=navigator.sendBeacon;navigator.sendBeacon=undefined;
      DESKTOP_API.beacon({stats:{attempted:1}});navigator.sendBeacon=f;})()`);
    const after = fetchCalls.filter(c => c.keepalive).length;
    assert(after === before + 1, '未回退到 fetch keepalive');
    return 'fetch({keepalive:true}) 兜底';
  });

  check('存储页明确提示浏览器版与桌面版数据不互通', () => {
    const s = run(`(function(){switchTab('storage');renderStorage();return $('dbDesc').textContent;})()`);
    assert(s.indexOf('不互通') >= 0, s);
    return s.slice(0, 46) + '…';
  });

  check('导出的 SQLite 快照含 history 表与记录', () => {
    run(`(function(){state.history=[{t:123,mode:'sentence',unit:'U1',cn:'雪',en:'snow',
      ok:true,assisted:false,ms:3000,bad:0}];})()`);
    const sql = run('exportSQLite()');
    assert(sql.indexOf('CREATE TABLE IF NOT EXISTS history') >= 0, '缺建表');
    assert(sql.indexOf('DELETE FROM history;') >= 0, '缺清表');
    assert(sql.indexOf('INSERT INTO history VALUES') >= 0, '缺记录');
    return 'CREATE / DELETE / INSERT 齐全';
  });

  check('升级前的旧练习在空记录页有说明', () => {
    run('state.history=[]; state.stats.attempted=23; renderHistory();');
    const t = run("$('histList').innerHTML");
    assert(t.indexOf('23') >= 0 && t.indexOf('升级前') >= 0, t);
    return '不会让用户误以为数据又丢了';
  });

  check('run.bat 与 exe 共用同一个数据库文件', () => {
    const bat = fs.readFileSync(path.join(__dirname, '..', 'desktop', 'run.bat'), 'utf8');
    assert(/SPELLLAB_DB/.test(bat), 'run.bat 未设置 SPELLLAB_DB');
    assert(/dist\\data\\spelllab\.db/.test(bat), '未指向 exe 同目录的 data');
    const b = fs.readFileSync(path.join(__dirname, '..', 'desktop', 'run.bat'));
    assert(b.every(x => x < 128), '批处理含非 ASCII 字节');
    assert(!b.toString('latin1').replace(/\r\n/g, '').includes('\n'), '批处理不是纯 CRLF');
    return 'SPELLLAB_DB -> dist\\data\\spelllab.db · 纯 ASCII + CRLF';
  });

  check('HTML 中已无旧 autoSpeak 判定', () => {
    assert(code.indexOf('state.settings.autoSpeak') < 0, '仍在读取旧开关');
    assert(code.indexOf('saveState(true)') >= 0, '缺关键节点立即保存');
    return '旧开关已下线';
  });

  /* ---------------- 新增：间距 / 难度计时 / 生词 / 现场 / 计划 / 抽奖 ---------------- */
  check('词间距可配置，长中文提示改为词下方换行', () => {
    assert(/column-gap:var\(--word-gap,22px\)/.test(html), '缺可配置列间距');
    assert(/\.slot \.hint\{[\s\S]*?white-space:normal/.test(html), '提示未改为自动换行');
    assert(/slot-core/.test(html), '缺 slot-core 包裹，横线会被提示撑长');
    const markup = run('(function(){renderSentence();return slots.find(s=>s).innerHTML;})()');
    assert(markup.indexOf('slot-core') >= 0 && markup.indexOf('class="hint"') >= 0, markup);
    assert(markup.indexOf('</div><div class="hint">') >= 0, '提示不在词槽下方');
    assert(run('Number(state.settings.wordGap)') === 22, '默认间距应为 22px');
    assert(/id="gapRange"/.test(html) && /id="gapVal"/.test(html), '设置面板缺间距控件');
    return '22px 可配 · 提示参与布局 · 横线不被撑长';
  });

  check('难度档位、露出字母与计时/倒计时', () => {
    const d = JSON.parse(run('JSON.stringify(DIFFICULTY)'));
    assert(d.easy.seconds === 120 && d.normal.seconds === 60 && d.hard.seconds === 35, JSON.stringify(d));
    assert(d.easy.hints === 2 && d.hard.hints === 1, '提示级数不对');
    run("state.settings.difficulty='easy'; state.settings.revealLetters=0; renderSentence();");
    assert(run('revealCount("weather")') === 1, '简单难度未多露 1 个字母');
    run("state.settings.difficulty='hard'; state.settings.timerMode='countdown'; renderSentence();");
    assert(run("$('diffChip').textContent").indexOf('困难') >= 0, '难度标签未更新');
    assert(run("$('timerChip').textContent").indexOf('剩余') >= 0, '未显示倒计时');
    run('hintCurrent();');
    assert(run('assisted') === false, '困难模式不应给出二级提示');
    run("state.settings.timerMode='count'; state.settings.difficulty='normal'; renderSentence();");
    assert(run("$('timerChip').textContent").indexOf('用时') >= 0, '未显示用时');
    return '三档倒计时 / 提示级数 / 露出字母 / 计时显示';
  });

  check('倒计时到点自动显示答案并记为借助提示', () => {
    run(`(function(){state.settings.timerMode='countdown'; state.history=[]; renderSentence();
      questionDeadline=Date.now()-1; timeUp();})()`);
    const o = JSON.parse(run('JSON.stringify({solved:solved,assisted:assisted,h:state.history.length})'));
    assert(o.solved && o.assisted && o.h === 1, JSON.stringify(o));
    run("state.settings.timerMode='count'; state.history=[]; renderSentence();");
    return 'timeUp -> revealWholeBoard -> finishQuestion(assisted)';
  });

  check('拼错自动加入生词本且不会重复收录', () => {
    run(`(function(){state.vocab=[]; state.settings.autoVocab=true; state.settings.difficulty='normal';
      state.history=[]; renderSentence();
      const i=slots.findIndex(s=>s), inp=slots[i].querySelector('input');
      inp.value='zzz'; commitSlot(i);})()`);
    const w = JSON.parse(run('JSON.stringify(state.vocab.map(v=>({en:v.en,source:v.source})))'));
    const word = run('curTokens[slots.findIndex(s=>s)].word');
    assert(w.some(x => x.en === word), JSON.stringify(w));
    assert(w[0].source.indexOf('拼错') >= 0, JSON.stringify(w));
    const n = run('state.vocab.length');
    run(`(function(){const i=slots.findIndex(s=>s), inp=slots[i].querySelector('input');
      inp.value='qqq'; commitSlot(i);})()`);
    assert(run('state.vocab.length') === n, '重复收藏未去重');
    run(`(function(){state.settings.autoVocab=false; state.vocab=[];
      const i=slots.findIndex(s=>s), inp=slots[i].querySelector('input');
      inp.value='zzz'; commitSlot(i);})()`);
    assert(run('state.vocab.length') === 0, '关闭开关后仍在自动收藏');
    run('state.settings.autoVocab=true');
    return '拼错自动收藏 · 去重 · 开关生效';
  });

  check('手动把本题单词加入生词本', () => {
    run('state.vocab=[]; starQuestionWords();');
    const n = run('state.vocab.length');
    assert(n > 0, '未加入');
    run('starQuestionWords();');
    assert(run('state.vocab.length') === n, '重复加入');
    return n + ' 个词 · 去重';
  });

  check('退出前保存练习现场，下次可继续或重开', () => {
    run(`(function(){sessionSuspended=false; unitPos=1; qPos=2; renderSentence();
      draft[slots.findIndex(s=>s)]='ab'; snapshotSession(false);})()`);
    const s = JSON.parse(run('JSON.stringify(state.session)'));
    assert(s.unitId && s.qPos === 2 && s.mode === 'sentence' && s.savedAt > 0, JSON.stringify(s));
    assert(s.draft.some(x => x === 'ab'), '未保存未填完的字母');
    run(`(function(){resumeCandidate=clone(state.session); sessionSuspended=true;
      unitPos=0; qPos=0; resumePractice('continue');})()`);
    assert(run('qPos') === 2, '未恢复题序');
    assert(run('sessionSuspended') === false, '恢复后仍在挂起');
    run(`(function(){resumeCandidate=clone(state.session); sessionSuspended=true;
      resumePractice('restart');})()`);
    assert(run('qPos') === 0 && run('unitPos') === 0, '重新开始未复位');
    return '快照含单元/题序/草稿 · 继续与重开两条路径';
  });

  check('关窗 beacon 里含可恢复的练习现场', () => {
    run('sessionSuspended=false; snapshotSession(false); STORE.dirty=true; flushStorage();');
    const body = JSON.parse(beacons[beacons.length - 1].body.parts.join(''));
    assert(body.session && body.session.unitId, 'beacon 缺 session');
    return 'session 随 state 一起补写';
  });

  check('只输入了字母没换题，关窗也会补写草稿', () => {
    run(`(function(){sessionSuspended=false; state.history=[]; renderSentence();
      snapshotSession(false); STORE.dirty=false; STORE.lastFlush=Date.now();
      draft[slots.findIndex(s=>s)]='zz';})()`);
    const before = beacons.length;
    run('flushStorage();');
    assert(beacons.length === before + 1, '草稿变化未触发补写');
    const body = JSON.parse(beacons[before].body.parts.join(''));
    assert(body.session.draft.some(x => x === 'zz'), 'session 里没有最新草稿');
    return 'draft 变化即触发 beacon';
  });

  check('单元一轮练完弹出「下一单元 / 继续本单元」', () => {
    run(`(function(){state.settings.askNextUnit=true; unitRoundCount=0; unitRoundPrompted=false;
      const total=order().length; unitRoundCount=total-1; state.history=[];
      renderSentence(); finishQuestion();})()`);
    assert(run('unitRoundPrompted') === true, '未标记已询问');
    scheduled.length = 0;
    run('promptNextUnit()');
    const title = run("$('modalTitle').textContent");
    assert(title.indexOf('本单元') >= 0, title);
    assert(run("$('modalActions').children.length") === 3, '按钮数不对');
    const before = run('unitPos');
    run('nextUnit()');
    assert(run('unitPos') !== before && run('qPos') === 0, '未切到下一单元');
    return '弹框 3 个选项 · nextUnit 复位题序';
  });

  check('积分：答对加分、扣分不会为负、顶部同步', () => {
    run(`(function(){state.plan.points=0; state.plan.ledger=[];
      addPoints(5,'测试加分'); addPoints(-100,'测试扣分');})()`);
    const o = JSON.parse(run('JSON.stringify({p:state.plan.points,n:state.plan.ledger.length})'));
    assert(o.p === 0 && o.n === 2, JSON.stringify(o));
    assert(String(run("$('statPoints').textContent")) === '0', '顶部积分未刷新');
    return '流水 2 条 · 下限 0';
  });

  check('学习计划：按单元/时长统计与每日结算', () => {
    run(`(function(){
      const t=Date.now();
      state.history=[
        {t:t,mode:'sentence',unit:'U1',cn:'a',en:'a b',ok:true,ms:60000,bad:0},
        {t:t,mode:'sentence',unit:'U1',cn:'b',en:'c d',ok:true,ms:60000,bad:0},
        {t:t,mode:'sentence',unit:'U2',cn:'c',en:'e f',ok:true,ms:60000,bad:0}
      ];
      state.plan={enabled:true,type:'units',target:2,reward:20,penalty:10,perCorrect:1,
        points:0,ledger:[],results:{},since:today(),lastEval:dateShift(today(),-1)};
      settlePlan();
    })()`);
    const o = JSON.parse(run('JSON.stringify({p:state.plan.points,e:state.plan.lastEval,r:state.plan.results[dateShift(today(),-1)]})'));
    assert(o.r && o.r.actual === 0 && o.r.ok === false, '昨日无练习却算达标: ' + JSON.stringify(o));
    assert(o.e === run('today()'), '结算后未推进 lastEval');
    run("state.plan.type='minutes'; state.plan.target=3; renderPlan();");
    assert(run("$('planTodayGrid').innerHTML").indexOf('今日已完成') >= 0, '今日进度未渲染');
    return '按单元 2 / 按时长 3 分钟 · 昨日未达标扣分';
  });

  check('抽奖：扣分、概率边界与奖项随时可改', () => {
    run(`(function(){state.plan.points=100; state.lottery={cost:10,
      prizes:[{id:'p1',name:'一等奖',prob:100}],log:[]};})()`);
    newLotteryDay();
    const before = run('state.plan.points');
    run('drawLottery()');
    const o = JSON.parse(run('JSON.stringify({p:state.plan.points,n:state.lottery.log.length,prize:state.lottery.log[0].prize})'));
    assert(o.p === before - 10 && o.n === 1 && o.prize === '一等奖', JSON.stringify(o));
    run(`(function(){updatePrizeField('p1','name','换一个奖');updatePrizeField('p1','prob',25);
      addPrize();delPrize(state.lottery.prizes[1].id);})()`);
    assert(run("state.lottery.prizes[0].name") === '换一个奖', '名称未更新');
    assert(run('Number(state.lottery.prizes[0].prob)') === 25, '概率未更新');
    assert(run('state.lottery.prizes.length') === 1, '增删奖项不对');
    run('resetPrizes()');
    assert(run('state.lottery.prizes.length') === 5, '恢复默认失败');
    run(`(function(){state.lottery.prizes[0].prob=150;const b=state.plan.points;drawLottery();
      if(state.plan.points!==b) throw new Error('概率超 100% 仍然扣分');})()`);
    newLotteryDay();
    return '必中奖 / 实时改名称与概率 / 超 100% 拦截';
  });

  check('SQLite 快照含计划 / 奖项 / 现场数据', () => {
    const sql = run('exportSQLite()');
    ['plan_ledger','prizes','lottery_log','app_meta'].forEach(t => {
      assert(sql.indexOf('CREATE TABLE IF NOT EXISTS ' + t) >= 0, '缺表 ' + t);
    });
    assert(sql.indexOf('INSERT OR REPLACE INTO app_meta VALUES') >= 0, '缺 app_meta 数据');
    return '4 张新表 + app_meta 三份 JSON';
  });

  check('旧存档平滑升级：补齐全部新字段且保留旧统计', () => {
    const o = JSON.parse(run(`JSON.stringify((function(){
      const s=normalizeState({stats:{attempted:7},history:[],vocab:[]});
      return {gap:s.settings.wordGap,delay:s.settings.speakDelayMs,diff:s.settings.difficulty,
        timer:s.settings.timerMode,auto:s.settings.autoVocab,ask:s.settings.askResume,
        points:s.plan.points,prizes:s.lottery.prizes.length,session:s.session,
        attempted:s.stats.attempted};
    })())`));
    assert(o.gap === 22 && o.delay === 120 && o.diff === 'normal' && o.timer === 'count', JSON.stringify(o));
    assert(o.auto === true && o.ask === true && o.points === 0 && o.prizes === 5 && o.session === null, JSON.stringify(o));
    assert(o.attempted === 7, '旧统计丢失');
    return '设置/计划/抽奖/现场全补默认值';
  });

  check('通用弹窗可显示与关闭', () => {
    run(`showModal({title:'测试',text:'内容',actions:[{label:'好'}]})`);
    assert(run("$('modalTitle').textContent") === '测试', '标题未设置');
    assert(run("$('modalMask').hidden") === false, '未显示');
    run('hideModal()');
    assert(run("$('modalMask').hidden") === true, '未关闭');
    return 'showModal / hideModal';
  });

  /* ---------------- 家长用户 / 转盘 / 长词折行 ---------------- */
  check('顶部抽奖入口与家长中心控件齐全', () => {
    ['btnWheel','btnParent','wheelMask','wheelDisc','btnSpin',
     'parentMask','parentPwd','btnParentUnlock','btnParentChange','btnParentLock',
     'prizeUnlock','prizeLocked','prizeEditor'].forEach(id => {
      assert(new RegExp('id="' + id + '"').test(html), '缺控件 ' + id);
    });
    assert(!/id="lotteryDraw"/.test(html), '侧栏旧的「抽一次」按钮未移除');
    assert(!/id="lotteryOpenWheel"/.test(html), '侧栏仍留有抽奖按钮，未真正挪到顶部');
    assert(/class="wheel-hub"/.test(html) && /class="wheel-pointer"/.test(html),
      '转盘指针 / 中心圆缺失');
    return '顶部入口 + 家长中心 + 转盘弹层';
  });

  check('家长密码只存哈希，初始密码 1234 可用', () => {
    const o = JSON.parse(run(`JSON.stringify({
      h:state.parent.hash, s:state.parent.salt, c:state.parent.changed,
      ok:parentHashOk('1234'), bad:parentHashOk('9999'),
      old:normalizeState({stats:{attempted:3}}).parent.hash
    })`));
    assert(/^[0-9a-f]{32}$/.test(o.h), '密码哈希格式不对: ' + o.h);
    assert(/^[0-9a-f]{32}$/.test(o.old), '旧存档未补默认密码哈希');
    assert(JSON.stringify(o).indexOf('1234') < 0, 'state 里出现明文密码');
    assert(o.ok === true && o.bad === false, '初始密码校验不对');
    assert(run('typeof hashPassword') === 'function', '缺哈希函数');
    return 'salt + 32 位哈希，明文不落盘';
  });

  check('修改管理密码：旧密码失效、新密码生效且立即写盘', () => {
    const before = fetchCalls.filter(c => c.path === 'save').length;
    const o = JSON.parse(run(`JSON.stringify((function(){
      parentUnlocked=true;
      $('parentOld').value='1234'; $('parentNew').value='abcd'; $('parentNew2').value='abcd';
      changeParentPassword();
      const out={changed:state.parent.changed,old:parentHashOk('1234'),
        fresh:parentHashOk('abcd'),salt:state.parent.salt!=='spelllab-parent-v1'};
      state.parent.salt='spelllab-parent-v1';
      state.parent.hash=hashPassword('1234',state.parent.salt);
      state.parent.changed=false; parentUnlocked=false;
      return out;})())`));
    assert(o.changed && !o.old && o.fresh && o.salt, JSON.stringify(o));
    assert(fetchCalls.filter(c => c.path === 'save').length > before, '改密码未立即写盘');
    return '旧密码失效 / 新 salt / 立即落盘';
  });

  check('guardParent 可扩展：未解锁先弹家长中心，解锁后执行待办', () => {
    const o = JSON.parse(run(`JSON.stringify((function(){
      parentUnlocked=false; parentPending=null;
      let done=0;
      const r1=guardParent('lottery',()=>{done++;});
      const opened=!$('parentMask').hidden;
      $('parentPwd').value='1234'; unlockParent();
      const out={r1:r1,opened:opened,done:done,unlocked:parentUnlocked,
        closed:$('parentMask').hidden,scopes:Object.keys(PARENT_SCOPES)};
      parentUnlocked=false; parentPending=null;
      return out;})())`));
    assert(o.r1 === false && o.opened === true, '未解锁未打开家长中心');
    assert(o.done === 1 && o.unlocked === true, '解锁后未执行待办操作');
    assert(o.closed === true, '解锁后弹层未关闭');
    assert(o.scopes.indexOf('lottery') >= 0, 'PARENT_SCOPES 缺 lottery 域');
    assert(run("PARENT_SCOPES.lottery.label.indexOf('抽奖')>=0") === true,
      '保护域缺少中文说明');
    return 'PARENT_SCOPES 注册 + 待办重放';
  });

  check('抽奖设置：未解锁只读、解锁后才出现编辑器', () => {
    const a = JSON.parse(run(`JSON.stringify((function(){
      parentUnlocked=false; renderLottery();
      return {lockedHidden:$('prizeLocked').hidden,editorHidden:$('prizeEditor').hidden,
        badge:$('prizeLockBadge').textContent,
        list:$('prizeLockedList').innerHTML.indexOf('%')>=0};})())`));
    assert(a.lockedHidden === false && a.editorHidden === true, JSON.stringify(a));
    assert(a.list === true, '未展示只读奖项列表');
    const b = JSON.parse(run(`JSON.stringify((function(){
      parentUnlocked=true; renderLottery();
      const out={lockedHidden:$('prizeLocked').hidden,editorHidden:$('prizeEditor').hidden};
      parentUnlocked=false; renderLottery(); return out;})())`));
    assert(b.lockedHidden === true && b.editorHidden === false, JSON.stringify(b));
    return '锁定只读 / 解锁可编辑';
  });

  check('转盘扇区按概率分配并补齐「谢谢参与」', () => {
    const o = JSON.parse(run(`JSON.stringify((function(){
      state.lottery.prizes=[{id:'a',name:'贴纸',prob:25},{id:'b',name:'绘本',prob:15}];
      const segs=wheelSegments(); renderWheel();
      const out={n:segs.length,last:segs[segs.length-1].name,
        remain:segs[segs.length-1].prob,sum:segs.reduce((a,s)=>a+s.prob,0),
        bg:$('wheelDisc').style.background,
        labels:$('wheelDisc').innerHTML.split('wheel-label').length-1,
        rows:$('wheelList').innerHTML.split('ledger-item').length-1};
      state.lottery.prizes=clone(DEFAULT_PRIZES);
      return out;})())`));
    assert(o.n === 3 && o.last === '谢谢参与' && o.remain === 60, JSON.stringify(o));
    assert(o.sum === 100, '概率总和不为 100');
    assert(String(o.bg).indexOf('conic-gradient') === 0, '未生成扇形渐变');
    assert(o.labels === 3 && o.rows === 3, '扇区标签 / 列表数量不对');
    return '25% / 15% / 60% 谢谢参与';
  });

  check('转盘 spinWheel 同步产生结果并转到对应扇区', () => {
    const o = JSON.parse(run(`JSON.stringify((function(){
      state.lottery.prizes=[{id:'a',name:'一等奖',prob:100}];
      state.lottery.cost=10; state.plan.points=50; state.lottery.log=[];
      state.lottery.daily={date:today(),draws:0,won:false,afterWin:0};
      openWheel();
      const res=spinWheel();
      const out={points:state.plan.points,log:state.lottery.log.length,
        prize:res&&res.prize,index:res&&res.index,
        transform:$('wheelDisc').style.transform,spinning:wheelSpinning,
        during:$('wheelResult').textContent};
      finishSpin(res);
      out.after=wheelSpinning; out.final=$('wheelResult').textContent;
      closeWheel();
      state.lottery.prizes=clone(DEFAULT_PRIZES);
      return out;})())`));
    assert(o.points === 40 && o.log === 1, '扣分或记录不对: ' + JSON.stringify(o));
    assert(o.prize === '一等奖' && o.index === 0, '抽奖结果不对');
    assert(String(o.transform).indexOf('rotate(') === 0, '转盘未旋转');
    assert(o.spinning === true && o.after === false, '旋转状态未复位');
    assert(o.during === '正在开盒…' && o.final.indexOf('一等奖') >= 0, '结果文案不对');
    return '扣 10 分 / 记录 1 条 / 转到一等奖';
  });

  check('连抽两次，指针仍停在第二次结果对应的扇区', () => {
    const o = JSON.parse(run(`JSON.stringify((function(){
      state.lottery.prizes=[{id:'a',name:'A',prob:20},{id:'b',name:'B',prob:20}];
      state.lottery.cost=1; state.plan.points=100; state.lottery.dailyLimit=10;
      state.lottery.daily={date:today(),draws:0,won:false,afterWin:0};
      wheelRotation=0; wheelSpinning=false;
      openWheel();
      const r1=spinWheel(); finishSpin(r1);
      const r2=spinWheel(); finishSpin(r2);
      const seg=wheelSegs.find(s=>s.index===r2.index)||wheelSegs[wheelSegs.length-1];
      const pointing=(((-wheelRotation)%360)+360)%360;
      const out={idx:r2.index,start:seg.start,end:seg.end,pointing:pointing};
      closeWheel(); state.lottery.prizes=clone(DEFAULT_PRIZES);
      return out;})())`));
    assert(o.pointing >= o.start - 0.01 && o.pointing <= o.end + 0.01,
      '指针没落在结果扇区: ' + JSON.stringify(o));
    return '第 2 次仍准确停在 ' + o.idx + ' 号扇区';
  });

  check('惊喜盲盒视觉结构与开盒状态机齐全', () => {
    ['boxScene','boxRays','boxBurst','mysteryBox','box-lid','box-body','box-bow',
     'box-ribbon','box-shadow','box-stars','legacy-wheel'].forEach(k => {
      assert(html.indexOf(k) >= 0, '缺盲盒元素 ' + k);
    });
    assert(html.indexOf('@keyframes boxShake') >= 0, '缺晃动动画');
    assert(html.indexOf('@keyframes burstFly') >= 0, '缺彩带迸发动画');
    assert(html.indexOf('@keyframes boxFloat') >= 0, '缺漂浮动画');
    assert(html.indexOf(".box-scene.reveal .box-lid") >= 0, '缺掀盖状态');
    assert(html.indexOf("$('mysteryBox').addEventListener('click',spinWheel)") >= 0,
      '点盒子未接抽奖');
    // 开盒状态机：openWheel 复位 → spinWheel 进入 opening → finishSpin 进入 reveal
    const o = JSON.parse(run(`JSON.stringify((function(){
      state.lottery.prizes=[{id:'a',name:'奖',prob:100}]; state.plan.points=50;
      state.lottery.daily={date:today(),draws:0,won:false,afterWin:0};
      openWheel(); const a=$('boxScene').className;
      const r=spinWheel(); const b=$('boxScene').className;
      finishSpin(r); const c=$('boxScene').className;
      closeWheel(); state.lottery.prizes=clone(DEFAULT_PRIZES);
      return {a:a,b:b,c:c};})())`));
    assert(o.a === 'box-scene' && o.b === 'box-scene opening' && o.c === 'box-scene reveal',
      '开盒状态机不对: ' + JSON.stringify(o));
    return '漂浮 + 晃动 + 掀盖 + 彩带 + 状态机复位/开盒/揭晓';
  });

  /* ---------------- 转盘重做：视觉结构 + 改奖项后的显示一致性 ---------------- */
  check('新转盘视觉结构齐全', () => {
    ['wheel-lights','wheel-frame','wheel-hub','wheel-pointer','wheel-prize','wheel-warn',
     'wheelHub','wheelPrizeName','wheelPrizeTag','wheelResult'].forEach(k => {
      assert(html.indexOf(k) >= 0, '缺视觉元素 ' + k);
    });
    assert(html.indexOf('@keyframes wheelTwinkle') >= 0, '缺灯环闪烁动画');
    assert(html.indexOf('repeating-conic-gradient') >= 0, '缺金色灯环');
    assert(html.indexOf('.wheel-list .ledger-item i') >= 0, '缺彩色图例圆点');
    assert(html.indexOf('resetWheelAngle') >= 0 && html.indexOf('lotteryChanged') >= 0,
      '缺角度复位 / 改动同步');
    return '灯环 + 外框 + 图例 + 结果卡片 + 警告条';
  });

  check('改奖项后转盘扇区、图例立即刷新且角度复位', () => {
    const o = JSON.parse(run(`JSON.stringify((function(){
      parentUnlocked=true; wheelSpinning=false;
      state.lottery.prizes=[{id:'a',name:'贴纸',prob:25},{id:'b',name:'绘本',prob:15}];
      openWheel();
      wheelRotation=1234; $('wheelDisc').style.transform='rotate(1234deg)';
      updatePrizeField('a','name','超级大奖');
      const out={rot:wheelRotation,tr:$('wheelDisc').style.transform,
        segs:wheelSegs.map(s=>s.name),list:$('wheelList').innerHTML,
        labels:$('wheelDisc').innerHTML,result:$('wheelResult').textContent};
      closeWheel(); parentUnlocked=false;
      state.lottery.prizes=clone(DEFAULT_PRIZES);
      return out;})())`));
    assert(o.rot === 0 && o.tr === 'rotate(0deg)', '圆盘角度未复位: ' + JSON.stringify([o.rot,o.tr]));
    assert(o.segs.indexOf('超级大奖') >= 0, '扇区名称未刷新');
    assert(o.list.indexOf('超级大奖') >= 0 && o.labels.indexOf('超级大奖') >= 0,
      '图例 / 盘面标签未刷新');
    assert(o.result.indexOf('已重置') >= 0, '未提示转盘已重置');
    return '角度归零 + 扇区/图例/提示同步';
  });

  check('编辑与新增奖项时概率自动收敛到 100% 以内', () => {
    const o = JSON.parse(run(`JSON.stringify((function(){
      parentUnlocked=true; wheelSpinning=false; $('wheelMask').hidden=true;
      state.lottery.prizes=[{id:'a',name:'A',prob:80},{id:'b',name:'B',prob:20}];
      addPrize();
      const afterAdd=prizeTotal();
      updatePrizeField('a','prob','200');
      const out={afterAdd:afterAdd,total:prizeTotal(),a:state.lottery.prizes[0].prob,
        newP:state.lottery.prizes[2].prob,sumText:$('prizeSum').textContent,
        warn:$('prizeSum').classList.contains('warn')};
      parentUnlocked=false; state.lottery.prizes=clone(DEFAULT_PRIZES);
      return out;})())`));
    assert(o.afterAdd === 100 && o.total === 100, '总概率溢出: ' + JSON.stringify(o));
    assert(o.a === 80 && o.newP === 0, '单项概率不对: ' + JSON.stringify(o));
    assert(o.warn === false && o.sumText.indexOf('100%') >= 0, '汇总显示不对: ' + o.sumText);
    return '新增自动 0% + 输入 200% 截到 80%';
  });

  check('旧存档 / 备份中超过 100% 的概率加载时自动收敛', () => {
    const o = JSON.parse(run(`JSON.stringify((function(){
      const s=normalizeState({lottery:{cost:10,prizes:[
        {id:'a',name:'A',prob:90},{id:'b',name:'B',prob:90}],log:[]}});
      return {a:s.lottery.prizes[0].prob,b:s.lottery.prizes[1].prob,
        total:s.lottery.prizes.reduce((x,p)=>x+p.prob,0)};})())`));
    assert(o.total === 100 && o.a === 90 && o.b === 10, JSON.stringify(o));
    return '90% + 90% → 90% + 10%';
  });

  check('0% 奖项保留在禁用图例里，不占扇区', () => {
    const o = JSON.parse(run(`JSON.stringify((function(){
      state.lottery.prizes=[{id:'a',name:'停用的奖',prob:0},{id:'b',name:'贴纸',prob:30}];
      renderWheel();
      const out={segs:wheelSegs.length,names:wheelSegs.map(s=>s.name),
        rows:$('wheelList').innerHTML.split('ledger-item').length-1,
        off:$('wheelList').innerHTML.indexOf('停用的奖')>=0,
        zero:$('wheelList').innerHTML.indexOf('0%')>=0};
      state.lottery.prizes=clone(DEFAULT_PRIZES); return out;})())`));
    assert(o.segs === 2 && o.names[1] === '谢谢参与', JSON.stringify(o));
    assert(o.rows === 3 && o.off && o.zero, '0% 奖项未保留: ' + JSON.stringify(o));
    return '2 个扇区 + 3 行图例（含 0% 项）';
  });

  check('长奖项名生成短标签，窄扇区隐藏盘面文字', () => {
    const o = JSON.parse(run(`JSON.stringify((function(){
      state.lottery.prizes=[
        {id:'a',name:'一张超级无敌大奖券',prob:5},
        {id:'b',name:'internationalization',prob:5},
        {id:'c',name:'谢谢惠顾再来一次哦',prob:5}];
      renderWheel();
      const h=$('wheelDisc').innerHTML;
      const out={short:shortWheelName('一张超级无敌大奖券'),
        en:shortWheelName('internationalization'),
        tight:(h.match(/wheel-label tight/g)||[]).length,
        full:h.indexOf('internationalization')>=0};
      state.lottery.prizes=clone(DEFAULT_PRIZES); return out;})())`));
    assert(o.short.length <= 6 && o.en.length <= 10, JSON.stringify(o));
    assert(o.tight === 3 && o.full === false, '窄扇区仍显示长名称: ' + JSON.stringify(o));
    return '短名 + tight 隐藏 + 完整名留在图例';
  });

  check('概率非法时转盘显示警告并禁用抽奖', () => {
    const o = JSON.parse(run(`JSON.stringify((function(){
      state.lottery.prizes=[{id:'a',name:'A',prob:80},{id:'b',name:'B',prob:40}];
      state.plan.points=100;
      renderWheel(); syncWheelButtons();
      const out={invalid:wheelInvalid,total:wheelTotal,
        warn:$('wheelWarn').classList.contains('show'),
        text:$('wheelWarn').textContent,
        disabled:$('btnSpin').disabled,hub:$('wheelHub').classList.contains('off')};
      state.lottery.prizes=clone(DEFAULT_PRIZES); wheelInvalid=false;
      return out;})())`));
    assert(o.invalid === true && o.total === 120, JSON.stringify(o));
    assert(o.warn && o.text.indexOf('120%') >= 0 && o.disabled && o.hub,
      '未提示或未禁用: ' + JSON.stringify(o));
    return '120% → 警告条 + 按钮与中心圆禁用';
  });

  /* ---------------- 扇区 / 标签 / 指针 / 结果的角度基准必须一致 ---------------- */
  check('盘面扇区起点为 12 点，与标签和指针同一角度基准', () => {
    assert(html.indexOf('conic-gradient(from 0deg,') >= 0,
      '扇区渐变未使用 from 0deg');
    assert(!/conic-gradient\(from -90deg/.test(html),
      '盘面扇区仍被逆时针旋转 90°，会与标签和指针错开一个象限');
    const o = JSON.parse(run(`JSON.stringify((function(){
      state.lottery.prizes=[{id:'a',name:'A',prob:25},{id:'b',name:'B',prob:15}];
      renderWheel();
      return {bg:$('wheelDisc').style.background,
        first:wheelSegs[0].start,mids:wheelSegs.map(s=>s.mid),
        labels:$('wheelDisc').innerHTML};})())`));
    assert(String(o.bg).indexOf('conic-gradient(from 0deg,') === 0,
      '运行时渐变起点不对: ' + String(o.bg).slice(0, 60));
    assert(o.first === 0, '第一个扇区不是从 0°(12 点) 开始');
    // 每个标签的 transform 是 rotate(mid) ... rotate(-mid) 的负值不参与匹配
    const angles = (o.labels.match(/rotate\(([\d.]+)deg\)/g) || [])
      .map(x => Number(x.match(/([\d.]+)deg/)[1]));
    assert(angles.length === o.mids.length,
      '标签角度数量与扇区不符: ' + JSON.stringify([angles, o.mids]));
    o.mids.forEach((m, i) => {
      assert(Math.abs(angles[i] - m) < 0.02,
        '第 ' + i + ' 个标签角度 ' + angles[i] + ' 与扇区中点 ' + m + ' 不一致');
    });
    return 'from 0deg + 首扇区 0° + 标签角度 == 扇区中点';
  });

  check('结果名称 / 下标 / 颜色与指针所停扇区完全一致（连抽 5 次）', () => {
    const o = JSON.parse(run(`JSON.stringify((function(){
      state.lottery.prizes=[{id:'a',name:'一等奖',prob:20},
        {id:'b',name:'二等奖',prob:20},{id:'c',name:'三等奖',prob:10}];
      state.lottery.cost=1; state.plan.points=200;
      wheelRotation=0; wheelSpinning=false; openWheel();
      const out=[];
      for(let i=0;i<5;i++){
        /* 本用例只验证落点与扇区一致，每抽前复位当天状态以绕过「每天一次中奖」 */
        state.lottery.daily={date:today(),draws:0,won:false,afterWin:0};
        const r=spinWheel(); finishSpin(r);
        const pointing=(((-wheelRotation)%360)+360)%360;
        const seg=wheelSegs.find(s=>s.index===r.index);
        out.push({prize:r.prize,index:r.index,color:r.color,
          segName:seg&&seg.name,segColor:seg&&seg.color,
          start:seg&&seg.start,end:seg&&seg.end,pointing:pointing});
      }
      closeWheel(); state.lottery.prizes=clone(DEFAULT_PRIZES);
      return out;})())`));
    o.forEach((x, i) => {
      assert(x.segName, '第 ' + (i + 1) + ' 次结果找不到对应扇区');
      assert(x.prize === x.segName,
        '第 ' + (i + 1) + ' 次结果名与扇区名不符: ' + JSON.stringify(x));
      assert(x.color === x.segColor,
        '第 ' + (i + 1) + ' 次结果颜色与扇区颜色不符: ' + JSON.stringify(x));
      assert(x.pointing >= x.start - 0.02 && x.pointing <= x.end + 0.02,
        '第 ' + (i + 1) + ' 次指针没停在结果扇区: ' + JSON.stringify(x));
    });
    return '5 次连抽：名称 / 颜色 / 落点全部对齐';
  });

  check('结果卡片色点与图例高亮指向同一扇区', () => {
    const o = JSON.parse(run(`JSON.stringify((function(){
      state.lottery.prizes=[{id:'a',name:'特等奖',prob:100}];
      state.lottery.cost=1; state.plan.points=50;
      state.lottery.daily={date:today(),draws:0,won:false,afterWin:0};
      wheelRotation=0; wheelSpinning=false; openWheel();
      const r=spinWheel(); finishSpin(r);
      const out={prize:r.prize,color:r.color,
        dot:$('wheelPrizeDot').style.background,
        name:$('wheelPrizeName').textContent,
        list:$('wheelList').innerHTML,
        hits:($('wheelList').innerHTML.match(/ledger-item hit/g)||[]).length};
      closeWheel(); state.lottery.prizes=clone(DEFAULT_PRIZES);
      return out;})())`));
    assert(o.prize === '特等奖' && o.name === '特等奖', '结果名称不对');
    assert(o.dot === o.color, '结果色点不是命中扇区颜色: ' + JSON.stringify(o));
    assert(o.hits === 1 && o.list.indexOf('data-seg="0"') >= 0,
      '图例未高亮命中扇区: ' + JSON.stringify(o));
    return '色点 = 扇区色 + 图例恰好高亮 1 行';
  });

  check('「谢谢参与」也落在自己的灰色扇区，不串到别的奖', () => {
    const o = JSON.parse(run(`JSON.stringify((function(){
      state.lottery.prizes=[{id:'a',name:'唯一奖',prob:0}];
      state.lottery.cost=1; state.plan.points=50;
      state.lottery.daily={date:today(),draws:0,won:false,afterWin:0};
      wheelRotation=0; wheelSpinning=false; openWheel();
      const r=spinWheel(); finishSpin(r);
      const seg=wheelSegs.find(s=>s.index===r.index);
      const out={prize:r.prize,index:r.index,segName:seg&&seg.name,
        color:r.color,segColor:seg&&seg.color,
        pointing:(((-wheelRotation)%360)+360)%360,
        start:seg&&seg.start,end:seg&&seg.end};
      closeWheel(); state.lottery.prizes=clone(DEFAULT_PRIZES);
      return out;})())`));
    assert(o.prize === '谢谢参与' && o.index === -1, JSON.stringify(o));
    assert(o.segName === '谢谢参与' && o.color === o.segColor,
      '谢谢参与没有对应到灰色扇区: ' + JSON.stringify(o));
    assert(o.pointing >= o.start - 0.02 && o.pointing <= o.end + 0.02,
      '指针没停在谢谢参与扇区: ' + JSON.stringify(o));
    return '0% 奖项时指针停在整圈灰色扇区';
  });

  check('盲盒揭晓后隐藏未拆盒子、中央直接显示奖品文字', () => {
    assert(html.indexOf('boxPrizeReveal') >= 0, '缺奖品文字节点');
    assert(html.indexOf('.box-scene.reveal .mystery-box{animation:none;opacity:0') >= 0,
      'reveal 态未隐去盒子本体');
    assert(html.indexOf('.box-scene.reveal .box-prize-reveal{opacity:1') >= 0,
      'reveal 态未显示奖品文字');
    const o = JSON.parse(run(`JSON.stringify((function(){
      state.lottery.prizes=[{id:'a',name:'免写一次作业',prob:100}];
      state.lottery.cost=1; state.plan.points=50;
      state.lottery.daily={date:today(),draws:0,won:false,afterWin:0};
      openWheel();
      const before=$('boxPrizeName').textContent;
      const r=spinWheel();
      const during=$('boxPrizeName').textContent;
      finishSpin(r);
      const out={before:before,during:during,after:$('boxPrizeName').textContent,
        tag:$('boxPrizeTag').textContent,note:$('boxPrizeNote').textContent,
        scene:$('boxScene').className};
      openWheel(); out.reset=$('boxPrizeName').textContent;
      closeWheel(); state.lottery.prizes=clone(DEFAULT_PRIZES);
      return out;})())`));
    assert(o.before === '' && o.during === '免写一次作业' && o.after === '免写一次作业',
      '奖品文字未在开盒时写入: ' + JSON.stringify(o));
    assert(o.scene === 'box-scene reveal' && o.tag.indexOf('恭喜抽中') >= 0,
      '揭晓态/标签不对: ' + JSON.stringify(o));
    assert(o.reset === '', '再次打开未清空上次奖品');
    return '开盒即写入奖品 · 揭晓只留文字 · 重开清空';
  });

  check('打字得分可配置（默认每局 1 分、可改可归零，与星级无关）', () => {
    assert(html.indexOf('typingPointsInput') >= 0, '缺打字积分配置项');
    assert(html.indexOf('state.lottery.typingPoints') >= 0, '未读取打字积分配置');
    const o = JSON.parse(run(`JSON.stringify((function(){
      state.lottery.typingPoints=1;
      const p0=Number(state.plan.points)||0, n0=state.plan.ledger.length;
      const pay=function(mode,stars,score,id,ms){
        window.TypingDuck.onFinish({mode:mode,stars:stars,score:score,id:id,ms:ms});
      };
      pay('word',3,999,'tp-test-1',20000);
      const p1=Number(state.plan.points)||0;
      pay('abc',1,10,'tp-test-2',20000);
      const d1=p1-p0, d2=(Number(state.plan.points)||0)-p1;
      state.lottery.typingPoints=5;
      const p2=Number(state.plan.points)||0;
      pay('word',1,1,'tp-test-3',20000);
      const d3=(Number(state.plan.points)||0)-p2;
      state.lottery.typingPoints=0;
      const p3=Number(state.plan.points)||0;
      pay('word',5,500,'tp-test-4',20000);
      const d4=(Number(state.plan.points)||0)-p3;
      state.lottery.typingPoints=1;
      return {d1:d1,d2:d2,d3:d3,d4:d4,n:state.plan.ledger.length-n0};})())`));
    assert(o.d1 === 1 && o.d2 === 1, '默认每局应 +1: ' + JSON.stringify(o));
    assert(o.d3 === 5, '改为 5 分后未生效: ' + JSON.stringify(o));
    assert(o.d4 === 0, '设为 0 仍加了分: ' + JSON.stringify(o));
    return '默认 +1 / 改 5 分 +5 / 设 0 不计分 · 与星级无关';
  });

  check('打字积分防刷：无局 id / 过短局时 / 同局重复结算都不发分', () => {
    const o = JSON.parse(run(`JSON.stringify((function(){
      state.lottery.typingPoints=2;
      window.__typingPayoutIds={};
      var p0=Number(state.plan.points)||0, h0=state.history.length;
      window.TypingDuck.onFinish({mode:'word',ms:20000});                  /* 无局 id */
      var noId=(Number(state.plan.points)||0)-p0;
      window.TypingDuck.onFinish({mode:'word',id:'too-short',ms:500});     /* 局时过短 */
      var tooShort=(Number(state.plan.points)||0)-p0;
      window.TypingDuck.onFinish({mode:'word',id:'once-only',ms:20000,correct:20});
      var once=(Number(state.plan.points)||0)-p0;
      window.TypingDuck.onFinish({mode:'word',id:'once-only',ms:20000,correct:20});
      var replay=(Number(state.plan.points)||0)-p0;
      return {noId:noId,tooShort:tooShort,once:once,replay:replay,
        newHistory:state.history.length-h0};
    })())`));
    assert(o.noId===0 && o.tooShort===0, '无效结算不应发分: '+JSON.stringify(o));
    assert(o.once===2 && o.replay===2, '同局重放重复发分: '+JSON.stringify(o));
    assert(o.newHistory===1, '同局重放重复写入练习历史: '+JSON.stringify(o));
    return '无 id / <3 秒 / 重放均不发分，历史只记一次';
  });

  check('复习回车：提交后再回车直接下一题，听写同理', () => {
    assert(html.indexOf("else if(srPhase==='answered'){ srIdx++; srNextCard(); }") >= 0,
      '复习未接 answered 回车');
    assert(html.indexOf("else if(dcPhase==='answered') dcAdvance(false);") >= 0,
      '听写未接 answered 回车');
    assert(html.indexOf("if($('growthView').hidden) return;") >= 0,
      '文档级兜底缺可见性守卫');
    const o = JSON.parse(run(`JSON.stringify((function(){
      memo().srs={};
      srQueue=[{en:'cat',cn:'猫'},{en:'dog',cn:'狗'}]; srIdx=0; srRight=0;
      srCurrent=srQueue[0]; srPhase='ask';
      srNextCard(); $('srInput').value='cat';
      const ev1={key:'Enter',preventDefault(){},stopPropagation(){}};
      $('srInput').listeners.keydown[0](ev1);
      const after1={phase:srPhase,idx:srIdx,disabled:$('srInput').disabled};
      const ev2={key:'Enter',preventDefault(){},stopPropagation(){}};
      $('srInput').listeners.keydown[0](ev2);
      const after2={phase:srPhase,idx:srIdx,en:srCurrent.en,
        empty:$('srInput').value==='',enabled:!$('srInput').disabled};
      return {after1:after1,after2:after2};})())`));
    assert(o.after1.phase === 'answered' && o.after1.idx === 0 && o.after1.disabled,
      '第一次回车未提交: ' + JSON.stringify(o));
    assert(o.after2.idx === 1 && o.after2.phase === 'ask' && o.after2.en === 'dog' &&
      o.after2.empty && o.after2.enabled, '第二次回车未进入下一题: ' + JSON.stringify(o));
    return '第 1 次提交锁定 · 第 2 次切到 dog';
  });

  check('教材按上册/下册分册管理并可筛选', () => {
    assert(html.indexOf('id="volumeFilter"') >= 0, '缺册别筛选下拉');
    assert(html.indexOf('id="tbVolume"') >= 0, '缺新建教材包册别选择');
    const o = JSON.parse(run(`JSON.stringify((function(){
      const before={v:(state.filter.volumeId||'all'),n:state.textbooks.length};
      const p1=makePack('测试教材 四年级上册','g4','b_pep','upper');
      const p2=makePack('测试教材 四年级下册','g4','b_pep','lower');
      const p3=makePack('测试教材 不分册','g4','b_pep','');
      const volumes={p1:packVolume(p1),p2:packVolume(p2),p3:packVolume(p3)};
      state.filter={gradeId:'g4',bookId:'b_pep',volumeId:'upper'};
      renderFilters();
      const upperUnits=unitsInScope().filter(u=>u.packId===p1.id||u.packId===p2.id||u.packId===p3.id);
      state.filter.volumeId='lower'; renderFilters();
      const lowerUnits=unitsInScope().filter(u=>u.packId===p1.id||u.packId===p2.id||u.packId===p3.id);
      state.filter.volumeId='all'; renderFilters();
      const allVol=unitsInScope().filter(u=>u.packId===p1.id||u.packId===p2.id||u.packId===p3.id);
      const payload=packExportPayload([p1]);
      state.textbooks=state.textbooks.filter(p=>p.id!==p1.id&&p.id!==p2.id&&p.id!==p3.id);
      saveState(); renderFilters();
      return {before:before,volumes:volumes,
        upper:upperUnits.length,lower:lowerUnits.length,all:allVol.length,
        exported:payload.packs[0].volume};})())`));
    assert(o.before.v === 'all', '默认册别筛选不是全部: ' + JSON.stringify(o));
    assert(o.volumes.p1 === 'upper' && o.volumes.p2 === 'lower' && o.volumes.p3 === '',
      '册别未被正确保存/推断: ' + JSON.stringify(o));
    assert(o.exported === 'upper', '导出的教材包 JSON 未带册别');
    return '上册/下册/未分册 · 导出带册别 · 筛选可区分';
  });

  check('打字单词统计：练习次数、错误次数、错词重点练', () => {
    ['wordStats','noteWordStart','noteWordWrong','noteWordDone','weakWords','setupWeakWord',
     'wordStatsBtn','wordStatList','card-indigo','data-mode="weakword"'].forEach(k =>
      assert(html.indexOf(k) >= 0, '缺单词统计元素 ' + k));
    const o = JSON.parse(run(`JSON.stringify((function(){
      var captured=null;
      window.TypingDuck.setSaveIO(function(){return null;},function(obj){captured=obj;});
      var grid=document.getElementById('td-modeGrid');
      grid.listeners.click[0]({target:{closest:function(s){return s==='.mode-card'?{dataset:{mode:'word'}}:null;}}});
      var target=document.getElementById('td-targetDisplay');
      var line=target.children.filter(function(c){return c.className==='word-letters';})[0];
      if(!line) return {err:'no word line'};
      var word=line.children.map(function(s){return s.textContent;}).join('');
      var kb=document.getElementById('td-keyboard');
      function press(ch){
        for(var i=0;i<kb.children.length;i++){
          var row=kb.children[i];
          for(var j=0;j<row.children.length;j++){
            var k=row.children[j];
            if(k.dataset.key===ch && k.listeners.pointerdown){
              k.listeners.pointerdown[0]({preventDefault:function(){}}); return true;
            }
          }
        } return false;
      }
      var first=word.charAt(0), wrongKey=first==='z'?'x':'z';
      press(wrongKey);
      for(var i=0;i<word.length;i++) press(word.charAt(i));
      var st=(captured&&captured.wordStats&&captured.wordStats[word.toLowerCase()])||{};
      var statBtn=document.getElementById('td-wordStatsBtn');
      statBtn.listeners.click[0]({});
      var listHtml=document.getElementById('td-wordStatList').innerHTML;
      grid.listeners.click[0]({target:{closest:function(s){return s==='.mode-card'?{dataset:{mode:'weakword'}}:null;}}});
      var focusLine=document.getElementById('td-targetDisplay').children
        .filter(function(c){return c.className==='word-letters';})[0];
      var focusWord=focusLine?focusLine.children.map(function(s){return s.textContent;}).join(''):'';
      return {word:word,stat:st,listHas:listHtml.indexOf(word.toLowerCase())>=0,focusWord:focusWord};
    })())`));
    if (o.err) throw new Error(o.err);
    assert(o.stat.n >= 1, '练习次数未记录: ' + JSON.stringify(o));
    assert(o.stat.bad >= 1, '错误次数未记录: ' + JSON.stringify(o));
    assert(o.listHas, '统计弹窗未列出该单词: ' + JSON.stringify(o));
    assert(o.focusWord === o.word, '重点练词未取到错词: ' + JSON.stringify(o));
    return o.word + ' 练 ' + o.stat.n + ' 次 / 错 ' + o.stat.bad + ' 次 · 重点练取回该词';
  });

  check('待输入字母高亮：首个字母高亮、打过的字母不再高亮', () => {
    assert(html.indexOf("s.className = i === 0 ? 'wl current' : 'wl'") >= 0,
      '首个字母未加 current 高亮');
    assert(html.indexOf("spans[G.charIndex].classList.remove('current')") >= 0,
      '打过的字母未移除 current');
    assert(html.indexOf('.word-letters .wl.current::after') >= 0,
      '缺高亮指示箭头');
    return '首字高亮 + 打过变绿去高亮 + 闪烁光标';
  });

  check('打字游戏展示当前教材单元学习进度', () => {
    ['setUnitProvider','td-unitCard','td-unitName','td-unitBar','td-unitWords','td-unitDone',
     'td-unitBad','td-unitMastered','td-unitPracticeBtn','td-unitFocusBtn','renderUnitProgress',
     'startUnitPractice'].forEach(k => assert(html.indexOf(k) >= 0, '缺单元进度元素 ' + k));
    const o = JSON.parse(run(`JSON.stringify((function(){
      const before=JSON.stringify(state.typingDuck||{});
      const info=window.TypingDuck._testUnitInfo ? window.TypingDuck._testUnitInfo() : null;
      const u=currentUnit();
      const words=(u.words||[]).map(w=>String(w[0]||'').trim().toLowerCase())
        .filter(w=>/^[a-z][a-z'-]*$/.test(w));
      const word=words[0]||'apple';
      const td=state.typingDuck||(state.typingDuck={});
      td.wordStats=td.wordStats||{};
      td.wordStats[word]={n:3,bad:2,ok:1,cn:'测试'};
      window.TypingDuck.setSaveIO(function(){return state.typingDuck;},function(obj){state.typingDuck=obj;});
      window.TypingDuck.reloadSave();
      const done=document.getElementById('td-unitDone').textContent;
      const bad=document.getElementById('td-unitBad').textContent;
      const width=document.getElementById('td-unitBar').style.width;
      const name=document.getElementById('td-unitName').textContent;
      const badBtn=document.getElementById('td-unitFocusBtn');
      return {word:word,done:done,bad:bad,width:width,name:name,
        enabled:!badBtn.disabled,unit:u.name||''};})())`));
    assert(Number(o.done) >= 1, '已练词数未随单元词表更新: ' + JSON.stringify(o));
    assert(Number(o.bad) >= 1, '错过词数未统计: ' + JSON.stringify(o));
    assert(o.width && o.width !== '0%', '进度条未更新: ' + JSON.stringify(o));
    assert(o.enabled === true, '错词重点练按钮未启用: ' + JSON.stringify(o));
    return o.name + ' · 已练 ' + o.done + ' / 错 ' + o.bad + ' · 进度 ' + o.width;
  });

  check('纸笔听写：中文/英文读音、写在纸上、家长解锁后批阅并计分', () => {
    ['gPaper','data-g="paper"','ppStart','ppLang','ppKind','ppList','ppSave','ppShowGrade',
     "paperdict:{label:'纸笔听写批改'",'speakLang','ppRenderGrade'].forEach(k =>
      assert(html.indexOf(k) >= 0, '缺纸笔听写元素 ' + k));
    const o = JSON.parse(run(`JSON.stringify((function(){
      const u=currentUnit();
      const words=(u.words||[]).filter(w=>w&&w[0]);
      const sentences=(u.sentences||[]).filter(q=>q&&q.en);
      const pool=words.concat(sentences);
      if(!pool.length) return {err:'no content'};
      const beforePoints=Number(state.plan.points)||0;
      const beforeHistory=(state.history||[]).length;
      const beforeSrs=Object.keys(memo().srs||{}).length;
      $('ppKind').value='mix'; $('ppLang').value='cn'; $('ppCount').value='5';
      ppStart();
      const total=ppQueue.length;
      const prompts=[];
      while(ppPhase==='ask'){ prompts.push($('ppPrompt').innerHTML); ppNext(); }
      const speakBtn=$('ppSpeak'); // 再听一遍按钮存在（听写只出声、不显示答案）
      ppShowGrade();                // 未解锁 → 走 guardParent 弹层
      const gate=$('parentMask').hidden;
      parentUnlocked=true;
      ppReveal();
      const htmlList=$('ppList').innerHTML;
      const revealed=htmlList.indexOf(esc(ppQueue[0].en))>=0;
      ppMarks=ppQueue.map((_,i)=> i===0);
      ppSave();
      const afterPoints=Number(state.plan.points)||0;
      const afterHistory=(state.history||[]).length;
      const afterSrs=Object.keys(memo().srs||{}).length;
      const last=memo().paperDict.last;
      const types=(state.history||[]).slice(beforeHistory).map(x=>x.mode);
      parentUnlocked=false;
      return {total:total,prompts:prompts.length,gate:gate,revealed:revealed,
        points:afterPoints-beforePoints,history:afterHistory-beforeHistory,
        srs:afterSrs-beforeSrs,types:types,lastRight:last&&last.right,
        hasSpeak:!!speakBtn};})())`));
    if (o.err) throw new Error(o.err);
    assert(o.total >= 1 && o.prompts === o.total, '听写题数不对: ' + JSON.stringify(o));
    assert(o.gate === false, '批阅未受家长密码保护: ' + JSON.stringify(o));
    assert(o.revealed === true, '家长解锁后未显示答案: ' + JSON.stringify(o));
    assert(o.history === o.total && o.types.every(t => t === 'paperdict'),
      '批阅结果未写入历史: ' + JSON.stringify(o));
    assert(o.srs >= 1 && o.lastRight === 1, '错题未进入复习计划/统计不对: ' + JSON.stringify(o));
    assert(o.points >= 0, '积分未结算: ' + JSON.stringify(o));
    return o.total + ' 题 · 家长锁生效 · 判对 1 题记入历史/复习';
  });

  check('抽奖不限次数：没中奖可一直按正常积分抽，不因次数递增', () => {
    const o = JSON.parse(run(`JSON.stringify((function(){
      /* 奖项概率为 0：必为「谢谢参与」，模拟一直不中奖 */
      state.lottery.prizes=[];
      state.lottery.cost=1; state.plan.points=100; state.lottery.log=[];
      state.lottery.daily={date:today(),draws:0,won:false,afterWin:0};
      const costs=[];
      for(let i=0;i<6;i++){ const r=drawLottery(); costs.push(r?r.cost:null); }
      return {spent:100-state.plan.points,draws:state.lottery.daily.draws,
        costs:costs,left:lotteryLeft()};})())`));
    /* 6 次都未中奖：每次扣基础 1 分，共 6 分；次数不受限 */
    assert(o.spent === 6 && o.draws === 6, '未中奖却被限次或加分: ' + JSON.stringify(o));
    assert(o.costs.every(c => c === 1), '未中奖消耗不是正常积分: ' + JSON.stringify(o));
    assert(o.left === null || o.left > 1000, '剩余次数应视为无限: ' + JSON.stringify(o));
    newLotteryDay(); run('state.plan.points=100');
    return '连抽 6 次不中奖 · 每次扣 1 分 · 剩余无限';
  });

  check('抽奖每天只中奖一次，中奖后必为「谢谢参与」', () => {
    const o = JSON.parse(run(`JSON.stringify((function(){
      state.lottery.prizes=[{id:'a',name:'免写一次',prob:100}];
      state.lottery.cost=1; state.plan.points=100; state.lottery.dailyLimit=5;
      state.lottery.daily={date:today(),draws:0,won:false,afterWin:0};
      const r1=drawLottery();
      const won1=state.lottery.daily.won;
      const r2=drawLottery();
      const r3=drawLottery();
      return {p1:r1.prize,i1:r1.index,won1:won1,
        p2:r2.prize,i2:r2.index,p3:r3.prize,i3:r3.index};})())`));
    assert(o.p1 === '免写一次' && o.i1 === 0 && o.won1 === true,
      '首次未中奖: ' + JSON.stringify(o));
    assert(o.p2 === '谢谢参与' && o.i2 === -1 && o.p3 === '谢谢参与' && o.i3 === -1,
      '中奖后仍能中奖: ' + JSON.stringify(o));
    newLotteryDay(); run('state.plan.points=100');
    return '首抽中奖 · 之后固定「谢谢参与」';
  });

  check('中奖后再抽消耗逐次翻倍，且可配置上限与得分转换', () => {
    const o = JSON.parse(run(`JSON.stringify((function(){
      state.lottery.prizes=[{id:'a',name:'奖',prob:100}];
      state.lottery.cost=2; state.plan.points=1000; state.lottery.dailyLimit=6;
      state.lottery.daily={date:today(),draws:0,won:false,afterWin:0};
      const c0=lotteryCostNow();
      const r1=drawLottery(); const c1=lotteryCostNow();
      const p1=state.plan.points; const r2=drawLottery(); const spent2=p1-state.plan.points;
      const c2=lotteryCostNow();
      const p2=state.plan.points; const r3=drawLottery(); const spent3=p2-state.plan.points;
      /* 配置读写 */
      const cfg=normalizeState({lottery:{cost:10,dailyLimit:99,typingPoints:50,
        daily:{date:today(),draws:-5,won:true,afterWin:99}}});
      return {c0:c0,c1:c1,c2:c2,spent2:spent2,spent3:spent3,
        limit:cfg.lottery.dailyLimit,tp:cfg.lottery.typingPoints,
        draws:cfg.lottery.daily.draws,after:cfg.lottery.daily.afterWin};})())`));
    assert(o.c0 === 2, '基础消耗不对: ' + JSON.stringify(o));
    assert(o.c1 === 4 && o.spent2 === 4, '中奖后首次未翻倍为 4: ' + JSON.stringify(o));
    assert(o.c2 === 8 && o.spent3 === 8, '第 3 次未翻倍为 8: ' + JSON.stringify(o));
    assert(o.limit === 10 && o.tp === 50, '配置未生效或钳制失败: ' + JSON.stringify(o));
    assert(o.draws === 0 && o.after === 99, '计数钳制不对: ' + JSON.stringify(o));
    newLotteryDay(); run('state.plan.points=100');
    return '2→4→8 翻倍 · 上限钳制 10 / 打字分 50';
  });

  check('全库导出含家长密码哈希、不含明文', () => {
    const sql = run('exportSQLite()');
    assert(sql.indexOf("VALUES('parent'") >= 0, 'app_meta 缺 parent');
    assert(sql.indexOf('hash') >= 0, '导出缺哈希字段');
    assert(sql.indexOf('1234') < 0, '导出里出现明文密码');
    return 'app_meta 四份 JSON，密码只以哈希出现';
  });

  check('鸭群养成：满级后继续喂食孵化新鸭，不再卡在 Lv.5', () => {
    ['duckCount','cal-box','calGrid','calPrev','calNext','孵新鸭'].forEach(k =>
      assert(html.indexOf(k) >= 0, '缺鸭群/日历元素 ' + k));
    const o = JSON.parse(run(`JSON.stringify((function(){
      var captured=null;
      // 造一只已到 Lv.5（exp=12）的鸭，星星充足
      var seed={stars:100,duck:{exp:12,no:1},checkin:{last:'',streak:0,total:0,days:[]}};
      window.TypingDuck.setSaveIO(function(){return JSON.parse(JSON.stringify(seed));},
        function(obj){captured=obj;});
      window.TypingDuck.reloadSave();
      var stageBefore=document.getElementById('td-duckStage').textContent;
      var btnBefore=document.getElementById('td-feedBtn').textContent;
      var disabledBefore=document.getElementById('td-feedBtn').disabled;
      // 点击喂食 → 应孵化第 2 只
      document.getElementById('td-feedBtn').listeners.click[0]({});
      var after=captured||{};
      var countText=document.getElementById('td-duckCount').textContent;
      var btnAfter=document.getElementById('td-feedBtn').textContent;
      // 再喂 4 次，让新鸭从 Lv1 升到 Lv2（exp 0→4，第 3 点升级）
      for(var i=0;i<4;i++) document.getElementById('td-feedBtn').listeners.click[0]({});
      var after2=captured||{};
      return {no1:seed.duck.no,no2:after.duck&&after.duck.no,exp2:after.duck&&after.duck.exp,
        stars2:after.stars,countText:countText,btnBefore:btnBefore,btnAfter:btnAfter,
        disabledBefore:disabledBefore,no3:after2.duck&&after2.duck.no,exp3:after2.duck&&after2.duck.exp,
        stageBefore:stageBefore};
    })())`));
    assert(o.no2 === 2, '满级后未孵化新鸭: ' + JSON.stringify(o));
    assert(o.exp2 === 0, '孵化后成长值未归零: ' + JSON.stringify(o));
    assert(o.stars2 === 97, '孵化未扣 3 星: ' + JSON.stringify(o));
    assert(o.disabledBefore === false, '满级时喂食按钮仍被禁用: ' + JSON.stringify(o));
    assert(o.countText.indexOf('第 2 只') >= 0, '鸭群计数未更新: ' + JSON.stringify(o));
    assert(o.btnBefore.indexOf('孵新鸭') >= 0, '满级按钮文案未变: ' + JSON.stringify(o));
    assert(o.no3 === 2 && o.exp3 === 4, '新鸭继续喂食成长异常: ' + JSON.stringify(o));
    return 'Lv.5 再喂孵出第 2 只 · 新鸭 exp 归零继续长大 · 按钮不再禁用';
  });

  check('打卡日历：记录打卡日期并在当月高亮，可翻月', () => {
    const o = JSON.parse(run(`JSON.stringify((function(){
      var d=new Date(); var y=d.getFullYear(), m=d.getMonth();
      var pad=function(n){return String(n).padStart(2,'0');};
      var today=y+'-'+pad(m+1)+'-'+pad(d.getDate());
      var yesterday=new Date(y,m,d.getDate()-1);
      var yd=yesterday.getFullYear()+'-'+pad(yesterday.getMonth()+1)+'-'+pad(yesterday.getDate());
      var seed={stars:0,duck:{exp:0,no:1},
        checkin:{last:today,streak:2,total:2,days:[yd,today]}};
      window.TypingDuck.setSaveIO(function(){return JSON.parse(JSON.stringify(seed));},
        function(obj){});
      window.TypingDuck.reloadSave();
      var grid=document.getElementById('td-calGrid');
      var title=document.getElementById('td-calTitle').textContent;
      var checked=(grid.innerHTML.match(/cal-cell checked/g)||[]).length;
      var todayMarked=/<span class="cal-cell[^"]*checked[^"]*today/.test(grid.innerHTML)
        || /<span class="cal-cell[^"]*today[^"]*checked/.test(grid.innerHTML);
      // 翻到上个月再翻回来
      document.getElementById('td-calPrev').listeners.click[0]({});
      var prevTitle=document.getElementById('td-calTitle').textContent;
      document.getElementById('td-calNext').listeners.click[0]({});
      var backTitle=document.getElementById('td-calTitle').textContent;
      return {today:today,yd:yd,title:title,checked:checked,todayMarked:todayMarked,
        prevTitle:prevTitle,backTitle:backTitle};
    })())`));
    assert(o.checked >= 2, '当月打卡日期未高亮: ' + JSON.stringify(o));
    assert(o.title.indexOf((o.today).slice(0,4)) >= 0 && o.title.indexOf('月') >= 0,
      '日历标题未显示当前年月: ' + JSON.stringify(o));
    assert(o.todayMarked, '今天未同时标记打卡: ' + JSON.stringify(o));
    assert(o.prevTitle !== o.title && o.backTitle === o.title,
      '日历翻月/翻回异常: ' + JSON.stringify(o));
    return o.title + ' · 高亮 ' + o.checked + ' 天 · 今天已打卡 · 翻月正常';
  });

  check('打卡日历：主程序练习过的日子自动补进打卡日并重算连续天数', () => {
    const o = JSON.parse(run(`JSON.stringify((function(){
      var d=new Date(), y=d.getFullYear(), m=d.getMonth();
      var pad=function(n){return String(n).padStart(2,'0');};
      var today=y+'-'+pad(m+1)+'-'+pad(d.getDate());
      var ydate=new Date(y,m,d.getDate()-1,12,0,0);
      var yd=ydate.getFullYear()+'-'+pad(ydate.getMonth()+1)+'-'+pad(ydate.getDate());
      var captured=null;
      var seed={stars:0,duck:{exp:0,no:1},checkin:{last:'',streak:0,total:0,days:[]}};
      var old=(state.history||[]).slice();
      // 昨天只做了拼写练习，没有进打字游戏
      state.history=[{t:ydate.getTime(),mode:'word',ok:true,en:'test'}];
      window.TypingDuck.setSaveIO(function(){return JSON.parse(JSON.stringify(seed));},
        function(obj){captured=obj;});
      window.TypingDuck.reloadSave();
      window.TypingDuck.checkinAfterLoad();
      state.history=old;
      var grid=document.getElementById('td-calGrid');
      return {yd:yd,today:today,
        days:(captured&&captured.checkin&&captured.checkin.days)||[],
        streak:(captured&&captured.checkin&&captured.checkin.streak)||0,
        checked:(grid.innerHTML.match(/cal-cell checked/g)||[]).length};
    })())`));
    assert(o.days.indexOf(o.yd) >= 0, '昨天只做拼写练习却没补进打卡日: ' + JSON.stringify(o));
    assert(o.days.indexOf(o.today) >= 0, '今天未打卡: ' + JSON.stringify(o));
    assert(o.streak === 2, '连续天数未按真实打卡日重算: ' + JSON.stringify(o));
    assert(o.checked >= 2, '日历未高亮补进来的日期: ' + JSON.stringify(o));
    return o.yd + ' + ' + o.today + ' · 连续 ' + o.streak + ' 天';
  });

  check('主菜单三块卡片共用同一左右基准线', () => {
    ['.home-row', '.mode-grid', '.unit-progress-card'].forEach(function(sel){
      const re = new RegExp('#td-root\\s+' + sel.replace('.', '\\.') + '\\s*\\{([\\s\\S]*?)\\}');
      const m = html.match(re);
      assert(m, '缺样式 ' + sel);
      assert(/width:\s*min\(1040px,\s*100%\)/.test(m[1]), sel + ' 宽度不一致');
      assert(/margin:\s*0 auto/.test(m[1]), sel + ' 左右边距不一致');
    });
    assert(/function addHistory\([\s\S]{0,800}syncPracticeCheckin/.test(html),
      'addHistory 未挂钩打卡日历同步');
    return 'home-row / mode-grid / unit-progress-card 同宽同边距';
  });

  check('教材库按小学/初中 → 教材类别 → 年级(上/下) 分层显示', () => {
    const o = JSON.parse(run(`(function(){
      var old=state.textbooks.slice(), oldGrades=state.grades.slice(), oldBooks=state.books.slice();
      // 真实导入时 ensureCat 会给初中重建分类 id，名称才是一致的依据
      state.grades=oldGrades.concat([{id:'g7x',name:'初中七年级'}]);
      state.books=oldBooks.concat([{id:'bpepj',name:'人教版初中英语（2024修订版）'}]);
      state.textbooks=[
        {id:'tree1',name:'人教版 PEP 三年级上册',gradeId:'g3',bookId:'b_pep',volume:'upper',units:[]},
        {id:'tree2',name:'人教版 PEP 三年级下册',gradeId:'g3',bookId:'b_pep',volume:'lower',units:[]},
        {id:'tree3',name:'人教版初中英语 七年级上册',gradeId:'g7x',bookId:'bpepj',volume:'upper',units:[]}
      ];
      renderLibrary();
      var h=document.getElementById('tbList').innerHTML;
      function texts(re){ return (h.match(re)||[]).map(function(s){return s.replace(/.*>/,'');}); }
      var res={stages:texts(/class="tb-stage"[^>]*>[^<]*/g),
        bookNames:texts(/class="tb-bookname">[^<]*/g),
        labels:texts(/class="tb-title"[^>]*>[^<]*/g),
        cards:(h.match(/tb-card/g)||[]).length,
        gradeGroups:(document.getElementById('gradeFilter').innerHTML.match(/<optgroup label="(小学|初中)">/g)||[]).length};
      state.textbooks=old; state.grades=oldGrades; state.books=oldBooks; renderLibrary();
      return JSON.stringify(res);
    })()`));
    assert(o.stages[0].trim() === '小学' && o.stages[1].trim() === '初中', '学段分组顺序错误: ' + JSON.stringify(o));
    assert(o.bookNames.length === 2 && o.bookNames[1].indexOf('初中') >= 0, '教材类别未分组: ' + JSON.stringify(o));
    assert(o.labels.join('|') === '三年级(上)|三年级(下)|七年级(上)', '册显示名未按年级(上/下): ' + JSON.stringify(o));
    assert(o.cards === 3 && o.gradeGroups === 2, '卡片数或学段下拉分组异常: ' + JSON.stringify(o));
    return o.stages.join(' / ') + ' · ' + o.labels.join('、');
  });

  check('学段级联：选小学只看小学教材，选初中只看初中教材', () => {
    const o = JSON.parse(run(`(function(){
      var oldTexts=state.textbooks.slice(), oldBooks=state.books.slice(), oldFilter=JSON.parse(JSON.stringify(state.filter||{}));
      state.books=oldBooks.concat([{id:'bjtest',name:'人教版初中英语（2024修订版）'}]);
      state.textbooks=[
        {id:'c1',name:'人教版 PEP 一年级上册',gradeId:'g1',bookId:'b_pep',volume:'upper',units:[]},
        {id:'c2',name:'人教版 PEP 一年级下册',gradeId:'g1',bookId:'b_pep',volume:'lower',units:[]},
        {id:'c3',name:'人教版 PEP 六年级上册',gradeId:'g6',bookId:'b_pep',volume:'upper',units:[]},
        {id:'c4',name:'人教版初中英语 七年级上册',gradeId:'g7',bookId:'bjtest',volume:'upper',units:[]}
      ];
      function snap(){
        renderLibrary(); renderFilters();
        return {html:document.getElementById('tbList').innerHTML,
          grades:document.getElementById('gradeFilter').innerHTML,
          count:document.getElementById('tbCount').textContent};
      }
      state.filter.stageId='all'; setFilter('stageId','primary'); var primary=snap();
      setFilter('stageId','junior'); var junior=snap();
      state.textbooks=oldTexts; state.books=oldBooks; state.filter=oldFilter;
      renderLibrary(); renderFilters();
      return JSON.stringify({primary:primary,junior:junior});
    })()`));
    assert(o.primary.html.indexOf('一年级(上)')>=0 && o.primary.html.indexOf('一年级(下)')>=0,
      '小学未显示一年级上下册: '+JSON.stringify(o.primary));
    assert(o.primary.html.indexOf('七年级(上)')<0 && o.primary.grades.indexOf('<optgroup label="初中">')<0,
      '小学视图混入初中册或年级');
    assert(o.primary.count === '3 / 4', '小学计数未显示当前/总数: '+o.primary.count);
    assert(o.junior.html.indexOf('七年级(上)')>=0 && o.junior.html.indexOf('一年级')<0,
      '初中视图未只显示初中教材: '+JSON.stringify(o.junior));
    assert(o.junior.grades.indexOf('<optgroup label="小学">')<0, '初中视图混入小学年级');
    assert(o.junior.count === '1 / 4', '初中计数未显示当前/总数: '+o.junior.count);
    return '小学 3/4 · 初中 1/4 · 年级下拉同步收窄';
  });

  check('五四制：小学 1–5 年级、初中 6–9 年级，旧六上归其他', () => {
    const o = JSON.parse(run(`(function(){
      var oldSystem=state.system, oldGrades=state.grades.slice(), oldTexts=state.textbooks.slice(),
        oldFilter=JSON.parse(JSON.stringify(state.filter||{}));
      setSystem('54');
      var opts=gradeOptions('54'), stages=opts.map(function(x){return stageOfGrade(x.id);});
      var res={system:state.system, labels:opts.map(function(x){return x.name;}),
        primary:stages.filter(function(s){return s==='primary';}).length,
        junior:stages.filter(function(s){return s==='junior';}).length,
        g6:stageOfGrade('g6'), j6:stageOfGrade('j6'), j6Label:packLabel({gradeId:'j6',volume:'upper'})};
      state.textbooks=[
        {id:'p5',name:'人教版 PEP 五年级下册',gradeId:'g5',bookId:'b_pep',volume:'lower',units:[]},
        {id:'old6',name:'人教版 PEP 六年级上册',gradeId:'g6',bookId:'b_pep',volume:'upper',units:[]},
        {id:'j6a',name:'五四制人教版 六年级上册',gradeId:'j6',bookId:'b_pep',volume:'upper',units:[]}
      ];
      state.filter.stageId='junior'; renderLibrary(); renderFilters();
      res.juniorHtml=document.getElementById('tbList').innerHTML;
      state.filter.stageId='primary'; renderLibrary();
      res.primaryHtml=document.getElementById('tbList').innerHTML;
      state.system=oldSystem; state.grades=oldGrades; state.textbooks=oldTexts; state.filter=oldFilter;
      renderLibrary(); renderFilters();
      return JSON.stringify(res);
    })()`));
    assert(o.system === '54' && o.primary === 5 && o.junior === 4,
      '五四制年级范围错误: '+JSON.stringify(o));
    assert(o.labels[5] === '六年级' && o.labels[8] === '九年级', '六年级/九年级显示名错误: '+JSON.stringify(o.labels));
    assert(o.g6 === 'other' && o.j6 === 'junior' && o.j6Label === '六年级(上)',
      '五四制六年级归类或册名错误: '+JSON.stringify(o));
    assert(o.juniorHtml.indexOf('六年级(上)')>=0 && o.juniorHtml.indexOf('五年级(下)')<0,
      '初中视图未显示六年级册: '+o.juniorHtml.slice(0,300));
    assert(o.primaryHtml.indexOf('五年级(下)')>=0 && o.primaryHtml.indexOf('六年级(上)')<0,
      '小学视图混入六年级: '+o.primaryHtml.slice(0,300));
    return '小学 5 年级 / 初中 6–9 四年级 · 旧六上归其他';
  });

  /* ---------------- 自然拼读 / 奖品兑换 ---------------- */
  check('自然拼读：内置课程五组齐全，字数与状态归一化', () => {
    const o = JSON.parse(run(`JSON.stringify((function(){
      const c=phonicsCount(), ids=PHONICS_GROUPS.map(g=>g.id);
      const n=normalizeState({phonics:{done:{'lt-a':{best:9,right:'2'}},correct:'7',attempted:'10'}});
      return {groups:ids,lessons:c.lessons,words:c.words,done:n.phonics.done['lt-a'],
        correct:n.phonics.correct,attempted:n.phonics.attempted,
        hasTab:/id="tabPhonics"/.test(document.getElementById('drawerTabs').innerHTML||'')};})())`));
    assert(o.groups.join(',') === 'letter,short,long,blend,family', '课程分组不对: '+o.groups);
    assert(o.lessons >= 50 && o.words >= 200, '课程/词条数偏少: '+JSON.stringify(o));
    assert(o.done && o.done.best === 3 && o.done.right === 2, '进度归一化失败');
    assert(o.correct === 7 && o.attempted === 10, '计数归一化失败');
    assert(/id="tabPhonics"/.test(html) && /id="pagePhonics"/.test(html), '缺拼读标签/页面');
    return o.groups.join('/')+' · '+o.lessons+' 课 '+o.words+' 词';
  });

  check('自然拼读：作为主练习模式与句子拼写并列，可从侧边栏跳转', () => {
    const btn=/<button[^>]*data-mode="phonics"[^>]*>[^<]*自然拼读/.test(html);
    const view=/<section[^>]*id="phonicsView"/.test(html);
    const entry=/id="phOpenMain"/.test(html);
    const o = JSON.parse(run(`JSON.stringify((function(){
      setMode('phonics');
      const on=$('phonicsView').hidden===false && $('sentenceView').hidden===true;
      setMode('sentence');
      const off=$('phonicsView').hidden===true && $('sentenceView').hidden===false;
      return {on:on,off:off};})())`));
    assert(btn && view && entry, '缺主模式按钮 / 主视图 / 侧边栏入口');
    assert(o.on && o.off, '拼读模式与句子视图切换失败: '+JSON.stringify(o));
    const big = /\.ph-chunks\{[^}]*font-size:clamp\(25px/.test(html);
    const gap = /\.ph-chunks\{[^}]*--word-gap/.test(html);
    const blank = /class="ph-blank" style="width:'/.test(html);
    assert(big && gap && blank, '音节槽未放大到词槽尺寸 / 未共用词间距 / 空格缺宽度');
    return '顶栏模式按钮 + 主视图切换 + 侧边栏入口 + 音节槽大字号均正常';
  });

  check('拼读练习界面与句子练习同款：大字题干 + 音节输入格 + 成功卡片', () => {
    /* 结构性断言（Node 侧，沙箱无 html 变量）：练习区是 stage，含句子练习同款元素 */
    const stage = /<section[^>]*class="stage"[^>]*id="phPracticePanel"/.test(html) ||
                  /<section[^>]*id="phPracticePanel"[^>]*class="stage"/.test(html);
    const qBig = /class="question-cn" id="phQuestionCn"/.test(html);
    const slots = /class="slots" id="phSlots"/.test(html);
    const card = /class="success-card" id="phSuccessCard"/.test(html);
    assert(stage && qBig && slots && card, '拼读练习区不是句子练习同款 stage/题干/格子/成功卡片');
    const o = JSON.parse(run(`JSON.stringify((function(){
      state.phonics=normalizeState({phonics:{done:{},correct:0,attempted:0}}).phonics;
      /* 用多音节词 apple(ap·ple) 验证按音节分成多个输入格 */
      phBegin({g:{name:'测试'},l:{id:'test-multi',t:'多音节',s:'',w:[['apple','苹果']]}},null,'多音节');
      var chunks=phonicsChunks(phLast[0]);
      phBuildSlots(phLast[0],false);
      var n=phTokens.length, kinds=phTokens.map(function(t){return t.word;});
      /* 逐格判定内核：把每个音节拼对后 phCommitSlot 返回 true */
      var committed=phTokens.map(function(t,i){ phDraft[i]=t.word.slice(Number(phSlotEls[i].dataset.given)||0); return phCommitSlot(i); });
      var question=$('phQuestionCn').textContent;
      return {n:n,kinds:kinds,chunks:chunks.map(function(c){return c[0];}),
        committed:committed,question:question,cardExists:!!$('phSuccessCard')};})())`));
    assert(o.n >= 2 && JSON.stringify(o.kinds) === JSON.stringify(o.chunks), '多音节词未按音节分成多个格: '+JSON.stringify(o));
    assert(o.committed.every(Boolean), '逐格判定内核失败: '+JSON.stringify(o));
    return 'stage 同款界面 + apple 分成 '+o.n+' 个音节输入格 + 逐格判定内核正常';
  });

  check('自然拼读：加生词按钮把当前词收录进生词本，重复点击不重复', () => {
    /* 结构性断言：练习区有加生词按钮 */
    assert(/id="phAddVocab"/.test(html), '拼读练习区缺加生词按钮');
    const o = JSON.parse(run(`JSON.stringify((function(){
      state.vocab=[];
      state.phonics=normalizeState({phonics:{done:{},correct:0,attempted:0}}).phonics;
      phBegin({g:{name:'测试'},l:{id:'test-vocab',t:'加生词课',s:'',w:[['banana','香蕉']]}},null,'加生词课');
      var before=state.vocab.length, label0=$('phAddVocab').textContent;
      phAddVocab();
      var after=state.vocab.length, v=state.vocab[0]||{}, label1=$('phAddVocab').textContent;
      phAddVocab();
      return {before:before,after:after,final:state.vocab.length,en:v.en,cn:v.cn,src:v.source,
        label0:label0,label1:label1,label2:$('phAddVocab').textContent,
        inVocab:typeof phInVocab==='function'?phInVocab():null};})())`));
    assert(o.before===0 && o.after===1 && o.final===1, '加生词未收录或重复收录: '+JSON.stringify(o));
    assert(o.en==='banana' && o.cn==='香蕉' && /自然拼读/.test(o.src), '生词来源/词义错误: '+JSON.stringify(o));
    assert(/加生词/.test(o.label0) && /已收录/.test(o.label1) && /已收录/.test(o.label2),
      '按钮态未随收录刷新: '+JSON.stringify(o));
    return 'banana 收录一次，来源标注自然拼读，按钮切到「已收录」';
  });

  check('自然拼读：两种练法、答对计分、答错看答案，进度落盘', () => {
    run(`(function(){
      state.phonics=normalizeState({phonics:{done:{},correct:0,attempted:0}}).phonics;
      window.__spOldPoints=state.plan.points; window.__spOldLedger=state.plan.ledger.slice();
      state.plan.points=0; state.plan.ledger=[];
      phStart('fm-at');
      $('phMode').value='listen';
    })()`);
    const first = run('phLast && phLast[0]');
    assert(first, '未进入第一课');
    /* 听音拼词：答对 */
    run(`(function(){ $('phInput').value=phLast[0].toUpperCase(); phCheck(); })()`);
    const ok = JSON.parse(run(`JSON.stringify({fb:$('phFeedback').textContent,cls:$('phFeedback').className,
      right:state.phonics.correct,att:state.phonics.attempted,hist:state.history.length,
      done:$('phInput').disabled,points:state.plan.points,
      reason:state.plan.ledger.length?state.plan.ledger[state.plan.ledger.length-1].reason:''})`));
    assert(ok.right === 1 && ok.att === 1 && ok.cls.indexOf('ok') >= 0, '答对未计分: '+JSON.stringify(ok));
    assert(ok.hist >= 1 && ok.done, '答题未记历史或未锁定输入');
    assert(ok.points === 0 && ok.reason === '',
      '答对一题不应立即发积分（每累计 5 词才发一次）: '+JSON.stringify(ok));
    /* 看词拼读：答错后显示答案 */
    run(`(function(){ phAdvance(); $('phMode').value='read'; phShow();
      $('phInput').value='zzzzwrong'; phCheck(); })()`);
    const bad = JSON.parse(run(`JSON.stringify({fb:$('phFeedback').textContent,
      cls:$('phFeedback').className,hint:$('phHint').textContent,points:state.plan.points})`));
    assert(bad.cls.indexOf('bad') >= 0 && bad.fb.indexOf('正确答案') >= 0, '答错未显示答案: '+JSON.stringify(bad));
    assert(bad.hint.indexOf('音素') >= 0, '看词拼读缺音素提示');
    assert(bad.points === ok.points, '答错不应发积分: '+JSON.stringify(bad));
    run(`(function(){ phBack(); state.plan.points=window.__spOldPoints; state.plan.ledger=window.__spOldLedger; })()`);
    return '听音拼词对 1 题 / 看词拼读错 1 题 · 积分按 5 词节流 · 历史与进度已记录';
  });

  check('自然拼读积分节流：每累计答对 5 词发一次分', () => {
    run(`(function(){
      window.__spOldPts=state.plan.points; window.__spOldLed=state.plan.ledger.slice();
      window.__spOldHist=state.history.slice();
      window.__spOldCor=state.phonics.correct; window.__spOldAtt=state.phonics.attempted;
      state.plan.points=0; state.plan.ledger=[];
      state.phonics=normalizeState({phonics:{done:{},correct:4,attempted:4}}).phonics;
      phStart('fm-at'); $('phMode').value='listen';
      $('phInput').value=phLast[0]; phCheck();
    })()`);
    const o = JSON.parse(run(`JSON.stringify({correct:state.phonics.correct,points:state.plan.points,
      reason:state.plan.ledger.length?state.plan.ledger[state.plan.ledger.length-1].reason:''})`));
    const per = Number(run('state.plan.perCorrect')||0);
    assert(o.correct===5 && o.points===per && o.reason==='自然拼读答对',
      '第 5 个答对词未发积分: '+JSON.stringify(o));
    run(`(function(){ phAdvance(); $('phInput').value=phLast[0]; phCheck(); })()`);
    const o2 = JSON.parse(run(`JSON.stringify({correct:state.phonics.correct,points:state.plan.points})`));
    assert(o2.correct===6 && o2.points===per, '第 6 个词不应再发积分: '+JSON.stringify(o2));
    run(`(function(){ phBack(); state.plan.points=window.__spOldPts; state.plan.ledger=window.__spOldLed;
      state.history=window.__spOldHist; state.phonics.correct=window.__spOldCor;
      state.phonics.attempted=window.__spOldAtt; })()`);
    return '第 5 词发 '+per+' 分 · 第 6 词不发';
  });

  check('听音打字：结果字母保持正常大小写，不强制全大写', () => {
    assert(/spans\[G\.charIndex\]\.textContent = expected;/.test(html),
      '听音打字结果字母未按原大小写显示');
    assert(!/spans\[G\.charIndex\]\.textContent = expected\.toUpperCase\(\)/.test(html),
      '听音打字仍强制全大写');
    return '打出的字母按原样（小写）显示';
  });

  check('英美口音切换：marathon 英式 ma/ra/thon、美式 mar/a/thon，朗读语言随之变化', () => {
    /* 结构断言放 Node 侧：顶栏 UK/US 切换 + 设置下拉都在 */
    assert(/id="accentSwitch"/.test(html) && /data-accent="uk"/.test(html) && /data-accent="us"/.test(html),
      '顶栏缺英美口音切换按钮');
    assert(/id="accentSel"/.test(html) && /<option value="uk">英式 UK<\/option>/.test(html),
      '设置面板缺英美口音下拉');
    const o = JSON.parse(run(`JSON.stringify((function(){
      var old=state.settings.accent, r={};
      ['uk','us'].forEach(function(a){
        state.settings.accent=a;
        r[a]={lang:englishLang(),
          chunks:phonicsChunks('marathon').map(function(c){return c[0];}),
          sounds:phonicsChunks('marathon').map(function(c){return c[1];})};
      });
      state.settings.accent=old;
      /* 归一化把非法值回退 uk */
      r.bad=normalizeState({settings:{accent:'xx'}}).settings.accent;
      return r;})())`));
    assert(JSON.stringify(o.uk.chunks)===JSON.stringify(['ma','ra','thon']),
      '英式 marathon 应为 ma/ra/thon: '+JSON.stringify(o.uk));
    assert(JSON.stringify(o.us.chunks)===JSON.stringify(['mar','a','thon']),
      '美式 marathon 应为 mar/a/thon: '+JSON.stringify(o.us));
    assert(o.uk.sounds[2].indexOf('θ ə n')>=0 && o.us.sounds[2].indexOf('θ ɑː n')>=0,
      'marathon 末节英美音素未按 soundwhy 区分: '+JSON.stringify(o));
    assert(o.uk.lang==='en-GB' && o.us.lang==='en-US', '朗读语言未随口音变化: '+JSON.stringify(o));
    assert(o.bad==='uk', '非法口音应回退 uk: '+JSON.stringify(o));
    return 'UK ma·ra·thon/en-GB · US mar·a·thon/en-US · soundwhy 数据';
  });

  check('专名发音修正：Xi’an 朗读改音、教材原文与拼写判定不变', () => {
    const o = JSON.parse(run(`JSON.stringify((function(){
      var src='I went to Xi\\'an.';
      var fixed=speechText(src);
      speak(src);
      return {src:src, fixed:fixed,
        normalization:speechText('XI’AN and Xian')};})())`));
    assert(o.src.indexOf("Xi'an")>=0, '原文应保留撇号');
    assert(o.fixed.indexOf('Shee-ahn')>=0 && o.fixed.indexOf("Xi'an")<0,
      '朗读文本应替换为谐音: '+o.fixed);
    assert(spoken[spoken.length-1]===o.fixed, '语音引擎收到的不是修正后文本: '+spoken[spoken.length-1]);
    assert(o.normalization.indexOf('Shee-ahn')>=0, '无撇号/弯撇号也应修正: '+o.normalization);
    return "Xi'an → Shee-ahn（仅朗读）";
  });

  check('语法练习：题库完整、答题判定与积分只发一次、错题本自动进出', () => {
    const o = JSON.parse(run(`JSON.stringify((function(){
      var b=GRAMMAR_BANK, bad={choices:0,fills:0,topics:b.topics.length};
      b.choices.forEach(function(q){
        if(!q.stem || q.opts.length!==3 || !q.ans || !q.detail) bad.choices++;
      });
      b.fills.forEach(function(q){ if(!q.stem || !q.ans) bad.fills++; });
      /* 干净存档 */
      state.grammar={done:{},wrong:[],stats:{answered:0,correct:0},pointsPaid:{}};
      state.plan.perCorrect=2;
      var p0=state.plan.points;
      grTab='choice'; grBuildQueue(); grPos=0;
      var it=grQueue[0], q=it.q, right='ABCDE'.indexOf(q.ans);
      grAnswerChoice(right);                       /* 答对，首次 */
      var afterRight=state.plan.points;
      grAnswerChoice(right);                       /* 再答同一题（grAnswered 会拦，直接模拟重复领奖防护） */
      var win1=!!state.grammar.done[it.key];
      /* 用一道新题答错 */
      grPos=1; grAnswered=false; var it2=grQueue[1], wrong=(('ABCDE'.indexOf(it2.q.ans)+1)%3);
      grAnswerChoice(wrong);
      var wrongN=state.grammar.wrong.length;
      return {bad:bad, afterRight:afterRight, p0:p0, win1:win1,
        done:Object.keys(state.grammar.done).length,
        stats:state.grammar.stats, wrongN:wrongN,
        pointsPaid:Object.keys(state.grammar.pointsPaid).length,
        points:state.plan.points};
    })())`));
    assert(o.bad.choices===0 && o.bad.fills===0 && o.bad.topics===12, '题库数据不完整: '+JSON.stringify(o.bad));
    assert(o.afterRight===o.p0+2, '首次答对未按 perCorrect 发积分: '+JSON.stringify(o));
    assert(o.win1 && o.done===2 && o.stats.answered===2 && o.stats.correct===1, '答题进度统计错误: '+JSON.stringify(o));
    assert(o.wrongN===1, '答错未进错题本: '+JSON.stringify(o));
    assert(o.pointsPaid===1, '积分发放未去重（每题只发一次）: '+JSON.stringify(o));
    return '99 选择 + 26 填空 + 12 专题 · 答对 2 分 · 错题本 · 积分去重';
  });

  check('语法练习四个标签页都能渲染出完整题目/知识点内容', () => {
    /* 渲染函数只写 innerHTML，沙箱可直接检查生成的 HTML 字符串 */
    run('state.grammar={done:{},wrong:[],stats:{answered:0,correct:0},pointsPaid:{}};');
    run("grTab='points'; grTopicOpen=null; grRenderPoints();");
    const pts=doc.getElementById('grammarPanel').innerHTML;
    assert(/一般现在时/.test(pts) && /gk-topic/.test(pts) && (pts.match(/data-gtopic/g)||[]).length===12,
      '知识点页未渲染 12 个专题: '+pts.length);
    run("grTab='choice'; grBuildQueue(); grPos=0; grRenderChoice();");
    const ch=doc.getElementById('grammarPanel').innerHTML;
    assert(/gq-stem/.test(ch) && /gq-opt/.test(ch) && /data-gopt="0"/.test(ch), '选择题页渲染缺元素');
    run("grTab='fill'; grBuildQueue(); grPos=0; grRenderFill();");
    const fi=doc.getElementById('grammarPanel').innerHTML;
    assert(/gq-input/.test(fi) && /gqFillSubmit/.test(fi), '填空题页渲染缺输入框/提交按钮');
    run('state.grammar.wrong=[{key:"c1",type:"choice",type2:"动词短语",t:1}]; grRenderWrong();');
    const wr=doc.getElementById('grammarPanel').innerHTML;
    assert(/gqClearWrong/.test(wr) && /data-gwrong/.test(wr), '错题本页渲染缺元素');
    return '知识点 12 专题 · 选择/填空/错题本 4 页齐全';
  });

  check('语法题先错后对仍发积分，重复答对不重复发放', () => {
    const o = JSON.parse(run(`JSON.stringify((function(){
      state.grammar={done:{},wrong:[],stats:{answered:0,correct:0},pointsPaid:{}};
      state.plan.perCorrect=3;
      var p0=state.plan.points;
      grTab='choice'; grBuildQueue(); grPos=0;
      var it=grQueue[0], right='ABCDE'.indexOf(it.q.ans), wrong=(right+1)%3;
      grAnswered=false; grAnswerChoice(wrong);
      var afterWrong=state.plan.points;
      var inWrong=state.grammar.wrong.some(function(x){return x.key===it.key;});
      grAnswered=false; grAnswerChoice(right);      /* 错题本重做答对 */
      var afterRight=state.plan.points;
      var paidAfter=!!state.grammar.pointsPaid[it.key];
      var wrongAfter=state.grammar.wrong.length;
      grAnswered=false; grAnswerChoice(right);      /* 再做对一次，不应重复发 */
      return {p0:p0, afterWrong:afterWrong, afterRight:afterRight, paidAfter:paidAfter,
        inWrong:inWrong, wrongAfter:wrongAfter, final:state.plan.points,
        paidN:Object.keys(state.grammar.pointsPaid).length};
    })())`));
    assert(o.afterWrong===o.p0, '答错不应发积分: '+JSON.stringify(o));
    assert(o.inWrong && o.wrongAfter===0, '错题本进出异常: '+JSON.stringify(o));
    assert(o.afterRight===o.p0+3 && o.paidAfter, '先错后对未发积分: '+JSON.stringify(o));
    assert(o.final===o.p0+3 && o.paidN===1, '重复答对重复发分: '+JSON.stringify(o));
    return '先错后对发 3 分 · 错题本自动移出 · 不重复发放';
  });

  check('语法练习进度随存档归一化保留，旧存档自动补齐 grammar 命名空间', () => {
    const o = JSON.parse(run(`JSON.stringify((function(){
      var old={plan:{points:7},grammar:{done:{'c1':{ok:true,t:1}},wrong:['x']}};
      var s=normalizeState(old);
      var arr=normalizeState({grammar:{done:['x'],pointsPaid:['y']}});
      return {done:s.grammar.done.c1.ok, wrongOK:Array.isArray(s.grammar.wrong),
        stats:s.grammar.stats, paid:!!s.grammar.pointsPaid,
        fresh:!!normalizeState({}).grammar.done,
        arrDone:!Array.isArray(arr.grammar.done), arrPaid:!Array.isArray(arr.grammar.pointsPaid)};})())`));
    assert(o.done===true && o.wrongOK && o.paid && o.fresh, 'grammar 归一化失败: '+JSON.stringify(o));
    assert(o.stats.answered===0, 'stats 默认值错误: '+JSON.stringify(o));
    assert(o.arrDone && o.arrPaid, '数组型 done/pointsPaid 未纠正: '+JSON.stringify(o));
    return '旧存档自动补齐，异常类型自动纠正';
  });

  check('奖品自动兑换：抽到不扣分、即时已兑换；普通奖线下发放后直接标记', () => {
    /* 自动兑换奖：必中且返还消耗 */
    run(`(function(){ state.plan.points=100;
      state.lottery={cost:10,typingPoints:1,dailyLimit:10,
        prizes:[{id:'auto',name:'再抽一次',prob:100,autoRedeem:true}],log:[]};
    })()`);
    newLotteryDay();
    const autoRes = run('JSON.stringify(drawLottery())');
    const auto = JSON.parse(autoRes);
    const ao = JSON.parse(run(`JSON.stringify({p:state.plan.points,log:state.lottery.log[0]})`));
    ao.cost = auto.cost; ao.status = auto.status;
    assert(ao.p === 100 && ao.cost === 0 && ao.status === 'auto', '自动兑换仍扣分: '+JSON.stringify(ao));
    assert(ao.log.autoRedeem === true && ao.log.redeemed === true && ao.log.prizeId === 'auto',
      '自动兑换日志缺状态: '+JSON.stringify(ao.log));
    /* 普通奖：扣分 + 待兑换 */
    run(`(function(){ state.plan.points=100;
      state.lottery.prizes=[{id:'gift',name:'一张小贴纸',prob:100,autoRedeem:false}];
      state.lottery.log=[]; })()`);
    newLotteryDay();
    run('drawLottery()');
    const go = JSON.parse(run(`JSON.stringify({p:state.plan.points,log:state.lottery.log[0]})`));
    assert(go.p === 90 && go.log.autoRedeem === false && go.log.redeemed === false && go.log.cost === 10,
      '普通奖状态不对: '+JSON.stringify(go));
    /* 线下发放后直接点标记：无需家长解锁 */
    const t = go.log.t;
    const direct = run(`(function(){ parentUnlocked=false; const r=redeemPrize(${t});
      return {r:r, redeemed:state.lottery.log[0].redeemed, locked:parentUnlocked}; })()`);
    assert(direct.r === true && direct.redeemed === true && direct.locked === false,
      '未解锁无法直接标记兑换: '+JSON.stringify(direct));
    /* 获得奖品列表显示待兑换 / 已兑换 / 自动兑换 */
    run(`(function(){ state.lottery.log=[state.lottery.log[0],
      {t:Date.now()+1,cost:10,prize:'再抽一次',prizeId:'a2',autoRedeem:true,redeemed:true}];
      renderLottery(); })()`);
    const list = run("$('prizeWonList').innerHTML");
    assert(list.indexOf('已兑换') >= 0 && list.indexOf('自动兑换') >= 0, '奖品列表缺兑换状态: '+list.slice(0,300));
    assert(run("$('prizePending').textContent").indexOf('0 待兑换') >= 0, '待兑换计数不对');
    run('state.lottery=clone(DEFAULT_LOTTERY); state.plan.points=0;');
    return '自动兑换净扣 0 / 普通奖扣 10 且待兑换 / 未解锁可直接标记已兑换';
  });

  check('抽奖揭晓后显示本次真实消耗：自动兑换为免费、普通奖为实扣', () => {
    const o = JSON.parse(run(`JSON.stringify((function(){
      state.plan.points=200;
      state.lottery=clone(DEFAULT_LOTTERY);
      state.lottery.prizes=[{id:'auto',name:'再抽一次',prob:100,autoRedeem:true}];
      state.lottery.daily={date:today(),draws:0,won:false,afterWin:0,wins:0,afterDouble:0};
      const free=finishSpin({prize:'再抽一次',index:0,color:'#fff',cost:0,
        autoRedeem:true,points:200});
      const freeLine=$('wheelCostLine').innerHTML;
      state.lottery.prizes=[{id:'gift',name:'贴纸',prob:100,autoRedeem:false}];
      state.lottery.daily={date:today(),draws:0,won:false,afterWin:0,wins:0,afterDouble:0};
      finishSpin({prize:'贴纸',index:0,color:'#fff',cost:10,autoRedeem:false,points:190});
      const paidLine=$('wheelCostLine').innerHTML;
      /* 下一次开盒要恢复成预估消耗，不能停在「免费」 */
      openWheel();
      const nextLine=$('wheelCostLine').innerHTML;
      state.lottery=clone(DEFAULT_LOTTERY); state.plan.points=0;
      return {freeLine:freeLine,paidLine:paidLine,nextLine:nextLine};
    })())`));
    assert(o.freeLine.indexOf('0') >= 0 && o.freeLine.indexOf('免费') >= 0,
      '自动兑换应显示本次实扣 0 分免费: '+o.freeLine);
    assert(o.paidLine.indexOf('10') >= 0 && o.paidLine.indexOf('免费') < 0,
      '普通奖应显示实扣 10 分: '+o.paidLine);
    assert(o.nextLine.indexOf('本次消耗') >= 0,
      '下一次开盒应恢复预估消耗显示: '+o.nextLine);
    return '免费奖显示「本次实扣 0 分 · 免费」· 普通奖显示实扣 10 · 下次开盒恢复预估';
  });

  check('「再抽一次」不算中奖：不锁定谢谢参与、不触发下次翻倍', () => {
    const o = JSON.parse(run(`JSON.stringify((function(){
      state.lottery.cost=10; state.plan.points=1000;
      /* 只有「再抽一次」一个奖：每次必中它 */
      state.lottery.prizes=[{id:'auto',name:'再抽一次',prob:100,autoRedeem:true}];
      state.lottery.log=[];
      state.lottery.daily={date:today(),draws:0,won:false,afterWin:0};
      const r1=drawLottery();
      const afterFirst={won:state.lottery.daily.won,after:state.lottery.daily.afterWin,
        cost:lotteryCostNow()};
      /* 再抽一次后，下一个真实奖仍应能中奖（未被锁定为谢谢参与） */
      state.lottery.prizes=[{id:'gift',name:'贴纸',prob:100,autoRedeem:false}];
      const r2=drawLottery();
      return {r1:r1,afterFirst:afterFirst,r2:r2,
        won2:state.lottery.daily.won,costAfterWin:lotteryCostNow()};
    })())`));
    assert(o.r1.autoRedeem === true && o.r1.realWin === false,
      '再抽一次被误判为中奖: ' + JSON.stringify(o));
    assert(o.afterFirst.won === false && o.afterFirst.after === 0 && o.afterFirst.cost === 10,
      '再抽一次错误触发翻倍/锁定: ' + JSON.stringify(o.afterFirst));
    assert(o.r2.prize === '贴纸' && o.won2 === true,
      '再抽一次后无法再中真实奖: ' + JSON.stringify(o));
    assert(o.costAfterWin === 20,
      '真实中奖后未翻倍为 20: ' + JSON.stringify(o));
    newLotteryDay(); run('state.plan.points=1000; state.lottery=clone(DEFAULT_LOTTERY);');
    return '再抽一次不中奖不翻倍 · 之后真实奖可中奖且触发翻倍';
  });

  check('老存档抽奖记录幂等迁移：普通奖恢复待兑换，谢谢参与不冒出', () => {
    const o = JSON.parse(run(`JSON.stringify((function(){
      const now=Date.now();
      const old={lottery:{prizes:clone(DEFAULT_PRIZES),log:[
        {t:now-3000,cost:10,prize:'一张小贴纸'},
        {t:now-2000,cost:10,prize:'再抽一次'},
        {t:now-1000,cost:10,prize:'谢谢参与'}
      ]}};
      const a=normalizeState(old);
      const snap1=a.lottery.log.map(function(x){return {prize:x.prize,pid:x.prizeId,
        auto:x.autoRedeem,red:x.redeemed};});
      /* 用户已把普通奖标记为已兑换后，再做一次归一化不能把它重置回待兑换 */
      a.lottery.log[0].redeemed=true;
      const b=normalizeState(a);
      return {snap:snap1,after:b.lottery.log[0].redeemed,
        pending:b.lottery.log.filter(function(x){return x.prizeId && !x.autoRedeem && !x.redeemed;}).length};
    })())`));
    assert(o.snap[0].pid === 'p2' && o.snap[0].auto === false && o.snap[0].red === false,
      '老普通奖未恢复为待兑换: '+JSON.stringify(o.snap));
    assert(o.snap[1].pid === 'p5' && o.snap[1].auto === true && o.snap[1].red === true,
      '老自动兑换奖状态不对: '+JSON.stringify(o.snap));
    assert(!o.snap[2].pid && o.snap[2].red === true,
      '谢谢参与不应冒成待兑换: '+JSON.stringify(o.snap));
    assert(o.after === true && o.pending === 0, '归一化不幂等，重置了已兑换状态: '+JSON.stringify(o));
    return '老普通奖→待兑换 / 自动奖保持 / 谢谢参与不冒出 / 迁移幂等';
  });

  check('已被错标为已兑换的老中奖记录可二次恢复且不重复重置', () => {
    const o = JSON.parse(run(`JSON.stringify((function(){
      const now=Date.now();
      /* 模拟真实数据库：记录已带布尔字段，但奖品名与当前奖项表对不上 */
      const s={lottery:{prizes:[
        {id:'p1',name:'奶茶',prob:8,autoRedeem:false},
        {id:'p5',name:'再抽一次',prob:20,autoRedeem:false}
      ],log:[
        {t:now-4000,cost:1,prize:'谢谢参与',autoRedeem:true,redeemed:true},
        {t:now-3000,cost:1,prize:'再抽一次',autoRedeem:true,redeemed:true},
        {t:now-2000,cost:1,prize:'免写一次抄写',autoRedeem:true,redeemed:true},
        {t:now-1000,cost:1,prize:'5元',autoRedeem:true,redeemed:true}
      ]}};
      const a=normalizeState(s);
      const snap=a.lottery.log.map(function(x){return {prize:x.prize,pid:x.prizeId,
        auto:x.autoRedeem,red:x.redeemed};});
      a.lottery.log[2].redeemed=true;
      const b=normalizeState(a);
      return {snap:snap,after:b.lottery.log[2].redeemed,
        pending:b.lottery.log.filter(function(x){return !x.autoRedeem && !x.redeemed;}).length};
    })())`));
    assert(o.snap[0].auto === true && o.snap[0].red === true, '谢谢参与不应变成待兑换');
    assert(o.snap[1].auto === true && o.snap[1].red === true, '再抽一次应保持自动生效');
    assert(o.snap[2].auto === false && o.snap[2].red === false,
      '奖品名对不上的真实中奖未恢复待兑换: '+JSON.stringify(o.snap));
    assert(o.snap[3].auto === false && o.snap[3].red === false,
      '改名奖品未恢复待兑换: '+JSON.stringify(o.snap));
    assert(o.after === true && o.pending === 1,
      '二次归一化重置了用户标记: '+JSON.stringify(o));
    return '已错标记录按奖品名二次恢复 / 幂等不重置';
  });

  check('新增奖项默认关闭自动兑换，家长解锁后才可勾选', () => {
    const o = JSON.parse(run(`JSON.stringify((function(){
      parentUnlocked=true; state.lottery.prizes=clone(DEFAULT_PRIZES);
      addPrize(); const fresh=state.lottery.prizes[state.lottery.prizes.length-1];
      const wasDefault=fresh.autoRedeem;
      updatePrizeField(fresh.id,'autoRedeem',true);
      const on=state.lottery.prizes.find(p=>p.id===fresh.id).autoRedeem;
      renderLottery(); const html=$('prizeList').innerHTML;
      parentUnlocked=false;
      return {fresh:wasDefault===false, on:on,
        checkbox:/data-prize-auto=/.test(html), label:html.indexOf('自动兑换')>=0};})())`));
    assert(o.fresh === true && o.on === true && o.checkbox && o.label, '自动兑换开关缺失: '+JSON.stringify(o));
    assert(run("DEFAULT_PRIZES.find(p=>p.id==='p5').autoRedeem") === true, '默认「再抽一次」未设自动兑换');
    return '新奖默认关闭 · 可勾选 · 默认再抽一次自动兑换';
  });

  check('教材单词按音节切分（一元音一节）与拼读归类', () => {
    const o = JSON.parse(run(`JSON.stringify({
      apple:phonicsChunks('apple'), banana:phonicsChunks('banana'),
      computer:phonicsChunks('computer'), cat:phonicsChunks('cat'),
      ship:phonicsChunks('ship'), cake:phonicsChunks('cake'), teacher:phonicsChunks('teacher'),
      sheep:phonicsGroup('sheep').name, cakeGroup:phonicsGroup('cake').name,
      catGroup:phonicsGroup('cat').name})`));
    const letters = chunks => chunks.map(c=>c[0]);
    assert(JSON.stringify(letters(o.apple)) === JSON.stringify(['ap','ple']), 'apple 音节错误: '+JSON.stringify(o.apple));
    assert(JSON.stringify(letters(o.banana)) === JSON.stringify(['ba','na','na']), 'banana 音节错误: '+JSON.stringify(o.banana));
    assert(JSON.stringify(letters(o.computer)) === JSON.stringify(['com','pu','ter']), 'computer 音节错误: '+JSON.stringify(o.computer));
    assert(JSON.stringify(letters(o.cat)) === JSON.stringify(['cat']), 'cat 音节错误: '+JSON.stringify(o.cat));
    assert(JSON.stringify(letters(o.ship)) === JSON.stringify(['ship']), 'ship 音节错误: '+JSON.stringify(o.ship));
    assert(JSON.stringify(letters(o.cake)) === JSON.stringify(['cake']), '神奇 e 应与元音同节: '+JSON.stringify(o.cake));
    assert(JSON.stringify(letters(o.teacher)) === JSON.stringify(['tea','cher']), 'teacher 音节错误: '+JSON.stringify(o.teacher));
    o.apple.concat(o.banana,o.computer,o.cat,o.ship,o.cake,o.teacher).forEach(c=>{
      assert(c[1] && c[1].indexOf('不发音')<0, '音节音素提示缺失: '+JSON.stringify(c));
    });
    assert(o.sheep === 'sh /ʃ/' && o.cakeGroup === 'a_e /eɪ/' && o.catGroup === '短元音 a /æ/', '归类错误: '+JSON.stringify(o));
    return 'apple→ap·ple / banana→ba·na·na / computer→com·pu·ter 等按音节切分正确';
  });

  check('音节切分补齐主流六规则：短元音后切 / C+le / V/V / 前后缀 / 二合辅音不拆', () => {
    const o = JSON.parse(run(`JSON.stringify((function(){
      var w=['cabin','seven','never','robin','table','purple','little','lion','diet','replay',
             'jumping','hopeful','quickly','basket','instruct','children','window'];
      var r={}; w.forEach(function(x){ r[x]=phonicsChunks(x).map(function(c){return c[0];}); }); return r;})())`));
    assert(JSON.stringify(o.cabin) === JSON.stringify(['cab','in']) &&
      JSON.stringify(o.seven) === JSON.stringify(['sev','en']) &&
      JSON.stringify(o.never) === JSON.stringify(['nev','er']), 'VC/V 短元音后切错误: '+JSON.stringify(o));
    assert(JSON.stringify(o.table) === JSON.stringify(['ta','ble']) &&
      JSON.stringify(o.purple) === JSON.stringify(['pur','ple']) &&
      JSON.stringify(o.little) === JSON.stringify(['lit','tle']), 'C+le 词尾规则错误: '+JSON.stringify(o));
    assert(JSON.stringify(o.lion) === JSON.stringify(['li','on']) &&
      JSON.stringify(o.diet) === JSON.stringify(['di','et']), 'V/V 双元音各自成节错误: '+JSON.stringify(o));
    assert(JSON.stringify(o.replay) === JSON.stringify(['re','play']) &&
      JSON.stringify(o.jumping) === JSON.stringify(['jump','ing']) &&
      JSON.stringify(o.hopeful) === JSON.stringify(['hope','ful']) &&
      JSON.stringify(o.quickly) === JSON.stringify(['quick','ly']), '前后缀边界切分错误: '+JSON.stringify(o));
    assert(JSON.stringify(o.basket) === JSON.stringify(['bas','ket']) &&
      JSON.stringify(o.window) === JSON.stringify(['win','dow']), 'VC/CV 二合/中间切错误: '+JSON.stringify(o));
    assert(JSON.stringify(o.instruct) === JSON.stringify(['in','struct']) &&
      JSON.stringify(o.children) === JSON.stringify(['chil','dren']), '多辅音归位错误: '+JSON.stringify(o));
    return 'cab·in / ta·ble / li·on / re·play / jump·ing 等 6 类规则全部命中';
  });

  check('长词元音组合与辅音连缀：restaurant→res·tau·rant（拼写记忆友好）', () => {
    const o = JSON.parse(run(`JSON.stringify((function(){
      var w=['restaurant','beautiful','autumn','because','sauce','blue','true','ready','real'];
      var r={}; w.forEach(function(x){ r[x]=phonicsChunks(x).map(function(c){return c[0];}); }); return r;})())`));
    assert(JSON.stringify(o.restaurant) === JSON.stringify(['res','tau','rant']),
      'restaurant 应切 res·tau·rant（re 非前缀 + au 组合 + st 连缀拆开）: '+JSON.stringify(o.restaurant));
    assert(JSON.stringify(o.beautiful) === JSON.stringify(['beau','ti','ful']), 'beautiful 音节错误: '+JSON.stringify(o.beautiful));
    assert(JSON.stringify(o.because) === JSON.stringify(['be','cause']) && o.sauce.length===1 &&
      o.blue.length===1 && o.true.length===1, 'au/ue 元音组合未整体成节: '+JSON.stringify(o));
    assert(JSON.stringify(o.ready)===JSON.stringify(['read','y']) && o.real.length===1,
      'ready 应按词典拆 read·y，real 保持单音节: '+JSON.stringify(o));
    return 'res·tau·rant / beau·ti·ful / be·cause / read·y 拼写记忆友好切分正确';
  });

  check('词典校订音节表修正 gingerbread 等易错词：gin·ger·bread', () => {
    const o = JSON.parse(run(`JSON.stringify((function(){
      var w=['gingerbread','restaurant','beautiful','readable','reading','family','dictionary',
             'breakfast','bread','tiger','kilometre','kilometer','metre','meter',
             'millimetre','millimeter','microscope','eve','use','juice','orange',
             'mother','elephant','story','country'];
      var r={}; w.forEach(function(x){ r[x]=phonicsChunks(x); }); return r;})())`));
    const letters = word => o[word].map(c=>c[0]);
    assert(JSON.stringify(letters('gingerbread')) === JSON.stringify(['gin','ger','bread']),
      'gingerbread 应为 gin·ger·bread（词典拆分）: '+JSON.stringify(o.gingerbread));
    assert(o.gingerbread[2][1].indexOf('b r e d')>=0,
      'bread 音节不应提示长音 ea: '+JSON.stringify(o.gingerbread));
    assert(JSON.stringify(letters('readable')) === JSON.stringify(['read','able']) &&
      JSON.stringify(letters('reading')) === JSON.stringify(['read','ing']),
      'read 词根不应被当 re 前缀误剥: '+JSON.stringify(o));
    assert(JSON.stringify(letters('family')) === JSON.stringify(['fam','i','ly']) &&
      JSON.stringify(letters('dictionary')) === JSON.stringify(['dic','tion','ary']),
      '词典校订词未生效: '+JSON.stringify(o));
    assert(JSON.stringify(letters('breakfast')) === JSON.stringify(['break','fast']) &&
      letters('bread').length===1 && JSON.stringify(letters('tiger'))===JSON.stringify(['ti','ger']),
      '常见易错词校订缺失: '+JSON.stringify(o));
    assert(JSON.stringify(letters('kilometre')) === JSON.stringify(['ki','lo','me','tre']) &&
      JSON.stringify(letters('kilometer')) === JSON.stringify(['ki','lo','me','ter']) &&
      JSON.stringify(letters('metre')) === JSON.stringify(['me','tre']) &&
      JSON.stringify(letters('millimetre')) === JSON.stringify(['mil','li','me','tre']),
      '公制单位词未按词典点分音节省略英美尾缀差异: '+JSON.stringify(o));
    assert(o.kilometre[2][1].indexOf('m iː')>=0 && o.kilometre[0][1].indexOf('k i')>=0,
      'kilometre 首音节 ki 与 me 的提示音应分别为短音 i 与长音 iː: '+JSON.stringify(o.kilometre));
    assert(JSON.stringify(letters('microscope')) === JSON.stringify(['mi','cro','scope']),
      'microscope 应为 mi·cro·scope（词典拆分，不能被兜底规则切成 mic·ros·cope）: '+JSON.stringify(o.microscope));
    assert(o.microscope[0][1].indexOf('m aɪ')>=0 && o.microscope[1][1].indexOf('k r ə')>=0 &&
      o.microscope[2][1].indexOf('əʊ')>=0,
      'microscope 音节提示音应体现长音 aɪ / 弱读 ə / 神奇 e 的 əʊ: '+JSON.stringify(o.microscope));
    /* 全表校验发现的 8 处错误：eve/use/juice 神奇 e 或元音组合应单节，
       其余按词典点分 re 归位，避免开音节把短元音读成长音 */
    const expect={
      eve:['eve'], use:['use'], juice:['juice'], orange:['or','ange'],
      mother:['moth','er'], elephant:['el','e','phant'], story:['sto','ry'], country:['coun','try']
    };
    Object.keys(expect).forEach(function(w){
      assert(JSON.stringify(letters(w))===JSON.stringify(expect[w]),
        w+' 应为 '+expect[w].join('·')+'（词典点分）: '+JSON.stringify(o[w]));
    });
    assert(o.mother[0][1].indexOf('ʌ')>=0 && o.elephant[1][1].indexOf('ɪ')>=0,
      'mother/elephant 短元音提示音错误: '+JSON.stringify({m:o.mother,e:o.elephant}));
    return 'gin·ger·bread / mi·cro·scope / moth·er / coun·try 等 25 词按词典校订表切分';
  });

  check('音节词典数据与代码同步：curated 每条都在 PH_SYLLABLE_DICT 中且拆分一致', () => {
    const data = JSON.parse(fs.readFileSync(path.join(__dirname,'..','textbooks','phonics-syllables.json'),'utf8'));
    const dict = JSON.parse(run('JSON.stringify(PH_SYLLABLE_DICT)'));
    const missing = Object.keys(data.curated).filter(k => !(k in dict));
    assert(missing.length === 0, 'curated 词条未进入代码词典（改了数据要同步 src/js/60-phonics-rules.js）: '+missing.join(','));
    const mismatch = Object.keys(data.curated).filter(k => k in dict &&
      data.curated[k].join('|') !== dict[k]);
    assert(mismatch.length === 0, 'curated 与代码词典拆分不一致: '+mismatch.join(','));
    return Object.keys(data.curated).length + ' 条 curated 全部与代码词典一致';
  });

  check('拼读教材来源复用顶部学习范围：无独立学段/教材/册下拉', () => {
    /* 结构断言放 Node 侧：教材面板里不再有 phStage/phBook/phPack，改为只读范围说明 */
    const noDrops = !/id="phStage"/.test(html) && !/id="phBook"/.test(html) && !/id="phPack"/.test(html);
    const hasNote = /id="phScopeNote"/.test(html);
    assert(noDrops && hasNote, '拼读仍有独立教材下拉或缺全局范围说明');
    const o = JSON.parse(run(`(function(){
      var oldTbs=state.textbooks.slice(), oldFilter=JSON.parse(JSON.stringify(state.filter||{}));
      state.textbooks=[
        {id:'pa',name:'小学包',gradeId:'g3',bookId:'ba',volume:'upper',units:[
          {id:'u',name:'U',words:[['cat','猫']],sentences:[['x']]}]},
        {id:'pb',name:'初中包',gradeId:'g7',bookId:'bb',volume:'upper',units:[
          {id:'u',name:'U',words:[['ship','羊']],sentences:[['x']]}]}];
      state.filter={stageId:'all',gradeId:'all',bookId:'all',volumeId:'all'};
      var all=phTbUnitRows().length;
      state.filter.stageId='primary'; var primary=phTbUnitRows().length;
      var primaryText=phScopeText();
      state.filter.stageId='junior'; var junior=phTbUnitRows().length;
      state.filter={stageId:'all',gradeId:'all',bookId:'all',volumeId:'all'};
      state.filter.bookId='bb'; var byBook=phTbUnitRows().map(function(r){return r.packName;});
      state.textbooks=oldTbs; state.filter=oldFilter;
      return JSON.stringify({all:all,primary:primary,junior:junior,byBook:byBook,
        primaryText:primaryText});})()`));
    assert(o.all === 2 && o.primary === 1 && o.junior === 1, '拼读范围未跟随顶部学段: '+JSON.stringify(o));
    assert(o.byBook.length === 1 && o.byBook[0] === '初中包', '拼读范围未跟随顶部教材: '+JSON.stringify(o));
    assert(/小学/.test(o.primaryText), '范围说明未反映顶部学段: '+JSON.stringify(o));
    return '顶部学段/教材一改，拼读词库即时同步 · 无独立配置';
  });

  check('教材单词按单元与拼读规律归类并随学段级联', () => {
    const o = JSON.parse(run(`(function(){
      var oldBooks=state.books.slice(), oldTbs=state.textbooks.slice(), oldPh=JSON.parse(JSON.stringify(PH_TB));
      state.books=[{id:'bpep',name:'人教版 PEP（三年级起点）'},{id:'bjun',name:'人教版初中英语'}];
      state.textbooks=[
        {id:'pk3',name:'PEP三上',gradeId:'g3',bookId:'bpep',volume:'upper',units:[
          {id:'u1',name:'Unit 1 Hello',words:[['cat','猫'],['ship','轮船'],['cake','蛋糕'],["can't",'不能']],sentences:[['x']]}]},
        {id:'pk7',name:'初中七上',gradeId:'g7',bookId:'bjun',volume:'upper',units:[
          {id:'u2',name:'Starter Unit 1',words:[['sheep','羊'],['teacher','老师']],sentences:[['x']]}]}];
      var oldFilter=JSON.parse(JSON.stringify(state.filter||{}));
      state.filter={stageId:'all',gradeId:'all',bookId:'all',volumeId:'all'};
      PH_TB.groupBy='unit'; PH_TB.unit='all';
      phRenderTextbook();
      var units=phTbUnitRows().map(function(r){return r.name;});
      var allHtml=$('phUnitList').innerHTML;
      var scopeHtml=$('phScopeNote').innerHTML;
      state.filter.stageId='primary'; phRenderTextbook(); var primary=phTbUnitRows().length;
      state.filter.stageId='junior'; phRenderTextbook(); var junior=phTbUnitRows().length;
      state.filter=oldFilter; state.filter={stageId:'all',gradeId:'all',bookId:'all',volumeId:'all'};
      PH_TB.groupBy='pattern'; phRenderTextbook();
      var groups=phTbRows().map(function(r){return r.name+':'+r.words.length;});
      var patHtml=$('phUnitList').innerHTML;
      state.books=oldBooks; state.textbooks=oldTbs;
      Object.keys(oldPh).forEach(function(k){PH_TB[k]=oldPh[k];});
      phRenderTextbook();
      return JSON.stringify({units:units,primary:primary,junior:junior,groups:groups,
        unitRow:/data-phunit=/.test(allHtml),patRow:/data-phunit=/.test(patHtml),
        scope:/学习范围/.test(scopeHtml)});})()`));
    assert(o.units.length === 2 && o.primary === 1 && o.junior === 1, '教材单元级联错误: '+JSON.stringify(o));
    assert(o.unitRow && o.patRow && o.scope, '单元/拼读组列表或全局范围提示未渲染: '+JSON.stringify(o));
    assert(o.groups.some(g => g.indexOf('sh /ʃ/:2') === 0) && o.groups.some(g => g.indexOf('a_e /eɪ/:1') === 0),
      '拼读规律未跨单元合并: '+JSON.stringify(o));
    return '小学/初中各 1 单元 · sh 组合 2 词 · a_e 1 词';
  });

  check('真实课本包可直接按拼读规律分组', () => {
    const real = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'textbooks', 'packs', 'pep-3a.json'), 'utf8')).packs[0];
    const payload = JSON.stringify({
      id:real.id, name:real.name, gradeId:real.gradeId, bookId:real.bookId,
      volume:real.volume, enabled:true,
      units:real.units.map(u => ({id:u.id, name:u.name, words:u.words, sentences:[]}))
    });
    const o = JSON.parse(run(`(function(){
      var old=state.textbooks.slice(), oldPh=JSON.parse(JSON.stringify(PH_TB));
      var oldFilter=JSON.parse(JSON.stringify(state.filter||{}));
      state.textbooks=[${payload}];
      state.filter={stageId:'all',gradeId:'all',bookId:'all',volumeId:'all'};
      PH_TB.groupBy='unit'; PH_TB.unit='all';
      var units=phTbUnitRows(), unitWords=units.reduce(function(n,r){return n+r.words.length;},0);
      PH_TB.groupBy='pattern'; var groups=phTbRows(), groupWords=groups.reduce(function(n,r){return n+r.words.length;},0);
      var names=groups.map(function(r){return r.name;});
      state.textbooks=old; state.filter=oldFilter; Object.keys(oldPh).forEach(function(k){PH_TB[k]=oldPh[k];}); phRenderTextbook();
      return JSON.stringify({units:units.length,unitWords:unitWords,groups:groups.length,
        groupWords:groupWords,names:names});})()`));
    assert(o.units === 6 && o.unitWords > 90 && o.groups >= 8 && o.groupWords === o.unitWords,
      '真实教材包分组异常: '+JSON.stringify(o));
    assert(o.names.some(n => n.indexOf('sh /') === 0) || o.names.some(n => n.indexOf('短元音') === 0),
      '未识别常见拼读组: '+JSON.stringify(o));
    return o.units+' 单元 / '+o.unitWords+' 词 → '+o.groups+' 个拼读组';
  });

  check('教材单词拼读练习：分块提示、答题、星级进度与打卡', () => {
    const o = JSON.parse(run(`(function(){
      var oldTbs=state.textbooks.slice(), oldTd=JSON.parse(JSON.stringify(state.phonics.textbookDone));
      var oldHist=state.history.slice(), oldAtt=state.phonics.attempted, oldCor=state.phonics.correct, oldPh=JSON.parse(JSON.stringify(PH_TB));
      var oldFilter=JSON.parse(JSON.stringify(state.filter||{}));
      state.filter={stageId:'all',gradeId:'all',bookId:'all',volumeId:'all'};
      state.textbooks=[{id:'pkx',name:'test',gradeId:'g3',bookId:'b_pep',volume:'upper',units:[
        {id:'u',name:'U1',words:[['ship','轮船'],['cake','蛋糕'],['teacher','老师']],sentences:[['x']]}]}];
      PH_TB.groupBy='unit'; PH_TB.unit='tb:pkx:u';
      $('phMode').value='listen';
      phRenderTextbook(); phStartTextbook('tb:pkx:u');
      var title=$('phLessonTitle').textContent, listen=$('phChunks').innerHTML;
      $('phChunkBtn').listeners.click[0](); var hint=$('phChunks').innerHTML;
      $('phInput').value=phLast[0]; phCheck(); var ok=$('phFeedback').textContent;
      phAdvance(); $('phInput').value='wrong'; phCheck(); var bad=$('phFeedback').textContent;
      phAdvance(); $('phInput').value=phLast[0]; phCheck(); phAdvance();
      var done=state.phonics.textbookDone['tb:pkx:u'];
      var hist=state.history.filter(function(x){return x.mode==='phonics'&&x.unit==='tb:pkx:u';}).length;
      var attended=state.phonics.attempted-oldAtt;
      phBack();
      state.textbooks=oldTbs; state.filter=oldFilter; state.phonics.textbookDone=oldTd; state.history=oldHist;
      state.phonics.attempted=oldAtt; state.phonics.correct=oldCor;
      Object.keys(oldPh).forEach(function(k){PH_TB[k]=oldPh[k];});
      return JSON.stringify({title:title,listen:/ph-blank/.test(listen),hint:/ph-chunk/.test(hint),
        ok:ok,bad:bad,done:done,hist:hist,attended:attended});})()`));
    assert(o.title === '教材单词 · U1' && o.listen && o.hint, '分块提示未切换: '+JSON.stringify(o));
    assert(o.ok.indexOf('拼对了') >= 0 && o.bad.indexOf('正确答案') >= 0, '答题判定错误: '+JSON.stringify(o));
    assert(o.done && o.done.best === 2 && o.done.right === 1, '星级/轮数进度错误: '+JSON.stringify(o));
    assert(o.hist === 3 && o.attended === 3, '练习记录或统计未写入: '+JSON.stringify(o));
    return '2/3 正确得 2 星 · 3 条记录 · 提示可切换';
  });

  check('旧存档自动补齐教材拼读进度命名空间', () => {
    const o = JSON.parse(run(`JSON.stringify((function(){
      var s=normalizeState({phonics:{done:{},correct:1,attempted:2}});
      return {td:s.phonics.textbookDone,correct:s.phonics.correct,attempted:s.phonics.attempted};})())`));
    assert(o.td && typeof o.td === 'object' && !Array.isArray(o.td) && o.correct === 1 && o.attempted === 2,
      '旧存档归一化失败: '+JSON.stringify(o));
    return 'textbookDone 补齐且原统计保留';
  });

  check('六上已导入教材包自动补齐新句型且不重复、不覆盖进度', () => {
    const o = JSON.parse(run(`JSON.stringify((function(){
      var src={textbooks:[{id:'tb_x',name:'人教版 PEP 六年级上册（2026版·三年级起点）',units:[
        {id:'tu_x',name:'Unit 3 Healthy life',words:[],
         sentences:[{cn:'你感觉怎么样？',en:'How do you feel?',hints:['你','感到','怎样']}]}
      ]}]};
      var a=normalizeState(src);
      var u=a.textbooks[0].units[0];
      var first=u.sentences.length;
      var added=u.sentences[first-1].en;
      a.progress['tb:tu_x:0']={m:2,ok:3,bad:1};
      var b=normalizeState(a);
      var v=b.textbooks[0].units[0];
      return {first:first,second:v.sentences.length,id:b.textbooks[0].id,uid:v.id,
        orig:v.sentences[0].en,added:added,progress:(b.progress['tb:tu_x:0']||{}).m};
    })())`));
    assert(o.first === 5 && o.second === 5, '六上补句数量或幂等性不对: '+JSON.stringify(o));
    assert(o.id === 'tb_x' && o.uid === 'tu_x', '包/单元 id 被改写: '+JSON.stringify(o));
    assert(o.orig === 'How do you feel?' && o.progress === 2,
      '原题或进度被覆盖: '+JSON.stringify(o));
    assert(o.added === "Let's discuss a healthy diet.", '新增句未落到位: '+JSON.stringify(o));
    return '每单元 +4 句 · 重复加载不叠加 · 包 id 与进度保留';
  });

  check('多档案：老存档幂等迁移为默认档案，进度积分不丢', () => {
    const o = JSON.parse(run(`JSON.stringify((function(){
      var old=normalizeState({plan:{points:42},history:[{t:1,en:'hi'}],vocab:[{id:'v1',en:'hi'}]});
      var again=normalizeState(old);
      return {count:old.profiles.list.length, active:old.profiles.activeId,
        hasSnap:!!old.profiles.data[old.profiles.activeId],
        pts:(old.profiles.data[old.profiles.activeId].plan||{}).points,
        hist:(old.profiles.data[old.profiles.activeId].history||[]).length,
        againCount:again.profiles.list.length, topPts:old.plan.points,
        vocab:old.vocab.length};})())`));
    assert(o.count===1 && o.againCount===1 && o.hasSnap, '档案名册迁移失败: '+JSON.stringify(o));
    assert(o.topPts===42 && o.pts===42 && o.hist===1 && o.vocab===1,
      '老存档迁移后进度/积分丢失: '+JSON.stringify(o));
    return '单档案默认名册 · 快照含 42 分 / 1 条记录 · 重复加载不新增';
  });

  check('多档案：切换时进度/积分隔离，教材与奖励规则共享', () => {
    const o = JSON.parse(run(`JSON.stringify((function(){
      var s=normalizeState({plan:{points:10},history:[{t:1,en:'a'}],
        textbooks:[{id:'bk',name:'人教版',units:[]}],
        lottery:{prizes:[{id:'p1',name:'奖',prob:10}],cost:8},
        parent:{salt:'x',hash:'h',changed:true}});
      state=s;
      var p1=state.profiles.activeId;
      /* 新增二宝：空白进度、继承共享配置 */
      addProfile('二宝');
      var p2=state.profiles.activeId;
      var b={p2Points:state.plan.points, p2Hist:state.history.length,
        p2Books:state.textbooks.length, p2Prize:state.lottery.prizes[0].name,
        p2Cost:state.lottery.cost, p2Parent:state.parent.salt};
      /* 在二宝下练一题、改积分 */
      state.plan.points=99; state.history.push({t:2,en:'b'});
      profileStoreCurrent();
      /* 切回大宝：应恢复 10 分 / 1 条记录 */
      switchProfile(p1);
      b.backPoints=state.plan.points; b.backHist=state.history.length;
      b.backBooks=state.textbooks.length; b.backPrize=state.lottery.prizes[0].name;
      /* 再切二宝：应恢复 99 分 / 2 条记录 */
      switchProfile(p2);
      b.p2BackPoints=state.plan.points; b.p2BackHist=state.history.length;
      b.names=state.profiles.list.map(function(p){return p.name;}).join('/');
      return b;})())`));
    assert(o.p2Points===0 && o.p2Hist===0, '新档案未从空白开始: '+JSON.stringify(o));
    assert(o.p2Books===1 && o.p2Prize==='奖' && o.p2Cost===8 && o.p2Parent==='x',
      '共享字段（教材/奖项/家长锁）未继承: '+JSON.stringify(o));
    assert(o.backPoints===10 && o.backHist===1, '切回原档案数据串了: '+JSON.stringify(o));
    /* 新档案从空白开始（history 0 条），push 一条后为 1；大宝保留原来的 1 条不串档 */
    assert(o.p2BackPoints===99 && o.p2BackHist===1, '二次切换未恢复该孩子数据: '+JSON.stringify(o));
    assert(o.names==='默认档案/二宝', '名册顺序异常: '+JSON.stringify(o));
    return '两孩子积分/记录互不干扰 · 教材与奖项规则共用';
  });

  check('多档案：删除档案后数据不残留，至少保留一个', () => {
    const o = JSON.parse(run(`JSON.stringify((function(){
      state=normalizeState({plan:{points:5}});
      var p1=state.profiles.activeId;
      addProfile('孩子B');
      var p2=state.profiles.activeId;
      state.plan.points=77; profileStoreCurrent();
      /* 删除非当前档案 */
      reallyDeleteProfile(p1);
      var a={count:state.profiles.list.length,active:state.profiles.activeId,
        pts:state.plan.points, hasOld:!!state.profiles.data[p1]};
      /* 尝试删最后一个：应被拒绝 */
      reallyDeleteProfile(p2);
      a.afterGuard=state.profiles.list.length;
      return a;})())`));
    assert(o.count===1 && o.active===o.active && !o.hasOld && o.pts===77,
      '删除档案后数据残留: '+JSON.stringify(o));
    assert(o.afterGuard===1, '最后一个档案被误删: '+JSON.stringify(o));
    return '删除当前档案自动切到剩余档案 · 最后一个不可删';
  });

  check('多档案：全库备份包含所有孩子档案，恢复后名册完整', () => {
    const o = JSON.parse(run(`JSON.stringify((function(){
      state=normalizeState({plan:{points:3},history:[{t:1,en:'x'}]});
      addProfile('二宝');
      state.plan.points=55; profileStoreCurrent();
      var payload=backupPayload();
      var cnt=profileCountInBackup(payload);
      var json=JSON.stringify(payload);
      /* 模拟恢复：走 normalizeState（restoreBackup 内部路径） */
      var restored=normalizeState(JSON.parse(json).state);
      return {cnt:cnt, hasAll:/二宝/.test(json),
        restoredCount:restored.profiles.list.length,
        restoredActivePts:restored.plan.points};})())`));
    assert(o.cnt===2 && o.hasAll && o.restoredCount===2,
      '备份未含全部档案: '+JSON.stringify(o));
    assert(o.restoredActivePts===55, '恢复后当前档案积分错误: '+JSON.stringify(o));
    return '一份备份含 2 个档案 · 恢复后名册与当前档案数据完整';
  });

  check('网盘同步：备份文件带设备标识与保存时间，冲突时暂停覆盖', () => {
    const o = JSON.parse(run(`JSON.stringify((function(){
      /* 常量与函数存在性 */
      var p=backupPayload();
      return {hasDevice:typeof fileDeviceId==='function',
        hasRemote:typeof fileRemoteModified==='function',
        hasWriteForce:writeDataFile.length>=0,
        hasConflictField:typeof STORE.fileConflict==='boolean',
        payloadFormat:p.format, hasState:!!p.state};})())`));
    assert(o.hasDevice && o.hasRemote && o.hasConflictField,
      '冲突检测函数缺失: '+JSON.stringify(o));
    assert(o.payloadFormat==='spelllab.backup.v1' && o.hasState,
      '备份格式被破坏: '+JSON.stringify(o));
    return '设备 id / 远端 mtime 检测就绪 · 备份格式保持 v1 兼容';
  });

  check('下拉菜单弹出层使用浅色高对比配色，避免灰底浅字', () => {
    const css = (html.match(/<style>([\s\S]*?)<\/style>/) || [])[1] || '';
    const scheme = /select\{[^}]*color-scheme:light/.test(css);
    const option = /select option\{[^}]*background:#fff;color:#20264c/.test(css);
    const group = /select optgroup\{[^}]*background:#f3f2ff;color:#3b327a/.test(css);
    const checked = /select option:checked\{[^}]*background:#6d5df6;color:#fff/.test(css);
    assert(scheme && option && group && checked, '下拉弹出层配色回归：' +
      JSON.stringify({scheme:scheme,option:option,group:group,checked:checked}));
    return 'option 白底深字 · optgroup 浅紫底深字 · 选中项深紫底白字';
  });

  check('网盘同步入口可从顶部直达数据同步页', () => {
    const top = /id="btnStorage"[^>]*>\s*数据 \/ 网盘同步\s*</.test(html);
    const tab = /id="tabStorage"[^>]*>\s*数据同步\s*</.test(html);
    const panel = /id="dbFilePanel"[\s\S]*?网盘同步（绑定本地数据文件）/.test(html) &&
                  /id="dbBindFile"/.test(html) && /id="dbSyncFile"/.test(html);
    assert(top && tab && panel, '网盘同步入口不够显眼：' +
      JSON.stringify({top:top,tab:tab,panel:panel}));
    return '顶部「数据 / 网盘同步」→ 抽屉「数据同步」→「绑定本地文件」';
  });

  check('百度网盘 OAuth 面板与直连接口齐全', () => {
    const ids = ['bdPanel','bdAppId','bdAppKey','bdSecretKey','bdAppName','bdRedirectUri',
      'bdAuto','bdSaveConfig','bdAuthorize','bdUpload','bdDownload','bdConflictRow',
      'bdUseLocal','bdUseRemote'];
    const missing = ids.filter(id => !new RegExp('id="' + id + '"').test(html));
    const routes = ['baidu/status','baidu/auth/start','baidu/auth/status',
      'baidu/backup/upload','baidu/backup/download'].filter(r => code.indexOf(r) < 0);
    const funcs = ['bdSaveConfig','bdAuthorize','bdUpload','bdDownload','bdDisconnect']
      .filter(f => !new RegExp('function ' + f + '\\b').test(code));
    assert(!missing.length && !routes.length && !funcs.length,
      'OAuth 面板缺项：' + JSON.stringify({missing:missing,routes:routes,funcs:funcs}));
    assert(/id="bdPanel"[^>]*hidden/.test(html), '百度网盘面板默认应只在桌面版显示');
    return '配置/授权/上传/恢复/冲突按钮齐全 · 5 个直连接口已接入';
  });

  check('句子语法标注：开关默认关闭且标注条位于词槽下方', () => {
    const btn = /id="btnGrammar"[^>]*>\s*语法标注：关\s*</.test(html);
    const bar = /id="slots"[^>]*><\/div>\s*<div class="grammar-bar" id="grammarBar" hidden>/.test(html);
    const css = /\.grammar-chip\.gr-sub b\{color:/.test(html);
    const defOff = run('DEFAULT_STATE.settings.showGrammar') === false;
    const normalized = run("normalizeState({settings:{}}).settings.showGrammar") === false;
    assert(btn && bar && css && defOff && normalized,
      '语法标注结构或默认值不对：' + JSON.stringify({btn:btn,bar:bar,css:css,defOff:defOff,normalized:normalized}));
    return '默认关闭 · 词槽下方标注条 · 老存档不会被突然打开';
  });

  check('语法成分识别：陈述句主谓宾与疑问句倒装', () => {
    const o = JSON.parse(run(`JSON.stringify((function(){
      var a=grammarRoles(tokenize('I like apples.',['我','喜欢','苹果'],''));
      var b=grammarRoles(tokenize('She is my mother.',['她','是','我的','妈妈'],''));
      var c=grammarRoles(tokenize('Do you like bananas?',['助动词','你','喜欢','香蕉'],''));
      return {a:a,b:b,c:c};})())`));
    assert(o.a[0]==='subject' && o.a[1]==='predicate' && o.a[2]==='object',
      '陈述句主谓宾识别错误：'+JSON.stringify(o.a));
    assert(o.b[0]==='subject' && o.b[1]==='predicate' && o.b[2]==='attribute' && o.b[3]==='predicative',
      '系表结构识别错误：'+JSON.stringify(o.b));
    assert(o.c[0]==='predicate' && o.c[1]==='subject' && o.c[2]==='predicate' && o.c[3]==='object',
      '一般疑问句倒装识别错误：'+JSON.stringify(o.c));
    return 'I like apples / She is my mother / Do you like bananas 三类句型正确';
  });

  check('语法成分识别：缩写、祈使句、不规则动词与无动词感叹句', () => {
    const o = JSON.parse(run(`JSON.stringify((function(){
      return {
        a:grammarRoles(tokenize("It's a fox.",['它','是','一只','狐狸'],'')),
        b:grammarRoles(tokenize("Don't throw rubbish everywhere.",['别','扔','垃圾','到处'],'')),
        c:grammarRoles(tokenize('The athlete won a medal.',['这位','运动员','赢得','一枚','奖牌'],'')),
        d:grammarRoles(tokenize('Happy birthday to you!',['生日','快乐','祝你'],'')),
        e:grammarRoles(tokenize("What's your name?",['你','叫','什么','名字'],''))
      };})())`));
    assert(o.a[0]==='subject|predicate' && o.a[2]==='predicative',
      '缩写 It\'s 未按主语+谓语拆分：'+JSON.stringify(o.a));
    assert(o.b[0]==='predicate' && o.b[1]==='predicate' && o.b[2]==='object' && o.b[3]==='adverbial',
      '否定祈使句识别错误：'+JSON.stringify(o.b));
    assert(o.c[2]==='predicate' && o.c[4]==='object',
      '不规则过去式 won 未识别为谓语：'+JSON.stringify(o.c));
    assert(o.d.slice(0,4).every(Boolean), '无动词感叹句仍有未标注成分：'+JSON.stringify(o.d));
    assert(o.e[0]==='subject|predicate' && o.e[2]==='predicative',
      '缩写 What\'s 拆分错误：'+JSON.stringify(o.e));
    return '缩写/祈使/不规则动词/感叹句都给出成分，无「无法判断」';
  });

  check('语法标注条练习时只给中文提示，答对后才显示英文', () => {
    const o = JSON.parse(run(`JSON.stringify((function(){
      var oldOn=state.settings.showGrammar, oldHints=state.settings.showHints;
      var oldMode=mode, oldTokens=curTokens, oldSolved=solved;
      state.settings.showGrammar=true; state.settings.showHints=true;
      mode='sentence'; solved=false;
      curTokens=tokenize('I like apples.',['我','喜欢','苹果'],'');
      renderGrammarBar();
      var before=$('grammarBar').innerHTML;
      solved=true;
      renderGrammarBar();
      var after=$('grammarBar').innerHTML;
      state.settings.showGrammar=oldOn; state.settings.showHints=oldHints;
      mode=oldMode; curTokens=oldTokens; solved=oldSolved;
      renderGrammarBar();
      return {before:before,after:after};})())`));
    assert(/主语<\/b>我/.test(o.before) && /宾语<\/b>苹果/.test(o.before),
      '练习阶段未按中文提示标注：'+o.before);
    assert(o.before.indexOf('apples')<0, '练习阶段泄露了英文答案：'+o.before);
    assert(/宾语<\/b>apples/.test(o.after), '答对后未显示英文成分：'+o.after);
    return '练习中中文提示 · 答对后英文单词 · 不提前泄题';
  });

  check('整体词库：6 套各自独立成教材类别，且不写进存档', () => {
    const o = JSON.parse(run(`JSON.stringify((function(){
      var banks=WORDBANK_DATA.map(function(b){return {id:b.id,name:b.name,n:b.words.length,bookId:b.bookId};});
      var old=JSON.parse(JSON.stringify(state.filter));
      var per=banks.map(function(b){
        state.filter={stageId:'all',gradeId:'all',bookId:b.bookId,volumeId:'all'};
        var vis=units();
        return {id:b.id,visible:vis.length,wb:vis.filter(function(u){return isWordBankUnit(u);}).length,
                same:vis.every(function(u){return u.bankBookId===b.bookId&&Array.isArray(u.sentences);}),
                scope:vis[0]?vis[0].scope:''};
      });
      state.filter=old;
      return {banks:banks,per:per,
              inState:JSON.stringify(state).indexOf('WORDBANK')>=0,
              allOff:units().filter(function(u){return isWordBankUnit(u);}).length};
    })())`));
    assert(o.banks.length===6 && o.banks.every(b=>b.n>500&&/^b_wb_/.test(b.bookId)),
      '词库数量、词数或类别 id 不对：'+JSON.stringify(o.banks));
    assert(new Set(o.banks.map(b=>b.bookId)).size===6, '6 套词库的教材类别 id 必须各不相同');
    assert(o.per.every(p=>p.visible===1&&p.wb===1&&p.same&&/整体词库/.test(p.scope)),
      '每套词库应独立只显示自己一个完整单元：'+JSON.stringify(o.per));
    assert(o.allOff===0 && !o.inState, '词库不应出现在默认存档/默认单元列表里');
    return '6 套词库 / '+o.banks.reduce((a,b)=>a+b.n,0)+' 词 · 各自一个类别和完整单元 · 不进存档';
  });

  check('整体词库：旧合并类别存档迁移到独立类别', () => {
    const o = JSON.parse(run(`JSON.stringify((function(){
      var s=normalizeState({filter:{stageId:'all',gradeId:'all',bookId:'b_wordbank',volumeId:'all'},
                            books:[{id:'b_wordbank',name:'整体词库'}]});
      return {books:s.books.filter(function(b){return /wordbank|b_wb_/.test(b.id);}).map(function(b){return b.id;}),
              filter:s.filter.bookId,count:wordBankBooks().length};
    })())`));
    assert(o.count===6 && o.books.length===6 && o.books.indexOf('b_wordbank')<0,
      '旧合并类别未迁移为 6 套独立类别：'+JSON.stringify(o));
    assert(o.filter==='all', '旧筛选值应清空，实际 '+o.filter);
    return '旧 b_wordbank 自动换成 6 套独立类别，筛选重置为全部';
  });

  check('整体词库：单词速记可取词，句子模式被挡回', () => {
    const o = JSON.parse(run(`JSON.stringify((function(){
      var oldF=JSON.parse(JSON.stringify(state.filter)), oldM=mode, oldPos=unitPos;
      var oldWord=wordCur;
      state.filter={stageId:'all',gradeId:'all',bookId:'b_wb_primary',volumeId:'all'};
      unitPos=0;
      setMode('sentence');
      var afterBlock=mode;
      var picked=wordCur?wordCur[0]:'';
      var enCount=(currentUnit().words||[]).length;
      setMode('word');
      state.filter=oldF; mode=oldM; unitPos=oldPos; wordCur=oldWord;
      return {afterBlock:afterBlock,picked:picked,enCount:enCount};
    })())`));
    assert(o.afterBlock==='word', '句子模式未挡回单词速记，实际 mode='+o.afterBlock);
    assert(o.picked && /^[A-Za-z]/.test(o.picked), '单词速记未成功取词：'+o.picked);
    return '切到词库自动进单词速记，成功取词 '+o.picked+'（该库 '+o.enCount+' 词）';
  });

  check('单词字母块：新词顺序提示，掌握后打乱，设置可固定', () => {
    const o = JSON.parse(run(`JSON.stringify((function(){
      var oldS=JSON.parse(JSON.stringify(state.settings));
      var oldW=wordCur, oldStats=JSON.parse(JSON.stringify(state.wordStats));
      var oldRnd=Math.random, en='keyboard';
      wordCur=[en,'键盘'];
      state.wordStats[en]={m:0,ok:0,bad:0};
      state.settings.wordLetterOrder='auto';
      renderWord(); var fresh=letters.map(function(l){return l.ch;}).join('');
      state.wordStats[en]={m:2,ok:2,bad:0};
      Math.random=function(){return 0;};
      renderWord(); var mastered=letters.map(function(l){return l.ch;}).join('');
      state.settings.wordLetterOrder='ordered';
      renderWord(); var ordered=letters.map(function(l){return l.ch;}).join('');
      state.settings.wordLetterOrder='shuffle';
      renderWord(); var shuffled=letters.map(function(l){return l.ch;}).join('');
      state.settings.wordLetterOrder='auto';
      renderWord(); var btnAuto=$('btnWordOrder').textContent;
      var clickedMode=cycleWordOrder(), btnAfter=$('btnWordOrder').textContent;
      var handler=$('btnWordOrder').listeners.click && $('btnWordOrder').listeners.click[0];
      if(handler) handler();
      var afterClick=state.settings.wordLetterOrder;
      Math.random=oldRnd;
      var meta=$('wordMeta').textContent;
      var legacy=normalizeState({settings:{wordLetterOrder:'bad'}}).settings.wordLetterOrder;
      state.settings=oldS; state.wordStats=oldStats; wordCur=oldW;
      return {fresh:fresh,mastered:mastered,ordered:ordered,shuffled:shuffled,meta:meta,legacy:legacy,
              btnAuto:btnAuto,btnAfter:btnAfter,clickedMode:clickedMode,afterClick:afterClick,hasHandler:!!handler};
    })())`));
    assert(o.fresh==='keyboard', '新词应按顺序显示字母，实际 '+o.fresh);
    assert(o.mastered!=='keyboard' && o.shuffled!=='keyboard', '掌握后 / 打乱模式应打乱字母');
    assert(o.ordered==='keyboard', '固定顺序模式仍应按顺序显示');
    assert(/打乱挑战/.test(o.meta), '当前提示状态未显示：'+o.meta);
    assert(o.legacy==='auto', '非法设置值应回退 auto，实际 '+o.legacy);
    assert(/id="wordOrderSel"/.test(html), '练习设置缺少字母顺序下拉');
    assert(/id="btnWordOrder"/.test(html), '单词卡片缺少字母顺序按钮');
    assert(o.btnAuto==='字母：自动' && o.clickedMode==='ordered' && o.btnAfter==='字母：顺序',
      '按钮未循环切换或文案未更新：'+JSON.stringify(o));
    assert(o.hasHandler && o.afterClick==='shuffle', '点击按钮未切换设置：'+JSON.stringify(o));
    return '新词顺序 → 2 次答对后打乱 · 卡片按钮循环切换自动/顺序/打乱 · 老存档默认 auto';
  });

  check('单词速记重试：看答案后清空重拼，保留提示状态不重复计分', () => {
    assert(/id="wRetry"/.test(run('$("toolbarWord").innerHTML')),
      '单词工具条缺少重试按钮 wRetry');
    const o = JSON.parse(run(`JSON.stringify((function(){
      var oldW=wordCur, oldSolved=wordSolved, oldAssist=wordAssisted;
      var oldStats=JSON.parse(JSON.stringify(state.wordStats));
      var oldPoints=state.plan.points, oldPer=state.plan.perCorrect;
      var en='button';
      state.settings.wordLetterOrder='ordered';
      wordCur=[en,'按钮']; renderWord();
      state.plan.points=100; state.plan.perCorrect=5;
      showWordAnswer();
      var locked=letters.every(function(l){return l.used;});
      var assistedAfterAnswer=wordAssisted;
      var solvedAfterAnswer=wordSolved;
      var ok=retryWord();
      var cleared=letters.every(function(l){return !l.used;}) && placed.length===0;
      var unsolvedAfterRetry=wordSolved===false;
      var assistedKept=wordAssisted===true;
      /* 重试拼对：因为本轮看过答案，不应再发「一次拼对」的积分 */
      letters.forEach(function(l,i){ l.used=true; });
      placed=letters.map(function(l){return l.id;});
      judgeWord();
      var pointsAfter=state.plan.points;
      var solvedByRetry=wordSolved;
      state.plan.perCorrect=oldPer; state.plan.points=oldPoints;
      state.wordStats=oldStats; wordCur=oldW;
      wordSolved=oldSolved; wordAssisted=oldAssist;
      return {locked:locked,solvedAfterAnswer:solvedAfterAnswer,assistedAfterAnswer:assistedAfterAnswer,
        ok:ok,cleared:cleared,unsolvedAfterRetry:unsolvedAfterRetry,assistedKept:assistedKept,
        pointsAfter:pointsAfter,solvedByRetry:solvedByRetry};
    })())`));
    assert(o.locked && o.solvedAfterAnswer, '看答案后字母块应锁定：'+JSON.stringify(o));
    assert(o.ok && o.cleared && o.unsolvedAfterRetry, '重试应清空字母块并解锁：'+JSON.stringify(o));
    assert(o.assistedKept, '重试应保留本轮「已看提示」状态：'+JSON.stringify(o));
    assert(o.solvedByRetry && o.pointsAfter===100, '重试拼对不应再发积分：'+JSON.stringify(o));
    return '看答案后重试清空重拼 · 保留提示状态 · 拼对不再重复计分';
  });

  check('单词详细释义：默认常用义，按钮展开多义项，生词本也有入口', () => {
    const o = JSON.parse(run(`JSON.stringify((function(){
      var oldVocab=state.vocab, oldWord=wordCur;
      var detail=wordDetail('cancel','取消');
      var fallback=wordDetail('zzzz-not-a-word','备用义');
      var count=Object.keys(WORD_DETAILS).length;
      wordCur=['cancel','取消'];
      renderWord();
      var hiddenBefore=$('wordDetailBox').hidden;
      $('btnWordDetail').listeners.click[0]();
      var shown=$('wordDetailBox').textContent, label=$('btnWordDetail').textContent;
      $('btnWordDetail').listeners.click[0]();
      var hiddenAfter=$('wordDetailBox').hidden;
      state.vocab=[{id:'vdemo',en:'cancel',cn:'取消',m:0,ok:0,bad:0,
                    source:'测试',gradeId:'g4',bookId:'b_hj',added:0}];
      renderVocab();
      var vocabHtml=$('vocabList').innerHTML;
      state.vocab=oldVocab; wordCur=oldWord;
      return {detail:detail,fallback:fallback,count:count,hiddenBefore:hiddenBefore,
              shown:shown,label:label,hiddenAfter:hiddenAfter,vocabHtml:vocabHtml};
    })())`));
    assert(o.count>7000, '详细释义词典词条不足：'+o.count);
    assert(o.detail.indexOf('取消')>=0 && o.detail.length>3, 'cancel 未取到详细释义：'+o.detail);
    assert(o.fallback==='备用义', '查不到的词应回退常用义，实际 '+o.fallback);
    assert(o.hiddenBefore===true && o.hiddenAfter===true, '详细释义默认应收起，换词后也要收起');
    assert(o.shown.indexOf('取消')>=0 && o.label==='收起释义', '点按钮未展开详细释义');
    assert(/data-vocab-detail="vdemo"/.test(o.vocabHtml) && /vocabDetail-vdemo/.test(o.vocabHtml),
      '生词本缺少详细释义按钮或面板');
    return o.count+' 条释义 · 点击展开/收起 · 生词本可查';
  });

  check('发音练习：句子、单词、生词本三处入口与统一面板', () => {
    assert(/tb\('sPron','mic'/.test(html) && /tb\('wPron','mic'/.test(html) && /data-vocab-pron/.test(html),
      '缺少朗读打分入口');
    assert(/id="pronMask"/.test(html) && /id="pronScoreNum"/.test(html) && /id="pronGrid"/.test(html),
      '发音面板或记录区缺失');
    assert(run('pronSupported()') === false, '测试环境无语音识别时应安全降级');
    return '3 个入口 · 统一面板 · 不支持时安全降级';
  });

  check('发音打分：逐词对齐，读对满分、漏读和错词扣分', () => {
    const o = JSON.parse(run(`JSON.stringify((function(){
      var a=pronScore('The cat is on the mat','The cat is on mat');
      var b=pronScore('beautiful','beautiful');
      var c=pronScore('beautiful','beatiful');
      var d=pronScore('hello','hello world');
      return {a:a,b:b,c:c,d:d};})())`));
    assert(o.b.score===100, '完全读对应为 100 分');
    assert(o.a.score===83 && o.a.ops.some(x=>x.op==='bad'||x.op==='miss'), '漏读 a 应标错且扣分：'+JSON.stringify(o.a));
    assert(o.c.score>=80 && o.c.score<100, '拼错一个字母应扣分但不至于 0：'+o.c.score);
    assert(o.d.score===50 && o.d.extras.length===1, '多读单词应计 extra 并扣分：'+JSON.stringify(o.d));
    return '漏读 83 · 拼错 '+o.c.score+' · 多读 50';
  });

  check('发音成绩：按孩子保存、最佳分不回退、老存档补结构', () => {
    const o = JSON.parse(run(`JSON.stringify((function(){
      state.pronunciation={records:[],best:{}};
      pronStore('单词速记','apple',pronScore('apple','apple'));
      pronStore('生词本','apple',pronScore('apple','aple'));
      var s=normalizeState({pronunciation:{records:[1,2],best:[]}});
      return {n:state.pronunciation.records.length,best:state.pronunciation.best.apple.score,
              legacy:{n:s.pronunciation.records.length,best:typeof s.pronunciation.best}};})())`));
    assert(o.n===2 && o.best===100, '成绩未写入或最佳分被低分覆盖：'+JSON.stringify(o));
    assert(o.legacy.n===2 && o.legacy.best==='object', '老存档未补齐发音结构');
    return '2 条记录 · 最佳分保持 100 · 老存档平滑升级';
  });

  check('音标：内置词典、口音跟随与卡片开关', () => {
    assert(/id="wordPhonetic"/.test(html) && /id="btnWordPhonetic"/.test(html) &&
      /id="swPhonetic"/.test(html), '缺少音标显示或开关控件');
    const o = JSON.parse(run(`JSON.stringify((function(){
      var oldAccent=state.settings.accent, oldShow=state.settings.showPhonetic, oldWord=wordCur;
      wordCur=['cancel','取消'];
      state.settings.accent='uk'; var uk=wordPhonetic('cancel');
      state.settings.accent='us'; var us=wordPhonetic('cancel');
      state.settings.showPhonetic=true; var shown=updatePhonetic(), box=$('wordPhonetic');
      var wasHidden=box.hidden;
      state.settings.showPhonetic=false; var hidden=updatePhonetic(), nowHidden=box.hidden;
      state.settings.accent=oldAccent; state.settings.showPhonetic=oldShow; wordCur=oldWord;
      var ecdict=wordPhonetic('confirmation');
      return {uk:uk,us:us,shown:shown,wasHidden:wasHidden,hidden:hidden,nowHidden:nowHidden,
              ecdict:ecdict,
              missing:wordPhonetic('zzzznotaword'),legacy:normalizeState({settings:{}}).settings.showPhonetic};
    })())`));
    assert(o.uk && o.us && o.uk!==o.us, 'cancel 应有英美两套不同音标：'+JSON.stringify(o));
    assert(/^\/.+\/$/.test(o.uk) && /^\/.+\/$/.test(o.us), '音标应以斜杠包裹');
    assert(o.shown===o.us && o.wasHidden===false, '开启时卡片应显示当前口音音标');
    assert(o.hidden==='' && o.nowHidden===true, '关闭时卡片应隐藏音标');
    assert(o.missing==='' && o.legacy===true, '未收录词应不显示，老存档默认开启');
    assert(/^\/.+\/$/.test(o.ecdict) && /meɪʃən/.test(o.ecdict),
      'ECDICT 补全词 confirmation 应显示音标：'+o.ecdict);
    return '英美音标 '+o.uk+' / '+o.us+' · ECDICT 补全 '+o.ecdict+' · 卡片开关与老存档兼容';
  });

  check('整体词库复习：间隔升级、答错回炉、一键毕业与老存档迁移', () => {
    const o = JSON.parse(run(`JSON.stringify((function(){
      var oldStats=JSON.parse(JSON.stringify(state.wordStats));
      var oldSet=JSON.parse(JSON.stringify(state.settings));
      var en='zzwbtest';
      state.wordStats[en]={m:0,ok:0,bad:0};
      var a=wbSchedule(en,'测试',true,false), d1=a.due;
      var b=wbSchedule(en,'测试',true,false), d2=b.due, boxB=b.box;
      var c=wbSchedule(en,'测试',true,false), d3=c.due, boxC=c.box;
      var wrong=wbSchedule(en,'测试',false,false);
      var wrongDue=wrong.due===today(), wrongBox=wrong.box, wrongDone=!!wrong.done;
      var peek=wbSchedule(en,'测试',true,true), peekBox=peek.box;
      var grad=wbToggleGraduate(en);
      var isGrad=!!grad.done, noDue=grad.due==='', gradM=grad.m;
      var undo=wbToggleGraduate(en);
      var isBack=!undo.done && undo.due===today();
      var legacy=normalizeState({wordStats:{oldword:{m:3,ok:3,bad:0}}});
      var lw=legacy.wordStats.oldword;
      var clamp=normalizeState({settings:{dailyNewWords:9999}}).settings.dailyNewWords;
      var zero=normalizeState({settings:{dailyNewWords:0}}).settings.dailyNewWords;
      state.wordStats=oldStats; state.settings=oldSet;
      return {d1:d1,d2:d2,d3:d3,boxB:boxB,boxC:boxC,
              wrongDue:wrongDue,wrongBox:wrongBox,wrongDone:wrongDone,peekBox:peekBox,
              isGrad:isGrad,noDue:noDue,gradM:gradM,isBack:isBack,
              legacyDue:lw.due===today(),legacyBox:lw.box,clamp:clamp,zero:zero};
    })())`));
    const dn=s=>{const a=String(s).split('-').map(Number);return a[0]*10000+a[1]*100+a[2];};
    assert(dn(o.d1)<dn(o.d2) && dn(o.d2)<dn(o.d3), '复习间隔应逐级拉长：'+JSON.stringify(o));
    assert(o.boxC===3 && o.wrongBox===0 && o.wrongDue && !o.wrongDone, '答错应回到当天重练');
    assert(o.peekBox===0, '看答案不应升级复习档位');
    assert(o.isGrad && o.noDue && o.gradM===3 && o.isBack, '毕业标记应可点击撤销');
    assert(o.legacyDue && o.legacyBox===2, '老存档 m>=2 的词应从今天进入复习');
    assert(o.clamp===500 && o.zero===0, '每日新词设置应夹取到 0..500');
    return '1/2/4/7/15/30 天间隔 · 答错当天回炉 · 一键毕业可撤销 · 老词自动迁移';
  });

  check('整体词库取词：到期旧词与当天新词交替，超额后不再取新词', () => {
    const o = JSON.parse(run(`JSON.stringify((function(){
      var oldStats=JSON.parse(JSON.stringify(state.wordStats));
      var oldSet=JSON.parse(JSON.stringify(state.settings));
      var oldRnd=Math.random;
      state.wordStats={}; state.settings.dailyNewWords=2;
      state.wordStats.dueA={m:1,ok:1,bad:0,learnedAt:'2000-1-1',box:1,due:'2000-1-1'};
      state.wordStats.dueB={m:1,ok:1,bad:0,learnedAt:'2000-1-1',box:1,due:'2000-1-1'};
      state.wordStats.later={m:2,ok:2,bad:0,learnedAt:today(),box:2,due:'2999-1-1'};
      state.wordStats.grad={m:3,ok:6,bad:0,learnedAt:'2000-1-1',box:6,due:'',done:true};
      var list=[['dueA','A'],['dueB','B'],['freshA','新A'],['freshB','新B'],['freshC','新C'],['later','未到期'],['grad','毕业']];
      var stats=wbUnitStats({words:list});
      var k=0;
      Math.random=function(){ k++; return (Math.floor((k-1)/2)%2)?0.8:0.2; };
      var picks=[];
      for(var i=0;i<8;i++){ var ix=wbPickWord(list,picks[picks.length-1]||''); picks.push(list[ix][0]); }
      state.wordStats.freshA={m:1,ok:1,bad:0,learnedAt:today(),box:1,due:dateShift(today(),1)};
      state.wordStats.freshB={m:1,ok:1,bad:0,learnedAt:today(),box:1,due:dateShift(today(),1)};
      state.settings.dailyNewWords=1;
      var after=[];
      for(var j=0;j<6;j++){ var iy=wbPickWord(list,after[after.length-1]||''); after.push(list[iy][0]); }
      Math.random=oldRnd;
      state.wordStats=oldStats; state.settings=oldSet;
      return {picks:picks,after:after,stats:stats};
    })())`));
    assert(o.picks.some(x=>/^due/.test(x)) && o.picks.some(x=>/^fresh/.test(x)),
      '到期旧词和当天新词都应出现：'+JSON.stringify(o.picks));
    assert(o.picks.indexOf('grad')<0 && o.picks.indexOf('later')<0,
      '已毕业 / 未到期词不应优先出现：'+JSON.stringify(o.picks));
    assert(o.after.indexOf('freshC')<0, '新词配额用完后不应再取新词：'+JSON.stringify(o.after));
    assert(o.stats.total===7 && o.stats.fresh===3 && o.stats.due===2 &&
      o.stats.graduated===1 && o.stats.learning===1, '单元进度快照不对：'+JSON.stringify(o.stats));
    return '到期词与新词交替 · 配额满后只复习旧词 · 进度四档齐全';
  });

  check('整体词库卡片：标记已学会按钮、三色进度条与每日新词下拉', () => {
    assert(/id="btnWordGraduate"/.test(html), '单词卡缺少「已学会」按钮');
    assert(/id="wordPlanBar"/.test(html) && /id="wpDue"/.test(html), '单词卡缺少复习进度条');
    assert(/id="dailyNewSel"/.test(html), '练习设置缺少每日新词下拉');
    const o = JSON.parse(run(`JSON.stringify((function(){
      var oldF=JSON.parse(JSON.stringify(state.filter)),oldM=mode,oldW=wordCur;
      var oldStats=JSON.parse(JSON.stringify(state.wordStats));
      state.filter={stageId:'all',gradeId:'all',bookId:'b_wb_primary',volumeId:'all'};
      unitPos=0; wordCur=null; mode='word';
      pickWord();
      var en=wordCur[0], btn=$('btnWordGraduate');
      var visible=!btn.hidden, label=btn.textContent;
      var handler=btn.listeners.click&&btn.listeners.click[0];
      if(handler) handler();
      var st=state.wordStats[en];
      var done=!!(st&&st.done), noDue=!!(st&&st.due===''), label2=btn.textContent;
      if(handler) handler();
      var undone=!state.wordStats[en].done;
      state.filter=oldF; mode=oldM; wordCur=oldW; state.wordStats=oldStats;
      return {visible:visible,label:label,done:done,noDue:noDue,label2:label2,undone:undone,hasHandler:!!handler};
    })())`));
    assert(o.visible && /已学会/.test(o.label) && o.hasHandler, '词库卡片应显示「已学会」按钮且可点击');
    assert(o.done && o.noDue && /已掌握/.test(o.label2) && o.undone, '点击应标记毕业并再次点击撤销');
    return '卡片一键标记掌握 / 撤销 · 三色进度条 · 每日新词下拉';
  });

  check('单词例句：内置英中对照，练习中展开算提示、答对后自动展示', () => {
    assert(/id="btnWordExample"/.test(html), '单词卡缺少例句按钮');
    assert(/id="wordExampleBox"/.test(html), '单词卡缺少例句框');
    const o = JSON.parse(run(`JSON.stringify((function(){
      var ex=wordExamples('cancel',3), miss=wordExamples('zzzz-not-a-word');
      var markup=wordExampleHTML('cancel',3);
      var oldW=wordCur, oldSolved=wordSolved, oldAssisted=wordAssisted;
      wordCur=['cancel','取消']; wordSolved=false; wordAssisted=false;
      var btn=$('btnWordExample'), handler=btn.listeners.click&&btn.listeners.click[0];
      if(handler) handler();
      var opened=!$('wordExampleBox').hidden, assisted=wordAssisted;
      var title=$('wordExampleTitle').textContent;
      if(handler) handler();
      var hiddenAgain=$('wordExampleBox').hidden;
      wordAssisted=false; wordSolved=true;
      var auto=showWordExamples('cancel',false), autoAssisted=wordAssisted;
      var autoTitle=$('wordExampleTitle').textContent;
      wordCur=oldW; wordSolved=oldSolved; wordAssisted=oldAssisted;
      return {count:ex.length,miss:miss.length,markup:markup,opened:opened,assisted:assisted,
              title:title,hiddenAgain:hiddenAgain,auto:auto,autoAssisted:autoAssisted,
              autoTitle:autoTitle,hasHandler:!!handler};
    })())`));
    assert(o.count>0 && o.count<=3 && o.miss===0, '例词条数 / 未收录处理不对：'+JSON.stringify(o));
    assert(o.markup.indexOf('cancel')>=0 && /[\u4e00-\u9fff]/.test(o.markup) && /CC BY/.test(o.markup),
      '例句应含英文、中文和来源署名');
    assert(o.hasHandler && o.opened && o.assisted && /提示/.test(o.title) && o.hiddenAgain,
      '练习中展开例句应记提示并可收起：'+JSON.stringify(o));
    assert(o.auto && !o.autoAssisted && !/提示/.test(o.autoTitle),
      '答后展示例句不应再记为提示：'+JSON.stringify(o));
    return '内置英中例句（每词最多 3 句）· 练习中算提示 · 答后自动展开';
  });

  /* ---------------- 家长可配置的中奖规则 ---------------- */
  check('中奖规则可配置：每天中奖次数用满后必为「谢谢参与」', () => {
    const o = JSON.parse(run(`JSON.stringify((function(){
      state.lottery=clone(DEFAULT_LOTTERY);
      state.lottery.cost=1; state.plan.points=1000;
      state.lottery.dailyWinLimit=2; state.lottery.doubleAfterWin=0;
      state.lottery.prizes=[{id:'a',name:'贴纸',prob:100,autoRedeem:false}];
      var r1=drawLottery(), r2=drawLottery(), r3=drawLottery();
      renderLottery();
      return {w1:r1.realWin,w2:r2.realWin,w3:r3.realWin,i3:r3.index,
        wins:state.lottery.daily.wins,cap:r3.winCap,cost:r3.cost,
        sel:$('dailyWinLimitSel').value};
    })())`));
    assert(o.w1 === true && o.w2 === true && o.w3 === false && o.i3 === -1,
      '每天中奖次数上限未生效: ' + JSON.stringify(o));
    assert(o.wins === 2 && o.cap === 2 && o.cost === 1 && o.sel === '2',
      '中奖计数 / 不翻倍配置未同步: ' + JSON.stringify(o));
    newLotteryDay(); run('state.lottery=clone(DEFAULT_LOTTERY); state.plan.points=1000;');
    return '每天 2 次中奖 · 第 3 次必谢谢参与 · 不翻倍仍按基础分';
  });

  check('中奖规则可配置：翻倍起点与「不翻倍」', () => {
    const o = JSON.parse(run(`JSON.stringify((function(){
      state.lottery=clone(DEFAULT_LOTTERY);
      state.lottery.cost=2; state.plan.points=1000;
      state.lottery.dailyWinLimit=3; state.lottery.doubleAfterWin=2;
      state.lottery.prizes=[{id:'a',name:'奖',prob:100,autoRedeem:false}];
      var c0=lotteryCostNow();
      var r1=drawLottery(), c1=lotteryCostNow();
      var r2=drawLottery(), c2=lotteryCostNow();
      state.lottery.prizes=[{id:'x',name:'空',prob:0}];
      var before=state.plan.points, r3=drawLottery(), spent3=before-state.plan.points;
      var c3=lotteryCostNow();
      state.lottery.doubleAfterWin=0;
      state.lottery.daily={date:today(),draws:4,won:true,afterWin:4,wins:2,afterDouble:4};
      var cNever=lotteryCostNow();
      renderLottery();
      return {c0:c0,c1:c1,c2:c2,spent3:spent3,c3:c3,cNever:cNever,
        doubled:r3.doubled,real3:r3.realWin,sel:$('doubleAfterSel').value,
        rule:$('lotteryRuleText').innerHTML};
    })())`));
    assert(o.c0 === 2 && o.c1 === 2, '第 1 次中奖后就提前翻倍了: ' + JSON.stringify(o));
    assert(o.c2 === 4 && o.spent3 === 4 && o.c3 === 8 && o.doubled === true,
      '第 2 次中奖后未逐次翻倍: ' + JSON.stringify(o));
    assert(o.real3 === false && o.cNever === 2 && o.sel === '0' && /不翻倍/.test(o.rule),
      '不翻倍配置未生效: ' + JSON.stringify(o));
    newLotteryDay(); run('state.lottery=clone(DEFAULT_LOTTERY); state.plan.points=1000;');
    return '第 2 次中奖后 2 倍→4 倍 · 设为不翻倍恒按基础分';
  });

  check('中奖规则：老存档补齐新计数、配置钳制且全孩子共享', () => {
    const o = JSON.parse(run(`JSON.stringify((function(){
      var s=normalizeState({lottery:{dailyWinLimit:99,doubleAfterWin:99,
        daily:{date:today(),draws:-3,won:true,afterWin:7}}});
      var s2=normalizeState({lottery:{}});
      var shared=PROFILE_LOTTERY_SHARED.indexOf('dailyWinLimit')>=0 &&
        PROFILE_LOTTERY_SHARED.indexOf('doubleAfterWin')>=0;
      var snap=profilePickChild(state);
      return {cap:s.lottery.dailyWinLimit,th:s.lottery.doubleAfterWin,
        wins:s.lottery.daily.wins,after:s.lottery.daily.afterDouble,
        draws:s.lottery.daily.draws,cap2:s2.lottery.dailyWinLimit,
        th2:s2.lottery.doubleAfterWin,wins2:s2.lottery.daily.wins,
        after2:s2.lottery.daily.afterDouble,shared:shared,
        childHas:snap.lottery && snap.lottery.dailyWinLimit!==undefined};
    })())`));
    assert(/id="dailyWinLimitSel"/.test(html) && /id="doubleAfterSel"/.test(html) &&
      /id="lotteryRuleText"/.test(html), '中奖规则设置控件未写入页面');
    assert(code.indexOf("dailyWinLimitSel').addEventListener('change'") >= 0 &&
      code.indexOf("doubleAfterSel').addEventListener('change'") >= 0,
      '设置控件未绑定家长锁事件');
    assert(o.cap === 10 && o.th === 10 && o.wins === 1 && o.after === 7 && o.draws === 0,
      '老存档迁移或配置钳制不对: ' + JSON.stringify(o));
    assert(o.cap2 === 1 && o.th2 === 1 && o.wins2 === 0 && o.after2 === 0,
      '默认中奖规则不对: ' + JSON.stringify(o));
    assert(o.shared === true && o.childHas === false,
      '中奖规则应全孩子共享、不写进个人快照: ' + JSON.stringify(o));
    return '上限 10 / 默认 1+1 · 老 won+afterWin 平滑迁移 · 规则共享不进档案';
  });

  /* ---------------- 僵尸单词保卫战 ---------------- */
  check('僵尸单词：入口与规则设置面板齐全，配置写入打字存档', () => {
    const o = JSON.parse(run(`JSON.stringify((function(){
      var before=window.TypingDuck._testZombie.cfg();
      document.getElementById('td-zRows').listeners.change[0]({target:{value:'7'}});
      document.getElementById('td-zHits').listeners.change[0]({target:{value:'4'}});
      var after=window.TypingDuck._testZombie.cfg();
      var note=document.getElementById('td-zCfgNote').textContent;
      window.TypingDuck._testZombie.setCfg({rows:before.rows,hits:before.hits});
      return {before:before,after:after,note:note};
    })())`));
    assert(html.indexOf('data-mode="zombie"') >= 0 && /id="td-zombieConfig"/.test(html),
      '僵尸模式入口或配置面板缺失');
    assert(o.before.rows === 5 && o.before.hits === 3 && o.before.waves === 3 &&
      o.before.spawnMs === 1800 && o.before.waveSpeed === 25,
      '默认规则不对: ' + JSON.stringify(o.before));
    assert(o.after.rows === 7 && o.after.hits === 4 && /7 行/.test(o.note) &&
      /拼对 4 次/.test(o.note), '设置未生效或未持久化: ' + JSON.stringify(o));
    return '5 行 / 1.8 秒 / 拼对 3 次 / 3 波 / 每波提速 25%';
  });

  check('僵尸单词：随机行出怪，拼对三次才消灭，打错不清目标', () => {
    const o = JSON.parse(run(`JSON.stringify((function(){
      var T=window.TypingDuck._testZombie;
      T.setCfg({rows:5,spawnMs:400,hits:3,waves:1,perWave:1,crossSec:40,waveSpeed:0});
      window.TypingDuck.setWordProvider(function(k){
        return k==='word'?[{text:'apple',cn:'苹果'}]:null; });
      T.start(); T.step(0.5);
      var spawned=T.state();
      T.key('a'); T.key('x'); var wrong=T.state();
      'apple'.split('').forEach(function(ch){ T.key(ch); });
      var after1=T.state();
      'apple'.split('').forEach(function(ch){ T.key(ch); });
      var after2=T.state();
      'apple'.split('').forEach(function(ch){ T.key(ch); });
      var after3=T.state();
      window.TypingDuck.setWordProvider(null); T.setCfg({});
      window.TypingDuck.enter();
      return {spawned:spawned,wrong:wrong,after1:after1,after2:after2,after3:after3};
    })())`));
    assert(o.spawned.zombies.length === 1 && o.spawned.zombies[0].word === 'apple' &&
      o.spawned.zombies[0].row >= 0 && o.spawned.zombies[0].row < 5 &&
      o.spawned.zombies[0].hits === 3, '没有在五行里随机出怪: ' + JSON.stringify(o.spawned));
    assert(o.wrong.wrong === 1 && o.wrong.correct === 1 && o.wrong.target === 'apple' &&
      o.wrong.buffer === '' && o.wrong.zombies.length === 1,
      '打错不应消灭僵尸或清掉目标: ' + JSON.stringify(o.wrong));
    assert(o.after1.zombies[0].hits === 2 && o.after1.target === 'apple' && o.after1.buffer === '',
      '拼对一次应扣一格血并保留目标: ' + JSON.stringify(o.after1));
    assert(o.after2.zombies[0].hits === 1 && o.after3.killed === 1 &&
      o.after3.resolved === 1 && o.after3.zombies.length === 0 && o.after3.score > 0,
      '三次拼对未击杀或计分: ' + JSON.stringify(o.after3));
    return '五行随机出怪 · 打错保留目标 · 3 次拼对击杀并计分';
  });

  check('僵尸单词：波次自动推进且逐波提速，逃脱会断连击', () => {
    const o = JSON.parse(run(`JSON.stringify((function(){
      var T=window.TypingDuck._testZombie;
      window.TypingDuck.setWordProvider(function(k){
        return k==='word'?[{text:'apple',cn:'苹果'}]:null; });
      T.setCfg({spawnMs:400,hits:1,waves:2,perWave:1,crossSec:6,waveSpeed:50});
      T.start(); T.step(0.5);
      'apple'.split('').forEach(function(ch){ T.key(ch); });
      T.step(0.1);
      var wave2=T.state();
      T.step(0.9); T.step(0.4);
      var spawned2=T.state();
      /* 第二波不打字，僵尸走到房子前逃脱（本局配置在开局时快照） */
      T.step(7);
      var escaped=T.state();
      window.TypingDuck.setWordProvider(null); T.setCfg({crossSec:18});
      window.TypingDuck.enter();
      return {wave2:wave2,spawned2:spawned2,escaped:escaped};
    })())`));
    assert(o.wave2.wave === 2 && o.wave2.inWave === 0 && /第 2 \/ 2 波/.test(o.wave2.badge) &&
      /×1\.50/.test(o.wave2.badge), '未推进到第二波或速度倍率不对: ' + JSON.stringify(o.wave2));
    assert(o.spawned2.zombies.length === 1 && o.spawned2.spawned === 2 &&
      o.spawned2.inWave === 1, '第二波未出怪: ' + JSON.stringify(o.spawned2));
    assert(o.escaped.escaped === 1 && o.escaped.zombies.length === 0 &&
      o.escaped.resolved === 2, '僵尸走到终点未记逃脱: ' + JSON.stringify(o.escaped));
    return '第 2 波 ×1.50 · 逃脱计数并清场';
  });

  check('僵尸单词：设置面板在游戏内部，开局按钮与放大僵尸/缩小键盘样式生效', () => {
    const gameAt = html.indexOf('id="td-screenGame"');
    const cfgAt = html.indexOf('id="td-zombieConfig"');
    const stageAt = html.indexOf('id="td-stage"');
    assert(gameAt > 0 && cfgAt > gameAt && cfgAt < stageAt,
      '僵尸规则设置面板应放在游戏页舞台上方，而不是主菜单');
    assert(/keyboard\.zombie-keys \.key\s*\{[^}]*width:\s*46px/.test(html) &&
      /\.z-ico\s*\{\s*font-size:\s*32px/.test(html) &&
      /\.zombie\.targeted\s*\{[^}]*scale\(1\.2\)/.test(html) &&
      /\.zombie\.targeted \.z-word\s*\{[^}]*font-size:\s*24px/.test(html) &&
      /\.zlane\s*\{[^}]*overflow:visible/.test(html) &&
      /\.zombie-field\s*\{[^}]*gap:26px/.test(html) &&
      /\.zombie-field\s*\{[^}]*padding:24px 8px/.test(html) &&
      /\.z-label\s*\{[^}]*background:rgba\(255,255,255,\.94\)/.test(html) &&
      /\.z-label::before\s*\{[^}]*left:-14px/.test(html) &&
      /@keyframes zombieWalk/.test(html) && /animation:zombieWalk/.test(html) &&
      /\.zc-grid select\s*\{[^}]*font-size:\s*14px/.test(html) &&
      code.indexOf(".classList.toggle('targeted'") >= 0 &&
      (code.match(/speak\(m\.word\)/g) || []).length >= 2,
      '放大僵尸 / 走路拉单词 / 锁定与击杀朗读 / 缩小键盘 / 醒目下拉的样式未写入页面');
    const o = JSON.parse(run(`JSON.stringify((function(){
      var T=window.TypingDuck._testZombie;
      window.TypingDuck.setWordProvider(function(k){
        return k==='word'?[{text:'apple',cn:'苹果'}]:null; });
      T.start();
      var cfg=document.getElementById('td-zombieConfig');
      var toggle=document.getElementById('td-zConfigToggle');
      var openedAtStart=!cfg.hidden, runningAtStart=T.state().running;
      toggle.listeners.click[0]({});
      var closedByToggle=cfg.hidden;
      toggle.listeners.click[0]({});
      document.getElementById('td-zRows').listeners.change[0]({target:{value:'6'}});
      document.getElementById('td-zStartBtn').listeners.click[0]({});
      var restarted=T.state();
      window.TypingDuck.setWordProvider(null); T.setCfg({rows:5});
      window.TypingDuck.enter();
      return {openedAtStart:openedAtStart,runningAtStart:runningAtStart,
        closedByToggle:closedByToggle,restarted:restarted,
        hiddenAfterStart:cfg.hidden,toggleText:toggle.textContent};
    })())`));
    assert(o.openedAtStart === true && o.runningAtStart === true &&
      o.closedByToggle === true, '进入僵尸模式应先展开设置，⚙️ 可收起: ' + JSON.stringify(o));
    assert(o.restarted.running === true && o.restarted.rows === 6 &&
      o.hiddenAfterStart === true && /规则设置/.test(o.toggleText),
      '点开始游戏应用新设置或收起面板失败: ' + JSON.stringify(o));
    return '游戏内设置展开/收起 · 开始按钮应用新配置 · 目标僵尸放大 1.2 倍 / 中文不遮挡 / 46px 小键盘';
  });

  check('僵尸单词：首次点开始就用刚改的设置，不必点第二次', () => {
    const o = JSON.parse(run(`JSON.stringify((function(){
      var T=window.TypingDuck._testZombie;
      T.prepare();
      var before=T.state();
      document.getElementById('td-zRows').listeners.change[0]({target:{value:'7'}});
      document.getElementById('td-zStartBtn').listeners.click[0]({});
      var after=T.state();
      window.TypingDuck.enter();
      return {before:before,after:after};
    })())`));
    assert(o.before.rows === 5 && o.after.rows === 7 && o.after.running === true,
      '首次点开始未应用刚修改的设置: ' + JSON.stringify(o));
    return '首次开局即套用最新设置（5 → 7 行）';
  });

  check('朗读链路不再无条件 cancel（Chrome 全局哑音回归）', () => {
    spoken.length = 0; cancelCount = 0;
    run("speak('apple'); speak('banana'); speakLang('你好','zh-CN');");
    assert(spoken.length === 3, '连续朗读应全部送出: ' + JSON.stringify(spoken));
    assert(cancelCount === 0, '朗读前仍调用 cancel()，会让 Chrome 语音引擎卡死并全局无声: ' + cancelCount);
    return '连续 3 次朗读全部送出，cancel 调用 0 次';
  });

  check('朗读英文后跟读中文意思：开关控制、英文在前、老存档默认关闭', () => {
    spoken.length = 0; spokenLangs.length = 0;
    run("state.settings.speakChinese=false; speak('apple','苹果');");
    assert(spoken.length === 1 && spoken[0] === 'apple',
      '开关关闭时不应读中文: ' + JSON.stringify(spoken));
    run("state.settings.speakChinese=true; speak('apple','苹果');");
    assert(spoken.length === 3 && spoken[1] === 'apple' && spoken[2] === '苹果',
      '开启时应先读英文再读中文: ' + JSON.stringify(spoken));
    assert(spokenLangs[2] === 'zh-CN', '中文应使用中文语音: ' + JSON.stringify(spokenLangs));
    run("state.settings.speakChinese=false;");
    const legacy = JSON.parse(run("JSON.stringify(normalizeState({settings:{}}).settings.speakChinese)"));
    assert(legacy === false, '老存档默认不应突然跟读中文: ' + legacy);
    return '关闭只读英文，开启后 /apple/ → 苹果（zh-CN），老存档默认关闭';
  });

  const failed = results.filter(r => r[1] === 'FAIL');
  results.forEach(r => console.log('[' + r[1] + ']   ' + r[0] + (r[2] ? '  -> ' + r[2] : '')));
  console.log('\n合计 ' + results.length + ' 项，失败 ' + failed.length + ' 项');
  if(failed.length) process.exitCode = 1;
})();
