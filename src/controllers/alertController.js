import { Op } from "sequelize";
import {
  Inventory,
  Product,
  Warehouse,
  Supplier,
  InventoryLog,
} from "../models/index.js";
import { getSalesVelocity } from "../utils/calculations.js";

export const getLowStockAlerts = async (req, res, next) => {
  try {
    const { companyId } = req.params;
    const { days = 30 } = req.query;

    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - parseInt(days, 10));

    const results = await Inventory.findAll({
      include: [
        {
          model: Product,
          where: { companyId: parseInt(companyId, 10) },
          include: [{ model: Supplier }],
        },
        {
          model: Warehouse,
        },
      ],
      where: {
        [Op.and]: [
          sequelize.where(
            sequelize.col("Product.lowStockThreshold"),
            Op.gte,
            sequelize.col("Inventory.quantity")
          ),
          {
            lastSoldAt: { [Op.gte]: thirtyDaysAgo },
          },
        ],
      },
      raw: false,
    });

    const alerts = await Promise.all(
      results.map(async (inv) => {
        const velocity = await getSalesVelocity(inv.id);
        const daysUntilStockout =
          velocity > 0 ? Math.floor(inv.quantity / velocity) : 0;

        return {
          productId: inv.Product.id,
          productName: inv.Product.name,
          sku: inv.Product.sku,
          warehouseId: inv.Warehouse.id,
          warehouseName: inv.Warehouse.name,
          currentStock: inv.quantity,
          threshold: inv.Product.lowStockThreshold,
          daysUntilStockout,
          supplier: inv.Product.Supplier
            ? {
                id: inv.Product.Supplier.id,
                name: inv.Product.Supplier.name,
                contactEmail: inv.Product.Supplier.email,
              }
            : {
                id: null,
                name: "Unknown",
                contactEmail: null,
              },
        };
      })
    );

    return res.status(200).json({
      alerts,
      totalAlerts: alerts.length,
    });
  } catch (error) {
    next(error);
  }
};

export const getAlertSummary = async (req, res, next) => {
  try {
    const { companyId } = req.params;
    const { days = 30 } = req.query;

    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - parseInt(days, 10));

    const alertCount = await Inventory.count({
      include: [
        {
          model: Product,
          where: { companyId: parseInt(companyId, 10) },
          attributes: [],
        },
      ],
      where: {
        [Op.and]: [
          sequelize.where(
            sequelize.col("Product.lowStockThreshold"),
            Op.gte,
            sequelize.col("Inventory.quantity")
          ),
          {
            lastSoldAt: { [Op.gte]: thirtyDaysAgo },
          },
        ],
      },
      distinct: true,
    });

    return res.status(200).json({
      totalAlerts: alertCount,
      generatedAt: new Date().toISOString(),
    });
  } catch (error) {
    next(error);
  }
};
