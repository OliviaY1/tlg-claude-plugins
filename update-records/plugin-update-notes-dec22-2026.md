# 下次更新 tlg-prealert plugin 用的笔记（只限表格相关）

整理自 12/07–12/22 的规则和出错记录。微信汇报、发给谁、怎么说话这些**不在这里**（在 memory 里）。

## 新行要填的列（plugin 现在的 hard rule 不允许，要改）
1. **计费重 chargeable weight (KG)**：取提单上的 Chargeable Weight；有分单时取分单。（刘笑 12/16，YXXX 批准）
2. **处理仓库**：Location 是 ORD / RFD → `TLG`；LAX → `rayhunt`。
3. **last mile 尾程运输 方式**：从工作清单的派送方式汇总里取，每个渠道一行，写 `渠道 件数`。同一渠道有两行件数就加起来。`UPS GROUND` 写 `UPS`，`FEDEX GROUND` 写 `FEDEX`。
   - 非 MTB 客户：按固定顺序排：UPS、FEDEX、LTL、FTL、PICKUP BY CNEE，其他渠道（GOFO、USPS、DHL-E…）放最后。（刘笑 12/19）
   - MTB：按工作清单原来的顺序。
4. **PMC 列**：预报标题或正文出现 BUP / 提整板 / 整板提货 → 写 `PMC`。（刘笑 12/17）

## Cargo notes 格式（刘笑 12/16、12/17）
- 非 MTB：只写 `MM/DD ETA`。
- MTB：第一行 `MM/DD ETA`；有箱子要拆就加一行 `Unpacking is required for express`；只有当工作清单里**同一个渠道有两行**仓库备注时，才把这两行备注原样加上。
- 已有的行：不再追加任何内容（AN、LFD、ISC、提货、放行、转仓、少件都不写进表格）。
- plugin 的 Step 4「新 ETA → appendLine」要按这个改。

## ETA
- ETA 是到达日期：取标题或正文写的预计到达/落地时间。提单上的航班日期是起飞日期，**不能当 ETA**。（刘笑 12/18）
- 只写了「X月X日航班」、没写到达时间的预报，日期有歧义，需要定一个规则（目前我按航班日期录的，经东京或香港转机的可能会晚一天）。

## 要不要录、怎么录
- **提单后补的预报**：先录入，实重和计费重留空，提单到了再补上重量。（刘笑 12/18）plugin 现在要求 7 项必填，这条要改。
- **MTB 只有工作清单的票**：也先录（客人 MTB，件数和 last mile 从清单取），重量和 ETA 等有了再填。
- **件数/重量有冲突**：以提单为准。（B 11/16）
- **锐诺 / mplogistics 的票**：客人写 `CNUSA`。（刘笑 12/11）
- **LAX 的票**：正常录，Location 写 `LAX`。
- **行的顺序**：按预报邮件时间排（按客人分组的规则已撤销）。
- **同一票 CNUSA 会再发一封给 T-Link 的 PRE-ALERT**（标题 `CNUSA-艾递爱-PRE-ALERT-…`）：这是同一票，不要重复录，只核对件数。

## 格子颜色（橘子 12/10）
- 「last mile 尾程运输 方式」那格的**字是绿色 = 已出库**，其他颜色 = 还没出库。颜色是仓库手动标的。
- 橘子：「颜色这个加进去」。查「哪些出库了 / 还没出库」要靠这个颜色判断，`Pallets Out`、`released?` 不代表出库。
- 要做的：YXXX（12/22）会在 sheet API 里加两个只读功能：读字体颜色（getFontColors）和格子底色（getBackgrounds）。plugin 里写上「查出库看绿色字」这条规则。
- 颜色代表什么由橘子和刘笑定。现在只有「绿色字 = 已出库」这一条；以后他们定了新的颜色规则（包括底色），按他们说的加进 plugin。

## API 限制（plugin 或 Apps Script 要补）
- updateCells 只能改 PCs、实重、Location、MAWB、Cargo notes。已有行的计费重、last mile、PMC 改不了，现在只能请人手动改。建议放开这三列。
- updateCells 参数里是 `MAWB`（大写），写成 `mawb` 会被跳过。
- 出库 = last mile 那格的绿色字，API 读不到字体颜色。

## 读邮件
- search_threads 默认只返回 20 条；补录时用 pageSize 50 并按天分段，MTB 的票要加 `subject:空运`。
- 一个 thread 有新消息时，要用 get_thread 看窗口里的**每一封**，不能只看摘要里的最后一封（#37：漏了 AGI 077-60012735 可提 + LFD）。
- 搜索 AN 时不要排除 transleadgroup.com 发件人（DHL/Faro 的 AN 经 ordair 群转发）。
