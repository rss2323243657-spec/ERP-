import React, { useState, useMemo } from 'react';
import {
  Sparkles,
  Calendar,
  Layers,
  TrendingUp,
  TrendingDown,
  Box,
  Tag,
  DollarSign,
  Copy,
  Download,
  Check,
  RefreshCw,
  Clock,
  ArrowRight,
  ShieldAlert,
  Lightbulb,
  FileText,
  BarChart2,
  Info,
  CheckCircle2,
  AlertTriangle,
  ChevronRight,
  Filter,
} from 'lucide-react';
import { StandardSalesRecord, DeepPeriodAnalytics } from '../types/sales';
import { filterAndAggregateSales, computeDeepPeriodAnalytics } from '../services/dataProcessor';
import { exportAiReportAsMarkdown } from '../services/exporter';

interface SalesAiAnalysisTabProps {
  allRecords: StandardSalesRecord[];
  onSelectSkuForDrillDown?: (sku: string) => void;
}

export type AnalysisMode =
  | 'last3weeks'
  | 'last3months'
  | 'last3quarters'
  | 'last3years'
  | 'singlePeriod'
  | 'customMulti';

export interface PeriodMetricSummary {
  periodKey: string;
  label: string;
  subLabel?: string;
  finalSales: number;
  salesQuantity: number;
  salesCost: number;
  basicGrossProfit: number;
  basicGrossMargin: number;
  averageSellingPrice: number;
  orderCount: number;
  uniqueSkus: number;
  salesGrowthFromPrev?: number | null;
  qtyGrowthFromPrev?: number | null;
  aspChangeFromPrev?: number | null;
  marginChangeFromPrev?: number | null;
}

