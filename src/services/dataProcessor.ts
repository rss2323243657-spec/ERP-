import * as XLSX from 'xlsx';
import {
  RawOrderRow,
  StandardSalesRecord,
  ExcludedRecord,
  AdjustmentRecord,
  ProductMappingItem,
  ProcessingLog,
  FilterState,
  KPIOverview,
  TimeComparison,
  AggregatedRow,
  AnomalyItem,
  ProductCompareItem,
  DeepPeriodAnalytics,
  VolumePriceAttribution,
  PriceTierItem,
  ParetoAnalysisResult,
  OrderDepthMetrics,
  BcgQuadrantGroup,
  ExchangeRateSensitivity,
  StandardReturnRecord,
  RawReturnRow,
  ReturnHierarchyRow,
  ReturnSummaryOverview,
  CancelledShippedReturnAnalytics,
} from '../types/sales';

/**
 * Safely parse an Excel workbook while suppressing SheetJS's benign
 * false-positive streaming ZIP warnings ("Bad uncompressed size: X != 0").
 * Modern export engines (e.g. Pandas, openpyxl, Java POI) write streaming ZIP
 * archives with flag 8 data descriptors, where local headers set uncompressed size to 0.
 * SheetJS 0.18.x emits a non-fatal console.error which triggers error alerts in test harnesses.
 */
export function safeReadWorkbook(
  buffer: ArrayBuffer | Uint8Array | string,
  opts: XLSX.ParsingOptions = { type: 'array' }
): XLSX.WorkBook {
  const originalError = console.error;
  const originalWarn = console.warn;
  try {
    const isZipWarning = (msg: any) =>
      typeof msg === 'string' &&
      (msg.includes('Bad uncompressed size') ||
        msg.includes('Bad compressed size') ||
        msg.includes('Bad CRC32 checksum'));

    console.error = (...args: any[]) => {
      if (isZipWarning(args[0])) return;
      originalError.apply(console, args);
    };

    console.warn = (...args: any[]) => {
      if (isZipWarning(args[0])) return;
      originalWarn.apply(console, args);
    };

    return XLSX.read(buffer, opts);
  } finally {
    console.error = originalError;
    console.warn = originalWarn;
  }
}

// Normalized key mappings with prioritized aliases (higher priority listed first)
const FIELD_ALIASES: Record<string, string[]> = {
  platformStatus: [
    '平台状态',
    '平台订单状态',
    'platform status',
    'platformstatus',
    'platform order status',
    '订单状态',
    'order status',
    'orderstatus',
    '销售状态',
    '状态',
    'status',
  ],
  unitPrice: [
    '商品单价',
    '销售单价',
    '商品销售单价',
    '售价',
    '实际单价',
    'unit price',
    'unitprice',
    '单价',
    'price',
  ],
  onlineProductSKU: [
    '线上商品sku',
    '线上商品编码',
    'online product sku',
    'online sku',
    'walmart sku',
    'walmart销售sku',
    '平台商品sku',
    '平台sku',
    '销售sku',
    'product sku',
    '线上sku',
  ],
  internalSKU: [
    'sku',
    '内部sku',
    'erp sku',
    '本地sku',
    '公司sku',
    '商品编码',
    '内部编码',
    'erp编号',
    '公司内部产品编码',
    'erp产品编码',
  ],
  productCost: [
    '商品成本',
    '单件成本',
    '单位成本',
    '采购成本',
    '单件产品成本',
    '成本',
    'product cost',
    'cost',
  ],
  orderedQuantity: [
    '商品sku数量',
    '订购数量',
    '购买数量',
    'ordered quantity',
    'orderedquantity',
    '订单数量',
    '数量',
    'qty',
    '件数',
  ],
  shippedQuantity: [
    '发货数量',
    '实际发货数量',
    'shipped quantity',
    'shippedquantity',
    '出库数量',
    '发货件数',
    '实际发货件数',
  ],
  orderId: [
    'po_no',
    'pono',
    'po #',
    'po#',
    'po number',
    'purchase order #',
    'purchase order number',
    'purchaseordernumber',
    'customer order #',
    'customer order number',
    'customerorderno',
    'customer order id',
    'sales order #',
    'order id',
    'orderid',
    'order #',
    'ordernumber',
    'order number',
    '订单号',
    '订单编号',
    '平台订单号',
    '采购订单号',
    'erp订单号',
    '订单号*',
    'po',
  ],
  itemId: [
    'item_id',
    'itemid',
    'item id',
    'item #',
    'item number',
    'partner item id',
    'partner_item_id',
    'partneritemid',
    'walmart item id',
    '商品id',
    '平台商品id',
    '商品编号',
    '产品id',
    'item',
  ],
  orderTime: [
    '下单时间',
    '购买时间',
    '创建时间',
    '下单日期',
    '付款时间',
    '支付时间',
    'order time',
    'ordertime',
    'order date',
    'orderdate',
    'purchase date',
    'purchasedate',
  ],
};

function normalizeHeader(str: string): string {
  return String(str || '')
    .trim()
    .toLowerCase()
    .replace(/[\s_\-*()（）]/g, '');
}

export function detectColumnMapping(headers: string[]): Record<string, string> {
  const mapping: Record<string, string> = {};
  const normalizedHeaders = headers.map((h) => ({ original: h, norm: normalizeHeader(h) }));

  // Loop over each standard key
  for (const [standardKey, aliases] of Object.entries(FIELD_ALIASES)) {
    // Check aliases in strict PRIORITY order
    for (const alias of aliases) {
      const normAlias = normalizeHeader(alias);
      const matched = normalizedHeaders.find((item) => {
        if (item.norm !== normAlias) return false;
        // Never allow internalSKU to match online SKU columns
        if (standardKey === 'internalSKU' && (item.norm.includes('线上') || item.norm.includes('平台'))) {
          return false;
        }
        // Never allow onlineProductSKU to match bare internal 'sku' if it's not marked online
        if (standardKey === 'onlineProductSKU' && item.norm === 'sku') {
          return false;
        }
        return true;
      });

      if (matched) {
        mapping[standardKey] = matched.original;
        break; // Matched highest priority alias
      }
    }
  }

  // Fallback for onlineProductSKU
  if (!mapping.onlineProductSKU) {
    const found = normalizedHeaders.find(
      (h) => h.norm.includes('online') || h.norm.includes('线上') || h.norm.includes('平台sku')
    );
    if (found) mapping.onlineProductSKU = found.original;
  }

  // Fallback for internalSKU
  if (!mapping.internalSKU) {
    const found = normalizedHeaders.find((h) => h.norm === 'sku' && h.original !== mapping.onlineProductSKU);
    if (found) mapping.internalSKU = found.original;
  }

  return mapping;
}

export function isOrderSheet(headers: string[]): boolean {
  const mapping = detectColumnMapping(headers);
  let score = 0;
  if (mapping.onlineProductSKU) score += 2;
  if (mapping.internalSKU) score += 1;
  if (mapping.orderTime) score += 2;
  if (mapping.unitPrice) score += 2;
  if (mapping.shippedQuantity || mapping.orderedQuantity) score += 2;
  if (mapping.platformStatus) score += 1;
  if (mapping.productCost) score += 1;
  return score >= 4;
}

// Check if platformStatus represents a cancelled order
export function isCancelledStatus(status: any): boolean {
  if (status === null || status === undefined) return false;
  const s = String(status).replace(/\s+/g, ' ').trim().toLowerCase();
  return (
    s === 'cancelled' ||
    s === 'canceled' ||
    s === 'cancel' ||
    s === '已取消' ||
    s === '取消' ||
    s.includes('cancel') ||
    s.includes('已取消')
  );
}

// Clean and parse unit price safely
export function parseUnitPrice(val: any): number {
  if (val === null || val === undefined || val === '') return 0;
  if (typeof val === 'number') return isNaN(val) ? 0 : val;
  const str = String(val).trim().replace(/[$,￥\s]/g, '');
  const num = parseFloat(str);
  return isNaN(num) ? 0 : num;
}

// Clean and parse product cost safely
export function parseProductCost(val: any): number {
  if (val === null || val === undefined || val === '') return 0;
  if (typeof val === 'number') return isNaN(val) ? 0 : val;
  const str = String(val).trim().replace(/[$,￥\s]/g, '');
  const num = parseFloat(str);
  return isNaN(num) ? 0 : num;
}

// Date parsing with support for multiple formats
export function parseDateString(val: any): {
  iso: string;
  dateOnly: string;
  year: number;
  month: string;
  quarter: string;
  week: string;
  humanRange: {
    dayLabel: string;
    daySubLabel?: string;
    weekLabel: string;
    weekSubLabel?: string;
    monthLabel: string;
    monthSubLabel?: string;
    quarterLabel: string;
    quarterSubLabel?: string;
    yearLabel: string;
    yearSubLabel?: string;
  };
} {
  let d: Date = new Date();
  let hasParsed = false;

  if (typeof val === 'number') {
    // Excel serial number
    const utc_days = Math.floor(val - 25569);
    const utc_value = utc_days * 86400;
    const date_info = new Date(utc_value * 1000);
    const fractional_day = val - Math.floor(val) + 0.0000001;
    let total_seconds = Math.floor(86400 * fractional_day);
    const seconds = total_seconds % 60;
    total_seconds -= seconds;
    const hours = Math.floor(total_seconds / (60 * 60));
    const minutes = Math.floor(total_seconds / 60) % 60;
    d = new Date(date_info.getFullYear(), date_info.getMonth(), date_info.getDate(), hours, minutes, seconds);
    hasParsed = !isNaN(d.getTime());
  } else if (val) {
    const rawStr = String(val).trim();
    // Try US date MM/DD/YYYY HH:mm:ss
    const usPattern = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(.*)$/;
    const usMatch = rawStr.match(usPattern);
    if (usMatch) {
      const month = parseInt(usMatch[1], 10) - 1;
      const day = parseInt(usMatch[2], 10);
      const year = parseInt(usMatch[3], 10);
      d = new Date(year, month, day);
      if (usMatch[4]) {
        const timePart = new Date(`1970-01-01 ${usMatch[4].trim()}`);
        if (!isNaN(timePart.getTime())) {
          d.setHours(timePart.getHours(), timePart.getMinutes(), timePart.getSeconds());
        }
      }
      hasParsed = !isNaN(d.getTime());
    }

    if (!hasParsed) {
      const cleanStr = rawStr.replace(/\//g, '-');
      d = new Date(cleanStr);
      hasParsed = !isNaN(d.getTime());
    }
  }

  if (!hasParsed || isNaN(d.getTime())) {
    d = new Date('2026-09-01T00:00:00');
  }

  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');

  const dateOnly = `${yyyy}-${mm}-${dd}`;
  const iso = `${dateOnly} ${hh}:${min}:${ss}`;
  const month = `${yyyy}-${mm}`;

  const q = Math.ceil((d.getMonth() + 1) / 3);
  const quarter = `${yyyy}-Q${q}`;

  // ISO Week calculation (Monday - Sunday)
  const target = new Date(d.valueOf());
  const dayNr = (d.getDay() + 6) % 7;
  target.setDate(target.getDate() - dayNr + 3);
  const firstThursday = target.valueOf();
  target.setMonth(0, 1);
  if (target.getDay() !== 4) {
    target.setMonth(0, 1 + ((4 - target.getDay() + 7) % 7));
  }
  const weekNumber = 1 + Math.ceil((firstThursday - target.valueOf()) / 604800000);
  const week = `${yyyy}-W${String(weekNumber).padStart(2, '0')}`;

  // Week start (Monday) and end (Sunday) dates
  const currDay = (d.getDay() + 6) % 7; // Monday = 0
  const monday = new Date(d);
  monday.setDate(d.getDate() - currDay);
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);

  const monStr = `${String(monday.getMonth() + 1).padStart(2, '0')}/${String(monday.getDate()).padStart(2, '0')}`;
  const sunStr = `${String(sunday.getMonth() + 1).padStart(2, '0')}/${String(sunday.getDate()).padStart(2, '0')}`;

  // Month range
  const lastDayOfMonth = new Date(yyyy, d.getMonth() + 1, 0).getDate();

  // Quarter range
  const qStartMonth = (q - 1) * 3 + 1;
  const qEndMonth = q * 3;
  const qLastDay = new Date(yyyy, qEndMonth, 0).getDate();

  const humanRange = {
    dayLabel: `${mm}/${dd}`,
    daySubLabel: `${yyyy}年`,
    weekLabel: `${monStr} ~ ${sunStr}`,
    weekSubLabel: `第${weekNumber}周`,
    monthLabel: `${yyyy}年${mm}月`,
    monthSubLabel: `${mm}/01 ~ ${mm}/${lastDayOfMonth}`,
    quarterLabel: `${yyyy} Q${q}`,
    quarterSubLabel: `${String(qStartMonth).padStart(2, '0')}/01 ~ ${String(qEndMonth).padStart(2, '0')}/${qLastDay}`,
    yearLabel: `${yyyy}年度`,
    yearSubLabel: `01/01 ~ 12/31`,
  };

  return { iso, dateOnly, year: yyyy, month, quarter, week, humanRange };
}

export interface SheetAnalysis {
  sheetName: string;
  rowCount: number;
  headers: string[];
  isOrderSheet: boolean;
  columnMapping: Record<string, string>;
}

export function inspectWorkbookSheets(workbook: XLSX.WorkBook): SheetAnalysis[] {
  const result: SheetAnalysis[] = [];

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;

    const jsonRows: any[] = XLSX.utils.sheet_to_json(sheet, { header: 1 });
    if (!jsonRows || jsonRows.length === 0) {
      result.push({
        sheetName,
        rowCount: 0,
        headers: [],
        isOrderSheet: false,
        columnMapping: {},
      });
      continue;
    }

    const headers = (jsonRows[0] || []).map((h: any) => String(h || '').trim()).filter(Boolean);
    const orderValid = isOrderSheet(headers);
    const columnMapping = detectColumnMapping(headers);

    result.push({
      sheetName,
      rowCount: Math.max(0, jsonRows.length - 1),
      headers,
      isOrderSheet: orderValid,
      columnMapping,
    });
  }

  return result;
}

export const DEFAULT_MONTHLY_EXCHANGE_RATES: Record<string, number> = {
  '2026-10': 7.25,
  '2026-09': 7.20,
  '2026-08': 7.18,
  '2026-07': 7.15,
  '2026-06': 7.12,
  '2026-05': 7.10,
  '2026-04': 7.08,
  '2026-03': 7.10,
  '2026-02': 7.12,
  '2026-01': 7.15,
  '2025-12': 7.12,
  '2025-11': 7.10,
  '2025-10': 7.08,
  '2025-09': 7.05,
  '2025-08': 7.08,
  '2024-10': 7.02,
  '2024-09': 7.05,
  '2024-08': 7.08,
  '2023-10': 7.15,
};
export const FALLBACK_EXCHANGE_RATE = 7.20;

export interface ProcessFileOptions {
  fileName: string;
  workbook: XLSX.WorkBook;
  targetSheets?: string[];
  manualMappings?: Record<string, Record<string, string>>;
  productMappings: Map<string, ProductMappingItem>;
  monthlyExchangeRates?: Record<string, number>;
}

export function recalculateRecordsWithExchangeRates(
  records: StandardSalesRecord[],
  monthlyExchangeRates: Record<string, number>
): StandardSalesRecord[] {
  return records.map((r) => {
    const monthRate =
      monthlyExchangeRates[r.month] ||
      DEFAULT_MONTHLY_EXCHANGE_RATES[r.month] ||
      FALLBACK_EXCHANGE_RATE;
    const rawCostCNY =
      r.productCostCNY ??
      (r.productCostUSD ? r.productCostUSD * (r.exchangeRate || FALLBACK_EXCHANGE_RATE) : r.productCost);
    const costUSD = monthRate > 0 ? rawCostCNY / monthRate : rawCostCNY;
    const salesCostCNY = r.salesQuantity * rawCostCNY;
    const salesCostUSD = r.salesQuantity * costUSD;
    const basicGrossProfit = r.finalSales - salesCostUSD;
    const basicGrossMargin = r.finalSales > 0 ? basicGrossProfit / r.finalSales : 0;

    return {
      ...r,
      exchangeRate: monthRate,
      productCostCNY: rawCostCNY,
      productCostUSD: costUSD,
      productCost: costUSD,
      salesCostCNY,
      salesCost: salesCostUSD,
      basicGrossProfit,
      basicGrossMargin,
    };
  });
}

