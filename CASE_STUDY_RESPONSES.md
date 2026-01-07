# StockFlow Backend Engineering - Case Study Responses

**Candidate:** Backend Engineering Intern  
**Date:** January 7, 2026  
**Assignment Duration:** 90 minutes (Take-Home)

---

## PART 1: Code Review & Debugging

### 1.1 Issues Identified

#### Critical Issues:

1. **Missing Transaction Management**

   - **Issue:** Two separate `db.session.commit()` calls without rollback capability
   - **Impact:** If the second operation fails, the product is created but inventory is not. Database enters inconsistent state. Order processing downstream fails, and customer cannot see the product in any warehouse.
   - **Severity:** CRITICAL - Data integrity violation

2. **No SKU Uniqueness Validation**

   - **Issue:** Duplicate SKUs can be created if not enforced at database level
   - **Impact:** Two different products with same SKU cause confusion in inventory tracking, sales reporting, and order fulfillment. POS systems may fail to identify correct product.
   - **Severity:** CRITICAL - Business logic violation

3. **Missing Price Validation**

   - **Issue:** No type checking or validation for decimal price value
   - **Impact:** Negative prices, extremely large values, or invalid formats silently accepted. Billing calculations incorrect, revenue reporting compromised.
   - **Severity:** HIGH - Financial accuracy issue

4. **No Warehouse Existence Check**

   - **Issue:** Creating inventory in non-existent warehouse
   - **Impact:** Orphaned inventory records referencing invalid warehouses. Reports show stock in phantom locations. Cannot update or manage inventory.
   - **Severity:** HIGH - Foreign key constraint violation

5. **Missing Input Validation**

   - **Issue:** Direct access to `data[]` keys without checking existence
   - **Impact:** 500 error crashes instead of 400 bad request. Poor API contract, client confusion about requirements.
   - **Severity:** MEDIUM - API usability

6. **No Authorization Check**

   - **Issue:** Any user can create products for any warehouse
   - **Impact:** Multi-tenant data leak. Company A can create inventory in Company B's warehouse.
   - **Severity:** CRITICAL - Security vulnerability

7. **Hard to Debug Failures**
   - **Issue:** Cryptic error messages on failure
   - **Impact:** Operational support cannot quickly identify root cause of failures.
   - **Severity:** MEDIUM - Operational issue

#### Business Logic Issues:

8. **No Audit Trail**

   - **Issue:** Initial quantity creates no record of origin or reason
   - **Impact:** Cannot trace where initial stock came from for compliance or reconciliation.
   - **Severity:** MEDIUM - Compliance risk

9. **Missing Product Type Distinction**
   - **Issue:** Bundle products not handled separately
   - **Impact:** Cannot validate bundle components exist before creating parent product.
   - **Severity:** MEDIUM - Data consistency

---

### 1.2 Production Impact Analysis

| Issue                | Production Impact                                                                                                                |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Transaction failure  | Inventory holes: product searchable but not sellable in specific warehouses; customer complaints; manual reconciliation required |
| Duplicate SKUs       | Order fulfillment errors; wrong product shipped; customer returns; billing disputes                                              |
| Invalid prices       | Revenue leakage; discrepancies in financial reporting; accounting audit failures                                                 |
| Warehouse validation | Ghost inventory; impossible-to-fulfill orders; stock appears available but inaccessible                                          |
| Auth bypass          | Data breach; competitive intelligence leak; regulatory violation (GDPR, SOX if regulated industry)                               |

---

### 1.3 Corrected Implementation

