/* ---------------- 整体词库：每套词库是独立教材类别 + 一个完整练习单元 ----------------
   六套词库各自出现在顶部「教材」下拉里，选中哪套就只练哪套；
   词库没有句子，只在「单词速记」模式使用； sentences 保留空数组，
   避免 order()/renderHeader() 读到 undefined。数据不进存档，多档案各自
   用 wordStats 记录进度，天然隔离。 */
function wordBankBooks(){
  const banks=Array.isArray(WORDBANK_DATA)?WORDBANK_DATA:[];
  return banks.filter(b=>b&&b.bookId).map(b=>({id:b.bookId,name:b.name,bankId:b.id}));
}
function isWordBankBookId(id){ return typeof id==='string' && id.indexOf('b_wb_')===0; }
function wordBankUnits(){
  const banks=Array.isArray(WORDBANK_DATA)?WORDBANK_DATA:[];
  return banks.filter(b=>b&&b.bookId).map(b=>({
    id:'wb:'+b.id, name:b.name, book:'内置整体词库 · '+(b.desc||b.name),
    gradeId:'wb', bookId:b.bookId, volume:'whole',
    sentences:[], words:(b.words||[]).map(w=>[String(w[0]),String(w[1]||'')]),
    wordBank:true, bankId:b.id, bankBookId:b.bookId, bankDesc:b.desc||''
  }));
}
function isWordBankUnit(u){ return !!(u && u.wordBank); }

/* ---------------- 整体词库：间隔复习 + 每日新词 ----------------
   思路：不新建第三套存档，直接给 wordStats 的词条加四个字段
     learnedAt  首次拼对的日期（用于统计当天新学了多少）
     box        当前复习档位 1..6（对应 1/2/4/7/15/30 天）
     due        下次复习日期；空串表示未排期 / 已毕业
     done       已掌握毕业，不再进入自动复习队列
   规则：新词拼对 -> 1 天后复习；复习拼对 -> 档位 +1、间隔拉长；
   连续 6 次拼对或点「已学会」-> 毕业；拼错 / 看答案 -> 回到当天重练。
   取词时「到期复习」优先，并与当天新词交替，避免只学新或只复习旧的。
   这些字段对普通教材的 wordStats 完全惰性，只有词库单元才会读写。 */
const WB_STEPS=[1,2,4,7,15,30];
function wbDailyNewLimit(){
  const v=Number(state.settings&&state.settings.dailyNewWords);
  return Number.isFinite(v)?Math.max(0,Math.min(500,Math.round(v))):20;
}
function wbNewToday(){
  const t=today(), ws=state.wordStats||{};
  let n=0;
  Object.keys(ws).forEach(k=>{ const r=ws[k]; if(r && r.learnedAt===t) n++; });
  return n;
}
function wbStat(en){
  const k=String(en||''), r=state.wordStats&&state.wordStats[k];
  if(!r || typeof r!=='object') return null;
  return {key:k,m:Number(r.m)||0,ok:Number(r.ok)||0,bad:Number(r.bad)||0,
    box:Math.max(0,Math.min(WB_STEPS.length,Number(r.box)||0)),
    due:String(r.due||''),learnedAt:String(r.learnedAt||''),graduated:!!r.done};
}
function wbIsDue(st){
  return !!(st && !st.graduated && st.due && dayNum(st.due)<=dayNum(today()));
}
function wbIsNew(st){ return !st || !st.learnedAt; }
/* 排期：ok=true 拼对升级；ok=false 拼错/看答案，打回当天。
   assisted 时不奖励、不升级，只把词留在当天的复习队列里。 */
function wbSchedule(en,cn,ok,assisted){
  const k=String(en||'');
  const st=(state.wordStats[k] && typeof state.wordStats[k]==='object')
    ?state.wordStats[k]:{m:0,ok:0,bad:0};
  if(ok && !assisted){
    if(!st.learnedAt) st.learnedAt=today();
    const box=Math.max(1,Math.min(WB_STEPS.length,(Number(st.box)||0)+1));
    st.box=box;
    if(box>=WB_STEPS.length){ st.done=true; st.due=''; }
    else st.due=dateShift(today(),WB_STEPS[box-1]);
    st.ok=(Number(st.ok)||0)+1;
    st.m=Math.max(Number(st.m)||0,Math.min(3,box));
  }else{
    st.box=0; st.due=today(); st.done=false;
    st.bad=(Number(st.bad)||0)+1;
    if(cn && !st.cn) st.cn=String(cn).slice(0,80);
  }
  state.wordStats[k]=st;
  return st;
}
/* 卡片上的「已学会」：一键毕业；再次点击撤销，回到当天复习。 */
function wbToggleGraduate(en){
  const k=String(en||'');
  const st=(state.wordStats[k] && typeof state.wordStats[k]==='object')
    ?state.wordStats[k]:{m:0,ok:0,bad:0};
  if(st.done){
    st.done=false; st.box=WB_STEPS.length-1; st.due=today(); st.m=2;
  }else{
    if(!st.learnedAt) st.learnedAt=today();
    st.done=true; st.box=WB_STEPS.length; st.due=''; st.m=3;
  }
  state.wordStats[k]=st;
  return st;
}
/* 按到期 / 新词 / 未到期 / 已毕业分桶；新词超过当天配额时不再取。 */
function wbPickWord(list,last){
  if(!Array.isArray(list) || !list.length) return -1;
  const limit=wbDailyNewLimit(), used=wbNewToday();
  const remain=limit===0?Infinity:Math.max(0,limit-used);
  const due=[],fresh=[],later=[],done=[];
  list.forEach(function(w,i){
    if(w[0]===last) return;
    const st=wbStat(w[0]);
    if(wbIsDue(st)) due.push(i);
    else if(wbIsNew(st)){ if(remain>0) fresh.push(i); }
    else if(st && st.graduated) done.push(i);
    else later.push(i);
  });
  let pool;
  if(due.length && fresh.length) pool=Math.random()<0.5?due:fresh;
  else if(due.length) pool=due;
  else if(fresh.length) pool=fresh;
  else if(later.length) pool=later;
  else pool=done;
  if(!pool.length) pool=list.map(function(_,i){return i;}).filter(function(i){return list[i][0]!==last;});
  if(!pool.length) pool=list.map(function(_,i){return i;});
  return pool[Math.floor(Math.random()*pool.length)];
}
/* 本套词库的进度快照，用于单词卡下方的三色进度条。 */
function wbUnitStats(u){
  const words=(u&&u.words)||[];
  const out={total:words.length,fresh:0,due:0,learning:0,graduated:0,newToday:wbNewToday()};
  words.forEach(function(w){
    const st=wbStat(w[0]);
    if(!st || !st.learnedAt) out.fresh++;
    else if(st.graduated) out.graduated++;
    else if(wbIsDue(st)) out.due++;
    else out.learning++;
  });
  return out;
}
