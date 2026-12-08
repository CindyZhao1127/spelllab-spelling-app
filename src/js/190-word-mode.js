/* ---------------- 单词速记模式 ----------------
   下方字母块：不熟的单词按正确顺序当提示，答对 2 次（m>=2，即界面上的「已熟练掌握」）
   之后再打乱，逐步加难度；卡片上的「字母顺序」按钮和练习设置下拉都能固定顺序 / 固定打乱。 */
const WORD_ORDER_MODES=['auto','ordered','shuffle'];
function wordOrderInfo(){
  const v=state.settings&&state.settings.wordLetterOrder;
  const mode=WORD_ORDER_MODES.indexOf(v)>=0?v:'auto';
  const label=mode==='ordered'?'字母：顺序':mode==='shuffle'?'字母：打乱':'字母：自动';
  const desc=mode==='ordered'?'始终按顺序显示字母':mode==='shuffle'?'始终打乱字母':
    '新词顺序提示，拼对 2 次后打乱';
  const next=WORD_ORDER_MODES[(WORD_ORDER_MODES.indexOf(mode)+1)%WORD_ORDER_MODES.length];
  const nextDesc=next==='ordered'?'始终顺序':next==='shuffle'?'始终打乱':'自动（熟悉后打乱）';
  return {mode:mode,label:label,desc:desc,next:next,
    title:'当前：'+desc+'。点击切换为'+nextDesc+'。'};
}
function updateWordOrderButton(){
  const wo=wordOrderInfo(), b=$('btnWordOrder');
  if(b){
    b.textContent=wo.label;
    b.title=wo.title;
    b.setAttribute('aria-label',wo.title);
    b.classList.toggle('on',wo.mode!=='auto');
  }
  return wo;
}
function cycleWordOrder(){
  const next=wordOrderInfo().next;
  setSetting('wordLetterOrder',next);
  updateWordOrderButton();
  return next;
}
function wordLetterOrder(en){
  const v=wordOrderInfo().mode;
  if(v!=='auto') return v;
  const m=Number((state.wordStats[en]||{}).m)||0;
  return m>=2?'shuffle':'ordered';
}
/* 音标提示：默认开启，卡片按钮 / 练习设置开关都能切换；
   查不到音标的词直接隐藏这一行，不留空白占位。 */
