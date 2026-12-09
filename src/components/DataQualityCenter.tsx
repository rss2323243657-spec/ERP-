import React, { useState, useMemo, useEffect } from 'react';
import {
  FileCheck2,
  AlertTriangle,
  XCircle,
  Download,
  CheckCircle2,
  Plus,
  Coins,
  RefreshCw,
  Edit3,
  RotateCcw,
  Info,
  ChevronLeft,
  ChevronRight,
  TrendingUp,
  Package,
  Layers,
  Search,
  Check,
  HelpCircle,
  FileText,
  Clock,
  Calendar,
} from 'lucide-react';
import {
  AdjustmentRecord,
  ExcludedRecord,
  ProcessingLog,
  StandardSalesRecord,
  StandardReturnRecord,
  ProductMappingItem,
} from '../types/sales';
import {
  exportToXLSX,
  exportToCSV,
  formatAdjustmentsForExport,
  formatExcludedForExport,
} from '../services/exporter';
import {
  DEFAULT_MONTHLY_EXCHANGE_RATES,
  FALLBACK_EXCHANGE_RATE,
  findCancelledShippedCandidates,
  parseDateString,
} from '../services/dataProcessor';
import { QualityNavigationContext } from './ReturnAnalyticsTab';

interface DataQualityCenterProps {
  adjustments: AdjustmentRecord[];
  excluded: ExcludedRecord[];
  cleanRecords: StandardSalesRecord[];
  returnRecords?: StandardReturnRecord[];
  productMappings?: Map<string, ProductMappingItem>;
  logs: ProcessingLog[];
  onAddProductMapping: (mapping: ProductMappingItem) => void;
  monthlyExchangeRates?: Record<string, number>;
  onSyncExchangeRates?: (rates: Record<string, number>) => void;
  onRematchCancelledOrders?: (orderIds?: string[]) => Promise<void> | void;
  onNavigateToReturns?: () => void;
  navigationContext?: QualityNavigationContext | null;
  onClearNavigationContext?: () => void;
}

