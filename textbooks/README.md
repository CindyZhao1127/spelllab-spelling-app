# SpellLab 预制教材包（小学 + 初中）

这里是 SpellLab 可直接导入的 `spelllab.textbook.v1` 教材包。

## 小学：人教版 PEP（三年级起点）

覆盖小学三年级到六年级共 8 册、46 个单元、**886 个单词 / 278 个句子 / 1307 条逐词中文提示**。

- `pep-sanqi-2024.json` —— 总包，一次导入全部 8 册。
- `packs/pep-3a.json` … `packs/pep-6b.json` —— 按册拆分，只学某一册时导入对应文件即可。

## 初中：人教版《义务教育教科书·英语》（2024 修订版）

官方书名是《义务教育教科书·英语》（人民教育出版社，刘道义、郑旺全主编），**不是** 2013 年旧版的《新目标 Go for it!》。这套依据 2022 版课标修订，教材封面印「2024」，按年级滚动启用，**2026 年在用的八下、九上都属于这套 2024 修订版**——文件名 `junior-2024.json` 里的「2024」是修订版代号，不是内容年份。

覆盖七上到九下共 6 册、47 个单元（含 3 个 Starter Unit）、**1928 个教材单词 / 236 个练习句**。单词来自各册 `Vocabulary in Each Unit` 的公开转录，清洗后按册去重、只保留应用支持的**单个单词**（词组、缩写、人名地名已剔除）；册名含「上册 / 下册」，导入后会自动归入对应册别（筛选可见）。

- `junior-2024.json` —— 总包，一次导入全部 6 册。
- `packs/pep-7a.json` … `packs/pep-9b.json` —— 按册拆分导入。
- 源数据 `source/pep_junior.json`，构建脚本 `build_junior.py`。

版本判断详见下面的「初中版本对照（2026-11 复核）」与「初中数据的边界」。

## 初中：北师大版（2024 新版）七年级上册

依据 2022 版课标修订的北师大版新初一教材，2024 秋启用。包内按官方目录分成 **Starter、Unit 1 Family、Unit 2 School Life、Unit 3 Home and Places、Unit 4 Interests and Abilities** 五个单元，共 **280 个单词 / 42 个练习句**。

- `bsd-7a.json` —— 总包（单册）。
- `packs/bsd-7a.json` —— 同上，按册导入用。
- 源数据 `source/bsd_7a.json`，构建脚本 `build_bsd7a.py`。

**词表来源**：公开转录的北师大版 2024 七上分单元词表（电子课本目录、21 世纪教育网词表、全册单词字帖等），已剔除短语、缩写点号、人名地名，按单元去重。**例句说明**：例句是为 SpellLab 练习自编的，不是课本原句；每个中文提示与英文逐词对齐，只用来练拼写和发音，不冒充教材课文。教材原词原句需要以孩子手里的课本为准。

## 整体词库（内置，无需导入）

除分册教材外，程序内置 6 套**整体词库**：小学、初中、高考、四级、六级、IT 商务各是一个独立类别，选中哪套就只练哪套的全部单词，不受年级 / 册别限制。入口：顶部「学习范围 → 教材」的「**整体词库**」分组里选具体一套，会自动切到单词速记模式。

| 词库 | 词数 | 说明 |
| --- | --- | --- |
| 小学词汇大全 | 784 | 本目录 8 册小学教材单词汇总去重 |
| 初中词汇大全 | 1824 | `junior-2024.json` 6 册初中单词汇总去重 |
| 高考 3500 词 | 3547 | qwerty-learner 开源高考词库 |
| 大学英语四级 | 2607 | qwerty-learner 开源 CET-4 词库 |
| 大学英语六级 | 2343 | qwerty-learner 开源 CET-6 词库 |
| IT 与商务英语 | 3877 | qwerty-learner 的 `it-words` + BEC 剑桥商务英语（2/3 级）合并去重，适合 IT 公司与外企职场 |

数据文件在 `wordbank/*.json`（`spelllab.wordbank.v1`，只含 `[英文, 中文]` 二元组），由 `build_wordbank.py` 生成并由 `tools/build.py` 内嵌进单文件 HTML。

**详细释义**：`word-details.json`（`spelllab.worddetails.v1`，8177 条）由 `build_word_details.py` 从 `source/wordbank/` 的原始 `trans` 多义项合并去重生成，教材词缺的用自带中文兜底；同样由 `tools/build.py` 内嵌，练习时点「详细释义」展开、默认仍显示常用义，不写入存档。