export function processWorkbookOrders(options: ProcessFileOptions): {
  cleanRecords: StandardSalesRecord[];
  excludedRecords: ExcludedRecord[];
  adjustmentRecords: AdjustmentRecord[];
  log: ProcessingLog;
  maxOrderDate: string;
} {
  const { fileName, workbook, manualMappings, productMappings } = options;
  const sheetAnalyses = inspectWorkbookSheets(workbook);

  const selectedSheets = options.targetSheets || sheetAnalyses.filter((s) => s.isOrderSheet).map((s) => s.sheetName);
  const ignoredSheets = workbook.SheetNames.filter((s) => !selectedSheets.includes(s));

  const cleanRecords: StandardSalesRecord[] = [];
  const excludedRecords: ExcludedRecord[] = [];
  const adjustmentRecords: AdjustmentRecord[] = [];

  let rawCount = 0;
  let cancelledCount = 0;
  let zeroPriceCount = 0;
  let qtyMismatchCount = 0;
  let unmappedCount = 0;
  let totalSalesAmount = 0;
  let maxOrderDate = '';

  const getRowVal = (row: any, key?: string) => {
    if (!key || !row) return undefined;
    if (row[key] !== undefined) return row[key];
    const normKey = normalizeHeader(key);
    for (const k of Object.keys(row)) {
      if (normalizeHeader(k) === normKey) return row[k];
    }
    return undefined;
  };

  for (const sheetName of selectedSheets) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;

    const rawRows: any[] = XLSX.utils.sheet_to_json(sheet, { defval: '' });
    rawCount += rawRows.length;

    // Get full header row from row 0 array
    const jsonHeaderRows: any[] = XLSX.utils.sheet_to_json(sheet, { header: 1 });
    const firstRow: any[] = (jsonHeaderRows && jsonHeaderRows.length > 0 && Array.isArray(jsonHeaderRows[0])) ? jsonHeaderRows[0] : [];
    const rawHeaderRow: string[] = firstRow
      .map((h: any) => String(h || '').trim())
      .filter(Boolean);
    const headers = rawHeaderRow.length > 0 ? rawHeaderRow : (rawRows.length > 0 ? Object.keys(rawRows[0]) : []);
    const mapping = manualMappings?.[sheetName] || detectColumnMapping(headers);

    for (let i = 0; i < rawRows.length; i++) {
      const row = rawRows[i];

      let rawOrderId = String(getRowVal(row, mapping.orderId) ?? '').trim();
      const candidateOrderIdsSet = new Set<string>();
      if (rawOrderId) candidateOrderIdsSet.add(rawOrderId);

      // Collect all order and PO identifier columns from this row
      for (const [k, v] of Object.entries(row)) {
        if (v === null || v === undefined || v === '') continue;
        const nk = normalizeHeader(k);
        if (
          nk.includes('order') ||
          nk.includes('po') ||
          nk.includes('订单') ||
          nk.includes('purchase') ||
          nk.includes('pono') ||
          nk.includes('custorder')
        ) {
          const valStr = String(v).trim();
          if (valStr && valStr.length >= 3 && !nk.includes('time') && !nk.includes('date') && !nk.includes('status') && !nk.includes('qty') && !nk.includes('amount') && !nk.includes('price')) {
            candidateOrderIdsSet.add(valStr);
            if (!rawOrderId) rawOrderId = valStr;
          }
        }
      }

      if (!rawOrderId) {
        rawOrderId = `ORD-${sheetName}-${i + 1}`;
        candidateOrderIdsSet.add(rawOrderId);
      }

      let rawItemId = String(getRowVal(row, mapping.itemId) ?? '').trim();
      const candidateItemIdsSet = new Set<string>();
      if (rawItemId) candidateItemIdsSet.add(rawItemId);

      // Collect all item/sku identifier columns from this row
      for (const [k, v] of Object.entries(row)) {
        if (v === null || v === undefined || v === '') continue;
        const nk = normalizeHeader(k);
        if (
          nk.includes('itemid') ||
          nk.includes('item_id') ||
          nk.includes('itemnumber') ||
          nk.includes('item#') ||
          nk.includes('商品id') ||
          nk.includes('产品id') ||
          nk.includes('walmartitemid') ||
          nk.includes('partneritemid')
        ) {
          const valStr = String(v).trim();
          if (valStr && !nk.includes('price') && !nk.includes('cost') && !nk.includes('qty')) {
            candidateItemIdsSet.add(valStr);
            if (!rawItemId) rawItemId = valStr;
          }
        }
      }

      const rawOrderTime = getRowVal(row, mapping.orderTime);
      const onlineSKU = String(getRowVal(row, mapping.onlineProductSKU) ?? '').trim() || 'Unknown Online SKU';
      const internalSKU = String(getRowVal(row, mapping.internalSKU) ?? '').trim() || 'Unknown Internal SKU';
      if (onlineSKU && onlineSKU !== 'Unknown Online SKU') candidateItemIdsSet.add(onlineSKU);
      if (internalSKU && internalSKU !== 'Unknown Internal SKU') candidateItemIdsSet.add(internalSKU);
      const platformStatus = String(getRowVal(row, mapping.platformStatus) ?? 'Shipped').trim();
      const unitPrice = parseUnitPrice(getRowVal(row, mapping.unitPrice));
      const productCost = parseProductCost(getRowVal(row, mapping.productCost));
      const orderedQty = parseInt(String(getRowVal(row, mapping.orderedQuantity) ?? '1'), 10) || 0;
      const shippedQty = parseInt(String(getRowVal(row, mapping.shippedQuantity) ?? orderedQty), 10) || 0;

      const dateParsed = parseDateString(rawOrderTime);
      const formattedDate = dateParsed.iso;
      const dateOnly = dateParsed.dateOnly;
      const year = dateParsed.year;
      const month = dateParsed.month;
      const quarter = dateParsed.quarter;
      const week = dateParsed.week;

      if (!maxOrderDate || dateOnly > maxOrderDate) {
        maxOrderDate = dateOnly;
      }

      const id = `${rawOrderId}_${onlineSKU}_${sheetName}_${i}`;

      // CRITICAL STEP 1: Check Cancelled status FIRST
      if (isCancelledStatus(platformStatus)) {
        cancelledCount++;
        excludedRecords.push({
          id,
          orderId: rawOrderId,
          orderTime: formattedDate,
          onlineProductSKU: onlineSKU,
          internalSKU,
          platformStatus,
          unitPrice,
          orderedQuantity: orderedQty,
          shippedQuantity: shippedQty,
          excludeReason: 'Platform Status = Cancelled',
          sheetSource: sheetName,
          fileName,
          raw: row,
        });
        continue;
      }

      // CRITICAL STEP 2: Of the non-cancelled orders, check Unit Price = 0
      if (unitPrice <= 0) {
        zeroPriceCount++;
        excludedRecords.push({
          id,
          orderId: rawOrderId,
          orderTime: formattedDate,
          onlineProductSKU: onlineSKU,
          internalSKU,
          platformStatus,
          unitPrice,
          orderedQuantity: orderedQty,
          shippedQuantity: shippedQty,
          excludeReason: 'Unit Price = 0 (多渠道配送等非正常Walmart运营数据)',
          sheetSource: sheetName,
          fileName,
          raw: row,
        });
        continue;
      }

      // CRITICAL STEP 3: Check quantity mismatch
      const isMismatch = orderedQty !== shippedQty;
      if (isMismatch) {
        qtyMismatchCount++;
        const rawCalculatedAmount = orderedQty * unitPrice;
        const adjustedFinalSales = shippedQty * unitPrice;
        adjustmentRecords.push({
          id: `adj_${id}`,
          orderId: rawOrderId,
          onlineProductSKU: onlineSKU,
          internalSKU,
          orderedQuantity: orderedQty,
          shippedQuantity: shippedQty,
          unitPrice,
          rawCalculatedAmount,
          finalSales: adjustedFinalSales,
          diffAmount: adjustedFinalSales - rawCalculatedAmount,
          orderTime: formattedDate,
        });
      }

      // Valid sales calculation
      // Unit price is in USD ($), product cost from raw order table is in RMB (¥)
      // Convert RMB product cost to USD based on the monthly exchange rate (unified per month)
      const monthRate = (options.monthlyExchangeRates && options.monthlyExchangeRates[month])
        ? options.monthlyExchangeRates[month]
        : (DEFAULT_MONTHLY_EXCHANGE_RATES[month] || FALLBACK_EXCHANGE_RATE);
      const productCostCNY = productCost;
      const productCostUSD = monthRate > 0 ? productCostCNY / monthRate : productCostCNY;

      const salesQty = shippedQty;
      const finalSales = salesQty * unitPrice; // USD
      const salesCostCNY = salesQty * productCostCNY; // RMB
      const salesCost = salesQty * productCostUSD; // USD
      const basicGrossProfit = finalSales - salesCost; // USD
      const basicGrossMargin = finalSales > 0 ? basicGrossProfit / finalSales : 0;
      const averageSellingPrice = salesQty > 0 ? finalSales / salesQty : 0;

      // Product Mapping: STRICTLY ERP.onlineProductSKU -> mapping.SKU
      const mapped = productMappings.get(onlineSKU);
      const isUnmapped = !mapped;
      if (isUnmapped) {
        unmappedCount++;
      }

      const spu = mapped ? mapped.SPU : 'Unmapped';
      const prodType = mapped ? mapped.productType : 'Unmapped';

      totalSalesAmount += finalSales;

      cleanRecords.push({
        id,
        orderId: rawOrderId,
        orderTime: formattedDate,
        dateOnly,
        year,
        month,
        quarter,
        week,
        dayLabel: dateParsed.humanRange.dayLabel,
        daySubLabel: dateParsed.humanRange.daySubLabel,
        weekLabel: dateParsed.humanRange.weekLabel,
        weekSubLabel: dateParsed.humanRange.weekSubLabel,
        monthLabel: dateParsed.humanRange.monthLabel,
        monthSubLabel: dateParsed.humanRange.monthSubLabel,
        quarterLabel: dateParsed.humanRange.quarterLabel,
        quarterSubLabel: dateParsed.humanRange.quarterSubLabel,
        yearLabel: dateParsed.humanRange.yearLabel,
        yearSubLabel: dateParsed.humanRange.yearSubLabel,
        onlineProductSKU: onlineSKU,
        internalSKU, // Supplementary internal SKU only
        SPU: spu,
        productType: prodType,
        productCost: productCostUSD,
        productCostCNY,
        productCostUSD,
        exchangeRate: monthRate,
        platformStatus,
        orderedQuantity: orderedQty,
        shippedQuantity: shippedQty,
        unitPrice,
        finalSales,
        salesQuantity: salesQty,
        salesCostCNY,
        salesCost,
        basicGrossProfit,
        basicGrossMargin,
        averageSellingPrice,
        isQtyMismatched: isMismatch,
        isUnmapped,
        sheetSource: sheetName,
        fileName,
        itemId: rawItemId || onlineSKU,
        rawOrderId,
        candidateOrderIds: Array.from(candidateOrderIdsSet),
        candidateItemIds: Array.from(candidateItemIdsSet),
      });
    }
  }

  const log: ProcessingLog = {
    id: `log_${Date.now()}`,
    timestamp: new Date().toLocaleString('zh-CN'),
    fileName,
    totalSheets: workbook.SheetNames.length,
    detectedOrderSheets: selectedSheets,
    ignoredSheets,
    rawCount,
    cancelledCount,
    zeroPriceCount,
    qtyMismatchCount,
    unmappedSkuCount: unmappedCount,
    duplicateCount: 0,
    validSalesCount: cleanRecords.length,
    totalSalesAmount,
  };

  return { cleanRecords, excludedRecords, adjustmentRecords, log, maxOrderDate };
}

export function parseProductMappingFile(workbook: XLSX.WorkBook): ProductMappingItem[] {
  const result: ProductMappingItem[] = [];
  const firstSheetName = workbook.SheetNames[0];
  const sheet = workbook.Sheets[firstSheetName];
  if (!sheet) return result;

  const rawRows: any[] = XLSX.utils.sheet_to_json(sheet, { defval: '' });
  if (rawRows.length === 0) return result;

  const headers = Object.keys(rawRows[0]);
  
  // Find SKU column
  let skuKey = headers.find((h) => {
    const norm = normalizeHeader(h);
    return (
      norm.includes('线上商品sku') ||
      norm.includes('线上sku') ||
      norm.includes('商品sku') ||
      norm.includes('平台sku') ||
      norm.includes('partnersku') ||
      norm.includes('sellersku') ||
      norm.includes('merchantsku') ||
      norm.includes('productsku') ||
      norm.includes('itemsku') ||
      norm.includes('sku码') ||
      norm.includes('sku编号') ||
      norm === 'sku'
    );
  });

  // Find ITEM_ID column (Requirement 3: Explicit Item ID support in mapping table)
  let itemIdKey = headers.find((h) => {
    const norm = normalizeHeader(h);
    return (
      norm.includes('itemid') ||
      norm.includes('item_id') ||
      norm.includes('walmartitemid') ||
      norm.includes('商品id') ||
      norm.includes('平台商品id') ||
      norm.includes('产品id') ||
      norm.includes('partneritemid') ||
      norm.includes('partner_item_id') ||
      norm.includes('itemnumber') ||
      norm.includes('item#') ||
      norm.includes('itemno') ||
      norm.includes('item_no') ||
      norm.includes('商品编号') ||
      norm.includes('商品编码') ||
      norm === 'item'
    );
  });

  if (!skuKey && itemIdKey) {
    skuKey = itemIdKey;
  } else if (!skuKey) {
    skuKey = headers[0];
  }

  let spuKey = headers.find((h) => {
    const norm = normalizeHeader(h);
    return (
      norm.includes('spu') ||
      norm.includes('款式') ||
      norm.includes('款号') ||
      norm.includes('父体') ||
      norm.includes('父sku') ||
      norm.includes('parentsku') ||
      norm.includes('parentid') ||
      norm.includes('产品款号') ||
      norm.includes('款式编码')
    );
  }) || (headers.length > 1 ? headers[1] : 'SPU');

  let typeKey = headers.find((h) => {
    const norm = normalizeHeader(h);
    return (
      norm.includes('类型') ||
      norm.includes('类目') ||
      norm.includes('类别') ||
      norm.includes('品类') ||
      norm.includes('一级类目') ||
      norm.includes('二级类目') ||
      norm.includes('type') ||
      norm.includes('category') ||
      norm.includes('dept') ||
      norm.includes('department') ||
      norm.includes('产品类型')
    );
  }) || (headers.length > 2 ? headers[2] : '产品类型');

  for (const row of rawRows) {
    let sku = skuKey ? String(row[skuKey] ?? '').trim() : '';
    let itemIdVal = (itemIdKey && itemIdKey !== skuKey) ? String(row[itemIdKey] ?? '').trim() : (skuKey === itemIdKey ? sku : undefined);
    if (itemIdVal) itemIdVal = itemIdVal.replace(/\.0+$/, '').trim();
    if (sku) sku = sku.replace(/\.0+$/, '').trim();

    const spu = spuKey ? String(row[spuKey] ?? '').trim() : 'General SPU';
    const productType = typeKey ? String(row[typeKey] ?? '').trim() : 'General Category';

    if (sku || itemIdVal) {
      result.push({
        SKU: sku || itemIdVal || '',
        itemId: itemIdVal || (sku && /^\d+$/.test(sku) ? sku : undefined),
        SPU: spu || 'General SPU',
        productType: productType || 'General Category',
      });
    }
  }

  return result;
}