export const DataQualityCenter: React.FC<DataQualityCenterProps> = ({
  adjustments,
  excluded,
  cleanRecords,
  returnRecords = [],
  productMappings = new Map(),
  logs,
  onAddProductMapping,
  monthlyExchangeRates = {},
  onSyncExchangeRates,
  onRematchCancelledOrders,
  onNavigateToReturns,
  navigationContext,
  onClearNavigationContext,
}) => {
  // Requirement 2: Three distinct Quality Categories + System Logs & Rules
  const [primaryCategory, setPrimaryCategory] = useState<'sales' | 'returns' | 'mappings' | 'logs'>('sales');

  // Sub-tabs per category
  const [salesSubTab, setSalesSubTab] = useState<'rates' | 'adjustments' | 'excluded'>('rates');
  const [returnsSubTab, setReturnsSubTab] = useState<'matching' | 'liability' | 'cancelled'>('matching');
  const [mappingsSubTab, setMappingsSubTab] = useState<'unmappedSales' | 'unmappedReturns' | 'allMappings'>('unmappedSales');

  // Exchange Rates state
  const [editingRates, setEditingRates] = useState<Record<string, number>>({ ...monthlyExchangeRates });
  const [rateFeedback, setRateFeedback] = useState<string | null>(null);
  const [syncMonthScope, setSyncMonthScope] = useState<string>('ALL');

  // Pagination states
  const [adjPage, setAdjPage] = useState<number>(1);
  const [adjPageSize, setAdjPageSize] = useState<number>(20);

  const [excPage, setExcPage] = useState<number>(1);
  const [excPageSize, setExcPageSize] = useState<number>(20);

  const [ratePage, setRatePage] = useState<number>(1);
  const [ratePageSize, setRatePageSize] = useState<number>(20);

  const [retMatchPage, setRetMatchPage] = useState<number>(1);
  const [retMatchPageSize, setRetMatchPageSize] = useState<number>(20);

  const [retLiabPage, setRetLiabPage] = useState<number>(1);
  const [retLiabPageSize, setRetLiabPageSize] = useState<number>(20);

  const [unmapSalesPage, setUnmapSalesPage] = useState<number>(1);
  const [unmapSalesPageSize, setUnmapSalesPageSize] = useState<number>(20);

  const [unmapRetPage, setUnmapRetPage] = useState<number>(1);
  const [unmapRetPageSize, setUnmapRetPageSize] = useState<number>(20);

  const [allMapPage, setAllMapPage] = useState<number>(1);
  const [allMapPageSize, setAllMapPageSize] = useState<number>(20);

  // Search keywords for detail tables
  const [mappingSearch, setMappingSearch] = useState('');
  const [returnSearch, setReturnSearch] = useState('');

  // Requirement 3: Add/Edit Product Mapping State with explicit Item ID support
  const [newSkuMapping, setNewSkuMapping] = useState<{ sku: string; itemId: string; spu: string; productType: string }>({
    sku: '',
    itemId: '',
    spu: '',
    productType: '',
  });
  const [showAddModal, setShowAddModal] = useState(false);

  // Cancelled-but-Shipped Candidate Detection (平台未及时取消但已发货/退货)
  const { candidateOrders, matchedReturnMap } = useMemo(() => {
    return findCancelledShippedCandidates(excluded, returnRecords);
  }, [excluded, returnRecords]);

  // Excluded records sub-type, timeMode, year, month, quarter, custom range and search filters
  const [excludedFilterType, setExcludedFilterType] = useState<'all' | 'candidate' | 'zeroPrice'>('all');
  const [excludedTimeMode, setExcludedTimeMode] = useState<'month' | 'quarter' | 'year' | 'all' | 'custom'>('month');
  const [excludedYearFilter, setExcludedYearFilter] = useState<string>('ALL');
  const [excludedMonthFilter, setExcludedMonthFilter] = useState<string>('ALL');
  const [excludedQuarterFilter, setExcludedQuarterFilter] = useState<string>('ALL');
  const [excludedCustomRange, setExcludedCustomRange] = useState<[string, string]>(['', '']);
  const [excludedSearchTerm, setExcludedSearchTerm] = useState<string>('');
  const [isRematching, setIsRematching] = useState(false);
  const [rematchToast, setRematchToast] = useState<string | null>(null);

  // Synchronize navigation context from Return Analytics
  useEffect(() => {
    if (navigationContext) {
      if (navigationContext.category) setPrimaryCategory(navigationContext.category);
      if (navigationContext.subTab) {
        if (navigationContext.subTab === 'excluded' || navigationContext.subTab === 'adjustments' || navigationContext.subTab === 'rates') {
          setSalesSubTab(navigationContext.subTab);
        }
      }
      if (navigationContext.timeMode) {
        setExcludedTimeMode(navigationContext.timeMode);
      }
      if (navigationContext.filterType) {
        setExcludedFilterType(navigationContext.filterType);
      }
      if (navigationContext.year) {
        setExcludedYearFilter(navigationContext.year);
      } else {
        setExcludedYearFilter('ALL');
      }
      if (navigationContext.month) {
        setExcludedMonthFilter(navigationContext.month);
      } else {
        setExcludedMonthFilter('ALL');
      }
      if (navigationContext.quarter) {
        setExcludedQuarterFilter(navigationContext.quarter);
      } else {
        setExcludedQuarterFilter('ALL');
      }
      if (navigationContext.customRange) {
        setExcludedCustomRange(navigationContext.customRange);
      } else {
        setExcludedCustomRange(['', '']);
      }
      setExcPage(1);
    }
  }, [navigationContext]);

  // Extract all available years, months, and quarters from excluded records
  const {
    availableYears,
    yearCounts,
    availableMonthsByYear,
    monthCounts,
    allAvailableMonths,
    availableQuartersByYear,
    quarterCounts,
    allAvailableQuarters,
  } = useMemo(() => {
    const yearsSet = new Set<string>();
    const monthsSet = new Set<string>();
    const quartersSet = new Set<string>();
    const yearCountsMap = new Map<string, number>();
    const monthCountsMap = new Map<string, number>();
    const quarterCountsMap = new Map<string, number>();
    const monthsByYearMap = new Map<string, Set<string>>();
    const quartersByYearMap = new Map<string, Set<string>>();

    excluded.forEach((ex) => {
      if (ex.orderTime) {
        const parsed = parseDateString(ex.orderTime);
        if (parsed.year) {
          const yStr = String(parsed.year);
          yearsSet.add(yStr);
          yearCountsMap.set(yStr, (yearCountsMap.get(yStr) || 0) + 1);

          if (!monthsByYearMap.has(yStr)) {
            monthsByYearMap.set(yStr, new Set());
          }
          if (parsed.month) {
            monthsByYearMap.get(yStr)!.add(parsed.month);
          }

          if (!quartersByYearMap.has(yStr)) {
            quartersByYearMap.set(yStr, new Set());
          }
          if (parsed.quarter) {
            quartersByYearMap.get(yStr)!.add(parsed.quarter);
          }
        }
        if (parsed.month) {
          monthsSet.add(parsed.month);
          monthCountsMap.set(parsed.month, (monthCountsMap.get(parsed.month) || 0) + 1);
        }
        if (parsed.quarter) {
          quartersSet.add(parsed.quarter);
          quarterCountsMap.set(parsed.quarter, (quarterCountsMap.get(parsed.quarter) || 0) + 1);
        }
      }
    });

    const sortedYears = Array.from(yearsSet).sort().reverse();
    const sortedMonths = Array.from(monthsSet).sort().reverse();
    const sortedQuarters = Array.from(quartersSet).sort().reverse();

    return {
      availableYears: sortedYears,
      yearCounts: yearCountsMap,
      allAvailableMonths: sortedMonths,
      monthCounts: monthCountsMap,
      availableMonthsByYear: monthsByYearMap,
      allAvailableQuarters: sortedQuarters,
      quarterCounts: quarterCountsMap,
      availableQuartersByYear: quartersByYearMap,
    };
  }, [excluded]);

  const monthsToDisplay = useMemo(() => {
    if (excludedYearFilter !== 'ALL') {
      const yearMonths = availableMonthsByYear.get(excludedYearFilter);
      return yearMonths ? Array.from(yearMonths).sort().reverse() : [];
    }
    return allAvailableMonths;
  }, [excludedYearFilter, availableMonthsByYear, allAvailableMonths]);

  const quartersToDisplay = useMemo(() => {
    if (excludedYearFilter !== 'ALL') {
      const yearQuarters = availableQuartersByYear.get(excludedYearFilter);
      return yearQuarters ? Array.from(yearQuarters).sort().reverse() : [];
    }
    return allAvailableQuarters;
  }, [excludedYearFilter, availableQuartersByYear, allAvailableQuarters]);

  // Filter excluded orders based on active time mode (year, month, quarter, custom range) and search keyword
  const periodAndSearchFilteredExcluded = useMemo(() => {
    return excluded.filter((item) => {
      // 1. Date/Time filters based on excludedTimeMode
      if (excludedTimeMode !== 'all') {
        const parsed = parseDateString(item.orderTime);
        if (excludedTimeMode === 'month') {
          if (excludedYearFilter !== 'ALL' && String(parsed.year) !== excludedYearFilter) return false;
          if (excludedMonthFilter !== 'ALL' && parsed.month !== excludedMonthFilter) return false;
        } else if (excludedTimeMode === 'quarter') {
          if (excludedYearFilter !== 'ALL' && String(parsed.year) !== excludedYearFilter) return false;
          if (excludedQuarterFilter !== 'ALL' && parsed.quarter !== excludedQuarterFilter) return false;
        } else if (excludedTimeMode === 'year') {
          if (excludedYearFilter !== 'ALL' && String(parsed.year) !== excludedYearFilter) return false;
        } else if (excludedTimeMode === 'custom') {
          if (excludedCustomRange && (excludedCustomRange[0] || excludedCustomRange[1])) {
            if (excludedCustomRange[0] && parsed.dateOnly < excludedCustomRange[0]) return false;
            if (excludedCustomRange[1] && parsed.dateOnly > excludedCustomRange[1]) return false;
          }
        }
      }

      // 2. Search keyword
      if (excludedSearchTerm) {
        const term = excludedSearchTerm.toLowerCase();
        const matchOrderId = item.orderId.toLowerCase().includes(term);
        const matchSku = item.onlineProductSKU.toLowerCase().includes(term);
        const matchReason = (item.excludeReason || '').toLowerCase().includes(term);
        if (!matchOrderId && !matchSku && !matchReason) return false;
      }

      return true;
    });
  }, [
    excluded,
    excludedTimeMode,
    excludedYearFilter,
    excludedMonthFilter,
    excludedQuarterFilter,
    excludedCustomRange,
    excludedSearchTerm,
  ]);

  // Candidate orders and counts in current filtered period
  const filteredCandidateOrders = useMemo(() => {
    return periodAndSearchFilteredExcluded.filter((item) =>
      candidateOrders.some((c) => c.id === item.id || c.orderId === item.orderId)
    );
  }, [periodAndSearchFilteredExcluded, candidateOrders]);

  const totalPeriodExcludedCount = periodAndSearchFilteredExcluded.length;
  const candidatePeriodCount = filteredCandidateOrders.length;
  const zeroPricePeriodCount = useMemo(() => {
    return periodAndSearchFilteredExcluded.filter((item) => item.excludeReason.includes('Unit Price = 0')).length;
  }, [periodAndSearchFilteredExcluded]);

  // Final records to render in table based on excludedFilterType ('all' | 'candidate' | 'zeroPrice')
  const filteredExcluded = useMemo(() => {
    if (excludedFilterType === 'candidate') {
      return filteredCandidateOrders;
    }
    if (excludedFilterType === 'zeroPrice') {
      return periodAndSearchFilteredExcluded.filter((item) => item.excludeReason.includes('Unit Price = 0'));
    }
    return periodAndSearchFilteredExcluded;
  }, [periodAndSearchFilteredExcluded, excludedFilterType, filteredCandidateOrders]);

  // 1. Sales Quality Metrics
  const totalClean = cleanRecords.length;
  const totalCleanSalesUSD = cleanRecords.reduce((acc, r) => acc + r.finalSales, 0);
  const totalExcluded = excluded.length;
  const cancelledCount = excluded.filter((e) => e.excludeReason.includes('Cancelled')).length;
  const zeroPriceCount = excluded.filter((e) => e.excludeReason.includes('Unit Price = 0')).length;
  const mismatchCount = adjustments.length;

  const unmappedRecords = cleanRecords.filter((r) => r.isUnmapped);
  const unmappedSkuSet = Array.from(new Set(unmappedRecords.map((r) => r.onlineProductSKU)));

  // 2. Return Quality Metrics
  const totalReturnsCount = returnRecords.length;
  const validReturns = returnRecords.filter((r) => !r.isCancelled);
  const cancelledReturns = returnRecords.filter((r) => r.isCancelled);
  const matchedReturns = returnRecords.filter((r) => r.isMatched);
  const unmatchedReturns = returnRecords.filter((r) => !r.isMatched);
  const keepItReturns = returnRecords.filter((r) => r.keepIt);
  const returnRefundReturns = returnRecords.filter((r) => !r.keepIt);
  const sellerLiabilityReturns = returnRecords.filter((r) => r.refundCoveredBy === 'Seller');
  const walmartLiabilityReturns = returnRecords.filter((r) => r.refundCoveredBy === 'Walmart');
  const matchRate = totalReturnsCount > 0 ? (matchedReturns.length / totalReturnsCount) * 100 : 0;

  // 3. Mapping Quality Metrics
  // Deduplicate unique mapping rules
  const uniqueMappingsList = useMemo(() => {
    const map = new Map<string, ProductMappingItem>();
    for (const m of productMappings.values()) {
      const canonKey = `${(m.SKU || '').trim().toUpperCase()}|${(m.itemId || '').trim().toUpperCase()}`;
      if (canonKey !== '|' && !map.has(canonKey)) {
        map.set(canonKey, m);
      }
    }
    return Array.from(map.values());
  }, [productMappings]);

  const mappingsWithItemId = uniqueMappingsList.filter((m) => !!m.itemId);

  // Unmapped Return items (items with unmapped SPU or productType)
  const unmappedReturnItems = useMemo(() => {
    const itemMap = new Map<string, { itemId: string; count: number; amount: number; reason: string }>();
    returnRecords.forEach((r) => {
      const isUnmapped = !r.matchedSpu || r.matchedSpu === '未归类SPU' || !r.matchedProductType || r.matchedProductType === '未归类品类';
      if (isUnmapped) {
        const idKey = r.itemId || r.matchedOnlineSku || 'UNKNOWN_ITEM';
        const existing = itemMap.get(idKey);
        if (existing) {
          existing.count += r.quantity;
          existing.amount += r.orderAmount;
        } else {
          itemMap.set(idKey, {
            itemId: idKey,
            count: r.quantity,
            amount: r.orderAmount,
            reason: r.returnReason || '未注明原因',
          });
        }
      }
    });
    return Array.from(itemMap.values()).sort((a, b) => b.count - a.count);
  }, [returnRecords]);

  const salesMappingCoverage = totalClean > 0 ? ((totalClean - unmappedRecords.length) / totalClean) * 100 : 100;
  const returnMappingCoverage = totalReturnsCount > 0 ? ((totalReturnsCount - unmappedReturnItems.reduce((acc, i) => acc + i.count, 0)) / totalReturnsCount) * 100 : 100;

  // Monthly stats for exchange rates
  const monthlyStats = useMemo(() => {
    const map = new Map<
      string,
      {
        month: string;
        orderCount: number;
        salesQty: number;
        finalSalesUSD: number;
        totalCostCNY: number;
        totalCostUSD: number;
        basicGrossProfitUSD: number;
      }
    >();

    cleanRecords.forEach((r) => {
      const m = r.month || '2026-09';
      let stat = map.get(m);
      if (!stat) {
        stat = {
          month: m,
          orderCount: 0,
          salesQty: 0,
          finalSalesUSD: 0,
          totalCostCNY: 0,
          totalCostUSD: 0,
          basicGrossProfitUSD: 0,
        };
        map.set(m, stat);
      }
      stat.orderCount += 1;
      stat.salesQty += r.salesQuantity;
      stat.finalSalesUSD += r.finalSales;
      const cnyCost = r.salesCostCNY ?? (r.salesQuantity * (r.productCostCNY ?? r.productCost * 7.2));
      stat.totalCostCNY += cnyCost;
      stat.totalCostUSD += r.salesCost;
      stat.basicGrossProfitUSD += r.basicGrossProfit;
    });

    if (map.size === 0) {
      ['2026-10', '2026-09', '2026-08'].forEach((m) => {
        map.set(m, {
          month: m,
          orderCount: 0,
          salesQty: 0,
          finalSalesUSD: 0,
          totalCostCNY: 0,
          totalCostUSD: 0,
          basicGrossProfitUSD: 0,
        });
      });
    }

    return Array.from(map.values()).sort((a, b) => b.month.localeCompare(a.month));
  }, [cleanRecords]);

  // Handle rate input change
  const handleRateChange = (month: string, val: string) => {
    const num = parseFloat(val);
    setEditingRates((prev) => ({
      ...prev,
      [month]: isNaN(num) ? 0 : num,
    }));
  };

  // Sync rates
  const handleApplySync = (targetMonth?: string) => {
    const scope = targetMonth || syncMonthScope;
    if (!onSyncExchangeRates) return;
    if (scope === 'ALL') {
      onSyncExchangeRates(editingRates);
      setRateFeedback('全部月份汇率已成功同步并立即重新核算全部销售数据！');
    } else {
      const targetRate =
        editingRates[scope] ??
        monthlyExchangeRates[scope] ??
        DEFAULT_MONTHLY_EXCHANGE_RATES[scope] ??
        FALLBACK_EXCHANGE_RATE;
      const merged = { ...monthlyExchangeRates, ...editingRates, [scope]: targetRate };
      onSyncExchangeRates(merged);
      setRateFeedback(`已单独同步【${scope}】月份结算汇率 (${targetRate}) 并重新核算销售数据！`);
    }
    setTimeout(() => setRateFeedback(null), 3500);
  };

  const handleResetDefaults = () => {
    setEditingRates({ ...DEFAULT_MONTHLY_EXCHANGE_RATES });
    if (onSyncExchangeRates) {
      onSyncExchangeRates({ ...DEFAULT_MONTHLY_EXCHANGE_RATES });
      setRateFeedback('已重置为基准汇率表并重新核算！');
      setTimeout(() => setRateFeedback(null), 3000);
    }
  };

  // Export handlers
  const handleExportAdjustments = (fmt: 'xlsx' | 'csv') => {
    const formatted = formatAdjustmentsForExport(adjustments);
    if (fmt === 'xlsx') exportToXLSX(formatted, '销售额修正明细表_商品数量不等于发货数量', 'Adjustments');
    else exportToCSV(formatted, '销售额修正明细表_商品数量不等于发货数量');
  };

  const handleExportExcluded = (fmt: 'xlsx' | 'csv') => {
    const formatted = formatExcludedForExport(excluded);
    if (fmt === 'xlsx') exportToXLSX(formatted, '被排除订单明细表', 'Excluded');
    else exportToCSV(formatted, '被排除订单明细表');
  };

  const handleExportReturnMatching = () => {
    const rows = returnRecords.map((r) => ({
      PO订单号: r.poNo,
      客户订单号: r.customerOrderNo || '',
      商品编号_ItemID: r.itemId,
      退款金额_USD: r.orderAmount,
      退货数量: r.quantity,
      是否成功匹配销售订单: r.isMatched ? '是' : '否',
      关联销售下单月份: r.matchedOrderMonth || '未匹配',
      关联销售下单日期: r.matchedOrderDate || '未匹配',
      匹配到SPU: r.matchedSpu || '未归类',
      匹配到品类: r.matchedProductType || '未归类',
      退款形式: r.keepIt ? '仅退款 (Keep It = True)' : '退货退款 (False)',
      责任承担方: r.refundCoveredBy,
      退款状态: r.refundStatus,
      未匹配说明: r.unmatchedReason || '',
    }));
    exportToXLSX(rows, 'Walmart_退货与销售订单匹配核查表', 'Return_Matching');
  };

  const handleExportMappings = () => {
    const rows = uniqueMappingsList.map((m) => ({
      线上商品SKU: m.SKU,
      'Item ID (商品ID)': m.itemId || '',
      SPU: m.SPU,
      产品类型: m.productType,
    }));
    exportToXLSX(rows, 'Walmart_产品映射规则库_含ItemID', 'Product_Mappings');
  };

  const submitNewMapping = (e: React.FormEvent) => {
    e.preventDefault();
    if ((!newSkuMapping.sku && !newSkuMapping.itemId) || !newSkuMapping.spu) return;
    onAddProductMapping({
      SKU: newSkuMapping.sku || newSkuMapping.itemId,
      itemId: newSkuMapping.itemId || undefined,
      SPU: newSkuMapping.spu,
      productType: newSkuMapping.productType || 'General Category',
    });
    setNewSkuMapping({ sku: '', itemId: '', spu: '', productType: '' });
    setShowAddModal(false);
  };

  // Filtered mapping rules
  const filteredMappings = useMemo(() => {
    if (!mappingSearch) return uniqueMappingsList;
    const term = mappingSearch.toLowerCase();
    return uniqueMappingsList.filter(
      (m) =>
        m.SKU.toLowerCase().includes(term) ||
        (m.itemId && m.itemId.toLowerCase().includes(term)) ||
        m.SPU.toLowerCase().includes(term) ||
        m.productType.toLowerCase().includes(term)
    );
  }, [uniqueMappingsList, mappingSearch]);

  // Filtered returns table
  const filteredReturnRecords = useMemo(() => {
    if (!returnSearch) return returnRecords;
    const term = returnSearch.toLowerCase();
    return returnRecords.filter(
      (r) =>
        r.poNo.toLowerCase().includes(term) ||
        r.itemId.toLowerCase().includes(term) ||
        (r.matchedSpu && r.matchedSpu.toLowerCase().includes(term)) ||
        (r.matchedOnlineSku && r.matchedOnlineSku.toLowerCase().includes(term)) ||
        r.returnReason.toLowerCase().includes(term)
    );
  }, [returnRecords, returnSearch]);

  return (
    <div className="space-y-6">
      {/* ============================================================== */}
      {/* 1. PRIMARY QUALITY CATEGORY SWITCHER (Requirement 2)           */}
      {/* ============================================================== */}
      <div className="bg-white border border-slate-200/90 rounded-2xl p-2.5 shadow-xs flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            onClick={() => setPrimaryCategory('sales')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center space-x-2 ${
              primaryCategory === 'sales'
                ? 'bg-blue-600 text-white shadow-sm ring-2 ring-blue-500/20'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200/80'
            }`}
          >
            <TrendingUp className="w-4 h-4" />
            <span>销售数据质量中心</span>
            <span className={`px-1.5 py-0.2 rounded text-[10px] font-mono ${primaryCategory === 'sales' ? 'bg-blue-700 text-white' : 'bg-slate-200 text-slate-600'}`}>
              {totalClean.toLocaleString()}
            </span>
          </button>

          <button
            onClick={() => setPrimaryCategory('returns')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center space-x-2 ${
              primaryCategory === 'returns'
                ? 'bg-rose-600 text-white shadow-sm ring-2 ring-rose-500/20'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200/80'
            }`}
          >
            <Package className="w-4 h-4" />
            <span>退货数据质量中心</span>
            <span className={`px-1.5 py-0.2 rounded text-[10px] font-mono ${primaryCategory === 'returns' ? 'bg-rose-700 text-white' : 'bg-slate-200 text-slate-600'}`}>
              {totalReturnsCount.toLocaleString()}
            </span>
          </button>

          <button
            onClick={() => setPrimaryCategory('mappings')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center space-x-2 ${
              primaryCategory === 'mappings'
                ? 'bg-indigo-600 text-white shadow-sm ring-2 ring-indigo-500/20'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200/80'
            }`}
          >
            <Layers className="w-4 h-4" />
            <span>映射数据质量中心</span>
            <span className={`px-1.5 py-0.2 rounded text-[10px] font-mono ${primaryCategory === 'mappings' ? 'bg-indigo-700 text-white' : 'bg-slate-200 text-slate-600'}`}>
              {uniqueMappingsList.length} 条
            </span>
          </button>

          <button
            onClick={() => setPrimaryCategory('logs')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center space-x-2 ${
              primaryCategory === 'logs'
                ? 'bg-slate-800 text-white shadow-sm'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200/80'
            }`}
          >
            <FileText className="w-4 h-4" />
            <span>导入解析日志 & 规则</span>
            <span className={`px-1.5 py-0.2 rounded text-[10px] font-mono ${primaryCategory === 'logs' ? 'bg-slate-900 text-white' : 'bg-slate-200 text-slate-600'}`}>
              {logs.length}
            </span>
          </button>
        </div>

        <div className="flex items-center space-x-2 text-xs text-slate-500 pr-2">
          <HelpCircle className="w-3.5 h-3.5 text-slate-400" />
          <span>全链路数据质量检验体系：分销售、退货、映射三级透明追溯</span>
        </div>
      </div>

      {/* ============================================================== */}
      {/* CATEGORY 1: 销售数据质量 (SALES DATA QUALITY)                 */}
      {/* ============================================================== */}
      {primaryCategory === 'sales' && (
        <div className="space-y-5 animate-fadeIn">
          {/* Summary Cards */}
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
            <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs">
              <div className="text-[11px] text-slate-500 font-medium">有效销售记录数</div>
              <div className="text-xl font-bold text-emerald-700 font-mono mt-1">
                {totalClean.toLocaleString()}
              </div>
              <div className="text-[10px] text-slate-400 mt-1">已纳入销售核算标准表</div>
            </div>

            <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs">
              <div className="text-[11px] text-slate-500 font-medium">已排除无效记录数</div>
              <div className="text-xl font-bold text-rose-700 font-mono mt-1">
                {totalExcluded.toLocaleString()}
              </div>
              <div className="text-[10px] text-slate-400 mt-1">Cancelled 或 单价=0</div>
            </div>

            <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs">
              <div className="text-[11px] text-slate-500 font-medium">Cancelled 排除订单</div>
              <div className="text-xl font-bold text-slate-800 font-mono mt-1">
                {cancelledCount.toLocaleString()}
              </div>
              <div className="text-[10px] text-slate-400 mt-1">已彻底剔除出有效大盘</div>
            </div>

            <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs">
              <div className="text-[11px] text-slate-500 font-medium">单价=0 排除订单</div>
              <div className="text-xl font-bold text-slate-800 font-mono mt-1">
                {zeroPriceCount.toLocaleString()}
              </div>
              <div className="text-[10px] text-slate-400 mt-1">非正常Walmart销售排除</div>
            </div>

            <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs">
              <div className="text-[11px] text-slate-500 font-medium">数量不一致修正订单</div>
              <div className="text-xl font-bold text-amber-700 font-mono mt-1">
                {mismatchCount.toLocaleString()}
              </div>
              <div className="text-[10px] text-slate-400 mt-1">按实际发货重算销售额</div>
            </div>

            <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs">
              <div className="text-[11px] text-slate-500 font-medium">有效销售额总额 (USD)</div>
              <div className="text-xl font-bold text-blue-700 font-mono mt-1">
                ${totalCleanSalesUSD.toLocaleString('en-US', { maximumFractionDigits: 0 })}
              </div>
              <div className="text-[10px] text-slate-400 mt-1">纯发货有效实际回款</div>
            </div>
          </div>

          {/* Sub Navigation */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
            <div className="flex items-center space-x-2 px-4 pt-2 border-b border-slate-200 bg-slate-50 overflow-x-auto text-xs">
              <button
                onClick={() => setSalesSubTab('rates')}
                className={`px-3.5 py-2 font-semibold border-b-2 transition-all cursor-pointer ${
                  salesSubTab === 'rates'
                    ? 'border-blue-600 text-blue-800 bg-white rounded-t-lg'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                <span className="flex items-center space-x-1.5">
                  <Coins className="w-3.5 h-3.5 text-blue-600" />
                  <span>月度核算汇率与成本折算 ({monthlyStats.length})</span>
                </span>
              </button>
              <button
                onClick={() => setSalesSubTab('adjustments')}
                className={`px-3.5 py-2 font-semibold border-b-2 transition-all cursor-pointer ${
                  salesSubTab === 'adjustments'
                    ? 'border-amber-500 text-amber-800 bg-white rounded-t-lg'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                销售额修正记录 ({adjustments.length})
              </button>
              <button
                onClick={() => setSalesSubTab('excluded')}
                className={`px-3.5 py-2 font-semibold border-b-2 transition-all cursor-pointer ${
                  salesSubTab === 'excluded'
                    ? 'border-rose-500 text-rose-800 bg-white rounded-t-lg'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                被排除订单明细 ({excluded.length})
              </button>
            </div>

            {/* SubTab: Monthly Rates */}
            {salesSubTab === 'rates' && (
              <div className="p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-150">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 flex items-center space-x-2">
                      <span>月度结算汇率与成本折算 (USD / CNY)</span>
                      <span
                        title="上传数据中商品成本为人民币，销售单价为美金。本系统按月份统一汇率将商品总成本换算为美金以核算真实基础毛利"
                        className="cursor-pointer text-slate-400 hover:text-blue-600"
                      >
                        <Info className="w-3.5 h-3.5 inline" />
                      </span>
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      同一个月采用统一汇率 · 支持自定义编辑并一键同步更新至销售核算数据
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center space-x-1.5 bg-slate-50 border border-slate-250 px-2.5 py-1 rounded-lg">
                      <span className="text-xs text-slate-600 font-medium">同步范围:</span>
                      <select
                        value={syncMonthScope}
                        onChange={(e) => setSyncMonthScope(e.target.value)}
                        className="bg-transparent text-xs text-slate-800 font-bold focus:outline-none cursor-pointer"
                      >
                        <option value="ALL">全部月份 (批量同步所有汇率)</option>
                        {monthlyStats.map((item) => (
                          <option key={item.month} value={item.month}>
                            仅同步 {item.month}
                          </option>
                        ))}
                      </select>
                    </div>

                    <button
                      type="button"
                      onClick={handleResetDefaults}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-700 hover:bg-slate-50 cursor-pointer flex items-center space-x-1"
                    >
                      <RotateCcw className="w-3 h-3 text-slate-400" />
                      <span>重置默认</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleApplySync()}
                      className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs shadow-xs cursor-pointer flex items-center space-x-1.5"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>
                        {syncMonthScope === 'ALL'
                          ? '同步全部月份汇率并重算'
                          : `仅同步【${syncMonthScope}】汇率并重算`}
                      </span>
                    </button>
                  </div>
                </div>

                {rateFeedback && (
                  <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-emerald-800 text-xs flex items-center space-x-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>{rateFeedback}</span>
                  </div>
                )}

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="py-2.5 px-3 font-semibold">业务月份</th>
                        <th className="py-2.5 px-3 font-semibold">统一结算汇率 (1 USD = X RMB)</th>
                        <th className="py-2.5 px-3 font-semibold text-center">状态</th>
                        <th className="py-2.5 px-3 font-semibold text-center">快捷同步</th>
                        <th className="py-2.5 px-3 font-semibold text-right">有效订单数</th>
                        <th className="py-2.5 px-3 font-semibold text-right">发货销量</th>
                        <th className="py-2.5 px-3 font-semibold text-right">商品总成本 (RMB)</th>
                        <th className="py-2.5 px-3 font-semibold text-right">折算美金成本 (USD)</th>
                        <th className="py-2.5 px-3 font-semibold text-right">最终销售额 (USD)</th>
                        <th className="py-2.5 px-3 font-semibold text-right">基础毛利 (USD)</th>
                        <th className="py-2.5 px-3 font-semibold text-right">基础毛利率</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-150 font-mono">
                      {(ratePageSize === 99999
                        ? monthlyStats
                        : monthlyStats.slice((ratePage - 1) * ratePageSize, ratePage * ratePageSize)
                      ).map((item) => {
                        const currentRate =
                          editingRates[item.month] ??
                          monthlyExchangeRates[item.month] ??
                          DEFAULT_MONTHLY_EXCHANGE_RATES[item.month] ??
                          FALLBACK_EXCHANGE_RATE;
                        const isAbnormal = currentRate < 6.0 || currentRate > 8.5;
                        const recalculatedUsdCost = currentRate > 0 ? item.totalCostCNY / currentRate : 0;
                        const recalculatedProfit = item.finalSalesUSD - recalculatedUsdCost;
                        const recalculatedMargin = item.finalSalesUSD > 0 ? recalculatedProfit / item.finalSalesUSD : 0;

                        return (
                          <tr key={item.month} className="hover:bg-slate-50">
                            <td className="py-2.5 px-3 font-bold text-slate-900 font-mono">
                              {item.month}
                            </td>
                            <td className="py-2.5 px-3">
                              <div className="flex items-center space-x-1.5">
                                <span className="text-slate-400 font-sans text-[11px]">USD:</span>
                                <input
                                  type="number"
                                  step="0.01"
                                  value={currentRate}
                                  onChange={(e) => handleRateChange(item.month, e.target.value)}
                                  className={`w-24 px-2 py-1 rounded text-xs font-mono font-bold border focus:outline-none focus:ring-1 ${
                                    isAbnormal
                                      ? 'border-amber-400 bg-amber-50 text-amber-900 focus:ring-amber-400'
                                      : 'border-slate-300 bg-white text-slate-800 focus:border-blue-500 focus:ring-blue-500'
                                  }`}
                                />
                                <span className="text-slate-400 font-sans text-[11px]">RMB</span>
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-center">
                              {isAbnormal ? (
                                <span className="px-2 py-0.5 rounded text-[10px] font-sans font-semibold bg-amber-100 text-amber-800">
                                  汇率偏离警戒
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded text-[10px] font-sans font-semibold bg-emerald-100 text-emerald-800">
                                  标准有效
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-center">
                              <button
                                type="button"
                                onClick={() => handleApplySync(item.month)}
                                className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 hover:bg-blue-100 font-sans text-[11px] font-semibold cursor-pointer border border-blue-200"
                              >
                                单月重算
                              </button>
                            </td>
                            <td className="py-2.5 px-3 text-right text-slate-700">{item.orderCount.toLocaleString()}</td>
                            <td className="py-2.5 px-3 text-right text-slate-700">{item.salesQty.toLocaleString()}</td>
                            <td className="py-2.5 px-3 text-right text-slate-700">¥{item.totalCostCNY.toLocaleString('en-US', { maximumFractionDigits: 1 })}</td>
                            <td className="py-2.5 px-3 text-right text-slate-900 font-semibold">${recalculatedUsdCost.toLocaleString('en-US', { maximumFractionDigits: 2 })}</td>
                            <td className="py-2.5 px-3 text-right text-emerald-800 font-semibold">${item.finalSalesUSD.toLocaleString('en-US', { maximumFractionDigits: 2 })}</td>
                            <td className={`py-2.5 px-3 text-right font-semibold ${recalculatedProfit >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>
                              ${recalculatedProfit.toLocaleString('en-US', { maximumFractionDigits: 2 })}
                            </td>
                            <td className={`py-2.5 px-3 text-right font-bold ${recalculatedMargin >= 0.2 ? 'text-emerald-700' : recalculatedMargin > 0 ? 'text-amber-700' : 'text-rose-600'}`}>
                              {(recalculatedMargin * 100).toFixed(2)}%
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* SubTab: Adjustments */}
            {salesSubTab === 'adjustments' && (
              <div className="p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-150">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      销售额修正记录明细 (商品订购数量 ≠ 实际发货数量)
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      系统自动依据 Walmart 真实发货数量修正订单销售额，保障财报客观准确
                    </p>
                  </div>
                  <div className="flex items-center space-x-2">
                    <button
                      onClick={() => handleExportAdjustments('xlsx')}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold hover:bg-slate-50 cursor-pointer flex items-center space-x-1.5 text-slate-700"
                    >
                      <Download className="w-3.5 h-3.5 text-emerald-600" />
                      <span>导出 Excel</span>
                    </button>
                    <button
                      onClick={() => handleExportAdjustments('csv')}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold hover:bg-slate-50 cursor-pointer flex items-center space-x-1.5 text-slate-700"
                    >
                      <Download className="w-3.5 h-3.5 text-blue-600" />
                      <span>导出 CSV</span>
                    </button>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="py-2 px-3 font-semibold">订单号</th>
                        <th className="py-2 px-3 font-semibold">线上商品SKU</th>
                        <th className="py-2 px-3 font-semibold text-right">订购数</th>
                        <th className="py-2 px-3 font-semibold text-right">实际发货数</th>
                        <th className="py-2 px-3 font-semibold text-right">单价 (USD)</th>
                        <th className="py-2 px-3 font-semibold text-right">原订购总额</th>
                        <th className="py-2 px-3 font-semibold text-right">核定销售额</th>
                        <th className="py-2 px-3 font-semibold text-right">修正差额</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-150 font-mono">
                      {(adjPageSize === 99999
                        ? adjustments
                        : adjustments.slice((adjPage - 1) * adjPageSize, adjPage * adjPageSize)
                      ).map((item) => (
                        <tr key={item.id} className="hover:bg-slate-50">
                          <td className="py-2 px-3 font-semibold text-slate-900">{item.orderId}</td>
                          <td className="py-2 px-3 text-blue-700">{item.onlineProductSKU}</td>
                          <td className="py-2 px-3 text-right text-slate-500">{item.orderedQuantity}</td>
                          <td className="py-2 px-3 text-right text-amber-700 font-bold">{item.shippedQuantity}</td>
                          <td className="py-2 px-3 text-right text-slate-700">${item.unitPrice.toFixed(2)}</td>
                          <td className="py-2 px-3 text-right text-slate-500">${item.rawCalculatedAmount.toFixed(2)}</td>
                          <td className="py-2 px-3 text-right text-emerald-700 font-bold">${item.finalSales.toFixed(2)}</td>
                          <td className="py-2 px-3 text-right text-rose-600 font-bold">${item.diffAmount.toFixed(2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Pagination */}
                <div className="flex items-center justify-between text-xs text-slate-500 pt-2 border-t border-slate-150">
                  <div className="flex items-center space-x-2">
                    <span>每页显示:</span>
                    <select
                      value={adjPageSize}
                      onChange={(e) => {
                        setAdjPageSize(Number(e.target.value));
                        setAdjPage(1);
                      }}
                      className="border border-slate-200 rounded px-2 py-0.5 bg-slate-50 text-slate-700 font-medium cursor-pointer"
                    >
                      <option value={10}>10</option>
                      <option value={20}>20 (默认)</option>
                      <option value={50}>50</option>
                      <option value={100}>100</option>
                      <option value={99999}>全部显示</option>
                    </select>
                    <span>共 {adjustments.length.toLocaleString()} 条修正项</span>
                  </div>
                  {adjPageSize !== 99999 && Math.ceil(adjustments.length / adjPageSize) > 1 && (
                    <div className="flex items-center space-x-2">
                      <button
                        disabled={adjPage === 1}
                        onClick={() => setAdjPage((p) => Math.max(1, p - 1))}
                        className="p-1 rounded bg-white border border-slate-200 disabled:opacity-40 cursor-pointer text-slate-700"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                      </button>
                      <span className="font-mono text-slate-800 font-semibold">
                        {adjPage} / {Math.ceil(adjustments.length / adjPageSize)}
                      </span>
                      <button
                        disabled={adjPage === Math.ceil(adjustments.length / adjPageSize)}
                        onClick={() => setAdjPage((p) => Math.min(Math.ceil(adjustments.length / adjPageSize), p + 1))}
                        className="p-1 rounded bg-white border border-slate-200 disabled:opacity-40 cursor-pointer text-slate-700"
                      >
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* SubTab: Excluded Orders */}
            {salesSubTab === 'excluded' && (
              <div className="p-5 space-y-4">
                {/* 0. Context Banner when navigated from Return Analytics */}
                {navigationContext && (
                  <div className="bg-gradient-to-r from-blue-50 via-indigo-50 to-blue-50 border-2 border-blue-200 text-blue-950 rounded-2xl p-4 text-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-sm animate-fadeIn">
                    <div className="flex items-start space-x-3">
                      <div className="w-8 h-8 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0 shadow-xs mt-0.5 font-bold">
                        <Info className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="font-bold text-sm text-blue-900 flex items-center space-x-2">
                          <span>已自动联动【退货数据分析】选定周期</span>
                          <span className="bg-blue-100 text-blue-800 border border-blue-300 px-2.5 py-0.5 rounded-full font-mono text-[11px] font-bold">
                            {navigationContext.timeLabel}
                          </span>
                        </div>
                        <p className="text-xs text-blue-800/90 mt-1 leading-relaxed">
                          当前已为您自动定位至对应时间的被系统排除订单底账，并优先筛选【⚡ 平台未及时取消仍发货】候选单。
                          请核对以下订单后点击【重新匹配纳入销售】，恢复其在销售底账及对应月份退货率中的计算。
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center space-x-2 shrink-0">
                      {onNavigateToReturns && (
                        <button
                          onClick={onNavigateToReturns}
                          className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer shrink-0 transition-all shadow-xs flex items-center space-x-1.5"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>返回退货分析</span>
                        </button>
                      )}
                      <button
                        onClick={() => {
                          onClearNavigationContext?.();
                          setExcludedTimeMode('all');
                          setExcludedYearFilter('ALL');
                          setExcludedMonthFilter('ALL');
                          setExcludedQuarterFilter('ALL');
                          setExcludedCustomRange(['', '']);
                          setExcludedFilterType('all');
                          setExcludedSearchTerm('');
                          setExcPage(1);
                        }}
                        className="px-3.5 py-2 rounded-xl bg-white border border-blue-300 text-blue-700 hover:bg-blue-50 text-xs font-semibold cursor-pointer shrink-0 transition-all shadow-xs"
                      >
                        清除周期限制 (查看全部)
                      </button>
                    </div>
                  </div>
                )}

                {/* 1. Cancellation-Delay Shipped Detector & One-Click Rematch Banner */}
                {candidateOrders.length > 0 && (
                  <div className="bg-gradient-to-r from-amber-50 via-orange-50 to-amber-50 border-2 border-amber-300 rounded-2xl p-4 shadow-sm animate-fadeIn">
                    <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                      <div className="flex items-start space-x-3.5">
                        <div className="w-10 h-10 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0 mt-0.5 shadow-md">
                          <AlertTriangle className="w-5 h-5" />
                        </div>
                        <div>
                          <div className="flex items-center space-x-2">
                            <h4 className="text-sm font-bold text-amber-950">
                              ⚡ 发现 {candidateOrders.length} 笔【已取消但仍旧发货】的异常订单待重新匹配
                              {excludedTimeMode !== 'all' && (
                                <span className="text-xs font-normal text-amber-900 ml-1">
                                  (当前筛选周期下：<strong className="text-amber-950 font-bold">{filteredCandidateOrders.length}</strong> 笔)
                                </span>
                              )}
                            </h4>
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-200 text-amber-900 border border-amber-300">
                              平台取消延误
                            </span>
                          </div>
                          <p className="text-xs text-amber-900/90 mt-1 leading-relaxed">
                            排查发现：这些订单客户申请了取消（状态为 Cancelled），但平台未能及时拦截仍旧发货，产生实际发货甚至退货记录。
                            <strong className="text-amber-950 underline decoration-amber-400 font-bold ml-1">
                              业务规则：平台仍计入销售额（ERP未计），且必须计入对应月份退货率！
                            </strong>
                            重新匹配后将直接纳入销售核算底账并恢复退货关联，并可单独统计退货责任归属。
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center space-x-2 shrink-0">
                        {filteredCandidateOrders.length > 0 && excludedTimeMode !== 'all' && (
                          <button
                            onClick={async () => {
                              if (isRematching) return;
                              setIsRematching(true);
                              try {
                                const orderIds = filteredCandidateOrders.map((c) => c.orderId);
                                await onRematchCancelledOrders?.(orderIds);
                                setRematchToast(`已成功重新匹配当前周期 ${filteredCandidateOrders.length} 笔订单！`);
                                setTimeout(() => setRematchToast(null), 5000);
                              } finally {
                                setIsRematching(false);
                              }
                            }}
                            disabled={isRematching}
                            className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-amber-600 to-orange-600 hover:from-amber-700 hover:to-orange-700 text-white text-xs font-bold shadow-md hover:shadow-lg flex items-center space-x-1.5 cursor-pointer transition-all disabled:opacity-60"
                          >
                            <RefreshCw className={`w-3.5 h-3.5 ${isRematching ? 'animate-spin' : ''}`} />
                            <span>{isRematching ? '处理中...' : `重新匹配当前筛选 (${filteredCandidateOrders.length} 笔)`}</span>
                          </button>
                        )}
                        <button
                          onClick={async () => {
                            if (isRematching) return;
                            setIsRematching(true);
                            try {
                              await onRematchCancelledOrders?.();
                              setRematchToast(`已成功重新匹配全部 ${candidateOrders.length} 笔已取消但发货订单！`);
                              setTimeout(() => setRematchToast(null), 5000);
                            } finally {
                              setIsRematching(false);
                            }
                          }}
                          disabled={isRematching}
                          className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-amber-600 to-orange-600 hover:from-amber-700 hover:to-orange-700 text-white text-xs font-bold shadow-md hover:shadow-lg flex items-center space-x-2 cursor-pointer transition-all disabled:opacity-60"
                        >
                          <RefreshCw className={`w-4 h-4 ${isRematching ? 'animate-spin' : ''}`} />
                          <span>{isRematching ? '重新匹配中...' : `一键重新匹配全部 (${candidateOrders.length} 笔)`}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {rematchToast && (
                  <div className="bg-emerald-50 border border-emerald-300 text-emerald-800 text-xs px-4 py-2.5 rounded-xl flex flex-wrap items-center justify-between gap-3 animate-fadeIn shadow-xs">
                    <div className="flex items-center space-x-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span className="font-medium">{rematchToast}</span>
                    </div>
                    {onNavigateToReturns && (
                      <button
                        onClick={onNavigateToReturns}
                        className="px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-semibold text-xs cursor-pointer shadow-xs shrink-0 flex items-center space-x-1.5 transition-colors"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>返回退货数据分析查看闭环结果 &rarr;</span>
                      </button>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-150">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      被系统排除的订单底账 (Cancelled / Unit Price = 0)
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      原始记录完整存档备查，支持按订单时间自由筛选年份、月份、季度及异常类别
                    </p>
                  </div>
                  <div className="flex items-center space-x-2">
                    <button
                      onClick={() => handleExportExcluded('xlsx')}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold hover:bg-slate-50 cursor-pointer flex items-center space-x-1.5 text-slate-700"
                    >
                      <Download className="w-3.5 h-3.5 text-emerald-600" />
                      <span>导出 Excel</span>
                    </button>
                    <button
                      onClick={() => handleExportExcluded('csv')}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold hover:bg-slate-50 cursor-pointer flex items-center space-x-1.5 text-slate-700"
                    >
                      <Download className="w-3.5 h-3.5 text-blue-600" />
                      <span>导出 CSV</span>
                    </button>
                  </div>
                </div>

                {/* Requirement: 年份、月份、季度、自定义日期自由下拉选择 + 关键词检索 + 异常类别过滤 */}
                <div className="bg-slate-50/80 border border-slate-200 rounded-xl p-3 space-y-2.5 text-xs">
                  {/* Top row: Time Dimension Selector Mode & Search Box */}
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center space-x-1.5 flex-wrap gap-y-1">
                      <span className="text-slate-500 font-medium mr-1 flex items-center">
                        <Clock className="w-3.5 h-3.5 mr-1 text-slate-400" />
                        时间维度:
                      </span>
                      <button
                        onClick={() => {
                          setExcludedTimeMode('month');
                          setExcPage(1);
                        }}
                        className={`px-2.5 py-1 rounded-lg font-medium cursor-pointer transition-all ${
                          excludedTimeMode === 'month'
                            ? 'bg-blue-600 text-white font-semibold shadow-xs'
                            : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        按月份
                      </button>
                      <button
                        onClick={() => {
                          setExcludedTimeMode('quarter');
                          setExcPage(1);
                        }}
                        className={`px-2.5 py-1 rounded-lg font-medium cursor-pointer transition-all ${
                          excludedTimeMode === 'quarter'
                            ? 'bg-blue-600 text-white font-semibold shadow-xs'
                            : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        按季度
                      </button>
                      <button
                        onClick={() => {
                          setExcludedTimeMode('year');
                          setExcPage(1);
                        }}
                        className={`px-2.5 py-1 rounded-lg font-medium cursor-pointer transition-all ${
                          excludedTimeMode === 'year'
                            ? 'bg-blue-600 text-white font-semibold shadow-xs'
                            : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        按年份
                      </button>
                      <button
                        onClick={() => {
                          setExcludedTimeMode('custom');
                          setExcPage(1);
                        }}
                        className={`px-2.5 py-1 rounded-lg font-medium cursor-pointer transition-all ${
                          excludedTimeMode === 'custom'
                            ? 'bg-blue-600 text-white font-semibold shadow-xs'
                            : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        自定义日期
                      </button>
                      <button
                        onClick={() => {
                          setExcludedTimeMode('all');
                          setExcludedYearFilter('ALL');
                          setExcludedMonthFilter('ALL');
                          setExcludedQuarterFilter('ALL');
                          setExcludedCustomRange(['', '']);
                          setExcPage(1);
                        }}
                        className={`px-2.5 py-1 rounded-lg font-medium cursor-pointer transition-all ${
                          excludedTimeMode === 'all'
                            ? 'bg-blue-600 text-white font-semibold shadow-xs'
                            : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        全部时间
                      </button>
                    </div>

                    {/* Right: Search Box */}
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        placeholder="搜索订单号 / SKU / 排除原因..."
                        value={excludedSearchTerm}
                        onChange={(e) => {
                          setExcludedSearchTerm(e.target.value);
                          setExcPage(1);
                        }}
                        className="bg-white border border-slate-250 rounded-lg pl-8 pr-3 py-1 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 w-60"
                      />
                    </div>
                  </div>

                  {/* Second row: Specific Selectors per Mode */}
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-slate-200/60">
                    <div className="flex items-center space-x-3 flex-wrap gap-y-2">
                      {/* Year Selector (shown in month, quarter, year modes) */}
                      {(excludedTimeMode === 'month' || excludedTimeMode === 'quarter' || excludedTimeMode === 'year') && (
                        <div className="flex items-center space-x-1.5">
                          <span className="text-slate-600 font-medium">订单年份:</span>
                          <select
                            value={excludedYearFilter}
                            onChange={(e) => {
                              setExcludedYearFilter(e.target.value);
                              if (e.target.value !== 'ALL') {
                                if (excludedMonthFilter !== 'ALL' && !excludedMonthFilter.startsWith(e.target.value)) {
                                  setExcludedMonthFilter('ALL');
                                }
                                if (excludedQuarterFilter !== 'ALL' && !excludedQuarterFilter.startsWith(e.target.value)) {
                                  setExcludedQuarterFilter('ALL');
                                }
                              }
                              setExcPage(1);
                            }}
                            className="bg-white border border-slate-300 rounded-lg px-2.5 py-1 text-slate-800 text-xs font-semibold focus:outline-none focus:border-blue-500 cursor-pointer"
                          >
                            <option value="ALL">全部年份 ({excluded.length} 条)</option>
                            {availableYears.map((y) => (
                              <option key={y} value={y}>
                                {y} 年 ({yearCounts.get(y) || 0} 条)
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      {/* Month Selector (shown in month mode) */}
                      {excludedTimeMode === 'month' && (
                        <div className="flex items-center space-x-1.5">
                          <span className="text-slate-600 font-medium">订单月份:</span>
                          <select
                            value={excludedMonthFilter}
                            onChange={(e) => {
                              setExcludedMonthFilter(e.target.value);
                              if (e.target.value !== 'ALL') {
                                const y = e.target.value.split('-')[0];
                                setExcludedYearFilter(y);
                              }
                              setExcPage(1);
                            }}
                            className="bg-white border border-slate-300 rounded-lg px-2.5 py-1 text-slate-800 text-xs font-semibold focus:outline-none focus:border-blue-500 cursor-pointer"
                          >
                            <option value="ALL">
                              {excludedYearFilter === 'ALL' ? '全部月份' : `${excludedYearFilter}年 全部月份`}
                            </option>
                            {monthsToDisplay.map((m) => (
                              <option key={m} value={m}>
                                {m} ({monthCounts.get(m) || 0} 条)
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      {/* Quarter Selector (shown in quarter mode) */}
                      {excludedTimeMode === 'quarter' && (
                        <div className="flex items-center space-x-1.5">
                          <span className="text-slate-600 font-medium">订单季度:</span>
                          <select
                            value={excludedQuarterFilter}
                            onChange={(e) => {
                              setExcludedQuarterFilter(e.target.value);
                              if (e.target.value !== 'ALL') {
                                const y = e.target.value.split('-')[0];
                                setExcludedYearFilter(y);
                              }
                              setExcPage(1);
                            }}
                            className="bg-white border border-slate-300 rounded-lg px-2.5 py-1 text-slate-800 text-xs font-semibold focus:outline-none focus:border-blue-500 cursor-pointer"
                          >
                            <option value="ALL">
                              {excludedYearFilter === 'ALL' ? '全部季度' : `${excludedYearFilter}年 全部季度`}
                            </option>
                            {quartersToDisplay.map((q) => (
                              <option key={q} value={q}>
                                {q} ({quarterCounts.get(q) || 0} 条)
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      {/* Custom Range Inputs */}
                      {excludedTimeMode === 'custom' && (
                        <div className="flex items-center space-x-1.5">
                          <span className="text-slate-600 font-medium">起止日期:</span>
                          <input
                            type="date"
                            value={excludedCustomRange[0]}
                            onChange={(e) => {
                              setExcludedCustomRange([e.target.value, excludedCustomRange[1]]);
                              setExcPage(1);
                            }}
                            className="bg-white border border-slate-300 rounded px-2 py-1 text-slate-700 text-xs focus:outline-none focus:border-blue-500"
                          />
                          <span className="text-slate-400">至</span>
                          <input
                            type="date"
                            value={excludedCustomRange[1]}
                            onChange={(e) => {
                              setExcludedCustomRange([excludedCustomRange[0], e.target.value]);
                              setExcPage(1);
                            }}
                            className="bg-white border border-slate-300 rounded px-2 py-1 text-slate-700 text-xs focus:outline-none focus:border-blue-500"
                          />
                        </div>
                      )}

                      {/* Reset Button */}
                      {(excludedTimeMode !== 'all' || excludedYearFilter !== 'ALL' || excludedMonthFilter !== 'ALL' || excludedQuarterFilter !== 'ALL' || excludedSearchTerm || (excludedCustomRange && (excludedCustomRange[0] || excludedCustomRange[1])) || excludedFilterType !== 'all') && (
                        <button
                          onClick={() => {
                            onClearNavigationContext?.();
                            setExcludedTimeMode('month');
                            setExcludedYearFilter('ALL');
                            setExcludedMonthFilter('ALL');
                            setExcludedQuarterFilter('ALL');
                            setExcludedCustomRange(['', '']);
                            setExcludedFilterType('all');
                            setExcludedSearchTerm('');
                            setExcPage(1);
                          }}
                          className="text-slate-500 hover:text-slate-800 underline font-medium cursor-pointer"
                        >
                          重置全部筛选
                        </button>
                      )}
                    </div>

                    <div className="text-[11px] text-slate-500">
                      筛选后总计: <strong className="text-slate-800 font-bold">{totalPeriodExcludedCount}</strong> 条
                    </div>
                  </div>
                </div>

                {/* Sub-filters within Excluded Orders */}
                <div className="flex items-center space-x-2 text-xs">
                  <button
                    onClick={() => {
                      setExcludedFilterType('all');
                      setExcPage(1);
                    }}
                    className={`px-3 py-1 rounded-lg font-medium cursor-pointer transition-all ${
                      excludedFilterType === 'all'
                        ? 'bg-slate-800 text-white font-semibold shadow-xs'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    全部排除记录 ({totalPeriodExcludedCount})
                  </button>
                  <button
                    onClick={() => {
                      setExcludedFilterType('candidate');
                      setExcPage(1);
                    }}
                    className={`px-3 py-1 rounded-lg font-medium cursor-pointer transition-all flex items-center space-x-1.5 ${
                      excludedFilterType === 'candidate'
                        ? 'bg-amber-600 text-white font-semibold shadow-xs'
                        : 'bg-amber-50 text-amber-900 border border-amber-200 hover:bg-amber-100'
                    }`}
                  >
                    <span>⚡ 平台未及时取消仍发货 ({candidatePeriodCount})</span>
                  </button>
                  <button
                    onClick={() => {
                      setExcludedFilterType('zeroPrice');
                      setExcPage(1);
                    }}
                    className={`px-3 py-1 rounded-lg font-medium cursor-pointer transition-all ${
                      excludedFilterType === 'zeroPrice'
                        ? 'bg-slate-800 text-white font-semibold shadow-xs'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    单价为0订单 ({zeroPricePeriodCount})
                  </button>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="py-2.5 px-3 font-semibold">订单号</th>
                        <th className="py-2.5 px-3 font-semibold">下单时间</th>
                        <th className="py-2.5 px-3 font-semibold">线上商品SKU</th>
                        <th className="py-2.5 px-3 font-semibold">平台状态</th>
                        <th className="py-2.5 px-3 font-semibold text-right">单价 (USD)</th>
                        <th className="py-2.5 px-3 font-semibold">排除原因判定</th>
                        <th className="py-2.5 px-3 font-semibold">发货/退货关联检测</th>
                        <th className="py-2.5 px-3 font-semibold text-center">操作</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-150 font-mono">
                      {(excPageSize === 99999
                        ? filteredExcluded
                        : filteredExcluded.slice((excPage - 1) * excPageSize, excPage * excPageSize)
                      ).map((item) => {
                        const isCandidate = candidateOrders.some((c) => c.id === item.id || c.orderId === item.orderId);
                        const matchedRets = matchedReturnMap.get(item.orderId) || matchedReturnMap.get(item.id) || [];
                        const hasReturn = matchedRets.length > 0;
                        const returnAmount = matchedRets.reduce((sum, r) => sum + r.orderAmount, 0);

                        return (
                          <tr key={item.id} className={`hover:bg-slate-50 ${isCandidate ? 'bg-amber-50/30' : ''}`}>
                            <td className="py-2 px-3 font-semibold text-slate-900">{item.orderId}</td>
                            <td className="py-2 px-3 text-slate-600">{item.orderTime}</td>
                            <td className="py-2 px-3 text-blue-700">{item.onlineProductSKU}</td>
                            <td className="py-2 px-3">
                              <span className="px-2 py-0.5 rounded text-[10px] font-sans font-semibold bg-rose-100 text-rose-800">
                                {item.platformStatus || 'Cancelled'}
                              </span>
                            </td>
                            <td className="py-2 px-3 text-right text-slate-700">${item.unitPrice.toFixed(2)}</td>
                            <td className="py-2 px-3 font-sans text-rose-700 font-medium">{item.excludeReason}</td>
                            <td className="py-2 px-3 font-sans">
                              {hasReturn ? (
                                <div className="space-y-1">
                                  <span className="inline-flex items-center space-x-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300">
                                    <RotateCcw className="w-2.5 h-2.5 text-amber-700" />
                                    <span>已关联退货: {matchedRets.length} 笔 (${returnAmount.toFixed(2)})</span>
                                  </span>
                                  {matchedRets[0]?.returnReason && (
                                    <div className="text-[10px] text-slate-500 font-sans truncate max-w-[170px]" title={matchedRets.map((r) => `${r.poNo}: ${r.returnReason} (${r.refundCoveredBy === 'Walmart' ? '沃尔玛承担' : '卖家责任'})`).join('; ')}>
                                      原因: {matchedRets[0].returnReason}
                                    </div>
                                  )}
                                </div>
                              ) : item.shippedQuantity > 0 ? (
                                <span className="text-[11px] text-slate-700 font-mono">已发货 {item.shippedQuantity} 件</span>
                              ) : (
                                <span className="text-slate-400 text-[11px]">-</span>
                              )}
                            </td>
                            <td className="py-2 px-3 text-center font-sans">
                              {isCandidate ? (
                                <button
                                  onClick={async () => {
                                    setIsRematching(true);
                                    try {
                                      await onRematchCancelledOrders?.([item.orderId]);
                                      setRematchToast(`已将订单 ${item.orderId} 重新匹配纳入销售核算！`);
                                      setTimeout(() => setRematchToast(null), 3000);
                                    } finally {
                                      setIsRematching(false);
                                    }
                                  }}
                                  className="px-2 py-1 rounded bg-amber-600 hover:bg-amber-700 text-white text-[10px] font-bold cursor-pointer transition-colors shadow-xs"
                                  title="客户申请取消但平台仍旧发货，重新匹配纳入销售汇总并参与退货率计算"
                                >
                                  重新匹配纳入销售
                                </button>
                              ) : (
                                <span className="text-slate-400 text-[10px]">已排除</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Pagination */}
                <div className="flex items-center justify-between text-xs text-slate-500 pt-2 border-t border-slate-150">
                  <div className="flex items-center space-x-2">
                    <span>每页显示:</span>
                    <select
                      value={excPageSize}
                      onChange={(e) => {
                        setExcPageSize(Number(e.target.value));
                        setExcPage(1);
                      }}
                      className="border border-slate-200 rounded px-2 py-0.5 bg-slate-50 text-slate-700 font-medium cursor-pointer"
                    >
                      <option value={10}>10</option>
                      <option value={20}>20 (默认)</option>
                      <option value={50}>50</option>
                      <option value={100}>100</option>
                      <option value={99999}>全部显示</option>
                    </select>
                    <span>共 {filteredExcluded.length.toLocaleString()} 条排除记录</span>
                  </div>
                  {excPageSize !== 99999 && Math.ceil(filteredExcluded.length / excPageSize) > 1 && (
                    <div className="flex items-center space-x-2">
                      <button
                        disabled={excPage === 1}
                        onClick={() => setExcPage((p) => Math.max(1, p - 1))}
                        className="p-1 rounded bg-white border border-slate-200 disabled:opacity-40 cursor-pointer text-slate-700"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                      </button>
                      <span className="font-mono text-slate-800 font-semibold">
                        {excPage} / {Math.ceil(filteredExcluded.length / excPageSize)}
                      </span>
                      <button
                        disabled={excPage === Math.ceil(filteredExcluded.length / excPageSize)}
                        onClick={() => setExcPage((p) => Math.min(Math.ceil(filteredExcluded.length / excPageSize), p + 1))}
                        className="p-1 rounded bg-white border border-slate-200 disabled:opacity-40 cursor-pointer text-slate-700"
                      >
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ============================================================== */}
      {/* CATEGORY 2: 退货数据质量 (RETURN DATA QUALITY)               */}
      {/* ============================================================== */}
      {primaryCategory === 'returns' && (
        <div className="space-y-5 animate-fadeIn">
          {/* Summary Cards */}
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
            <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs">
              <div className="text-[11px] text-slate-500 font-medium">退货记录总行数</div>
              <div className="text-xl font-bold text-slate-900 font-mono mt-1">
                {totalReturnsCount.toLocaleString()}
              </div>
              <div className="text-[10px] text-slate-400 mt-1">退货报表已导入行数</div>
            </div>

            <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs">
              <div className="text-[11px] text-slate-500 font-medium">有效纳入退货数</div>
              <div className="text-xl font-bold text-emerald-700 font-mono mt-1">
                {validReturns.length.toLocaleString()}
              </div>
              <div className="text-[10px] text-slate-400 mt-1">已纳入退货率与漏斗分析</div>
            </div>

            <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs">
              <div className="text-[11px] text-slate-500 font-medium">取消退款排除数</div>
              <div className="text-xl font-bold text-rose-700 font-mono mt-1">
                {cancelledReturns.length.toLocaleString()}
              </div>
              <div className="text-[10px] text-slate-400 mt-1">Cancelled 状态自动过滤</div>
            </div>

            <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs">
              <div className="text-[11px] text-slate-500 font-medium">PO订单号匹配率</div>
              <div className="flex items-baseline space-x-1.5 mt-1">
                <span className="text-xl font-bold text-blue-700 font-mono">
                  {matchedReturns.length.toLocaleString()}
                </span>
                <span className="text-xs font-bold text-blue-800 bg-blue-100 px-1 py-0.2 rounded font-mono">
                  {matchRate.toFixed(1)}%
                </span>
              </div>
              <div className="text-[10px] text-slate-400 mt-1">通过第二列PO_NO成功关联</div>
            </div>

            <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs">
              <div className="text-[11px] text-slate-500 font-medium">未匹配销售订单数</div>
              <div className="text-xl font-bold text-amber-700 font-mono mt-1">
                {unmatchedReturns.length.toLocaleString()}
              </div>
              <div className="text-[10px] text-slate-400 mt-1">PO号未在已传销售表中</div>
            </div>

            <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs">
              <div className="text-[11px] text-slate-500 font-medium">仅退款 (Keep It) 数</div>
              <div className="text-xl font-bold text-indigo-700 font-mono mt-1">
                {keepItReturns.length.toLocaleString()}
              </div>
              <div className="text-[10px] text-slate-400 mt-1">无需寄回即完成退款</div>
            </div>
          </div>

          {/* Sub Navigation */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
            <div className="flex items-center justify-between px-4 pt-2 border-b border-slate-200 bg-slate-50 overflow-x-auto text-xs">
              <div className="flex items-center space-x-2">
                <button
                  onClick={() => setReturnsSubTab('matching')}
                  className={`px-3.5 py-2 font-semibold border-b-2 transition-all cursor-pointer ${
                    returnsSubTab === 'matching'
                      ? 'border-blue-600 text-blue-800 bg-white rounded-t-lg'
                      : 'border-transparent text-slate-600 hover:text-slate-900'
                  }`}
                >
                  PO订单号匹配核查 ({matchedReturns.length} 成功 / {unmatchedReturns.length} 未匹配)
                </button>
                <button
                  onClick={() => setReturnsSubTab('liability')}
                  className={`px-3.5 py-2 font-semibold border-b-2 transition-all cursor-pointer ${
                    returnsSubTab === 'liability'
                      ? 'border-rose-500 text-rose-800 bg-white rounded-t-lg'
                      : 'border-transparent text-slate-600 hover:text-slate-900'
                  }`}
                >
                  责任归属与退款形式明细
                </button>
                <button
                  onClick={() => setReturnsSubTab('cancelled')}
                  className={`px-3.5 py-2 font-semibold border-b-2 transition-all cursor-pointer ${
                    returnsSubTab === 'cancelled'
                      ? 'border-slate-700 text-slate-900 bg-white rounded-t-lg'
                      : 'border-transparent text-slate-600 hover:text-slate-900'
                  }`}
                >
                  已排除取消退款项 ({cancelledReturns.length})
                </button>
              </div>

              <div className="flex items-center space-x-2 py-1">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    placeholder="搜索 PO号 / Item ID / 原因..."
                    value={returnSearch}
                    onChange={(e) => setReturnSearch(e.target.value)}
                    className="pl-8 pr-3 py-1 bg-white border border-slate-200 rounded-lg text-xs text-slate-800 font-mono focus:outline-none focus:border-blue-500 w-52"
                  />
                </div>
                <button
                  onClick={handleExportReturnMatching}
                  className="px-3 py-1 rounded-lg border border-slate-200 bg-white text-xs font-semibold hover:bg-slate-50 cursor-pointer flex items-center space-x-1.5 text-slate-700"
                >
                  <Download className="w-3.5 h-3.5 text-emerald-600" />
                  <span>导出明细</span>
                </button>
              </div>
            </div>

            {/* SubTab: Matching Status */}
            {returnsSubTab === 'matching' && (
              <div className="p-5 space-y-4">
                <div className="bg-blue-50/70 border border-blue-200 rounded-xl p-3 text-xs text-blue-900 flex items-start space-x-2.5">
                  <Info className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                  <div className="leading-relaxed">
                    <strong>PO_NO 订单号匹配原则 (规则4强调)</strong>：Walmart 退货报表中第一列为 CUSTOMER_ORDER_NO（顾客订单编号），第二列 PO_NO 才是对应销售数据的真正订单号。系统严格提取第二列 PO_NO 与销售订单底账关联，精准还原该笔退款原所属销售月份与实际销售商品。
                  </div>
                </div>

                {/* Notice for returns matching excluded cancelled orders */}
                {filteredReturnRecords.filter((r) => r.isCancelledExcludedMatch).length > 0 && (
                  <div className="bg-amber-50 border border-amber-300 rounded-xl p-3 text-xs text-amber-900 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-xs animate-fadeIn">
                    <div className="flex items-start space-x-2">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <div>
                        <strong>退货单匹配销售单异常排查</strong>：检测到{' '}
                        <span className="font-bold underline">
                          {filteredReturnRecords.filter((r) => r.isCancelledExcludedMatch).length}
                        </span>{' '}
                        笔退货单能识别到原销售月份，但关联销售订单因状态为 Cancelled 被系统排除（客户申请取消但平台未能及时拦截仍发货）。
                        <span className="block mt-0.5 text-amber-800 font-medium">
                          这些订单在平台上已计入销售额，且应计入对应月份退货率。点击右侧按钮可直接前往被排除订单重新匹配！
                        </span>
                      </div>
                    </div>
                    <button
                      onClick={() => {
                        setPrimaryCategory('sales');
                        setSalesSubTab('excluded');
                        setExcludedFilterType('candidate');
                      }}
                      className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs shrink-0 cursor-pointer shadow-xs transition-colors"
                    >
                      前往重新匹配被排除订单
                    </button>
                  </div>
                )}

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="py-2.5 px-3 font-semibold">退货采购单号 (PO_NO)</th>
                        <th className="py-2.5 px-3 font-semibold">客户订单号 (Col 1)</th>
                        <th className="py-2.5 px-3 font-semibold">商品编号 (Item ID)</th>
                        <th className="py-2.5 px-3 font-semibold text-center">订单号匹配状态</th>
                        <th className="py-2.5 px-3 font-semibold text-center">归属销售月份</th>
                        <th className="py-2.5 px-3 font-semibold">关联销售SPU</th>
                        <th className="py-2.5 px-3 font-semibold">关联品类</th>
                        <th className="py-2.5 px-3 font-semibold text-right">退货数量</th>
                        <th className="py-2.5 px-3 font-semibold text-right">退款金额</th>
                        <th className="py-2.5 px-3 font-semibold">退款原因</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-150 font-mono">
                      {(retMatchPageSize === 99999
                        ? filteredReturnRecords
                        : filteredReturnRecords.slice((retMatchPage - 1) * retMatchPageSize, retMatchPage * retMatchPageSize)
                      ).map((r, idx) => (
                        <tr key={`${r.id}_${idx}`} className="hover:bg-slate-50">
                          <td className="py-2 px-3 font-bold text-slate-900">{r.poNo || '-'}</td>
                          <td className="py-2 px-3 text-slate-400 font-mono">{r.customerOrderNo || '-'}</td>
                          <td className="py-2 px-3 text-blue-700">{r.itemId || '-'}</td>
                          <td className="py-2 px-3 text-center">
                            {r.isMatched ? (
                              r.isCancelledButShipped ? (
                                <span
                                  className="px-2 py-0.5 rounded text-[10px] font-sans font-bold bg-amber-100 text-amber-900 border border-amber-300 inline-flex items-center space-x-1"
                                  title="客户申请取消但平台未能及时拦截仍发货"
                                >
                                  <span>已匹配 (平台取消延误)</span>
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded text-[10px] font-sans font-semibold bg-emerald-100 text-emerald-800 inline-flex items-center space-x-1">
                                  <Check className="w-2.5 h-2.5" />
                                  <span>已匹配</span>
                                </span>
                              )
                            ) : r.isCancelledExcludedMatch ? (
                              <button
                                onClick={() => {
                                  setPrimaryCategory('sales');
                                  setSalesSubTab('excluded');
                                  setExcludedFilterType('candidate');
                                }}
                                className="px-2 py-0.5 rounded text-[10px] font-sans font-bold bg-amber-100 text-amber-900 border border-amber-300 hover:bg-amber-200 cursor-pointer inline-flex items-center space-x-1 shadow-xs"
                                title="销售订单状态为 Cancelled 已被系统排除。客户申请取消但平台仍旧发货，点击前往被排除订单重新匹配"
                              >
                                <AlertTriangle className="w-2.5 h-2.5 text-amber-700" />
                                <span>关联已排除订单 (点击重新匹配)</span>
                              </button>
                            ) : (
                              <span className="px-2 py-0.5 rounded text-[10px] font-sans font-semibold bg-slate-100 text-slate-700">
                                未匹配销售单
                              </span>
                            )}
                          </td>
                          <td className="py-2 px-3 text-center font-bold text-slate-800">
                            {r.matchedOrderMonth ? (
                              <span className="px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200">
                                {r.matchedOrderMonth}
                              </span>
                            ) : (
                              <span className="text-slate-400 font-sans text-[11px]">未归档</span>
                            )}
                          </td>
                          <td className="py-2 px-3 text-emerald-700 font-semibold">{r.matchedSpu || '未归类'}</td>
                          <td className="py-2 px-3 text-slate-700 font-sans">{r.matchedProductType || '未归类'}</td>
                          <td className="py-2 px-3 text-right text-slate-900 font-bold">{r.quantity}</td>
                          <td className="py-2 px-3 text-right text-rose-700 font-bold">${r.orderAmount.toFixed(2)}</td>
                          <td className="py-2 px-3 font-sans text-slate-600 truncate max-w-xs">{r.returnReason}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Pagination */}
                <div className="flex items-center justify-between text-xs text-slate-500 pt-2 border-t border-slate-150">
                  <div className="flex items-center space-x-2">
                    <span>每页显示:</span>
                    <select
                      value={retMatchPageSize}
                      onChange={(e) => {
                        setRetMatchPageSize(Number(e.target.value));
                        setRetMatchPage(1);
                      }}
                      className="border border-slate-200 rounded px-2 py-0.5 bg-slate-50 text-slate-700 font-medium cursor-pointer"
                    >
                      <option value={10}>10</option>
                      <option value={20}>20 (默认)</option>
                      <option value={50}>50</option>
                      <option value={100}>100</option>
                      <option value={99999}>全部显示</option>
                    </select>
                    <span>共 {filteredReturnRecords.length.toLocaleString()} 条退货记录</span>
                  </div>
                  {retMatchPageSize !== 99999 && Math.ceil(filteredReturnRecords.length / retMatchPageSize) > 1 && (
                    <div className="flex items-center space-x-2">
                      <button
                        disabled={retMatchPage === 1}
                        onClick={() => setRetMatchPage((p) => Math.max(1, p - 1))}
                        className="p-1 rounded bg-white border border-slate-200 disabled:opacity-40 cursor-pointer text-slate-700"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                      </button>
                      <span className="font-mono text-slate-800 font-semibold">
                        {retMatchPage} / {Math.ceil(filteredReturnRecords.length / retMatchPageSize)}
                      </span>
                      <button
                        disabled={retMatchPage === Math.ceil(filteredReturnRecords.length / retMatchPageSize)}
                        onClick={() => setRetMatchPage((p) => Math.min(Math.ceil(filteredReturnRecords.length / retMatchPageSize), p + 1))}
                        className="p-1 rounded bg-white border border-slate-200 disabled:opacity-40 cursor-pointer text-slate-700"
                      >
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* SubTab: Liability & KeepIt */}
            {returnsSubTab === 'liability' && (
              <div className="p-5 space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="font-bold text-slate-800 mb-2 flex items-center justify-between">
                      <span>退款责任方分布统计</span>
                      <span className="text-xs text-slate-500 font-normal">REFUND_COVERED_BY</span>
                    </div>
                    <div className="space-y-2 text-xs">
                      <div className="flex justify-between items-center p-2 rounded bg-white border border-slate-200">
                        <span className="font-semibold text-rose-700">卖家责任 (Seller)</span>
                        <span className="font-mono font-bold text-slate-800">{sellerLiabilityReturns.length} 笔 ({(totalReturnsCount > 0 ? (sellerLiabilityReturns.length / totalReturnsCount) * 100 : 0).toFixed(1)}%)</span>
                      </div>
                      <div className="flex justify-between items-center p-2 rounded bg-white border border-slate-200">
                        <span className="font-semibold text-blue-700">沃尔玛责任 (Walmart)</span>
                        <span className="font-mono font-bold text-slate-800">{walmartLiabilityReturns.length} 笔 ({(totalReturnsCount > 0 ? (walmartLiabilityReturns.length / totalReturnsCount) * 100 : 0).toFixed(1)}%)</span>
                      </div>
                    </div>
                  </div>

                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="font-bold text-slate-800 mb-2 flex items-center justify-between">
                      <span>退款形式分布统计</span>
                      <span className="text-xs text-slate-500 font-normal">KEEP_IT 判定</span>
                    </div>
                    <div className="space-y-2 text-xs">
                      <div className="flex justify-between items-center p-2 rounded bg-white border border-slate-200">
                        <span className="font-semibold text-amber-700">仅退款 (Keep It = True)</span>
                        <span className="font-mono font-bold text-slate-800">{keepItReturns.length} 笔 ({(totalReturnsCount > 0 ? (keepItReturns.length / totalReturnsCount) * 100 : 0).toFixed(1)}%)</span>
                      </div>
                      <div className="flex justify-between items-center p-2 rounded bg-white border border-slate-200">
                        <span className="font-semibold text-indigo-700">退货退款 (Keep It = False)</span>
                        <span className="font-mono font-bold text-slate-800">{returnRefundReturns.length} 笔 ({(totalReturnsCount > 0 ? (returnRefundReturns.length / totalReturnsCount) * 100 : 0).toFixed(1)}%)</span>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="overflow-x-auto pt-2">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="py-2.5 px-3 font-semibold">PO订单号</th>
                        <th className="py-2.5 px-3 font-semibold">商品编号 (Item ID)</th>
                        <th className="py-2.5 px-3 font-semibold text-center">退款形式</th>
                        <th className="py-2.5 px-3 font-semibold text-center">责任归属</th>
                        <th className="py-2.5 px-3 font-semibold text-right">退款金额</th>
                        <th className="py-2.5 px-3 font-semibold">退款状态</th>
                        <th className="py-2.5 px-3 font-semibold">退货原因</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-150 font-mono">
                      {(retLiabPageSize === 99999
                        ? returnRecords
                        : returnRecords.slice((retLiabPage - 1) * retLiabPageSize, retLiabPage * retLiabPageSize)
                      ).map((r, idx) => (
                        <tr key={`${r.id}_${idx}`} className="hover:bg-slate-50">
                          <td className="py-2 px-3 font-bold text-slate-900">{r.poNo}</td>
                          <td className="py-2 px-3 text-blue-700">{r.itemId}</td>
                          <td className="py-2 px-3 text-center">
                            {r.keepIt ? (
                              <span className="px-2 py-0.5 rounded text-[10px] font-sans font-semibold bg-amber-100 text-amber-800">
                                仅退款 (True)
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded text-[10px] font-sans font-semibold bg-blue-100 text-blue-800">
                                退货退款 (False)
                              </span>
                            )}
                          </td>
                          <td className="py-2 px-3 text-center font-sans">
                            {r.refundCoveredBy === 'Walmart' ? (
                              <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-blue-50 text-blue-700 border border-blue-200">
                                沃尔玛承担
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-rose-50 text-rose-700 border border-rose-200">
                                卖家承担
                              </span>
                            )}
                          </td>
                          <td className="py-2 px-3 text-right text-rose-700 font-bold">${r.orderAmount.toFixed(2)}</td>
                          <td className="py-2 px-3 font-sans text-slate-700">{r.refundStatus}</td>
                          <td className="py-2 px-3 font-sans text-slate-600 truncate max-w-xs">{r.returnReason}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* SubTab: Cancelled Returns */}
            {returnsSubTab === 'cancelled' && (
              <div className="p-5 space-y-4">
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs text-slate-700">
                  根据退货核算标准口径，已自动排除取消退款项（Refund Status = Cancelled），防止虚增退款率。
                </div>
                {cancelledReturns.length === 0 ? (
                  <div className="text-center py-10 text-emerald-700 text-xs flex flex-col items-center justify-center space-y-1.5">
                    <CheckCircle2 className="w-8 h-8 opacity-80" />
                    <span>无已取消退款项，退货表所有数据均为有效退款</span>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                        <tr>
                          <th className="py-2 px-3 font-semibold">PO订单号</th>
                          <th className="py-2 px-3 font-semibold">商品编号</th>
                          <th className="py-2 px-3 font-semibold text-right">金额</th>
                          <th className="py-2 px-3 font-semibold">状态</th>
                          <th className="py-2 px-3 font-semibold">排除原因</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-150 font-mono">
                        {cancelledReturns.map((r, idx) => (
                          <tr key={`${r.id}_${idx}`} className="hover:bg-slate-50">
                            <td className="py-2 px-3 text-slate-800">{r.poNo}</td>
                            <td className="py-2 px-3 text-blue-700">{r.itemId}</td>
                            <td className="py-2 px-3 text-right text-slate-600">${r.orderAmount.toFixed(2)}</td>
                            <td className="py-2 px-3 text-rose-700 font-sans font-semibold">{r.refundStatus}</td>
                            <td className="py-2 px-3 text-slate-500 font-sans">平台已取消退款，自动剔除</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ============================================================== */}
      {/* CATEGORY 3: 映射数据质量 (MAPPING DATA QUALITY)             */}
      {/* ============================================================== */}
      {primaryCategory === 'mappings' && (
        <div className="space-y-5 animate-fadeIn">
          {/* Summary Cards */}
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
            <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs">
              <div className="text-[11px] text-slate-500 font-medium">当前生效映射规则</div>
              <div className="text-xl font-bold text-indigo-700 font-mono mt-1">
                {uniqueMappingsList.length} 条
              </div>
              <div className="text-[10px] text-slate-400 mt-1">已导入产品映射库</div>
            </div>

            <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs">
              <div className="text-[11px] text-slate-500 font-medium">涵盖 Item ID 规则</div>
              <div className="text-xl font-bold text-emerald-700 font-mono mt-1">
                {mappingsWithItemId.length} 条
              </div>
              <div className="text-[10px] text-slate-400 mt-1">支持退货Item精确匹配</div>
            </div>

            <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs">
              <div className="text-[11px] text-slate-500 font-medium">待补映射销售SKU</div>
              <div className="text-xl font-bold text-amber-700 font-mono mt-1">
                {unmappedSkuSet.length} 个
              </div>
              <div className="text-[10px] text-slate-400 mt-1">计入总额，未聚类SPU</div>
            </div>

            <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs">
              <div className="text-[11px] text-slate-500 font-medium">待补映射退货Item</div>
              <div className="text-xl font-bold text-rose-700 font-mono mt-1">
                {unmappedReturnItems.length} 个
              </div>
              <div className="text-[10px] text-slate-400 mt-1">退货表中未识别品类项</div>
            </div>

            <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs">
              <div className="text-[11px] text-slate-500 font-medium">销售记录映射率</div>
              <div className="text-xl font-bold text-blue-700 font-mono mt-1">
                {salesMappingCoverage.toFixed(1)}%
              </div>
              <div className="text-[10px] text-slate-400 mt-1">发货订单归集覆盖度</div>
            </div>

            <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs">
              <div className="text-[11px] text-slate-500 font-medium">退货记录映射率</div>
              <div className="text-xl font-bold text-indigo-700 font-mono mt-1">
                {returnMappingCoverage.toFixed(1)}%
              </div>
              <div className="text-[10px] text-slate-400 mt-1">退货产品归集覆盖度</div>
            </div>
          </div>

          {/* Sub Navigation */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
            <div className="flex items-center justify-between px-4 pt-2 border-b border-slate-200 bg-slate-50 overflow-x-auto text-xs">
              <div className="flex items-center space-x-2">
                <button
                  onClick={() => setMappingsSubTab('unmappedSales')}
                  className={`px-3.5 py-2 font-semibold border-b-2 transition-all cursor-pointer ${
                    mappingsSubTab === 'unmappedSales'
                      ? 'border-indigo-600 text-indigo-800 bg-white rounded-t-lg'
                      : 'border-transparent text-slate-600 hover:text-slate-900'
                  }`}
                >
                  待补充映射销售SKU ({unmappedSkuSet.length})
                </button>
                <button
                  onClick={() => setMappingsSubTab('unmappedReturns')}
                  className={`px-3.5 py-2 font-semibold border-b-2 transition-all cursor-pointer ${
                    mappingsSubTab === 'unmappedReturns'
                      ? 'border-rose-500 text-rose-800 bg-white rounded-t-lg'
                      : 'border-transparent text-slate-600 hover:text-slate-900'
                  }`}
                >
                  待补充映射退货Item ({unmappedReturnItems.length})
                </button>
                <button
                  onClick={() => setMappingsSubTab('allMappings')}
                  className={`px-3.5 py-2 font-semibold border-b-2 transition-all cursor-pointer ${
                    mappingsSubTab === 'allMappings'
                      ? 'border-emerald-600 text-emerald-800 bg-white rounded-t-lg'
                      : 'border-transparent text-slate-600 hover:text-slate-900'
                  }`}
                >
                  完整产品映射规则库 ({uniqueMappingsList.length} 条，含Item ID)
                </button>
              </div>

              <div className="flex items-center space-x-2 py-1">
                <button
                  onClick={() => {
                    setNewSkuMapping({ sku: '', itemId: '', spu: '', productType: '' });
                    setShowAddModal(true);
                  }}
                  className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer shadow-xs flex items-center space-x-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>新增产品映射 (支持ItemID)</span>
                </button>
                <button
                  onClick={handleExportMappings}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold hover:bg-slate-50 cursor-pointer flex items-center space-x-1.5 text-slate-700"
                >
                  <Download className="w-3.5 h-3.5 text-emerald-600" />
                  <span>导出映射库</span>
                </button>
              </div>
            </div>

            {/* SubTab: Unmapped Sales SKUs */}
            {mappingsSubTab === 'unmappedSales' && (
              <div className="p-5 space-y-4">
                <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-3 text-xs text-amber-900 leading-relaxed">
                  <strong>销售SKU补充提示</strong>：未匹配映射表的销售SKU，其销量与销售额仍 100% 统计在大盘中，但无法下钻至 SPU 和产品类型。点击“映射”按钮可快速补充 SPU、品类及 Item ID，系统将即时自动更新销售与退货分析！
                </div>

                {unmappedSkuSet.length === 0 ? (
                  <div className="text-center py-12 text-emerald-700 text-xs flex flex-col items-center justify-center space-y-2">
                    <CheckCircle2 className="w-8 h-8 opacity-90 text-emerald-600" />
                    <span className="font-semibold">当前所有在售 SKU 均已成功匹配至 SPU 及产品类型！</span>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                      {(unmapSalesPageSize === 99999
                        ? unmappedSkuSet
                        : unmappedSkuSet.slice((unmapSalesPage - 1) * unmapSalesPageSize, unmapSalesPage * unmapSalesPageSize)
                      ).map((sku, idx) => {
                        const recordsForSku = unmappedRecords.filter((r) => r.onlineProductSKU === sku);
                        const sales = recordsForSku.reduce((a, b) => a + b.finalSales, 0);
                        const qty = recordsForSku.reduce((a, b) => a + b.salesQuantity, 0);
                        const firstItem = recordsForSku.find((r) => r.itemId)?.itemId;

                        return (
                          <div
                            key={`${sku}_${idx}`}
                            className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between"
                          >
                            <div>
                              <div className="font-mono font-bold text-blue-700 text-xs">{sku}</div>
                              {firstItem && <div className="text-[10px] text-slate-500 font-mono">Item ID: {firstItem}</div>}
                              <div className="text-[11px] text-slate-600 mt-1">
                                销售额: <span className="font-mono font-bold text-slate-900">${sales.toFixed(2)}</span> · 销量:{' '}
                                <span className="font-mono">{qty}</span> 件
                              </div>
                            </div>
                            <button
                              onClick={() => {
                                setNewSkuMapping({ sku, itemId: firstItem || '', spu: '', productType: '' });
                                setShowAddModal(true);
                              }}
                              className="px-2.5 py-1 text-xs rounded bg-indigo-50 text-indigo-700 hover:bg-indigo-100 border border-indigo-200 font-semibold cursor-pointer"
                            >
                              映射
                            </button>
                          </div>
                        );
                      })}
                    </div>

                    {/* Pagination */}
                    <div className="flex items-center justify-between text-xs text-slate-500 pt-3 border-t border-slate-150">
                      <div className="flex items-center space-x-2">
                        <span>每页显示:</span>
                        <select
                          value={unmapSalesPageSize}
                          onChange={(e) => {
                            setUnmapSalesPageSize(Number(e.target.value));
                            setUnmapSalesPage(1);
                          }}
                          className="border border-slate-200 rounded px-2 py-0.5 bg-slate-50 text-slate-700 font-medium cursor-pointer"
                        >
                          <option value={10}>10</option>
                          <option value={20}>20 (默认)</option>
                          <option value={50}>50</option>
                          <option value={100}>100</option>
                          <option value={99999}>全部显示</option>
                        </select>
                        <span>共 {unmappedSkuSet.length.toLocaleString()} 个未匹配 SKU</span>
                      </div>
                      {unmapSalesPageSize !== 99999 && Math.ceil(unmappedSkuSet.length / unmapSalesPageSize) > 1 && (
                        <div className="flex items-center space-x-2">
                          <button
                            disabled={unmapSalesPage === 1}
                            onClick={() => setUnmapSalesPage((p) => Math.max(1, p - 1))}
                            className="p-1 rounded bg-white border border-slate-200 disabled:opacity-40 cursor-pointer text-slate-700"
                          >
                            <ChevronLeft className="w-3.5 h-3.5" />
                          </button>
                          <span className="font-mono text-slate-800 font-semibold">
                            {unmapSalesPage} / {Math.ceil(unmappedSkuSet.length / unmapSalesPageSize)}
                          </span>
                          <button
                            disabled={unmapSalesPage === Math.ceil(unmappedSkuSet.length / unmapSalesPageSize)}
                            onClick={() => setUnmapSalesPage((p) => Math.min(Math.ceil(unmappedSkuSet.length / unmapSalesPageSize), p + 1))}
                            className="p-1 rounded bg-white border border-slate-200 disabled:opacity-40 cursor-pointer text-slate-700"
                          >
                            <ChevronRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* SubTab: Unmapped Return Items (Requirement 3) */}
            {mappingsSubTab === 'unmappedReturns' && (
              <div className="p-5 space-y-4">
                <div className="bg-indigo-50/70 border border-indigo-200 rounded-xl p-3 text-xs text-indigo-900 leading-relaxed">
                  <strong>退货Item ID补充说明 (规则3强调)</strong>：部分退货单中仅包含 Item ID 编号，若映射表中尚未配置该 Item ID，退货将无法匹配出对应的产品类型与 SPU 款式。在此为各 Item ID 补填映射规则后，系统将自动对全部退货数据完成重新归集！
                </div>

                {unmappedReturnItems.length === 0 ? (
                  <div className="text-center py-12 text-emerald-700 text-xs flex flex-col items-center justify-center space-y-2">
                    <CheckCircle2 className="w-8 h-8 opacity-90 text-emerald-600" />
                    <span className="font-semibold">退货数据中的全部商品与 Item ID 均已成功识别品类与 SPU！</span>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                      {(unmapRetPageSize === 99999
                        ? unmappedReturnItems
                        : unmappedReturnItems.slice((unmapRetPage - 1) * unmapRetPageSize, unmapRetPage * unmapRetPageSize)
                      ).map((item, idx) => (
                        <div
                          key={`${item.itemId}_${idx}`}
                          className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between"
                        >
                          <div>
                            <div className="font-mono font-bold text-rose-700 text-xs">Item ID: {item.itemId}</div>
                            <div className="text-[11px] text-slate-600 mt-1">
                              退货件数: <span className="font-mono font-bold text-slate-900">{item.count} 件</span> · 退款: <span className="font-mono text-rose-700">${item.amount.toFixed(2)}</span>
                            </div>
                            <div className="text-[10px] text-slate-400 mt-0.5 truncate max-w-[200px]">典型原因: {item.reason}</div>
                          </div>
                          <button
                            onClick={() => {
                              setNewSkuMapping({ sku: '', itemId: item.itemId, spu: '', productType: '' });
                              setShowAddModal(true);
                            }}
                            className="px-2.5 py-1 text-xs rounded bg-indigo-50 text-indigo-700 hover:bg-indigo-100 border border-indigo-200 font-semibold cursor-pointer"
                          >
                            配置Item映射
                          </button>
                        </div>
                      ))}
                    </div>

                    {/* Pagination */}
                    <div className="flex items-center justify-between text-xs text-slate-500 pt-3 border-t border-slate-150">
                      <div className="flex items-center space-x-2">
                        <span>每页显示:</span>
                        <select
                          value={unmapRetPageSize}
                          onChange={(e) => {
                            setUnmapRetPageSize(Number(e.target.value));
                            setUnmapRetPage(1);
                          }}
                          className="border border-slate-200 rounded px-2 py-0.5 bg-slate-50 text-slate-700 font-medium cursor-pointer"
                        >
                          <option value={10}>10</option>
                          <option value={20}>20 (默认)</option>
                          <option value={50}>50</option>
                          <option value={100}>100</option>
                          <option value={99999}>全部显示</option>
                        </select>
                        <span>共 {unmappedReturnItems.length.toLocaleString()} 个待补映射 Item ID</span>
                      </div>
                      {unmapRetPageSize !== 99999 && Math.ceil(unmappedReturnItems.length / unmapRetPageSize) > 1 && (
                        <div className="flex items-center space-x-2">
                          <button
                            disabled={unmapRetPage === 1}
                            onClick={() => setUnmapRetPage((p) => Math.max(1, p - 1))}
                            className="p-1 rounded bg-white border border-slate-200 disabled:opacity-40 cursor-pointer text-slate-700"
                          >
                            <ChevronLeft className="w-3.5 h-3.5" />
                          </button>
                          <span className="font-mono text-slate-800 font-semibold">
                            {unmapRetPage} / {Math.ceil(unmappedReturnItems.length / unmapRetPageSize)}
                          </span>
                          <button
                            disabled={unmapRetPage === Math.ceil(unmappedReturnItems.length / unmapRetPageSize)}
                            onClick={() => setUnmapRetPage((p) => Math.min(Math.ceil(unmappedReturnItems.length / unmapRetPageSize), p + 1))}
                            className="p-1 rounded bg-white border border-slate-200 disabled:opacity-40 cursor-pointer text-slate-700"
                          >
                            <ChevronRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* SubTab: All Mappings Table (with Item ID) */}
            {mappingsSubTab === 'allMappings' && (
              <div className="p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-150">
                  <div className="flex items-center space-x-2">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        placeholder="搜索 SKU / Item ID / SPU / 品类..."
                        value={mappingSearch}
                        onChange={(e) => setMappingSearch(e.target.value)}
                        className="pl-8 pr-3 py-1 bg-white border border-slate-200 rounded-lg text-xs text-slate-800 font-mono focus:outline-none focus:border-indigo-500 w-64"
                      />
                    </div>
                    <span className="text-xs text-slate-500 font-mono">
                      匹配 {filteredMappings.length} / {uniqueMappingsList.length} 条规则
                    </span>
                  </div>

                  <div className="text-xs text-slate-500">
                    双向索引机制：系统同时通过 SKU 和 Item ID 对订单及退货建立极速映射缓存
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="py-2.5 px-3 font-semibold">序号</th>
                        <th className="py-2.5 px-3 font-semibold">线上商品SKU (Primary SKU)</th>
                        <th className="py-2.5 px-3 font-semibold">商品编号 (Walmart Item ID)</th>
                        <th className="py-2.5 px-3 font-semibold">所属 SPU 款号</th>
                        <th className="py-2.5 px-3 font-semibold">产品类型 (品类)</th>
                        <th className="py-2.5 px-3 font-semibold text-center">覆盖状态</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-150 font-mono">
                      {(allMapPageSize === 99999
                        ? filteredMappings
                        : filteredMappings.slice((allMapPage - 1) * allMapPageSize, allMapPage * allMapPageSize)
                      ).map((m, idx) => (
                        <tr key={`${m.SKU || m.itemId || 'm'}_${idx}`} className="hover:bg-slate-50">
                          <td className="py-2 px-3 text-slate-400">{(allMapPage - 1) * (allMapPageSize === 99999 ? 0 : allMapPageSize) + idx + 1}</td>
                          <td className="py-2 px-3 font-bold text-blue-700">{m.SKU || '-'}</td>
                          <td className="py-2 px-3 font-bold text-indigo-700">{m.itemId || <span className="text-slate-300 font-normal">未登记</span>}</td>
                          <td className="py-2 px-3 font-semibold text-emerald-700">{m.SPU}</td>
                          <td className="py-2 px-3 font-sans text-slate-800">{m.productType}</td>
                          <td className="py-2 px-3 text-center">
                            <span className="px-2 py-0.5 rounded text-[10px] font-sans font-semibold bg-emerald-100 text-emerald-800">
                              生效中
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Pagination */}
                <div className="flex items-center justify-between text-xs text-slate-500 pt-2 border-t border-slate-150">
                  <div className="flex items-center space-x-2">
                    <span>每页显示:</span>
                    <select
                      value={allMapPageSize}
                      onChange={(e) => {
                        setAllMapPageSize(Number(e.target.value));
                        setAllMapPage(1);
                      }}
                      className="border border-slate-200 rounded px-2 py-0.5 bg-slate-50 text-slate-700 font-medium cursor-pointer"
                    >
                      <option value={10}>10</option>
                      <option value={20}>20 (默认)</option>
                      <option value={50}>50</option>
                      <option value={100}>100</option>
                      <option value={99999}>全部显示</option>
                    </select>
                    <span>共 {filteredMappings.length.toLocaleString()} 条映射规则</span>
                  </div>
                  {allMapPageSize !== 99999 && Math.ceil(filteredMappings.length / allMapPageSize) > 1 && (
                    <div className="flex items-center space-x-2">
                      <button
                        disabled={allMapPage === 1}
                        onClick={() => setAllMapPage((p) => Math.max(1, p - 1))}
                        className="p-1 rounded bg-white border border-slate-200 disabled:opacity-40 cursor-pointer text-slate-700"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                      </button>
                      <span className="font-mono text-slate-800 font-semibold">
                        {allMapPage} / {Math.ceil(filteredMappings.length / allMapPageSize)}
                      </span>
                      <button
                        disabled={allMapPage === Math.ceil(filteredMappings.length / allMapPageSize)}
                        onClick={() => setAllMapPage((p) => Math.min(Math.ceil(filteredMappings.length / allMapPageSize), p + 1))}
                        className="p-1 rounded bg-white border border-slate-200 disabled:opacity-40 cursor-pointer text-slate-700"
                      >
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ============================================================== */}
      {/* CATEGORY 4: 系统规则与日志 (RULES & LOGS)                     */}
      {/* ============================================================== */}
      {primaryCategory === 'logs' && (
        <div className="space-y-5 animate-fadeIn">
          {/* Rules Visual Architecture */}
          <div className="bg-white border border-slate-200/90 rounded-2xl p-6 shadow-xs space-y-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900">系统底层数据清洗与核算标准化规则</h3>
              <p className="text-xs text-slate-500 mt-1">
                任何 Dashboard、图表、排行、退货透视及导出结果均 100% 遵循本套透明、可追溯的标准数据链路：
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <div className="font-bold text-blue-700 flex items-center space-x-1.5">
                  <span className="w-5 h-5 rounded-full bg-blue-100 text-center leading-5 text-[11px]">1</span>
                  <span>双 SKU 严格区分原则</span>
                </div>
                <p className="text-slate-700 text-[11px] leading-relaxed">
                  • <strong>线上商品SKU (onlineProductSKU)</strong>: Walmart平台实际销售SKU，全店销售分析与产品映射的主键。<br />
                  • <strong>SKU (internalSKU)</strong>: 公司内部产品编码，仅作为ERP识别、追踪与核对辅助字段，严禁替代线上SKU做映射。
                </p>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <div className="font-bold text-rose-700 flex items-center space-x-1.5">
                  <span className="w-5 h-5 rounded-full bg-rose-100 text-center leading-5 text-[11px]">2</span>
                  <span>无效订单过滤与原始留痕</span>
                </div>
                <p className="text-slate-700 text-[11px] leading-relaxed">
                  • <strong>排除 Cancelled</strong>: 平台取消订单彻底剔除出有效销售。<br />
                  • <strong>排除 Unit Price = 0</strong>: 多渠道配送及赠品等非正常零售数据隔离。<br />
                  • 原始记录 Raw Data 永久完好保存于数据库，提供排除溯源。
                </p>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <div className="font-bold text-amber-700 flex items-center space-x-1.5">
                  <span className="w-5 h-5 rounded-full bg-amber-100 text-center leading-5 text-[11px]">3</span>
                  <span>发货数量统一核算口径</span>
                </div>
                <p className="text-slate-700 text-[11px] leading-relaxed">
                  • <strong>最终销售额 (finalSales)</strong> = 实际发货数量 × 商品单价。<br />
                  • <strong>最终销量 (salesQuantity)</strong> = 实际发货数量。<br />
                  • 当订购数量 ≠ 发货数量时，自动按实际发货纠偏并生成修正明细。
                </p>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <div className="font-bold text-emerald-700 flex items-center space-x-1.5">
                  <span className="w-5 h-5 rounded-full bg-emerald-100 text-center leading-5 text-[11px]">4</span>
                  <span>退货归属销售同周期原则</span>
                </div>
                <p className="text-slate-700 text-[11px] leading-relaxed">
                  • <strong>PO_NO精准对齐</strong>: 退货报表第二列 PO_NO 关联原销售订单。<br />
                  • <strong>同周期口径 (Cohort)</strong>: 8月销售订单产生的退款计入8月份退货分析。<br />
                  • <strong>Item ID 映射</strong>: 映射表同时维护 SKU 与 Item ID，实现品类穿透。
                </p>
              </div>
            </div>
          </div>

          {/* Logs */}
          <div className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-xs space-y-4">
            <h3 className="text-sm font-bold text-slate-900">数据导入与解析日志</h3>
            {logs.length === 0 ? (
              <div className="text-center py-10 text-slate-400 text-xs">暂无处理日志。</div>
            ) : (
              <div className="space-y-3">
                {logs.map((log) => (
                  <div key={log.id} className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs font-mono">
                    <div className="flex items-center justify-between text-slate-700 border-b border-slate-200 pb-2 mb-2 font-sans">
                      <span className="font-bold text-blue-700">{log.fileName}</span>
                      <span className="text-[11px] text-slate-500">{log.timestamp}</span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                      <div>总Sheet数: <span className="text-slate-900 font-bold">{log.totalSheets}</span></div>
                      <div>识别订单Sheet: <span className="text-emerald-700 font-bold">{log.detectedOrderSheets.join(', ')}</span></div>
                      <div>原始记录: <span className="text-slate-900 font-bold">{log.rawCount}</span></div>
                      <div>有效纳入销售: <span className="text-emerald-700 font-bold">{log.validSalesCount}</span></div>
                      <div>Cancelled排除: <span className="text-rose-700 font-bold">{log.cancelledCount}</span></div>
                      <div>单价=0排除: <span className="text-slate-700 font-bold">{log.zeroPriceCount}</span></div>
                      <div>数量不一致修正: <span className="text-amber-700 font-bold">{log.qtyMismatchCount}</span></div>
                      <div>销售额总计: <span className="text-emerald-700 font-bold">${log.totalSalesAmount.toFixed(2)}</span></div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ============================================================== */}
      {/* MODAL: MANUAL PRODUCT MAPPING WITH ITEM ID (Requirement 3)     */}
      {/* ============================================================== */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white border border-slate-200 rounded-2xl p-6 max-w-md w-full shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 mb-4">
              <div>
                <h4 className="text-sm font-bold text-slate-900">配置产品映射规则</h4>
                <p className="text-xs text-slate-500 mt-0.5">支持同时维护线上商品SKU与Walmart Item ID</p>
              </div>
              <button
                onClick={() => setShowAddModal(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer p-1 rounded-lg"
              >
                ✕
              </button>
            </div>

            <form onSubmit={submitNewMapping} className="space-y-3.5 text-xs">
              <div>
                <label className="text-slate-700 block mb-1 font-semibold">
                  Walmart 线上商品SKU (Primary SKU)
                </label>
                <input
                  type="text"
                  value={newSkuMapping.sku}
                  onChange={(e) => setNewSkuMapping({ ...newSkuMapping, sku: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2.5 text-slate-900 font-mono focus:bg-white focus:outline-none focus:border-indigo-500"
                  placeholder="如: PET1005-XS-BLK (销售数据主键)"
                />
              </div>

              <div>
                <label className="text-slate-700 block mb-1 font-semibold flex items-center justify-between">
                  <span>Walmart 商品编号 (Item ID)</span>
                  <span className="text-[10px] text-indigo-600 font-normal">退货数据匹配关键标识</span>
                </label>
                <input
                  type="text"
                  value={newSkuMapping.itemId}
                  onChange={(e) => setNewSkuMapping({ ...newSkuMapping, itemId: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2.5 text-slate-900 font-mono focus:bg-white focus:outline-none focus:border-indigo-500"
                  placeholder="如: 100501 或 578912345 (退货报表常见)"
                />
              </div>

              <div>
                <label className="text-slate-700 block mb-1 font-semibold">
                  所属 SPU 款号 <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={newSkuMapping.spu}
                  onChange={(e) => setNewSkuMapping({ ...newSkuMapping, spu: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2.5 text-slate-900 font-mono focus:bg-white focus:outline-none focus:border-indigo-500"
                  placeholder="如: PET1005"
                />
              </div>

              <div>
                <label className="text-slate-700 block mb-1 font-semibold">
                  产品类型 / 品类 (Category) <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={newSkuMapping.productType}
                  onChange={(e) => setNewSkuMapping({ ...newSkuMapping, productType: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2.5 text-slate-900 focus:bg-white focus:outline-none focus:border-indigo-500"
                  placeholder="如: Harness (背带鞍背)"
                />
              </div>

              <div className="flex justify-end space-x-2 pt-3 border-t border-slate-150">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-3.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold cursor-pointer shadow-xs"
                >
                  保存并即时生效
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
