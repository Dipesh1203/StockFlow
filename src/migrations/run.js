import { sequelize } from "../config/database.js";
import {
  Company,
  Supplier,
  Warehouse,
  Product,
  Inventory,
  InventoryLog,
  BundleComponent,
} from "../models/index.js";

async function runMigrations() {
  try {
    console.log("Starting database migrations...");

    await sequelize.authenticate();
    console.log("Database connection established");

    await sequelize.sync({ alter: true });
    console.log("Database schema synchronized");

    console.log("Migrations completed successfully");
    process.exit(0);
  } catch (error) {
    console.error("Migration failed:", error);
    process.exit(1);
  }
}

runMigrations();
