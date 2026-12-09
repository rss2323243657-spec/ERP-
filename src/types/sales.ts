// Type definitions for Walmart US ERP Sales Analytics Workbench

export interface RawOrderRow {
  sheetName?: string;
  orderId?: string | number;
  orderTime?: string;
  onlineProductSKU?: string;
  internalSKU?: string;
  productCost?: number;
  platformStatus?: string;
  orderedQuantity?: number;
  shippedQuantity?: number;
  unitPrice?: number;
  originalPrice?: number;
  orderAmount?: number;
  preTaxAmount?: number;
  [key: string]: any;
}

export interface StandardSalesRecord {
  id: string; // generated unique id
  orderId: string;
  orderTime: string; // ISO date string or YYYY-MM-DD HH:mm:ss
  dateOnly: string; // YYYY-MM-DD
  year: number;
  month: string; // YYYY-MM
  quarter: string; // YYYY-Q1
  week: string; // YYYY-W32
  // Precomputed human labels for high performance 65k+ aggregations
  dayLabel?: string;
  daySubLabel?: string;
  weekLabel?: string;
  weekSubLabel?: string;
  monthLabel?: string;
  monthSubLabel?: string;
  quarterLabel?: string;
  quarterSubLabel?: string;
  yearLabel?: string;
  yearSubLabel?: string;
  onlineProductSKU: string; // Walmart platform selling SKU (primary SKU)
  internalSKU: string; // ERP internal product code
  SPU: string; // Mapped SPU or 'Unmapped'
  productType: string; // Mapped Category or 'Unmapped'
  productCost: number; // Unit product cost (USD converted for accounting)
  productCostCNY?: number; // Original RMB product cost per unit
  productCostUSD?: number; // Converted USD product cost per unit
  exchangeRate?: number; // USD/CNY exchange rate used for the month (e.g. 7.20)
  platformStatus: string;
  orderedQuantity: number;
  shippedQuantity: number;
  unitPrice: number; // USD selling price
  finalSales: number; // shippedQuantity * unitPrice (USD)
  salesQuantity: number; // shippedQuantity
  salesCostCNY?: number; // shippedQuantity * productCostCNY (RMB)
  salesCost: number; // shippedQuantity * productCostUSD (USD)
  basicGrossProfit: number; // finalSales - salesCost (USD)
  basicGrossMargin: number; // basicGrossProfit / finalSales
  averageSellingPrice: number; // finalSales / salesQuantity
  isQtyMismatched: boolean; // orderedQuantity !== shippedQuantity
  isUnmapped: boolean;
  isDemoData?: boolean;
  sheetSource?: string;
  fileName?: string;
  itemId?: string; // Walmart Item ID (if provided in sales report)
  rawOrderId?: string; // Original unparsed order id
  candidateOrderIds?: string[]; // All order numbers (PO#, Customer Order#, etc.)
  candidateItemIds?: string[]; // All item identifiers (Item ID, SKU, etc.)
  isCancelledButShipped?: boolean; // 客户申请取消但平台未能及时拦截仍发货（平台计销售额，ERP未计入）
  cancelShippedNote?: string; // 标注提示：平台取消延误导致发货/退货
  isRestoredFromExcluded?: boolean; // 从数据质量中心被排除订单中重新匹配找回
}

export interface MonthlyExchangeRate {
  month: string; // 'YYYY-MM'
  rate: number; // e.g. 7.20 (1 USD = 7.20 RMB)
  updatedAt?: string;
  isCustom?: boolean;
}

export interface ExcludedRecord {
  id: string;
  orderId: string;
  orderTime: string;
  onlineProductSKU: string;
  internalSKU: string;
  platformStatus: string;
  unitPrice: number;
  orderedQuantity: number;
  shippedQuantity: number;
  excludeReason: 'Platform Status = Cancelled' | 'Unit Price = 0' | 'Missing Required Fields' | 'Invalid Date' | string;
  sheetSource?: string;
  fileName?: string;
  raw: any;
  isCancelledButShippedCandidate?: boolean; // 标记属于平台未及时拦截已发货候选
  hasReturnMatch?: boolean; // 在退货单中匹配到此单
  matchedReturnId?: string;
  isRestored?: boolean; // 是否已重新匹配恢复
}

