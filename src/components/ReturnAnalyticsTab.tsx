import React, { useState, useMemo } from 'react';
import {
  RotateCcw,
  Calendar,
  Clock,
  Search,
  Download,
  AlertTriangle,
  Info,
  CheckCircle2,
  TrendingDown,
  Layers,
  Box,
  Tag,
  ShieldAlert,
  HelpCircle,
  ChevronLeft,
  ChevronRight,
  PieChart as PieIcon,
  Table as TableIcon,
  FileCheck,
  BarChart3,
} from 'lucide-react';
import {
  StandardSalesRecord,
  StandardReturnRecord,
  ReturnHierarchyRow,
  ProductMappingItem,
} from '../types/sales';
import { computeReturnCohortAnalytics } from '../services/dataProcessor';
import { exportToXLSX } from '../services/exporter';
import { HelpTooltip } from './HelpTooltip';

export interface QualityNavigationContext {
  category: 'sales' | 'returns' | 'mappings' | 'logs';
  subTab: 'rates' | 'adjustments' | 'excluded' | 'matching' | 'liability' | 'cancelled' | 'unmappedSales' | 'unmappedReturns' | 'allMappings';
  filterType: 'all' | 'candidate' | 'zeroPrice';
  year?: string;
  month?: string;
  quarter?: string;
  timeMode: 'month' | 'quarter' | 'year' | 'all' | 'custom';
  timeLabel: string;
  customRange?: [string, string];
}

interface ReturnAnalyticsTabProps {
  salesRecords: StandardSalesRecord[];
  returnRecords: StandardReturnRecord[];
  productMappings?: Map<string, ProductMappingItem>;
  onOpenUpload: () => void;
  onSelectSkuForDrillDown?: (sku: string) => void;
  onNavigateToQuality?: (filterContext?: QualityNavigationContext) => void;
}