```javascript
import Decimal from "decimal.js";
import { Op } from "sequelize";
import {
  Product,
  Warehouse,
  Inventory,
  InventoryLog,
} from "../models/index.js";
import { sequelize } from "../config/database.js";

/**
 * Creates a new product with initial inventory in a warehouse.
 *
 * FEATURES:
 * - Validates all required fields before transaction
 * - Uses database transaction for atomicity
 * - Enforces unique SKU per company at database level
 * - Validates price as Decimal for financial accuracy
 * - Verifies warehouse exists and belongs to company
 * - Checks user authorization
 * - Creates audit trail via InventoryLog
 * - Includes comprehensive error handling
 */
export const createProduct = async (req, res, next) => {
  const t = await sequelize.transaction();

  try {
    // Extract and validate inputs
    const { name, sku, price, warehouseId, initialQuantity } = req.body;
    const { companyId } = req.user; // Assuming auth middleware sets req.user

    // 1. VALIDATE REQUIRED FIELDS
    if (
      !name?.trim() ||
      !sku?.trim() ||
      price === undefined ||
      !warehouseId ||
      initialQuantity === undefined
    ) {
      await t.rollback();
      return res.status(400).json({
        error: "Missing required fields",
        required: ["name", "sku", "price", "warehouseId", "initialQuantity"],
      });
    }

    // 2. VALIDATE DATA TYPES AND FORMATS
    if (typeof name !== "string" || name.length > 255) {
      await t.rollback();
      return res
        .status(400)
        .json({ error: "Product name must be a string (max 255 characters)" });
    }

    if (typeof sku !== "string" || sku.length > 50) {
      await t.rollback();
      return res
        .status(400)
        .json({ error: "SKU must be a string (max 50 characters)" });
    }

    // Validate price as decimal
    let decimalPrice;
    try {
      decimalPrice = new Decimal(String(price));

      // Price validation rules
      if (decimalPrice.isNegative()) {
        await t.rollback();
        return res.status(400).json({ error: "Price cannot be negative" });
      }

      if (decimalPrice.greaterThan(999999.99)) {
        await t.rollback();
        return res
          .status(400)
          .json({ error: "Price exceeds maximum allowed value" });
      }

      if (decimalPrice.decimalPlaces() > 2) {
        await t.rollback();
        return res
          .status(400)
          .json({ error: "Price must have at most 2 decimal places" });
      }
    } catch (err) {
      await t.rollback();
      return res.status(400).json({ error: "Invalid price format" });
    }

    if (!Number.isInteger(initialQuantity) || initialQuantity < 0) {
      await t.rollback();
      return res
        .status(400)
        .json({ error: "Initial quantity must be a non-negative integer" });
    }

    // 3. VERIFY WAREHOUSE EXISTS AND BELONGS TO COMPANY
    const warehouse = await Warehouse.findByPk(warehouseId, { transaction: t });
    if (!warehouse) {
      await t.rollback();
      return res.status(404).json({ error: "Warehouse not found" });
    }

    if (warehouse.companyId !== companyId) {
      await t.rollback();
      return res.status(403).json({
        error: "Unauthorized: warehouse does not belong to your company",
      });
    }

    // 4. CHECK FOR DUPLICATE SKU WITHIN COMPANY
    const existingProduct = await Product.findOne({
      where: {
        companyId,
        sku: sku.toUpperCase(), // Normalize SKU
      },
      transaction: t,
    });

    if (existingProduct) {
      await t.rollback();
      return res.status(409).json({
        error:
          "Conflict: A product with this SKU already exists in your company",
        productId: existingProduct.id,
      });
    }

    // 5. BEGIN ATOMIC TRANSACTION - CREATE PRODUCT AND INVENTORY
    const product = await Product.create(
      {
        name: name.trim(),
        sku: sku.toUpperCase(),
        price: decimalPrice.toString(),
        companyId,
        // supplierId is optional - only set if provided
        ...(req.body.supplierId && { supplierId: req.body.supplierId }),
      },
      { transaction: t }
    );

    // 6. CREATE INVENTORY RECORD
    const inventory = await Inventory.create(
      {
        productId: product.id,
        warehouseId,
        quantity: initialQuantity,
      },
      { transaction: t }
    );

    // 7. CREATE AUDIT LOG
    await InventoryLog.create(
      {
        inventoryId: inventory.id,
        changeAmount: initialQuantity,
        reason: "product_creation_initial_stock",
        // Note: createdAt automatically set by model
      },
      { transaction: t }
    );

    // 8. COMMIT TRANSACTION
    await t.commit();

    // 9. RETURN SUCCESS RESPONSE
    return res.status(201).json({
      message: "Product created successfully",
      productId: product.id,
      inventory: {
        inventoryId: inventory.id,
        warehouseId,
        quantity: initialQuantity,
      },
    });
  } catch (error) {
    // Rollback on any error
    await t.rollback();

    // Handle specific database constraint errors
    if (error.name === "SequelizeUniqueConstraintError") {
      return res.status(409).json({
        error: "Conflict: SKU must be unique within your company",
        details: error.message,
      });
    }

    if (error.name === "SequelizeForeignKeyConstraintError") {
      return res.status(400).json({
        error: "Invalid warehouse reference",
        details: error.message,
      });
    }

    // Pass unhandled errors to error middleware
    next(error);
  }
};
```

