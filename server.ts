import express from 'express';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: '20mb' }));

// Server-side Gemini initialization
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY || '',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

function generateDeterministicReport(payload: any): string {
  const {
    kpis,
    topGainers,
    topDecliners,
    productTypes,
    timeComparison,
    selectedFilters,
    multiPeriods,
    periods,
    deepAnalytics,
  } = payload;

  const pList = periods || multiPeriods || [];
  const firstP = pList[0];
  const lastP = pList[pList.length - 1];

  const finalSales = kpis?.finalSales || (lastP?.finalSales ? parseFloat(String(lastP.finalSales).replace(/[$,]/g, '')) : 0);
  const salesQty = kpis?.salesQuantity || lastP?.salesQuantity || 0;
  const asp = kpis?.averageSellingPrice || (salesQty > 0 ? finalSales / salesQty : 0);
  const grossProfit = kpis?.basicGrossProfit || (lastP?.grossProfit ? parseFloat(String(lastP.grossProfit).replace(/[$,]/g, '')) : 0);
  const grossMargin = kpis?.basicGrossMargin != null ? (kpis.basicGrossMargin * 100).toFixed(2) + '%' : lastP?.grossMargin || '0.00%';
  const orderCount = kpis?.orderCount || lastP?.orderCount || 0;

  const momSales = timeComparison?.momSalesChange != null ? (timeComparison.momSalesChange * 100).toFixed(1) + '%' : '-';
  const yoySales = timeComparison?.yoySalesChange != null ? (timeComparison.yoySalesChange * 100).toFixed(1) + '%' : '-';
  const momQty = timeComparison?.momQtyChange != null ? (timeComparison.momQtyChange * 100).toFixed(1) + '%' : '-';

  // 1. Volume-Price Attribution Details
  const vpa = deepAnalytics?.volumePriceAttribution;
  const vpaSection = vpa
    ? `### 一、量价归因深度分解 (Volume vs Price Effect)
- **销售额净变动**: **${vpa.diffSales >= 0 ? '+' : ''}$${vpa.diffSales.toFixed(2)}** (较对比基期)
- **销量规模拉动效应 (Volume Effect)**: **${vpa.volumeEffect >= 0 ? '+' : ''}$${vpa.volumeEffect.toFixed(2)}** (${vpa.diffSales !== 0 ? ((vpa.volumeEffect / Math.abs(vpa.diffSales)) * 100).toFixed(1) : '0'}%)
- **单价溢价变动效应 (Price/ASP Effect)**: **${vpa.priceEffect >= 0 ? '+' : ''}$${vpa.priceEffect.toFixed(2)}** (${vpa.diffSales !== 0 ? ((vpa.priceEffect / Math.abs(vpa.diffSales)) * 100).toFixed(1) : '0'}%)
- **深度业务定性**: ${vpa.description}`
    : `### 一、量价变动趋势剖析
- 销售额环比变动 **${momSales}**，销量环比变动 **${momQty}**，当前单件均价 (ASP) 维持在 **$${asp.toFixed(2)}**。`;

  // 2. Price Tier Matrix
  const tiers = deepAnalytics?.priceTiers || [];
  let priceTierTable = '';
  if (tiers.length > 0) {
    priceTierTable = `\n### 二、价格带结构与动销贡献矩阵
| 价格带区间 | 战略定位 | SKU数 | 最终销量 (件) | 销量占比 | 最终销售额 ($) | 销售额占比 | 平均ASP | 基础毛利率 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
` + tiers.map((t: any) => `| **${t.priceRange}** | ${t.tierName} | ${t.skuCount} | ${t.salesQuantity.toLocaleString()} | ${(t.salesQtyShare * 100).toFixed(1)}% | $${t.finalSales.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} | **${(t.finalSalesShare * 100).toFixed(1)}%** | $${t.asp.toFixed(2)} | **${(t.basicGrossMargin * 100).toFixed(1)}%** |`).join('\n') + `\n
> **价格带透视**: 
> 1. 全店营收主要由 **${tiers.reduce((max: any, cur: any) => cur.finalSales > (max?.finalSales || 0) ? cur : max, tiers[0])?.tierName || '主力价格带'}** 贡献，构筑了店铺主要的现金流底盘；
> 2. 高毛利率护城河主要位于 **${tiers.slice().sort((a: any, b: any) => b.basicGrossMargin - a.basicGrossMargin)[0]?.tierName || '高客单价格带'}**。`;
  }

  // 3. Pareto 80/20 & Concentration Risk
  const pareto = deepAnalytics?.paretoAnalysis;
  let paretoSection = '';
  if (pareto) {
    paretoSection = `\n### 三、帕累托 20/80 集中度与单品脆弱度评估
- **Top 1 爆款单品**: **${pareto.top1Sku.sku}** (${pareto.top1Sku.spu}) 独占全店 **${(pareto.top1Sku.salesShare * 100).toFixed(1)}%** 销售额与 **${(pareto.top1Sku.profitShare * 100).toFixed(1)}%** 毛利额。
- **Top 3 主力集中度**: 累计贡献销售额 **$${pareto.top3Skus.sales.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}**，占比 **${(pareto.top3Skus.salesShare * 100).toFixed(1)}%**。
- **头部 20% SKU (共 ${pareto.top20PctSkus.count} 款)**: 贡献全店 **${(pareto.top20PctSkus.salesShare * 100).toFixed(1)}%** 销售额。
- **长尾/滞销 SKU 诊断**: 发现 **${pareto.longTailSkus.count}** 款长尾低动销 SKU (销售占比不足 1.5%)，沉淀占用采购成本折合 **$${pareto.longTailSkus.capitalCostUSD.toFixed(2)}**。
- **店铺脆弱度判定**: **【${pareto.fragilityLevel === 'high' ? '高风险集中型 (脆弱度评分 ' + pareto.fragilityScore + '/100)' : pareto.fragilityLevel === 'medium' ? '中度集中型' : '稳健均衡型'}】**。${pareto.diagnosticNote}`;
  }

  // 4. Order Depth & Units per Order (Requirement 4)
  const depth = deepAnalytics?.orderDepth;
  let depthSection = '';
  if (depth) {
    depthSection = `\n### 四、订单深度与连带购买率剖析 (发货数量 vs 去重订单数)
- **有效履约订单数**: **${depth.orderCount.toLocaleString()} 笔** (严格依靠【订单号 + 线上商品SKU + 发货数量>0】判定去重有效订单)
- **实际出库发货数量**: **${depth.salesQuantity.toLocaleString()} 件**
- **单均发货件数 (Units per Order)**: **${depth.unitsPerOrder.toFixed(2)} 件/单**
- **客单价 (AOV)**: **$${depth.aov.toFixed(2)}** vs **单件均价 (ASP)**: **$${depth.asp.toFixed(2)}**
- **深度研判**: ${depth.depthAssessment}`;
  }

  // 5. BCG Matrix (Volume-Margin Quadrants)
  const bcg = deepAnalytics?.bcgMatrix;
  let bcgSection = '';
  if (bcg) {
    bcgSection = `\n### 五、品类量利四象限 (BCG Matrix) 战略定位
- **基准交叉线**: 全店 SKU 平均销量 **${Math.round(bcg.avgQty)} 件**，平均基础毛利率 **${(bcg.avgMargin * 100).toFixed(1)}%**
1. **🌟 明星款 (高销量 + 高毛利)**: ${bcg.stars.length > 0 ? bcg.stars.map((s: any) => `【${s.sku}】(销量 ${s.qty}件, 毛利率 ${(s.margin * 100).toFixed(1)}%)`).join('、') : '暂无典型明星品'} ➔ **行动指引**: 倾斜 70% 广告预算，顶格锁定 Buy Box，优先空运/海快保供。
2. **🐮 金牛款 (高销量 + 低毛利)**: ${bcg.cashCows.length > 0 ? bcg.cashCows.map((s: any) => `【${s.sku}】(销量 ${s.qty}件, 毛利率 ${(s.margin * 100).toFixed(1)}%)`).join('、') : '暂无金牛品'} ➔ **行动指引**: 维持大盘流量入口地位，压缩头程慢船成本，禁止全店无差别高额优惠券。
3. **❓ 问号/潜力款 (低销量 + 高毛利)**: ${bcg.questionMarks.length > 0 ? bcg.questionMarks.map((s: any) => `【${s.sku}】(销量 ${s.qty}件, 毛利率 ${(s.margin * 100).toFixed(1)}%)`).join('、') : '暂无问号品'} ➔ **行动指引**: Listing A+ 视觉重塑，测试 Sponsored Products 宽泛词引流，提高曝光转化。
4. **🐕 瘦狗/淘汰款 (低销量 + 低毛利)**: ${bcg.dogs.length > 0 ? bcg.dogs.map((s: any) => `【${s.sku}】(销量 ${s.qty}件, 毛利率 ${(s.margin * 100).toFixed(1)}%)`).join('、') : '暂无瘦狗品'} ➔ **行动指引**: 停止付费广告推广，适度降价清库存出清，释放 WFS 仓储库容。`;
  }

  // 6. Exchange Rate Sensitivity
  const fx = deepAnalytics?.exchangeRateSensitivity;
  let fxSection = '';
  if (fx) {
    fxSection = `\n### 六、汇率成本穿透与利润安全边际压力测试
- **当期执行基准汇率**: **${fx.currentAvgRate.toFixed(4)}** (采购成本统一以人民币折算为美金销售成本)
- **压力测试结论**: ${fx.sensitivitySummary}
- **建议**: 财务团队对高采购成本占比品建立动态调价联动机制，在外汇波动超过 3% 时启动汇率对冲或美金标价微调。`;
  }

  // 7. Multi-Period Trend Table (if multiple periods present)
  let multiPeriodText = '';
  if (pList && pList.length > 1) {
    multiPeriodText = `\n### 跨周期纵向对比与演变轨迹
| 对比周期 | 最终销售额 (finalSales) | 销量 (salesQuantity) | 客单价 (ASP) | 基础毛利率 | 增减变化 |
| :--- | :--- | :--- | :--- | :--- | :--- |
` + pList.map((mp: any) => `| **${mp.label || mp.period}** | ${typeof mp.finalSales === 'number' ? '$' + mp.finalSales.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : mp.finalSales || '$' + (mp.sales || 0)} | ${typeof mp.salesQuantity === 'number' ? mp.salesQuantity.toLocaleString() + ' 件' : mp.salesQuantity || (mp.qty || 0) + ' 件'} | ${typeof mp.asp === 'number' ? '$' + mp.asp.toFixed(2) : mp.asp || '$0.00'} | ${typeof mp.grossMargin === 'number' ? (mp.grossMargin * 100).toFixed(1) + '%' : mp.grossMargin || (mp.margin ? (mp.margin * 100).toFixed(1) + '%' : '0%')} | ${mp.salesGrowthFromPrev || '-'} |`).join('\n') + `\n`;
  }

  // 8. Actionable Walmart Playbook
  const pb = deepAnalytics?.actionablePlaybook;
  const playbookSection = pb
    ? `### 七、Walmart US 专属实战运营落地行动方案
1. **价格与 Buy Box 防御策略**: ${pb.priceStrategy}
2. **WFS 仓储与安全库存覆盖**: ${pb.inventoryWfs}
3. **连带购买与客单价拓展**: ${pb.basketExpansion}
4. **尾部长尾 SKU 优化止血**: ${pb.longTailOptimization}
5. **Walmart Connect 广告预算精细化再分配**: ${pb.adBudgetAllocation}`
    : `### 七、针对性 Walmart 运营落地建议
1. **核心款稳盘**: 针对前 3 大动销款建立 30 天 WFS 安全库存，防止热销品断货降权；
2. **毛利底线控制**: 严格控制打折优惠券对全店毛利的侵蚀；
3. **品类连带培育**: 加快组合销售与二梯队产品孵化。`;

  return `# Walmart US 销售数据多维深度经营诊断报告

> **诊断时间周期**: ${selectedFilters?.timeRange || deepAnalytics?.periodLabel || '选定周期'}  
> **数据核算统一口径**: 订单最终销售额 = 实际发货数量 × 商品单价 (finalSales) · 订单数依靠【订单号 + 线上商品SKU + 发货数量>0】联合判定

---

### 【大盘核心经营指标概括】
- **最终有效销售额 (finalSales)**: **$${finalSales.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}** (环比: ${momSales}, 同比: ${yoySales})
- **出库发货总销量 (salesQuantity)**: **${salesQty.toLocaleString()} 件** (环比变动: ${momQty})
- **有效履约订单数 (orderCount)**: **${orderCount.toLocaleString()} 笔**
- **平均销售单价 (ASP)**: **$${asp.toFixed(2)}** | **基础毛利额**: **$${grossProfit.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}** (**基础毛利率**: **${grossMargin}**)

${multiPeriodText}

---

${vpaSection}

---

${priceTierTable}

---

${paretoSection}

---

${depthSection}

---

${bcgSection}

---

${fxSection}

---

${playbookSection}`;
}