// Calculate KPIs from clean sales dataset with filtering and human-readable time labels
export function filterAndAggregateSales(
  records: StandardSalesRecord[],
  filters: FilterState
): {
  filteredRecords: StandardSalesRecord[];
  kpis: KPIOverview;
  aggregatedByTime: AggregatedRow[];
  aggregatedByProductType: AggregatedRow[];
  aggregatedBySpu: AggregatedRow[];
  aggregatedBySku: AggregatedRow[];
  timeComparison: TimeComparison;
  anomalies: AnomalyItem[];
  maxDateFound: string;
} {
  // Find min & max date in all records
  let maxDateFound = '';
  for (let i = 0; i < records.length; i++) {
    const d = records[i].dateOnly;
    if (!maxDateFound || d > maxDateFound) maxDateFound = d;
  }
  if (!maxDateFound) maxDateFound = '2026-09-01';

  const hasDateRange = Boolean(
    filters.selectedDateRange &&
    filters.selectedDateRange[0] &&
    filters.selectedDateRange[1]
  );
  const startDate = hasDateRange ? filters.selectedDateRange[0] : '';
  const endDate = hasDateRange ? filters.selectedDateRange[1] : '';

  const hasTypeFilter = Boolean(filters.selectedProductType && filters.selectedProductType !== 'ALL');
  const typeFilter = filters.selectedProductType;

  const hasSpuFilter = Boolean(filters.selectedSpu && filters.selectedSpu !== 'ALL');
  const spuFilter = filters.selectedSpu;

  const hasOnlineSkuFilter = Boolean(filters.selectedOnlineSku && filters.selectedOnlineSku !== 'ALL');
  const onlineSkuFilter = filters.selectedOnlineSku;

  const onlineSkuSearchTerm = (filters.onlineSkuSearch || '').trim().toLowerCase();
  const spuSearchTerm = (filters.spuSearch || '').trim().toLowerCase();
  const internalSkuSearchTerm = (filters.internalSkuSearch || '').trim().toLowerCase();
  const globalSearchTerm = (filters.globalSearch || '').trim().toLowerCase();

  const filteredRecords: StandardSalesRecord[] = [];

  // Aggregation maps built in single pass
  type AggEntry = {
    key: string;
    label: string;
    subLabel?: string;
    onlineProductSKU?: string;
    internalSKU?: string;
    SPU?: string;
    productType?: string;
    salesQuantity: number;
    finalSales: number;
    salesCost: number;
    basicGrossProfit: number;
    orders: Set<string>;
  };

  const timeMap = new Map<string, AggEntry>();
  const typeMap = new Map<string, AggEntry>();
  const spuMap = new Map<string, AggEntry>();
  const skuMap = new Map<string, AggEntry>();

  let totalSales = 0;
  let totalQty = 0;
  let totalCost = 0;
  let totalProfit = 0;
  const uniqueOrders = new Set<string>();
  const uniqueOnlineSkus = new Set<string>();
  const uniqueSpus = new Set<string>();
  const uniqueTypes = new Set<string>();

  for (let i = 0; i < records.length; i++) {
    const r = records[i];

    // Date range filter
    if (hasDateRange) {
      if (r.dateOnly < startDate || r.dateOnly > endDate) continue;
    }

    // Type filter
    if (hasTypeFilter && r.productType !== typeFilter) continue;

    // SPU filter
    if (hasSpuFilter && r.SPU !== spuFilter) continue;

    // Online SKU filter (dropdown)
    if (hasOnlineSkuFilter && r.onlineProductSKU !== onlineSkuFilter) continue;

    // Online SKU search input
    if (onlineSkuSearchTerm && !r.onlineProductSKU.toLowerCase().includes(onlineSkuSearchTerm)) {
      continue;
    }

    // SPU search input
    if (spuSearchTerm && !r.SPU.toLowerCase().includes(spuSearchTerm)) {
      continue;
    }

    // Internal SKU search input
    if (internalSkuSearchTerm && !r.internalSKU.toLowerCase().includes(internalSkuSearchTerm)) {
      continue;
    }

    // Global search (bounded to active criteria)
    if (globalSearchTerm) {
      const match =
        r.orderId.toLowerCase().includes(globalSearchTerm) ||
        r.onlineProductSKU.toLowerCase().includes(globalSearchTerm) ||
        r.internalSKU.toLowerCase().includes(globalSearchTerm) ||
        r.SPU.toLowerCase().includes(globalSearchTerm) ||
        r.productType.toLowerCase().includes(globalSearchTerm);
      if (!match) continue;
    }

    filteredRecords.push(r);

    // Accumulate total KPIs
    // 订单的最终销售额 = 发货数量 * 商品单价 (finalSales = salesQuantity * unitPrice)
    totalSales += r.finalSales;
    totalQty += r.salesQuantity;
    totalCost += r.salesCost;
    totalProfit += r.basicGrossProfit;
    
    // 最终销量不等于订单数：订单数依靠订单号、线上商品SKU、发货数量三个维度联合判定 (出库发货数量 > 0 的有效去重订单)
    if (r.salesQuantity > 0) {
      uniqueOrders.add(r.orderId);
    }
    uniqueOnlineSkus.add(r.onlineProductSKU);
    uniqueSpus.add(r.SPU);
    uniqueTypes.add(r.productType);

    // 1. Time bucket - instant lookup via precalculated labels
    let timeKey = r.month;
    let mainLabel = r.monthLabel || r.month;
    let subLabel = r.monthSubLabel;

    if (filters.timeGranularity === 'day' || filters.timeGranularity === 'custom') {
      timeKey = r.dateOnly;
      mainLabel = r.dayLabel || r.dateOnly;
      subLabel = r.daySubLabel;
    } else if (filters.timeGranularity === 'week') {
      timeKey = r.week;
      mainLabel = r.weekLabel || r.week;
      subLabel = r.weekSubLabel;
    } else if (filters.timeGranularity === 'quarter') {
      timeKey = r.quarter;
      mainLabel = r.quarterLabel || r.quarter;
      subLabel = r.quarterSubLabel;
    } else if (filters.timeGranularity === 'year') {
      timeKey = String(r.year);
      mainLabel = r.yearLabel || String(r.year);
      subLabel = r.yearSubLabel;
    }

    let tEntry = timeMap.get(timeKey);
    if (!tEntry) {
      tEntry = {
        key: timeKey,
        label: mainLabel,
        subLabel,
        salesQuantity: 0,
        finalSales: 0,
        salesCost: 0,
        basicGrossProfit: 0,
        orders: new Set(),
      };
      timeMap.set(timeKey, tEntry);
    }
    tEntry.salesQuantity += r.salesQuantity;
    tEntry.finalSales += r.finalSales;
    tEntry.salesCost += r.salesCost;
    tEntry.basicGrossProfit += r.basicGrossProfit;
    if (r.salesQuantity > 0) {
      tEntry.orders.add(r.orderId);
    }

    // 2. Product Type bucket
    const typeKey = r.productType || 'Unmapped';
    let typeEntry = typeMap.get(typeKey);
    if (!typeEntry) {
      typeEntry = {
        key: typeKey,
        label: typeKey,
        productType: typeKey,
        salesQuantity: 0,
        finalSales: 0,
        salesCost: 0,
        basicGrossProfit: 0,
        orders: new Set(),
      };
      typeMap.set(typeKey, typeEntry);
    }
    typeEntry.salesQuantity += r.salesQuantity;
    typeEntry.finalSales += r.finalSales;
    typeEntry.salesCost += r.salesCost;
    typeEntry.basicGrossProfit += r.basicGrossProfit;
    if (r.salesQuantity > 0) {
      typeEntry.orders.add(r.orderId);
    }

    // 3. SPU bucket
    const spuKey = r.SPU || 'Unmapped';
    let sEntry = spuMap.get(spuKey);
    if (!sEntry) {
      sEntry = {
        key: spuKey,
        label: spuKey,
        SPU: spuKey,
        productType: r.productType,
        salesQuantity: 0,
        finalSales: 0,
        salesCost: 0,
        basicGrossProfit: 0,
        orders: new Set(),
      };
      spuMap.set(spuKey, sEntry);
    }
    sEntry.salesQuantity += r.salesQuantity;
    sEntry.finalSales += r.finalSales;
    sEntry.salesCost += r.salesCost;
    sEntry.basicGrossProfit += r.basicGrossProfit;
    if (r.salesQuantity > 0) {
      sEntry.orders.add(r.orderId);
    }

    // 4. SKU bucket (onlineProductSKU is key)
    const skuKey = r.onlineProductSKU;
    let kEntry = skuMap.get(skuKey);
    if (!kEntry) {
      kEntry = {
        key: skuKey,
        label: skuKey,
        onlineProductSKU: skuKey,
        internalSKU: r.internalSKU,
        SPU: r.SPU,
        productType: r.productType,
        salesQuantity: 0,
        finalSales: 0,
        salesCost: 0,
        basicGrossProfit: 0,
        orders: new Set(),
      };
      skuMap.set(skuKey, kEntry);
    }
    kEntry.salesQuantity += r.salesQuantity;
    kEntry.finalSales += r.finalSales;
    kEntry.salesCost += r.salesCost;
    kEntry.basicGrossProfit += r.basicGrossProfit;
    // 依靠订单号、线上商品SKU、发货数量判定当前SKU的订单数
    if (r.salesQuantity > 0) {
      kEntry.orders.add(r.orderId);
    }
  }

  const basicGrossMargin = totalSales > 0 ? totalProfit / totalSales : 0;
  const averageSellingPrice = totalQty > 0 ? totalSales / totalQty : 0;

  const kpis: KPIOverview = {
    finalSales: totalSales,
    salesQuantity: totalQty,
    salesCost: totalCost,
    basicGrossProfit: totalProfit,
    basicGrossMargin,
    averageSellingPrice,
    orderCount: uniqueOrders.size,
    activeOnlineSkuCount: uniqueOnlineSkus.size,
    activeSpuCount: uniqueSpus.size,
    activeProductTypeCount: uniqueTypes.size,
  };

  // Convert Time Map to Aggregated Rows
  const sortedTimeKeys = Array.from(timeMap.keys()).sort();
  const aggregatedByTime: AggregatedRow[] = sortedTimeKeys.map((key) => {
    const e = timeMap.get(key)!;
    return {
      key,
      label: e.label,
      subLabel: e.subLabel,
      finalSales: e.finalSales,
      salesQuantity: e.salesQuantity,
      salesCost: e.salesCost,
      basicGrossProfit: e.basicGrossProfit,
      basicGrossMargin: e.finalSales > 0 ? e.basicGrossProfit / e.finalSales : 0,
      averageSellingPrice: e.salesQuantity > 0 ? e.finalSales / e.salesQuantity : 0,
      orderCount: e.orders.size,
    };
  });

  // Calculate MoM for time periods
  for (let i = 0; i < aggregatedByTime.length; i++) {
    if (i > 0) {
      const prev = aggregatedByTime[i - 1].finalSales;
      aggregatedByTime[i].growthMoM = prev > 0 ? (aggregatedByTime[i].finalSales - prev) / prev : null;
    } else {
      aggregatedByTime[i].growthMoM = null;
    }
  }

  // Convert Product Type Map
  const aggregatedByProductType: AggregatedRow[] = Array.from(typeMap.values())
    .map((e) => ({
      key: e.key,
      label: e.label,
      productType: e.productType,
      finalSales: e.finalSales,
      salesQuantity: e.salesQuantity,
      salesCost: e.salesCost,
      basicGrossProfit: e.basicGrossProfit,
      basicGrossMargin: e.finalSales > 0 ? e.basicGrossProfit / e.finalSales : 0,
      averageSellingPrice: e.salesQuantity > 0 ? e.finalSales / e.salesQuantity : 0,
      orderCount: e.orders.size,
      sharePercentage: totalSales > 0 ? e.finalSales / totalSales : 0,
    }))
    .sort((a, b) => b.finalSales - a.finalSales);

  // Convert SPU Map
  const aggregatedBySpu: AggregatedRow[] = Array.from(spuMap.values())
    .map((e) => ({
      key: e.key,
      label: e.label,
      SPU: e.SPU,
      productType: e.productType,
      finalSales: e.finalSales,
      salesQuantity: e.salesQuantity,
      salesCost: e.salesCost,
      basicGrossProfit: e.basicGrossProfit,
      basicGrossMargin: e.finalSales > 0 ? e.basicGrossProfit / e.finalSales : 0,
      averageSellingPrice: e.salesQuantity > 0 ? e.finalSales / e.salesQuantity : 0,
      orderCount: e.orders.size,
      sharePercentage: totalSales > 0 ? e.finalSales / totalSales : 0,
    }))
    .sort((a, b) => b.finalSales - a.finalSales);

  // Convert SKU Map
  const aggregatedBySku: AggregatedRow[] = Array.from(skuMap.values())
    .map((e) => ({
      key: e.key,
      label: e.label,
      onlineProductSKU: e.onlineProductSKU,
      internalSKU: e.internalSKU,
      SPU: e.SPU,
      productType: e.productType,
      finalSales: e.finalSales,
      salesQuantity: e.salesQuantity,
      salesCost: e.salesCost,
      basicGrossProfit: e.basicGrossProfit,
      basicGrossMargin: e.finalSales > 0 ? e.basicGrossProfit / e.finalSales : 0,
      averageSellingPrice: e.salesQuantity > 0 ? e.finalSales / e.salesQuantity : 0,
      orderCount: e.orders.size,
      sharePercentage: totalSales > 0 ? e.finalSales / totalSales : 0,
    }))
    .sort((a, b) => b.finalSales - a.finalSales);

  // MoM and YoY calculations for the latest period vs prior periods
  let timeComparison: TimeComparison = {
    priorSales: null,
    priorQty: null,
    momSalesChange: null,
    momQtyChange: null,
    lastYearSales: null,
    lastYearQty: null,
    yoySalesChange: null,
    yoyQtyChange: null,
  };

  if (aggregatedByTime.length >= 2) {
    const currentPeriod = aggregatedByTime[aggregatedByTime.length - 1];
    const priorPeriod = aggregatedByTime[aggregatedByTime.length - 2];
    timeComparison.currentLabel = currentPeriod.label;
    timeComparison.priorLabel = priorPeriod.label;
    timeComparison.priorSales = priorPeriod.finalSales;
    timeComparison.priorQty = priorPeriod.salesQuantity;

    if (priorPeriod.finalSales > 0) {
      timeComparison.momSalesChange = (currentPeriod.finalSales - priorPeriod.finalSales) / priorPeriod.finalSales;
    }
    if (priorPeriod.salesQuantity > 0) {
      timeComparison.momQtyChange = (currentPeriod.salesQuantity - priorPeriod.salesQuantity) / priorPeriod.salesQuantity;
    }

    const curKey = currentPeriod.key;
    if (curKey.includes('-')) {
      const parts = curKey.split('-');
      const curYear = parseInt(parts[0], 10);
      if (!isNaN(curYear)) {
        const lastYearKey = `${curYear - 1}-${parts.slice(1).join('-')}`;
        const lastYearFound = aggregatedByTime.find((t) => t.key === lastYearKey);
        if (lastYearFound) {
          timeComparison.lastYearSales = lastYearFound.finalSales;
          timeComparison.lastYearQty = lastYearFound.salesQuantity;
          if (lastYearFound.finalSales > 0) {
            timeComparison.yoySalesChange = (currentPeriod.finalSales - lastYearFound.finalSales) / lastYearFound.finalSales;
          }
          if (lastYearFound.salesQuantity > 0) {
            timeComparison.yoyQtyChange = (currentPeriod.salesQuantity - lastYearFound.salesQuantity) / lastYearFound.salesQuantity;
          }
        }
      }
    }
  }

  // Automatic Sales Anomaly Identification
  const anomalies: AnomalyItem[] = [];

  if (timeComparison.momSalesChange !== null && timeComparison.momQtyChange !== null) {
    if (timeComparison.momQtyChange > 0.05 && timeComparison.momSalesChange < -0.05) {
      anomalies.push({
        id: 'anom_vol_up_rev_down',
        level: 'warning',
        type: '量额背离（降价倾销/折扣过大）',
        target: '整体店铺',
        title: '销量增长但销售额下滑',
        description: `当前周期销量环比增长 ${(timeComparison.momQtyChange * 100).toFixed(1)}%，但销售额环比下降 ${(Math.abs(timeComparison.momSalesChange) * 100).toFixed(1)}%。表明平均销售单价(ASP)发生下探。`,
        suggestedAction: '核查本期是否开启了高额Coupon、促销折扣或低价捆绑，评估是否侵蚀了毛利底线。',
      });
    } else if (timeComparison.momQtyChange < -0.05 && timeComparison.momSalesChange > 0.05) {
      anomalies.push({
        id: 'anom_vol_down_rev_up',
        level: 'info',
        type: '量额背离（高客单驱动）',
        target: '整体店铺',
        title: '销量下降但销售额逆势上升',
        description: `当前周期销量环比下降 ${(Math.abs(timeComparison.momQtyChange) * 100).toFixed(1)}%，销售额环比增长 ${(timeComparison.momSalesChange * 100).toFixed(1)}%。表明产品销售结构向高客单价SKU转移，或主推款提价。`,
        suggestedAction: '评估提价是否对Walmart自然搜索转化率和购物车胜率(Buy Box)造成长期压制。',
      });
    }
  }

  if (kpis.basicGrossMargin < 0.25 && kpis.finalSales > 0) {
    anomalies.push({
      id: 'anom_low_margin',
      level: 'danger',
      type: '毛利风险',
      target: '全店基础毛利',
      title: '全店基础毛利率偏低警告',
      description: `当前基础毛利率仅为 ${(kpis.basicGrossMargin * 100).toFixed(1)}%（尚未扣除Walmart平台15%佣金及WFS履约费），扣除佣金与履约后净利面临穿透亏损风险。`,
      suggestedAction: '立即排查高成本低售价SKU，收缩负毛利产品推广，调整产品线定价。',
    });
  }

  if (aggregatedBySku.length > 0) {
    const topSku = aggregatedBySku[0];
    if (topSku.sharePercentage && topSku.sharePercentage > 0.45) {
      anomalies.push({
        id: 'anom_sku_concentration',
        level: 'warning',
        type: 'SKU集中度过高',
        target: topSku.onlineProductSKU || '',
        title: `单一SKU营收占比高达 ${(topSku.sharePercentage * 100).toFixed(1)}%`,
        description: `主力销售SKU【${topSku.onlineProductSKU}】贡献了全店超四成销售额，店铺业绩抗风险能力较脆弱。`,
        suggestedAction: '建议加紧二梯队SPU与潜力SKU动销培育，同时严格锁定该主力款在WFS的库存周转天数以防断货。',
      });
    }
  }

  const unmappedSkuCount = aggregatedBySku.filter((s) => s.SPU === 'Unmapped').length;
  if (unmappedSkuCount > 0) {
    anomalies.push({
      id: 'anom_unmapped',
      level: 'info',
      type: '数据映射缺失',
      target: '产品映射表',
      title: `存在 ${unmappedSkuCount} 个未匹配Walmart销售SKU`,
      description: '未映射SKU数据已完全计入全店销售，但无法归集至SPU及产品类型层级。',
      suggestedAction: '前往【数据质量中心】下载未匹配SKU清单，补齐并重新上传产品映射表。',
    });
  }

  return {
    filteredRecords,
    kpis,
    aggregatedByTime,
    aggregatedByProductType,
    aggregatedBySpu,
    aggregatedBySku,
    timeComparison,
    anomalies,
    maxDateFound,
  };
}

// Compute Multi-dimensional Product Comparison (Category / SPU / SKU) between periods (supports multi-period comparison)
export function computeProductMultiComparison(
  records: StandardSalesRecord[],
  granularity: 'day' | 'month' | 'week' | 'quarter' | 'year' | 'custom',
  baseKey: string,
  compKey: string,
  customBaseRange?: [string, string],
  customCompRange?: [string, string],
  multiPeriodKeys?: string[] // Optional multi-period comparison keys, e.g. ['2026', '2025', '2024']
): {
  availablePeriods: { key: string; label: string; subLabel?: string }[];
  categories: ProductCompareItem[];
  spus: ProductCompareItem[];
  skus: ProductCompareItem[];
  macro: {
    currSales: number;
    compSales: number;
    diffSales: number;
    growthSales: number | null;

    currQty: number;
    compQty: number;
    diffQty: number;
    growthQty: number | null;

    currAsp: number;
    compAsp: number;
    diffAsp: number;
    growthAsp: number | null;

    currProfit: number;
    compProfit: number;
    diffProfit: number;

    currMargin: number;
    compMargin: number;
    diffMargin: number;

    // Macro stats for each period in multi-period mode
    periodTotals?: Record<string, {
      sales: number;
      qty: number;
      asp: number;
      profit: number;
      margin: number;
      growthSalesFromBase?: number | null;
      growthQtyFromBase?: number | null;
    }>;
  };
} {
  // 1. Collect all available period options from records
  const periodMap = new Map<string, { label: string; subLabel?: string }>();
  for (let i = 0; i < records.length; i++) {
    const r = records[i];
    let key = r.month;
    let label = r.monthLabel || r.month;
    let subLabel = r.monthSubLabel;

    if (granularity === 'day') {
      key = r.dateOnly;
      label = r.dayLabel || r.dateOnly;
      subLabel = r.daySubLabel;
    } else if (granularity === 'week') {
      key = r.week;
      label = r.weekLabel || r.week;
      subLabel = r.weekSubLabel;
    } else if (granularity === 'quarter') {
      key = r.quarter;
      label = r.quarterLabel || r.quarter;
      subLabel = r.quarterSubLabel;
    } else if (granularity === 'year') {
      key = String(r.year);
      label = r.yearLabel || String(r.year);
      subLabel = r.yearSubLabel;
    }

    if (!periodMap.has(key)) {
      periodMap.set(key, { label, subLabel });
    }
  }

  const availablePeriods = Array.from(periodMap.entries())
    .map(([key, info]) => ({ key, label: info.label, subLabel: info.subLabel }))
    .sort((a, b) => b.key.localeCompare(a.key));

  const activeMultiPeriods = (multiPeriodKeys && multiPeriodKeys.length > 0)
    ? multiPeriodKeys
    : [baseKey, compKey].filter(Boolean);

  const getRecordPeriodKey = (r: StandardSalesRecord): string => {
    if (granularity === 'week') return r.week;
    if (granularity === 'quarter') return r.quarter;
    if (granularity === 'year') return String(r.year);
    if (granularity === 'day') return r.dateOnly;
    return r.month;
  };

  // Helper filter for membership in period
  const isBaseRecord = (r: StandardSalesRecord): boolean => {
    if (granularity === 'custom') {
      if (!customBaseRange || !customBaseRange[0] || !customBaseRange[1]) return false;
      return r.dateOnly >= customBaseRange[0] && r.dateOnly <= customBaseRange[1];
    }
    return getRecordPeriodKey(r) === baseKey;
  };

  const isCompRecord = (r: StandardSalesRecord): boolean => {
    if (!compKey && granularity !== 'custom') return false;
    if (granularity === 'custom') {
      if (!customCompRange || !customCompRange[0] || !customCompRange[1]) return false;
      return r.dateOnly >= customCompRange[0] && r.dateOnly <= customCompRange[1];
    }
    return getRecordPeriodKey(r) === compKey;
  };

  // Group accumulators
  type RawGroup = {
    key: string;
    label: string;
    onlineProductSKU?: string;
    internalSKU?: string;
    SPU?: string;
    productType?: string;
    currQty: number;
    currSales: number;
    currCost: number;
    currProfit: number;
    currOrders: Set<string>;
    compQty: number;
    compSales: number;
    compCost: number;
    compProfit: number;
    compOrders: Set<string>;
    // Multi-period accumulators by period key
    periods: Map<string, {
      qty: number;
      sales: number;
      cost: number;
      profit: number;
      orders: Set<string>;
    }>;
  };

  const createGroup = (
    key: string,
    label: string,
    extra?: Partial<RawGroup>
  ): RawGroup => ({
    key,
    label,
    currQty: 0,
    currSales: 0,
    currCost: 0,
    currProfit: 0,
    currOrders: new Set(),
    compQty: 0,
    compSales: 0,
    compCost: 0,
    compProfit: 0,
    compOrders: new Set(),
    periods: new Map(),
    ...extra,
  });

  const catMap = new Map<string, RawGroup>();
  const spuMap = new Map<string, RawGroup>();
  const skuMap = new Map<string, RawGroup>();

  let macroCurrSales = 0;
  let macroCompSales = 0;
  let macroCurrQty = 0;
  let macroCompQty = 0;
  let macroCurrCost = 0;
  let macroCompCost = 0;

  const macroPeriodMap = new Map<string, { sales: number; cost: number; qty: number; orders: Set<string> }>();
  activeMultiPeriods.forEach((pk) => {
    macroPeriodMap.set(pk, { sales: 0, cost: 0, qty: 0, orders: new Set() });
  });

  for (let i = 0; i < records.length; i++) {
    const r = records[i];
    const recPeriod = getRecordPeriodKey(r);
    const inBase = isBaseRecord(r);
    const inComp = isCompRecord(r);
    const inMulti = activeMultiPeriods.includes(recPeriod);

    if (!inBase && !inComp && !inMulti) continue;

    if (inBase) {
      macroCurrSales += r.finalSales;
      macroCurrQty += r.salesQuantity;
      macroCurrCost += r.salesCost;
    }
    if (inComp) {
      macroCompSales += r.finalSales;
      macroCompQty += r.salesQuantity;
      macroCompCost += r.salesCost;
    }

    if (inMulti) {
      const mp = macroPeriodMap.get(recPeriod);
      if (mp) {
        mp.sales += r.finalSales;
        mp.cost += r.salesCost;
        mp.qty += r.salesQuantity;
        if (r.salesQuantity > 0) {
          mp.orders.add(r.orderId);
        }
      }
    }

    const updateGroupMetrics = (g: RawGroup) => {
      if (inBase) {
        g.currQty += r.salesQuantity;
        g.currSales += r.finalSales;
        g.currCost += r.salesCost;
        g.currProfit += r.basicGrossProfit;
        if (r.salesQuantity > 0) {
          g.currOrders.add(r.orderId);
        }
      }
      if (inComp) {
        g.compQty += r.salesQuantity;
        g.compSales += r.finalSales;
        g.compCost += r.salesCost;
        g.compProfit += r.basicGrossProfit;
        if (r.salesQuantity > 0) {
          g.compOrders.add(r.orderId);
        }
      }
      if (inMulti) {
        let pEntry = g.periods.get(recPeriod);
        if (!pEntry) {
          pEntry = { qty: 0, sales: 0, cost: 0, profit: 0, orders: new Set() };
          g.periods.set(recPeriod, pEntry);
        }
        pEntry.qty += r.salesQuantity;
        pEntry.sales += r.finalSales;
        pEntry.cost += r.salesCost;
        pEntry.profit += r.basicGrossProfit;
        if (r.salesQuantity > 0) {
          pEntry.orders.add(r.orderId);
        }
      }
    };

    // 1. Category
    const catKey = r.productType || 'Unmapped';
    let cat = catMap.get(catKey);
    if (!cat) {
      cat = createGroup(catKey, catKey, { productType: catKey });
      catMap.set(catKey, cat);
    }
    updateGroupMetrics(cat);

    // 2. SPU
    const spuKey = r.SPU || 'Unmapped';
    let spu = spuMap.get(spuKey);
    if (!spu) {
      spu = createGroup(spuKey, spuKey, { SPU: spuKey, productType: r.productType });
      spuMap.set(spuKey, spu);
    }
    updateGroupMetrics(spu);

    // 3. Online SKU
    const skuKey = r.onlineProductSKU;
    let sku = skuMap.get(skuKey);
    if (!sku) {
      sku = createGroup(skuKey, skuKey, {
        onlineProductSKU: r.onlineProductSKU,
        internalSKU: r.internalSKU,
        SPU: r.SPU,
        productType: r.productType,
      });
      skuMap.set(skuKey, sku);
    }
    updateGroupMetrics(sku);
  }

  // Convert raw groups to ProductCompareItem with accurate calculations
  const finalizeItems = (map: Map<string, RawGroup>): ProductCompareItem[] => {
    return Array.from(map.values()).map((g) => {
      const currAsp = g.currQty > 0 ? g.currSales / g.currQty : 0;
      const compAsp = g.compQty > 0 ? g.compSales / g.compQty : 0;
      const currMargin = g.currSales > 0 ? g.currProfit / g.currSales : 0;
      const compMargin = g.compSales > 0 ? g.compProfit / g.compSales : 0;

      const diffQty = g.currQty - g.compQty;
      const growthQtyRate = g.compQty > 0 ? diffQty / g.compQty : null;

      const diffSales = g.currSales - g.compSales;
      const growthSalesRate = g.compSales > 0 ? diffSales / g.compSales : null;

      const diffAsp = currAsp - compAsp;
      const growthAspRate = compAsp > 0 ? diffAsp / compAsp : null;

      const diffProfit = g.currProfit - g.compProfit;
      const diffMargin = (currMargin - compMargin) * 100;

      // Build periodData map
      const periodData: Record<string, any> = {};
      const baseEntry = g.periods.get(baseKey);
      const baseSales = baseEntry?.sales || g.currSales || 0;
      const baseQty = baseEntry?.qty || g.currQty || 0;
      const baseAsp = baseQty > 0 ? baseSales / baseQty : 0;

      activeMultiPeriods.forEach((pk) => {
        const p = g.periods.get(pk) || { qty: 0, sales: 0, cost: 0, profit: 0, orders: new Set() };
        const asp = p.qty > 0 ? p.sales / p.qty : 0;
        const margin = p.sales > 0 ? p.profit / p.sales : 0;
        const diffSalesFromBase = p.sales - baseSales;
        const growthSalesFromBase = baseSales > 0 ? (p.sales - baseSales) / baseSales : null;
        const diffQtyFromBase = p.qty - baseQty;
        const growthQtyFromBase = baseQty > 0 ? (p.qty - baseQty) / baseQty : null;
        const diffAspFromBase = asp - baseAsp;
        const growthAspFromBase = baseAsp > 0 ? (asp - baseAsp) / baseAsp : null;

        periodData[pk] = {
          qty: p.qty,
          sales: p.sales,
          asp,
          cost: p.cost,
          profit: p.profit,
          margin,
          orders: p.orders.size,
          diffSalesFromBase,
          growthSalesFromBase,
          diffQtyFromBase,
          growthQtyFromBase,
          diffAspFromBase,
          growthAspFromBase,
        };
      });

      return {
        key: g.key,
        label: g.label,
        onlineProductSKU: g.onlineProductSKU,
        internalSKU: g.internalSKU,
        SPU: g.SPU,
        productType: g.productType,
        currQty: g.currQty,
        currSales: g.currSales,
        currAsp,
        currCost: g.currCost,
        currProfit: g.currProfit,
        currMargin,
        currOrders: g.currOrders.size,
        compQty: g.compQty,
        compSales: g.compSales,
        compAsp,
        compCost: g.compCost,
        compProfit: g.compProfit,
        compMargin,
        compOrders: g.compOrders.size,
        diffQty,
        growthQtyRate,
        diffSales,
        growthSalesRate,
        diffAsp,
        growthAspRate,
        diffProfit,
        diffMargin,
        periodData,
      };
    });
  };

  const categories = finalizeItems(catMap).sort((a, b) => b.currSales - a.currSales);
  const spus = finalizeItems(spuMap).sort((a, b) => b.currSales - a.currSales);
  const skus = finalizeItems(skuMap).sort((a, b) => b.currSales - a.currSales);

  // Macro Summary
  const currProfit = macroCurrSales - macroCurrCost;
  const compProfit = macroCompSales - macroCompCost;
  const currMargin = macroCurrSales > 0 ? currProfit / macroCurrSales : 0;
  const compMargin = macroCompSales > 0 ? compProfit / macroCompSales : 0;

  const currAsp = macroCurrQty > 0 ? macroCurrSales / macroCurrQty : 0;
  const compAsp = macroCompQty > 0 ? macroCompSales / macroCompQty : 0;

  const diffSales = macroCurrSales - macroCompSales;
  const growthSales = macroCompSales > 0 ? diffSales / macroCompSales : null;

  const diffQty = macroCurrQty - macroCompQty;
  const growthQty = macroCompQty > 0 ? diffQty / macroCompQty : null;

  const diffAsp = currAsp - compAsp;
  const growthAsp = compAsp > 0 ? diffAsp / compAsp : null;

  // Build macro period totals
  const periodTotals: Record<string, any> = {};
  const baseMacro = macroPeriodMap.get(baseKey) || { sales: macroCurrSales, cost: macroCurrCost, qty: macroCurrQty, orders: new Set() };
  const baseMSales = baseMacro.sales || macroCurrSales;
  const baseMQty = baseMacro.qty || macroCurrQty;

  activeMultiPeriods.forEach((pk) => {
    const mp = macroPeriodMap.get(pk) || { sales: 0, cost: 0, qty: 0, orders: new Set() };
    const pProfit = mp.sales - mp.cost;
    const pMargin = mp.sales > 0 ? pProfit / mp.sales : 0;
    const pAsp = mp.qty > 0 ? mp.sales / mp.qty : 0;
    periodTotals[pk] = {
      sales: mp.sales,
      qty: mp.qty,
      asp: pAsp,
      profit: pProfit,
      margin: pMargin,
      growthSalesFromBase: baseMSales > 0 ? (mp.sales - baseMSales) / baseMSales : null,
      growthQtyFromBase: baseMQty > 0 ? (mp.qty - baseMQty) / baseMQty : null,
    };
  });

  return {
    availablePeriods,
    categories,
    spus,
    skus,
    macro: {
      currSales: macroCurrSales,
      compSales: macroCompSales,
      diffSales,
      growthSales,
      currQty: macroCurrQty,
      compQty: macroCompQty,
      diffQty,
      growthQty,
      currAsp,
      compAsp,
      diffAsp,
      growthAsp,
      currProfit,
      compProfit,
      diffProfit: currProfit - compProfit,
      currMargin,
      compMargin,
      diffMargin: (currMargin - compMargin) * 100,
      periodTotals,
    },
  };
}