export const SalesAiAnalysisTab: React.FC<SalesAiAnalysisTabProps> = ({
  allRecords,
  onSelectSkuForDrillDown,
}) => {
  // 1. Comparison Mode (Requirement 4: Multi-period comparison analysis across 3 weeks/months/quarters/years)
  const [analysisMode, setAnalysisMode] = useState<AnalysisMode>('last3months');

  // Single period presets (for singlePeriod mode)
  const [singlePreset, setSinglePreset] = useState<'last7d' | 'last30d' | 'thisMonth' | 'lastMonth' | 'thisYear' | 'all' | 'custom'>('last30d');
  const [singleCustomRange, setSingleCustomRange] = useState<[string, string]>(['', '']);

  // Custom multi-period selected keys
  const [customSelectedPeriods, setCustomSelectedPeriods] = useState<string[]>([]);
  const [customGranularity, setCustomGranularity] = useState<'week' | 'month' | 'quarter' | 'year'>('month');

  // Focus theme for AI diagnosis
  const [focusTheme, setFocusTheme] = useState<'comprehensive' | 'merchandising' | 'volume_price' | 'margin_action'>('comprehensive');

  // AI Generation State (Requirement 5: Resilient error handling)
  const [loading, setLoading] = useState(false);
  const [report, setReport] = useState<string>('');
  const [isOfflineEngine, setIsOfflineEngine] = useState(false);
  const [copied, setCopied] = useState(false);
  const [activeReportTab, setActiveReportTab] = useState<'full' | 'takeaways' | 'details' | 'causes' | 'actions'>('full');
  const [deepDimensionTab, setDeepDimensionTab] = useState<'attribution' | 'priceTiers' | 'orderDepth' | 'pareto' | 'bcg' | 'fx'>('attribution');

  // Extract all distinct periods from data
  const availablePeriodsByGranularity = useMemo(() => {
    const weeks = new Map<string, string>();
    const months = new Map<string, string>();
    const quarters = new Map<string, string>();
    const years = new Map<string, string>();
    let maxDate = '';

    for (let i = 0; i < allRecords.length; i++) {
      const r = allRecords[i];
      if (r.week && !weeks.has(r.week)) weeks.set(r.week, r.weekLabel || r.week);
      if (r.month && !months.has(r.month)) months.set(r.month, r.monthLabel || r.month);
      if (r.quarter && !quarters.has(r.quarter)) quarters.set(r.quarter, r.quarterLabel || r.quarter);
      if (r.year && !years.has(String(r.year))) years.set(String(r.year), r.yearLabel || String(r.year));
      if (!maxDate || r.dateOnly > maxDate) maxDate = r.dateOnly;
    }

    const sortKeysDesc = (map: Map<string, string>) =>
      Array.from(map.entries())
        .map(([key, label]) => ({ key, label }))
        .sort((a, b) => b.key.localeCompare(a.key));

    return {
      weeks: sortKeysDesc(weeks),
      months: sortKeysDesc(months),
      quarters: sortKeysDesc(quarters),
      years: sortKeysDesc(years),
      maxDate: maxDate || new Date().toISOString().substring(0, 10),
    };
  }, [allRecords]);

  // Determine active periods to compare
  const effectivePeriods = useMemo<{ key: string; label: string; gran: 'week' | 'month' | 'quarter' | 'year' }[]>(() => {
    if (analysisMode === 'last3weeks') {
      const w = availablePeriodsByGranularity.weeks.slice(0, 3).reverse();
      return w.map((item) => ({ key: item.key, label: item.label, gran: 'week' as const }));
    }
    if (analysisMode === 'last3months') {
      const m = availablePeriodsByGranularity.months.slice(0, 3).reverse();
      return m.map((item) => ({ key: item.key, label: item.label, gran: 'month' as const }));
    }
    if (analysisMode === 'last3quarters') {
      const q = availablePeriodsByGranularity.quarters.slice(0, 3).reverse();
      return q.map((item) => ({ key: item.key, label: item.label, gran: 'quarter' as const }));
    }
    if (analysisMode === 'last3years') {
      const y = availablePeriodsByGranularity.years.slice(0, 3).reverse();
      return y.map((item) => ({ key: item.key, label: item.label, gran: 'year' as const }));
    }
    if (analysisMode === 'customMulti') {
      const list = availablePeriodsByGranularity[customGranularity === 'week' ? 'weeks' : customGranularity === 'month' ? 'months' : customGranularity === 'quarter' ? 'quarters' : 'years'];
      const filtered = list.filter((p) => customSelectedPeriods.includes(p.key)).reverse();
      if (filtered.length > 0) {
        return filtered.map((item) => ({ key: item.key, label: item.label, gran: customGranularity }));
      }
      // default to first 3
      return list.slice(0, 3).reverse().map((item) => ({ key: item.key, label: item.label, gran: customGranularity }));
    }
    return [];
  }, [analysisMode, availablePeriodsByGranularity, customGranularity, customSelectedPeriods]);

  // Compute metrics for each period in multi-period mode
  const multiPeriodMetrics = useMemo<PeriodMetricSummary[]>(() => {
    if (analysisMode === 'singlePeriod') return [];

    const summaries: PeriodMetricSummary[] = [];

    effectivePeriods.forEach((p, idx) => {
      let sales = 0;
      let qty = 0;
      let cost = 0;
      let profit = 0;
      const orderSet = new Set<string>();
      const skuSet = new Set<string>();

      for (let i = 0; i < allRecords.length; i++) {
        const r = allRecords[i];
        const match =
          p.gran === 'week'
            ? r.week === p.key
            : p.gran === 'quarter'
            ? r.quarter === p.key
            : p.gran === 'year'
            ? String(r.year) === p.key
            : r.month === p.key;

        if (match) {
          sales += r.finalSales;
          qty += r.salesQuantity;
          cost += r.salesCost;
          profit += r.basicGrossProfit;
          orderSet.add(r.orderId);
          skuSet.add(r.onlineProductSKU);
        }
      }

      const asp = qty > 0 ? sales / qty : 0;
      const margin = sales > 0 ? profit / sales : 0;

      let salesGrowth: number | null = null;
      let qtyGrowth: number | null = null;
      let aspChange: number | null = null;
      let marginChange: number | null = null;

      if (idx > 0) {
        const prev = summaries[idx - 1];
        if (prev.finalSales > 0) salesGrowth = (sales - prev.finalSales) / prev.finalSales;
        if (prev.salesQuantity > 0) qtyGrowth = (qty - prev.salesQuantity) / prev.salesQuantity;
        aspChange = asp - prev.averageSellingPrice;
        marginChange = (margin - prev.basicGrossMargin) * 100;
      }

      summaries.push({
        periodKey: p.key,
        label: p.label,
        finalSales: sales,
        salesQuantity: qty,
        salesCost: cost,
        basicGrossProfit: profit,
        basicGrossMargin: margin,
        averageSellingPrice: asp,
        orderCount: orderSet.size,
        uniqueSkus: skuSet.size,
        salesGrowthFromPrev: salesGrowth,
        qtyGrowthFromPrev: qtyGrowth,
        aspChangeFromPrev: aspChange,
        marginChangeFromPrev: marginChange,
      });
    });

    return summaries;
  }, [analysisMode, effectivePeriods, allRecords]);

  // Top products & categories across the compared periods
  const multiPeriodBreakdowns = useMemo(() => {
    if (analysisMode === 'singlePeriod' || effectivePeriods.length === 0) return { categories: [], spus: [] };

    const catMap = new Map<string, { category: string; periodSales: Record<string, number>; totalSales: number }>();
    const spuMap = new Map<string, { spu: string; category: string; periodSales: Record<string, number>; totalSales: number }>();

    for (let i = 0; i < allRecords.length; i++) {
      const r = allRecords[i];
      for (const p of effectivePeriods) {
        const match =
          p.gran === 'week'
            ? r.week === p.key
            : p.gran === 'quarter'
            ? r.quarter === p.key
            : p.gran === 'year'
            ? String(r.year) === p.key
            : r.month === p.key;

        if (match) {
          const cat = r.productType || '未分类';
          let cEntry = catMap.get(cat);
          if (!cEntry) {
            cEntry = { category: cat, periodSales: {}, totalSales: 0 };
            catMap.set(cat, cEntry);
          }
          cEntry.periodSales[p.key] = (cEntry.periodSales[p.key] || 0) + r.finalSales;
          cEntry.totalSales += r.finalSales;

          const spu = r.SPU || 'Unmapped';
          let sEntry = spuMap.get(spu);
          if (!sEntry) {
            sEntry = { spu, category: cat, periodSales: {}, totalSales: 0 };
            spuMap.set(spu, sEntry);
          }
          sEntry.periodSales[p.key] = (sEntry.periodSales[p.key] || 0) + r.finalSales;
          sEntry.totalSales += r.finalSales;
        }
      }
    }

    const categories = Array.from(catMap.values()).sort((a, b) => b.totalSales - a.totalSales);
    const spus = Array.from(spuMap.values()).sort((a, b) => b.totalSales - a.totalSales);

    return { categories, spus };
  }, [analysisMode, effectivePeriods, allRecords]);

  // Single Period Fallback State
  const effectiveSingleDateRange = useMemo<[string, string]>(() => {
    if (singlePreset === 'custom') return singleCustomRange;
    if (singlePreset === 'all') return ['', ''];
    const maxD = new Date(availablePeriodsByGranularity.maxDate);
    if (singlePreset === 'last7d') {
      const minD = new Date(maxD);
      minD.setDate(minD.getDate() - 6);
      return [minD.toISOString().substring(0, 10), availablePeriodsByGranularity.maxDate];
    }
    if (singlePreset === 'last30d') {
      const minD = new Date(maxD);
      minD.setDate(minD.getDate() - 29);
      return [minD.toISOString().substring(0, 10), availablePeriodsByGranularity.maxDate];
    }
    if (singlePreset === 'thisMonth') {
      const ym = availablePeriodsByGranularity.maxDate.substring(0, 7);
      return [`${ym}-01`, availablePeriodsByGranularity.maxDate];
    }
    if (singlePreset === 'lastMonth') {
      const parts = availablePeriodsByGranularity.maxDate.substring(0, 7).split('-');
      const y = parseInt(parts[0], 10);
      const m = parseInt(parts[1], 10);
      const prevY = m === 1 ? y - 1 : y;
      const prevM = m === 1 ? 12 : m - 1;
      const prevYm = `${prevY}-${String(prevM).padStart(2, '0')}`;
      return [`${prevYm}-01`, `${prevYm}-31`];
    }
    if (singlePreset === 'thisYear') {
      const y = availablePeriodsByGranularity.maxDate.substring(0, 4);
      return [`${y}-01-01`, availablePeriodsByGranularity.maxDate];
    }
    return ['', ''];
  }, [singlePreset, singleCustomRange, availablePeriodsByGranularity.maxDate]);

  const singlePeriodStats = useMemo(() => {
    return filterAndAggregateSales(allRecords, {
      timeGranularity: 'month',
      selectedDateRange: effectiveSingleDateRange,
      productHierarchy: 'all',
      selectedProductType: 'ALL',
      selectedSpu: 'ALL',
      selectedOnlineSku: 'ALL',
      onlineSkuSearch: '',
      spuSearch: '',
      internalSkuSearch: '',
      globalSearch: '',
      primaryMetric: 'finalSales',
    });
  }, [allRecords, effectiveSingleDateRange]);

  // Deep Multi-Dimensional Analytics Model (Requirement 2 & Requirement 4)
  const deepAnalytics = useMemo<DeepPeriodAnalytics | null>(() => {
    if (analysisMode === 'singlePeriod') {
      const curRecs = singlePeriodStats.filteredRecords;
      return computeDeepPeriodAnalytics(curRecs, undefined, `单周期: ${effectiveSingleDateRange[0] || '起始'} 至 ${effectiveSingleDateRange[1] || '至今'}`);
    } else {
      if (effectivePeriods.length === 0) return null;
      const latestP = effectivePeriods[effectivePeriods.length - 1];
      const priorP = effectivePeriods.length > 1 ? effectivePeriods[effectivePeriods.length - 2] : undefined;

      const getRecs = (p?: { key: string; gran: 'week' | 'month' | 'quarter' | 'year' }) => {
        if (!p) return [];
        return allRecords.filter((r) =>
          p.gran === 'week'
            ? r.week === p.key
            : p.gran === 'quarter'
            ? r.quarter === p.key
            : p.gran === 'year'
            ? String(r.year) === p.key
            : r.month === p.key
        );
      };

      const curRecs = getRecs(latestP);
      const priorRecs = getRecs(priorP);
      const label = priorP ? `${latestP.label} (对比 ${priorP.label})` : latestP.label;
      return computeDeepPeriodAnalytics(curRecs, priorRecs, label);
    }
  }, [analysisMode, effectivePeriods, singlePeriodStats.filteredRecords, effectiveSingleDateRange, allRecords]);

  // Robust High-Fidelity Local Deterministic Report Generator (Requirement 2 & Requirement 5)
  const generateLocalDeterministicReport = (): string => {
    const isMulti = analysisMode !== 'singlePeriod';

    if (isMulti) {
      const pCount = multiPeriodMetrics.length;
      if (pCount === 0) return '### AI 诊断报告\n\n当前筛选周期内暂无充足数据供对比。请调整选择的时间范围。';

      const firstP = multiPeriodMetrics[0];
      const lastP = multiPeriodMetrics[pCount - 1];
      const overallGrowth = firstP.finalSales > 0 ? ((lastP.finalSales - firstP.finalSales) / firstP.finalSales) * 100 : 0;
      const overallQtyGrowth = firstP.salesQuantity > 0 ? ((lastP.salesQuantity - firstP.salesQuantity) / firstP.salesQuantity) * 100 : 0;
      const overallAspChange = lastP.averageSellingPrice - firstP.averageSellingPrice;
      const overallMarginChange = (lastP.basicGrossMargin - firstP.basicGrossMargin) * 100;

      // 1. Volume-Price Attribution Details
      const vpa = deepAnalytics?.volumePriceAttribution;
      const vpaSection = vpa
        ? `### 二、量价归因深度分解 (Volume vs Price Effect)
- **销售额净变动**: **${vpa.diffSales >= 0 ? '+' : ''}$${vpa.diffSales.toFixed(2)}** (较对比基期)
- **销量规模拉动效应 (Volume Effect)**: **${vpa.volumeEffect >= 0 ? '+' : ''}$${vpa.volumeEffect.toFixed(2)}** (${vpa.diffSales !== 0 ? ((vpa.volumeEffect / Math.abs(vpa.diffSales)) * 100).toFixed(1) : '0'}%)
- **单价溢价变动效应 (Price/ASP Effect)**: **${vpa.priceEffect >= 0 ? '+' : ''}$${vpa.priceEffect.toFixed(2)}** (${vpa.diffSales !== 0 ? ((vpa.priceEffect / Math.abs(vpa.diffSales)) * 100).toFixed(1) : '0'}%)
- **深度业务定性**: ${vpa.description}`
        : '';

      // 2. Price Tier Matrix
      const tiers = deepAnalytics?.priceTiers || [];
      let priceTierTable = '';
      if (tiers.length > 0) {
        priceTierTable = `### 三、价格带结构与动销贡献矩阵
| 价格带区间 | 战略定位 | SKU数 | 最终销量 (件) | 销量占比 | 最终销售额 ($) | 销售额占比 | 平均ASP | 基础毛利率 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
` + tiers.map((t) => `| **${t.priceRange}** | ${t.tierName} | ${t.skuCount} | ${t.salesQuantity.toLocaleString()} | ${(t.salesQtyShare * 100).toFixed(1)}% | $${t.finalSales.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} | **${(t.finalSalesShare * 100).toFixed(1)}%** | $${t.asp.toFixed(2)} | **${(t.basicGrossMargin * 100).toFixed(1)}%** |`).join('\n') + `\n
> **价格带透视**: 全店营收主要由 **${tiers.reduce((max, cur) => cur.finalSales > (max?.finalSales || 0) ? cur : max, tiers[0])?.tierName || '主力价格带'}** 贡献，高毛利率护城河主要位于 **${tiers.slice().sort((a, b) => b.basicGrossMargin - a.basicGrossMargin)[0]?.tierName || '高客单价格带'}**。`;
      }

      // 3. Pareto 80/20 & Concentration Risk
      const pareto = deepAnalytics?.paretoAnalysis;
      let paretoSection = '';
      if (pareto) {
        paretoSection = `### 四、帕累托 20/80 集中度与单品脆弱度评估
- **Top 1 爆款单品**: **${pareto.top1Sku.sku}** (${pareto.top1Sku.spu}) 独占全店 **${(pareto.top1Sku.salesShare * 100).toFixed(1)}%** 销售额与 **${(pareto.top1Sku.profitShare * 100).toFixed(1)}%** 毛利额。
- **Top 3 主力集中度**: 累计贡献销售额 **$${pareto.top3Skus.sales.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}**，占比 **${(pareto.top3Skus.salesShare * 100).toFixed(1)}%**。
- **头部 20% SKU (共 ${pareto.top20PctSkus.count} 款)**: 贡献全店 **${(pareto.top20PctSkus.salesShare * 100).toFixed(1)}%** 销售额。
- **长尾/滞销 SKU 诊断**: 发现 **${pareto.longTailSkus.count}** 款长尾低动销 SKU，沉淀占用采购成本折合 **$${pareto.longTailSkus.capitalCostUSD.toFixed(2)}**。
- **店铺脆弱度判定**: **【${pareto.fragilityLevel === 'high' ? '高风险集中型 (脆弱度评分 ' + pareto.fragilityScore + '/100)' : pareto.fragilityLevel === 'medium' ? '中度集中型' : '稳健均衡型'}】**。${pareto.diagnosticNote}`;
      }

      // 4. Order Depth & Units per Order (Requirement 4)
      const depth = deepAnalytics?.orderDepth;
      let depthSection = '';
      if (depth) {
        depthSection = `### 五、订单深度与连带购买率剖析 (发货数量 vs 去重订单数)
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
        bcgSection = `### 六、品类量利四象限 (BCG Matrix) 战略定位
- **基准交叉线**: 全店 SKU 平均销量 **${Math.round(bcg.avgQty)} 件**，平均基础毛利率 **${(bcg.avgMargin * 100).toFixed(1)}%**
1. **🌟 明星款 (高销量 + 高毛利)**: ${bcg.stars.length > 0 ? bcg.stars.map((s) => `【${s.sku}】(销量 ${s.qty}件, 毛利率 ${(s.margin * 100).toFixed(1)}%)`).join('、') : '暂无典型明星品'} ➔ **行动指引**: 倾斜 70% 广告预算，顶格锁定 Buy Box，优先空运/海快保供。
2. **🐮 金牛款 (高销量 + 低毛利)**: ${bcg.cashCows.length > 0 ? bcg.cashCows.map((s) => `【${s.sku}】(销量 ${s.qty}件, 毛利率 ${(s.margin * 100).toFixed(1)}%)`).join('、') : '暂无金牛品'} ➔ **行动指引**: 维持大盘流量入口地位，压缩头程慢船成本，禁止全店无差别高额优惠券。
3. **❓ 问号/潜力款 (低销量 + 高毛利)**: ${bcg.questionMarks.length > 0 ? bcg.questionMarks.map((s) => `【${s.sku}】(销量 ${s.qty}件, 毛利率 ${(s.margin * 100).toFixed(1)}%)`).join('、') : '暂无问号品'} ➔ **行动指引**: Listing A+ 视觉重塑，测试 Sponsored Products 宽泛词引流，提高曝光转化。
4. **🐕 瘦狗/淘汰款 (低销量 + 低毛利)**: ${bcg.dogs.length > 0 ? bcg.dogs.map((s) => `【${s.sku}】(销量 ${s.qty}件, 毛利率 ${(s.margin * 100).toFixed(1)}%)`).join('、') : '暂无瘦狗品'} ➔ **行动指引**: 停止付费广告推广，适度降价清库存出清，释放 WFS 仓储库容。`;
      }

      // 6. Exchange Rate Sensitivity
      const fx = deepAnalytics?.exchangeRateSensitivity;
      let fxSection = '';
      if (fx) {
        fxSection = `### 七、汇率成本穿透与利润安全边际压力测试
- **当期执行基准汇率**: **${fx.currentAvgRate.toFixed(4)}** (采购成本统一以人民币折算为美金销售成本)
- **压力测试结论**: ${fx.sensitivitySummary}`;
      }

      // 7. Actionable Playbook
      const pb = deepAnalytics?.actionablePlaybook;
      const playbookSection = pb
        ? `### 八、针对性 Walmart 运营落地建议与后续行动措施
1. **价格与 Buy Box 防御策略**: ${pb.priceStrategy}
2. **WFS 仓储与安全库存覆盖**: ${pb.inventoryWfs}
3. **连带购买与客单价拓展**: ${pb.basketExpansion}
4. **尾部长尾 SKU 优化止血**: ${pb.longTailOptimization}
5. **Walmart Connect 广告预算精细化再分配**: ${pb.adBudgetAllocation}`
        : '';

      return `# Walmart US 多周期对比趋势深度 AI 运营诊断报告

**分析周期跨度**: ${multiPeriodMetrics.map((p) => p.label).join(' ➔ ')} (${pCount} 个连续周期对比)  
**诊断维度模式**: ${
        analysisMode === 'last3weeks'
          ? '近3周环比走势'
          : analysisMode === 'last3months'
          ? '近3个月环比走势'
          : analysisMode === 'last3quarters'
          ? '近3个季度走势'
          : analysisMode === 'last3years'
          ? '近3年跨年走势'
          : '多期对比'
      } · ${focusTheme === 'comprehensive' ? '全店综合健康度' : focusTheme === 'volume_price' ? '量额与客单价归因' : focusTheme === 'margin_action' ? '毛利与成本管控' : '品类结构演变'}  
**数据统计基准**: 订单最终销售额 = 实际发货数量 × 单价有效销售额 (finalSales) · 订单数依靠【订单号 + 线上商品SKU + 发货数量>0】联合判定

---

### 一、多周期整体销售趋势与核心结论
1. **全店销售总体走势**:
   - 从【${firstP.label}】的 **$${firstP.finalSales.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}** 变动至【${lastP.label}】的 **$${lastP.finalSales.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}**，区间累计销售额变动幅度为 **${overallGrowth >= 0 ? '+' : ''}${overallGrowth.toFixed(1)}%**。
   - 发货出库量由 **${firstP.salesQuantity.toLocaleString()} 件** 变动为 **${lastP.salesQuantity.toLocaleString()} 件** (${overallQtyGrowth >= 0 ? '+' : ''}${overallQtyGrowth.toFixed(1)}%)。
   - **大盘趋势定性**: ${
     overallGrowth > 5
       ? '店铺整体呈现强劲向上的扩张势头，主要周期销量与销售额保持健康正向共振。'
       : overallGrowth < -5
       ? '店铺销售面临阶段性收缩承压，销售额与销量出现持续下探，亟需聚焦品类驱动力与主力爆款动销。'
       : '全店整体销售表现平稳，进入存量盘整期，核心关注毛利率与客单价结构提升。'
   }

${multiPeriodMetrics
  .map(
    (m, i) =>
      `• **${m.label}**:
   - 最终销售额: **$${m.finalSales.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}** ${i > 0 && m.salesGrowthFromPrev != null ? `(较上期 ${m.salesGrowthFromPrev >= 0 ? '+' : ''}${(m.salesGrowthFromPrev * 100).toFixed(1)}%)` : '(基准起点)'}
   - 出库销售量: **${m.salesQuantity.toLocaleString()} 件** ${i > 0 && m.qtyGrowthFromPrev != null ? `(较上期 ${m.qtyGrowthFromPrev >= 0 ? '+' : ''}${(m.qtyGrowthFromPrev * 100).toFixed(1)}%)` : ''}
   - 有效订单数: **${m.orderCount.toLocaleString()} 笔** (单均件数: ${(m.orderCount > 0 ? (m.salesQuantity / m.orderCount).toFixed(2) : '1.00')} 件/单)
   - 平均售价 (ASP): **$${m.averageSellingPrice.toFixed(2)}** ${i > 0 && m.aspChangeFromPrev != null ? `(较上期 ${m.aspChangeFromPrev >= 0 ? '+' : ''}$${m.aspChangeFromPrev.toFixed(2)})` : ''}
   - 基础毛利率: **${(m.basicGrossMargin * 100).toFixed(1)}%** (基础毛利: $${m.basicGrossProfit.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})`
  )
  .join('\n\n')}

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
    } else {
      // Single period report with full deep dimensions
      const k = singlePeriodStats.kpis;
      const tc = singlePeriodStats.timeComparison;
      const vpa = deepAnalytics?.volumePriceAttribution;
      const tiers = deepAnalytics?.priceTiers || [];
      const pareto = deepAnalytics?.paretoAnalysis;
      const depth = deepAnalytics?.orderDepth;
      const bcg = deepAnalytics?.bcgMatrix;
      const fx = deepAnalytics?.exchangeRateSensitivity;
      const pb = deepAnalytics?.actionablePlaybook;

      return `# Walmart US 独立维度 AI 运营深度诊断报告

**分析范围**: ${effectiveSingleDateRange[0] || effectiveSingleDateRange[1] ? `${effectiveSingleDateRange[0] || '起始'} 至 ${effectiveSingleDateRange[1] || '至今'}` : '全部历史记录'}  
**核心核算指标**: 最终销售额 $${k.finalSales.toFixed(2)} | 发货销量 ${k.salesQuantity.toLocaleString()} 件 | 订单数 ${k.orderCount.toLocaleString()} 笔 | 基础毛利率 ${(k.basicGrossMargin * 100).toFixed(1)}% | ASP $${k.averageSellingPrice.toFixed(2)}  
**数据统一口径**: 订单最终销售额 = 实际发货数量 × 商品单价 · 订单数依靠【订单号 + 线上商品SKU + 发货数量>0】联合判定

---

### 一、整体销售表现概括
- 本分析期内有效销售额为 **$${k.finalSales.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}**，实际出库发货数量为 **${k.salesQuantity.toLocaleString()} 件**，完成有效订单 **${k.orderCount.toLocaleString()} 笔**。
- 平均销售单价 (ASP) 为 **$${k.averageSellingPrice.toFixed(2)}**，全店基础毛利率达到 **${(k.basicGrossMargin * 100).toFixed(1)}%**，实现毛利总额 **$${k.basicGrossProfit.toFixed(2)}**。
${tc?.priorSales ? `- 较上一周期销售额变动: ${(tc.momSalesChange != null ? (tc.momSalesChange * 100).toFixed(1) + '%' : '持平')}，销量变动: ${(tc.momQtyChange != null ? (tc.momQtyChange * 100).toFixed(1) + '%' : '持平')}。` : ''}

---

${vpa ? `### 二、量价归因深度分解 (Volume vs Price Effect)
- **销售额变动**: **${vpa.diffSales >= 0 ? '+' : ''}$${vpa.diffSales.toFixed(2)}**
- **销量规模效应 (Volume Effect)**: **${vpa.volumeEffect >= 0 ? '+' : ''}$${vpa.volumeEffect.toFixed(2)}** (${vpa.diffSales !== 0 ? ((vpa.volumeEffect / Math.abs(vpa.diffSales)) * 100).toFixed(1) : '0'}%)
- **单价溢价效应 (Price Effect)**: **${vpa.priceEffect >= 0 ? '+' : ''}$${vpa.priceEffect.toFixed(2)}** (${vpa.diffSales !== 0 ? ((vpa.priceEffect / Math.abs(vpa.diffSales)) * 100).toFixed(1) : '0'}%)
- **定性研判**: ${vpa.description}` : ''}

---

${tiers.length > 0 ? `### 三、价格带结构与动销矩阵
| 价格带区间 | 战略定位 | SKU数 | 最终销量 (件) | 销量占比 | 最终销售额 ($) | 销售额占比 | 平均ASP | 基础毛利率 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
` + tiers.map((t) => `| **${t.priceRange}** | ${t.tierName} | ${t.skuCount} | ${t.salesQuantity.toLocaleString()} | ${(t.salesQtyShare * 100).toFixed(1)}% | $${t.finalSales.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} | **${(t.finalSalesShare * 100).toFixed(1)}%** | $${t.asp.toFixed(2)} | **${(t.basicGrossMargin * 100).toFixed(1)}%** |`).join('\n') : ''}

---

${pareto ? `### 四、帕累托 20/80 集中度与单爆款脆弱度评估
- **Top 1 爆款单品**: **${pareto.top1Sku.sku}** (${pareto.top1Sku.spu}) 独占全店 **${(pareto.top1Sku.salesShare * 100).toFixed(1)}%** 销售额与 **${(pareto.top1Sku.profitShare * 100).toFixed(1)}%** 毛利额。
- **Top 3 主力集中度**: 累计贡献销售额 **$${pareto.top3Skus.sales.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}**，占比 **${(pareto.top3Skus.salesShare * 100).toFixed(1)}%**。
- **长尾/滞销 SKU**: 发现 **${pareto.longTailSkus.count}** 款长尾低动销 SKU，沉淀占用采购成本折合 **$${pareto.longTailSkus.capitalCostUSD.toFixed(2)}**。
- **脆弱度评分**: **【${pareto.fragilityScore}/100 - ${pareto.fragilityLevel === 'high' ? '高风险集中' : pareto.fragilityLevel === 'medium' ? '中度集中' : '稳健均衡'}】**。${pareto.diagnosticNote}` : ''}

---

${depth ? `### 五、订单深度与连带购买率 (发货数量 vs 去重订单数)
- **有效履约订单数**: **${depth.orderCount.toLocaleString()} 笔** (依靠【订单号 + 线上商品SKU + 发货数量>0】判定去重有效订单)
- **实际出库发货数量**: **${depth.salesQuantity.toLocaleString()} 件**
- **单均发货件数 (Units per Order)**: **${depth.unitsPerOrder.toFixed(2)} 件/单**
- **客单价 (AOV)**: **$${depth.aov.toFixed(2)}** vs **单件均价 (ASP)**: **$${depth.asp.toFixed(2)}**
- **连带深度研判**: ${depth.depthAssessment}` : ''}

---

${bcg ? `### 六、品类量利四象限 (BCG Matrix) 战略定位
- **明星款 (高销量+高毛利)**: ${bcg.stars.length > 0 ? bcg.stars.map((s) => `【${s.sku}】(销量 ${s.qty}件, 毛利 ${(s.margin * 100).toFixed(1)}%)`).join('、') : '暂无典型明星品'}
- **金牛款 (高销量+低毛利)**: ${bcg.cashCows.length > 0 ? bcg.cashCows.map((s) => `【${s.sku}】(销量 ${s.qty}件, 毛利 ${(s.margin * 100).toFixed(1)}%)`).join('、') : '暂无金牛品'}
- **问号款 (低销量+高毛利)**: ${bcg.questionMarks.length > 0 ? bcg.questionMarks.map((s) => `【${s.sku}】(销量 ${s.qty}件, 毛利 ${(s.margin * 100).toFixed(1)}%)`).join('、') : '暂无问号品'}
- **瘦狗款 (低销量+低毛利)**: ${bcg.dogs.length > 0 ? bcg.dogs.map((s) => `【${s.sku}】(销量 ${s.qty}件, 毛利 ${(s.margin * 100).toFixed(1)}%)`).join('、') : '暂无瘦狗品'}` : ''}

---

${fx ? `### 七、汇率成本穿透与利润安全边际压力测试
- **执行基准汇率**: **${fx.currentAvgRate.toFixed(4)}**
- **压力测试**: ${fx.sensitivitySummary}` : ''}

---

${pb ? `### 八、针对性 Walmart 运营落地建议与后续行动措施
1. **价格与 Buy Box 防御**: ${pb.priceStrategy}
2. **WFS 仓储覆盖与库存**: ${pb.inventoryWfs}
3. **连带购买与客单价拓展**: ${pb.basketExpansion}
4. **长尾 SKU 止血汰换**: ${pb.longTailOptimization}
5. **广告预算再分配**: ${pb.adBudgetAllocation}` : ''}`;
    }
  };

  // Handle calling the AI Diagnosis API with full multi-period context (Requirement 4 & Requirement 5)
  const handleGenerateDiagnosis = async () => {
    setLoading(true);
    setIsOfflineEngine(false);

    const isMulti = analysisMode !== 'singlePeriod';

    const themePromptMap = {
      comprehensive: '全店整体经营与大盘健康度综合诊断（含销量、销售额、基础毛利率及产品矩阵）',
      merchandising: '产品品类结构与SPU/SKU多维表现（主力爆款驱动力、产品梯队健康度及尾部汰换）',
      volume_price: '量额变动与客单价(ASP)异动溯源（深入拆解销量驱动与客单价驱动，结合折扣影响）',
      margin_action: '毛利风险与经营优化建议（从成本管控、定价策略、WFS备货建议及产品线升级给出落地方案）',
    };

    const payload = isMulti
      ? {
          analysisContext: `Walmart US 多周期对比趋势深度运营诊断 - ${themePromptMap[focusTheme]}`,
          mode: 'multiPeriod',
          preset: analysisMode,
          periods: multiPeriodMetrics.map((p) => ({
            label: p.label,
            periodKey: p.periodKey,
            finalSales: `$${p.finalSales.toFixed(2)}`,
            salesQuantity: p.salesQuantity,
            asp: `$${p.averageSellingPrice.toFixed(2)}`,
            grossMargin: `${(p.basicGrossMargin * 100).toFixed(1)}%`,
            grossProfit: `$${p.basicGrossProfit.toFixed(2)}`,
            salesGrowthFromPrev: p.salesGrowthFromPrev != null ? `${(p.salesGrowthFromPrev * 100).toFixed(1)}%` : '基期',
            qtyGrowthFromPrev: p.qtyGrowthFromPrev != null ? `${(p.qtyGrowthFromPrev * 100).toFixed(1)}%` : '基期',
            aspChangeFromPrev: p.aspChangeFromPrev != null ? `$${p.aspChangeFromPrev.toFixed(2)}` : '基期',
            marginChangeFromPrev: p.marginChangeFromPrev != null ? `${p.marginChangeFromPrev.toFixed(1)}%` : '基期',
          })),
          topCategories: multiPeriodBreakdowns.categories.slice(0, 5).map((c) => ({
            category: c.category,
            totalSales: `$${c.totalSales.toFixed(2)}`,
            periodDistribution: c.periodSales,
          })),
          topSpus: multiPeriodBreakdowns.spus.slice(0, 6).map((s) => ({
            spu: s.spu,
            category: s.category,
            totalSales: `$${s.totalSales.toFixed(2)}`,
            periodDistribution: s.periodSales,
          })),
          selectedFilters: {
            timeRange: multiPeriodMetrics.map((m) => m.label).join(' vs '),
            focusTheme: themePromptMap[focusTheme],
          },
          deepAnalytics,
        }
      : {
          analysisContext: `Walmart US 单周期深度经营诊断 - ${themePromptMap[focusTheme]}`,
          mode: 'singlePeriod',
          kpis: singlePeriodStats.kpis,
          timeComparison: singlePeriodStats.timeComparison,
          topGainers: singlePeriodStats.aggregatedBySku.slice(0, 5),
          topDecliners: singlePeriodStats.aggregatedBySku.slice(-5).reverse(),
          productTypes: singlePeriodStats.aggregatedByProductType,
          selectedFilters: {
            timeRange: effectiveSingleDateRange[0] || effectiveSingleDateRange[1]
              ? `${effectiveSingleDateRange[0] || '起始'} 至 ${effectiveSingleDateRange[1] || '至今'}`
              : '全部历史期间',
            focusTheme: themePromptMap[focusTheme],
          },
          deepAnalytics,
        };

    try {
      const resp = await fetch('/api/ai-analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!resp.ok) {
        // Trigger seamless high-fidelity deterministic engine fallback (Requirement 5)
        console.warn(`Server responded with ${resp.status}, triggering local intelligent engine`);
        const localReport = generateLocalDeterministicReport();
        setReport(localReport);
        setIsOfflineEngine(true);
        return;
      }

      const data = await resp.json();
      if (data.report) {
        setReport(data.report);
        setIsOfflineEngine(data.isFallback === true);
      } else {
        const localReport = generateLocalDeterministicReport();
        setReport(localReport);
        setIsOfflineEngine(true);
      }
    } catch (err: any) {
      console.warn('Network or service fluctuation encountered, seamlessly using local engine:', err);
      // High fidelity deterministic engine fallback guarantees uninterrupted user experience!
      const localReport = generateLocalDeterministicReport();
      setReport(localReport);
      setIsOfflineEngine(true);
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = () => {
    navigator.clipboard.writeText(report);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownload = () => {
    exportAiReportAsMarkdown(report, `Walmart_销售AI诊断报告_${analysisMode}`);
  };

  // Structured extraction for quick section switching
  const extractedSections = useMemo(() => {
    if (!report) return { takeaways: '', details: '', causes: '', actions: '' };
    const text = report;
    const findPart = (keywords: string[]) => {
      const lines = text.split('\n');
      let recording = false;
      const output: string[] = [];
      for (const line of lines) {
        if (keywords.some((k) => line.includes(k))) {
          recording = true;
          output.push(line);
          continue;
        }
        if (recording) {
          if (
            line.startsWith('一、') ||
            line.startsWith('二、') ||
            line.startsWith('三、') ||
            line.startsWith('四、') ||
            line.startsWith('五、') ||
            line.startsWith('六、') ||
            line.startsWith('### ')
          ) {
            if (!keywords.some((k) => line.includes(k))) {
              break;
            }
          }
          output.push(line);
        }
      }
      return output.join('\n').trim();
    };

    return {
      takeaways: findPart(['整体销售', '概括', '结论', '核心重点', '趋势']),
      details: findPart(['维度异动', '剖析', 'ASP', '毛利拆解', '指标']),
      causes: findPart(['品类与主力', '归因', '深层原因', '假说', '结构']),
      actions: findPart(['建议', '落地方案', '行动', '库存', '价格', '措施']),
    };
  }, [report]);

  return (
    <div className="space-y-6 animate-fadeIn">
      {/* 1. Header with Dedicated Multi-Period Dimension Controls (Requirement 4) */}
      <div className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-3 border-b border-slate-100">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-xs">
              <Sparkles className="w-5 h-5 text-amber-300" />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <h2 className="text-base font-bold text-slate-900">Walmart 销售 AI 运营分析</h2>
                <span className="text-xs px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 font-mono font-semibold">
                  多周期对比与深度诊断
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                支持近三周、近三个月、近三个季度及近三年多维度销售走势、原因归因与落地建议深度比对
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-2">
            <button
              onClick={handleGenerateDiagnosis}
              disabled={loading}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-semibold text-xs shadow-xs cursor-pointer flex items-center space-x-2 transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>
                {loading
                  ? 'AI 正在深度交叉比对诊断中...'
                  : report
                  ? '重新生成 AI 诊断'
                  : '生成多周期对比深度 AI 诊断'}
              </span>
            </button>
          </div>
        </div>

        {/* Multi-Period Comparison Presets (Requirement 4) */}
        <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 space-y-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center space-x-1.5 font-bold text-slate-800">
              <Layers className="w-4 h-4 text-blue-600" />
              <span>对比分析维度预设:</span>
            </div>
            <span className="text-[11px] text-slate-500">
              当前比对跨度: {effectivePeriods.map((p) => p.label).join(' ➔ ') || '请选择分析周期'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: 'last3weeks', label: '🗓️ 近三周趋势对比 (自然周)' },
                { id: 'last3months', label: '📅 近三个月趋势对比 (月度)' },
                { id: 'last3quarters', label: '📊 近三个季度对比 (季度)' },
                { id: 'last3years', label: '📈 近三年跨年对比 (年度)' },
                { id: 'singlePeriod', label: '🔍 单周期聚焦诊断' },
                { id: 'customMulti', label: '⚙️ 自定义多期对比' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                onClick={() => setAnalysisMode(item.id)}
                className={`px-3 py-1.5 rounded-lg font-medium cursor-pointer transition-all ${
                  analysisMode === item.id
                    ? 'bg-blue-600 text-white font-semibold shadow-xs'
                    : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {/* Custom multi-period selector */}
          {analysisMode === 'customMulti' && (
            <div className="pt-2 border-t border-slate-200 flex flex-wrap items-center gap-3">
              <div className="flex items-center space-x-1.5">
                <span className="text-slate-600 font-medium">选择粒度:</span>
                <select
                  value={customGranularity}
                  onChange={(e) => {
                    setCustomGranularity(e.target.value as any);
                    setCustomSelectedPeriods([]);
                  }}
                  className="bg-white border border-slate-300 rounded px-2 py-1 text-slate-800 font-bold focus:outline-none"
                >
                  <option value="month">月度 (Month)</option>
                  <option value="quarter">季度 (Quarter)</option>
                  <option value="week">自然周 (Week)</option>
                  <option value="year">年度 (Year)</option>
                </select>
              </div>

              <div className="flex items-center space-x-1.5 overflow-x-auto">
                <span className="text-slate-600 font-medium">选择周期:</span>
                {availablePeriodsByGranularity[
                  customGranularity === 'week' ? 'weeks' : customGranularity === 'quarter' ? 'quarters' : customGranularity === 'year' ? 'years' : 'months'
                ].map((p) => {
                  const isChecked = customSelectedPeriods.includes(p.key);
                  return (
                    <button
                      key={p.key}
                      onClick={() => {
                        if (isChecked) {
                          setCustomSelectedPeriods(customSelectedPeriods.filter((k) => k !== p.key));
                        } else {
                          setCustomSelectedPeriods([...customSelectedPeriods, p.key]);
                        }
                      }}
                      className={`px-2 py-0.5 rounded text-[11px] font-mono border cursor-pointer ${
                        isChecked
                          ? 'bg-blue-600 text-white border-blue-600 font-bold'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {p.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Single period controls */}
          {analysisMode === 'singlePeriod' && (
            <div className="pt-2 border-t border-slate-200 flex flex-wrap items-center gap-2">
              <span className="text-slate-600 font-medium">单期范围:</span>
              {(
                [
                  { id: 'last7d', label: '近7天' },
                  { id: 'last30d', label: '近30天' },
                  { id: 'thisMonth', label: '本月' },
                  { id: 'lastMonth', label: '上月' },
                  { id: 'thisYear', label: '今年' },
                  { id: 'all', label: '全部' },
                  { id: 'custom', label: '自定义日期' },
                ] as const
              ).map((p) => (
                <button
                  key={p.id}
                  onClick={() => setSinglePreset(p.id)}
                  className={`px-2 py-1 rounded text-[11px] font-medium cursor-pointer ${
                    singlePreset === p.id ? 'bg-blue-600 text-white font-bold' : 'bg-white text-slate-700 border border-slate-200'
                  }`}
                >
                  {p.label}
                </button>
              ))}

              {singlePreset === 'custom' && (
                <div className="flex items-center space-x-1">
                  <input
                    type="date"
                    value={singleCustomRange[0]}
                    onChange={(e) => setSingleCustomRange([e.target.value, singleCustomRange[1]])}
                    className="bg-white border border-slate-300 rounded px-1.5 py-0.5 text-xs text-slate-700"
                  />
                  <span>-</span>
                  <input
                    type="date"
                    value={singleCustomRange[1]}
                    onChange={(e) => setSingleCustomRange([singleCustomRange[0], e.target.value])}
                    className="bg-white border border-slate-300 rounded px-1.5 py-0.5 text-xs text-slate-700"
                  />
                </div>
              )}
            </div>
          )}
        </div>

        {/* Diagnosis Focus Theme Switcher */}
        <div className="flex items-center space-x-2 pt-1 text-xs">
          <span className="text-slate-500 font-medium">诊断侧重点:</span>
          <div className="inline-flex rounded-lg bg-slate-100 p-0.5 border border-slate-200">
            {(
              [
                { id: 'comprehensive', label: '全店综合健康度' },
                { id: 'merchandising', label: '品类与产品结构' },
                { id: 'volume_price', label: '量额与客单价归因' },
                { id: 'margin_action', label: '毛利风险与落地建议' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                onClick={() => setFocusTheme(t.id)}
                className={`px-3 py-1 rounded-md transition-colors cursor-pointer ${
                  focusTheme === t.id
                    ? 'bg-white text-blue-700 font-bold shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* 2. MULTI-PERIOD COMPARISON SUMMARY CARDS (Side-by-side trajectory metrics) */}
      {analysisMode !== 'singlePeriod' && multiPeriodMetrics.length > 0 && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold text-slate-800 flex items-center space-x-1.5">
              <TrendingUp className="w-4 h-4 text-emerald-600" />
              <span>多周期核心指标横向走势对比表 ({multiPeriodMetrics.length} 个周期)</span>
            </h3>
            <span className="text-[11px] text-slate-500">
              绿色表示增长/改善，红色表示下滑/承压
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {multiPeriodMetrics.map((p, idx) => (
              <div
                key={p.periodKey}
                className={`bg-white border rounded-xl p-4 shadow-xs relative transition-all ${
                  idx === multiPeriodMetrics.length - 1
                    ? 'border-blue-400 ring-2 ring-blue-50 bg-blue-50/20'
                    : 'border-slate-200'
                }`}
              >
                <div className="flex items-center justify-between pb-2 mb-3 border-b border-slate-100">
                  <div className="font-bold text-slate-900 text-sm flex items-center space-x-1.5">
                    <span className="w-5 h-5 rounded-full bg-slate-100 text-slate-700 font-mono text-center leading-5 text-[11px] font-bold">
                      {idx + 1}
                    </span>
                    <span>{p.label}</span>
                  </div>
                  {idx === multiPeriodMetrics.length - 1 && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-100 text-blue-800 font-bold">
                      最新周期
                    </span>
                  )}
                </div>

                <div className="space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">最终销售额:</span>
                    <div className="text-right">
                      <span className="font-bold text-slate-900 font-mono">
                        ${p.finalSales.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </span>
                      {p.salesGrowthFromPrev != null && (
                        <span
                          className={`ml-1.5 font-mono text-[10px] font-bold ${
                            p.salesGrowthFromPrev >= 0 ? 'text-emerald-700' : 'text-rose-700'
                          }`}
                        >
                          {p.salesGrowthFromPrev >= 0 ? '↑+' : '↓'}
                          {(p.salesGrowthFromPrev * 100).toFixed(1)}%
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">发货出库量:</span>
                    <div className="text-right">
                      <span className="font-mono text-slate-800 font-semibold">{p.salesQuantity.toLocaleString()} 件</span>
                      {p.qtyGrowthFromPrev != null && (
                        <span
                          className={`ml-1.5 font-mono text-[10px] font-bold ${
                            p.qtyGrowthFromPrev >= 0 ? 'text-emerald-700' : 'text-rose-700'
                          }`}
                        >
                          {p.qtyGrowthFromPrev >= 0 ? '↑+' : '↓'}
                          {(p.qtyGrowthFromPrev * 100).toFixed(1)}%
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">平均售价 (ASP):</span>
                    <div className="text-right">
                      <span className="font-mono font-bold text-amber-800">${p.averageSellingPrice.toFixed(2)}</span>
                      {p.aspChangeFromPrev != null && (
                        <span
                          className={`ml-1.5 font-mono text-[10px] ${
                            p.aspChangeFromPrev >= 0 ? 'text-emerald-700' : 'text-rose-700'
                          }`}
                        >
                          {p.aspChangeFromPrev >= 0 ? '+' : ''}${p.aspChangeFromPrev.toFixed(2)}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">基础毛利率:</span>
                    <div className="text-right">
                      <span className="font-mono font-bold text-emerald-700">{(p.basicGrossMargin * 100).toFixed(1)}%</span>
                      {p.marginChangeFromPrev != null && (
                        <span
                          className={`ml-1.5 font-mono text-[10px] ${
                            p.marginChangeFromPrev >= 0 ? 'text-emerald-700' : 'text-rose-700'
                          }`}
                        >
                          {p.marginChangeFromPrev >= 0 ? '+' : ''}{p.marginChangeFromPrev.toFixed(1)}%
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-1 border-t border-slate-100 text-[11px] text-slate-400">
                    <span>订单数: {p.orderCount} 笔</span>
                    <span>动销SKU: {p.uniqueSkus} 个</span>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Multi-Period Category & SPU Trajectory Overview */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Category Trajectory */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs space-y-3">
              <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                <h4 className="text-xs font-bold text-slate-900 flex items-center space-x-1.5">
                  <Tag className="w-3.5 h-3.5 text-indigo-600" />
                  <span>品类跨周期销售额分布</span>
                </h4>
                <span className="text-[11px] text-slate-400">共 {multiPeriodBreakdowns.categories.length} 个类别</span>
              </div>

              <div className="space-y-2 text-xs">
                {multiPeriodBreakdowns.categories.slice(0, 4).map((c) => (
                  <div key={c.category} className="p-2.5 rounded-lg bg-slate-50 border border-slate-100 space-y-1">
                    <div className="flex items-center justify-between font-semibold text-slate-800">
                      <span>{c.category}</span>
                      <span className="font-mono text-slate-900 font-bold">${c.totalSales.toFixed(2)}</span>
                    </div>
                    <div className="flex items-center space-x-2 text-[10px] text-slate-500 font-mono">
                      {effectivePeriods.map((p) => (
                        <span key={p.key} className="bg-white px-1.5 py-0.5 rounded border border-slate-200">
                          {p.label}: ${(c.periodSales[p.key] || 0).toFixed(0)}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* SPU Trajectory */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs space-y-3">
              <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                <h4 className="text-xs font-bold text-slate-900 flex items-center space-x-1.5">
                  <Box className="w-3.5 h-3.5 text-emerald-600" />
                  <span>核心主力 SPU 跨周期表现</span>
                </h4>
                <span className="text-[11px] text-slate-400">共 {multiPeriodBreakdowns.spus.length} 款 SPU</span>
              </div>

              <div className="space-y-2 text-xs">
                {multiPeriodBreakdowns.spus.slice(0, 4).map((s) => (
                  <div key={s.spu} className="p-2.5 rounded-lg bg-slate-50 border border-slate-100 space-y-1">
                    <div className="flex items-center justify-between font-semibold text-slate-800">
                      <span className="font-mono text-blue-700">{s.spu}</span>
                      <span className="font-mono text-slate-900 font-bold">${s.totalSales.toFixed(2)}</span>
                    </div>
                    <div className="flex items-center space-x-2 text-[10px] text-slate-500 font-mono">
                      {effectivePeriods.map((p) => (
                        <span key={p.key} className="bg-white px-1.5 py-0.5 rounded border border-slate-200">
                          {p.label}: ${(s.periodSales[p.key] || 0).toFixed(0)}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 2.5 DEEP QUANTITATIVE INTELLIGENCE VISUAL DASHBOARD (Requirement 2 & Requirement 4) */}
      {deepAnalytics && (
        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-150">
            <div className="flex items-center space-x-2.5">
              <div className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center font-bold">
                <BarChart2 className="w-4.5 h-4.5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900 flex items-center space-x-2">
                  <span>多维深层经营量化透视</span>
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 font-mono font-semibold border border-indigo-200">
                    深度量化模型
                  </span>
                </h3>
                <p className="text-xs text-slate-500">
                  突破表层数字复述 · 涵盖价量杜邦拆解、价格带矩阵、订单深度/连带率、80/20脆弱度、BCG四象限与汇率敏感度
                </p>
              </div>
            </div>

            {/* Sub-tabs for the 6 Deep Dimensions */}
            <div className="flex items-center flex-wrap gap-1 bg-slate-100 p-1 rounded-xl text-xs">
              <button
                onClick={() => setDeepDimensionTab('attribution')}
                className={`px-2.5 py-1 rounded-lg font-medium cursor-pointer transition-all ${
                  deepDimensionTab === 'attribution'
                    ? 'bg-white text-indigo-700 font-bold shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                📈 价量归因拆解
              </button>
              <button
                onClick={() => setDeepDimensionTab('priceTiers')}
                className={`px-2.5 py-1 rounded-lg font-medium cursor-pointer transition-all ${
                  deepDimensionTab === 'priceTiers'
                    ? 'bg-white text-indigo-700 font-bold shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                🏷️ 价格带渗透矩阵
              </button>
              <button
                onClick={() => setDeepDimensionTab('orderDepth')}
                className={`px-2.5 py-1 rounded-lg font-medium cursor-pointer transition-all ${
                  deepDimensionTab === 'orderDepth'
                    ? 'bg-white text-indigo-700 font-bold shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                🛒 订单深度与连带率
              </button>
              <button
                onClick={() => setDeepDimensionTab('pareto')}
                className={`px-2.5 py-1 rounded-lg font-medium cursor-pointer transition-all ${
                  deepDimensionTab === 'pareto'
                    ? 'bg-white text-indigo-700 font-bold shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                ⚖️ 80/20集中度与脆弱度
              </button>
              <button
                onClick={() => setDeepDimensionTab('bcg')}
                className={`px-2.5 py-1 rounded-lg font-medium cursor-pointer transition-all ${
                  deepDimensionTab === 'bcg'
                    ? 'bg-white text-indigo-700 font-bold shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                🧭 BCG 量利四象限
              </button>
              <button
                onClick={() => setDeepDimensionTab('fx')}
                className={`px-2.5 py-1 rounded-lg font-medium cursor-pointer transition-all ${
                  deepDimensionTab === 'fx'
                    ? 'bg-white text-indigo-700 font-bold shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                💱 汇率成本压力测试
              </button>
            </div>
          </div>

          {/* Tab 1: Volume vs Price Attribution */}
          {deepDimensionTab === 'attribution' && (
            <div className="space-y-3 animate-fadeIn text-xs">
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-slate-500 font-medium">销售额净变动</div>
                  <div className="text-lg font-bold font-mono text-slate-900 mt-1">
                    {deepAnalytics.volumePriceAttribution.diffSales >= 0 ? '+' : ''}$
                    {deepAnalytics.volumePriceAttribution.diffSales.toFixed(2)}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-1">
                    相比前一对比基期
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-blue-50/60 border border-blue-200">
                  <div className="text-blue-700 font-medium flex items-center justify-between">
                    <span>销量规模拉动效应 (Volume Effect)</span>
                    <span className="font-mono text-[10px] font-bold">
                      {deepAnalytics.volumePriceAttribution.volumeEffectPct.toFixed(1)}%
                    </span>
                  </div>
                  <div className="text-lg font-bold font-mono text-blue-900 mt-1">
                    {deepAnalytics.volumePriceAttribution.volumeEffect >= 0 ? '+' : ''}$
                    {deepAnalytics.volumePriceAttribution.volumeEffect.toFixed(2)}
                  </div>
                  <div className="text-[11px] text-blue-600 mt-1">
                    (Q1 - Q0) × P0 贡献额
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-indigo-50/60 border border-indigo-200">
                  <div className="text-indigo-700 font-medium flex items-center justify-between">
                    <span>单价调整拉动效应 (Price Effect)</span>
                    <span className="font-mono text-[10px] font-bold">
                      {deepAnalytics.volumePriceAttribution.priceEffectPct.toFixed(1)}%
                    </span>
                  </div>
                  <div className="text-lg font-bold font-mono text-indigo-900 mt-1">
                    {deepAnalytics.volumePriceAttribution.priceEffect >= 0 ? '+' : ''}$
                    {deepAnalytics.volumePriceAttribution.priceEffect.toFixed(2)}
                  </div>
                  <div className="text-[11px] text-indigo-600 mt-1">
                    (P1 - P0) × Q1 贡献额
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-slate-500 font-medium">驱动力性质判定</div>
                  <div className="mt-1">
                    <span className="inline-block px-2.5 py-1 rounded-lg font-bold text-xs bg-indigo-100 text-indigo-800 border border-indigo-200">
                      {deepAnalytics.volumePriceAttribution.attributionType === 'volume_driven'
                        ? '🚀 纯销量规模驱动型'
                        : deepAnalytics.volumePriceAttribution.attributionType === 'price_driven'
                        ? '💎 客单价溢价驱动型'
                        : deepAnalytics.volumePriceAttribution.attributionType === 'price_cut_for_volume'
                        ? '⚠️ 以价换量 (降价侵蚀利润)'
                        : deepAnalytics.volumePriceAttribution.attributionType === 'price_hike_hedging'
                        ? '🛡️ 提价对冲销量缩减'
                        : '⚖️ 量价均衡驱动'}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1">
                    定量拆解增长本质
                  </div>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-slate-700 leading-relaxed">
                <strong>商业归因诊断：</strong>
                {deepAnalytics.volumePriceAttribution.description}
              </div>
            </div>
          )}

          {/* Tab 2: Price Tiers */}
          {deepDimensionTab === 'priceTiers' && (
            <div className="space-y-3 animate-fadeIn text-xs">
              <div className="overflow-x-auto">
                <table className="w-full text-left font-mono">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="py-2 px-3 font-semibold font-sans">价格区间</th>
                      <th className="py-2 px-3 font-semibold font-sans">战略角色定位</th>
                      <th className="py-2 px-3 font-semibold text-right">SKU数</th>
                      <th className="py-2 px-3 font-semibold text-right">最终销量 (件)</th>
                      <th className="py-2 px-3 font-semibold text-right">销量占比</th>
                      <th className="py-2 px-3 font-semibold text-right">最终销售额 ($)</th>
                      <th className="py-2 px-3 font-semibold text-right">销售额占比</th>
                      <th className="py-2 px-3 font-semibold text-right">平均ASP</th>
                      <th className="py-2 px-3 font-semibold text-right font-sans">基础毛利率</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-150">
                    {deepAnalytics.priceTiers.map((tier) => (
                      <tr key={tier.tierKey} className="hover:bg-slate-50">
                        <td className="py-2.5 px-3 font-bold text-slate-900">{tier.priceRange}</td>
                        <td className="py-2.5 px-3 font-sans">
                          <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-medium">
                            {tier.strategicRole}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right">{tier.skuCount}</td>
                        <td className="py-2.5 px-3 text-right text-slate-800">{tier.salesQuantity.toLocaleString()}</td>
                        <td className="py-2.5 px-3 text-right text-slate-500">{(tier.salesQtyShare * 100).toFixed(1)}%</td>
                        <td className="py-2.5 px-3 text-right font-bold text-blue-700">${tier.finalSales.toFixed(2)}</td>
                        <td className="py-2.5 px-3 text-right font-bold text-blue-900">{(tier.finalSalesShare * 100).toFixed(1)}%</td>
                        <td className="py-2.5 px-3 text-right text-amber-800">${tier.asp.toFixed(2)}</td>
                        <td className="py-2.5 px-3 text-right font-bold text-emerald-700">{(tier.basicGrossMargin * 100).toFixed(1)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Tab 3: Order Depth & Units per Order (Requirement 4) */}
          {deepDimensionTab === 'orderDepth' && (
            <div className="space-y-3 animate-fadeIn text-xs">
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-slate-500 font-medium">有效去重订单数</div>
                  <div className="text-xl font-bold font-mono text-blue-700 mt-1">
                    {deepAnalytics.orderDepth.orderCount.toLocaleString()} <span className="text-xs font-normal">单</span>
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1">
                    判定: 订单号 + 线上SKU + 发货数量&gt;0
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-slate-500 font-medium">出库最终销量</div>
                  <div className="text-xl font-bold font-mono text-slate-900 mt-1">
                    {deepAnalytics.orderDepth.salesQuantity.toLocaleString()} <span className="text-xs font-normal">件</span>
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1">
                    发货件数真实累加
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200">
                  <div className="text-amber-800 font-medium flex items-center justify-between">
                    <span>单均件数 / 连带率 (Units/Order)</span>
                    <span className="text-[10px] bg-amber-200/80 px-1 rounded font-bold font-mono">深度</span>
                  </div>
                  <div className="text-xl font-bold font-mono text-amber-900 mt-1">
                    {deepAnalytics.orderDepth.unitsPerOrder.toFixed(2)} <span className="text-xs font-normal">件/单</span>
                  </div>
                  <div className="text-[11px] text-amber-700 mt-1">
                    销量 ÷ 订单数
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-emerald-50/60 border border-emerald-200">
                  <div className="text-emerald-800 font-medium">客单价 AOV vs 件单价 ASP</div>
                  <div className="text-base font-bold font-mono text-emerald-900 mt-1">
                    ${deepAnalytics.orderDepth.aov.toFixed(2)} <span className="text-slate-400 font-normal">vs</span> ${deepAnalytics.orderDepth.asp.toFixed(2)}
                  </div>
                  <div className="text-[11px] text-emerald-700 mt-1">
                    剪刀差: +${(deepAnalytics.orderDepth.aov - deepAnalytics.orderDepth.asp).toFixed(2)}
                  </div>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-blue-50/50 border border-blue-200 text-slate-700 leading-relaxed">
                <strong>订单深度业务解读：</strong>
                {deepAnalytics.orderDepth.depthAssessment}
              </div>
            </div>
          )}

          {/* Tab 4: Pareto Analysis & Fragility */}
          {deepDimensionTab === 'pareto' && (
            <div className="space-y-3 animate-fadeIn text-xs">
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <div className="p-3 rounded-xl bg-rose-50/60 border border-rose-200">
                  <div className="text-rose-700 font-medium">Top 1 爆款集中度</div>
                  <div className="text-lg font-bold font-mono text-rose-900 mt-1 truncate">
                    {deepAnalytics.paretoAnalysis.top1Sku.sku}
                  </div>
                  <div className="text-[11px] text-rose-700 mt-1">
                    销售占比: {(deepAnalytics.paretoAnalysis.top1Sku.salesShare * 100).toFixed(1)}% | 毛利占比: {(deepAnalytics.paretoAnalysis.top1Sku.profitShare * 100).toFixed(1)}%
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-slate-500 font-medium">Top 3 主力集中度</div>
                  <div className="text-lg font-bold font-mono text-slate-900 mt-1">
                    {(deepAnalytics.paretoAnalysis.top3Skus.salesShare * 100).toFixed(1)}%
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1">
                    贡献销售额: ${deepAnalytics.paretoAnalysis.top3Skus.sales.toFixed(2)}
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200">
                  <div className="text-amber-800 font-medium">长尾滞销 SKU 沉淀资金</div>
                  <div className="text-lg font-bold font-mono text-amber-900 mt-1">
                    ${deepAnalytics.paretoAnalysis.longTailSkus.capitalCostUSD.toFixed(2)}
                  </div>
                  <div className="text-[11px] text-amber-700 mt-1">
                    涉及 {deepAnalytics.paretoAnalysis.longTailSkus.count} 款低动销 SKU (后50%)
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-slate-500 font-medium flex items-center justify-between">
                    <span>店铺脆弱度综合评分</span>
                    <span className={`text-[10px] px-1.5 py-0.5 rounded font-bold ${
                      deepAnalytics.paretoAnalysis.fragilityLevel === 'high'
                        ? 'bg-rose-100 text-rose-800'
                        : 'bg-emerald-100 text-emerald-800'
                    }`}>
                      {deepAnalytics.paretoAnalysis.fragilityLevel === 'high' ? '高风险' : '稳健'}
                    </span>
                  </div>
                  <div className="text-lg font-bold font-mono text-slate-900 mt-1">
                    {deepAnalytics.paretoAnalysis.fragilityScore} <span className="text-xs font-normal text-slate-400">/ 100</span>
                  </div>
                  <div className="w-full bg-slate-200 rounded-full h-1.5 mt-2">
                    <div
                      className={`h-1.5 rounded-full ${
                        deepAnalytics.paretoAnalysis.fragilityScore > 70 ? 'bg-rose-500' : 'bg-emerald-500'
                      }`}
                      style={{ width: `${Math.min(100, deepAnalytics.paretoAnalysis.fragilityScore)}%` }}
                    />
                  </div>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-slate-700 leading-relaxed">
                <strong>脆弱度风险诊断：</strong>
                {deepAnalytics.paretoAnalysis.diagnosticNote}
              </div>
            </div>
          )}

          {/* Tab 5: BCG Matrix */}
          {deepDimensionTab === 'bcg' && (
            <div className="space-y-3 animate-fadeIn text-xs">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {/* Stars */}
                <div className="p-3.5 rounded-xl bg-emerald-50/50 border border-emerald-200 space-y-2">
                  <div className="flex items-center justify-between font-bold text-emerald-900">
                    <span className="flex items-center space-x-1">
                      <span>🌟 明星款 (高销量 + 高毛利)</span>
                    </span>
                    <span className="font-mono">{deepAnalytics.bcgMatrix.stars.length} 款</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {deepAnalytics.bcgMatrix.stars.slice(0, 6).map((s, idx) => (
                      <span key={`${s.sku}_${idx}`} className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-900 font-mono text-[11px] font-semibold">
                        {s.sku} ({s.qty}件, {(s.margin * 100).toFixed(0)}%)
                      </span>
                    ))}
                  </div>
                  <div className="text-[11px] text-emerald-800 pt-1 border-t border-emerald-200/60">
                    🎯 <strong>战略指引：</strong>顶配广告资源锁定 Buy Box，保障 WFS 充足安全库存。
                  </div>
                </div>

                {/* Cash Cows */}
                <div className="p-3.5 rounded-xl bg-blue-50/50 border border-blue-200 space-y-2">
                  <div className="flex items-center justify-between font-bold text-blue-900">
                    <span className="flex items-center space-x-1">
                      <span>🐮 金牛款 (高销量 + 偏低毛利)</span>
                    </span>
                    <span className="font-mono">{deepAnalytics.bcgMatrix.cashCows.length} 款</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {deepAnalytics.bcgMatrix.cashCows.slice(0, 6).map((s, idx) => (
                      <span key={`${s.sku}_${idx}`} className="px-2 py-0.5 rounded bg-blue-100 text-blue-900 font-mono text-[11px] font-semibold">
                        {s.sku} ({s.qty}件, {(s.margin * 100).toFixed(0)}%)
                      </span>
                    ))}
                  </div>
                  <div className="text-[11px] text-blue-800 pt-1 border-t border-blue-200/60">
                    🎯 <strong>战略指引：</strong>稳定现金流，严控大促折扣侵蚀，推动供应链采购降本。
                  </div>
                </div>

                {/* Question Marks */}
                <div className="p-3.5 rounded-xl bg-amber-50/50 border border-amber-200 space-y-2">
                  <div className="flex items-center justify-between font-bold text-amber-900">
                    <span className="flex items-center space-x-1">
                      <span>❓ 问号/潜力款 (低销量 + 高毛利)</span>
                    </span>
                    <span className="font-mono">{deepAnalytics.bcgMatrix.questionMarks.length} 款</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {deepAnalytics.bcgMatrix.questionMarks.slice(0, 6).map((s, idx) => (
                      <span key={`${s.sku}_${idx}`} className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 font-mono text-[11px] font-semibold">
                        {s.sku} ({s.qty}件, {(s.margin * 100).toFixed(0)}%)
                      </span>
                    ))}
                  </div>
                  <div className="text-[11px] text-amber-800 pt-1 border-t border-amber-200/60">
                    🎯 <strong>战略指引：</strong>优化 Listing A+ 视觉，增加宽泛词广告曝光，挖掘爆款潜能。
                  </div>
                </div>

                {/* Dogs */}
                <div className="p-3.5 rounded-xl bg-rose-50/50 border border-rose-200 space-y-2">
                  <div className="flex items-center justify-between font-bold text-rose-900">
                    <span className="flex items-center space-x-1">
                      <span>🐕 瘦狗/淘汰款 (低销量 + 低毛利)</span>
                    </span>
                    <span className="font-mono">{deepAnalytics.bcgMatrix.dogs.length} 款</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {deepAnalytics.bcgMatrix.dogs.slice(0, 6).map((s, idx) => (
                      <span key={`${s.sku}_${idx}`} className="px-2 py-0.5 rounded bg-rose-100 text-rose-900 font-mono text-[11px] font-semibold">
                        {s.sku} ({s.qty}件, {(s.margin * 100).toFixed(0)}%)
                      </span>
                    ))}
                  </div>
                  <div className="text-[11px] text-rose-800 pt-1 border-t border-rose-200/60">
                    🎯 <strong>战略指引：</strong>果断关停付费广告，小幅折价清仓，腾退 WFS 仓储库容。
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Tab 6: FX Stress Test */}
          {deepDimensionTab === 'fx' && (
            <div className="space-y-3 animate-fadeIn text-xs">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-slate-500 font-medium">当前基准执行汇率</div>
                  <div className="text-lg font-bold font-mono text-slate-900 mt-1">
                    {deepAnalytics.exchangeRateSensitivity.currentAvgRate.toFixed(4)}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1">
                    基准基础毛利率: {(deepAnalytics.exchangeRateSensitivity.baseMargin * 100).toFixed(2)}%
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-rose-50/60 border border-rose-200">
                  <div className="text-rose-700 font-medium">人民币升值 2% 压力测试 (采购成本上升)</div>
                  <div className="text-lg font-bold font-mono text-rose-900 mt-1">
                    {(deepAnalytics.exchangeRateSensitivity.rateAppreciated2Pct.grossMargin * 100).toFixed(2)}%
                  </div>
                  <div className="text-[11px] text-rose-700 mt-1 font-mono font-bold">
                    毛利率变动: {(deepAnalytics.exchangeRateSensitivity.rateAppreciated2Pct.marginDiff * 100).toFixed(2)}%
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-emerald-50/60 border border-emerald-200">
                  <div className="text-emerald-700 font-medium">人民币贬值 2% 模拟测试 (采购成本下降)</div>
                  <div className="text-lg font-bold font-mono text-emerald-900 mt-1">
                    {(deepAnalytics.exchangeRateSensitivity.rateDepreciated2Pct.grossMargin * 100).toFixed(2)}%
                  </div>
                  <div className="text-[11px] text-emerald-700 mt-1 font-mono font-bold">
                    毛利率变动: +{(deepAnalytics.exchangeRateSensitivity.rateDepreciated2Pct.marginDiff * 100).toFixed(2)}%
                  </div>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-slate-700 leading-relaxed">
                <strong>汇率压力测试结论：</strong>
                {deepAnalytics.exchangeRateSensitivity.sensitivitySummary}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 3. AI REPORT CONTAINER WITH ROBUST FALLBACK (Requirement 5) */}
      <div className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
        {/* Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 border-b border-slate-200 bg-slate-50 text-xs">
          <div className="flex items-center space-x-2">
            <span className="font-bold text-slate-800 flex items-center space-x-1.5">
              <FileText className="w-4 h-4 text-blue-600" />
              <span>AI 多周期运营诊断报告</span>
            </span>
            {report && !isOfflineEngine && (
              <span className="inline-flex items-center space-x-1 text-[10px] bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full font-medium">
                <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                <span>云端 Gemini 模型生成</span>
              </span>
            )}
            {report && isOfflineEngine && (
              <span className="inline-flex items-center space-x-1 text-[10px] bg-blue-100 text-blue-800 px-2 py-0.5 rounded-full font-medium" title="云端大模型临时限流已平滑熔断，保障核心分析不中断">
                <CheckCircle2 className="w-3 h-3 text-blue-600" />
                <span>智能诊断引擎生成 (高保真业务规则)</span>
              </span>
            )}
          </div>

          <div className="flex items-center space-x-2">
            {report && (
              <>
                {isOfflineEngine && (
                  <button
                    onClick={handleGenerateDiagnosis}
                    disabled={loading}
                    className="px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200 cursor-pointer font-medium text-xs flex items-center space-x-1"
                    title="重新尝试连接云端大模型"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>重试云端大模型</span>
                  </button>
                )}
                <button
                  onClick={handleCopy}
                  className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 cursor-pointer flex items-center space-x-1 font-medium"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5 text-slate-400" />}
                  <span>{copied ? '已复制' : '复制全文'}</span>
                </button>
                <button
                  onClick={handleDownload}
                  className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 cursor-pointer flex items-center space-x-1 font-medium"
                >
                  <Download className="w-3.5 h-3.5 text-slate-400" />
                  <span>导出 Markdown</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Reassuring Banner when offline fallback engine is used */}
        {report && isOfflineEngine && (
          <div className="px-5 py-2.5 bg-blue-50/80 border-b border-blue-100 text-xs text-blue-900 flex items-center justify-between">
            <div className="flex items-center space-x-2">
              <ShieldAlert className="w-4 h-4 text-blue-600 shrink-0" />
              <span>
                系统已启用本地高保真业务诊断引擎完成多周期销售对比与归因，全流程业务数据完备保障分析不中断。
              </span>
            </div>
            <button
              onClick={handleGenerateDiagnosis}
              disabled={loading}
              className="text-blue-700 font-bold hover:underline cursor-pointer ml-3 shrink-0"
            >
              点击刷新重试
            </button>
          </div>
        )}

        {/* Structured Navigation Tabs if Report is Ready */}
        {report && (
          <div className="flex items-center space-x-2 px-5 pt-2 border-b border-slate-200 bg-slate-50/50 text-xs">
            <button
              onClick={() => setActiveReportTab('full')}
              className={`px-3 py-1.5 font-semibold border-b-2 transition-all cursor-pointer ${
                activeReportTab === 'full'
                  ? 'border-blue-600 text-blue-800 bg-white rounded-t-lg'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              全篇专业报告
            </button>
            {extractedSections.takeaways && (
              <button
                onClick={() => setActiveReportTab('takeaways')}
                className={`px-3 py-1.5 font-semibold border-b-2 transition-all cursor-pointer ${
                  activeReportTab === 'takeaways'
                    ? 'border-indigo-600 text-indigo-800 bg-white rounded-t-lg'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                重点结论
              </button>
            )}
            {extractedSections.details && (
              <button
                onClick={() => setActiveReportTab('details')}
                className={`px-3 py-1.5 font-semibold border-b-2 transition-all cursor-pointer ${
                  activeReportTab === 'details'
                    ? 'border-emerald-600 text-emerald-800 bg-white rounded-t-lg'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                维度异动
              </button>
            )}
            {extractedSections.causes && (
              <button
                onClick={() => setActiveReportTab('causes')}
                className={`px-3 py-1.5 font-semibold border-b-2 transition-all cursor-pointer ${
                  activeReportTab === 'causes'
                    ? 'border-amber-600 text-amber-800 bg-white rounded-t-lg'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                深层归因
              </button>
            )}
            {extractedSections.actions && (
              <button
                onClick={() => setActiveReportTab('actions')}
                className={`px-3 py-1.5 font-semibold border-b-2 transition-all cursor-pointer ${
                  activeReportTab === 'actions'
                    ? 'border-rose-600 text-rose-800 bg-white rounded-t-lg'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                落地建议与行动
              </button>
            )}
          </div>
        )}

        {/* Report Content Body */}
        <div className="p-6">
          {loading ? (
            <div className="py-16 text-center space-y-3">
              <div className="w-10 h-10 border-3 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto" />
              <div className="text-sm font-bold text-slate-800">
                正在深度比对 {effectivePeriods.map((p) => p.label).join(' ➔ ')} 多周期销售数据...
              </div>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                正在测算量额波动因果、ASP客单价异动、品类结构演变与毛利风险，预计 3~5 秒生成深度诊断报告
              </p>
            </div>
          ) : !report ? (
            <div className="py-14 text-center space-y-4 max-w-md mx-auto">
              <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center mx-auto">
                <Sparkles className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">尚未生成多周期对比 AI 运营诊断</h3>
                <p className="text-xs text-slate-500 mt-1">
                  当前对比周期：
                  <span className="font-semibold text-slate-700">
                    {effectivePeriods.map((p) => p.label).join(' ➔ ') || '全部历史数据'}
                  </span>
                </p>
              </div>
              <button
                onClick={handleGenerateDiagnosis}
                className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs shadow-md cursor-pointer transition-transform hover:scale-102"
              >
                立即生成多周期深度 AI 诊断
              </button>
            </div>
          ) : (
            <div className="prose prose-sm max-w-none text-slate-800">
              {activeReportTab === 'full' && (
                <div className="space-y-4 whitespace-pre-wrap font-sans text-xs leading-relaxed bg-slate-50/60 p-5 rounded-xl border border-slate-150">
                  {report}
                </div>
              )}
              {activeReportTab === 'takeaways' && (
                <div className="p-5 bg-indigo-50/50 border border-indigo-150 rounded-xl space-y-2 whitespace-pre-wrap font-sans text-xs leading-relaxed">
                  <div className="font-bold text-indigo-900 text-sm flex items-center space-x-1.5 pb-2 border-b border-indigo-200">
                    <Lightbulb className="w-4 h-4 text-indigo-600" />
                    <span>核心重点结论</span>
                  </div>
                  {extractedSections.takeaways || report}
                </div>
              )}
              {activeReportTab === 'details' && (
                <div className="p-5 bg-emerald-50/50 border border-emerald-150 rounded-xl space-y-2 whitespace-pre-wrap font-sans text-xs leading-relaxed">
                  <div className="font-bold text-emerald-900 text-sm flex items-center space-x-1.5 pb-2 border-b border-emerald-200">
                    <BarChart2 className="w-4 h-4 text-emerald-600" />
                    <span>多维度异动对比剖析</span>
                  </div>
                  {extractedSections.details || report}
                </div>
              )}
              {activeReportTab === 'causes' && (
                <div className="p-5 bg-amber-50/50 border border-amber-150 rounded-xl space-y-2 whitespace-pre-wrap font-sans text-xs leading-relaxed">
                  <div className="font-bold text-amber-900 text-sm flex items-center space-x-1.5 pb-2 border-b border-amber-200">
                    <ShieldAlert className="w-4 h-4 text-amber-600" />
                    <span>深层业务原因与归因</span>
                  </div>
                  {extractedSections.causes || report}
                </div>
              )}
              {activeReportTab === 'actions' && (
                <div className="p-5 bg-rose-50/50 border border-rose-150 rounded-xl space-y-2 whitespace-pre-wrap font-sans text-xs leading-relaxed">
                  <div className="font-bold text-rose-900 text-sm flex items-center space-x-1.5 pb-2 border-b border-rose-200">
                    <ArrowRight className="w-4 h-4 text-rose-600" />
                    <span>针对性落地建议与行动措施</span>
                  </div>
                  {extractedSections.actions || report}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
