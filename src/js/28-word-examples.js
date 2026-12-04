/* ---------------- 单词例句（数据由构建脚本内嵌，见 tools/build.py） ----------------
   教材句子优先，其余来自 Tatoeba 英中对齐句库（CC BY 2.0 FR），统一转成简体。
   练习时不主动显示例句，避免泄露答案；答对后自动展开巩固，练习中点「例句」
   视为一次提示（不涨掌握度、不发积分），和「看答案」一样处理。 */
const WORD_EXAMPLES = __SPELLLAB_WORD_EXAMPLES__;
function wordExamples(en, limit){
  const key=String(en||'').trim().toLowerCase();
  if(!key || !WORD_EXAMPLES || !Object.prototype.hasOwnProperty.call(WORD_EXAMPLES,key)) return [];
  const list=WORD_EXAMPLES[key]||[];
  if(!Array.isArray(list)) return [];
  return typeof limit==='number'?list.slice(0,Math.max(1,Math.min(5,limit))):list.slice();
}
function wordExampleHTML(en, limit){
  const list=wordExamples(en,limit);
  if(!list.length) return '<div class="empty">这个词还没有收录取句</div>';
  return list.map(function(p,i){
    const pair=Array.isArray(p)?p:[String(p||''),''];
    return '<button class="ex-item" data-ex="'+i+'" title="点击朗读">'+
      '<span class="ex-en">'+esc(pair[0]||'')+'</span>'+
      '<span class="ex-cn">'+esc(pair[1]||'')+'</span></button>';
  }).join('')+'<div class="ex-credit">例句来源：教材句子 + Tatoeba（CC BY 2.0 FR）</div>';
}