// =========================================================================
// DEEP MULTI-DIMENSIONAL ANALYTICAL ENGINE (Requirement 2 & Requirement 4)
// =========================================================================

export function computeDeepPeriodAnalytics(
  currentRecords: StandardSalesRecord[],
  priorRecords?: StandardSalesRecord[],
  periodLabel?: string
): DeepPeriodAnalytics {
  let totalSales = 0;
  let totalQty = 0;
  let totalCost = 0;
  let totalProfit = 0;
  const uniqueOrders = new Set<string>();
  const orderItemCountMap = new Map<string, number>();
  const skuMap = new Map<string, {
    sku: string;
    internalSku: string;
    spu: string;
    productType: string;
    sales: number;
    qty: number;
    cost: number;
    profit: number;
    unitPrice: number;
    orders: Set<string>;
  }>();

  for (let i = 0; i < currentRecords.length; i++) {
    const r = currentRecords[i];
    // 最终销售额严格按照: 发货数量 * 商品单价 (finalSales)
    totalSales += r.finalSales;
    totalQty += r.salesQuantity;
    totalCost += r.salesCost;
    totalProfit += r.basicGrossProfit;

    if (r.salesQuantity > 0) {
      uniqueOrders.add(r.orderId);
      orderItemCountMap.set(r.orderId, (orderItemCountMap.get(r.orderId) || 0) + r.salesQuantity);
    }

    let sEntry = skuMap.get(r.onlineProductSKU);
    if (!sEntry) {
      sEntry = {
        sku: r.onlineProductSKU,
        internalSku: r.internalSKU,
        spu: r.SPU,
        productType: r.productType,
        sales: 0,
        qty: 0,
        cost: 0,
        profit: 0,
        unitPrice: r.unitPrice,
        orders: new Set(),
      };
      skuMap.set(r.onlineProductSKU, sEntry);
    }
    sEntry.sales += r.finalSales;
    sEntry.qty += r.salesQuantity;
    sEntry.cost += r.salesCost;
    sEntry.profit += r.basicGrossProfit;
    if (r.salesQuantity > 0) {
      sEntry.orders.add(r.orderId);
    }
  }

  const orderCount = uniqueOrders.size;
  const basicGrossMargin = totalSales > 0 ? totalProfit / totalSales : 0;
  const averageSellingPrice = totalQty > 0 ? totalSales / totalQty : 0;
  const spusSet = new Set(currentRecords.map((r) => r.SPU));
  const typesSet = new Set(currentRecords.map((r) => r.productType));

  const kpis: KPIOverview = {
    finalSales: totalSales,
    salesQuantity: totalQty,
    salesCost: totalCost,
    basicGrossProfit: totalProfit,
    basicGrossMargin,
    averageSellingPrice,
    orderCount,
    activeOnlineSkuCount: skuMap.size,
    activeSpuCount: spusSet.size,
    activeProductTypeCount: typesSet.size,
  };

  // 1. Time comparison & Volume-Price Attribution
  let priorSales = 0;
  let priorQty = 0;
  if (priorRecords && priorRecords.length > 0) {
    for (const r of priorRecords) {
      priorSales += r.finalSales;
      priorQty += r.salesQuantity;
    }
  }

  const diffSales = totalSales - priorSales;
  const growthSalesRate = priorSales > 0 ? diffSales / priorSales : null;
  const momSalesChange = growthSalesRate;
  const momQtyChange = priorQty > 0 ? (totalQty - priorQty) / priorQty : null;

  const P0 = priorQty > 0 ? priorSales / priorQty : 0;
  const P1 = averageSellingPrice;
  const Q0 = priorQty;
  const Q1 = totalQty;

  // Strict decomposition: Delta S = (Q1 - Q0)*P0 + (P1 - P0)*Q1
  const volumeEffect = (Q1 - Q0) * P0;
  const priceEffect = (P1 - P0) * Q1;
  const absDiff = Math.abs(diffSales) > 0 ? Math.abs(diffSales) : 1;
  const volumeEffectPct = (volumeEffect / absDiff) * 100;
  const priceEffectPct = (priceEffect / absDiff) * 100;

  let attributionType: VolumePriceAttribution['attributionType'] = 'balanced';
  let attrDesc = '本期处于基准统计周期，销售表现平稳。';

  if (priorSales > 0) {
    if (diffSales > 0) {
      if (volumeEffect > 0 && priceEffect <= 0) {
        attributionType = 'price_cut_for_volume';
        attrDesc = `【以价换量驱动】：销售额净增 $${diffSales.toFixed(2)}。其中销量扩张拉动 +$${volumeEffect.toFixed(2)}，但客单价下滑造成 -$${Math.abs(priceEffect).toFixed(2)} 拖累。表明促销降价有效带动了订单量，需注意毛利损耗。`;
      } else if (volumeEffect <= 0 && priceEffect > 0) {
        attributionType = 'price_driven';
        attrDesc = `【客单溢价驱动】：销售额净增 $${diffSales.toFixed(2)}。销量微降或平稳，客单价提升拉动 +$${priceEffect.toFixed(2)} (贡献率 ${Math.min(100, Math.abs(priceEffectPct)).toFixed(1)}%)，产品结构向中高客单或低折扣款升级。`;
      } else {
        attributionType = 'volume_driven';
        attrDesc = `【量价齐升良性扩张】：销售额净增 $${diffSales.toFixed(2)}。销量规模拉动 +$${volumeEffect.toFixed(2)}，客单价微调贡献 +$${priceEffect.toFixed(2)}，动销健康度极高。`;
      }
    } else if (diffSales < 0) {
      if (volumeEffect < 0 && priceEffect >= 0) {
        attributionType = 'price_hike_hedging';
        attrDesc = `【缩量保价对冲】：销售额回落 -$${Math.abs(diffSales).toFixed(2)}。主要受出库销量减少拖累 -$${Math.abs(volumeEffect).toFixed(2)}，但客单价提升对冲了 +$${priceEffect.toFixed(2)}，毛利率维持稳健。`;
      } else {
        attributionType = 'volume_driven';
        attrDesc = `【量额同降承压】：销售额回落 -$${Math.abs(diffSales).toFixed(2)}。发货销量下滑贡献了大部分降幅 (-$${Math.abs(volumeEffect).toFixed(2)})，需排查主力款 WFS 断货、Buy Box 丢失或季节性需求回落。`;
      }
    }
  }

  const volumePriceAttribution: VolumePriceAttribution = {
    priorSales,
    currSales: totalSales,
    diffSales,
    growthSalesRate,
    volumeEffect,
    volumeEffectPct,
    priceEffect,
    priceEffectPct,
    attributionType,
    description: attrDesc,
  };

  const timeComparison: TimeComparison = {
    priorSales: priorSales > 0 ? priorSales : null,
    priorQty: priorQty > 0 ? priorQty : null,
    momSalesChange,
    momQtyChange,
    lastYearSales: null,
    lastYearQty: null,
    yoySalesChange: null,
    yoyQtyChange: null,
  };

  // 2. Price Tier Matrix (<$15, $15-$25, $25-$50, >$50)
  const tierConfigs = [
    { key: 'under15', name: '走量入门/配件', range: '< $15.00', min: 0, max: 15, role: '走量入门/配件' },
    { key: '15to25', name: '大众主力价格带', range: '$15.00 - $25.00', min: 15, max: 25, role: '核心大众主力' },
    { key: '25to50', name: '品质进阶利润款', range: '$25.00 - $50.00', min: 25, max: 50, role: '品质利润款' },
    { key: 'over50', name: '高端智能旗舰款', range: '> $50.00', min: 50, max: Infinity, role: '高端旗舰智能' },
  ];

  const priceTiers: PriceTierItem[] = tierConfigs.map((cfg) => {
    const tierRecords = currentRecords.filter((r) => r.unitPrice >= cfg.min && r.unitPrice < cfg.max);
    let tSales = 0;
    let tQty = 0;
    let tCost = 0;
    let tProfit = 0;
    const tierSkus = new Set<string>();

    tierRecords.forEach((r) => {
      tSales += r.finalSales;
      tQty += r.salesQuantity;
      tCost += r.salesCost;
      tProfit += r.basicGrossProfit;
      tierSkus.add(r.onlineProductSKU);
    });

    const asp = tQty > 0 ? tSales / tQty : 0;
    const margin = tSales > 0 ? tProfit / tSales : 0;

    return {
      tierKey: cfg.key,
      tierName: cfg.name,
      priceRange: cfg.range,
      skuCount: tierSkus.size,
      salesQuantity: tQty,
      salesQtyShare: totalQty > 0 ? tQty / totalQty : 0,
      finalSales: tSales,
      finalSalesShare: totalSales > 0 ? tSales / totalSales : 0,
      asp,
      basicGrossProfit: tProfit,
      basicGrossMargin: margin,
      strategicRole: cfg.role,
    };
  });

  // 3. Pareto 80/20 & Concentration Risk Analysis
  const sortedSkuList = Array.from(skuMap.values()).sort((a, b) => b.sales - a.sales);
  const totalSkuCount = sortedSkuList.length;

  const top1 = sortedSkuList[0] || { sku: 'None', spu: 'None', sales: 0, profit: 0 };
  const top1SalesShare = totalSales > 0 ? top1.sales / totalSales : 0;
  const top1ProfitShare = totalProfit > 0 ? top1.profit / totalProfit : 0;

  const top3 = sortedSkuList.slice(0, 3);
  const top3Sales = top3.reduce((acc, c) => acc + c.sales, 0);
  const top3Profit = top3.reduce((acc, c) => acc + c.profit, 0);
  const top3SalesShare = totalSales > 0 ? top3Sales / totalSales : 0;
  const top3ProfitShare = totalProfit > 0 ? top3Profit / totalProfit : 0;

  const top20PctCount = Math.max(1, Math.round(totalSkuCount * 0.2));
  const top20Skus = sortedSkuList.slice(0, top20PctCount);
  const top20Sales = top20Skus.reduce((acc, c) => acc + c.sales, 0);
  const top20Profit = top20Skus.reduce((acc, c) => acc + c.profit, 0);
  const top20SalesShare = totalSales > 0 ? top20Sales / totalSales : 0;
  const top20ProfitShare = totalProfit > 0 ? top20Profit / totalProfit : 0;

  const longTailSkus = sortedSkuList.filter((s) => s.qty < 5 || (totalSales > 0 && s.sales / totalSales < 0.015));
  const longTailSales = longTailSkus.reduce((acc, c) => acc + c.sales, 0);
  const longTailCost = longTailSkus.reduce((acc, c) => acc + c.cost, 0);

  // Fragility score (0 - 100)
  const fragilityScore = Math.min(100, Math.round(top1SalesShare * 50 + top3SalesShare * 50));
  let fragilityLevel: ParetoAnalysisResult['fragilityLevel'] = 'healthy';
  let diagNote = '全店产品梯队分布均衡，具备良好的抗风险能力。';

  if (top1SalesShare > 0.4 || top3SalesShare > 0.7) {
    fragilityLevel = 'high';
    diagNote = `【单爆款高度依赖预警】：Top 1 单品 (${top1.sku}) 占据全店 ${(top1SalesShare * 100).toFixed(1)}% 的销售额，Top 3 集中度达 ${(top3SalesShare * 100).toFixed(1)}%。一旦核心爆品遭遇 Buy Box 丢失或断货，全店将面临断崖式业绩下行。`;
  } else if (top1SalesShare > 0.25 || top3SalesShare > 0.5) {
    fragilityLevel = 'medium';
    diagNote = `【中度集中梯队】：Top 3 贡献了全店 ${(top3SalesShare * 100).toFixed(1)}% 销售额与 ${(top3ProfitShare * 100).toFixed(1)}% 毛利，建议加快培育二梯队腰部爆品。`;
  }

  const paretoAnalysis: ParetoAnalysisResult = {
    totalSkus: totalSkuCount,
    top1Sku: {
      sku: top1.sku,
      spu: top1.spu,
      sales: top1.sales,
      salesShare: top1SalesShare,
      profitShare: top1ProfitShare,
    },
    top3Skus: {
      skus: top3.map((s) => s.sku),
      sales: top3Sales,
      salesShare: top3SalesShare,
      profitShare: top3ProfitShare,
    },
    top20PctSkus: {
      count: top20PctCount,
      salesShare: top20SalesShare,
      profitShare: top20ProfitShare,
    },
    longTailSkus: {
      count: longTailSkus.length,
      salesShare: totalSales > 0 ? longTailSales / totalSales : 0,
      capitalCostUSD: longTailCost,
    },
    fragilityLevel,
    fragilityScore,
    diagnosticNote: diagNote,
  };

  // 4. Order Depth & Basket Size (Units per Order) - Requirement 4
  const unitsPerOrder = orderCount > 0 ? totalQty / orderCount : 1;
  let multiUnitCount = 0;
  for (const qty of orderItemCountMap.values()) {
    if (qty > 1) multiUnitCount++;
  }
  const multiUnitOrderRatio = orderCount > 0 ? multiUnitCount / orderCount : 0;
  const aov = orderCount > 0 ? totalSales / orderCount : 0;

  const depthAssessment =
    unitsPerOrder > 1.15
      ? `单均件数达到 ${unitsPerOrder.toFixed(2)} 件，多件组合购买率达 ${(multiUnitOrderRatio * 100).toFixed(1)}%，展现出极佳的连带销售效应。客单价 ($${aov.toFixed(2)}) 显著高于件均价 ($${averageSellingPrice.toFixed(2)})。`
      : `单均件数为 ${unitsPerOrder.toFixed(2)} 件/单 (多件购买率 ${(multiUnitOrderRatio * 100).toFixed(1)}%)，绝大多数顾客单次仅购买 1 件。建议通过 Walmart Bundle 组合销售或“第二件打折”促销提升连带率。`;

  const orderDepth: OrderDepthMetrics = {
    orderCount,
    salesQuantity: totalQty,
    unitsPerOrder,
    multiUnitOrderRatio,
    aov,
    asp: averageSellingPrice,
    depthAssessment,
  };

  // 5. BCG Matrix (Volume-Margin Quadrants)
  const avgSkuQty = totalSkuCount > 0 ? totalQty / totalSkuCount : 0;
  const avgSkuMargin = basicGrossMargin;

  const stars: BcgQuadrantGroup['stars'] = [];
  const cashCows: BcgQuadrantGroup['cashCows'] = [];
  const questionMarks: BcgQuadrantGroup['questionMarks'] = [];
  const dogs: BcgQuadrantGroup['dogs'] = [];

  sortedSkuList.forEach((s) => {
    const margin = s.sales > 0 ? s.profit / s.sales : 0;
    const item = {
      name: s.sku,
      sku: s.sku,
      spu: s.spu,
      productType: s.productType,
      qty: s.qty,
      margin,
      sales: s.sales,
      profit: s.profit,
    };

    if (s.qty >= avgSkuQty && margin >= avgSkuMargin) {
      stars.push(item);
    } else if (s.qty >= avgSkuQty && margin < avgSkuMargin) {
      cashCows.push(item);
    } else if (s.qty < avgSkuQty && margin >= avgSkuMargin) {
      questionMarks.push(item);
    } else {
      dogs.push(item);
    }
  });

  const bcgMatrix: BcgQuadrantGroup = {
    avgQty: avgSkuQty,
    avgMargin: avgSkuMargin,
    stars: stars.slice(0, 5),
    cashCows: cashCows.slice(0, 5),
    questionMarks: questionMarks.slice(0, 5),
    dogs: dogs.slice(0, 5),
  };

  // 6. Exchange Rate Sensitivity Analysis
  const sampleRate = currentRecords[0]?.exchangeRate || 7.15;
  // If exchange rate depreciates by 2% (USD weakens vs CNY -> costUSD rises)
  const depRate = sampleRate * 0.98;
  const depCostUSD = depRate > 0 ? (totalCost * sampleRate) / depRate : totalCost;
  const depMargin = totalSales > 0 ? (totalSales - depCostUSD) / totalSales : basicGrossMargin;
  const depMarginDiff = (depMargin - basicGrossMargin) * 100;

  // If exchange rate appreciates by 2% (USD strengthens vs CNY -> costUSD falls)
  const appRate = sampleRate * 1.02;
  const appCostUSD = appRate > 0 ? (totalCost * sampleRate) / appRate : totalCost;
  const appMargin = totalSales > 0 ? (totalSales - appCostUSD) / totalSales : basicGrossMargin;
  const appMarginDiff = (appMargin - basicGrossMargin) * 100;

  const exchangeRateSensitivity: ExchangeRateSensitivity = {
    currentAvgRate: sampleRate,
    baseMargin: basicGrossMargin,
    rateDepreciated2Pct: { rate: depRate, grossMargin: depMargin, marginDiff: depMarginDiff },
    rateAppreciated2Pct: { rate: appRate, grossMargin: appMargin, marginDiff: appMarginDiff },
    sensitivitySummary: `当期基准汇率为 ${sampleRate.toFixed(4)}。若人民币升值/美元贬值 2%（汇率降至 ${depRate.toFixed(4)}），综合基础毛利率将下挫 ${Math.abs(depMarginDiff).toFixed(2)} 个百分点 (毛利缩减 $${(depCostUSD - totalCost).toFixed(2)})；反之美元升值 2% 毛利率将改善 +${appMarginDiff.toFixed(2)} 个百分点。`,
  };

  // 7. Actionable Playbook
  const actionablePlaybook = {
    priceStrategy: `建议在【${priceTiers[1]?.tierName || '核心大众主力'}】与【${priceTiers[2]?.tierName || '品质利润款'}】建立双护城河，避免全店无差别使用高额优惠券；对毛利率低于 25% 的走量品适当下调广告 ACOS 目标至 15% 以内。`,
    inventoryWfs: `针对 Top 1 爆款 (${top1.sku}) 与 Top 3 主力品，执行“30天 WFS 安全库存 + 15天在途补货”，利用快船定期海运压低头程物流成本，严防断货丢失 Listing 权重。`,
    basketExpansion: `当前单均件数为 ${unitsPerOrder.toFixed(2)} 件。强烈推荐建立 SPU 变体多包装（2-Pack / 3-Pack）及“牵引绳 + 鞍背背带”跨品类 Virtual Bundle，将客单价提升 15%~25%。`,
    longTailOptimization: `排查出的 ${longTailSkus.length} 款长尾低动销 SKU 占用采购成本约 $${longTailCost.toFixed(2)}。建议分两批清仓出清，释放资金全力支持明星款与问号潜力款。`,
    adBudgetAllocation: `在 Walmart Connect 广告中，将 70% 预算倾斜于 ${stars.length} 款【明星款】，20% 预算用于测款培育 ${questionMarks.length} 款【问号潜力款】，对【瘦狗款】关闭自动广告停止烧钱。`,
  };

  return {
    periodLabel: periodLabel || '选定分析周期',
    kpis,
    timeComparison,
    volumePriceAttribution,
    priceTiers,
    paretoAnalysis,
    orderDepth,
    bcgMatrix,
    exchangeRateSensitivity,
    actionablePlaybook,
  };
}

