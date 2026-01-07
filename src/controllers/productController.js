import Decimal from "decimal.js";
import { Op } from "sequelize";
import {
  Product,
  Warehouse,
  Inventory,
  InventoryLog,
} from "../models/index.js";
import { sequelize } from "../config/database.js";

export const createProduct = async (req, res, next) => {
  const t = await sequelize.transaction();

  try {
    const { name, sku, price, warehouseId, initialQuantity } = req.body;

    if (
      !name ||
      !sku ||
      price === undefined ||
      !warehouseId ||
      initialQuantity === undefined
    ) {
      return res.status(400).json({
        error:
          "Missing required fields: name, sku, price, warehouseId, initialQuantity",
      });
    }

    let decimalPrice;
    try {
      decimalPrice = new Decimal(String(price));
    } catch (err) {
      return res.status(400).json({ error: "Invalid price format" });
    }

    const warehouse = await Warehouse.findByPk(warehouseId, { transaction: t });
    if (!warehouse) {
      await t.rollback();
      return res.status(404).json({ error: "Warehouse not found" });
    }

    const product = await Product.create(
      {
        name,
        sku,
        price: decimalPrice.toString(),
        companyId: warehouse.companyId,
      },
      { transaction: t }
    );

    const inventory = await Inventory.create(
      {
        productId: product.id,
        warehouseId,
        quantity: initialQuantity || 0,
      },
      { transaction: t }
    );

    await InventoryLog.create(
      {
        inventoryId: inventory.id,
        changeAmount: initialQuantity || 0,
        reason: "initial_stock",
      },
      { transaction: t }
    );

    await t.commit();

    return res.status(201).json({
      message: "Product created successfully",
      productId: product.id,
    });
  } catch (error) {
    await t.rollback();

    if (error.name === "SequelizeUniqueConstraintError") {
      return res.status(409).json({
        error: "A product with this SKU already exists for this company",
      });
    }

    next(error);
  }
};

export const getProduct = async (req, res, next) => {
  try {
    const { productId } = req.params;

    const product = await Product.findByPk(productId, {
      include: [{ model: Warehouse, through: Inventory }],
    });

    if (!product) {
      return res.status(404).json({ error: "Product not found" });
    }

    return res.status(200).json(product);
  } catch (error) {
    next(error);
  }
};

export const getProducts = async (req, res, next) => {
  try {
    const { companyId, page = 1, limit = 50 } = req.query;

    const where = {};
    if (companyId) where.companyId = companyId;

    const offset = (page - 1) * limit;

    const { count, rows } = await Product.findAndCountAll({
      where,
      include: [{ model: Warehouse, through: Inventory }],
      limit: parseInt(limit, 10),
      offset,
    });

    return res.status(200).json({
      products: rows,
      pagination: {
        total: count,
        page: parseInt(page, 10),
        limit: parseInt(limit, 10),
        pages: Math.ceil(count / limit),
      },
    });
  } catch (error) {
    next(error);
  }
};

export const updateProduct = async (req, res, next) => {
  try {
    const { productId } = req.params;
    const { name, price, lowStockThreshold } = req.body;

    const product = await Product.findByPk(productId);

    if (!product) {
      return res.status(404).json({ error: "Product not found" });
    }

    if (name) product.name = name;
    if (price !== undefined) {
      try {
        product.price = new Decimal(String(price)).toString();
      } catch (err) {
        return res.status(400).json({ error: "Invalid price format" });
      }
    }
    if (lowStockThreshold !== undefined)
      product.lowStockThreshold = lowStockThreshold;

    await product.save();

    return res.status(200).json({
      message: "Product updated successfully",
      product,
    });
  } catch (error) {
    next(error);
  }
};

export const deleteProduct = async (req, res, next) => {
  const t = await sequelize.transaction();

  try {
    const { productId } = req.params;

    const product = await Product.findByPk(productId, { transaction: t });

    if (!product) {
      await t.rollback();
      return res.status(404).json({ error: "Product not found" });
    }

    await product.destroy({ transaction: t });
    await t.commit();

    return res.status(200).json({ message: "Product deleted successfully" });
  } catch (error) {
    await t.rollback();
    next(error);
  }
};