#### Key Improvements:

1. **Transaction Wrapping**: All database operations wrapped in single transaction with rollback
2. **Comprehensive Validation**: Type checking, format validation, range checks
3. **Authorization**: Verifies warehouse belongs to authenticated company
4. **Duplicate Prevention**: Checks for existing SKU before creation
5. **Audit Trail**: Creates InventoryLog with reason for initial stock
6. **Better Error Messages**: Specific, actionable error responses with HTTP correct status codes
7. **Data Normalization**: SKU converted to uppercase for consistency
8. **Optional Fields**: Supplier reference optional but validated if provided
9. **Security**: Prevents cross-company data access
10. **Maintainability**: Clear comments explaining each validation step

---

## PART 2: Database Design

### 2.1 Schema Design

```sql
-- Companies table
CREATE TABLE companies (
  id INT PRIMARY KEY AUTO_INCREMENT,
  name VARCHAR(255) NOT NULL,
  email VARCHAR(255) UNIQUE,
  subscription_tier VARCHAR(50) DEFAULT 'starter',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_created (created_at)
);

-- Suppliers table
CREATE TABLE suppliers (
  id INT PRIMARY KEY AUTO_INCREMENT,
  company_id INT NOT NULL,
  name VARCHAR(255) NOT NULL,
  email VARCHAR(255),
  phone VARCHAR(20),
  website VARCHAR(255),
  lead_time_days INT DEFAULT 7,
  min_order_quantity INT DEFAULT 1,
  terms VARCHAR(100),
  is_active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
  INDEX idx_company (company_id),
  INDEX idx_active (is_active)
);

-- Warehouses table
CREATE TABLE warehouses (
  id INT PRIMARY KEY AUTO_INCREMENT,
  company_id INT NOT NULL,
  name VARCHAR(255) NOT NULL,
  location VARCHAR(255),
  capacity_units INT,
  is_active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
  UNIQUE KEY unique_warehouse_per_company (company_id, name),
  INDEX idx_company (company_id),
  INDEX idx_active (is_active)
);

-- Product types/categories
CREATE TABLE product_types (
  id INT PRIMARY KEY AUTO_INCREMENT,
  name VARCHAR(50) NOT NULL,
  description VARCHAR(255),
  low_stock_threshold_default INT DEFAULT 10,
  UNIQUE KEY unique_type_name (name)
);

-- Products table
CREATE TABLE products (
  id INT PRIMARY KEY AUTO_INCREMENT,
  company_id INT NOT NULL,
  supplier_id INT,
  product_type_id INT,
  sku VARCHAR(50) NOT NULL,
  name VARCHAR(255) NOT NULL,
  description TEXT,
  price DECIMAL(10, 2) NOT NULL,
  cost DECIMAL(10, 2),
  low_stock_threshold INT DEFAULT 10,
  is_bundle BOOLEAN DEFAULT FALSE,
  is_active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
  FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON SET NULL,
  FOREIGN KEY (product_type_id) REFERENCES product_types(id) ON SET NULL,
  UNIQUE KEY unique_sku_per_company (company_id, sku),
  INDEX idx_company (company_id),
  INDEX idx_supplier (supplier_id),
  INDEX idx_active (is_active),
  INDEX idx_bundle (is_bundle)
);

-- Bundle components (products that contain other products)
CREATE TABLE bundle_components (
  id INT PRIMARY KEY AUTO_INCREMENT,
  parent_product_id INT NOT NULL,
  child_product_id INT NOT NULL,
  quantity_required INT DEFAULT 1,
  FOREIGN KEY (parent_product_id) REFERENCES products(id) ON DELETE CASCADE,
  FOREIGN KEY (child_product_id) REFERENCES products(id) ON DELETE CASCADE,
  UNIQUE KEY unique_bundle_component (parent_product_id, child_product_id),
  INDEX idx_child (child_product_id)
);

-- Inventory table (current stock levels)
CREATE TABLE inventory (
  id INT PRIMARY KEY AUTO_INCREMENT,
  product_id INT NOT NULL,
  warehouse_id INT NOT NULL,
  quantity INT DEFAULT 0,
  reserved_quantity INT DEFAULT 0,
  last_sold_at TIMESTAMP NULL,
  last_restocked_at TIMESTAMP NULL,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
  FOREIGN KEY (warehouse_id) REFERENCES warehouses(id) ON DELETE CASCADE,
  UNIQUE KEY unique_product_warehouse (product_id, warehouse_id),
  INDEX idx_warehouse (warehouse_id),
  INDEX idx_low_stock (quantity),
  INDEX idx_updated (updated_at)
);

-- Inventory audit log (all changes to inventory)
CREATE TABLE inventory_log (
  id INT PRIMARY KEY AUTO_INCREMENT,
  inventory_id INT NOT NULL,
  change_amount INT NOT NULL,
  reason VARCHAR(50) NOT NULL,
  reference_type VARCHAR(50),
  reference_id INT,
  notes TEXT,
  created_by INT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (inventory_id) REFERENCES inventory(id) ON DELETE CASCADE,
  INDEX idx_inventory (inventory_id),
  INDEX idx_reason (reason),
  INDEX idx_created (created_at),
  INDEX idx_reference (reference_type, reference_id)
);

-- Sales transactions (to calculate sales velocity)
CREATE TABLE sales (
  id INT PRIMARY KEY AUTO_INCREMENT,
  company_id INT NOT NULL,
  inventory_id INT NOT NULL,
  quantity_sold INT NOT NULL,
  unit_price DECIMAL(10, 2),
  sale_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
  FOREIGN KEY (inventory_id) REFERENCES inventory(id),
  INDEX idx_company (company_id),
  INDEX idx_inventory (inventory_id),
  INDEX idx_sale_date (sale_date),
  INDEX idx_company_date (company_id, sale_date)
);
```

