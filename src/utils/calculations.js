import { InventoryLog } from "../models/index.js";
import { Op } from "sequelize";

export const getSalesVelocity = async (inventoryId) => {
  return 0.5;
};

export const calculateDailySalesVelocity = async (inventoryId, days = 30) => {
  const daysAgo = new Date();
  daysAgo.setDate(daysAgo.getDate() - days);

  const logs = await InventoryLog.findAll({
    where: {
      inventoryId,
      createdAt: { [Op.gte]: daysAgo },
      reason: "sale",
    },
    attributes: ["changeAmount"],
  });

  const totalSold = logs.reduce(
    (sum, log) => sum + Math.abs(log.changeAmount),
    0
  );
  const averageDaily = days > 0 ? totalSold / days : 0;

  return averageDaily;
};

export const validatePrice = (price) => {
  try {
    const num = parseFloat(price);
    if (Number.isNaN(num)) return null;
    return (Math.round(num * 100) / 100).toFixed(2);
  } catch (error) {
    return null;
  }
};

export const getLowStockProducts = async (companyId, days = 30) => {
  const daysAgo = new Date();
  daysAgo.setDate(daysAgo.getDate() - days);

  const { Inventory, Product, Warehouse, Supplier } = await import(
    "../models/index.js"
  );

  const results = await Inventory.findAll({
    include: [
      {
        model: Product,
        where: { companyId },
        include: [{ model: Supplier }],
      },
      { model: Warehouse },
    ],
    where: {
      lastSoldAt: { [Op.gte]: daysAgo },
    },
  });

  return results;
};