// Endpoint for Walmart US Sales AI Diagnostic Analysis
app.post('/api/ai-analyze', async (req, res) => {
  try {
    const {
      analysisContext,
      kpis,
      topGainers,
      topDecliners,
      productTypes,
      timeComparison,
      selectedFilters,
      skuDetails,
      multiPeriods,
      periods,
      mode,
      deepAnalytics,
    } = req.body;

    if (!analysisContext && !kpis && !periods && !deepAnalytics) {
      return res.status(400).json({ error: 'Missing analysis context' });
    }

    const systemInstruction = `你是一名资深的 Walmart US 资深运营总监兼资深电商量化分析师。
你的职责是基于用户当前筛选的【真实 Walmart ERP 销售数据】进行深入、严谨、多维度、多方面的深度商业诊断分析。

【严格禁止】：
- 严禁停留在表层数字的简单复述或一步计算（例如“销售额从A变为B，增长了X%”）；
- 严禁使用虚构假数据；
- 严禁空洞的通用电商口号。

【必须深入剖析的 7 大核心维度】：
1. 【量价效应分解 (Volume vs Price Attribution)】：严格拆解销售额变动的量效贡献与价效贡献，分析驱动力是“以价换量”、“客单升级”还是“缩量保价”；
2. 【价格带与客单价分层矩阵 (Price Tier Matrix)】：分析<$15、15-25、25-50、>50四大价格区间的动销效率与毛利贡献；
3. 【帕累托 20/80 集中度与单爆款脆弱度 (Pareto Analysis)】：诊断Top 1及Top 3集中度，量化评估长尾低动销SKU占用的沉淀资金；
4. 【订单深度与单均件数/连带率 (Order Depth)】：结合去重订单数与发货件数，分析客单价AOV与件单价ASP剪刀差；
5. 【品类量利四象限 (BCG Matrix)】：明确定位明星款、金牛款、问号潜力款、瘦狗淘汰款，并给出差异化打法；
6. 【汇率成本敏感度与毛利安全边际】：评估美元售价与人民币采购成本在汇率波动下的利润弹性；
7. 【针对 Walmart US 专属特性的落地战略】：围绕 Walmart Buy Box 算法、WFS 仓储入库履约、Walmart Connect 广告 Sponsored Products 出价、Virtual Bundle 组合销售提出具体可落地的战略路线图。

【口径统一规范】：
- 订单最终销售额 = 发货数量 × 商品单价 (finalSales)
- 最终销量 = 发货件数累计 (salesQuantity)
- 订单数 = 依靠订单号、线上商品SKU、发货数量三个维度判定有效去重订单 (orderCount)`;

    const userPrompt = `请对以下选定周期内的 Walmart US ERP 真实业务数据进行多维度、深层次的商业运营诊断分析：

【筛选范围与时间维度】：
- 统计周期: ${selectedFilters?.timeRange || deepAnalytics?.periodLabel || '选定周期'}
- 口径说明: 最终销售额 = 发货数量 × 商品单价

【核心经营KPI底账】：
- 最终销售额 (finalSales): $${kpis?.finalSales?.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) || 0}
- 出库发货总销量 (salesQuantity): ${kpis?.salesQuantity?.toLocaleString() || 0} 件
- 有效去重订单数 (orderCount): ${kpis?.orderCount || 0} 笔
- 基础毛利率: ${kpis?.basicGrossMargin != null ? (kpis.basicGrossMargin * 100).toFixed(2) + '%' : 'N/A'} (毛利额 $${kpis?.basicGrossProfit?.toFixed(2) || 0})
- 平均销售单价 (ASP): $${kpis?.averageSellingPrice != null ? kpis.averageSellingPrice.toFixed(2) : 'N/A'}
- 销售成本 (salesCost): $${kpis?.salesCost?.toFixed(2) || 0}

${deepAnalytics ? `【深度多维量化核算数据】：
1. 量价归因拆解:
${JSON.stringify(deepAnalytics.volumePriceAttribution, null, 2)}

2. 四大价格带构成矩阵:
${JSON.stringify(deepAnalytics.priceTiers, null, 2)}

3. 帕累托 20/80 集中度与长尾风险:
${JSON.stringify(deepAnalytics.paretoAnalysis, null, 2)}

4. 订单深度与连带率 (Basket Depth):
${JSON.stringify(deepAnalytics.orderDepth, null, 2)}

5. BCG 量利四象限归类:
${JSON.stringify(deepAnalytics.bcgMatrix, null, 2)}

6. 汇率成本敏感性测试:
${JSON.stringify(deepAnalytics.exchangeRateSensitivity, null, 2)}

7. 运营对策指引参考:
${JSON.stringify(deepAnalytics.actionablePlaybook, null, 2)}` : ''}

${multiPeriods && multiPeriods.length > 0 ? `【多周期跨度走势明细】:\n${JSON.stringify(multiPeriods, null, 2)}` : ''}

${topGainers && topGainers.length > 0 ? `【TOP增长SKU】:\n${JSON.stringify(topGainers.slice(0, 5), null, 2)}` : ''}
${topDecliners && topDecliners.length > 0 ? `【TOP下滑SKU】:\n${JSON.stringify(topDecliners.slice(0, 5), null, 2)}` : ''}

请开始输出逻辑严谨、多维度纵深、面向 Walmart 卖家实战决策的高阶深度诊断报告。`;

    // Try primary model (gemini-3.8-flash), fallback to gemini-3.1-flash-lite and gemini-flash-latest
    const modelsToTry = ['gemini-3.8-flash', 'gemini-3.1-flash-lite', 'gemini-flash-latest'];
    let lastError: any = null;

    for (const modelName of modelsToTry) {
      let attempts = 0;
      const maxAttempts = 2; // Allow 1 retry per model on transient 503
      while (attempts < maxAttempts) {
        attempts++;
        try {
          const response = await ai.models.generateContent({
            model: modelName,
            contents: userPrompt,
            config: {
              systemInstruction,
              temperature: 0.35,
            },
          });

          if (response.text) {
            return res.json({ report: response.text, isFallback: false, engine: modelName });
          }
        } catch (err: any) {
          lastError = err;
          console.warn(`Model ${modelName} attempt ${attempts} error:`, err?.message || err);
          if (attempts < maxAttempts) {
            // Exponential backoff before retry (800ms)
            await new Promise((r) => setTimeout(r, 800));
          }
        }
      }
      // Brief pause before trying next fallback model
      await new Promise((r) => setTimeout(r, 400));
    }

    // If GoogleGenAI upstream experiences transient 503 high-demand spike on all models:
    // Seamlessly return high-fidelity deterministic analytical report with 200 OK so user is never blocked!
    console.info('Upstream models busy; using high-fidelity deep deterministic diagnostic report generator');
    const fallbackReport = generateDeterministicReport(req.body);
    return res.json({
      report: fallbackReport,
      isFallback: true,
      engine: 'deterministic-deep-engine',
      notice: '当前云端 AI 模型服务繁忙，系统已无缝启动高保真本地多维业务诊断引擎为您完成完整报告。',
    });
  } catch (err: any) {
    console.error('Gemini Analysis Error:', err);
    const fallbackReport = generateDeterministicReport(req.body);
    return res.json({
      report: fallbackReport,
      isFallback: true,
      engine: 'deterministic-deep-engine',
      notice: '系统已启用高保真多维业务诊断引擎为您完成报告。',
    });
  }
});

// Vite middleware in dev or static files in prod
async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.resolve(__dirname, 'dist')));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
    });
  }

  app.listen(PORT, () => {
    console.log(`Walmart US ERP Analytics Server running on http://localhost:${PORT}`);
  });
}

startServer();