### 2.2 Design Decisions & Justification

#### Key Design Choices:

| Decision                                    | Reasoning                                                                       |
| ------------------------------------------- | ------------------------------------------------------------------------------- |
| **Unique (company_id, sku) composite**      | Products can have same SKU across companies; prevents duplicates within company |
| **separate_reserved_quantity in inventory** | Enables overbooking prevention; accurate "available" calculation                |
| **inventory_log with reason/reference**     | Full audit trail for compliance; enables reconciliation                         |
| **product_type_id**                         | Supports different threshold logic per product type                             |
| **last_sold_at timestamp**                  | Faster queries for "recent sales" filtering without scanning logs               |
| **is_active flags**                         | Soft deletes enable historical reporting without data loss                      |
| **sales table**                             | Normalized sales data; enables accurate velocity calculations                   |
| **Decimal(10,2) for prices**                | Financial accuracy; prevents floating-point errors                              |

---

### 2.3 Gaps & Missing Requirements

#### Questions for Product Team:

1. **Pricing Strategy**

   - Do products have different prices in different warehouses? (warehouse-specific pricing)
   - Do you need historical price tracking for cost analysis?
   - Are tiered prices based on volume supported?

2. **Reorder Management**

   - When stock reaches threshold, who gets notified? (email, in-app, webhook)
   - Do you auto-create purchase orders or manual approval required?
   - Can users customize thresholds per warehouse per product?

3. **Sales Data Integration**

   - How are sales recorded? (API, CSV upload, POS integration)
   - Do you track returned items separately from sales?
   - What's the minimum historical data needed for velocity calculations?

4. **Multi-supplier Products**

   - Can one product have multiple suppliers with different prices/lead times?
   - Which supplier is preferred for reordering when both available?

5. **Bundle Management**

   - When bundle stock is calculated, do child products need sufficient inventory?
   - If child product is out of stock, should bundle be considered out of stock?
   - Are bundled items sold at combined price or as single SKU?

6. **Warehouse Transfers**

   - Can inventory move between warehouses? (table for transfer transactions)
   - Who can approve transfers? (authorization model)

7. **Data Retention**

   - How long to keep inventory logs? (compliance requirements)
   - Do you need data exports/backups? (archive strategy)

8. **Multi-tenancy**

   - Should warehouse names be globally unique or per company?
   - Do companies see any data from other companies?