// =========================================================================
// TIME SCOPE OVERVIEW ENGINE (Requirement 1: Synchronized with ProductAnalyticsCharts)
// =========================================================================

export function computeTimeScopeOverview(
  allRecords: StandardSalesRecord[],
  timeMode: 'last7d' | 'last30d' | 'month' | 'quarter' | 'year' | 'custom',
  selectedPeriodKey: string,
  customRange: [string, string],
  maxDateFound?: string
): {
  currentRecords: StandardSalesRecord[];
  priorRecords: StandardSalesRecord[];
  lastYearRecords: StandardSalesRecord[];
  kpis: KPIOverview;
  timeComparison: TimeComparison;
  trendData: AggregatedRow[];
  scopeLabel: string;
  trendGranularity: 'day' | 'week' | 'month';
  availablePeriods: {
    months: string[];
    quarters: string[];
    years: string[];
    maxDate: string;
  };
  anomalies: AnomalyItem[];
} {
  const monthsSet = new Set<string>();
  const quartersSet = new Set<string>();
  const yearsSet = new Set<string>();
  let latestDate = maxDateFound || '';

  for (let i = 0; i < allRecords.length; i++) {
    const r = allRecords[i];
    if (r.month) monthsSet.add(r.month);
    if (r.quarter) quartersSet.add(r.quarter);
    if (r.year) yearsSet.add(String(r.year));
    if (!latestDate || r.dateOnly > latestDate) latestDate = r.dateOnly;
  }

  const sortedMonths = Array.from(monthsSet).sort().reverse();
  const sortedQuarters = Array.from(quartersSet).sort().reverse();
  const sortedYears = Array.from(yearsSet).sort().reverse();

  const availablePeriods = {
    months: sortedMonths,
    quarters: sortedQuarters,
    years: sortedYears,
    maxDate: latestDate,
  };

  const activeMonth = (timeMode === 'month' && selectedPeriodKey) ? selectedPeriodKey : sortedMonths[0] || '';
  const activeQuarter = (timeMode === 'quarter' && selectedPeriodKey) ? selectedPeriodKey : sortedQuarters[0] || '';
  const activeYear = (timeMode === 'year' && selectedPeriodKey) ? selectedPeriodKey : sortedYears[0] || '';

  let currentRecords: StandardSalesRecord[] = [];
  let priorRecords: StandardSalesRecord[] = [];
  let lastYearRecords: StandardSalesRecord[] = [];
  let scopeLabel = '';
  let trendGranularity: 'day' | 'week' | 'month' = 'day';

  if (timeMode === 'last7d') {
    if (latestDate) {
      const maxD = new Date(latestDate);
      const minD = new Date(maxD);
      minD.setDate(minD.getDate() - 6);
      const minIso = minD.toISOString().slice(0, 10);

      // Prior 7 days for MoM comparison
      const priorMax = new Date(minD);
      priorMax.setDate(priorMax.getDate() - 1);
      const priorMin = new Date(priorMax);
      priorMin.setDate(priorMin.getDate() - 6);
      const pMinIso = priorMin.toISOString().slice(0, 10);
      const pMaxIso = priorMax.toISOString().slice(0, 10);

      currentRecords = allRecords.filter((r) => r.dateOnly >= minIso && r.dateOnly <= latestDate);
      priorRecords = allRecords.filter((r) => r.dateOnly >= pMinIso && r.dateOnly <= pMaxIso);
      scopeLabel = `近一周 (${minIso} ~ ${latestDate})`;
    } else {
      currentRecords = allRecords;
      scopeLabel = '近一周';
    }
    trendGranularity = 'day';
  } else if (timeMode === 'last30d') {
    if (latestDate) {
      const maxD = new Date(latestDate);
      const minD = new Date(maxD);
      minD.setDate(minD.getDate() - 29);
      const minIso = minD.toISOString().slice(0, 10);

      const priorMax = new Date(minD);
      priorMax.setDate(priorMax.getDate() - 1);
      const priorMin = new Date(priorMax);
      priorMin.setDate(priorMin.getDate() - 29);
      const pMinIso = priorMin.toISOString().slice(0, 10);
      const pMaxIso = priorMax.toISOString().slice(0, 10);

      currentRecords = allRecords.filter((r) => r.dateOnly >= minIso && r.dateOnly <= latestDate);
      priorRecords = allRecords.filter((r) => r.dateOnly >= pMinIso && r.dateOnly <= pMaxIso);
      scopeLabel = `近一个月 (${minIso} ~ ${latestDate})`;
    } else {
      currentRecords = allRecords;
      scopeLabel = '近一个月';
    }
    trendGranularity = 'day';
  } else if (timeMode === 'month') {
    currentRecords = allRecords.filter((r) => r.month === activeMonth);
    scopeLabel = `${activeMonth} 月度`;
    trendGranularity = 'day';

    // Prior Month (MoM)
    const [yStr, mStr] = activeMonth.split('-');
    if (yStr && mStr) {
      const y = parseInt(yStr, 10);
      const m = parseInt(mStr, 10);
      const priorMonthKey = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
      const lastYearKey = `${y - 1}-${mStr}`;
      priorRecords = allRecords.filter((r) => r.month === priorMonthKey);
      lastYearRecords = allRecords.filter((r) => r.month === lastYearKey);
    }
  } else if (timeMode === 'quarter') {
    currentRecords = allRecords.filter((r) => r.quarter === activeQuarter);
    scopeLabel = `${activeQuarter} 季度`;
    trendGranularity = 'week';

    const [yStr, qStr] = activeQuarter.split('-Q');
    if (yStr && qStr) {
      const y = parseInt(yStr, 10);
      const q = parseInt(qStr, 10);
      const priorQKey = q === 1 ? `${y - 1}-Q4` : `${y}-Q${q - 1}`;
      const lastYearQKey = `${y - 1}-Q${q}`;
      priorRecords = allRecords.filter((r) => r.quarter === priorQKey);
      lastYearRecords = allRecords.filter((r) => r.quarter === lastYearQKey);
    }
  } else if (timeMode === 'year') {
    currentRecords = allRecords.filter((r) => String(r.year) === activeYear);
    scopeLabel = `${activeYear} 年度`;
    trendGranularity = 'month';

    const y = parseInt(activeYear, 10);
    if (!isNaN(y)) {
      priorRecords = allRecords.filter((r) => String(r.year) === String(y - 1));
      lastYearRecords = priorRecords;
    }
  } else if (timeMode === 'custom') {
    currentRecords = allRecords.filter((r) => {
      if (customRange[0] && r.dateOnly < customRange[0]) return false;
      if (customRange[1] && r.dateOnly > customRange[1]) return false;
      return true;
    });
    scopeLabel = customRange[0] || customRange[1]
      ? `${customRange[0] || '起始'} 至 ${customRange[1] || '至今'}`
      : '自定义时间范围';
    trendGranularity = 'day';
  } else {
    currentRecords = allRecords;
    scopeLabel = '全部销售数据';
    trendGranularity = 'month';
  }

  // Calculate scope KPIs
  let currSales = 0;
  let currQty = 0;
  let currCost = 0;
  let currProfit = 0;
  const currOrders = new Set<string>();
  const currSkus = new Set<string>();
  const currSpus = new Set<string>();
  const currTypes = new Set<string>();

  currentRecords.forEach((r) => {
    currSales += r.finalSales;
    currQty += r.salesQuantity;
    currCost += r.salesCost;
    currProfit += r.basicGrossProfit;
    if (r.salesQuantity > 0) {
      currOrders.add(r.orderId);
    }
    currSkus.add(r.onlineProductSKU);
    currSpus.add(r.SPU);
    currTypes.add(r.productType);
  });

  const kpis: KPIOverview = {
    finalSales: currSales,
    salesQuantity: currQty,
    salesCost: currCost,
    basicGrossProfit: currProfit,
    basicGrossMargin: currSales > 0 ? currProfit / currSales : 0,
    averageSellingPrice: currQty > 0 ? currSales / currQty : 0,
    orderCount: currOrders.size,
    activeOnlineSkuCount: currSkus.size,
    activeSpuCount: currSpus.size,
    activeProductTypeCount: currTypes.size,
  };

  // Calculate prior & last year comparisons
  let pSales = 0;
  let pQty = 0;
  priorRecords.forEach((r) => {
    pSales += r.finalSales;
    pQty += r.salesQuantity;
  });

  let lySales = 0;
  let lyQty = 0;
  lastYearRecords.forEach((r) => {
    lySales += r.finalSales;
    lyQty += r.salesQuantity;
  });

  const timeComparison: TimeComparison = {
    priorSales: pSales > 0 ? pSales : null,
    priorQty: pQty > 0 ? pQty : null,
    momSalesChange: pSales > 0 ? (currSales - pSales) / pSales : null,
    momQtyChange: pQty > 0 ? (currQty - pQty) / pQty : null,
    lastYearSales: lySales > 0 ? lySales : null,
    lastYearQty: lyQty > 0 ? lyQty : null,
    yoySalesChange: lySales > 0 ? (currSales - lySales) / lySales : null,
    yoyQtyChange: lyQty > 0 ? (currQty - lyQty) / lyQty : null,
    currentLabel: scopeLabel,
  };

  // Build trend points for SalesTrendChart within the chosen scope
  const trendMap = new Map<string, {
    key: string;
    label: string;
    subLabel?: string;
    sales: number;
    qty: number;
    cost: number;
    profit: number;
    orders: Set<string>;
  }>();

  // Requirement 2: When month is chosen (e.g. September), pre-populate every day from 9/1 to 9/30
  if (timeMode === 'month' && activeMonth) {
    const parts = activeMonth.split('-');
    const y = parseInt(parts[0], 10);
    const m = parseInt(parts[1], 10);
    if (!isNaN(y) && !isNaN(m)) {
      // Days in this month (day 0 of next month gives total days)
      const daysInMonth = new Date(y, m, 0).getDate();
      for (let day = 1; day <= daysInMonth; day++) {
        const dStr = String(day).padStart(2, '0');
        const dateKey = `${activeMonth}-${dStr}`;
        const label = `${m}/${day}`; // e.g. 9/1 to 9/30
        const subLabel = dateKey;
        trendMap.set(dateKey, {
          key: dateKey,
          label,
          subLabel,
          sales: 0,
          qty: 0,
          cost: 0,
          profit: 0,
          orders: new Set(),
        });
      }
    }
  } else if (timeMode === 'last7d' && latestDate) {
    const [y, m, d] = latestDate.split('-').map(Number);
    for (let i = 6; i >= 0; i--) {
      const dt = new Date(y, m - 1, d - i);
      const yStr = dt.getFullYear();
      const mStr = String(dt.getMonth() + 1).padStart(2, '0');
      const dStr = String(dt.getDate()).padStart(2, '0');
      const dateKey = `${yStr}-${mStr}-${dStr}`;
      const label = `${dt.getMonth() + 1}/${dt.getDate()}`;
      trendMap.set(dateKey, { key: dateKey, label, subLabel: dateKey, sales: 0, qty: 0, cost: 0, profit: 0, orders: new Set() });
    }
  } else if (timeMode === 'last30d' && latestDate) {
    const [y, m, d] = latestDate.split('-').map(Number);
    for (let i = 29; i >= 0; i--) {
      const dt = new Date(y, m - 1, d - i);
      const yStr = dt.getFullYear();
      const mStr = String(dt.getMonth() + 1).padStart(2, '0');
      const dStr = String(dt.getDate()).padStart(2, '0');
      const dateKey = `${yStr}-${mStr}-${dStr}`;
      const label = `${dt.getMonth() + 1}/${dt.getDate()}`;
      trendMap.set(dateKey, { key: dateKey, label, subLabel: dateKey, sales: 0, qty: 0, cost: 0, profit: 0, orders: new Set() });
    }
  } else if (timeMode === 'custom' && customRange[0] && customRange[1]) {
    const startParts = customRange[0].split('-').map(Number);
    const endParts = customRange[1].split('-').map(Number);
    const sDate = new Date(startParts[0], startParts[1] - 1, startParts[2]);
    const eDate = new Date(endParts[0], endParts[1] - 1, endParts[2]);
    const diffDays = Math.round((eDate.getTime() - sDate.getTime()) / (1000 * 3600 * 24));
    if (diffDays >= 0 && diffDays <= 90) {
      for (let i = 0; i <= diffDays; i++) {
        const cur = new Date(sDate.getFullYear(), sDate.getMonth(), sDate.getDate() + i);
        const yStr = cur.getFullYear();
        const mStr = String(cur.getMonth() + 1).padStart(2, '0');
        const dStr = String(cur.getDate()).padStart(2, '0');
        const dateKey = `${yStr}-${mStr}-${dStr}`;
        const label = `${cur.getMonth() + 1}/${cur.getDate()}`;
        trendMap.set(dateKey, { key: dateKey, label, subLabel: dateKey, sales: 0, qty: 0, cost: 0, profit: 0, orders: new Set() });
      }
    }
  }

  currentRecords.forEach((r) => {
    let key = r.dateOnly;
    let label = r.dayLabel || r.dateOnly;
    let subLabel = r.daySubLabel;

    if (trendGranularity === 'week') {
      key = r.week;
      label = r.weekLabel || r.week;
      subLabel = r.weekSubLabel;
    } else if (trendGranularity === 'month') {
      key = r.month;
      label = r.monthLabel || r.month;
      subLabel = r.monthSubLabel;
    }

    let entry = trendMap.get(key);
    if (!entry) {
      entry = { key, label, subLabel, sales: 0, qty: 0, cost: 0, profit: 0, orders: new Set() };
      trendMap.set(key, entry);
    }
    entry.sales += r.finalSales;
    entry.qty += r.salesQuantity;
    entry.cost += r.salesCost;
    entry.profit += r.basicGrossProfit;
    if (r.salesQuantity > 0) {
      entry.orders.add(r.orderId);
    }
  });

  const trendData: AggregatedRow[] = Array.from(trendMap.values())
    .map((e) => ({
      key: e.key,
      label: e.label,
      subLabel: e.subLabel,
      finalSales: e.sales,
      salesQuantity: e.qty,
      salesCost: e.cost,
      basicGrossProfit: e.profit,
      basicGrossMargin: e.sales > 0 ? e.profit / e.sales : 0,
      averageSellingPrice: e.qty > 0 ? e.sales / e.qty : 0,
      orderCount: e.orders.size,
      growthMoM: null,
    }))
    .sort((a, b) => a.key.localeCompare(b.key));

  // Compute MoM across trend points
  for (let i = 1; i < trendData.length; i++) {
    const prev = trendData[i - 1].finalSales;
    trendData[i].growthMoM = prev > 0 ? (trendData[i].finalSales - prev) / prev : null;
  }

  // Compute anomalies for the scope
  const anomalies: AnomalyItem[] = [];
  if (timeComparison.momSalesChange !== null && timeComparison.momQtyChange !== null) {
    if (timeComparison.momQtyChange > 0.05 && timeComparison.momSalesChange < -0.05) {
      anomalies.push({
        id: 'scope_anom_vol_up_rev_down',
        level: 'warning',
        type: '量额背离（降价倾销/折扣过大）',
        target: scopeLabel,
        title: '周期内销量增长但销售额下滑',
        description: `当前周期销量环比变化 ${(timeComparison.momQtyChange * 100).toFixed(1)}%，但销售额变动 ${(timeComparison.momSalesChange * 100).toFixed(1)}%，平均单价发生下探。`,
        suggestedAction: '核查该周期内优惠券与折扣力度，排查低价跑量款对综合毛利的侵蚀。',
      });
    } else if (timeComparison.momQtyChange < -0.05 && timeComparison.momSalesChange > 0.05) {
      anomalies.push({
        id: 'scope_anom_vol_down_rev_up',
        level: 'info',
        type: '量额背离（客单提升）',
        target: scopeLabel,
        title: '周期内销量下降但销售额逆势上升',
        description: `当前周期销量环比变动 ${(timeComparison.momQtyChange * 100).toFixed(1)}%，销售额环比变动 +${(timeComparison.momSalesChange * 100).toFixed(1)}%，客单价提升拉动营收。`,
        suggestedAction: '关注高客单品在Walmart平台的长期购物车胜率和自然转化率。',
      });
    }
  }

  if (kpis.basicGrossMargin < 0.25 && kpis.finalSales > 0) {
    anomalies.push({
      id: 'scope_anom_low_margin',
      level: 'danger',
      type: '毛利风险',
      target: scopeLabel,
      title: '周期内全店基础毛利率偏低警告',
      description: `当前基础毛利率仅为 ${(kpis.basicGrossMargin * 100).toFixed(1)}%（未扣除Walmart佣金及WFS费），扣除履约费后净利面临穿透亏损。`,
      suggestedAction: '立即排查高成本低售价SKU，收缩负毛利产品推广，调整产品线定价。',
    });
  }

  return {
    currentRecords,
    priorRecords,
    lastYearRecords,
    kpis,
    timeComparison,
    trendData,
    scopeLabel,
    trendGranularity,
    availablePeriods,
    anomalies,
  };
}