**音标词典**：`word-phonetics.json`（`spelllab.phonetics.v1`，7780 条）由 `build_phonetics.py` 从 `source/wordbank/` 的原始 `usphone/ukphone` 提取（英美双音标 5303 条）；qwerty 原始词库里音标字段为空的 488 个词（多为 IT / 商务词汇），用开源词典 [ECDICT](https://github.com/skywind3000/ECDICT)（MIT 许可）的 `phonetic` 补全了 439 个英式音标（旧式 DJ 符号归一为 IPA），抽取结果存 `source/ecdict-phonetics.json`（10.8 KB，随仓库分发；66 MB 的 `ecdict.csv` 不入库）。产物由 `tools/build.py` 内嵌；单词卡片默认显示音标、跟随口音设置选英美，只有一套时回退，练习设置或卡片按钮可关闭，生词本同步显示。仍有 49 个词两个音标都为空（ECDICT 也没有收录），卡片会自动隐藏音标。和释义一样不写入存档。词库**不写进存档**：作为虚拟单元运行时注入，孩子的掌握进度按单词记在各自档案的 `wordStats` 里，因此多档案互不干扰、备份体积也不膨胀。重建补全数据：下载 `ecdict.csv` 后先跑 `build_phonetics.py --extract-ecdict <csv路径>`，再跑 `build_phonetics.py`。

**单词例句**：`word-examples.json`（`spelllab.wordexamples.v1`，5209 词 / 12785 句）由 `build_examples.py` 生成：教材包的句子优先（最贴近课本），不足部分用 Tatoeba 英中对齐句库（https://tatoeba.org ，CC BY 2.0 FR）按单词索引补足，每词最多 3 句，译文经 OpenCC 统一转成简体。Tatoeba 三份周导出（`eng_sentences.tsv.bz2` / `cmn_sentences.tsv.bz2` / `eng-cmn_links.tsv.bz2`，见脚本头部地址）约 27MB，只放在构建机临时目录，不进仓库；产物由 `tools/build.py` 内嵌进前端，应用内标注来源与许可。覆盖率：小学 98% / 初中 90% / 高考 88% / 四级 79% / 六级 59% / IT商务 63%。

**数据来源与许可**：小学 / 初中来自本项目教材包；高考 / 四六级 / IT / 商务来自开源项目 [qwerty-learner](https://github.com/2778354388/qwerty-learner)（MIT 许可），原始 JSON 保留在 `source/wordbank/` 便于复现，中文释义经清洗（去词性前缀、音标、冗余义项，截断到 22 字）。词库供学习参考，不保证与最新考试大纲逐词一致。小学 / 初中汇总词数少于教材包原始词数，是因为跨册按英文去重、并剔除了应用不支持的词组 / 缩写 / 带括号条目。

## 怎么导入

1. 打开 SpellLab（浏览器直接打开 `SpellLab.html`，或双击桌面版 `run.bat` / `SpellLab.exe`）。
2. 进入「学习面板 / 管理 → 教材库」，在导入区选择 `.json` 文件（或把文件内容粘进文本框），点导入。
3. 导入后在顶部用「年级 / 教材版本」筛选学习范围；每个含句子的单元会自动成为课程单元，可练**整句拼写、分步短语记忆、单词速记**三种模式。
4. 想新建练习，可在生词本里导入当前单元单词，勾选后生成练习集。

导入会给包和单元重新生成 id，所以**重复导入会产生重复教材包**；升级前请先导出备份或在教材库里删掉旧包。教材包 JSON 只含教材内容，不含学习进度，适合提交到 Git 做版本管理。

## 版本对照

依据 2022 版课标修订的「2024 新版人教 PEP」按年级滚动启用，2026 秋学期三到六年级上册已全部换新；**五下、六下要到 2027 春才换新版，目前仍是 2013 审定版**，这两册已在包名称与 `edition` 中标注。

| 文件 | 教材包 | 版本 / 启用学期 | 单元 | 单词 | 句子 |
|---|---|---|---:|---:|---:|
| `pep-3a.json` | 三年级上册 | 2024 版 · 2024 秋 | 6 | 108 | 36 |
| `pep-3b.json` | 三年级下册 | 2024 版 · 2025 春 | 6 | 119 | 36 |
| `pep-4a.json` | 四年级上册 | 2024 版 · 2025 秋 | 6 | 100 | 36 |
| `pep-4b.json` | 四年级下册 | 2024 版 · 2026 春 | 6 | 105 | 36 |
| `pep-5a.json` | 五年级上册 | 2024 版 · 2026 秋 | 6 | 114 | 30 |
| `pep-5b.json` | 五年级下册 | 现行版（2013 审定） | 6 | 129 | 30 |
| `pep-6a.json` | 六年级上册 | 2024 版 · 2026 秋 | 6 | 129 | 54 |
| `pep-6b.json` | 六年级下册 | 现行版（2013 审定） | 4 | 82 | 20 |
| **合计** | | | **46** | **886** | **278** |

六年级下册只有 4 个教学单元 + 总复习，所以是 4 个单元。六年级上册每单元在原有 5 句基础上补到 9 句，新增句子按各单元主题和核心句型整理；已经导入过六上包的老存档会在加载时按单元名自动补齐（保留包 id、单元 id 和已有进度），无需删包重导。

### 小学词表逐单元核对（2026-11-20）

用公开的按单元课本词表（`Words in each unit`）对 8 册逐单元比对，结果与处理：

| 册 | 结果 |
|---|---|
| 三上 / 四上 / 四下 / 五上 | 词表齐全，无需补词 |
| 三下 | 补 24 个漏词：`classmate/UK/Canada/USA`、`long/leg/fat/love/bye`、`eraser/taste/touch/sense/tongue/smell`、`plate/colourful/yummy`、`shelf/still`、`choose/save/spend/pay` |
| 四上 | 清掉 Unit 4 里误混进来的 5 个其他单元词（`busy/tired/chore/help/also`） |
| 五下 | 补 10 个漏词（Unit 2 `all`；Unit 3 `national/American/Thanksgiving/Christmas/roll/bunny/RSVP/by`；Unit 6 `show`） |
| 六上 | 补 5 个漏词（Unit 5 `spaceship/time/Mars`；Unit 6 `run/few`） |
| 六下 | 无缺词；比对里出现的 `camping/fishing/pictures/dining` 等是 `go camping`、`took pictures`、`dining hall` 这类短语拆出的碎片，应用单词卡只收单个单词，故未加入 |

词表来源：三上/四上/五上/六上取 `zy.21cnjy.com/26168697`（六上另参 `zy.21cnjy.com/26146921`），三下取 `zy.21cnjy.com/21747119`，四下取「英语教学宝藏」公众号 2026 春四下单词表，五下取 PEP 五下 U1–U6 单词表公众号转录，六下取 `zy.21cnjy.com/19601551`。两套旧数据（小学）与初中一致：只收录**单个单词**，词组不进单词卡但会出现在练习句里。

### 初中版本对照（2026-11 复核）

依据 2022 版课标修订的人教版初中英语按年级滚动启用：七上 2024 秋 → 七下 2025 春 → 八上 2025 秋 → 八下 2026 春 → 九上 2026 秋 → 九下 2027 春。**2026 秋启用的九上是本轮替换的最后一批**，至此初中三个年级全部换成新版。

| 文件 | 教材册 | 启用学期 | 状态 | 单元 | 单词 | 句子 |
|---|---|---|---|---:|---:|---:|
| `pep-7a.json` | 七年级上册 | 2024 秋 | 现行（含 3 个 Starter Unit） | 10 | 190 | 51 |
| `pep-7b.json` | 七年级下册 | 2025 春 | 现行 | 8 | 337 | 40 |
| `pep-8a.json` | 八年级上册 | 2025 秋 | 现行 | 8 | 423 | 40 |
| `pep-8b.json` | 八年级下册 | 2026 春 | 现行 | 8 | 424 | 40 |
| `pep-9a.json` | 九年级上册 | 2026 秋 | **最新启用的一批** | 8 | 362 | 40 |
| `pep-9b.json` | 九年级下册 | 2027 春 | **尚未正式出版，预览目录** | 5 | 192 | 25 |
| **合计** | | | | **47** | **1928** | **236** |

单元标题已逐册与人教社 / 电子课本网的最新目录核对一致，例如八下 `Time to Relax … Making a Difference`、九上 `The Changing World … More than a Game`、九下 `Let's Celebrate! … Open to New Beginnings`。**最硬的版本特征是九年级结构**：旧版九年级是「全一册 14 单元」，新版改成「九上 8 单元 + 九下 5 单元」为总复习让路，本套正是 8 + 5，不是旧教材。

### 初中数据的边界（重要）

- **单元目录**：来自公开的 2026 春 / 2026 秋 / 2027 春电子课本目录，是当前最新。
- **单词表（2026-11 已换成真实教材词表）**：`source/pep_junior.json` 的 `words` 已按各册 `Vocabulary in Each Unit` 的公开转录重建，共 1928 词，每册的 `sources` 字段记录了原始 URL：
  - 七上：`mp.weixin.qq.com` 2024 秋七上 Vocabulary in Each Unit（Starter Units 1–3 + Unit 1–7）
  - 七下：`mp.weixin.qq.com` 2026 春七下 1–8 单元单词表
  - 八上：`manyfish.top`「人教版 2025 八上」按单元听写词表（8 个单元页）
  - 八下：`mp.weixin.qq.com` 2026 春八下 Unit 1–8 单词表
  - 九上：`renrendoc.com/paper/530172156.html` CSV 词表 + `m.renrendoc.com/paper/538983286.html` 补 Unit 8
  - 九下：`renrendoc.com/paper/530172210.html` 2027 春九下 CSV 词表（Unit 1–5）

  各来源排版不同（逐行词条 / HTML 表格 / CSV），已统一清洗为「英文单词 + 首义项中文」。转录中的 OCR 错字与少量单元归属可能有偏差，以手中课本为准。
- **句子仍是自编练习句**：236 个句子按各单元重点句型整理，用于拼写练习，**不是课文原句**。逐词中文提示由 `build.py` 生成；因句子用词与教材词表不完全重合，`source/junior_hints.json` 保存了上一版词表的释义作为提示备用词典（不进入单词卡）。
- **九下**：教材 2027 春才首次启用，流出的电子稿明确标注「最终定稿版可能有改动」，本册 5 个单元按预览目录与预览词表整理，仅供预习，定稿后需重做。
- **包内显示名**：已改为「人教版初中英语 X年级X册（2024修订版·XXXX启用）」，`bookName` 为「人教版初中英语（2024修订版）」，不再使用旧版商品名「新目标 Go for it!」。**若此前已导入过旧包，需在教材库删掉旧包再重新导入**，才能看到新名称与新词表。

## 内容构成与准确性说明

以下各条以**小学包**为主；初中包的差异（真实教材词表、句子自编、九下未定稿）见上一节。

- **单元名**：取自人教社官网与电子课本目录，如六上为 `Amazing places / Getting together / Healthy life / Managing money well / Exploring space / Energy, nature and us`，与新版正式目录一致。
- **单词表**：取自各册附录「Words in each unit」及公开的按单元词汇表，带中文释义。应用单词模式只支持**单个单词**，所以 `look after`、`bus stop`、`ice cream`、`get up` 这类词组没有放进单词卡，但会出现在句子里；同一册内重复单词已去重。
- **句子**：按各单元重点句型 / 常用表达整理的短句（3–10 词）并配中文翻译，用来做拼写练习。**不是逐字复制课文对话**，措辞可能与课本原句略有差异，用于预习复习请以手中课本为准。
- **逐词提示 `hints`**：由 `build.py` 依据本套词表 + 功能词词典自动生成，数量严格等于应用 `tokenize()` 切出的单词数，导入时不会被 `validateQuestion()` 丢弃。
- **短语拆分 `chunks`**：留空，应用会在「分步记忆」模式自动均分短语音节；如需按语义手工拆分，可在教材库编辑器里逐题设置。
- 英文句子只含字母、空格和 `' . , ! ? -`，不含阿拉伯数字（数字写成英文单词，如 `six o'clock`），以符合应用的题目格式校验。

资料来源：人民教育出版社官网目录（pep.com.cn）、电子课本网目录（dzkbw.com）、公开的 2024 新版按单元词表与知识点整理（zy.21cnjy.com、wenku.baidu.com、mp.weixin.qq.com、c.sjds.net、yyld.51jiaoxi.com 等）。本套数据仅供个人学习与家庭辅导使用，请以正版教材为最终依据；五下、六下待 2027 春新版发布后建议重新整理。

## 维护 / 重新生成

源数据在 `source/pep_3_4.json`、`source/pep_5_6.json`（小学）与 `source/pep_junior.json`（初中），结构都是「每册 → 单元 → words / sentences」，只改这三份即可，两个构建脚本负责补提示、校验和导出。`source/junior_hints.json` 是初中练习句的中文提示备用词典，改动词表后若出现「句子词无中文提示」的警告，把缺的词补进它即可：

```bash
.venv/Scripts/python.exe textbooks/build.py          # 重新生成小学总包 + 8 个分册
.venv/Scripts/python.exe textbooks/build_junior.py   # 重新生成初中总包 + 6 个分册
node textbooks/verify.cjs                            # 用 SpellLab.html 里的真实导入函数验证全部包
```

`verify.cjs` 会从 `SpellLab.html` 抽出 `validateQuestion` / `tokenize` / `normalizeImportedPack` / `parsePackJSON` 在沙箱里运行，逐项比对导入前后的包、单元、句子、提示与单词数量，确保不会被静默丢弃。若新增句子用到词表里没有的词，构建脚本会打印警告，把该词补进 `build.py` 的 `EXTRA` 词典即可。
