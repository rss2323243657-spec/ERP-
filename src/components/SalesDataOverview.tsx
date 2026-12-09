import React, { useState, useMemo } from 'react';
import {
  Calendar,
  Clock,
  Info,
  Sparkles,
  BarChart2,
  TrendingUp,
  Layers,
  ArrowRight,
  ExternalLink,
  AlertTriangle,
} from 'lucide-react';
import { StandardSalesRecord, FilterState } from '../types/sales';
import { computeTimeScopeOverview, filterAndAggregateSales } from '../services/dataProcessor';
import { KPICards } from './KPICards';
import { AnomalyAlerts } from './AnomalyAlerts';
import { SalesTrendChart } from './SalesTrendChart';
import { CategoryAndSpuRank } from './CategoryAndSpuRank';
import { SkuRankTable } from './SkuRankTable';
import { HelpTooltip } from './HelpTooltip';

interface SalesDataOverviewProps {
  allRecords: StandardSalesRecord[];
  onOpenAiModal: () => void;
  maxDateFound?: string;
  onSelectSkuForDrillDown?: (sku: string) => void;
}

export const SalesDataOverview: React.FC<SalesDataOverviewProps> = ({
  allRecords,
  onOpenAiModal,
  maxDateFound,
  onSelectSkuForDrillDown,
}) => {
  // 1. Time Dimension Form matching ProductAnalyticsCharts (Requirement 1)
  // Options: 'last7d' (近一周), 'last30d' (近一个月), 'month' (按月份), 'quarter' (按季度), 'year' (按年份), 'custom' (自定义范围)
  const [timeMode, setTimeMode] = useState<'last7d' | 'last30d' | 'month' | 'quarter' | 'year' | 'custom'>('month');
  const [selectedMonth, setSelectedMonth] = useState<string>('');
  const [selectedQuarter, setSelectedQuarter] = useState<string>('');
  const [selectedYear, setSelectedYear] = useState<string>('');
  const [customRange, setCustomRange] = useState<[string, string]>(['', '']);

  // Metric for chart
  const [activeMetric, setActiveMetric] = useState<FilterState['primaryMetric']>('finalSales');
  // Toggle between internal detail trend (e.g. Day 1..31 for Month) and continuous macro timeline
  const [trendDisplayMode, setTrendDisplayMode] = useState<'internal' | 'macro'>('internal');

  // Discover period choices
  const initialScope = useMemo(() => {
    return computeTimeScopeOverview(allRecords, 'month', '', ['', ''], maxDateFound);
  }, [allRecords, maxDateFound]);

  const activePeriodKey = useMemo(() => {
    if (timeMode === 'month') return selectedMonth || initialScope.availablePeriods.months[0] || '';
    if (timeMode === 'quarter') return selectedQuarter || initialScope.availablePeriods.quarters[0] || '';
    if (timeMode === 'year') return selectedYear || initialScope.availablePeriods.years[0] || '';
    return '';
  }, [timeMode, selectedMonth, selectedQuarter, selectedYear, initialScope.availablePeriods]);

  // Synchronously compute scope data when time dimension changes (Requirement 1)
  const scopeData = useMemo(() => {
    return computeTimeScopeOverview(allRecords, timeMode, activePeriodKey, customRange, maxDateFound);
  }, [allRecords, timeMode, activePeriodKey, customRange, maxDateFound]);

  // Macro multi-month data if user chooses continuous view
  const macroTrendData = useMemo(() => {
    if (trendDisplayMode !== 'macro') return [];
    return computeTimeScopeOverview(allRecords, 'last30d', '', ['', ''], maxDateFound).trendData;
  }, [allRecords, trendDisplayMode, maxDateFound]);

  // Cancelled-but-shipped records in current scope
  const cancelledShippedScopeRecords = useMemo(() => {
    return scopeData.currentRecords.filter((r) => r.isCancelledButShipped);
  }, [scopeData.currentRecords]);

  const cancelledShippedSales = useMemo(() => {
    return cancelledShippedScopeRecords.reduce((sum, r) => sum + r.finalSales, 0);
  }, [cancelledShippedScopeRecords]);

  const cancelledShippedQty = useMemo(() => {
    return cancelledShippedScopeRecords.reduce((sum, r) => sum + r.salesQuantity, 0);
  }, [cancelledShippedScopeRecords]);

  // Top SKUs in this selected period for instant overview (Requirement 4: 销量 vs 订单数)
  const topPeriodSkus = useMemo(() => {
    const skuMap = new Map<string, {
      sku: string;
      spu: string;
      productType: string;
      finalSales: number;
      salesQuantity: number;
      orders: Set<string>;
      margin: number;
    }>();

    scopeData.currentRecords.forEach((r) => {
      let entry = skuMap.get(r.onlineProductSKU);
      if (!entry) {
        entry = {
          sku: r.onlineProductSKU,
          spu: r.SPU,
          productType: r.productType,
          finalSales: 0,
          salesQuantity: 0,
          orders: new Set(),
          margin: 0,
        };
        skuMap.set(r.onlineProductSKU, entry);
      }
      entry.finalSales += r.finalSales;
      entry.salesQuantity += r.salesQuantity;
      if (r.salesQuantity > 0) {
        entry.orders.add(r.orderId);
      }
    });

    return Array.from(skuMap.values())
      .map((s) => ({
        ...s,
        orderCount: s.orders.size,
      }))
      .sort((a, b) => b.finalSales - a.finalSales)
      .slice(0, 5);
  }, [scopeData.currentRecords]);

  // Fully synchronized breakdown tables for this time period (Requirement 1 & Requirement 4)
  const { aggregatedByProductType, aggregatedBySpu, aggregatedBySku } = useMemo(() => {
    return filterAndAggregateSales(scopeData.currentRecords, {
      timeGranularity: scopeData.trendGranularity,
      selectedDateRange: ['', ''],
      productHierarchy: 'all',
      selectedProductType: 'ALL',
      selectedSpu: 'ALL',
      selectedOnlineSku: 'ALL',
      onlineSkuSearch: '',
      spuSearch: '',
      internalSkuSearch: '',
      globalSearch: '',
      primaryMetric: activeMetric,
    });
  }, [scopeData.currentRecords, scopeData.trendGranularity, activeMetric]);

  return (
    <div className="space-y-6 animate-fadeIn">
      {/* 1. Header Card with Active Scope & AI Diagnosis Trigger */}
      <div className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-150">
          <div className="flex items-center space-x-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center font-bold shadow-xs">
              <Layers className="w-4.5 h-4.5" />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <h2 className="text-base font-bold text-slate-900">销售数据总览</h2>
                <HelpTooltip
                  title="销售核算口径"
                  content="订单销售额 = 发货数量 × 商品单价；销量为发货件数累加；订单数依靠【订单号 + 线上商品SKU + 发货数量>0】联合判定（去重有效订单）。切换时间维度后，所有数据与图表全面联动更新。"
                />
                <span className="text-[11px] bg-blue-50 text-blue-700 font-semibold px-2 py-0.5 rounded border border-blue-200 font-mono">
                  {scopeData.scopeLabel}
                </span>
              </div>
            </div>
          </div>

          <button
            onClick={onOpenAiModal}
            className="inline-flex items-center space-x-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white font-semibold text-xs shadow-xs cursor-pointer transition-all"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>生成选定周期 AI 深度诊断</span>
          </button>
        </div>

        {/* 2. Independent Time Dimension Controls Bar (Requirement 1) */}
        <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 p-3 rounded-xl border border-slate-200 text-xs">
          {/* Left: Granularity Selector */}
          <div className="flex flex-wrap items-center gap-1">
            <span className="text-slate-500 font-medium mr-1.5 flex items-center">
              <Clock className="w-3.5 h-3.5 mr-1 text-slate-400" />
              时间维度:
            </span>
            {(
              [
                { id: 'last7d', label: '近一周' },
                { id: 'last30d', label: '近一个月' },
                { id: 'month', label: '按月份' },
                { id: 'quarter', label: '按季度' },
                { id: 'year', label: '按年份' },
                { id: 'custom', label: '自定义范围' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                onClick={() => setTimeMode(item.id)}
                className={`px-3 py-1.5 rounded-lg font-medium cursor-pointer transition-all ${
                  timeMode === item.id
                    ? 'bg-blue-600 text-white font-semibold shadow-xs'
                    : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {/* Right: Period Dropdown or Date Inputs */}
          <div className="flex items-center space-x-2">
            {timeMode === 'month' && (
              <div className="flex items-center space-x-1.5">
                <span className="text-slate-500 font-medium">选择月份:</span>
                <select
                  value={activePeriodKey}
                  onChange={(e) => setSelectedMonth(e.target.value)}
                  className="bg-white border border-slate-300 rounded-lg px-3 py-1 font-semibold text-slate-800 text-xs focus:outline-none focus:border-blue-500 cursor-pointer shadow-2xs"
                >
                  {scopeData.availablePeriods.months.map((m) => (
                    <option key={m} value={m}>
                      {m} (
                      {allRecords.filter((r) => r.month === m).length.toLocaleString()} 笔订单)
                    </option>
                  ))}
                </select>
              </div>
            )}

            {timeMode === 'quarter' && (
              <div className="flex items-center space-x-1.5">
                <span className="text-slate-500 font-medium">选择季度:</span>
                <select
                  value={activePeriodKey}
                  onChange={(e) => setSelectedQuarter(e.target.value)}
                  className="bg-white border border-slate-300 rounded-lg px-3 py-1 font-semibold text-slate-800 text-xs focus:outline-none focus:border-blue-500 cursor-pointer shadow-2xs"
                >
                  {scopeData.availablePeriods.quarters.map((q) => (
                    <option key={q} value={q}>
                      {q} (
                      {allRecords.filter((r) => r.quarter === q).length.toLocaleString()} 笔订单)
                    </option>
                  ))}
                </select>
              </div>
            )}

            {timeMode === 'year' && (
              <div className="flex items-center space-x-1.5">
                <span className="text-slate-500 font-medium">选择年份:</span>
                <select
                  value={activePeriodKey}
                  onChange={(e) => setSelectedYear(e.target.value)}
                  className="bg-white border border-slate-300 rounded-lg px-3 py-1 font-semibold text-slate-800 text-xs focus:outline-none focus:border-blue-500 cursor-pointer shadow-2xs"
                >
                  {scopeData.availablePeriods.years.map((y) => (
                    <option key={y} value={y}>
                      {y}年 (
                      {allRecords.filter((r) => String(r.year) === y).length.toLocaleString()} 笔订单)
                    </option>
                  ))}
                </select>
              </div>
            )}

            {timeMode === 'custom' && (
              <div className="flex items-center space-x-1.5">
                <span className="text-slate-500">日期范围:</span>
                <input
                  type="date"
                  value={customRange[0]}
                  onChange={(e) => setCustomRange([e.target.value, customRange[1]])}
                  className="bg-white border border-slate-300 rounded-lg px-2.5 py-1 text-slate-700 text-xs focus:outline-none focus:border-blue-500"
                />
                <span className="text-slate-400">至</span>
                <input
                  type="date"
                  value={customRange[1]}
                  onChange={(e) => setCustomRange([customRange[0], e.target.value])}
                  className="bg-white border border-slate-300 rounded-lg px-2.5 py-1 text-slate-700 text-xs focus:outline-none focus:border-blue-500"
                />
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Special banner for Cancelled-but-Shipped orders */}
      {cancelledShippedScopeRecords.length > 0 && (
        <div className="bg-gradient-to-r from-amber-50 to-orange-50 border border-amber-300 rounded-xl p-3.5 shadow-xs flex items-start space-x-3 text-xs text-amber-950 animate-fadeIn">
          <div className="w-8 h-8 rounded-lg bg-amber-500 text-white flex items-center justify-center shrink-0 mt-0.5 shadow-xs">
            <AlertTriangle className="w-4 h-4" />
          </div>
          <div className="leading-relaxed">
            <div className="flex items-center space-x-2">
              <span className="font-bold text-amber-900">
                销售汇总特别关注（已取消但仍旧发货订单）：
              </span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-200 text-amber-900 border border-amber-300">
                共 {cancelledShippedScopeRecords.length} 笔订单
              </span>
            </div>
            <p className="mt-1 text-amber-900/90">
              当前统计周期核算销售额中包含 <span className="font-bold font-mono text-amber-950">${cancelledShippedSales.toFixed(2)}</span>（发货销量 <span className="font-bold font-mono text-amber-950">{cancelledShippedQty}</span> 件）属于客户申请取消（Cancelled），但平台未能及时拦截仍旧发货的订单。
            </p>
            <p className="mt-0.5 text-amber-800 text-[11px]">
              📌 <strong>核算与退货关注重点</strong>：此类订单在 Walmart 平台上仍旧会计入销售额，但在 ERP 中通常不会计入；后续这些订单发生的退货主要是由平台未能及时取消造成的，退货率仍正常归集，请重点关注平台免责追偿（Payment Dispute）。
            </p>
          </div>
        </div>
      )}

      {/* 3. SYNCHRONIZED KPI CARDS (Requirement 1, Requirement 3 & Requirement 4) */}
      <KPICards kpis={scopeData.kpis} timeComparison={scopeData.timeComparison} />

      {/* 4. SYNCHRONIZED ANOMALY ALERTS */}
      <AnomalyAlerts anomalies={scopeData.anomalies} />

      {/* 5. SYNCHRONIZED SALES TREND CHART (Requirement 1) */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <div className="flex items-center space-x-2 text-xs">
            <span className="font-bold text-slate-800">趋势图表呈现视角:</span>
            <div className="inline-flex rounded-lg bg-slate-100 p-0.5 border border-slate-200">
              <button
                onClick={() => setTrendDisplayMode('internal')}
                className={`px-2.5 py-1 rounded-md font-medium cursor-pointer transition-colors ${
                  trendDisplayMode === 'internal'
                    ? 'bg-white text-blue-700 font-semibold shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                周期内细分走势 ({scopeData.trendGranularity === 'day' ? '按日呈现' : scopeData.trendGranularity === 'week' ? '按周呈现' : '按月呈现'})
              </button>
              <button
                onClick={() => setTrendDisplayMode('macro')}
                className={`px-2.5 py-1 rounded-md font-medium cursor-pointer transition-colors ${
                  trendDisplayMode === 'macro'
                    ? 'bg-white text-blue-700 font-semibold shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                跨周期连续走势 (近30天对比)
              </button>
            </div>
          </div>

          <div className="text-[11px] text-slate-500 font-mono">
            当前展示 {trendDisplayMode === 'macro' ? macroTrendData.length : scopeData.trendData.length} 个时间节点
          </div>
        </div>

        <SalesTrendChart
          data={trendDisplayMode === 'macro' ? macroTrendData : scopeData.trendData}
          granularity={scopeData.trendGranularity}
          activeMetric={activeMetric}
          onMetricChange={setActiveMetric}
          showAiAutoAnalysis={true}
        />
      </div>

      {/* 6. TOP SKU QUICK OVERVIEW (Differentiating 销量 vs 订单数) */}
      {topPeriodSkus.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
          <div className="flex items-center justify-between mb-3 pb-2 border-b border-slate-150">
            <div className="flex items-center space-x-2">
              <BarChart2 className="w-4 h-4 text-blue-600" />
              <h3 className="text-xs font-bold text-slate-900">
                本期 TOP 5 动销 SKU
              </h3>
              <HelpTooltip
                title="动销统计规则"
                content="展示最终销售额排名前5的商品。销量为实际发货件数累加，订单数依靠【订单号 + 线上商品SKU + 发货数量>0】联合判定（去重有效订单）。"
              />
            </div>
            <span className="text-[11px] text-slate-500 font-mono">
              范围: {scopeData.scopeLabel}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs font-mono">
              <thead className="bg-slate-50 text-slate-600 select-none border-b border-slate-200">
                <tr>
                  <th className="py-2 px-3 font-semibold text-center w-10">#</th>
                  <th className="py-2 px-3 font-semibold font-sans">Walmart销售SKU</th>
                  <th className="py-2 px-3 font-semibold font-sans">SPU</th>
                  <th className="py-2 px-3 font-semibold font-sans">品类</th>
                  <th className="py-2 px-3 font-semibold text-right" title="发货件数累计">最终销量 (件)</th>
                  <th className="py-2 px-3 font-semibold text-right text-blue-700" title="去重订单号 (发货数量>0)">有效订单 (单)</th>
                  <th className="py-2 px-3 font-semibold text-right" title="最终销售额 = 发货数量 * 商品单价">最终销售额 ($)</th>
                  <th className="py-2 px-3 font-semibold text-right">单均件数</th>
                  <th className="py-2 px-3 font-semibold text-center w-16 font-sans">下钻</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {topPeriodSkus.map((item, idx) => {
                  const unitsPerOrder = item.orderCount > 0 ? (item.salesQuantity / item.orderCount).toFixed(2) : '1.00';
                  return (
                    <tr
                      key={`${item.sku}_${idx}`}
                      onClick={() => onSelectSkuForDrillDown && onSelectSkuForDrillDown(item.sku)}
                      className="hover:bg-blue-50/40 transition-colors cursor-pointer group"
                    >
                      <td className="py-2 px-3 text-center text-slate-400 font-sans">{idx + 1}</td>
                      <td className="py-2 px-3 font-bold text-blue-700 group-hover:text-blue-900">{item.sku}</td>
                      <td className="py-2 px-3 text-slate-700">{item.spu}</td>
                      <td className="py-2 px-3 text-slate-600 font-sans">{item.productType}</td>
                      <td className="py-2 px-3 text-right text-slate-800 font-semibold">{item.salesQuantity.toLocaleString()}</td>
                      <td className="py-2 px-3 text-right font-bold text-blue-700 bg-blue-50/20">{item.orderCount.toLocaleString()}</td>
                      <td className="py-2 px-3 text-right font-bold text-slate-900">${item.finalSales.toFixed(2)}</td>
                      <td className="py-2 px-3 text-right text-amber-800">{unitsPerOrder}</td>
                      <td className="py-2 px-3 text-center text-slate-400 group-hover:text-blue-600">
                        <ExternalLink className="w-3.5 h-3.5 mx-auto" />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 7. SYNCHRONIZED CATEGORY & SPU STRUCTURE (Requirement 1 & Requirement 4) */}
      <div className="space-y-3">
        <div className="flex items-center justify-between px-1">
          <div className="flex items-center space-x-2">
            <h3 className="text-xs font-bold text-slate-800">
              品类与 SPU 销售构成 (当前周期: {scopeData.scopeLabel})
            </h3>
          </div>
          <span className="text-[11px] text-slate-500 font-mono">
            有效订单与销量已按照所选时间维度同步核算
          </span>
        </div>
        <CategoryAndSpuRank
          productTypes={aggregatedByProductType}
          spus={aggregatedBySpu}
          onSelectProductType={() => {}}
          onSelectSpu={(spu) => {}}
        />
      </div>

      {/* 8. SYNCHRONIZED FULL SKU SALES RANK TABLE (Requirement 1, Requirement 3 & Requirement 4) */}
      <div className="space-y-3">
        <div className="flex items-center justify-between px-1">
          <div className="flex items-center space-x-2">
            <h3 className="text-xs font-bold text-slate-800">
              全店 SKU 销售表现与订单数排行 (当前周期: {scopeData.scopeLabel})
            </h3>
          </div>
          <span className="text-[11px] text-slate-500 font-mono">
            共 {aggregatedBySku.length} 款动销 SKU · 最终销售额 = 发货数量 × 单价 · 销量≠订单数
          </span>
        </div>
        <SkuRankTable
          skuList={aggregatedBySku}
          onSelectSku={(sku) => onSelectSkuForDrillDown && onSelectSkuForDrillDown(sku)}
        />
      </div>
    </div>
  );
};