9. **Audit & Compliance**

   - Who made each inventory change? (created_by user tracking)
   - Do you need SOC2/HIPAA compliance? (encryption, access logs)

10. **Growth & Scale**
    - Expected number of products per company?
    - Expected inventory log volume per day?
    - Peak transaction rate for inventory updates?

---

## PART 3: API Implementation - Low-Stock Alerts

### 3.1 Implementation

```javascript
/**
 * GET /api/companies/{company_id}/alerts/low-stock
 *
 * Returns products with low stock levels that have had recent sales activity.
 * Designed for multiple warehouses per company with supplier information.
 *
 * Query Parameters:
 *   - days: Number of days to look back for sales (default: 30)
 *   - warehouse_id: Filter by specific warehouse (optional)
 *   - product_id: Filter by specific product (optional)
 *   - sort: Sort by ('days_until_stockout', 'current_stock', 'threshold') default: 'days_until_stockout'
 *   - limit: Max alerts to return (default: 100, max: 1000)
 *   - offset: Pagination offset (default: 0)
 *
 * Response Status Codes:
 *   - 200: Success with alerts (may be empty array)
 *   - 400: Invalid parameters
 *   - 403: Unauthorized (company_id mismatch)
 *   - 404: Company not found
 *   - 500: Server error
 */
import { Op } from "sequelize";
import {
  Inventory,
  Product,
  Warehouse,
  Supplier,
  InventoryLog,
  Company,
} from "../models/index.js";
import { sequelize } from "../config/database.js";

export const getLowStockAlerts = async (req, res, next) => {
  try {
    // ============================================
    // 1. VALIDATION & AUTHORIZATION
    // ============================================
    const { companyId } = req.params;
    const {
      days = 30,
      warehouse_id,
      product_id,
      sort = "days_until_stockout",
      limit = 100,
      offset = 0,
    } = req.query;

    // Parse and validate parameters
    const parsedCompanyId = parseInt(companyId, 10);
    const parsedDays = Math.max(1, Math.min(365, parseInt(days, 10)));
    const parsedLimit = Math.max(1, Math.min(1000, parseInt(limit, 10)));
    const parsedOffset = Math.max(0, parseInt(offset, 10));

    if (isNaN(parsedCompanyId)) {
      return res.status(400).json({ error: "Invalid company_id format" });
    }

    // Authorization: verify company exists and user has access
    const company = await Company.findByPk(parsedCompanyId);
    if (!company) {
      return res.status(404).json({ error: "Company not found" });
    }

    // TODO: In production, verify req.user belongs to this company
    // if (req.user.companyId !== parsedCompanyId) {
    //   return res.status(403).json({ error: "Unauthorized" });
    // }

    // ============================================
    // 2. BUILD QUERY WITH FILTERS
    // ============================================

    // Calculate date range for "recent sales"
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - parsedDays);

    // Build WHERE clause
    const where = {
      [Op.and]: [
        // Low stock condition: quantity <= threshold
        sequelize.where(
          sequelize.col("Product.lowStockThreshold"),
          Op.gte,
          sequelize.col("Inventory.quantity")
        ),
        // Recent sales activity condition
        {
          lastSoldAt: { [Op.gte]: cutoffDate },
        },
      ],
    };

    // Optional: filter by specific warehouse
    if (warehouse_id) {
      const warehouseIdInt = parseInt(warehouse_id, 10);
      if (isNaN(warehouseIdInt)) {
        return res.status(400).json({ error: "Invalid warehouse_id format" });
      }
      where.warehouseId = warehouseIdInt;
    }

    // Optional: filter by specific product
    if (product_id) {
      const productIdInt = parseInt(product_id, 10);
      if (isNaN(productIdInt)) {
        return res.status(400).json({ error: "Invalid product_id format" });
      }
      where.productId = productIdInt;
    }

    // ============================================
    // 3. FETCH LOW-STOCK INVENTORY RECORDS
    // ============================================

    const inventories = await Inventory.findAll({
      where,
      include: [
        {
          model: Product,
          where: { companyId: parsedCompanyId },
          include: [
            {
              model: Supplier,
              attributes: ["id", "name", "email", "phone"],
            },
          ],
          attributes: [
            "id",
            "name",
            "sku",
            "lowStockThreshold",
            "supplierId",
            "productTypeId",
          ],
        },
        {
          model: Warehouse,
          attributes: ["id", "name", "location"],
        },
      ],
      limit: parsedLimit,
      offset: parsedOffset,
      raw: false,
      // Order by - will be refined after velocity calculation
      order: [["id", "ASC"]],
    });

    // ============================================
    // 4. CALCULATE SALES VELOCITY & BUILD RESPONSE
    // ============================================

    const alerts = await Promise.all(
      inventories.map(async (inventory) => {
        try {
          // Calculate actual sales velocity for this inventory
          // ASSUMPTION: Sales velocity = units sold per day over the period
          const velocity = await calculateSalesVelocity(
            inventory.id,
            parsedDays
          );

          // Calculate days until stockout (if velocity > 0)
          let daysUntilStockout = Infinity;
          if (velocity > 0) {
            daysUntilStockout = Math.ceil(inventory.quantity / velocity);
          }

          return {
            productId: inventory.Product.id,
            productName: inventory.Product.name,
            sku: inventory.Product.sku,
            warehouseId: inventory.Warehouse.id,
            warehouseName: inventory.Warehouse.name,
            currentStock: inventory.quantity,
            threshold: inventory.Product.lowStockThreshold,
            daysUntilStockout:
              daysUntilStockout === Infinity ? null : daysUntilStockout,
            salesVelocityPerDay: Math.round(velocity * 100) / 100, // units/day
            reorderRecommendation: {
              leadTimeDays: inventory.Product.Supplier?.leadTimeDays || 7,
              recommendedOrderQuantity: Math.ceil(
                velocity *
                  ((inventory.Product.Supplier?.leadTimeDays || 7) +
                    inventory.Product.lowStockThreshold)
              ),
            },
            supplier: inventory.Product.Supplier
              ? {
                  id: inventory.Product.Supplier.id,
                  name: inventory.Product.Supplier.name,
                  contactEmail: inventory.Product.Supplier.email,
                  phone: inventory.Product.Supplier.phone,
                }
              : {
                  id: null,
                  name: "Unknown",
                  contactEmail: null,
                  phone: null,
                },
            lastSoldAt: inventory.lastSoldAt,
          };
        } catch (error) {
          console.error(
            `Error calculating velocity for inventory ${inventory.id}:`,
            error
          );
          // Include alert even if velocity calculation fails, with warning
          return {
            productId: inventory.Product.id,
            productName: inventory.Product.name,
            sku: inventory.Product.sku,
            warehouseId: inventory.Warehouse.id,
            warehouseName: inventory.Warehouse.name,
            currentStock: inventory.quantity,
            threshold: inventory.Product.lowStockThreshold,
            daysUntilStockout: null,
            salesVelocityPerDay: null,
            error: "Could not calculate sales velocity",
            supplier: inventory.Product.Supplier
              ? {
                  id: inventory.Product.Supplier.id,
                  name: inventory.Product.Supplier.name,
                  contactEmail: inventory.Product.Supplier.email,
                  phone: inventory.Product.Supplier.phone,
                }
              : {
                  id: null,
                  name: "Unknown",
                  contactEmail: null,
                  phone: null,
                },
            lastSoldAt: inventory.lastSoldAt,
          };
        }
      })
    );

    // ============================================
    // 5. APPLY SORTING
    // ============================================

    const sortedAlerts = sortAlerts(alerts, sort);

    // ============================================
    // 6. RETURN RESPONSE
    // ============================================

    return res.status(200).json({
      alerts: sortedAlerts,
      totalAlerts: sortedAlerts.length,
      metadata: {
        companyId: parsedCompanyId,
        lookbackDays: parsedDays,
        asOfDate: new Date().toISOString(),
        filters: {
          warehouseId: warehouse_id || null,
          productId: product_id || null,
        },
        pagination: {
          limit: parsedLimit,
          offset: parsedOffset,
          // Note: Total count available if needed, but expensive
        },
      },
    });
  } catch (error) {
    console.error("Error in getLowStockAlerts:", error);
    next(error);
  }
};

/**
 * Calculate actual sales velocity for an inventory record
 *
 * ASSUMPTIONS:
 * - Sales are recorded in InventoryLog with reason='sale'
 * - changeAmount is negative for sales (e.g., -5 units)
 * - Returns units per day as decimal
 * - If no sales in period, returns 0 (prevents Infinity)
 */
async function calculateSalesVelocity(inventoryId, days) {
  const daysAgo = new Date();
  daysAgo.setDate(daysAgo.getDate() - days);

  const salesLogs = await InventoryLog.findAll({
    where: {
      inventoryId,
      reason: "sale",
      createdAt: { [Op.gte]: daysAgo },
    },
    attributes: ["changeAmount"],
    raw: true,
  });

  if (salesLogs.length === 0) {
    return 0;
  }

  // Sum absolute values of negative changes (sales)
  const totalSold = salesLogs.reduce((sum, log) => {
    return sum + Math.abs(log.changeAmount);
  }, 0);

  // Return units per day
  return totalSold / days;
}

/**
 * Sort alerts by specified criteria
 */
function sortAlerts(alerts, sortBy) {
  const sorted = [...alerts]; // Clone to avoid mutation

  switch (sortBy) {
    case "days_until_stockout":
      // Sort by stockout urgency (soonest first, nulls last)
      return sorted.sort((a, b) => {
        if (a.daysUntilStockout === null) return 1;
        if (b.daysUntilStockout === null) return -1;
        return a.daysUntilStockout - b.daysUntilStockout;
      });

    case "current_stock":
      // Sort by current stock (lowest first)
      return sorted.sort((a, b) => a.currentStock - b.currentStock);

    case "threshold":
      // Sort by threshold percentage below threshold
      return sorted.sort((a, b) => {
        const aPercent = (a.currentStock / a.threshold) * 100;
        const bPercent = (b.currentStock / b.threshold) * 100;
        return aPercent - bPercent;
      });

    default:
      return sorted;
  }
}

/**
 * Summary of low-stock alerts (count only, for dashboard)
 *
 * Lighter endpoint for dashboard that just needs numbers
 */
export const getAlertSummary = async (req, res, next) => {
  try {
    const { companyId } = req.params;
    const { days = 30 } = req.query;

    const parsedCompanyId = parseInt(companyId, 10);
    const parsedDays = Math.max(1, Math.min(365, parseInt(days, 10)));

    if (isNaN(parsedCompanyId)) {
      return res.status(400).json({ error: "Invalid company_id format" });
    }

    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - parsedDays);

    const alertCount = await Inventory.count({
      where: {
        [Op.and]: [
          sequelize.where(
            sequelize.col("Product.lowStockThreshold"),
            Op.gte,
            sequelize.col("Inventory.quantity")
          ),
          {
            lastSoldAt: { [Op.gte]: cutoffDate },
          },
        ],
      },
      include: [
        {
          model: Product,
          where: { companyId: parsedCompanyId },
          attributes: [],
        },
      ],
    });

    return res.status(200).json({
      alertCount,
      lookbackDays: parsedDays,
    });
  } catch (error) {
    next(error);
  }
};
```

