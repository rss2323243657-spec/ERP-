import React, { useState, useMemo } from 'react';
import {
  Database,
  Search,
  ChevronLeft,
  ChevronRight,
  Download,
  AlertTriangle,
  HelpCircle,
  FileCheck,
  CheckCircle2,
  Tag,
  Box,
  Hash,
  Layers,
  ArrowRight,
  Clock,
  Calendar,
  Filter,
} from 'lucide-react';
import { StandardSalesRecord } from '../types/sales';
import { exportToXLSX, exportToCSV, formatCleanRecordsForExport } from '../services/exporter';
import { HelpTooltip } from './HelpTooltip';

interface SalesRawTableProps {
  records: StandardSalesRecord[];
}

export const SalesRawTable: React.FC<SalesRawTableProps> = ({ records }) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [pageSize, setPageSize] = useState(20);
  const [currentPage, setCurrentPage] = useState(1);
  const [filterMismatchOnly, setFilterMismatchOnly] = useState(false);
  const [filterUnmappedOnly, setFilterUnmappedOnly] = useState(false);
  const [filterCancelledShippedOnly, setFilterCancelledShippedOnly] = useState(false);

  // Requirement 1: Time dimension filter matching ProductAnalyticsCharts
  const [timeMode, setTimeMode] = useState<'all' | 'last7d' | 'last30d' | 'month' | 'quarter' | 'year' | 'custom'>('all');
  const [selectedMonth, setSelectedMonth] = useState('');
  const [selectedQuarter, setSelectedQuarter] = useState('');
  const [selectedYear, setSelectedYear] = useState('');
  const [customRange, setCustomRange] = useState<[string, string]>(['', '']);

  // Extract available periods from records
  const dateOptions = useMemo(() => {
    const monthsSet = new Set<string>();
    const quartersSet = new Set<string>();
    const yearsSet = new Set<string>();
    let maxDate = '';

    records.forEach((r) => {
      if (r.month) monthsSet.add(r.month);
      if (r.quarter) quartersSet.add(r.quarter);
      if (r.year) yearsSet.add(String(r.year));
      if (!maxDate || r.dateOnly > maxDate) maxDate = r.dateOnly;
    });

    return {
      months: Array.from(monthsSet).sort().reverse(),
      quarters: Array.from(quartersSet).sort().reverse(),
      years: Array.from(yearsSet).sort().reverse(),
      maxDate,
    };
  }, [records]);

  const activeMonth = selectedMonth || dateOptions.months[0] || '';
  const activeQuarter = selectedQuarter || dateOptions.quarters[0] || '';
  const activeYear = selectedYear || dateOptions.years[0] || '';

  // Stats
  const totalRecords = records.length;
  const mismatchCount = useMemo(() => records.filter((r) => r.isQtyMismatched).length, [records]);
  const unmappedCount = useMemo(() => records.filter((r) => r.isUnmapped).length, [records]);
  const cancelledShippedCount = useMemo(() => records.filter((r) => r.isCancelledButShipped).length, [records]);

  const filtered = useMemo(() => {
    return records.filter((r) => {
      // 1. Audit status filters
      if (filterMismatchOnly && !r.isQtyMismatched) return false;
      if (filterUnmappedOnly && !r.isUnmapped) return false;
      if (filterCancelledShippedOnly && !r.isCancelledButShipped) return false;

      // 2. Time dimension filters (Requirement 1)
      if (timeMode === 'month') {
        if (r.month !== activeMonth) return false;
      } else if (timeMode === 'quarter') {
        if (r.quarter !== activeQuarter) return false;
      } else if (timeMode === 'year') {
        if (String(r.year) !== activeYear) return false;
      } else if (timeMode === 'custom') {
        if (customRange[0] && r.dateOnly < customRange[0]) return false;
        if (customRange[1] && r.dateOnly > customRange[1]) return false;
      } else if (timeMode === 'last7d') {
        if (dateOptions.maxDate) {
          const maxD = new Date(dateOptions.maxDate);
          const minD = new Date(maxD);
          minD.setDate(minD.getDate() - 6);
          const minIso = minD.toISOString().slice(0, 10);
          if (r.dateOnly < minIso || r.dateOnly > dateOptions.maxDate) return false;
        }
      } else if (timeMode === 'last30d') {
        if (dateOptions.maxDate) {
          const maxD = new Date(dateOptions.maxDate);
          const minD = new Date(maxD);
          minD.setDate(minD.getDate() - 29);
          const minIso = minD.toISOString().slice(0, 10);
          if (r.dateOnly < minIso || r.dateOnly > dateOptions.maxDate) return false;
        }
      }

      // 3. Search term filter
      if (!searchTerm) return true;
      const term = searchTerm.toLowerCase();
      return (
        r.orderId.toLowerCase().includes(term) ||
        r.onlineProductSKU.toLowerCase().includes(term) ||
        r.internalSKU.toLowerCase().includes(term) ||
        r.SPU.toLowerCase().includes(term) ||
        r.productType.toLowerCase().includes(term)
      );
    });
  }, [records, filterMismatchOnly, filterUnmappedOnly, timeMode, activeMonth, activeQuarter, activeYear, customRange, dateOptions.maxDate, searchTerm]);

  const totalPages = Math.ceil(filtered.length / pageSize) || 1;
  const currentRows = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const handleExport = (format: 'xlsx' | 'csv') => {
    const formatted = formatCleanRecordsForExport(filtered);
    if (format === 'xlsx') {
      exportToXLSX(formatted, `Walmart_标准销售核算底账_${filtered.length}条`, 'Clean_Sales');
    } else {
      exportToCSV(formatted, `Walmart_标准销售核算底账_${filtered.length}条`);
    }
  };

  return (
    <div className="space-y-4 mb-6">
      {/* 1. Purpose & Explanation Banner */}
      <div className="bg-white border border-slate-200/90 rounded-xl p-4 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start space-x-3">
            <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center shrink-0 mt-0.5">
              <FileCheck className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <h3 className="text-sm font-bold text-slate-900">
                  标准销售核算明细底账
                </h3>
                <HelpTooltip
                  title="销售底账说明"
                  content="ERP 订单经规则清洗（已剔除 Cancelled 与单价=0 异常单）的有效销售事实底账。支持双 SKU 对照及拍单与发货差额纠偏溯源。"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Audit Filter Pills */}
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 mt-4 pt-3 border-t border-slate-150 text-xs">
          <div
            onClick={() => {
              setFilterMismatchOnly(false);
              setFilterUnmappedOnly(false);
              setFilterCancelledShippedOnly(false);
              setCurrentPage(1);
            }}
            className={`p-2.5 rounded-lg border cursor-pointer transition-all ${
              !filterMismatchOnly && !filterUnmappedOnly && !filterCancelledShippedOnly
                ? 'bg-blue-50/70 border-blue-300 text-blue-900 font-semibold'
                : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
            }`}
          >
            <div className="flex items-center justify-between">
              <span>全部有效核算底账</span>
              <span className="font-mono font-bold">{totalRecords.toLocaleString()} 条</span>
            </div>
          </div>

          <div
            onClick={() => {
              setFilterCancelledShippedOnly(!filterCancelledShippedOnly);
              setFilterMismatchOnly(false);
              setFilterUnmappedOnly(false);
              setCurrentPage(1);
            }}
            className={`p-2.5 rounded-lg border cursor-pointer transition-all ${
              filterCancelledShippedOnly
                ? 'bg-amber-100/90 border-amber-400 text-amber-950 font-semibold shadow-xs'
                : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="flex items-center space-x-1">
                <span>⚠️ 平台取消延误发货</span>
                <HelpTooltip content="客户已申请取消（Cancelled），平台未及时拦截仍旧发货。平台会计入销售额，ERP中不计入。退货系平台取消延误造成，需特别关注！" />
              </span>
              <span className="font-mono font-bold text-amber-900">{cancelledShippedCount.toLocaleString()} 条</span>
            </div>
          </div>

          <div
            onClick={() => {
              setFilterMismatchOnly(!filterMismatchOnly);
              setFilterUnmappedOnly(false);
              setFilterCancelledShippedOnly(false);
              setCurrentPage(1);
            }}
            className={`p-2.5 rounded-lg border cursor-pointer transition-all ${
              filterMismatchOnly
                ? 'bg-amber-50 border-amber-300 text-amber-900 font-semibold'
                : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="flex items-center space-x-1">
                <span>数量纠偏订单</span>
                <HelpTooltip content="拍单数量 ≠ 发货数量，已按实际发货件数重新核算结算金额与成本。" />
              </span>
              <span className="font-mono font-bold text-amber-800">{mismatchCount.toLocaleString()} 条</span>
            </div>
          </div>

          <div
            onClick={() => {
              setFilterUnmappedOnly(!filterUnmappedOnly);
              setFilterMismatchOnly(false);
              setFilterCancelledShippedOnly(false);
              setCurrentPage(1);
            }}
            className={`p-2.5 rounded-lg border cursor-pointer transition-all ${
              filterUnmappedOnly
                ? 'bg-indigo-50 border-indigo-300 text-indigo-900 font-semibold'
                : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="flex items-center space-x-1">
                <span>未映射订单</span>
                <HelpTooltip content="该 SKU 尚未在产品映射表中匹配到对应 SPU 与产品类型。" />
              </span>
              <span className="font-mono font-bold text-indigo-800">{unmappedCount.toLocaleString()} 条</span>
            </div>
          </div>
        </div>
      </div>

      {/* 2. Independent Time Dimension Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-3 rounded-xl border border-slate-200/90 shadow-xs text-xs">
        {/* Quick Granularity Switchers */}
        <div className="flex flex-wrap items-center gap-1 sm:gap-1.5">
          <span className="text-slate-500 font-medium mr-1.5 flex items-center">
            <Clock className="w-3.5 h-3.5 mr-1 text-slate-400" />
            时间范围:
          </span>
          <button
            onClick={() => {
              setTimeMode('all');
              setCurrentPage(1);
            }}
            className={`px-2.5 py-1 rounded-lg font-medium cursor-pointer transition-all ${
              timeMode === 'all'
                ? 'bg-blue-600 text-white font-semibold shadow-xs'
                : 'bg-slate-50 text-slate-700 border border-slate-200 hover:bg-slate-100'
            }`}
          >
            全部时间
          </button>
          <button
            onClick={() => {
              setTimeMode('last7d');
              setCurrentPage(1);
            }}
            className={`px-2.5 py-1 rounded-lg font-medium cursor-pointer transition-all ${
              timeMode === 'last7d'
                ? 'bg-blue-600 text-white font-semibold shadow-xs'
                : 'bg-slate-50 text-slate-700 border border-slate-200 hover:bg-slate-100'
            }`}
          >
            近一周
          </button>
          <button
            onClick={() => {
              setTimeMode('last30d');
              setCurrentPage(1);
            }}
            className={`px-2.5 py-1 rounded-lg font-medium cursor-pointer transition-all ${
              timeMode === 'last30d'
                ? 'bg-blue-600 text-white font-semibold shadow-xs'
                : 'bg-slate-50 text-slate-700 border border-slate-200 hover:bg-slate-100'
            }`}
          >
            近一个月
          </button>
          <button
            onClick={() => {
              setTimeMode('month');
              setCurrentPage(1);
            }}
            className={`px-2.5 py-1 rounded-lg font-medium cursor-pointer transition-all ${
              timeMode === 'month'
                ? 'bg-blue-600 text-white font-semibold shadow-xs'
                : 'bg-slate-50 text-slate-700 border border-slate-200 hover:bg-slate-100'
            }`}
          >
            按月份
          </button>
          <button
            onClick={() => {
              setTimeMode('quarter');
              setCurrentPage(1);
            }}
            className={`px-2.5 py-1 rounded-lg font-medium cursor-pointer transition-all ${
              timeMode === 'quarter'
                ? 'bg-blue-600 text-white font-semibold shadow-xs'
                : 'bg-slate-50 text-slate-700 border border-slate-200 hover:bg-slate-100'
            }`}
          >
            按季度
          </button>
          <button
            onClick={() => {
              setTimeMode('year');
              setCurrentPage(1);
            }}
            className={`px-2.5 py-1 rounded-lg font-medium cursor-pointer transition-all ${
              timeMode === 'year'
                ? 'bg-blue-600 text-white font-semibold shadow-xs'
                : 'bg-slate-50 text-slate-700 border border-slate-200 hover:bg-slate-100'
            }`}
          >
            按年份
          </button>
          <button
            onClick={() => {
              setTimeMode('custom');
              setCurrentPage(1);
            }}
            className={`px-2.5 py-1 rounded-lg font-medium cursor-pointer transition-all ${
              timeMode === 'custom'
                ? 'bg-blue-600 text-white font-semibold shadow-xs'
                : 'bg-slate-50 text-slate-700 border border-slate-200 hover:bg-slate-100'
            }`}
          >
            自定义范围
          </button>
        </div>

        {/* Dropdown for Month / Quarter / Year Selection or Custom Date Inputs */}
        <div className="flex items-center space-x-2">
          {timeMode === 'custom' && (
            <div className="flex items-center space-x-1.5">
              <span className="text-slate-500">日期范围:</span>
              <input
                type="date"
                value={customRange[0]}
                onChange={(e) => {
                  setCustomRange([e.target.value, customRange[1]]);
                  setCurrentPage(1);
                }}
                className="bg-slate-50 border border-slate-300 rounded px-2 py-1 text-slate-700 text-xs focus:outline-none focus:border-blue-500"
              />
              <span className="text-slate-400">至</span>
              <input
                type="date"
                value={customRange[1]}
                onChange={(e) => {
                  setCustomRange([customRange[0], e.target.value]);
                  setCurrentPage(1);
                }}
                className="bg-slate-50 border border-slate-300 rounded px-2 py-1 text-slate-700 text-xs focus:outline-none focus:border-blue-500"
              />
            </div>
          )}

          {timeMode === 'month' && (
            <div className="flex items-center space-x-1.5">
              <span className="text-slate-500">选择月份:</span>
              <select
                value={activeMonth}
                onChange={(e) => {
                  setSelectedMonth(e.target.value);
                  setCurrentPage(1);
                }}
                className="bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1 font-semibold text-slate-800 text-xs focus:outline-none focus:border-blue-500 cursor-pointer"
              >
                {dateOptions.months.map((m) => (
                  <option key={m} value={m}>
                    {m} 月
                  </option>
                ))}
              </select>
            </div>
          )}

          {timeMode === 'quarter' && (
            <div className="flex items-center space-x-1.5">
              <span className="text-slate-500">选择季度:</span>
              <select
                value={activeQuarter}
                onChange={(e) => {
                  setSelectedQuarter(e.target.value);
                  setCurrentPage(1);
                }}
                className="bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1 font-semibold text-slate-800 text-xs focus:outline-none focus:border-blue-500 cursor-pointer"
              >
                {dateOptions.quarters.map((q) => (
                  <option key={q} value={q}>
                    {q} 季度
                  </option>
                ))}
              </select>
            </div>
          )}

          {timeMode === 'year' && (
            <div className="flex items-center space-x-1.5">
              <span className="text-slate-500">选择年份:</span>
              <select
                value={activeYear}
                onChange={(e) => {
                  setSelectedYear(e.target.value);
                  setCurrentPage(1);
                }}
                className="bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1 font-semibold text-slate-800 text-xs focus:outline-none focus:border-blue-500 cursor-pointer"
              >
                {dateOptions.years.map((y) => (
                  <option key={y} value={y}>
                    {y} 年
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      </div>

      {/* 3. Main Table & Filters */}
      <div className="bg-white border border-slate-200/90 rounded-xl p-5 shadow-xs">
        {/* Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4 pb-3 border-b border-slate-150">
          <div className="flex items-center space-x-2">
            <span className="text-xs text-slate-500 font-medium">当前查询结果:</span>
            <span className="text-xs px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 font-mono font-semibold">
              {filtered.length.toLocaleString()} 条记录
            </span>
            {timeMode !== 'all' && (
              <span className="text-[11px] bg-slate-100 text-slate-600 px-2 py-0.5 rounded border border-slate-200 font-mono">
                {timeMode === 'month' && `月度: ${activeMonth}`}
                {timeMode === 'quarter' && `季度: ${activeQuarter}`}
                {timeMode === 'year' && `年度: ${activeYear}`}
                {timeMode === 'last7d' && '近一周'}
                {timeMode === 'last30d' && '近一个月'}
                {timeMode === 'custom' && `范围: ${customRange[0] || '起始'} ~ ${customRange[1] || '至今'}`}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Search Bar */}
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="检索订单号 / 线上SKU / 内部SKU..."
                value={searchTerm}
                onChange={(e) => {
                  setSearchTerm(e.target.value);
                  setCurrentPage(1);
                }}
                className="bg-slate-50 border border-slate-250 rounded-lg pl-8 pr-3 py-1 text-xs text-slate-800 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-blue-500 w-56"
              />
            </div>

            {/* Export button */}
            <button
              onClick={() => handleExport('xlsx')}
              className="inline-flex items-center space-x-1.5 px-3 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-250 text-xs cursor-pointer font-medium transition-colors"
            >
              <Download className="w-3.5 h-3.5 text-blue-600" />
              <span>导出审计底账 (.xlsx)</span>
            </button>
          </div>
        </div>

        {/* Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs font-mono">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200 select-none">
              <tr>
                <th className="py-2.5 px-3 font-semibold">订单号</th>
                <th className="py-2.5 px-3 font-semibold font-sans">下单时间</th>
                <th className="py-2.5 px-3 text-blue-700 font-bold">Walmart销售SKU (线上商品SKU)</th>
                <th className="py-2.5 px-3 text-slate-600 font-medium" title="公司内部产品编码（仅作对照信息）">
                  内部SKU (对照)
                </th>
                <th className="py-2.5 px-3 text-emerald-800 font-semibold">映射 SPU</th>
                <th className="py-2.5 px-3 text-slate-700 font-sans font-semibold">产品类型</th>
                <th className="py-2.5 px-3 text-right font-semibold">单价 ($)</th>
                <th className="py-2.5 px-3 text-right text-slate-500 font-semibold">客户拍单</th>
                <th className="py-2.5 px-3 text-right text-emerald-700 font-bold">实际发货(销量)</th>
                <th className="py-2.5 px-3 text-right text-slate-900 font-bold bg-blue-50/30">核算销售额 ($)</th>
                <th className="py-2.5 px-3 text-right text-slate-500">单位成本</th>
                <th className="py-2.5 px-3 text-right text-emerald-700 font-semibold">基础毛利</th>
                <th className="py-2.5 px-3 text-right font-semibold">毛利率</th>
                <th className="py-2.5 px-3 text-center font-sans font-semibold">核算纠偏状态</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {currentRows.map((r) => {
                const rawOrderedAmount = r.orderedQuantity * r.unitPrice;
                const diffAmount = r.finalSales - rawOrderedAmount;

                return (
                  <tr key={r.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-2 px-3 text-slate-800 font-medium font-mono">{r.orderId}</td>
                    <td className="py-2 px-3 text-slate-500 text-[11px] font-sans whitespace-nowrap">{r.orderTime}</td>
                    <td className="py-2 px-3 font-bold text-blue-700 font-mono">{r.onlineProductSKU}</td>
                    <td className="py-2 px-3 text-slate-600 font-mono">{r.internalSKU || '-'}</td>
                    <td className="py-2 px-3 text-emerald-800 font-semibold font-mono">{r.SPU}</td>
                    <td className="py-2 px-3 text-slate-600 font-sans max-w-[120px] truncate" title={r.productType}>
                      {r.productType}
                    </td>
                    <td className="py-2 px-3 text-right font-mono">${r.unitPrice.toFixed(2)}</td>
                    <td className="py-2 px-3 text-right text-slate-500 font-mono">{r.orderedQuantity}</td>
                    <td className="py-2 px-3 text-right text-emerald-700 font-bold font-mono">{r.salesQuantity}</td>
                    <td className="py-2 px-3 text-right font-bold text-slate-900 bg-blue-50/20 font-mono">
                      ${r.finalSales.toFixed(2)}
                    </td>
                    <td className="py-2 px-3 text-right text-slate-500 font-mono">${r.productCost.toFixed(2)}</td>
                    <td className="py-2 px-3 text-right text-emerald-700 font-semibold font-mono">
                      ${r.basicGrossProfit.toFixed(2)}
                    </td>
                    <td className="py-2 px-3 text-right text-emerald-700 font-semibold font-mono">
                      {(r.basicGrossMargin * 100).toFixed(1)}%
                    </td>
                    <td className="py-2 px-3 text-center">
                      <div className="flex flex-col items-center justify-center space-y-1 font-sans">
                        {r.isCancelledButShipped && (
                          <span
                            className="text-[10px] px-2 py-0.5 rounded-full bg-amber-100 text-amber-950 border border-amber-300 font-bold inline-flex items-center space-x-1"
                            title="此订单客户已申请取消，但平台未能及时拦截仍发货（平台计销售额，ERP不计入）。退货系平台取消延误造成，需特别关注！"
                          >
                            <AlertTriangle className="w-2.5 h-2.5 text-amber-700 shrink-0" />
                            <span>⚠️ 平台取消延误发货</span>
                          </span>
                        )}
                        {r.isQtyMismatched && (
                          <span
                            className="text-[10px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-300 font-semibold"
                            title={`原拍单额: $${rawOrderedAmount.toFixed(2)}, 纠偏差额: ${diffAmount >= 0 ? '+' : ''}$${diffAmount.toFixed(2)}`}
                          >
                            发货纠偏 ({diffAmount >= 0 ? '+' : ''}${diffAmount.toFixed(2)})
                          </span>
                        )}
                        {r.isUnmapped && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 border border-indigo-300 font-medium">
                            未匹配品类
                          </span>
                        )}
                        {!r.isCancelledButShipped && !r.isQtyMismatched && !r.isUnmapped && (
                          <span className="text-[10px] text-emerald-700 flex items-center space-x-0.5">
                            <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                            <span>合规已核算</span>
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="flex items-center justify-between pt-4 mt-2 border-t border-slate-150 text-xs text-slate-500">
          <div className="flex items-center space-x-2">
            <span>每页行数:</span>
            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setCurrentPage(1);
              }}
              className="bg-slate-50 border border-slate-200 rounded px-2 py-0.5 text-xs text-slate-700 cursor-pointer"
            >
              <option value={10}>10</option>
              <option value={20}>20 (默认)</option>
              <option value={50}>50</option>
              <option value={100}>100</option>
              <option value={200}>200</option>
              <option value={500}>500</option>
            </select>
            <span>
              显示 {(currentPage - 1) * pageSize + 1} - {Math.min(currentPage * pageSize, filtered.length)} / 共{' '}
              {filtered.length.toLocaleString()} 条
            </span>
          </div>

          <div className="flex items-center space-x-2">
            <button
              disabled={currentPage === 1}
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              className="p-1 rounded bg-white border border-slate-200 disabled:opacity-40 cursor-pointer text-slate-700"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <span className="font-mono text-slate-800 font-semibold">
              {currentPage} / {totalPages}
            </span>
            <button
              disabled={currentPage === totalPages}
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              className="p-1 rounded bg-white border border-slate-200 disabled:opacity-40 cursor-pointer text-slate-700"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