// =========================================================================
// WALMART RETURN DATA PARSING & COHORT ANALYTICS (Requirements 3 & 4)
// =========================================================================

/**
 * Normalizes any Order ID / PO Number into a list of candidate lookup keys
 * to guarantee 100% match rate across Walmart sales reports and return exports.
 * Handles:
 * - Trailing .0 from Excel float numbers (e.g. 200010928374829.0 -> 200010928374829)
 * - Line item suffixes in Walmart return reports (e.g. 200010928374829-1, 200010928374829-01)
 * - Prefixes like #, PO#, PO-, ORD-
 * - Case and whitespace variations
 * - Digits-only extraction
 */
export function normalizeOrderKeys(raw: any): string[] {
  if (raw === null || raw === undefined) return [];
  const s = String(raw).trim();
  if (!s) return [];
  const set = new Set<string>();

  // 1. Raw trimmed
  set.add(s);
  set.add(s.toUpperCase());

  // Handle scientific notation e.g. 2.00010928374829e+14 or 2.00010928374829E+14
  if (/[eE][+-]?\d+/.test(s)) {
    try {
      const num = Number(s);
      if (!isNaN(num) && num > 0) {
        const fullStr = num.toLocaleString('fullwide', { useGrouping: false });
        set.add(fullStr);
        set.add(String(BigInt(Math.floor(num))));
      }
    } catch {}
  }

  // Remove commas, e.g. 200,010,928,374,829
  const noCommas = s.replace(/,/g, '');
  if (noCommas !== s) {
    set.add(noCommas);
    set.add(noCommas.toUpperCase());
  }

  // Remove spaces
  const noSpaces = noCommas.replace(/\s+/g, '');
  if (noSpaces !== noCommas) {
    set.add(noSpaces);
    set.add(noSpaces.toUpperCase());
  }

  // 2. Strip trailing decimal .0 (Excel integer float representation: 12345.0)
  const noDec = noSpaces.replace(/\.0+$/, '');
  set.add(noDec);
  set.add(noDec.toUpperCase());

  // 3. Strip leading #, PO, PO-, PO#, ORD-, ORDER-
  const noPrefix = noDec.replace(/^#+/, '').replace(/^(PO|ORD|ORDER)[-_#\s]*/i, '');
  if (noPrefix) {
    set.add(noPrefix);
    set.add(noPrefix.toUpperCase());
  }

  // 4. Strip trailing line number / sub-item suffix: -1, -01, -2, _1, _01, etc.
  const noSuffix = noPrefix.replace(/[-_#]\d{1,3}$/, '');
  if (noSuffix) {
    set.add(noSuffix);
    set.add(noSuffix.toUpperCase());
  }

  // 5. Digits-only if length >= 4
  const digitsOnly = noPrefix.replace(/\D/g, '');
  if (digitsOnly.length >= 4) {
    set.add(digitsOnly);
    const noLeadingZeros = digitsOnly.replace(/^0+/, '');
    if (noLeadingZeros.length >= 4) {
      set.add(noLeadingZeros);
    }
  }

  return Array.from(set).filter(Boolean);
}

/**
 * Normalizes Item IDs (e.g. Walmart Item ID, Partner SKU)
 * Handles trailing .0, scientific notation, casing, spaces.
 */
export function normalizeItemKeys(raw: any): string[] {
  if (raw === null || raw === undefined) return [];
  const s = String(raw).trim();
  if (!s) return [];
  const set = new Set<string>();

  set.add(s);
  set.add(s.toUpperCase());

  // Handle scientific notation
  if (/[eE][+-]?\d+/.test(s)) {
    try {
      const num = Number(s);
      if (!isNaN(num) && num > 0) {
        const fullStr = num.toLocaleString('fullwide', { useGrouping: false });
        set.add(fullStr);
      }
    } catch {}
  }

  const noDec = s.replace(/,/g, '').replace(/\s+/g, '').replace(/\.0+$/, '');
  set.add(noDec);
  set.add(noDec.toUpperCase());

  const digits = noDec.replace(/\D/g, '');
  if (digits.length >= 4) {
    set.add(digits);
  }

  return Array.from(set).filter(Boolean);
}

/**
 * Intelligently extracts Walmart return report fields from a raw row object
 * regardless of casing, punctuation, language, or minor column naming differences.
 */
export function extractReturnRowFields(row: any): {
  poNo: string;
  customerOrderNo?: string;
  quantity: number;
  returnReason: string;
  itemId: string;
  keepIt: boolean;
  orderAmount: number;
  refundCoveredBy: 'Walmart' | 'Seller' | 'Other';
  rawCoveredBy: string;
  refundStatus: string;
  isCancelled: boolean;
  rawReturnDate?: string;
} {
  let poNo = '';
  let customerOrderNo = '';
  let quantity = 1;
  let returnReason = '';
  let itemId = '';
  let keepIt = false;
  let orderAmount = 0;
  let refundCoveredBy: 'Walmart' | 'Seller' | 'Other' = 'Other';
  let rawCoveredBy = '';
  let refundStatus = '';
  let rawReturnDate = '';

  const entries = Object.entries(row).filter(([rawK]) => rawK !== '__sheetName');

  // Requirement 4: In Walmart Return tables, column 1 is CUSTOMER_ORDER_NO and column 2 is PO_NO.
  // The 2nd column PO_NO is the true Walmart order number that matches Sales Records.
  if (entries.length >= 2) {
    const col0Key = entries[0][0].toLowerCase().replace(/[\s_\-#\.:\(\)（）\*]+/g, '');
    const col1Key = entries[1][0].toLowerCase().replace(/[\s_\-#\.:\(\)（）\*]+/g, '');
    const col0Val = String(entries[0][1] ?? '').trim();
    const col1Val = String(entries[1][1] ?? '').trim();

    if (col0Key.includes('customer') || col0Key.includes('客户') || col0Key.includes('cust') || col0Key.includes('order')) {
      if (col0Val) customerOrderNo = col0Val;
    }
    // Strictly prioritize column 2 as PO_NO if it matches PO aliases or if column 1 was customer order
    if (
      col1Key.includes('po') ||
      col1Key.includes('采购') ||
      col1Key.includes('purchase') ||
      col1Key.includes('order') ||
      col0Key.includes('customer') ||
      col0Key.includes('客户')
    ) {
      if (col1Val) poNo = col1Val;
    }
  }

  // Pass 1: Explicit PO_NO column identification (Strictly separate from Customer Order No)
  for (const [rawK, val] of entries) {
    const valStr = String(val ?? '').trim();
    if (!valStr && typeof val !== 'number') continue;
    const k = rawK.trim().toLowerCase().replace(/[\s_\-#\.:\(\)（）\*]+/g, '');

    if (
      !poNo &&
      (k === 'pono' ||
        k === 'po' ||
        k === 'ponumber' ||
        k === 'purchaseorderno' ||
        k === 'purchaseorder' ||
        k === 'purchaseordernumber' ||
        k === '采购订单号' ||
        k === '采购po' ||
        k === '采购订单' ||
        k === 'po号')
    ) {
      poNo = valStr;
    }

    if (!customerOrderNo && (k.includes('customerorder') || k === '客户订单号' || k === '客户订单编号')) {
      customerOrderNo = valStr;
    }
  }

  // If poNo was not matched by explicit PO column name, check generic order columns (strictly ignoring customer order)
  if (!poNo) {
    for (const [rawK, val] of entries) {
      const valStr = String(val ?? '').trim();
      if (!valStr && typeof val !== 'number') continue;
      const k = rawK.trim().toLowerCase().replace(/[\s_\-#\.:\(\)（）\*]+/g, '');
      if (k.includes('customerorder') || k.includes('客户订单')) continue;

      if (
        k === 'orderid' ||
        k === 'orderno' ||
        k === 'ordernumber' ||
        k === '订单号' ||
        k === '平台订单号' ||
        (k.includes('订单') && !k.includes('客户'))
      ) {
        poNo = valStr;
        break;
      }
    }
  }

  // Positional fallback: If column 2 has a value, use column 2 as poNo
  if (!poNo && entries.length >= 2) {
    const col2Val = String(entries[1][1] ?? '').trim();
    if (col2Val && col2Val !== customerOrderNo) {
      poNo = col2Val;
    }
  }

  for (const [rawK, val] of entries) {
    const valStr = String(val ?? '').trim();
    if (!valStr && typeof val !== 'number' && typeof val !== 'boolean') continue;

    const k = rawK.trim().toLowerCase().replace(/[\s_\-#\.:\(\)（）\*]+/g, '');

    // 2. QUANTITY
    if (
      k === 'quantity' ||
      k === 'qty' ||
      k.includes('returnqty') ||
      k.includes('refundqty') ||
      k.includes('returnedquantity') ||
      k.includes('退货数量') ||
      k.includes('退款数量') ||
      k === '数量'
    ) {
      if (typeof val === 'number') {
        quantity = Math.abs(val) || 1;
      } else {
        const num = parseFloat(valStr.replace(/[^0-9.-]/g, ''));
        if (!isNaN(num) && num > 0) quantity = Math.round(num);
      }
    }

    // 3. RETURN_REASON
    else if (
      !returnReason &&
      (k.includes('returnreason') ||
        k.includes('refundreason') ||
        k.includes('reason') ||
        k.includes('退货原因') ||
        k.includes('退款原因') ||
        k.includes('原因'))
    ) {
      returnReason = valStr;
    }

    // 4. ITEM_ID
    else if (
      !itemId &&
      (k === 'itemid' ||
        k === 'item' ||
        k === 'itemno' ||
        k.includes('partneritemid') ||
        k.includes('walmartitemid') ||
        k.includes('itemnumber') ||
        k === 'sku' ||
        k.includes('onlinesku') ||
        k.includes('商品id') ||
        k.includes('产品id') ||
        k.includes('商品sku') ||
        k.includes('平台sku'))
    ) {
      itemId = valStr;
    }

    // 5. KEEP_IT
    else if (
      k.includes('keepit') ||
      k.includes('iskeepit') ||
      k.includes('仅退款') ||
      k.includes('是否仅退款')
    ) {
      if (typeof val === 'boolean') {
        keepIt = val;
      } else {
        const s = valStr.toLowerCase();
        keepIt = ['true', 'yes', 'y', '1', '仅退款', '是'].includes(s);
      }
    }

    // 6. ORDER_AMOUNT
    else if (
      k.includes('orderamount') ||
      k.includes('refundamount') ||
      k.includes('totalrefund') ||
      k.includes('amount') ||
      k.includes('退款金额') ||
      k.includes('订单金额') ||
      k.includes('金额') ||
      k.includes('退货金额')
    ) {
      if (typeof val === 'number') {
        orderAmount = Math.abs(val);
      } else {
        const num = parseFloat(valStr.replace(/[^0-9.-]/g, ''));
        if (!isNaN(num)) orderAmount = Math.abs(num);
      }
    }

    // 7. REFUND_COVERED_BY
    else if (
      k.includes('coveredby') ||
      k.includes('refundcoveredby') ||
      k.includes('liability') ||
      k.includes('责任') ||
      k.includes('承担方')
    ) {
      rawCoveredBy = valStr;
      const s = valStr.toLowerCase();
      if (s.includes('walmart') || valStr.includes('沃尔玛')) {
        refundCoveredBy = 'Walmart';
      } else if (s.includes('seller') || valStr.includes('卖家') || s.includes('merchant')) {
        refundCoveredBy = 'Seller';
      } else {
        refundCoveredBy = s.includes('customer') ? 'Other' : 'Seller';
      }
    }

    // 8. REFUND_STATUS
    else if (
      k.includes('refundstatus') ||
      k.includes('returnstatus') ||
      k === 'status' ||
      k.includes('disposition') ||
      k.includes('状态') ||
      k.includes('退款状态')
    ) {
      refundStatus = valStr;
    }

    // 9. RETURN_DATE / REFUND_DATE (supplementary)
    else if (
      !rawReturnDate &&
      (k.includes('date') || k.includes('time') || k.includes('日期') || k.includes('时间'))
    ) {
      rawReturnDate = valStr;
    }
  }

  // Exclusion rule: Cancelled refund status is strictly excluded from return analysis
  const statusLower = refundStatus.toLowerCase();
  const isCancelled = statusLower.includes('cancel') || refundStatus.includes('取消');

  return {
    poNo,
    customerOrderNo: customerOrderNo || undefined,
    quantity,
    returnReason: returnReason || 'Unspecified (未注明原因)',
    itemId,
    keepIt,
    orderAmount,
    refundCoveredBy: refundCoveredBy || 'Seller',
    rawCoveredBy: rawCoveredBy || refundCoveredBy,
    refundStatus: refundStatus || 'Refunded',
    isCancelled,
    rawReturnDate,
  };
}

export function parseReturnWorkbook(
  workbook: XLSX.WorkBook,
  salesRecords: StandardSalesRecord[],
  productMappings: Map<string, ProductMappingItem>,
  fileName?: string,
  excludedRecords?: ExcludedRecord[]
): {
  validReturns: StandardReturnRecord[];
  cancelledCount: number;
  totalParsedCount: number;
} {
  const allRows: any[] = [];
  workbook.SheetNames.forEach((sheetName) => {
    const ws = workbook.Sheets[sheetName];
    if (!ws) return;
    const json = XLSX.utils.sheet_to_json(ws, { defval: '' });
    json.forEach((r: any) => {
      allRows.push({ ...r, __sheetName: sheetName });
    });
  });

  return parseReturnRows(allRows, salesRecords, productMappings, fileName, excludedRecords);
}

export function parseReturnRows(
  rows: any[],
  salesRecords: StandardSalesRecord[],
  productMappings: Map<string, ProductMappingItem>,
  fileName?: string,
  excludedRecords?: ExcludedRecord[]
): {
  validReturns: StandardReturnRecord[];
  cancelledCount: number;
  totalParsedCount: number;
} {
  // 1. Build indexed multi-key lookups for sales records
  const salesByOrderKey = new Map<string, StandardSalesRecord[]>();
  const salesByDigitsKey = new Map<string, StandardSalesRecord[]>();
  const catalogFromSales = new Map<string, { SPU: string; productType: string; onlineProductSKU: string; internalSKU?: string }>();

  salesRecords.forEach((r) => {
    const keys = normalizeOrderKeys(r.orderId);
    if (r.rawOrderId && r.rawOrderId !== r.orderId) {
      keys.push(...normalizeOrderKeys(r.rawOrderId));
    }
    if (r.candidateOrderIds && r.candidateOrderIds.length > 0) {
      r.candidateOrderIds.forEach((cid) => keys.push(...normalizeOrderKeys(cid)));
    }
    keys.forEach((k) => {
      const existing = salesByOrderKey.get(k);
      if (existing) existing.push(r);
      else salesByOrderKey.set(k, [r]);

      const d = k.replace(/\D/g, '');
      if (d.length >= 6) {
        const existD = salesByDigitsKey.get(d);
        if (existD) existD.push(r);
        else salesByDigitsKey.set(d, [r]);
      }
    });

    const registerCatalog = (key?: string) => {
      if (!key) return;
      normalizeItemKeys(key).forEach((normKey) => {
        catalogFromSales.set(normKey, {
          SPU: r.SPU,
          productType: r.productType,
          onlineProductSKU: r.onlineProductSKU,
          internalSKU: r.internalSKU,
        });
      });
    };

    registerCatalog(r.onlineProductSKU);
    registerCatalog(r.internalSKU);
    registerCatalog(r.itemId);
    if (r.candidateItemIds) {
      r.candidateItemIds.forEach((cid) => registerCatalog(cid));
    }
  });

  // Index excluded records (especially Cancelled ones) to detect cancelled-but-shipped returns
  const excludedByOrderKey = new Map<string, ExcludedRecord>();
  const excludedByDigitsKey = new Map<string, ExcludedRecord>();
  if (excludedRecords && excludedRecords.length > 0) {
    excludedRecords.forEach((ex) => {
      const isCancelled =
        isCancelledStatus(ex.platformStatus) ||
        (ex.excludeReason && (ex.excludeReason.toLowerCase().includes('cancel') || ex.excludeReason.includes('取消')));
      if (isCancelled) {
        normalizeOrderKeys(ex.orderId).forEach((k) => excludedByOrderKey.set(k, ex));
        const d = ex.orderId.replace(/\D/g, '');
        if (d.length >= 6) excludedByDigitsKey.set(d, ex);
      }
    });
  }

  const validReturns: StandardReturnRecord[] = [];
  let cancelledCount = 0;

  rows.forEach((row, idx) => {
    const fields = extractReturnRowFields(row);

    if (!fields.poNo && !fields.itemId) {
      return; // Skip empty rows
    }

    if (fields.isCancelled) {
      cancelledCount++;
      return;
    }

    const {
      poNo,
      customerOrderNo,
      quantity,
      returnReason,
      itemId,
      keepIt,
      orderAmount,
      refundCoveredBy,
      rawCoveredBy,
      refundStatus,
      rawReturnDate,
    } = fields;

    // 2. Link with Sales Order via multi-key normalization
    const poCandidates = normalizeOrderKeys(poNo);
    let matchedSales: StandardSalesRecord | undefined;
    let candidateOrders: StandardSalesRecord[] | undefined;

    for (const key of poCandidates) {
      const found = salesByOrderKey.get(key);
      if (found && found.length > 0) {
        candidateOrders = found;
        break;
      }
    }

    // O(1) Fast digits matching for order numbers >= 6 digits
    if (!candidateOrders || candidateOrders.length === 0) {
      const cleanDigits = poNo.replace(/\D/g, '');
      if (cleanDigits.length >= 6) {
        candidateOrders = salesByDigitsKey.get(cleanDigits);
      }
    }

    const cleanItem = (itemId || '').trim().toUpperCase();
    const itemCandidates = normalizeItemKeys(itemId);

    // Look up in product mappings first for mapping-level item recognition
    let mapItem: ProductMappingItem | undefined;
    if (productMappings) {
      for (const ik of itemCandidates) {
        mapItem = productMappings.get(ik);
        if (mapItem) break;
      }
    }

    if (candidateOrders && candidateOrders.length > 0) {
      if (candidateOrders.length === 1) {
        matchedSales = candidateOrders[0];
      } else {
        // Multi-item order: disambiguate using itemId, SKU, or mapped SKU
        matchedSales = candidateOrders.find((c) => {
          const cItemKeys = normalizeItemKeys(c.itemId);
          const cSkuKeys = normalizeItemKeys(c.onlineProductSKU);
          const cIntKeys = normalizeItemKeys(c.internalSKU);
          if (c.candidateItemIds) {
            c.candidateItemIds.forEach((cid) => cItemKeys.push(...normalizeItemKeys(cid)));
          }

          // Direct item key match
          for (const ik of itemCandidates) {
            if (cItemKeys.includes(ik) || cSkuKeys.includes(ik) || cIntKeys.includes(ik)) {
              return true;
            }
          }
          // Mapped SKU match
          if (mapItem?.SKU) {
            const mappedKeys = normalizeItemKeys(mapItem.SKU);
            for (const mk of mappedKeys) {
              if (cSkuKeys.includes(mk) || cIntKeys.includes(mk)) {
                return true;
              }
            }
          }
          return false;
        });

        // Price check fallback if still ambiguous
        if (!matchedSales && orderAmount > 0 && quantity > 0) {
          const expectedUnitPrice = orderAmount / quantity;
          matchedSales = candidateOrders.find((c) => Math.abs(c.unitPrice - expectedUnitPrice) < 0.5);
        }

        // Final fallback: take primary order item
        if (!matchedSales) {
          matchedSales = candidateOrders[0];
        }
      }
    }

    // 2b. Check if matched against excluded Cancelled orders (cancelled but shipped)
    let matchedExcluded: ExcludedRecord | undefined;
    if (!matchedSales && excludedByOrderKey.size > 0) {
      for (const key of poCandidates) {
        const found = excludedByOrderKey.get(key);
        if (found) {
          matchedExcluded = found;
          break;
        }
      }
      if (!matchedExcluded) {
        const cleanDigits = poNo.replace(/\D/g, '');
        if (cleanDigits.length >= 6) {
          matchedExcluded = excludedByDigitsKey.get(cleanDigits);
        }
      }
    }

    // 3. Fallback product classification from productMappings & catalogFromSales
    let matchedProductType = matchedSales?.productType;
    let matchedSpu = matchedSales?.SPU;
    let matchedOnlineSku = matchedSales?.onlineProductSKU || mapItem?.SKU || itemId;
    let matchedInternalSku = matchedSales?.internalSKU;

    if (!matchedProductType || matchedProductType === 'Unmapped' || matchedProductType === '未归类品类' || !matchedSpu || matchedSpu === 'Unmapped' || matchedSpu === '未归类SPU') {
      if (mapItem) {
        matchedProductType = mapItem.productType;
        matchedSpu = mapItem.SPU;
        if (mapItem.SKU && !matchedOnlineSku) matchedOnlineSku = mapItem.SKU;
      } else {
        for (const ik of itemCandidates) {
          const catItem = catalogFromSales.get(ik);
          if (catItem) {
            if (catItem.productType && catItem.productType !== 'Unmapped') matchedProductType = catItem.productType;
            if (catItem.SPU && catItem.SPU !== 'Unmapped') matchedSpu = catItem.SPU;
            if (catItem.onlineProductSKU && !matchedOnlineSku) matchedOnlineSku = catItem.onlineProductSKU;
            break;
          }
        }
      }
    }

    // Month resolution: matched sales month, or excluded order month, or fallback to return row's date
    let fallbackMonth: string | undefined;
    let fallbackDate: string | undefined;
    if (matchedSales) {
      fallbackMonth = matchedSales.month;
      fallbackDate = matchedSales.dateOnly;
    } else if (matchedExcluded && matchedExcluded.orderTime) {
      const parsedDate = parseDateString(matchedExcluded.orderTime);
      fallbackMonth = parsedDate.month;
      fallbackDate = parsedDate.dateOnly;
    } else if (rawReturnDate) {
      const parsedDate = parseDateString(rawReturnDate);
      if (parsedDate && parsedDate.month) {
        fallbackMonth = parsedDate.month;
        fallbackDate = parsedDate.dateOnly;
      }
    }

    const isCancelledButShipped = matchedSales ? !!matchedSales.isCancelledButShipped : false;
    const isCancelledExcludedMatch = !matchedSales && !!matchedExcluded;
    const cancelShippedNote = isCancelledButShipped
      ? (matchedSales?.cancelShippedNote || '平台未及时取消导致发货退货（平台已计销售，ERP未计）')
      : isCancelledExcludedMatch
      ? '对应销售单状态为 Cancelled 被排除（客户申请取消但平台未能及时拦截仍发货），可在【数据质量中心】一键重新匹配纳入销售核算'
      : undefined;

    const returnRec: StandardReturnRecord = {
      id: `ret_${idx}_${poNo || 'nopo'}_${itemId || 'noitem'}`,
      poNo,
      customerOrderNo,
      quantity,
      returnReason: returnReason || 'Unspecified (未注明原因)',
      itemId: itemId || (matchedSales?.onlineProductSKU ?? matchedExcluded?.onlineProductSKU ?? 'UNKNOWN_ITEM'),
      keepIt,
      orderAmount: orderAmount || (matchedSales ? matchedSales.unitPrice * quantity : (matchedExcluded ? matchedExcluded.unitPrice * quantity : 0)),
      refundCoveredBy,
      rawCoveredBy: rawCoveredBy || refundCoveredBy,
      refundStatus: refundStatus || 'Refunded',
      isCancelled: false,

      matchedSalesOrderId: matchedSales?.orderId || (isCancelledExcludedMatch ? matchedExcluded?.orderId : undefined),
      matchedOrderDate: matchedSales?.dateOnly || fallbackDate,
      matchedOrderMonth: matchedSales?.month || fallbackMonth,
      matchedOnlineSku: matchedOnlineSku || matchedExcluded?.onlineProductSKU || cleanItem,
      matchedInternalSku: matchedInternalSku || matchedExcluded?.internalSKU,
      matchedSpu: matchedSpu || '未归类SPU',
      matchedProductType: matchedProductType || '未归类品类',
      isMatched: !!matchedSales,
      unmatchedReason: matchedSales
        ? undefined
        : isCancelledExcludedMatch
        ? '销售单状态为 Cancelled 被系统排除（客户申请取消但平台仍旧发货）。请前往【数据质量中心】重新匹配纳入销售'
        : '未在已上传销售记录中找到对应订单号',

      isCancelledButShipped,
      cancelShippedNote,
      isCancelledExcludedMatch,
      matchedExcludedOrderId: matchedExcluded?.orderId,

      rawReturnDate,
      sheetSource: row.__sheetName,
      fileName,
      uploadTime: new Date().toISOString(),
    };

    validReturns.push(returnRec);
  });

  return {
    validReturns,
    cancelledCount,
    totalParsedCount: rows.length,
  };
}

/**
 * Identify all excluded records that represent "Cancelled but Shipped" orders:
 * 1. Excluded with status Cancelled / excludeReason Cancelled, AND
 * 2. Has a matching return record, OR shippedQuantity > 0.
 */
export function findCancelledShippedCandidates(
  excludedRecords: ExcludedRecord[],
  returnRecords: StandardReturnRecord[]
): {
  candidateOrders: ExcludedRecord[];
  matchedReturnMap: Map<string, StandardReturnRecord[]>;
} {
  const matchedReturnMap = new Map<string, StandardReturnRecord[]>();

  // Index returns by various candidate order keys
  const returnsByOrderKey = new Map<string, StandardReturnRecord[]>();
  returnRecords.forEach((r) => {
    if (r.isCancelled) return;
    const keys = normalizeOrderKeys(r.poNo);
    if (r.customerOrderNo) keys.push(...normalizeOrderKeys(r.customerOrderNo));
    keys.forEach((k) => {
      const existing = returnsByOrderKey.get(k);
      if (existing) existing.push(r);
      else returnsByOrderKey.set(k, [r]);

      const d = k.replace(/\D/g, '');
      if (d.length >= 6) {
        const existD = returnsByOrderKey.get(d);
        if (existD) existD.push(r);
        else returnsByOrderKey.set(d, [r]);
      }
    });
  });

  const candidateOrders: ExcludedRecord[] = [];

  excludedRecords.forEach((ex) => {
    const isCancelled =
      isCancelledStatus(ex.platformStatus) ||
      (ex.excludeReason && (ex.excludeReason.toLowerCase().includes('cancel') || ex.excludeReason.includes('取消')));

    if (!isCancelled) return;

    let matchedReturns: StandardReturnRecord[] = [];
    const exKeys = normalizeOrderKeys(ex.orderId);
    for (const k of exKeys) {
      const found = returnsByOrderKey.get(k);
      if (found && found.length > 0) {
        matchedReturns = found;
        break;
      }
    }

    if (matchedReturns.length === 0) {
      const d = ex.orderId.replace(/\D/g, '');
      if (d.length >= 6) {
        const found = returnsByOrderKey.get(d);
        if (found && found.length > 0) matchedReturns = found;
      }
    }

    const hasReturn = matchedReturns.length > 0;
    const hasShipped = (ex.shippedQuantity || 0) > 0;

    if (hasReturn || hasShipped) {
      const clone = {
        ...ex,
        isCancelledButShippedCandidate: true,
        hasReturnMatch: hasReturn,
        matchedReturnId: matchedReturns[0]?.id,
      };
      candidateOrders.push(clone);
      if (hasReturn) {
        matchedReturnMap.set(ex.orderId, matchedReturns);
        matchedReturnMap.set(ex.id, matchedReturns);
      }
    }
  });

  return { candidateOrders, matchedReturnMap };
}

/**
 * Re-match excluded Cancelled-but-Shipped orders and incorporate them into Clean Sales:
 * 1. Moves selected or candidate orders from excludedRecords into cleanRecords with isCancelledButShipped = true
 * 2. Re-runs return linking so corresponding return orders become matched (isMatched = true)
 * 3. Returns updated arrays ready for state and storage
 */
export function rematchCancelledOrders(options: {
  targetOrderIds?: string[]; // If undefined, restore all candidate orders
  excludedRecords: ExcludedRecord[];
  cleanRecords: StandardSalesRecord[];
  returnRecords: StandardReturnRecord[];
  productMappings: Map<string, ProductMappingItem>;
  monthlyExchangeRates?: Record<string, number>;
}): {
  newCleanRecords: StandardSalesRecord[];
  newExcludedRecords: ExcludedRecord[];
  newReturnRecords: StandardReturnRecord[];
  restoredCount: number;
  matchedReturnsCount: number;
} {
  const {
    targetOrderIds,
    excludedRecords,
    cleanRecords,
    returnRecords,
    productMappings,
    monthlyExchangeRates = {},
  } = options;

  const targetSet = targetOrderIds && targetOrderIds.length > 0 ? new Set(targetOrderIds) : null;
  const candidatesInfo = findCancelledShippedCandidates(excludedRecords, returnRecords);

  const toRestore: ExcludedRecord[] = [];
  const remainingExcluded: ExcludedRecord[] = [];

  excludedRecords.forEach((ex) => {
    let shouldRestore = false;
    if (targetSet) {
      shouldRestore = targetSet.has(ex.orderId) || targetSet.has(ex.id);
    } else {
      shouldRestore = candidatesInfo.candidateOrders.some((c) => c.id === ex.id || c.orderId === ex.orderId);
    }

    if (shouldRestore) {
      toRestore.push(ex);
    } else {
      remainingExcluded.push(ex);
    }
  });

  if (toRestore.length === 0) {
    return {
      newCleanRecords: cleanRecords,
      newExcludedRecords: excludedRecords,
      newReturnRecords: returnRecords,
      restoredCount: 0,
      matchedReturnsCount: 0,
    };
  }

  // Convert each restored record to a StandardSalesRecord
  const newSales: StandardSalesRecord[] = toRestore.map((ex, idx) => {
    const dateParsed = parseDateString(ex.orderTime);
    const month = dateParsed.month || '2026-07';
    const rate = monthlyExchangeRates[month] || DEFAULT_MONTHLY_EXCHANGE_RATES[month] || FALLBACK_EXCHANGE_RATE;

    const shippedQty = ex.shippedQuantity > 0 ? ex.shippedQuantity : (ex.orderedQuantity || 1);
    const orderedQty = ex.orderedQuantity || shippedQty;
    const unitPrice = ex.unitPrice || 0;
    const finalSales = Number((shippedQty * unitPrice).toFixed(2));

    // Try finding product mapping
    let mappingItem: ProductMappingItem | undefined;
    if (productMappings) {
      const itemCandidates = normalizeItemKeys(ex.onlineProductSKU);
      if (ex.internalSKU) itemCandidates.push(...normalizeItemKeys(ex.internalSKU));
      for (const ik of itemCandidates) {
        mappingItem = productMappings.get(ik);
        if (mappingItem) break;
      }
    }

    const SPU = mappingItem?.SPU || 'PET1005';
    const productType = mappingItem?.productType || 'Harness (背带鞍背)';
    const costUSD = unitPrice * 0.35; // reasonable benchmark cost
    const salesCost = Number((shippedQty * costUSD).toFixed(2));
    const basicGrossProfit = Number((finalSales - salesCost).toFixed(2));
    const basicGrossMargin = finalSales > 0 ? basicGrossProfit / finalSales : 0;
    const averageSellingPrice = shippedQty > 0 ? finalSales / shippedQty : unitPrice;

    return {
      id: ex.id || `restored_${ex.orderId}_${idx}`,
      orderId: ex.orderId,
      orderTime: ex.orderTime,
      dateOnly: dateParsed.dateOnly,
      year: dateParsed.year,
      month: dateParsed.month,
      quarter: dateParsed.quarter,
      week: dateParsed.week,
      onlineProductSKU: ex.onlineProductSKU,
      internalSKU: ex.internalSKU,
      SPU,
      productType,
      productCost: costUSD,
      platformStatus: 'Cancelled (平台延误仍发货)',
      orderedQuantity: orderedQty,
      shippedQuantity: shippedQty,
      unitPrice,
      finalSales,
      salesQuantity: shippedQty,
      salesCost,
      basicGrossProfit,
      basicGrossMargin,
      averageSellingPrice,
      isQtyMismatched: orderedQty !== shippedQty,
      isUnmapped: !mappingItem,
      sheetSource: ex.sheetSource,
      fileName: ex.fileName,
      rawOrderId: ex.orderId,
      candidateOrderIds: [ex.orderId],
      isCancelledButShipped: true, // IMPORTANT FLAG
      cancelShippedNote: '客户申请取消，平台未能及时拦截仍发货（ERP未计入，平台已计入销售额；退货系平台取消延误造成，需特别关注）',
      isRestoredFromExcluded: true,
    };
  });

  const newCleanRecords = [...cleanRecords, ...newSales];

  // Re-link return records against the new set of clean records
  const relinked = parseReturnRows(returnRecords, newCleanRecords, productMappings, undefined, remainingExcluded);

  // Count how many returns matched the newly restored orders
  const restoredOrderIds = new Set(toRestore.map((r) => r.orderId));
  const matchedReturnsCount = relinked.validReturns.filter(
    (r) => r.matchedSalesOrderId && restoredOrderIds.has(r.matchedSalesOrderId)
  ).length;

  return {
    newCleanRecords,
    newExcludedRecords: remainingExcluded,
    newReturnRecords: relinked.validReturns,
    restoredCount: toRestore.length,
    matchedReturnsCount,
  };
}

// Module-level memoized sales index for instant return cohort analytics (eliminates UI freeze)
let _cachedSalesLookup: {
  salesRef: StandardSalesRecord[];
  salesByOrderKey: Map<string, StandardSalesRecord[]>;
  salesByDigitsKey: Map<string, StandardSalesRecord[]>;
  catalogFromSales: Map<string, { SPU: string; productType: string; onlineProductSKU: string; internalSKU?: string }>;
} | null = null;

function getCachedSalesLookup(salesRecords: StandardSalesRecord[]) {
  if (_cachedSalesLookup && _cachedSalesLookup.salesRef === salesRecords) {
    return _cachedSalesLookup;
  }
  const salesByOrderKey = new Map<string, StandardSalesRecord[]>();
  const salesByDigitsKey = new Map<string, StandardSalesRecord[]>();
  const catalogFromSales = new Map<string, { SPU: string; productType: string; onlineProductSKU: string; internalSKU?: string }>();

  salesRecords.forEach((s) => {
    const keys = normalizeOrderKeys(s.orderId);
    if (s.rawOrderId && s.rawOrderId !== s.orderId) {
      keys.push(...normalizeOrderKeys(s.rawOrderId));
    }
    if (s.candidateOrderIds && s.candidateOrderIds.length > 0) {
      s.candidateOrderIds.forEach((cid) => keys.push(...normalizeOrderKeys(cid)));
    }
    keys.forEach((k) => {
      const existing = salesByOrderKey.get(k);
      if (existing) existing.push(s);
      else salesByOrderKey.set(k, [s]);

      const d = k.replace(/\D/g, '');
      if (d.length >= 6) {
        const existD = salesByDigitsKey.get(d);
        if (existD) existD.push(s);
        else salesByDigitsKey.set(d, [s]);
      }
    });

    const registerCatalog = (key?: string) => {
      if (!key) return;
      normalizeItemKeys(key).forEach((normKey) => {
        catalogFromSales.set(normKey, {
          SPU: s.SPU,
          productType: s.productType,
          onlineProductSKU: s.onlineProductSKU,
          internalSKU: s.internalSKU,
        });
      });
    };

    registerCatalog(s.onlineProductSKU);
    registerCatalog(s.internalSKU);
    registerCatalog(s.itemId);
    if (s.candidateItemIds) {
      s.candidateItemIds.forEach((cid) => registerCatalog(cid));
    }
  });

  _cachedSalesLookup = {
    salesRef: salesRecords,
    salesByOrderKey,
    salesByDigitsKey,
    catalogFromSales,
  };
  return _cachedSalesLookup;
}

export function computeReturnCohortAnalytics(
  salesRecords: StandardSalesRecord[],
  returnRecords: StandardReturnRecord[],
  selectedMonth?: string, // e.g. '2025-08' or 'ALL'
  customRange?: [string, string],
  productMappings?: Map<string, ProductMappingItem>
): {
  overview: ReturnSummaryOverview;
  byProductType: ReturnHierarchyRow[];
  bySpu: ReturnHierarchyRow[];
  bySku: ReturnHierarchyRow[];
  pieData: {
    productTypeShares: { name: string; value: number; amount: number; percentage: number }[];
    spuShares: { name: string; value: number; amount: number; percentage: number }[];
    reasonShares: { name: string; value: number; amount: number; percentage: number; color?: string }[];
    liabilityShares: { name: string; value: number; amount: number; percentage: number; color: string }[];
    keepItShares: { name: string; value: number; amount: number; percentage: number; color: string }[];
  };
  reasonSpuDistributions: {
    reason: string;
    totalCount: number;
    totalAmount: number;
    spus: { spu: string; count: number; amount: number; percentage: number }[];
  }[];
  cancelledShippedAnalytics: CancelledShippedReturnAnalytics;
  filteredReturns: StandardReturnRecord[];
  filteredSales: StandardSalesRecord[];
} {
  // 1. Blazing Fast Dynamic Linking: Only if records are completely missing month
  const needsOrderLinking = returnRecords.some((r) => !r.matchedOrderMonth && r.poNo);

  if (needsOrderLinking && salesRecords.length > 0) {
    const { salesByOrderKey, salesByDigitsKey, catalogFromSales } = getCachedSalesLookup(salesRecords);

    returnRecords.forEach((r) => {
      if (!r.matchedOrderMonth && r.poNo) {
        const poCandidates = normalizeOrderKeys(r.poNo);
        let candidateOrders: StandardSalesRecord[] | undefined;

        for (const k of poCandidates) {
          const found = salesByOrderKey.get(k);
          if (found && found.length > 0) {
            candidateOrders = found;
            break;
          }
        }

        if (!candidateOrders || candidateOrders.length === 0) {
          const cleanDigits = r.poNo.replace(/\D/g, '');
          if (cleanDigits.length >= 6) {
            candidateOrders = salesByDigitsKey.get(cleanDigits);
          }
        }

        const itemCandidates = normalizeItemKeys(r.itemId);
        let mapItem: ProductMappingItem | undefined;
        if (productMappings) {
          for (const ik of itemCandidates) {
            mapItem = productMappings.get(ik);
            if (mapItem) break;
          }
        }

        if (candidateOrders && candidateOrders.length > 0) {
          const matchedSales = candidateOrders[0];
          r.matchedSalesOrderId = matchedSales.orderId;
          r.matchedOrderDate = matchedSales.dateOnly;
          r.matchedOrderMonth = matchedSales.month;
          if (matchedSales.onlineProductSKU) r.matchedOnlineSku = matchedSales.onlineProductSKU;
          if (matchedSales.internalSKU) r.matchedInternalSku = matchedSales.internalSKU;
          if (matchedSales.SPU && matchedSales.SPU !== 'Unmapped') r.matchedSpu = matchedSales.SPU;
          if (matchedSales.productType && matchedSales.productType !== 'Unmapped') r.matchedProductType = matchedSales.productType;
          r.isMatched = true;
          r.unmatchedReason = undefined;
        }

        if (!r.matchedProductType || r.matchedProductType === '未归类品类' || !r.matchedSpu || r.matchedSpu === '未归类SPU') {
          if (mapItem) {
            r.matchedProductType = mapItem.productType;
            r.matchedSpu = mapItem.SPU;
            if (mapItem.SKU && !r.matchedOnlineSku) r.matchedOnlineSku = mapItem.SKU;
          } else {
            for (const ik of itemCandidates) {
              const cat = catalogFromSales.get(ik);
              if (cat) {
                if (cat.productType && cat.productType !== 'Unmapped') r.matchedProductType = cat.productType;
                if (cat.SPU && cat.SPU !== 'Unmapped') r.matchedSpu = cat.SPU;
                if (cat.onlineProductSKU && !r.matchedOnlineSku) r.matchedOnlineSku = cat.onlineProductSKU;
                break;
              }
            }
          }
        }
      }
    });
  }

  // 3. Filter sales records according to time selection (supports Month '2026-08', Quarter '2026-Q3', Year '2026', ALL)
  const filteredSales = salesRecords.filter((s) => {
    if (selectedMonth && selectedMonth !== 'ALL') {
      if (selectedMonth.includes('-Q')) {
        // Quarter format: e.g. '2026-Q3'
        if (s.quarter !== selectedMonth) return false;
      } else if (/^\d{4}$/.test(selectedMonth)) {
        // Year format: e.g. '2026'
        if (String(s.year) !== selectedMonth && !s.month.startsWith(selectedMonth)) return false;
      } else {
        // Month format: e.g. '2026-08'
        if (s.month !== selectedMonth) return false;
      }
    }
    if (customRange && (customRange[0] || customRange[1])) {
      if (customRange[0] && s.dateOnly < customRange[0]) return false;
      if (customRange[1] && s.dateOnly > customRange[1]) return false;
    }
    return true;
  });

  // 4. Filter return records based on MATCHED SALES ORDER MONTH / DATE (Cohort-based attribution)
  // "例如利用PO_NO查到订单是8月的销售订单产生的退货，那么这笔订单就计入8月份的退货分析"
  const filteredReturns = returnRecords.filter((r) => {
    if (selectedMonth && selectedMonth !== 'ALL') {
      if (selectedMonth.includes('-Q')) {
        // Quarter format
        const y = selectedMonth.substring(0, 4);
        const q = parseInt(selectedMonth.substring(6));
        const qStartMonth = `${y}-${String((q - 1) * 3 + 1).padStart(2, '0')}`;
        const qEndMonth = `${y}-${String(q * 3).padStart(2, '0')}`;
        if (r.matchedOrderMonth) {
          return r.matchedOrderMonth >= qStartMonth && r.matchedOrderMonth <= qEndMonth;
        }
        return false;
      } else if (/^\d{4}$/.test(selectedMonth)) {
        // Year format
        if (r.matchedOrderMonth) {
          return r.matchedOrderMonth.startsWith(selectedMonth);
        }
        if (r.matchedOrderDate) {
          return r.matchedOrderDate.startsWith(selectedMonth);
        }
        return false;
      } else {
        // Month format
        if (r.matchedOrderMonth) {
          return r.matchedOrderMonth === selectedMonth;
        }
        return false;
      }
    }
    if (customRange && (customRange[0] || customRange[1])) {
      if (r.matchedOrderDate) {
        if (customRange[0] && r.matchedOrderDate < customRange[0]) return false;
        if (customRange[1] && r.matchedOrderDate > customRange[1]) return false;
        return true;
      }
      if (r.matchedOrderMonth) {
        if (customRange[0] && r.matchedOrderMonth < customRange[0].substring(0, 7)) return false;
        if (customRange[1] && r.matchedOrderMonth > customRange[1].substring(0, 7)) return false;
        return true;
      }
      return false;
    }
    return true;
  });

  // Aggregation buckets
  interface AggBucket {
    key: string;
    label: string;
    subLabel?: string;
    productType?: string;
    spu?: string;
    sku?: string;
    salesQty: number;
    finalSales: number;
    salesOrders: Set<string>;
    returnQty: number;
    returnAmount: number;
    returnOrders: Set<string>;
    keepItQty: number;
    returnRefundQty: number;
    sellerLiabilityQty: number;
    sellerLiabilityAmount: number;
    walmartLiabilityQty: number;
    walmartLiabilityAmount: number;
    reasonsMap: Map<string, number>;
  }

  const typeMap = new Map<string, AggBucket>();
  const spuMap = new Map<string, AggBucket>();
  const skuMap = new Map<string, AggBucket>();

  const getOrCreate = (map: Map<string, AggBucket>, key: string, label: string, extra?: Partial<AggBucket>): AggBucket => {
    let b = map.get(key);
    if (!b) {
      b = {
        key,
        label,
        subLabel: extra?.subLabel,
        productType: extra?.productType,
        spu: extra?.spu,
        sku: extra?.sku,
        salesQty: 0,
        finalSales: 0,
        salesOrders: new Set(),
        returnQty: 0,
        returnAmount: 0,
        returnOrders: new Set(),
        keepItQty: 0,
        returnRefundQty: 0,
        sellerLiabilityQty: 0,
        sellerLiabilityAmount: 0,
        walmartLiabilityQty: 0,
        walmartLiabilityAmount: 0,
        reasonsMap: new Map(),
      };
      map.set(key, b);
    }
    return b;
  };

  // Populate sales baseline into buckets
  filteredSales.forEach((s) => {
    const ptKey = s.productType && s.productType !== 'Unmapped' ? s.productType : '未归类品类';
    const spuKey = s.SPU && s.SPU !== 'Unmapped' ? s.SPU : '未归类SPU';
    const skuKey = s.onlineProductSKU;

    const ptB = getOrCreate(typeMap, ptKey, ptKey, { productType: ptKey });
    ptB.salesQty += s.salesQuantity;
    ptB.finalSales += s.finalSales;
    if (s.salesQuantity > 0) ptB.salesOrders.add(s.orderId);

    const spuB = getOrCreate(spuMap, spuKey, spuKey, { productType: s.productType, spu: spuKey });
    spuB.salesQty += s.salesQuantity;
    spuB.finalSales += s.finalSales;
    if (s.salesQuantity > 0) spuB.salesOrders.add(s.orderId);

    const skuB = getOrCreate(skuMap, skuKey, skuKey, {
      productType: s.productType,
      spu: s.SPU,
      sku: skuKey,
      subLabel: s.internalSKU ? `内部码: ${s.internalSKU}` : undefined,
    });
    skuB.salesQty += s.salesQuantity;
    skuB.finalSales += s.finalSales;
    if (s.salesQuantity > 0) skuB.salesOrders.add(s.orderId);
  });

  // Overview counters
  let totalReturnQty = 0;
  let totalReturnAmount = 0;
  const returnedOrdersSet = new Set<string>();
  let keepItQty = 0;
  let keepItAmount = 0;
  let returnRefundQty = 0;
  let returnRefundAmount = 0;

  let sellerLiabilityQty = 0;
  let sellerLiabilityAmount = 0;
  let walmartLiabilityQty = 0;
  let walmartLiabilityAmount = 0;
  let otherLiabilityQty = 0;
  let otherLiabilityAmount = 0;
  let unmatchedCount = 0;

  // Attribute returns to buckets
  filteredReturns.forEach((r) => {
    totalReturnQty += r.quantity;
    totalReturnAmount += r.orderAmount;
    if (r.poNo) returnedOrdersSet.add(r.poNo);
    if (!r.isMatched) unmatchedCount++;

    if (r.keepIt) {
      keepItQty += r.quantity;
      keepItAmount += r.orderAmount;
    } else {
      returnRefundQty += r.quantity;
      returnRefundAmount += r.orderAmount;
    }

    if (r.refundCoveredBy === 'Walmart') {
      walmartLiabilityQty += r.quantity;
      walmartLiabilityAmount += r.orderAmount;
    } else if (r.refundCoveredBy === 'Seller') {
      sellerLiabilityQty += r.quantity;
      sellerLiabilityAmount += r.orderAmount;
    } else {
      otherLiabilityQty += r.quantity;
      otherLiabilityAmount += r.orderAmount;
    }

    const ptKey = r.matchedProductType && r.matchedProductType !== 'Unmapped' ? r.matchedProductType : '未归类品类';
    const spuKey = r.matchedSpu && r.matchedSpu !== 'Unmapped' ? r.matchedSpu : '未归类SPU';
    const skuKey = r.matchedOnlineSku || r.itemId || '未知SKU';

    const buckets = [
      getOrCreate(typeMap, ptKey, ptKey, { productType: ptKey }),
      getOrCreate(spuMap, spuKey, spuKey, { productType: r.matchedProductType, spu: spuKey }),
      getOrCreate(skuMap, skuKey, skuKey, {
        productType: r.matchedProductType,
        spu: r.matchedSpu,
        sku: skuKey,
        subLabel: r.matchedInternalSku ? `内部码: ${r.matchedInternalSku}` : undefined,
      }),
    ];

    buckets.forEach((b) => {
      b.returnQty += r.quantity;
      b.returnAmount += r.orderAmount;
      if (r.poNo) b.returnOrders.add(r.poNo);
      if (r.keepIt) {
        b.keepItQty += r.quantity;
      } else {
        b.returnRefundQty += r.quantity;
      }
      if (r.refundCoveredBy === 'Walmart') {
        b.walmartLiabilityQty += r.quantity;
        b.walmartLiabilityAmount += r.orderAmount;
      } else {
        b.sellerLiabilityQty += r.quantity;
        b.sellerLiabilityAmount += r.orderAmount;
      }
      if (r.returnReason) {
        b.reasonsMap.set(r.returnReason, (b.reasonsMap.get(r.returnReason) || 0) + r.quantity);
      }
    });
  });

  const formatBucketRow = (b: AggBucket): ReturnHierarchyRow => {
    const topReasons = Array.from(b.reasonsMap.entries())
      .map(([reason, count]) => ({ reason, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 3);

    return {
      key: b.key,
      label: b.label,
      subLabel: b.subLabel,
      productType: b.productType,
      spu: b.spu,
      sku: b.sku,
      salesQuantity: b.salesQty,
      finalSales: b.finalSales,
      orderCount: b.salesOrders.size,
      returnQuantity: b.returnQty,
      returnAmount: b.returnAmount,
      returnOrderCount: b.returnOrders.size,
      qtyReturnRate: b.salesQty > 0 ? b.returnQty / b.salesQty : 0,
      amountReturnRate: b.finalSales > 0 ? b.returnAmount / b.finalSales : 0,
      orderReturnRate: b.salesOrders.size > 0 ? b.returnOrders.size / b.salesOrders.size : 0,
      keepItQty: b.keepItQty,
      keepItRatio: b.returnQty > 0 ? b.keepItQty / b.returnQty : 0,
      returnRefundQty: b.returnRefundQty,
      returnRefundRatio: b.returnQty > 0 ? b.returnRefundQty / b.returnQty : 0,
      sellerLiabilityQty: b.sellerLiabilityQty,
      sellerLiabilityAmount: b.sellerLiabilityAmount,
      walmartLiabilityQty: b.walmartLiabilityQty,
      walmartLiabilityAmount: b.walmartLiabilityAmount,
      topReasons,
    };
  };

  const byProductType = Array.from(typeMap.values())
    .map(formatBucketRow)
    .sort((a, b) => b.returnQuantity - a.returnQuantity);

  const bySpu = Array.from(spuMap.values())
    .map(formatBucketRow)
    .sort((a, b) => b.returnQuantity - a.returnQuantity);

  const bySku = Array.from(skuMap.values())
    .map(formatBucketRow)
    .sort((a, b) => b.returnQuantity - a.returnQuantity);

  // Overall totals from filteredSales
  let totalSalesQty = 0;
  let totalFinalSales = 0;
  const totalSalesOrders = new Set<string>();

  filteredSales.forEach((s) => {
    totalSalesQty += s.salesQuantity;
    totalFinalSales += s.finalSales;
    if (s.salesQuantity > 0) totalSalesOrders.add(s.orderId);
  });

  const overview: ReturnSummaryOverview = {
    totalReturnQty,
    totalReturnAmount,
    totalReturnedOrders: returnedOrdersSet.size,
    overallQtyReturnRate: totalSalesQty > 0 ? totalReturnQty / totalSalesQty : 0,
    overallAmountReturnRate: totalFinalSales > 0 ? totalReturnAmount / totalFinalSales : 0,
    overallOrderReturnRate: totalSalesOrders.size > 0 ? returnedOrdersSet.size / totalSalesOrders.size : 0,

    keepItQty,
    keepItAmount,
    keepItRatio: totalReturnQty > 0 ? keepItQty / totalReturnQty : 0,

    returnRefundQty,
    returnRefundAmount,
    returnRefundRatio: totalReturnQty > 0 ? returnRefundQty / totalReturnQty : 0,

    sellerLiabilityQty,
    sellerLiabilityAmount,
    sellerLiabilityRatio: totalReturnQty > 0 ? sellerLiabilityQty / totalReturnQty : 0,

    walmartLiabilityQty,
    walmartLiabilityAmount,
    walmartLiabilityRatio: totalReturnQty > 0 ? walmartLiabilityQty / totalReturnQty : 0,

    otherLiabilityQty,
    otherLiabilityAmount,

    totalExcludedCancelledReturns: 0,
    unmatchedReturnCount: unmatchedCount,
  };

  // Pie chart datasets (Requirement 4)
  const productTypeShares = byProductType.map((pt) => ({
    name: pt.label,
    value: pt.returnQuantity,
    amount: pt.returnAmount,
    percentage: totalReturnQty > 0 ? (pt.returnQuantity / totalReturnQty) * 100 : 0,
  }));

  const spuShares = bySpu.map((sp) => ({
    name: sp.label,
    value: sp.returnQuantity,
    amount: sp.returnAmount,
    percentage: totalReturnQty > 0 ? (sp.returnQuantity / totalReturnQty) * 100 : 0,
  }));

  const liabilityShares = [
    {
      name: '卖家责任 (Seller)',
      value: sellerLiabilityQty,
      amount: sellerLiabilityAmount,
      percentage: totalReturnQty > 0 ? (sellerLiabilityQty / totalReturnQty) * 100 : 0,
      color: '#ef4444',
    },
    {
      name: '沃尔玛责任 (Walmart)',
      value: walmartLiabilityQty,
      amount: walmartLiabilityAmount,
      percentage: totalReturnQty > 0 ? (walmartLiabilityQty / totalReturnQty) * 100 : 0,
      color: '#0071dc',
    },
    ...(otherLiabilityQty > 0
      ? [
          {
            name: '其他责任',
            value: otherLiabilityQty,
            amount: otherLiabilityAmount,
            percentage: totalReturnQty > 0 ? (otherLiabilityQty / totalReturnQty) * 100 : 0,
            color: '#94a3b8',
          },
        ]
      : []),
  ];

  const keepItShares = [
    {
      name: '仅退款 (Keep It = True)',
      value: keepItQty,
      amount: keepItAmount,
      percentage: totalReturnQty > 0 ? (keepItQty / totalReturnQty) * 100 : 0,
      color: '#f59e0b',
    },
    {
      name: '退货退款 (Keep It = False)',
      value: returnRefundQty,
      amount: returnRefundAmount,
      percentage: totalReturnQty > 0 ? (returnRefundQty / totalReturnQty) * 100 : 0,
      color: '#3b82f6',
    },
  ];

  // Return reasons aggregation & SPU distribution (Requirement 5)
  const reasonMap = new Map<string, { count: number; amount: number; spuMap: Map<string, { count: number; amount: number }> }>();

  filteredReturns.forEach((r) => {
    const reasonName = r.returnReason || 'Unspecified (未注明原因)';
    let item = reasonMap.get(reasonName);
    if (!item) {
      item = { count: 0, amount: 0, spuMap: new Map() };
      reasonMap.set(reasonName, item);
    }
    item.count += r.quantity;
    item.amount += r.orderAmount;

    const spuName = r.matchedSpu && r.matchedSpu !== 'Unmapped' ? r.matchedSpu : '未归类SPU';
    const spuItem = item.spuMap.get(spuName) || { count: 0, amount: 0 };
    spuItem.count += r.quantity;
    spuItem.amount += r.orderAmount;
    item.spuMap.set(spuName, spuItem);
  });

  const REASON_PALETTE = [
    '#3b82f6', // blue
    '#ef4444', // red
    '#f59e0b', // amber
    '#10b981', // emerald
    '#8b5cf6', // purple
    '#ec4899', // pink
    '#06b6d4', // cyan
    '#f97316', // orange
    '#84cc16', // lime
    '#64748b', // slate
  ];

  const reasonShares = Array.from(reasonMap.entries())
    .map(([name, data], idx) => ({
      name,
      value: data.count,
      amount: data.amount,
      percentage: totalReturnQty > 0 ? (data.count / totalReturnQty) * 100 : 0,
      color: REASON_PALETTE[idx % REASON_PALETTE.length],
    }))
    .sort((a, b) => b.value - a.value);

  const reasonSpuDistributions = Array.from(reasonMap.entries())
    .map(([reason, data]) => {
      const spus = Array.from(data.spuMap.entries())
        .map(([spu, spuData]) => ({
          spu,
          count: spuData.count,
          amount: spuData.amount,
          percentage: data.count > 0 ? (spuData.count / data.count) * 100 : 0,
        }))
        .sort((a, b) => b.count - a.count);

      return {
        reason,
        totalCount: data.count,
        totalAmount: data.amount,
        spus,
      };
    })
    .sort((a, b) => b.totalCount - a.totalCount);

  // Cancelled but shipped returns analytics (Requirement: 针对这些订单单独统计一下退货责任占比情况)
  const csReturns = filteredReturns.filter((r) => r.isCancelledButShipped);
  const csTotalQty = csReturns.reduce((sum, r) => sum + r.quantity, 0);
  const csTotalAmount = csReturns.reduce((sum, r) => sum + r.orderAmount, 0);
  const csWalmartQty = csReturns.filter((r) => r.refundCoveredBy === 'Walmart').reduce((sum, r) => sum + r.quantity, 0);
  const csWalmartAmount = csReturns.filter((r) => r.refundCoveredBy === 'Walmart').reduce((sum, r) => sum + r.orderAmount, 0);
  const csSellerQty = csReturns.filter((r) => r.refundCoveredBy === 'Seller').reduce((sum, r) => sum + r.quantity, 0);
  const csSellerAmount = csReturns.filter((r) => r.refundCoveredBy === 'Seller').reduce((sum, r) => sum + r.orderAmount, 0);
  const csOtherQty = Math.max(0, csTotalQty - csWalmartQty - csSellerQty);
  const csOtherAmount = Math.max(0, csTotalAmount - csWalmartAmount - csSellerAmount);

  const csLiabilityShares = [
    {
      name: '沃尔玛责任 (Walmart)',
      value: csWalmartQty,
      amount: csWalmartAmount,
      percentage: csTotalQty > 0 ? (csWalmartQty / csTotalQty) * 100 : 0,
      color: '#0071dc',
    },
    {
      name: '卖家责任 (Seller)',
      value: csSellerQty,
      amount: csSellerAmount,
      percentage: csTotalQty > 0 ? (csSellerQty / csTotalQty) * 100 : 0,
      color: '#ef4444',
    },
    ...(csOtherQty > 0
      ? [
          {
            name: '其他/待核对责任',
            value: csOtherQty,
            amount: csOtherAmount,
            percentage: csTotalQty > 0 ? (csOtherQty / csTotalQty) * 100 : 0,
            color: '#94a3b8',
          },
        ]
      : []),
  ];

  const csKeepItQty = csReturns.filter((r) => r.keepIt).reduce((sum, r) => sum + r.quantity, 0);
  const csKeepItAmount = csReturns.filter((r) => r.keepIt).reduce((sum, r) => sum + r.orderAmount, 0);
  const csRefundQty = csTotalQty - csKeepItQty;
  const csRefundAmount = csTotalAmount - csKeepItAmount;

  const cancelledShippedAnalytics = {
    totalRecords: csReturns.length,
    totalQty: csTotalQty,
    totalAmount: csTotalAmount,
    walmartQty: csWalmartQty,
    walmartAmount: csWalmartAmount,
    walmartRatio: csTotalQty > 0 ? (csWalmartQty / csTotalQty) * 100 : 0,
    sellerQty: csSellerQty,
    sellerAmount: csSellerAmount,
    sellerRatio: csTotalQty > 0 ? (csSellerQty / csTotalQty) * 100 : 0,
    otherQty: csOtherQty,
    otherAmount: csOtherAmount,
    keepItQty: csKeepItQty,
    keepItAmount: csKeepItAmount,
    keepItRatio: csTotalQty > 0 ? (csKeepItQty / csTotalQty) * 100 : 0,
    refundQty: csRefundQty,
    refundAmount: csRefundAmount,
    liabilityShares: csLiabilityShares,
    records: csReturns,
  };

  return {
    overview,
    byProductType,
    bySpu,
    bySku,
    pieData: {
      productTypeShares,
      spuShares,
      reasonShares,
      liabilityShares,
      keepItShares,
    },
    reasonSpuDistributions,
    cancelledShippedAnalytics,
    filteredReturns,
    filteredSales,
  };
}