function updatePhonetic(){
  const on=!!(state.settings&&state.settings.showPhonetic);
  const btn=$('btnWordPhonetic'), box=$('wordPhonetic');
  if(btn){
    btn.textContent=on?'音标：开':'音标：关';
    btn.title=on?'点击隐藏音标提示':'点击显示音标提示';
    btn.classList.toggle('on',on);
  }
  const text=on&&wordCur?wordPhonetic(wordCur[0]):'';
  if(box){ box.textContent=text; box.hidden=!text; }
  return text;
}
/* 例句默认收起：练习中主动展开算「借助提示」，答对 / 看答案后展开只是巩固 */
function showWordExamples(en, markAssisted){
  const box=$('wordExampleBox'), list=$('wordExampleList');
  if(!box || !list || !wordExamples(en).length) return false;
  list.innerHTML=wordExampleHTML(en,3);
  box.hidden=false;
  const btn=$('btnWordExample');
  if(btn){ btn.textContent='收起例句'; btn.classList.toggle('on',true); }
  const title=$('wordExampleTitle');
  if(title) title.textContent=markAssisted?'例句（已按提示记录）· 点句子可朗读':'例句 · 点句子可朗读';
  return true;
}
function hideWordExamples(){
  const box=$('wordExampleBox');
  if(box) box.hidden=true;
  const btn=$('btnWordExample'), n=wordCur?wordExamples(wordCur[0]).length:0;
  if(btn){
    btn.textContent=n?('例句 '+Math.min(3,n)):'暂无例句';
    btn.disabled=!n;
    btn.classList.toggle('on',false);
  }
  const title=$('wordExampleTitle');
  if(title) title.textContent='例句 · 点句子可朗读';
}
function pickWord(){
  const list=currentUnit().words||[];
  if(!list.length){ $('wordCn').textContent='这个单元暂时没有单词卡'; return; }
  let idx=-1;
  if(isWordBankUnit(currentUnit())){
    /* 整体词库：到期的旧词和当天的新词交替出现，已毕业的词不再打扰 */
    idx=wbPickWord(list,lastWord);
  }else{
    const scored=list.map((w,i)=>({w,i,m:(state.wordStats[w[0]]||{}).m||0}));
    scored.sort((a,b)=>a.m-b.m || Math.random()-0.5);
    const pool=scored.filter(x=>x.w[0]!==lastWord).slice(0,Math.min(5,scored.length));
    const pick=(pool.length?pool:scored)[Math.floor(Math.random()*(pool.length?pool.length:scored.length))];
    idx=pick.i;
  }
  const pick=list[idx>=0?idx:0];
  lastWord=pick[0];
  wordCur=pick;
  questionStartedAt=Date.now(); questionMistakes=0;
  renderWord();
  startQuestionTimer(); snapshotSession();
}
function renderWord(){
  if(!wordCur){ pickWord(); return; }
  const en=wordCur[0];
  const ordered=wordLetterOrder(en)==='ordered';
  wordSolved=false; wordAssisted=false; placed=[];
  letters=en.split('').map((ch,i)=>({id:i,ch:ch,used:false}));
  if(!ordered){
    letters=shuffle(letters);
    if(letters.length>2 && letters.map(l=>l.ch).join('')===en) letters=shuffle(letters);
  }
  $('wordCn').textContent=wordCur[1]||'拼出这个单词';
  updatePhonetic();
  $('wordMeta').textContent=en.length+' 个字母 · '+(currentUnit().name||'')+
    ' · '+(ordered?'字母顺序提示':'字母打乱挑战');
  updateWordOrderButton();
  $('wordFeedback').textContent=''; $('wordFeedback').className='feedback';
  /* 换词 / 重做时收起上一个词的详细释义，避免显示成别的词 */
  if($('wordDetailBox')) $('wordDetailBox').hidden=true;
  if($('btnWordDetail')) $('btnWordDetail').textContent='详细释义';
  hideWordExamples();
  const bank=isWordBankUnit(currentUnit());
  const gradBtn=$('btnWordGraduate');
  if(gradBtn) gradBtn.hidden=!bank;
  if(bank){
    const st=wbStat(en), s=wbUnitStats(currentUnit()), limit=wbDailyNewLimit();
    const quota=limit===0?'不限':String(limit);
    $('wordProgress').textContent='本套词库 · 今日新词 '+s.newToday+'/'+quota+
      ' · 待复习 '+s.due+' · 学习中 '+s.learning+' · 已掌握 '+s.graduated+
      ' · 未开始 '+s.fresh+' / 共 '+s.total+' 词';
    if(gradBtn){
      const on=!!(st&&st.graduated);
      gradBtn.textContent=on?'✓ 已掌握（点击撤销）':'✓ 标记已学会';
      gradBtn.title=on?'撤销掌握标记，回到复习队列':'这个词已经记住啦，不再进入自动复习';
      gradBtn.classList.toggle('on',on);
    }
    const bar=$('wordPlanBar');
    if(bar){
      bar.hidden=false;
      const pct=n=>s.total?Math.max(0,Math.min(100,Math.round(n/s.total*100))):0;
      [['wpGrad',s.graduated],['wpLearn',s.learning],['wpDue',s.due]].forEach(function(pair){
        const seg=$(pair[0]); if(seg) seg.style.width=pct(pair[1])+'%';
      });
      const label=$('wpPlanText');
      if(label) label.textContent='待复习 '+s.due+' · 学习中 '+s.learning+' · 已掌握 '+s.graduated+
        ' · 未开始 '+s.fresh;
    }
  }else{
    if($('wordPlanBar')) $('wordPlanBar').hidden=true;
    const done=Object.values(state.wordStats).filter(x=>(x.m||0)>=2).length;
    $('wordProgress').textContent='已熟练掌握 '+done+' 个单词 · 本单元共 '+(currentUnit().words||[]).length+' 个';
  }
  drawWordSlots(); drawLetterBank(); renderHeader();
}
function drawWordSlots(){
  const box=$('wordSlots'); box.innerHTML='';
  const en=wordCur[0];
  for(let i=0;i<en.length;i++){
    const d=document.createElement('button');
    d.className='letter-slot'+(placed[i]!=null?' filled':'')+(wordSolved?' ok':'');
    d.textContent=placed[i]!=null?letters[placed[i]].ch:'';
    d.title=placed[i]!=null?'点击撤回这个字母':'';
    d.addEventListener('click',()=>{ if(wordSolved) return; undoAt(i); });
    box.appendChild(d);
  }
}
function drawLetterBank(){
  const bank=$('letterBank'); bank.innerHTML='';
  letters.forEach((l,i)=>{
    const b=document.createElement('button');
    b.className='letter-btn'; b.textContent=l.ch; b.disabled=l.used;
    b.addEventListener('click',()=>addLetter(i));
    bank.appendChild(b);
  });
}
function addLetter(letterId){
  if(wordSolved || letters[letterId].used) return;
  if(placed.length>=wordCur[0].length) return;
  letters[letterId].used=true; placed.push(letterId);
  SFX.key();
  drawLetterBank(); drawWordSlots();
  if(placed.length===wordCur[0].length) judgeWord();
}
function addLetterByKey(ch){
  const i=letters.findIndex(l=>!l.used && l.ch.toLowerCase()===ch.toLowerCase());
  if(i>=0) addLetter(i);
}
function undoAt(i){
  if(wordSolved || placed.length===0) return;
  const id=placed[i];
  if(id==null) return;
  letters[id].used=false;
  placed.splice(i,1);
  SFX.del();
  drawLetterBank(); drawWordSlots();
}
function judgeWord(){
  const en=wordCur[0];
  const typed=placed.map(id=>letters[id].ch).join('');
  const v=state.vocab.find(x=>normWord(x.en)===normWord(en));
  if(typed.toLowerCase()===en.toLowerCase()){
    wordSolved=true;
    SFX.correct();
    const st=state.wordStats[en]||{m:0,ok:0,bad:0};
    if(!wordAssisted){ st.ok++; st.m=Math.min(3,(st.m||0)+1); state.stats.wordRight++; }
    if(v){ v.ok=(v.ok||0)+1; if(!wordAssisted) v.m=Math.min(3,(v.m||0)+1); }
    state.wordStats[en]=st;
    if(isWordBankUnit(currentUnit())) wbSchedule(en,wordCur[1]||'',true,!!wordAssisted);
    try{ srEnroll(en,wordCur[1]||'',true,false); }catch(e){}
    stopQuestionTimer();
    if(!wordAssisted && Number(state.plan.perCorrect||0)>0)
      addPoints(Number(state.plan.perCorrect),'单词一次拼对');
    addHistory({mode:'word',unit:(currentUnit()&&currentUnit().name)||'',cn:wordCur[1]||'',en:en,
      ok:!wordAssisted,assisted:!!wordAssisted,ms:Date.now()-questionStartedAt,bad:questionMistakes});
    saveState(true);
    $('wordFeedback').textContent='拼对了！ '+en+'  '+(wordCur[1]||''); $('wordFeedback').className='feedback ok';
    document.querySelectorAll('.letter-slot').forEach(x=>x.classList.add('ok'));
    speak(en,wordCur[1]); renderHeader(); renderDrawer();
    showWordExamples(en,false);   // 答对后展开例句巩固，不算提示
    $('wNext').textContent='下一个单词';
  }else{
    SFX.wrong();
    if(v){ v.bad=(v.bad||0)+1; v.m=Math.max(0,(v.m||0)-1); }
    if(isWordBankUnit(currentUnit())) wbSchedule(en,wordCur[1]||'',false,false);
    try{ srEnroll(en,wordCur[1]||'',false,true); }catch(e){}
    if(state.settings.autoVocab){
      const before=state.vocab.length;
      addVocab(en,wordCur[1]||'','单词拼错自动收藏',questionScope(),true);
      if(state.vocab.length>before) toast('已自动加入生词本：'+en,'ok');
    }
    questionMistakes++; saveState(true);
    $('wordFeedback').textContent='顺序不对，再试一次'; $('wordFeedback').className='feedback bad';
    document.querySelectorAll('.letter-slot').forEach(x=>{x.classList.add('bad');});
    setTimeout(()=>{
      if(wordSolved) return;
      letters.forEach(l=>l.used=false); placed=[];
      drawLetterBank(); drawWordSlots();
    },520);
  }
}
/* 重试当前单词：看答案 / 拼错后也能清空字母块再记几遍。
   重试沿用本轮的 wordAssisted（看过答案或提示的不会再按「一次拼对」发积分），
   但重新计时、清掉错误高亮，让孩子真的再拼一遍而不是只看答案。 */