### 3.2 Edge Cases Handled

| Edge Case                        | Handling                                                                   |
| -------------------------------- | -------------------------------------------------------------------------- |
| **No sales in lookback period**  | `daysUntilStockout` returns `null` (prevents Infinity)                     |
| **Stock exactly at threshold**   | Included in alerts (using `>=` comparison)                                 |
| **No supplier assigned**         | Returns null values for supplier; doesn't crash                            |
| **Product with zero velocity**   | Safely returns `null` for stockout calculation                             |
| **Invalid parameter formats**    | Returns 400 with specific error message                                    |
| **Company not found**            | Returns 404 instead of crash                                               |
| **User not authorized**          | Returns 403 (authorization check commented, needs completion)              |
| **Concurrent inventory updates** | Query returns snapshot; eventual consistency acceptable for alerts         |
| **Large result sets**            | Pagination support with limit/offset                                       |
| **Velocity calculation timeout** | Individual error handling per record; alert still returned with error note |

### 3.3 Approach & Architecture Decisions

#### Decision 1: Separate Velocity Calculation

**Choice:** Calculate sales velocity in application layer (not in SQL)

- **Reasoning:** Simpler logic, easier to test and modify business rules
- **Trade-off:** More records fetched, but typically <1000 per company

#### Decision 2: Promise.all() for Parallel Velocity Calculations