export interface AdjustmentRecord {
  id: string;
  orderId: string;
  onlineProductSKU: string;
  internalSKU: string;
  orderedQuantity: number;
  shippedQuantity: number;
  unitPrice: number;
  rawCalculatedAmount: number; // orderedQuantity * unitPrice
  finalSales: number; // shippedQuantity * unitPrice
  diffAmount: number; // finalSales - rawCalculatedAmount
  orderTime: string;
}

export interface ProductMappingItem {
  SKU: string; // Corresponds to onlineProductSKU
  itemId?: string; // Corresponds to Walmart Item ID
  SPU: string;
  productType: string;
}

export interface ProcessingLog {
  id: string;
  timestamp: string;
  fileName: string;
  totalSheets: number;
  detectedOrderSheets: string[];
  ignoredSheets: string[];
  rawCount: number;
  cancelledCount: number;
  zeroPriceCount: number;
  qtyMismatchCount: number;
  unmappedSkuCount: number;
  duplicateCount: number;
  validSalesCount: number;
  totalSalesAmount: number;
}

export interface KPIOverview {
  finalSales: number;
  salesQuantity: number;
  salesCost: number;
  basicGrossProfit: number;
  basicGrossMargin: number;
  averageSellingPrice: number;
  orderCount: number;
  activeOnlineSkuCount: number;
  activeSpuCount: number;
  activeProductTypeCount: number;
}

export interface TimeComparison {
  priorSales: number | null;
  priorQty: number | null;
  momSalesChange: number | null; // % change
  momQtyChange: number | null; // % change
  lastYearSales: number | null;
  lastYearQty: number | null;
  yoySalesChange: number | null; // % change
  yoyQtyChange: number | null; // % change
  priorLabel?: string;
  currentLabel?: string;
}

export interface FilterState {
  timeGranularity: 'day' | 'week' | 'month' | 'quarter' | 'year' | 'custom';
  selectedDateRange: [string, string]; // [start, end]
  productHierarchy: 'all' | 'productType' | 'spu' | 'sku';
  selectedProductType: string; // 'ALL' or specific
  selectedSpu: string; // 'ALL' or specific
  selectedOnlineSku: string; // 'ALL' or specific
  onlineSkuSearch: string;
  spuSearch: string;
  internalSkuSearch: string;
  globalSearch: string;
  primaryMetric: 'finalSales' | 'salesQuantity' | 'salesCost' | 'basicGrossProfit' | 'basicGrossMargin' | 'averageSellingPrice';
}

export interface AggregatedRow {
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
  basicGrossMargin: number;
  averageSellingPrice: number;
  orderCount: number;
  sharePercentage?: number;
  growthMoM?: number | null;
}

export interface AnomalyItem {
  id: string;
  level: 'warning' | 'danger' | 'info';
  type: string;
  target: string;
  title: string;
  description: string;
  suggestedAction: string;
}

export interface PeriodMetricValues {
  qty: number;
  sales: number;
  asp: number;
  cost: number;
  profit: number;
  margin: number;
  orders: number;
  diffSalesFromBase?: number;
  growthSalesFromBase?: number | null;
  diffQtyFromBase?: number;
  growthQtyFromBase?: number | null;
  diffAspFromBase?: number;
  growthAspFromBase?: number | null;
}

export interface MultiPeriodProductCompareItem {
  key: string;
  label: string;
  onlineProductSKU?: string;
  internalSKU?: string;
  SPU?: string;
  productType?: string;
  // Metrics mapped by periodKey (e.g., '2026', '2025', '2024')
  periodData: Record<string, PeriodMetricValues>;
}

export interface ProductCompareItem {
  key: string;
  label: string;
  onlineProductSKU?: string;
  internalSKU?: string;
  SPU?: string;
  productType?: string;

  // Base Period Metrics
  currQty: number;
  currSales: number;
  currAsp: number;
  currCost: number;
  currProfit: number;
  currMargin: number;
  currOrders: number;

  // Comparison Period Metrics
  compQty: number;
  compSales: number;
  compAsp: number;
  compCost: number;
  compProfit: number;
  compMargin: number;
  compOrders: number;

