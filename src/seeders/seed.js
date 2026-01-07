import {
  sequelize,
  Company,
  Supplier,
  Warehouse,
  Product,
  Inventory,
  InventoryLog,
} from "../models/index.js";

async function seedDatabase() {
  const t = await sequelize.transaction();

  try {
    console.log("Starting database seeding...");

    const company = await Company.create(
      { name: "Acme Corporation" },
      { transaction: t }
    );

    const supplier = await Supplier.create(
      {
        companyId: company.id,
        name: "Global Supplies Inc",
        email: "orders@globalsupplies.com",
      },
      { transaction: t }
    );

    const warehouse = await Warehouse.create(
      {
        companyId: company.id,
        name: "Main Warehouse",
      },
      { transaction: t }
    );

    const product1 = await Product.create(
      {
        companyId: company.id,
        supplierId: supplier.id,
        sku: "WIDGET-001",
        name: "Standard Widget",
        price: "29.99",
        lowStockThreshold: 20,
      },
      { transaction: t }
    );

    const product2 = await Product.create(
      {
        companyId: company.id,
        supplierId: supplier.id,
        sku: "GADGET-001",
        name: "Premium Gadget",
        price: "99.99",
        lowStockThreshold: 10,
      },
      { transaction: t }
    );

    const inventory1 = await Inventory.create(
      {
        productId: product1.id,
        warehouseId: warehouse.id,
        quantity: 15,
        lastSoldAt: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000),
      },
      { transaction: t }
    );

    const inventory2 = await Inventory.create(
      {
        productId: product2.id,
        warehouseId: warehouse.id,
        quantity: 8,
        lastSoldAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000),
      },
      { transaction: t }
    );

    await InventoryLog.create(
      {
        inventoryId: inventory1.id,
        changeAmount: 15,
        reason: "initial_stock",
      },
      { transaction: t }
    );

    await InventoryLog.create(
      {
        inventoryId: inventory2.id,
        changeAmount: 8,
        reason: "initial_stock",
      },
      { transaction: t }
    );

    await t.commit();

    console.log("Database seeded successfully");
    console.log(`Created: 1 company, 1 supplier, 1 warehouse, 2 products`);
    process.exit(0);
  } catch (error) {
    await t.rollback();
    console.error("Seeding failed:", error);
    process.exit(1);
  }
}

seedDatabase();