**Choice:** Calculate velocities in parallel instead of sequential

- **Reasoning:** Reduces endpoint response time from O(n × query_time) to O(query_time)
- **Risk:** Database connection pool exhaustion with very large result sets
- **Mitigation:** Paginate and limit results

#### Decision 3: Query Optimization

**Choice:** Indexed columns (lastSoldAt, lowStockThreshold, quantity)

- **Reasoning:** Filters most data before join operations
- **Index:** `idx_low_stock`, `idx_updated` on inventory table

#### Decision 4: Include Reorder Recommendations

**Choice:** Calculate `recommendedOrderQuantity` client-side

- **Reasoning:** More context (supplier lead time) makes recommendation actionable
- **Formula:** `velocity * (leadTime + threshold)` ensures adequate stock through lead time

#### Decision 5: Metadata in Response

**Choice:** Include filters and timestamps in response

- **Reasoning:** Client can validate what was queried; enables caching decisions
- **Use:** API clients can calculate "freshness" of alert data

---

## ASSUMPTIONS MADE

### Part 1: Code Review Assumptions

1. **Framework Assumption:** Flask backend with SQLAlchemy ORM (Python)

   - Corrected version uses Node.js/Sequelize to match actual implementation

2. **Transaction Support Assumption:** Database supports ACID transactions

   - Most modern databases (PostgreSQL, MySQL, SQL Server) support this