  // Differences & Growth Rates
  diffQty: number;
  growthQtyRate: number | null; // %

  diffSales: number;
  growthSalesRate: number | null; // %

  diffAsp: number;
  growthAspRate: number | null; // %

  diffProfit: number;
  diffMargin: number; // percentage point difference

  // Dynamic multi-period map for 3+ years / periods comparison
  periodData?: Record<string, PeriodMetricValues>;
}

export interface VolumePriceAttribution {
  priorSales: number;
  currSales: number;
  diffSales: number;
  growthSalesRate: number | null;
  volumeEffect: number; // (Q1 - Q0) * P0
  volumeEffectPct: number;
  priceEffect: number; // (P1 - P0) * Q1
  priceEffectPct: number;
  attributionType: 'volume_driven' | 'price_driven' | 'price_cut_for_volume' | 'price_hike_hedging' | 'balanced';
  description: string;
}

export interface PriceTierItem {
  tierKey: string;
  tierName: string;
  priceRange: string;
  skuCount: number;
  salesQuantity: number;
  salesQtyShare: number;
  finalSales: number;
  finalSalesShare: number;
  asp: number;
  basicGrossProfit: number;
  basicGrossMargin: number;
  strategicRole: string; // '走量入门/配件' | '核心大众主力' | '品质利润款' | '高端旗舰智能'
}

export interface ParetoAnalysisResult {
  totalSkus: number;
  top1Sku: { sku: string; spu: string; sales: number; salesShare: number; profitShare: number };
  top3Skus: { skus: string[]; sales: number; salesShare: number; profitShare: number };
  top20PctSkus: { count: number; salesShare: number; profitShare: number };
  longTailSkus: { count: number; salesShare: number; capitalCostUSD: number };
  fragilityLevel: 'high' | 'medium' | 'healthy';
  fragilityScore: number; // 0 - 100 (higher = more fragile/concentrated)
  diagnosticNote: string;
}

export interface OrderDepthMetrics {
  orderCount: number;
  salesQuantity: number;
  unitsPerOrder: number; // 最终销量 / 订单数 (连带率)
  multiUnitOrderRatio: number; // 估计多件订单比例
  aov: number; // 客单价 finalSales / orderCount
  asp: number; // 件单价 finalSales / salesQuantity
  depthAssessment: string;
}

export interface BcgQuadrantItem {
  name: string;
  sku: string;
  spu: string;
  productType: string;
  qty: number;
  margin: number;
  sales: number;
  profit: number;
}

export interface BcgQuadrantGroup {
  avgQty: number;
  avgMargin: number;
  stars: BcgQuadrantItem[]; // 高销量，高毛利
  cashCows: BcgQuadrantItem[]; // 高销量，低毛利
  questionMarks: BcgQuadrantItem[]; // 低销量，高毛利
  dogs: BcgQuadrantItem[]; // 低销量，低毛利
}

export interface ExchangeRateSensitivity {
  currentAvgRate: number;
  baseMargin: number;
  rateDepreciated2Pct: { rate: number; grossMargin: number; marginDiff: number };
  rateAppreciated2Pct: { rate: number; grossMargin: number; marginDiff: number };
  sensitivitySummary: string;
}

export interface DeepPeriodAnalytics {
  periodLabel: string;
  kpis: KPIOverview;
  timeComparison: TimeComparison;
  volumePriceAttribution: VolumePriceAttribution;
  priceTiers: PriceTierItem[];
  paretoAnalysis: ParetoAnalysisResult;
  orderDepth: OrderDepthMetrics;
  bcgMatrix: BcgQuadrantGroup;
  exchangeRateSensitivity: ExchangeRateSensitivity;
  actionablePlaybook: {
    priceStrategy: string;
    inventoryWfs: string;
    basketExpansion: string;
    longTailOptimization: string;
    adBudgetAllocation: string;
  };
}

// =========================================================================
// WALMART RETURN DATA TYPES (Requirements 3 & 4)
// =========================================================================

export interface RawReturnRow {
  PO_NO?: string | number;
  QUANTITY?: number | string;
  RETURN_REASON?: string;
  ITEM_ID?: string | number;
  KEEP_IT?: boolean | string;
  ORDER_AMOUNT?: number | string;
  REFUND_COVERED_BY?: string;
  REFUND_STATUS?: string;
  [key: string]: any;
}