function retryWord(){
  if(!wordCur) return false;
  const assisted=!!wordAssisted;
  renderWord();                       // 重置字母块 / 锁定 / 反馈 / 例句 / 详细释义
  wordAssisted=assisted;              // renderWord 会清掉，这里恢复本轮提示状态
  questionStartedAt=Date.now(); questionMistakes=0;
  $('wordFeedback').textContent=assisted
    ? '再试一遍 · 这次自己拼出来（本轮已看提示，不再计分）'
    : '再拼一遍，巩固一下';
  $('wordFeedback').className='feedback';
  startQuestionTimer(); snapshotSession();
  SFX.step();
  return true;
}
function showWordAnswer(){
  if(!wordCur || wordSolved) return;
  wordAssisted=true;
  letters.forEach(l=>l.used=true);
  placed=wordCur[0].split('').map(ch=>{
    const i=letters.findIndex(l=>l.ch.toLowerCase()===ch.toLowerCase() && !l.__taken);
    if(i>=0){ letters[i].__taken=true; return i; }
    return 0;
  });
  letters.forEach(l=>delete l.__taken);
  wordSolved=true;
  /* 看答案不算学会：词库里退回当天复习队列，不能靠翻答案刷毕业 */
  if(isWordBankUnit(currentUnit())){
    wbSchedule(wordCur[0],wordCur[1]||'',false,true);
    saveState(true);
  }
  SFX.flip();
  $('wordFeedback').textContent='答案：'+wordCur[0]+'（'+wordCur[1]+'）· 记住它，下次自己拼';
  $('wordFeedback').className='feedback ok';
  drawLetterBank(); drawWordSlots();
  speak(wordCur[0],wordCur[1]);
  showWordExamples(wordCur[0],false);
  $('wNext').textContent='下一个单词';
}