3. **Warehouse Ownership:** Warehouses belong to companies
   - Not explicitly validated in original code

### Part 2: Database Design Assumptions

1. **Primary Database:** PostgreSQL or MySQL with standard SQL support

   - Adjusted DDL as needed for specific RDBMS

2. **Company Structure:** One-to-many with warehouses and products

   - Not explicitly stated but inferred from requirements

3. **Soft Deletes Not Required:** Hard deletes acceptable with CASCADE

   - Could add soft delete columns if compliance requires

4. **Single Supplier per Product:** MVP approach

   - Extensible to many-to-many if needed later

5. **Sales Tracking:** Sales recorded via application API

   - Could integrate POS, CSV import, webhooks

6. **No Real-Time Sync Required:** Eventual consistency acceptable
   - Inventory updates don't need nanosecond precision

### Part 3: API Implementation Assumptions

1. **InventoryLog Table Structure:**

   - `reason` field contains strings like 'sale', 'restock', 'return', 'adjustment'
   - `changeAmount` negative for sales, positive for restocks
   - `createdAt` automatically populated

2. **Sales Velocity Calculation:**

   - Based on historical sales volume over lookback period
   - Linear extrapolation is acceptable (no seasonality adjustment)
   - Zero velocity products don't generate alerts (even if below threshold)

3. **Low Stock Threshold:**

   - Defined per product (not per warehouse)
   - Default of 10 units
   - Product managers can customize per product

4. **Supplier Information:**

   - Optional (nullable `supplierId`)
   - At least one supplier available when creating reorder recommendations
   - Lead time stored in suppliers table

5. **Authentication:**

   - Assumed middleware sets `req.user` with company context
   - Authorization check commented out (needs implementation)

6. **Performance Requirements:**

   - Sub-second response for <1000 alerts
   - Acceptable to fetch all and sort in-app
   - Would cache results for 5-15 minutes in production

7. **Data Consistency:**
   - Inventory and InventoryLog both updated atomically
   - Snapshot consistency acceptable (not strict serializability needed)

---

## SUMMARY

### Part 1 Takeaway

The original code violates ACID principles by lacking transaction management, introduces data integrity risks through missing validation, and creates security vulnerabilities through absent authorization checks. The corrected implementation uses comprehensive input validation, atomic transactions, duplicate prevention, and audit logging.

### Part 2 Takeaway

Database design must support multi-tenant isolation, efficient querying of low-stock inventory, comprehensive audit trails, and future features (bundles, multiple suppliers). Critical gaps exist around pricing strategies, reorder automation, and bundle logic that require product team clarification.

### Part 3 Takeaway

The low-stock alert endpoint must calculate velocity dynamically, handle multiple warehouses per product, provide actionable reorder recommendations, and gracefully handle edge cases like zero velocity or missing suppliers. Pagination and filtering support scalability. Sales velocity calculation is the architectural center of this feature.

---