export interface StandardReturnRecord {
  id: string;
  poNo: string; // PO_NO (second column in Walmart return report, corresponds to sales orderId)
  customerOrderNo?: string; // CUSTOMER_ORDER_NO (first column in Walmart return report)
  quantity: number; // QUANTITY (refund quantity)
  returnReason: string; // RETURN_REASON (e.g. Defective, Wrong Size, Buyer Remorse)
  itemId: string; // ITEM_ID (Walmart Item ID / Online SKU)
  keepIt: boolean; // KEEP_IT (true: 仅退款, false: 退货退款)
  orderAmount: number; // ORDER_AMOUNT (refund amount in USD)
  refundCoveredBy: 'Walmart' | 'Seller' | 'Other'; // REFUND_COVERED_BY
  rawCoveredBy: string;
  refundStatus: string; // REFUND_STATUS (records with 'Cancelled' are filtered out)
  isCancelled: boolean;

  // Joined from Sales Order & Product Mappings
  matchedSalesOrderId?: string;
  matchedOrderDate?: string; // YYYY-MM-DD
  matchedOrderMonth?: string; // YYYY-MM
  matchedOnlineSku?: string;
  matchedInternalSku?: string;
  matchedSpu?: string;
  matchedProductType?: string;
  isMatched: boolean;
  unmatchedReason?: string;

  // Cancelled but shipped indicators (平台未及时取消但仍发货)
  isCancelledButShipped?: boolean;
  cancelShippedNote?: string;
  isCancelledExcludedMatch?: boolean;
  matchedExcludedOrderId?: string;

  rawReturnDate?: string;
  sheetSource?: string;
  fileName?: string;
  uploadTime?: string;
}

export interface CancelledShippedReturnAnalytics {
  totalRecords: number;
  totalQty: number;
  totalAmount: number;
  walmartQty: number;
  walmartAmount: number;
  walmartRatio: number;
  sellerQty: number;
  sellerAmount: number;
  sellerRatio: number;
  otherQty: number;
  otherAmount: number;
  keepItQty: number;
  keepItAmount: number;
  keepItRatio: number;
  refundQty: number;
  refundAmount: number;
  liabilityShares: {
    name: string;
    value: number;
    amount: number;
    percentage: number;
    color: string;
  }[];
  records: StandardReturnRecord[];
}

export interface ReturnHierarchyRow {
  key: string;
  label: string;
  subLabel?: string;
  productType?: string;
  spu?: string;
  sku?: string;
  salesQuantity: number;
  finalSales: number;
  orderCount: number;
  returnQuantity: number;
  returnAmount: number;
  returnOrderCount: number;
  qtyReturnRate: number; // returnQuantity / salesQuantity
  amountReturnRate: number; // returnAmount / finalSales
  orderReturnRate: number; // returnOrderCount / orderCount
  keepItQty: number; // 仅退款数量
  keepItRatio: number;
  returnRefundQty: number; // 退货退款数量
  returnRefundRatio: number;
  sellerLiabilityQty: number; // 卖家责任数量
  sellerLiabilityAmount: number;
  walmartLiabilityQty: number; // 沃尔玛责任数量
  walmartLiabilityAmount: number;
  topReasons: { reason: string; count: number }[];
}

export interface ReturnSummaryOverview {
  totalReturnQty: number;
  totalReturnAmount: number;
  totalReturnedOrders: number;
  overallQtyReturnRate: number;
  overallAmountReturnRate: number;
  overallOrderReturnRate: number;

  keepItQty: number;
  keepItAmount: number;
  keepItRatio: number; // % of total return qty

  returnRefundQty: number;
  returnRefundAmount: number;
  returnRefundRatio: number; // % of total return qty

  sellerLiabilityQty: number;
  sellerLiabilityAmount: number;
  sellerLiabilityRatio: number;

  walmartLiabilityQty: number;
  walmartLiabilityAmount: number;
  walmartLiabilityRatio: number;

  otherLiabilityQty: number;
  otherLiabilityAmount: number;

  totalExcludedCancelledReturns: number;
  unmatchedReturnCount: number;
}