export const ReturnAnalyticsTab: React.FC<ReturnAnalyticsTabProps> = ({
  salesRecords,
  returnRecords,
  productMappings,
  onOpenUpload,
  onSelectSkuForDrillDown,
  onNavigateToQuality,
}) => {
  // 1. Time Selection State (Cohort-based: links returns with order month / quarter / year)
  const [timeMode, setTimeMode] = useState<'month' | 'quarter' | 'year' | 'all' | 'custom'>('month');
  const [selectedMonth, setSelectedMonth] = useState<string>('');
  const [selectedQuarter, setSelectedQuarter] = useState<string>('');
  const [selectedYear, setSelectedYear] = useState<string>('');
  const [customRange, setCustomRange] = useState<[string, string]>(['', '']);

  // 2. View Mode: Overview / Product Type / SPU / SKU / Raw Ledger
  const [activeDimension, setActiveDimension] = useState<'productType' | 'spu' | 'sku' | 'ledger'>('productType');
  const [searchKeyword, setSearchKeyword] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const [filterCancelledShippedOnly, setFilterCancelledShippedOnly] = useState<boolean>(false);

  // Requirement 5: Return Reasons by SPU distribution controls
  const [selectedReasonForSpuDist, setSelectedReasonForSpuDist] = useState<string>('ALL');
  const [spuDisplayLimit, setSpuDisplayLimit] = useState<number>(5);
  const [spuDistMetric, setSpuDistMetric] = useState<'qty' | 'amount'>('qty');

  // Available months from sales records AND return matched records
  const availableMonths = useMemo(() => {
    const monthsSet = new Set<string>();
    salesRecords.forEach((s) => {
      if (s.month) monthsSet.add(s.month);
    });
    returnRecords.forEach((r) => {
      if (r.matchedOrderMonth) monthsSet.add(r.matchedOrderMonth);
    });
    return Array.from(monthsSet).sort().reverse();
  }, [salesRecords, returnRecords]);

  // Available quarters
  const availableQuarters = useMemo(() => {
    const quartersSet = new Set<string>();
    salesRecords.forEach((s) => {
      if (s.quarter) quartersSet.add(s.quarter);
    });
    returnRecords.forEach((r) => {
      if (r.matchedOrderMonth && r.matchedOrderMonth.length >= 7) {
        const y = r.matchedOrderMonth.substring(0, 4);
        const m = parseInt(r.matchedOrderMonth.substring(5, 7));
        if (!isNaN(m)) {
          const q = Math.ceil(m / 3);
          quartersSet.add(`${y}-Q${q}`);
        }
      }
    });
    return Array.from(quartersSet).sort().reverse();
  }, [salesRecords, returnRecords]);

  // Available years
  const availableYears = useMemo(() => {
    const yearsSet = new Set<string>();
    salesRecords.forEach((s) => {
      if (s.year) yearsSet.add(String(s.year));
      else if (s.month) yearsSet.add(s.month.substring(0, 4));
    });
    returnRecords.forEach((r) => {
      if (r.matchedOrderMonth) yearsSet.add(r.matchedOrderMonth.substring(0, 4));
      else if (r.matchedOrderDate) yearsSet.add(r.matchedOrderDate.substring(0, 4));
    });
    return Array.from(yearsSet).sort().reverse();
  }, [salesRecords, returnRecords]);

  // Count returns per month
  const returnCountByMonth = useMemo(() => {
    const map = new Map<string, number>();
    returnRecords.forEach((r) => {
      if (r.matchedOrderMonth) {
        map.set(r.matchedOrderMonth, (map.get(r.matchedOrderMonth) || 0) + 1);
      }
    });
    return map;
  }, [returnRecords]);

  // Count returns per quarter
  const returnCountByQuarter = useMemo(() => {
    const map = new Map<string, number>();
    returnRecords.forEach((r) => {
      if (r.matchedOrderMonth && r.matchedOrderMonth.length >= 7) {
        const y = r.matchedOrderMonth.substring(0, 4);
        const m = parseInt(r.matchedOrderMonth.substring(5, 7));
        if (!isNaN(m)) {
          const q = `${y}-Q${Math.ceil(m / 3)}`;
          map.set(q, (map.get(q) || 0) + 1);
        }
      }
    });
    return map;
  }, [returnRecords]);

  // Count returns per year
  const returnCountByYear = useMemo(() => {
    const map = new Map<string, number>();
    returnRecords.forEach((r) => {
      const y = r.matchedOrderMonth ? r.matchedOrderMonth.substring(0, 4) : r.matchedOrderDate ? r.matchedOrderDate.substring(0, 4) : '';
      if (y) {
        map.set(y, (map.get(y) || 0) + 1);
      }
    });
    return map;
  }, [returnRecords]);

  // Active month: if user selected one, use it. Otherwise prefer the latest month that has return records
  const activeMonth = useMemo(() => {
    if (selectedMonth) return selectedMonth;
    const withReturns = availableMonths.find((m) => (returnCountByMonth.get(m) || 0) > 0);
    return withReturns || availableMonths[0] || 'ALL';
  }, [selectedMonth, availableMonths, returnCountByMonth]);

  // Active quarter
  const activeQuarter = useMemo(() => {
    if (selectedQuarter) return selectedQuarter;
    const withReturns = availableQuarters.find((q) => (returnCountByQuarter.get(q) || 0) > 0);
    return withReturns || availableQuarters[0] || 'ALL';
  }, [selectedQuarter, availableQuarters, returnCountByQuarter]);

  // Active year
  const activeYear = useMemo(() => {
    if (selectedYear) return selectedYear;
    const withReturns = availableYears.find((y) => (returnCountByYear.get(y) || 0) > 0);
    return withReturns || availableYears[0] || 'ALL';
  }, [selectedYear, availableYears, returnCountByYear]);

  // Compute linked cohort return analytics (with live dynamic resolution)
  const analytics = useMemo(() => {
    let periodArg = 'ALL';
    if (timeMode === 'month') periodArg = activeMonth;
    else if (timeMode === 'quarter') periodArg = activeQuarter;
    else if (timeMode === 'year') periodArg = activeYear;
    else if (timeMode === 'all') periodArg = 'ALL';

    const rangeArg = timeMode === 'custom' ? customRange : undefined;
    return computeReturnCohortAnalytics(salesRecords, returnRecords, periodArg, rangeArg, productMappings);
  }, [salesRecords, returnRecords, timeMode, activeMonth, activeQuarter, activeYear, customRange, productMappings]);

  const {
    overview,
    byProductType,
    bySpu,
    bySku,
    pieData,
    reasonSpuDistributions = [],
    cancelledShippedAnalytics,
    filteredReturns,
    filteredSales,
  } = analytics;

  // Filtered rows for current dimension
  const currentTableData = useMemo(() => {
    let source: ReturnHierarchyRow[] = [];
    if (activeDimension === 'productType') source = byProductType;
    else if (activeDimension === 'spu') source = bySpu;
    else if (activeDimension === 'sku') source = bySku;

    if (!searchKeyword) return source;
    const term = searchKeyword.toLowerCase();
    return source.filter(
      (r) =>
        r.label.toLowerCase().includes(term) ||
        (r.subLabel && r.subLabel.toLowerCase().includes(term)) ||
        (r.spu && r.spu.toLowerCase().includes(term)) ||
        (r.productType && r.productType.toLowerCase().includes(term))
    );
  }, [activeDimension, byProductType, bySpu, bySku, searchKeyword]);

  const totalPages = Math.ceil(currentTableData.length / pageSize) || 1;
  const paginatedData = currentTableData.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  // Filtered Raw Ledger
  const filteredLedger = useMemo(() => {
    if (activeDimension !== 'ledger') return [];
    let list = filteredReturns;
    if (filterCancelledShippedOnly) {
      list = list.filter((r) => r.isCancelledButShipped || r.isCancelledExcludedMatch);
    }
    if (!searchKeyword) return list;
    const term = searchKeyword.toLowerCase();
    return list.filter(
      (r) =>
        r.poNo.toLowerCase().includes(term) ||
        r.itemId.toLowerCase().includes(term) ||
        (r.matchedOnlineSku && r.matchedOnlineSku.toLowerCase().includes(term)) ||
        (r.matchedInternalSku && r.matchedInternalSku.toLowerCase().includes(term)) ||
        (r.matchedSpu && r.matchedSpu.toLowerCase().includes(term)) ||
        r.returnReason.toLowerCase().includes(term)
    );
  }, [activeDimension, filteredReturns, filterCancelledShippedOnly, searchKeyword]);

  const ledgerTotalPages = Math.ceil(filteredLedger.length / pageSize) || 1;
  const paginatedLedger = filteredLedger.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  // Export handlers
  const handleExportSummary = () => {
    const rows = currentTableData.map((r) => ({
      维度对象: r.label,
      说明: r.subLabel || '',
      品类: r.productType || '',
      SPU: r.spu || '',
      对应销量_件: r.salesQuantity,
      对应销售额_USD: r.finalSales,
      有效订单数: r.orderCount,
      退货数量_件: r.returnQuantity,
      退货金额_USD: r.returnAmount,
      退货订单数: r.returnOrderCount,
      件数退货率: `${(r.qtyReturnRate * 100).toFixed(2)}%`,
      金额退货率: `${(r.amountReturnRate * 100).toFixed(2)}%`,
      仅退款数量: r.keepItQty,
      仅退款占比: `${(r.keepItRatio * 100).toFixed(1)}%`,
      退货退款数量: r.returnRefundQty,
      退货退款占比: `${(r.returnRefundRatio * 100).toFixed(1)}%`,
      卖家责任退货数: r.sellerLiabilityQty,
      沃尔玛责任退货数: r.walmartLiabilityQty,
    }));
    exportToXLSX(rows, `Walmart_退货分析汇总_${activeDimension}_${activeMonth}`, 'Return_Analytics');
  };

  const handleExportLedger = () => {
    const rows = filteredLedger.map((r) => ({
      采购订单号_PO_NO: r.poNo,
      沃尔玛商品ID_ITEM_ID: r.itemId,
      退货数量_QUANTITY: r.quantity,
      退款金额_ORDER_AMOUNT: r.orderAmount,
      退货原因_RETURN_REASON: r.returnReason,
      是否仅退款_KEEP_IT: r.keepIt ? '仅退款 (True)' : '退货退款 (False)',
      责任归属_REFUND_COVERED_BY: r.refundCoveredBy === 'Walmart' ? '沃尔玛责任' : '卖家责任',
      退款处理状态_REFUND_STATUS: r.refundStatus,
      关联销售下单时间: r.matchedOrderDate || '未匹配',
      归属销售月份: r.matchedOrderMonth || '未匹配',
      对应线上商品SKU: r.matchedOnlineSku || '',
      对应内部SKU: r.matchedInternalSku || '',
      对应SPU: r.matchedSpu || '',
      对应产品类型: r.matchedProductType || '',
    }));
    exportToXLSX(rows, `Walmart_退货核算明细底账_${activeMonth}`, 'Return_Raw_Ledger');
  };

  // Helper for rendering SVG Donut Chart
  const renderDonutChart = (
    title: string,
    items: { name: string; value: number; amount?: number; percentage: number; color?: string }[],
    totalVal: number,
    tooltipContent?: string,
    centerUnit: string = '件'
  ) => {
    const palette = ['#0071dc', '#3b82f6', '#60a5fa', '#f59e0b', '#ef4444', '#10b981', '#8b5cf6', '#ec4899', '#94a3b8'];
    const radius = 70;
    const strokeWidth = 28;
    const center = 100;
    const circumference = 2 * Math.PI * radius;

    let accumulatedAngle = 0;

    return (
      <div className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-xs flex flex-col justify-between">
        <div>
          <div className="flex items-center justify-between pb-2 mb-3 border-b border-slate-100">
            <div className="flex items-center space-x-1.5">
              <h4 className="text-xs font-bold text-slate-900">{title}</h4>
              {tooltipContent && <HelpTooltip content={tooltipContent} />}
            </div>
            <span className="text-[10px] font-mono font-bold text-slate-600 bg-slate-100 px-2 py-0.5 rounded">
              总计: {totalVal.toLocaleString()} {centerUnit}
            </span>
          </div>

          {/* SVG Pie */}
          <div className="flex items-center justify-center my-3">
            <svg width="200" height="200" className="rotate-[-90deg] overflow-visible">
              <circle
                cx={center}
                cy={center}
                r={radius}
                fill="transparent"
                stroke="#f1f5f9"
                strokeWidth={strokeWidth}
              />
              {totalVal > 0 &&
                items.map((item, idx) => {
                  if (item.value <= 0) return null;
                  const ratio = item.value / totalVal;
                  const strokeDasharray = `${circumference * ratio} ${circumference * (1 - ratio)}`;
                  const strokeDashoffset = -accumulatedAngle;
                  accumulatedAngle += circumference * ratio;
                  const color = item.color || palette[idx % palette.length];

                  return (
                    <circle
                      key={item.name}
                      cx={center}
                      cy={center}
                      r={radius}
                      fill="transparent"
                      stroke={color}
                      strokeWidth={strokeWidth}
                      strokeDasharray={strokeDasharray}
                      strokeDashoffset={strokeDashoffset}
                      className="transition-all duration-300 hover:opacity-85 cursor-pointer"
                    >
                      <title>{`${item.name}: ${item.value.toLocaleString()}${centerUnit} (${item.percentage.toFixed(1)}%)`}</title>
                    </circle>
                  );
                })}
            </svg>
          </div>
        </div>

        {/* Legend */}
        <div className="space-y-1.5 mt-2 pt-2 border-t border-slate-100 max-h-36 overflow-y-auto pr-1">
          {items.slice(0, 6).map((item, idx) => {
            const color = item.color || palette[idx % palette.length];
            return (
              <div key={item.name} className="flex items-center justify-between text-[11px]">
                <div className="flex items-center space-x-1.5 truncate max-w-[140px]" title={item.name}>
                  <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: color }} />
                  <span className="truncate text-slate-700 font-medium">{item.name}</span>
                </div>
                <div className="font-mono text-slate-900 shrink-0 flex items-center space-x-2">
                  <span>{item.value.toLocaleString()}{centerUnit}</span>
                  <span className="text-[10px] text-slate-500 font-semibold w-10 text-right">
                    {item.percentage.toFixed(1)}%
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  // Handler to jump to Data Quality Center with current return analysis time context
  const handleJumpToQuality = () => {
    if (!onNavigateToQuality) return;

    let filterContext: QualityNavigationContext;

    if (timeMode === 'month') {
      const year = activeMonth !== 'ALL' && activeMonth.includes('-') ? activeMonth.split('-')[0] : 'ALL';
      filterContext = {
        category: 'sales',
        subTab: 'excluded',
        filterType: 'candidate',
        year: year,
        month: activeMonth,
        timeMode: 'month',
        timeLabel: activeMonth === 'ALL' ? '全部月份' : `${activeMonth}月`,
      };
    } else if (timeMode === 'quarter') {
      const year = activeQuarter !== 'ALL' && activeQuarter.includes('-') ? activeQuarter.split('-')[0] : 'ALL';
      filterContext = {
        category: 'sales',
        subTab: 'excluded',
        filterType: 'candidate',
        year: year,
        quarter: activeQuarter,
        month: 'ALL',
        timeMode: 'quarter',
        timeLabel: `${activeQuarter}季度`,
      };
    } else if (timeMode === 'year') {
      filterContext = {
        category: 'sales',
        subTab: 'excluded',
        filterType: 'candidate',
        year: activeYear,
        month: 'ALL',
        timeMode: 'year',
        timeLabel: `${activeYear}年`,
      };
    } else if (timeMode === 'custom') {
      filterContext = {
        category: 'sales',
        subTab: 'excluded',
        filterType: 'candidate',
        year: 'ALL',
        month: 'ALL',
        timeMode: 'custom',
        timeLabel: `${customRange[0]} 至 ${customRange[1]}`,
        customRange: customRange,
      };
    } else {
      filterContext = {
        category: 'sales',
        subTab: 'excluded',
        filterType: 'candidate',
        year: 'ALL',
        month: 'ALL',
        timeMode: 'all',
        timeLabel: '全部时间',
      };
    }

    onNavigateToQuality(filterContext);
  };

  return (
    <div className="space-y-5 animate-fadeIn">
      {/* 1. Top Header Banner */}
      <div className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-150">
          <div className="flex items-center space-x-2.5">
            <div className="w-8 h-8 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center font-bold shadow-xs shrink-0">
              <RotateCcw className="w-4 h-4" />
            </div>
            <div className="flex items-center space-x-2">
              <h2 className="text-base font-bold text-slate-900">退货数据分析</h2>
              <HelpTooltip
                title="退货分析业务口径"
                content="依据退货报表 PO_NO 与 ITEM_ID 匹配原销售订单下单时间与品类/SPU/SKU。已排除 Cancelled 状态记录，退货数据归集计入原销售产生月份进行闭环考核。"
              />
            </div>
          </div>

          <div className="flex items-center space-x-2">
            <button
              onClick={onOpenUpload}
              className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-200 text-xs font-semibold cursor-pointer transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5 text-rose-600" />
              <span>导入退货报表</span>
            </button>
          </div>
        </div>

        {/* 2. Time Dimension Selector Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 p-2.5 rounded-xl border border-slate-200 text-xs">
          <div className="flex items-center space-x-1.5 flex-wrap gap-y-1">
            <span className="text-slate-500 font-medium mr-1 flex items-center">
              <Clock className="w-3.5 h-3.5 mr-1 text-slate-400" />
              统计周期:
            </span>
            <button
              onClick={() => {
                setTimeMode('month');
                setCurrentPage(1);
              }}
              className={`px-3 py-1 rounded-lg font-medium cursor-pointer transition-all ${
                timeMode === 'month'
                  ? 'bg-rose-600 text-white font-semibold shadow-xs'
                  : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
              }`}
            >
              按月份
            </button>
            <button
              onClick={() => {
                setTimeMode('quarter');
                setCurrentPage(1);
              }}
              className={`px-3 py-1 rounded-lg font-medium cursor-pointer transition-all ${
                timeMode === 'quarter'
                  ? 'bg-rose-600 text-white font-semibold shadow-xs'
                  : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
              }`}
            >
              按季度
            </button>
            <button
              onClick={() => {
                setTimeMode('year');
                setCurrentPage(1);
              }}
              className={`px-3 py-1 rounded-lg font-medium cursor-pointer transition-all ${
                timeMode === 'year'
                  ? 'bg-rose-600 text-white font-semibold shadow-xs'
                  : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
              }`}
            >
              按年份
            </button>
            <button
              onClick={() => {
                setTimeMode('all');
                setCurrentPage(1);
              }}
              className={`px-3 py-1 rounded-lg font-medium cursor-pointer transition-all ${
                timeMode === 'all'
                  ? 'bg-rose-600 text-white font-semibold shadow-xs'
                  : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
              }`}
            >
              全部时间
            </button>
            <button
              onClick={() => {
                setTimeMode('custom');
                setCurrentPage(1);
              }}
              className={`px-3 py-1 rounded-lg font-medium cursor-pointer transition-all ${
                timeMode === 'custom'
                  ? 'bg-rose-600 text-white font-semibold shadow-xs'
                  : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
              }`}
            >
              自定义时间
            </button>
          </div>

          <div className="flex items-center space-x-2">
            {timeMode === 'month' && (
              <div className="flex items-center space-x-1.5">
                <span className="text-slate-500">月份:</span>
                <select
                  value={activeMonth}
                  onChange={(e) => {
                    setSelectedMonth(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="bg-white border border-slate-300 rounded-lg px-2.5 py-1 font-semibold text-slate-800 text-xs focus:outline-none focus:border-rose-500 cursor-pointer"
                >
                  <option value="ALL">全部月份累计 ({returnRecords.length} 笔退货)</option>
                  {availableMonths.map((m) => {
                    const retCount = returnCountByMonth.get(m) || 0;
                    return (
                      <option key={m} value={m}>
                        {m} {retCount > 0 ? `(${retCount} 笔退货)` : '(0 笔退货)'}
                      </option>
                    );
                  })}
                </select>
              </div>
            )}

            {timeMode === 'quarter' && (
              <div className="flex items-center space-x-1.5">
                <span className="text-slate-500">季度:</span>
                <select
                  value={activeQuarter}
                  onChange={(e) => {
                    setSelectedQuarter(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="bg-white border border-slate-300 rounded-lg px-2.5 py-1 font-semibold text-slate-800 text-xs focus:outline-none focus:border-rose-500 cursor-pointer"
                >
                  <option value="ALL">全部季度累计 ({returnRecords.length} 笔退货)</option>
                  {availableQuarters.map((q) => {
                    const retCount = returnCountByQuarter.get(q) || 0;
                    return (
                      <option key={q} value={q}>
                        {q} {retCount > 0 ? `(${retCount} 笔退货)` : '(0 笔退货)'}
                      </option>
                    );
                  })}
                </select>
              </div>
            )}

            {timeMode === 'year' && (
              <div className="flex items-center space-x-1.5">
                <span className="text-slate-500">年份:</span>
                <select
                  value={activeYear}
                  onChange={(e) => {
                    setSelectedYear(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="bg-white border border-slate-300 rounded-lg px-2.5 py-1 font-semibold text-slate-800 text-xs focus:outline-none focus:border-rose-500 cursor-pointer"
                >
                  <option value="ALL">全部年份累计 ({returnRecords.length} 笔退货)</option>
                  {availableYears.map((y) => {
                    const retCount = returnCountByYear.get(y) || 0;
                    return (
                      <option key={y} value={y}>
                        {y}年 {retCount > 0 ? `(${retCount} 笔退货)` : '(0 笔退货)'}
                      </option>
                    );
                  })}
                </select>
              </div>
            )}

            {timeMode === 'custom' && (
              <div className="flex items-center space-x-1.5">
                <span className="text-slate-500">起止日期:</span>
                <input
                  type="date"
                  value={customRange[0]}
                  onChange={(e) => {
                    setCustomRange([e.target.value, customRange[1]]);
                    setCurrentPage(1);
                  }}
                  className="bg-white border border-slate-300 rounded px-2 py-1 text-slate-700 text-xs focus:outline-none focus:border-rose-500"
                />
                <span className="text-slate-400">至</span>
                <input
                  type="date"
                  value={customRange[1]}
                  onChange={(e) => {
                    setCustomRange([customRange[0], e.target.value]);
                    setCurrentPage(1);
                  }}
                  className="bg-white border border-slate-300 rounded px-2 py-1 text-slate-700 text-xs focus:outline-none focus:border-rose-500"
                />
              </div>
            )}
          </div>
        </div>

        {/* 3. Summary KPI Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-1">
          {/* Card 1: Qty Return Rate */}
          <div className="bg-rose-50/50 border border-rose-200/80 rounded-xl p-3.5">
            <div className="flex items-center space-x-1 text-slate-600 text-[11px] font-medium">
              <span>退货数量 / 件数退货率</span>
              <HelpTooltip content="对应周期原销售订单产生的退货件数占原销售发货总件数的比例。" />
            </div>
            <div className="flex items-baseline space-x-2 mt-1">
              <span className="text-xl font-bold font-mono text-rose-700">
                {overview.totalReturnQty.toLocaleString()} 件
              </span>
              <span className="text-xs font-bold font-mono text-rose-800 bg-rose-100 px-1.5 py-0.2 rounded">
                {(overview.overallQtyReturnRate * 100).toFixed(2)}%
              </span>
            </div>
            <div className="text-[10px] text-slate-400 mt-1 font-mono">
              销售发货: {filteredSales.reduce((sum, s) => sum + s.salesQuantity, 0).toLocaleString()} 件
            </div>
          </div>

          {/* Card 2: Amount Return Rate */}
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5">
            <div className="flex items-center space-x-1 text-slate-600 text-[11px] font-medium">
              <span>退款金额 / 金额退货率</span>
              <HelpTooltip content="对应周期原销售订单产生的退款总金额占原销售总金额的比例。" />
            </div>
            <div className="flex items-baseline space-x-2 mt-1">
              <span className="text-xl font-bold font-mono text-slate-900">
                ${overview.totalReturnAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
              <span className="text-xs font-bold font-mono text-slate-700 bg-slate-200/80 px-1.5 py-0.2 rounded">
                {(overview.overallAmountReturnRate * 100).toFixed(2)}%
              </span>
            </div>
            <div className="text-[10px] text-slate-400 mt-1 font-mono">
              销售额: ${filteredSales.reduce((sum, s) => sum + s.finalSales, 0).toLocaleString('en-US', { maximumFractionDigits: 0 })}
            </div>
          </div>

          {/* Card 3: Order Return Rate */}
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5">
            <div className="flex items-center space-x-1 text-slate-600 text-[11px] font-medium">
              <span>退货订单数 / 订单退货率</span>
              <HelpTooltip content="发生退货的独立采购订单数 (去重 PO_NO) 占原销售总订单数的比例。" />
            </div>
            <div className="flex items-baseline space-x-2 mt-1">
              <span className="text-xl font-bold font-mono text-slate-900">
                {overview.totalReturnedOrders.toLocaleString()} 单
              </span>
              <span className="text-xs font-bold font-mono text-blue-700 bg-blue-50 px-1.5 py-0.2 rounded">
                {(overview.overallOrderReturnRate * 100).toFixed(2)}%
              </span>
            </div>
            <div className="text-[10px] text-slate-400 mt-1 font-mono">
              去重 PO 订单统计
            </div>
          </div>

          {/* Card 4: Keep It vs Return & Refund */}
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5">
            <div className="flex items-center space-x-1 text-slate-600 text-[11px] font-medium">
              <span>退款形式</span>
              <HelpTooltip content="KEEP_IT 判定：仅退款 (True) vs 退货退款 (False)。" />
            </div>
            <div className="mt-1 flex items-center justify-between text-xs">
              <div className="space-y-0.5">
                <span className="text-amber-700 font-bold block">仅退款: {overview.keepItQty} 件</span>
                <span className="text-[10px] text-amber-600 font-mono">{(overview.keepItRatio * 100).toFixed(1)}%</span>
              </div>
              <div className="space-y-0.5 text-right">
                <span className="text-blue-700 font-bold block">退货退款: {overview.returnRefundQty} 件</span>
                <span className="text-[10px] text-blue-600 font-mono">{(overview.returnRefundRatio * 100).toFixed(1)}%</span>
              </div>
            </div>
            <div className="w-full bg-slate-200 rounded-full h-1.5 mt-1.5 overflow-hidden flex">
              <div style={{ width: `${overview.keepItRatio * 100}%` }} className="bg-amber-500 h-full" />
              <div style={{ width: `${overview.returnRefundRatio * 100}%` }} className="bg-blue-600 h-full" />
            </div>
          </div>

          {/* Card 5: Liability Breakdown */}
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5">
            <div className="flex items-center space-x-1 text-slate-600 text-[11px] font-medium">
              <span>责任归属</span>
              <HelpTooltip content="REFUND_COVERED_BY 责任归属判定：卖家责任 vs 沃尔玛承担。" />
            </div>
            <div className="mt-1 flex items-center justify-between text-xs">
              <div className="space-y-0.5">
                <span className="text-rose-700 font-bold block">卖家: {overview.sellerLiabilityQty} 件</span>
                <span className="text-[10px] text-rose-600 font-mono">{(overview.sellerLiabilityRatio * 100).toFixed(1)}%</span>
              </div>
              <div className="space-y-0.5 text-right">
                <span className="text-blue-700 font-bold block">沃尔玛: {overview.walmartLiabilityQty} 件</span>
                <span className="text-[10px] text-blue-600 font-mono">{(overview.walmartLiabilityRatio * 100).toFixed(1)}%</span>
              </div>
            </div>
            <div className="w-full bg-slate-200 rounded-full h-1.5 mt-1.5 overflow-hidden flex">
              <div style={{ width: `${overview.sellerLiabilityRatio * 100}%` }} className="bg-rose-500 h-full" />
              <div style={{ width: `${overview.walmartLiabilityRatio * 100}%` }} className="bg-blue-600 h-full" />
            </div>
          </div>
        </div>
      </div>

      {/* 3.2 Un-rematched Cancelled Returns Alert Banner */}
      {filteredReturns.some((r) => r.isCancelledExcludedMatch) && (
        <div className="bg-gradient-to-r from-amber-50 to-orange-50 border-2 border-amber-300 rounded-2xl p-4 text-xs text-amber-950 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-xs animate-fadeIn">
          <div className="flex items-start space-x-3">
            <div className="w-9 h-9 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-xs mt-0.5">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <span className="font-bold text-sm text-amber-950">
                  发现 {filteredReturns.filter((r) => r.isCancelledExcludedMatch).length} 笔退货单关联销售单为 Cancelled（处于系统排除状态）
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-200 text-amber-900 border border-amber-300">
                  未匹配销售单
                </span>
              </div>
              <p className="mt-1 text-amber-900/90 leading-relaxed">
                排查发现：这些订单客户在平台申请了取消，但平台未能及时拦截仍旧发货，产生真实发货与退货。此类订单在平台仍计销售额，且应计入对应月份退货率。
                请前往【数据质量中心】一键重新匹配，重新匹配后将直接纳入销售核算底账并自动完成退货关联！
              </p>
            </div>
          </div>
          <button
            onClick={handleJumpToQuality}
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-amber-600 to-orange-600 hover:from-amber-700 hover:to-orange-700 text-white font-bold text-xs shrink-0 cursor-pointer shadow-md hover:shadow-lg transition-all"
          >
            前往数据质量中心重新匹配 &rarr;
          </button>
        </div>
      )}

      {/* 3.5 平台未及时取消已发货订单专项退货责任分析 (Requirement: 针对这些订单单独统计一下退货责任占比情况) */}
      {cancelledShippedAnalytics && cancelledShippedAnalytics.totalRecords > 0 && (
        <div className="bg-gradient-to-br from-amber-50/70 via-white to-orange-50/50 border-2 border-amber-300 rounded-2xl p-5 shadow-sm space-y-4 animate-fadeIn">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-amber-200">
            <div className="flex items-center space-x-2.5">
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-amber-500 to-orange-600 text-white flex items-center justify-center shadow-sm font-bold">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center space-x-2">
                  <h3 className="text-sm font-bold text-slate-900">
                    平台未及时取消已发货订单 · 专项退货责任分析
                  </h3>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300">
                    已计入对应月份退货率
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  客户申请取消后平台延误发货产生的退货独立归集，重点核对责任方归属并对账索赔
                </p>
              </div>
            </div>

            <div className="flex items-center space-x-2">
              <button
                onClick={() => {
                  setActiveDimension('ledger');
                  setFilterCancelledShippedOnly(!filterCancelledShippedOnly);
                  setCurrentPage(1);
                  document.getElementById('return-breakdown-table')?.scrollIntoView({ behavior: 'smooth' });
                }}
                className={`px-3 py-1.5 rounded-xl border text-xs font-bold cursor-pointer transition-all ${
                  filterCancelledShippedOnly && activeDimension === 'ledger'
                    ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                    : 'bg-white text-amber-900 border-amber-300 hover:bg-amber-50'
                }`}
              >
                {filterCancelledShippedOnly && activeDimension === 'ledger'
                  ? '显示全部退货明细'
                  : `在明细表中查看此类退货 (${cancelledShippedAnalytics.totalRecords} 笔)`}
              </button>
            </div>
          </div>

          {/* Metric Cards Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="bg-white p-3 rounded-xl border border-amber-200/90 shadow-2xs">
              <div className="text-[11px] text-slate-500 font-medium">涉及退款订单与件数</div>
              <div className="flex items-baseline space-x-1.5 mt-1">
                <span className="text-lg font-bold font-mono text-slate-900">
                  {cancelledShippedAnalytics.totalRecords}
                </span>
                <span className="text-xs text-slate-500">单 /</span>
                <span className="text-lg font-bold font-mono text-amber-700">
                  {cancelledShippedAnalytics.totalQty}
                </span>
                <span className="text-xs text-slate-500">件</span>
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5">平台取消延误产生退货</div>
            </div>

            <div className="bg-white p-3 rounded-xl border border-amber-200/90 shadow-2xs">
              <div className="text-[11px] text-slate-500 font-medium">涉及退款总金额</div>
              <div className="text-lg font-bold font-mono text-rose-700 mt-1">
                ${cancelledShippedAnalytics.totalAmount.toFixed(2)}
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5">
                占总退款额 {overview.totalReturnAmount > 0 ? ((cancelledShippedAnalytics.totalAmount / overview.totalReturnAmount) * 100).toFixed(1) : 0}%
              </div>
            </div>

            <div className="bg-white p-3 rounded-xl border border-blue-200 shadow-2xs">
              <div className="text-[11px] text-blue-700 font-medium flex items-center justify-between">
                <span>沃尔玛承担 (Walmart)</span>
                <span className="font-mono font-bold">{cancelledShippedAnalytics.walmartRatio.toFixed(1)}%</span>
              </div>
              <div className="text-lg font-bold font-mono text-blue-800 mt-1">
                ${cancelledShippedAnalytics.walmartAmount.toFixed(2)}
              </div>
              <div className="text-[10px] text-blue-600 mt-0.5 font-mono">
                {cancelledShippedAnalytics.walmartQty} 件 / 平台免责承担已赔付
              </div>
            </div>

            <div className="bg-white p-3 rounded-xl border border-rose-200 shadow-2xs">
              <div className="text-[11px] text-rose-700 font-medium flex items-center justify-between">
                <span>卖家承担 (Seller)</span>
                <span className="font-mono font-bold text-rose-800">{cancelledShippedAnalytics.sellerRatio.toFixed(1)}%</span>
              </div>
              <div className="text-lg font-bold font-mono text-rose-800 mt-1">
                ${cancelledShippedAnalytics.sellerAmount.toFixed(2)}
              </div>
              <div className="text-[10px] text-rose-600 mt-0.5 font-mono">
                {cancelledShippedAnalytics.sellerQty} 件 / 待申诉争议对账追偿
              </div>
            </div>
          </div>

          {/* Responsibility Progress Distribution Bar */}
          <div className="bg-white p-4 rounded-xl border border-amber-200/80 shadow-2xs space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold">
              <span className="text-slate-800">退货责任归属分布比例 (Liability Distribution)</span>
              <div className="flex items-center space-x-3 text-[11px]">
                <span className="flex items-center space-x-1">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#0071dc]" />
                  <span className="text-slate-600">沃尔玛承担: {cancelledShippedAnalytics.walmartRatio.toFixed(1)}%</span>
                </span>
                <span className="flex items-center space-x-1">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#ef4444]" />
                  <span className="text-slate-600">卖家承担: {cancelledShippedAnalytics.sellerRatio.toFixed(1)}%</span>
                </span>
              </div>
            </div>

            <div className="w-full bg-slate-100 rounded-full h-3 overflow-hidden flex shadow-inner">
              <div
                style={{ width: `${cancelledShippedAnalytics.walmartRatio}%` }}
                className="bg-[#0071dc] h-full transition-all duration-500"
                title={`沃尔玛承担: ${cancelledShippedAnalytics.walmartRatio.toFixed(1)}% ($${cancelledShippedAnalytics.walmartAmount.toFixed(2)})`}
              />
              <div
                style={{ width: `${cancelledShippedAnalytics.sellerRatio}%` }}
                className="bg-[#ef4444] h-full transition-all duration-500"
                title={`卖家承担: ${cancelledShippedAnalytics.sellerRatio.toFixed(1)}% ($${cancelledShippedAnalytics.sellerAmount.toFixed(2)})`}
              />
            </div>

            <div className="pt-2 text-xs text-amber-900/90 leading-relaxed bg-amber-50/50 p-2.5 rounded-lg border border-amber-200/60 mt-2">
              💡 <strong>责任归属与索赔建议</strong>：这些订单的退货是由于平台未能及时取消造成的。买家在发货前已明确申请取消，但因沃尔玛系统或仓库拦截延误仍旧出库，导致买家拒收或退回。
              <strong>对于当前判定为“卖家责任”的 ${cancelledShippedAnalytics.sellerAmount.toFixed(2)} 退款，建议卖家前往沃尔玛后台发起 Payment Dispute（索赔争议），提供买家取消时间早于发货时间的凭据，申请平台全额承担退款及退货运费！</strong>
            </div>
          </div>
        </div>
      )}

      {/* 4. Four Interactive Donut Charts (Requirement 5: Add Return Reason Share) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {renderDonutChart(
          '退货产品类型占比',
          pieData.productTypeShares,
          overview.totalReturnQty,
          '按品类多维统计退货件数与份额'
        )}

        {renderDonutChart(
          '退货原因占比',
          pieData.reasonShares,
          overview.totalReturnQty,
          '买家申请退款/退货主要原因分布（质量缺陷、拍错尺码、物流受损等）'
        )}

        {renderDonutChart(
          '责任归属占比',
          pieData.liabilityShares,
          overview.totalReturnQty,
          '沃尔玛官方承担 vs 卖家自行承担'
        )}

        {renderDonutChart(
          '退款形式占比',
          pieData.keepItShares,
          overview.totalReturnQty,
          '仅退款 (Keep It) vs 退货退款'
        )}
      </div>

      {/* 4.5 各退货原因产品 SPU 分布透视分析 (Requirement 5) */}
      <div className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-150">
          <div>
            <div className="flex items-center space-x-2">
              <BarChart3 className="w-4 h-4 text-rose-600" />
              <h3 className="text-sm font-bold text-slate-900">
                各退货原因的产品 SPU 分布透视分析
              </h3>
              <HelpTooltip content="多维交叉透视：洞察每类退货原因（如买家拍错、质量缺陷、尺寸问题等）在具体款式 SPU 上的分布集中度与退款件数占比。点击任意 SPU 可直接联动下方明细表。" />
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              深入透视每个退货原因中各款式 SPU 的分布情况 · 默认显示数量最多的前 5 款，支持动态切换窗口
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Reason Switcher */}
            <div className="flex items-center space-x-1.5 bg-slate-50 border border-slate-200 px-2.5 py-1 rounded-lg">
              <span className="text-xs text-slate-500 font-medium">退货原因:</span>
              <select
                value={selectedReasonForSpuDist}
                onChange={(e) => setSelectedReasonForSpuDist(e.target.value)}
                className="bg-transparent text-xs text-slate-800 font-bold focus:outline-none cursor-pointer max-w-[220px] truncate"
              >
                <option value="ALL">全部主要退货原因 (并排概览)</option>
                {reasonSpuDistributions.map((r) => (
                  <option key={r.reason} value={r.reason}>
                    {r.reason} ({r.totalCount} 件 / ${r.totalAmount.toFixed(0)})
                  </option>
                ))}
              </select>
            </div>

            {/* Display Window Switcher: 5, 10, 20, All */}
            <div className="flex items-center space-x-1 bg-slate-100 p-0.5 rounded-lg text-xs">
              <span className="text-[11px] text-slate-500 px-1.5 font-medium">SPU窗口:</span>
              {[5, 10, 20, 99999].map((limit) => (
                <button
                  key={limit}
                  type="button"
                  onClick={() => setSpuDisplayLimit(limit)}
                  className={`px-2 py-0.5 rounded-md font-semibold text-xs transition-all cursor-pointer ${
                    spuDisplayLimit === limit
                      ? 'bg-white text-rose-700 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {limit === 99999 ? '全部' : `前${limit}个${limit === 5 ? '(默认)' : ''}`}
                </button>
              ))}
            </div>

            {/* Metric Switcher: Qty vs Amount */}
            <div className="flex items-center space-x-1 bg-slate-100 p-0.5 rounded-lg text-xs">
              <button
                type="button"
                onClick={() => setSpuDistMetric('qty')}
                className={`px-2 py-0.5 rounded-md font-semibold text-xs transition-all cursor-pointer ${
                  spuDistMetric === 'qty'
                    ? 'bg-white text-blue-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                按件数
              </button>
              <button
                type="button"
                onClick={() => setSpuDistMetric('amount')}
                className={`px-2 py-0.5 rounded-md font-semibold text-xs transition-all cursor-pointer ${
                  spuDistMetric === 'amount'
                    ? 'bg-white text-blue-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                按退款额
              </button>
            </div>
          </div>
        </div>

        {/* Content of SPU distribution */}
        {reasonSpuDistributions.length === 0 ? (
          <div className="text-center py-8 text-slate-400 text-xs">暂无退货原因数据。</div>
        ) : selectedReasonForSpuDist === 'ALL' ? (
          /* Multi-Reason Grid View */
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {reasonSpuDistributions.slice(0, 6).map((item) => {
              const displayedSpus = spuDisplayLimit === 99999 ? item.spus : item.spus.slice(0, spuDisplayLimit);
              const maxVal = Math.max(...item.spus.map((s) => (spuDistMetric === 'qty' ? s.count : s.amount)), 1);

              return (
                <div
                  key={item.reason}
                  className="p-4 rounded-xl bg-slate-50 border border-slate-200 hover:border-slate-300 transition-all flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-center justify-between pb-2 mb-3 border-b border-slate-200">
                      <div className="truncate pr-2" title={item.reason}>
                        <span className="font-bold text-slate-800 text-xs">{item.reason}</span>
                      </div>
                      <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-rose-100 text-rose-800 shrink-0">
                        {item.totalCount} 件 · ${item.totalAmount.toFixed(0)}
                      </span>
                    </div>

                    <div className="space-y-2">
                      {displayedSpus.length === 0 ? (
                        <div className="text-slate-400 text-[11px] py-2 text-center">暂无 SPU 记录</div>
                      ) : (
                        displayedSpus.map((s, sIdx) => {
                          const val = spuDistMetric === 'qty' ? s.count : s.amount;
                          const barPct = Math.min(100, Math.max(8, (val / maxVal) * 100));

                          return (
                            <div
                              key={s.spu}
                              onClick={() => {
                                setActiveDimension('spu');
                                setSearchKeyword(s.spu);
                                setCurrentPage(1);
                                document.getElementById('return-breakdown-table')?.scrollIntoView({ behavior: 'smooth' });
                              }}
                              className="group cursor-pointer hover:bg-white p-1.5 rounded-lg transition-all"
                              title={`点击筛选该 SPU 明细 (${s.spu})`}
                            >
                              <div className="flex items-center justify-between text-xs mb-1">
                                <div className="flex items-center space-x-1.5">
                                  <span className="font-mono text-[10px] text-slate-400 w-3.5">#{sIdx + 1}</span>
                                  <span className="font-mono font-bold text-slate-900 group-hover:text-blue-600 transition-colors">
                                    {s.spu}
                                  </span>
                                </div>
                                <div className="flex items-center space-x-2 text-[11px] font-mono">
                                  <span className="text-slate-600">
                                    {spuDistMetric === 'qty' ? `${s.count} 件` : `$${s.amount.toFixed(1)}`}
                                  </span>
                                  <span className="text-slate-400 text-[10px]">
                                    ({s.percentage.toFixed(1)}%)
                                  </span>
                                </div>
                              </div>

                              <div className="w-full bg-slate-200 rounded-full h-1.5 overflow-hidden">
                                <div
                                  style={{ width: `${barPct}%` }}
                                  className="h-full rounded-full bg-gradient-to-r from-rose-500 to-amber-500 group-hover:from-blue-600 group-hover:to-indigo-600 transition-all"
                                />
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>

                  <div className="pt-3 mt-2 border-t border-slate-200 flex items-center justify-between text-[11px]">
                    <span className="text-slate-400 font-mono">涉及 {item.spus.length} 款 SPU</span>
                    <button
                      type="button"
                      onClick={() => setSelectedReasonForSpuDist(item.reason)}
                      className="text-blue-600 hover:text-blue-800 font-semibold cursor-pointer"
                    >
                      单项深入透视 ➔
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          /* Focused Single Reason View */
          (() => {
            const currentItem = reasonSpuDistributions.find((r) => r.reason === selectedReasonForSpuDist);
            if (!currentItem) return <div className="text-xs text-slate-400">未找到该原因数据。</div>;
            const displayedSpus = spuDisplayLimit === 99999 ? currentItem.spus : currentItem.spus.slice(0, spuDisplayLimit);
            const maxVal = Math.max(...currentItem.spus.map((s) => (spuDistMetric === 'qty' ? s.count : s.amount)), 1);

            return (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between p-3.5 rounded-xl bg-rose-50/60 border border-rose-200">
                  <div className="space-y-0.5">
                    <div className="flex items-center space-x-2">
                      <span className="font-bold text-rose-900 text-sm">{currentItem.reason}</span>
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-rose-200/80 text-rose-800">
                        当前透视原因
                      </span>
                    </div>
                    <p className="text-xs text-rose-700">
                      总退货量: <span className="font-mono font-bold">{currentItem.totalCount} 件</span> · 退款总额: <span className="font-mono font-bold">${currentItem.totalAmount.toFixed(2)}</span> · 涉及 <span className="font-mono font-bold">{currentItem.spus.length}</span> 款不同 SPU
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedReasonForSpuDist('ALL')}
                    className="px-3 py-1 rounded-lg bg-white border border-rose-300 text-rose-800 text-xs font-semibold hover:bg-rose-50 cursor-pointer"
                  >
                    返回全部原因概览
                  </button>
                </div>

                <div className="space-y-2.5">
                  {displayedSpus.length === 0 ? (
                    <div className="text-slate-400 text-xs py-4 text-center">该退货原因暂无 SPU 归集记录。</div>
                  ) : (
                    displayedSpus.map((s, idx) => {
                      const val = spuDistMetric === 'qty' ? s.count : s.amount;
                      const barPct = Math.min(100, Math.max(5, (val / maxVal) * 100));

                      return (
                        <div
                          key={s.spu}
                          onClick={() => {
                            setActiveDimension('spu');
                            setSearchKeyword(s.spu);
                            setCurrentPage(1);
                            document.getElementById('return-breakdown-table')?.scrollIntoView({ behavior: 'smooth' });
                          }}
                          className="p-3 rounded-xl bg-slate-50 border border-slate-200 hover:border-blue-400 hover:bg-blue-50/20 transition-all cursor-pointer group"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                            <div className="flex items-center space-x-2.5">
                              <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold font-mono ${idx < 3 ? 'bg-rose-500 text-white' : 'bg-slate-200 text-slate-700'}`}>
                                {idx + 1}
                              </span>
                              <span className="font-mono font-bold text-slate-900 text-sm group-hover:text-blue-700 transition-colors">
                                {s.spu}
                              </span>
                            </div>

                            <div className="flex items-center space-x-3 text-xs font-mono">
                              <span className="text-slate-800 font-bold">
                                {s.count} 件
                              </span>
                              <span className="text-slate-500">
                                ${s.amount.toFixed(2)}
                              </span>
                              <span className="px-1.5 py-0.5 rounded bg-slate-200 text-slate-800 font-bold text-[11px]">
                                该原因占比: {s.percentage.toFixed(1)}%
                              </span>
                              <span className="text-blue-600 text-[11px] font-sans opacity-0 group-hover:opacity-100 transition-opacity">
                                联动筛选明细 ➔
                              </span>
                            </div>
                          </div>

                          <div className="w-full bg-slate-200 rounded-full h-2.5 overflow-hidden">
                            <div
                              style={{ width: `${barPct}%` }}
                              className="h-full rounded-full bg-gradient-to-r from-rose-500 via-amber-500 to-emerald-500 transition-all duration-300"
                            />
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })()
        )}
      </div>

      {/* 5. Three-Level Multi-dimensional Analysis Table & Raw Ledger */}
      <div id="return-breakdown-table" className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-xs space-y-4">
        {/* Table Dimension Navigation Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-150">
          <div className="flex items-center space-x-2">
            <button
              onClick={() => {
                setActiveDimension('productType');
                setCurrentPage(1);
              }}
              className={`inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-all ${
                activeDimension === 'productType'
                  ? 'bg-rose-600 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>产品类型 ({byProductType.length})</span>
            </button>

            <button
              onClick={() => {
                setActiveDimension('spu');
                setCurrentPage(1);
              }}
              className={`inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-all ${
                activeDimension === 'spu'
                  ? 'bg-rose-600 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <Box className="w-3.5 h-3.5" />
              <span>产品 SPU ({bySpu.length})</span>
            </button>

            <button
              onClick={() => {
                setActiveDimension('sku');
                setCurrentPage(1);
              }}
              className={`inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-all ${
                activeDimension === 'sku'
                  ? 'bg-rose-600 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <Tag className="w-3.5 h-3.5" />
              <span>商品 SKU ({bySku.length})</span>
            </button>

            <button
              onClick={() => {
                setActiveDimension('ledger');
                setCurrentPage(1);
              }}
              className={`inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-all ${
                activeDimension === 'ledger'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <FileCheck className="w-3.5 h-3.5" />
              <span>退货明细底账 ({filteredReturns.length})</span>
            </button>
          </div>

          <div className="flex items-center space-x-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder={activeDimension === 'ledger' ? '检索订单号 / SKU / 原因...' : '检索当前维度名称...'}
                value={searchKeyword}
                onChange={(e) => {
                  setSearchKeyword(e.target.value);
                  setCurrentPage(1);
                }}
                className="bg-slate-50 border border-slate-250 rounded-lg pl-8 pr-3 py-1 text-xs text-slate-800 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-rose-500 w-52"
              />
            </div>

            <button
              onClick={activeDimension === 'ledger' ? handleExportLedger : handleExportSummary}
              className="inline-flex items-center space-x-1.5 px-3 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-250 text-xs font-medium cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-rose-600" />
              <span>导出当前报表</span>
            </button>
          </div>
        </div>

        {/* Dimension Table (Type / SPU / SKU) */}
        {activeDimension !== 'ledger' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs font-mono">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200 select-none">
                <tr>
                  <th className="py-2.5 px-3 font-semibold font-sans">
                    {activeDimension === 'productType' && '产品类型'}
                    {activeDimension === 'spu' && '产品 SPU'}
                    {activeDimension === 'sku' && '商品 SKU'}
                  </th>
                  <th className="py-2.5 px-3 text-right">销量 (件)</th>
                  <th className="py-2.5 px-3 text-right">销售额 ($)</th>
                  <th className="py-2.5 px-3 text-right text-rose-700 font-bold">退货量 (件)</th>
                  <th className="py-2.5 px-3 text-right text-rose-700 font-bold">
                    <span className="inline-flex items-center space-x-1 justify-end">
                      <span>件数退货率</span>
                      <HelpTooltip content="该维度退货件数 / 对应原单发货总件数" />
                    </span>
                  </th>
                  <th className="py-2.5 px-3 text-right">退货额 ($)</th>
                  <th className="py-2.5 px-3 text-right">
                    <span className="inline-flex items-center space-x-1 justify-end">
                      <span>金额退货率</span>
                      <HelpTooltip content="该维度退款金额 / 对应原单销售总额" />
                    </span>
                  </th>
                  <th className="py-2.5 px-3 text-center">仅退款 / 退货退款</th>
                  <th className="py-2.5 px-3 text-center">卖家 / 沃尔玛责任</th>
                  <th className="py-2.5 px-3 font-sans">主要退货原因</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-800">
                {paginatedData.map((row, idx) => {
                  const rateColor =
                    row.qtyReturnRate > 0.1
                      ? 'text-rose-700 bg-rose-50 border-rose-200 font-bold'
                      : row.qtyReturnRate > 0.05
                      ? 'text-amber-800 bg-amber-50 border-amber-200 font-semibold'
                      : 'text-emerald-700 bg-emerald-50 border-emerald-200 font-medium';

                  return (
                    <tr key={`${row.key}_${row.subLabel || ''}_${idx}`} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-2 px-3">
                        <div className="font-bold text-slate-900 font-sans">{row.label}</div>
                        {row.subLabel && <div className="text-[10px] text-slate-400 font-mono">{row.subLabel}</div>}
                      </td>
                      <td className="py-2 px-3 text-right text-slate-600">{row.salesQuantity.toLocaleString()}</td>
                      <td className="py-2 px-3 text-right text-slate-600">${row.finalSales.toLocaleString('en-US', { maximumFractionDigits: 0 })}</td>
                      <td className="py-2 px-3 text-right font-bold text-rose-700 font-mono">
                        {row.returnQuantity.toLocaleString()}
                      </td>
                      <td className="py-2 px-3 text-right font-mono">
                        <span className={`inline-block px-1.5 py-0.5 rounded border text-[11px] ${rateColor}`}>
                          {(row.qtyReturnRate * 100).toFixed(2)}%
                        </span>
                      </td>
                      <td className="py-2 px-3 text-right font-mono text-slate-900">
                        ${row.returnAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>
                      <td className="py-2 px-3 text-right font-mono text-slate-600">
                        {(row.amountReturnRate * 100).toFixed(2)}%
                      </td>
                      <td className="py-2 px-3 text-center text-[11px]">
                        <span className="text-amber-700 font-bold">{row.keepItQty}</span>
                        <span className="text-slate-300 mx-1">/</span>
                        <span className="text-blue-700 font-bold">{row.returnRefundQty}</span>
                      </td>
                      <td className="py-2 px-3 text-center text-[11px]">
                        <span className="text-rose-700 font-bold">{row.sellerLiabilityQty}</span>
                        <span className="text-slate-300 mx-1">/</span>
                        <span className="text-blue-700 font-bold">{row.walmartLiabilityQty}</span>
                      </td>
                      <td className="py-2 px-3 font-sans text-[11px]">
                        {row.topReasons.length > 0 ? (
                          <div className="flex flex-wrap gap-1">
                            {row.topReasons.map((tr, rIdx) => (
                              <span
                                key={`${tr.reason}_${rIdx}`}
                                className="px-1.5 py-0.2 rounded bg-slate-100 text-slate-600 border border-slate-250 truncate max-w-[150px]"
                                title={`${tr.reason} (${tr.count}次)`}
                              >
                                {tr.reason} ({tr.count})
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span className="text-slate-300">-</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {paginatedData.length === 0 && (
                  <tr>
                    <td colSpan={10} className="py-8 text-center text-slate-400">
                      当前筛选条件下暂无退货数据
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* Ledger View (Individual Return Records) */}
        {activeDimension === 'ledger' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs font-mono">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200 select-none">
                <tr>
                  <th className="py-2.5 px-3 font-semibold">PO_NO 订单号</th>
                  <th className="py-2.5 px-3">ITEM_ID 商品编码</th>
                  <th className="py-2.5 px-3">原销售月份</th>
                  <th className="py-2.5 px-3 text-right">退货数量</th>
                  <th className="py-2.5 px-3 text-right">退款金额</th>
                  <th className="py-2.5 px-3 text-center">仅退款 (KEEP_IT)</th>
                  <th className="py-2.5 px-3 text-center">责任归属</th>
                  <th className="py-2.5 px-3">退货原因 (RETURN_REASON)</th>
                  <th className="py-2.5 px-3">状态 (REFUND_STATUS)</th>
                  <th className="py-2.5 px-3">销售订单关联状态</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-800">
                {paginatedLedger.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-2 px-3 font-bold text-blue-700">{r.poNo}</td>
                    <td className="py-2 px-3 font-semibold text-slate-900">{r.itemId}</td>
                    <td className="py-2 px-3 font-mono text-slate-600">{r.matchedOrderMonth || '未匹配'}</td>
                    <td className="py-2 px-3 text-right font-bold text-rose-700">{r.quantity}</td>
                    <td className="py-2 px-3 text-right font-mono">${r.orderAmount.toFixed(2)}</td>
                    <td className="py-2 px-3 text-center">
                      {r.keepIt ? (
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300">
                          仅退款
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded text-[10px] font-medium bg-blue-50 text-blue-800 border border-blue-200">
                          退货退款
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-3 text-center">
                      {r.refundCoveredBy === 'Walmart' ? (
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-blue-100 text-blue-900 border border-blue-300">
                          沃尔玛责任
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-rose-100 text-rose-900 border border-rose-300">
                          卖家责任
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-3 text-slate-700 max-w-[180px] truncate" title={r.returnReason}>
                      {r.returnReason}
                    </td>
                    <td className="py-2 px-3">
                      <span className="text-[10px] font-mono bg-slate-100 text-slate-700 px-1.5 py-0.5 rounded">
                        {r.refundStatus}
                      </span>
                    </td>
                    <td className="py-2 px-3">
                      {r.isMatched ? (
                        <div className="flex flex-col space-y-1">
                          <span className="inline-flex items-center space-x-1 text-emerald-700 text-[11px] font-semibold">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>已穿透原单 ({r.matchedOrderDate || r.matchedOrderMonth})</span>
                          </span>
                          {r.isCancelledButShipped && (
                            <span
                              className="inline-flex items-center space-x-1 px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-medium w-fit"
                              title={r.cancelShippedNote || '客户申请取消，但平台未能及时拦截仍旧发货，造成后续退货'}
                            >
                              <AlertTriangle className="w-3 h-3 text-amber-600 shrink-0" />
                              <span>⚠️ 平台取消延误发货退货</span>
                            </span>
                          )}
                        </div>
                      ) : r.isCancelledExcludedMatch ? (
                        <div className="flex flex-col space-y-1">
                          <span className="inline-flex items-center space-x-1 text-amber-700 text-[11px] font-medium">
                            <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                            <span>匹配到被排除的Cancelled订单 ({r.matchedOrderMonth || '销售月份已识别'})</span>
                          </span>
                          {onNavigateToQuality && (
                            <button
                              onClick={handleJumpToQuality}
                              className="text-[10px] text-left text-blue-600 hover:text-blue-800 underline font-semibold flex items-center space-x-0.5 cursor-pointer"
                            >
                              <span>前往数据质量中心重新匹配纳入销售 &rarr;</span>
                            </button>
                          )}
                        </div>
                      ) : (
                        <span className="text-slate-400 text-[11px]">未在当前销售记录中找到原单</span>
                      )}
                    </td>
                  </tr>
                ))}
                {paginatedLedger.length === 0 && (
                  <tr>
                    <td colSpan={10} className="py-8 text-center text-slate-400">
                      当前筛选条件下暂无退货明细记录
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        <div className="flex items-center justify-between pt-3 border-t border-slate-150 text-xs">
          <span className="text-slate-500">
            显示第 {(currentPage - 1) * pageSize + 1} 至{' '}
            {Math.min(currentPage * pageSize, activeDimension === 'ledger' ? filteredLedger.length : currentTableData.length)}{' '}
            条，共 {activeDimension === 'ledger' ? filteredLedger.length : currentTableData.length} 条
          </span>

          <div className="flex items-center space-x-2">
            <button
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              disabled={currentPage <= 1}
              className="p-1 rounded border border-slate-300 text-slate-600 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed hover:bg-slate-100"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="font-mono text-slate-700 font-semibold">
              {currentPage} / {activeDimension === 'ledger' ? ledgerTotalPages : totalPages}
            </span>
            <button
              onClick={() => setCurrentPage((p) => Math.min(activeDimension === 'ledger' ? ledgerTotalPages : totalPages, p + 1))}
              disabled={currentPage >= (activeDimension === 'ledger' ? ledgerTotalPages : totalPages)}
              className="p-1 rounded border border-slate-300 text-slate-600 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed hover:bg-slate-100"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
